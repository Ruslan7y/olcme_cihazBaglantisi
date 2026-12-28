"""Telefonlarla bilgisayarı buluşturan sunucu.

Programın içinde çalışır (aynı Wi-Fi) ya da tek başına bir internet sunucusunda:
    python relay.py --port 8765 --data /veri
Sunucu ölçüleri ve fotoğrafları okuyamaz: içerik cihazlarda şifrelenir, anahtar yalnız QR kodun içindedir.
Sunucu yalnız kimin katılabileceğini, kimin yazabileceğini ve işlemlerin sırasını yönetir.
"""
import argparse
import asyncio
import hashlib
import hmac
import json
import logging
import mimetypes
import re
import socket
import sqlite3
import threading
import time
from http import HTTPStatus
from pathlib import Path

from websockets.asyncio.server import serve
from websockets.datastructures import Headers
from websockets.exceptions import ConnectionClosed
from websockets.http11 import Response

log = logging.getLogger("relay")
MAX_MSG = 8 * 1024 * 1024
MAX_ROOM = 1024 * 1024 * 1024   # proje başına en çok 1 GB
MAX_MEMBERS = 40
MAX_CONN = 400
ID = re.compile(r"^[A-Za-z0-9_-]{4,64}$")
ROLES = {"owner", "editor", "viewer", "pending"}

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("application/vnd.android.package-archive", ".apk")


def digest(s):
    return hashlib.sha256(str(s).encode()).hexdigest()


def same(a, b):
    return bool(a) and bool(b) and hmac.compare_digest(a, b)


class Refused(Exception):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


class Store:
    def __init__(self, path):
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.executescript("""
            PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
            CREATE TABLE IF NOT EXISTS room(id TEXT PRIMARY KEY, owner TEXT, invite TEXT, approve INT, created REAL, used REAL, bytes INT DEFAULT 0);
            CREATE TABLE IF NOT EXISTS member(room TEXT, id TEXT, secret TEXT, role TEXT, box TEXT, seen REAL, PRIMARY KEY(room,id));
            CREATE TABLE IF NOT EXISTS op(room TEXT, seq INT, member TEXT, id TEXT, box TEXT, PRIMARY KEY(room,seq));
            CREATE UNIQUE INDEX IF NOT EXISTS op_once ON op(room,member,id);
            CREATE TABLE IF NOT EXISTS blob(room TEXT, id TEXT, box TEXT, PRIMARY KEY(room,id));
        """)

    def one(self, q, *a):
        return self.db.execute(q, a).fetchone()

    def all(self, q, *a):
        return self.db.execute(q, a).fetchall()

    def run(self, q, *a):
        with self.db:
            return self.db.execute(q, a)


