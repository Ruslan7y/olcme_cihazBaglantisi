"""Masaüstünde Bluetooth (BLE) lazer metre bağlantısı - bleak kütüphanesi (Windows 10+).

Akış: tara -> bağlan -> bildirim (notify/indicate) veren tüm karakteristiklere abone ol ->
gelen paketi profile / öğrenilmiş çözümleyiciye / metne göre metreye çevir -> arayüze gönder.
Çözülemeyen paketler öğrenme için son 30 paketlik halkada tutulur.
"""
import asyncio
import threading
from collections import deque

from . import meas_parse as mp

try:
    from bleak import BleakClient, BleakScanner
    HAVE_BLEAK = True
except Exception:  # noqa: BLE001 - paket yoksa sadece BLE kapalı olur
    HAVE_BLEAK = False


class BleBridge:
    def __init__(self, emit, settings_get, settings_set):
        """emit(event, payload): arayüze olay gönderir ('measure' | 'status')."""
        self._emit = emit
        self._get = settings_get
        self._set = settings_set
        self._loop = None
        self._client = None
        self._device = None
        self._profile = "generic"
        self._packets = deque(maxlen=30)
        self._learner = mp.Learner()
        if HAVE_BLEAK:
            self._loop = asyncio.new_event_loop()
            threading.Thread(target=self._loop.run_forever, daemon=True).start()

    @property
    def available(self):
        return HAVE_BLEAK

    def _run(self, coro, timeout=30):
        return asyncio.run_coroutine_threadsafe(coro, self._loop).result(timeout)

    def _status(self, state, msg=""):
        self._emit("status", {
            "state": state, "message": msg,
            "device": self._device.get("name") if self._device else None,
            "profile": self._profile, "profileName": mp.PROFILES.get(self._profile, {}).get("name"),
            "learned": bool(self._decoder()),
        })

    # ---------------------------------------------------------------- tarama
    def scan(self, timeout=6.0):
        if not HAVE_BLEAK:
            return {"error": "Bluetooth kütüphanesi (bleak) yüklü değil."}

        async def go():
            found = await BleakScanner.discover(timeout=timeout, return_adv=True)
            out = []
            for addr, (dev, adv) in found.items():
                name = dev.name or adv.local_name or ""
                uuids = list(adv.service_uuids or [])
                out.append({
                    "address": addr, "name": name or "(adsız cihaz)", "rssi": adv.rssi,
                    "profile": mp.guess_profile(name, uuids),
                })
            # bilinen profiller ve isimli cihazlar önce
            out.sort(key=lambda d: (d["profile"] == "generic", d["name"] == "(adsız cihaz)", -(d["rssi"] or -999)))
            return out

        try:
            return {"ok": True, "devices": self._run(go(), timeout + 10)}
        except Exception as exc:  # noqa: BLE001
            return {"error": f"Tarama başarısız: {exc}. Bluetooth açık mı?"}

    # ---------------------------------------------------------------- bağlantı
    def _decoder(self):
        if not self._device:
            return None
        dec = (self._get("ble_decoders") or {}).get(self._device.get("name") or self._device["address"])
        # eski sürümün tek ölçümle öğrendiği ikili formatlar güvenilir değil: yeniden öğretilmeli
        if dec and dec.get("type") != "ascii" and dec.get("v") != 2:
            return None
        return dec

    def _on_data(self, char, data: bytearray):
        uuid = str(char.uuid).lower()
        data = bytes(data)
        v = mp.decode_profile(self._profile, uuid, data)
        if v is None and self._decoder():
            v = mp.decode_with(self._decoder(), uuid, data)
        if v is None and self._profile == "generic":
            v = mp.decode_ascii(data)
        if v is not None:
            self._emit("measure", {"value": round(v, 4), "source": "bluetooth"})
        else:
            self._packets.append((uuid, data))
            if self._profile == "generic" and not self._decoder():
                self._status("unknown", "Cihazdan çözülemeyen veri geldi. Öğrenme modunu kullanın.")

    def connect(self, address, name="", profile="auto"):
        if not HAVE_BLEAK:
            return {"error": "Bluetooth kütüphanesi (bleak) yüklü değil."}
        self.disconnect()
        self._device = {"address": address, "name": name}
        self._profile = mp.guess_profile(name) if profile in ("auto", None, "") else profile
        self._packets.clear()
        self._learner.reset()

        async def go():
            client = BleakClient(address, disconnected_callback=lambda _c: self._status("disconnected", "Bağlantı koptu."))
            await client.connect(timeout=20)
            subscribed = 0
            for service in client.services:
                for ch in service.characteristics:
                    if "notify" in ch.properties or "indicate" in ch.properties:
                        try:
                            await client.start_notify(ch, self._on_data)
                            subscribed += 1
                        except Exception:  # noqa: BLE001
                            pass
            if self._profile == "bosch":
                try:
                    await client.write_gatt_char(mp.BOSCH_CHAR, mp.BOSCH_ENABLE, response=True)
                except Exception:  # noqa: BLE001
                    pass
            self._client = client
            return subscribed

        try:
            n = self._run(go(), 40)
        except Exception as exc:  # noqa: BLE001
            self._device = None
            return {"error": f"Bağlanılamadı: {exc}"}
        if n == 0:
            self.disconnect()
            return {"error": "Cihaz veri gönderen bir kanal sunmuyor (bu model BLE ile ölçü göndermiyor olabilir)."}
        self._status("connected", "Bağlandı. Cihazda ölçüm yapın.")
        return {"ok": True, "profile": self._profile, "channels": n, "learned": bool(self._decoder())}

    def disconnect(self):
        if self._client is not None and HAVE_BLEAK:
            try:
                self._run(self._client.disconnect(), 10)
            except Exception:  # noqa: BLE001
                pass
        self._client = None
        if self._device:
            self._status("disconnected", "Bağlantı kapatıldı.")
        self._device = None
        return {"ok": True}

    def learn(self, value_m):
        if not self._device:
            return {"error": "Önce bir cihaza bağlanın."}
        res = self._learner.add(list(self._packets), float(value_m))
        if res.get("error"):
            return res
        self._packets.clear()  # sonraki adım yalnızca yeni ölçümün paketlerine baksın
        if not res["done"]:
            return res
        dec = res["decoder"]
        all_dec = dict(self._get("ble_decoders") or {})
        all_dec[self._device.get("name") or self._device["address"]] = dec
        self._set("ble_decoders", all_dec)
        self._status("connected", "Cihaz öğrenildi; ölçümler artık otomatik gelecek.")
        return {"ok": True, "done": True, "decoder": dec}