class Relay:
    def __init__(self, data_dir, web_dir=None, access=None):
        Path(data_dir).mkdir(parents=True, exist_ok=True)
        self.store = Store(str(Path(data_dir) / "telefon.db"))
        self.web = Path(web_dir).resolve() if web_dir else None
        self.access = access
        self.live = {}   # oda -> {ws: {"id", "role"}}
        self.fails = {}  # adres -> [zaman]

    # ---------------------------------------------------------------- HTTP: telefon sayfası ve APK
    def http(self, conn, request):
        if request.headers.get("Upgrade", "").lower() == "websocket":
            return None
        path = request.path.split("?", 1)[0]
        if path == "/health":
            return self._resp(200, "text/plain", b"ok")
        if self.web:
            if path in ("/", "/j"):
                path = "/mobile/katil.html"
            f = (self.web / path.lstrip("/")).resolve()
            if f.is_relative_to(self.web) and f.is_file():
                kind = mimetypes.guess_type(f.name)[0] or "application/octet-stream"
                return self._resp(200, kind, f.read_bytes(), f.name if f.suffix == ".apk" else None)
        return self._resp(404, "text/plain; charset=utf-8", "Bulunamadı".encode())

    @staticmethod
    def _resp(code, kind, body, attach=None):
        h = Headers([("Content-Type", kind + ("; charset=utf-8" if kind.startswith("text/") and "charset" not in kind else "")),
                     ("Content-Length", str(len(body))), ("Cache-Control", "no-cache"), ("X-Content-Type-Options", "nosniff"),
                     ("Referrer-Policy", "no-referrer")])
        if attach:
            h["Content-Disposition"] = f'attachment; filename="{attach}"'
        return Response(code, HTTPStatus(code).phrase, h, body)

    # ---------------------------------------------------------------- bağlantı
    async def handle(self, ws):
        room = None
        ip = ws.remote_address[0] if ws.remote_address else "?"
        try:
            if sum(len(v) for v in self.live.values()) >= MAX_CONN:
                raise Refused("dolu")
            hello = json.loads(await asyncio.wait_for(ws.recv(), 15))
            recent = [t for t in self.fails.get(ip, []) if time.time() - t < 60]
            if len(recent) > 20:
                raise Refused("cok_deneme")
            try:
                room, me = self._join(hello)
            except Refused:
                self.fails[ip] = recent + [time.time()]
                raise
            peers = self.live.setdefault(room, {})
            for old, p in list(peers.items()):   # aynı cihaz yeniden bağlandı
                if p["id"] == me["id"]:
                    peers.pop(old, None)
                    asyncio.ensure_future(old.close(4000, "yeni baglanti"))
            peers[ws] = me
            await self._welcome(ws, room, me, int(hello.get("since") or 0))
            await self._members(room)
            async for raw in ws:
                try:
                    await self._message(ws, room, me, json.loads(raw))
                except Refused as e:
                    await ws.send(json.dumps({"t": "refused", "code": e.code}))
        except Refused as e:
            await self._quiet(ws, {"t": "refused", "code": e.code, "final": True})
            await ws.close(4003, e.code)
        except (ConnectionClosed, asyncio.TimeoutError, OSError):
            pass
        except (ValueError, KeyError, TypeError, AttributeError) as e:
            log.info("bozuk mesaj: %r", e)
            await ws.close(4002, "bozuk mesaj")
        finally:
            if room and ws in self.live.get(room, {}):
                self.live[room].pop(ws, None)
                if self.live[room]:
                    await self._members(room)
                else:
                    self.live.pop(room, None)

    def _join(self, m):
        room, mid, secret = str(m["room"]), str(m["member"]), str(m["secret"])
        if not (ID.match(room) and ID.match(mid) and len(secret) >= 16):
            raise Refused("gecersiz")
        st, now = self.store, time.time()
        r = st.one("SELECT owner, invite, approve FROM room WHERE id=?", room)
        if not r:
            if not m.get("owner"):
                raise Refused("proje_yok")
            if self.access and not same(self.access, str(m.get("access") or "")):
                raise Refused("sunucu_sifresi")
            st.run("INSERT INTO room(id,owner,invite,approve,created,used) VALUES(?,?,?,?,?,?)", room, digest(m["owner"]), digest(m["invite"]), 1, now, now)
            r = st.one("SELECT owner, invite, approve FROM room WHERE id=?", room)
        q = st.one("SELECT secret, role FROM member WHERE room=? AND id=?", room, mid)
        is_owner = bool(m.get("owner")) and same(r[0], digest(m["owner"]))
        box = str(m.get("name") or "")[:600]
        if q:
            if not same(q[0], digest(secret)):
                raise Refused("kimlik")
            role = "owner" if is_owner else q[1]
            if role == "removed":
                raise Refused("cikarildi")
            st.run("UPDATE member SET role=?, box=?, seen=? WHERE room=? AND id=?", role, box, now, room, mid)
        else:
            if not is_owner and not same(r[1], digest(str(m.get("invite") or ""))):
                raise Refused("davet_gecersiz")
            if st.one("SELECT COUNT(*) FROM member WHERE room=? AND role<>'removed'", room)[0] >= MAX_MEMBERS:
                raise Refused("dolu")
            role = "owner" if is_owner else "pending" if r[2] else "editor"
            st.run("INSERT INTO member VALUES(?,?,?,?,?,?)", room, mid, digest(secret), role, box, now)
        st.run("UPDATE room SET used=? WHERE id=?", now, room)
        return room, {"id": mid, "role": role}

    async def _welcome(self, ws, room, me, since):
        await ws.send(json.dumps({"t": "welcome", "role": me["role"], "approve": self.store.one("SELECT approve FROM room WHERE id=?", room)[0]}))
        if me["role"] != "pending":
            for seq, mid, box in self.store.all("SELECT seq,member,box FROM op WHERE room=? AND seq>? ORDER BY seq", room, since):
                await ws.send(json.dumps({"t": "op", "seq": seq, "from": mid, "box": box}))
            await ws.send(json.dumps({"t": "synced"}))

    async def _message(self, ws, room, me, m):
        kind, role = m.get("t"), me["role"]
        if kind == "ping":
            return await ws.send('{"t":"pong"}')
        if role == "pending":
            raise Refused("onay_bekliyor")
        if kind == "op":
            if role == "viewer":
                raise Refused("yalniz_izleme")
            oid, box = str(m["id"]), str(m["box"])
            if not ID.match(oid) or len(box) > 2_000_000:
                raise Refused("gecersiz")
            old = self.store.one("SELECT seq FROM op WHERE room=? AND member=? AND id=?", room, me["id"], oid)
            if old:   # bağlantı koptuğu için yeniden gönderilmiş
                return await ws.send(json.dumps({"t": "ack", "id": oid, "seq": old[0]}))
            self._grow(room, len(box))
            seq = self.store.one("SELECT COALESCE(MAX(seq),0)+1 FROM op WHERE room=?", room)[0]
            self.store.run("INSERT INTO op VALUES(?,?,?,?,?)", room, seq, me["id"], oid, box)
            await ws.send(json.dumps({"t": "ack", "id": oid, "seq": seq}))
            await self._cast(room, {"t": "op", "seq": seq, "from": me["id"], "box": box}, skip=ws)
        elif kind == "blob":
            if role == "viewer":
                raise Refused("yalniz_izleme")
            bid, box = str(m["id"]), str(m["box"])
            if not ID.match(bid):
                raise Refused("gecersiz")
            if not self.store.one("SELECT 1 FROM blob WHERE room=? AND id=?", room, bid):
                self._grow(room, len(box))
                self.store.run("INSERT INTO blob VALUES(?,?,?)", room, bid, box)
            await ws.send(json.dumps({"t": "blobok", "id": bid}))
            await self._cast(room, {"t": "blobnew", "id": bid}, skip=ws)
        elif kind == "getblob":
            q = self.store.one("SELECT box FROM blob WHERE room=? AND id=?", room, str(m["id"]))
            await ws.send(json.dumps({"t": "blobdata", "id": str(m["id"]), "box": q[0] if q else None}))
        elif kind == "here":
            await self._cast(room, {"t": "here", "from": me["id"], "box": str(m["box"])[:4000]}, skip=ws)
        elif kind in ("member", "invite", "approve"):
            if role != "owner":
                raise Refused("yetki_yok")
            if kind == "invite":
                self.store.run("UPDATE room SET invite=? WHERE id=?", digest(m["code"]), room)
            elif kind == "approve":
                self.store.run("UPDATE room SET approve=? WHERE id=?", 1 if m["on"] else 0, room)
            else:
                await self._role(room, str(m["id"]), str(m["role"]), me)
            await self._members(room)
        else:
            raise Refused("bilinmeyen")

    async def _role(self, room, mid, role, me):
        if mid == me["id"] or role not in ("editor", "viewer", "removed"):
            raise Refused("gecersiz")
        cur = self.store.one("SELECT role FROM member WHERE room=? AND id=?", room, mid)
        if not cur or cur[0] == "owner":
            raise Refused("gecersiz")
        self.store.run("UPDATE member SET role=? WHERE room=? AND id=?", role, room, mid)
        for ws, p in list(self.live.get(room, {}).items()):
            if p["id"] != mid:
                continue
            if role == "removed":
                self.live[room].pop(ws, None)
                await self._quiet(ws, {"t": "refused", "code": "cikarildi", "final": True})
                asyncio.ensure_future(ws.close(4003, "cikarildi"))
            else:
                was, p["role"] = p["role"], role
                if was == "pending":
                    await self._welcome(ws, room, p, 0)
                else:
                    await self._quiet(ws, {"t": "role", "role": role})

    def _grow(self, room, n):
        if self.store.one("SELECT bytes FROM room WHERE id=?", room)[0] + n > MAX_ROOM:
            raise Refused("proje_dolu")
        self.store.run("UPDATE room SET bytes=bytes+? WHERE id=?", n, room)

    async def _members(self, room):
        on = {p["id"] for p in self.live.get(room, {}).values()}
        rows = self.store.all("SELECT id,role,box,seen FROM member WHERE room=? AND role<>'removed'", room)
        full = [{"id": i, "role": r, "name": b, "seen": s, "on": i in on} for i, r, b, s in rows]
        known = [q for q in full if q["role"] != "pending"]
        for ws, p in list(self.live.get(room, {}).items()):
            if p["role"] != "pending":   # bekleyenleri yalnız proje sahibi görür
                await self._quiet(ws, {"t": "members", "list": full if p["role"] == "owner" else known})

    async def _cast(self, room, msg, skip=None):
        s = json.dumps(msg)
        to = [w for w, p in self.live.get(room, {}).items() if w is not skip and p["role"] != "pending"]
        await asyncio.gather(*(self._quiet(w, s) for w in to))

    @staticmethod
    async def _quiet(ws, msg):
        try:
            await asyncio.wait_for(ws.send(msg if isinstance(msg, str) else json.dumps(msg)), 20)
        except (ConnectionClosed, asyncio.TimeoutError):
            asyncio.ensure_future(ws.close(1011, "yavas"))

    async def run(self, host, port, ready=None, stop=None):
        async with serve(self.handle, host, port, process_request=self.http, max_size=MAX_MSG, ping_interval=20, ping_timeout=25, compression=None) as srv:
            if ready:
                ready(srv.sockets[0].getsockname()[1])
            await (stop.wait() if stop else asyncio.Future())


def lan_ips():
    """Telefonun ulaşabileceği yerel adresler (en olası başta)."""
    out = []
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))   # paket gönderilmez, yalnız çıkış arayüzü öğrenilir
        out.append(s.getsockname()[0])
    except OSError:
        pass
    finally:
        s.close()
    try:
        out += [a[4][0] for a in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)]
    except OSError:
        pass
    ips = [ip for ip in dict.fromkeys(out) if not ip.startswith(("127.", "169.254."))]
    return ips or ["127.0.0.1"]


class RelayThread:
    """Sunucuyu masaüstü programının içinde arka planda çalıştırır."""

    def __init__(self, data_dir, web_dir):
        self.args = (data_dir, web_dir)
        self.port = None
        self.error = None
        self._thread = None

    def start(self, ports=range(8765, 8775)):
        if self._thread and self._thread.is_alive() and self.port:
            return self.info()
        ready = threading.Event()

        def work():
            async def main():
                relay = Relay(*self.args)
                last = None
                for p in ports:
                    try:
                        await relay.run("0.0.0.0", p, ready=lambda got: (setattr(self, "port", got), ready.set()))
                    except OSError as e:
                        last = e
                self.error = str(last)
                ready.set()
            try:
                asyncio.run(main())
            except Exception as e:  # noqa: BLE001
                self.error = str(e)
                ready.set()
        self.error = self.port = None
        self._thread = threading.Thread(target=work, daemon=True)
        self._thread.start()
        ready.wait(10)
        return self.info()

    def info(self):
        if not self.port:
            return {"error": self.error or "Bağlantı sunucusu başlatılamadı."}
        return {"ok": True, "port": self.port, "ips": lan_ips()}


if __name__ == "__main__":
    import os
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="0.0.0.0")
    ap.add_argument("--port", type=int, default=int(os.environ.get("PORT", 8765)))
    ap.add_argument("--data", default=os.environ.get("DATA_DIR", "veri"))
    ap.add_argument("--web", default=str(Path(__file__).resolve().parent.parent / "web"))
    a = ap.parse_args()
    logging.basicConfig(level=logging.INFO)
    asyncio.run(Relay(a.data, a.web, os.environ.get("ERISIM_SIFRESI")).run(a.host, a.port))
