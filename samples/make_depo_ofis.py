"""Gerçekçi örnek: 32 x 20 m depo + ofis katı (mm). Çift çizgili duvarlar, kolonlar, kapı blokları,
pencereler, raf sıraları, ofis mobilyaları, yazılar ve ölçüler."""
import ezdxf, sys
doc = ezdxf.new("R2013", setup=True)
doc.header["$INSUNITS"] = 4  # mm
L = {"A-DUVAR":7, "A-KOLON":1, "A-KAPI":3, "A-PENCERE":4, "A-RAF":30, "A-MOBILYA":8, "A-YAZI":2, "A-OLCU":6, "A-AKS":9}
for n,c in L.items(): doc.layers.add(n, color=c)
msp = doc.modelspace()
T = 250  # dış duvar
t = 150  # iç duvar
def pl(pts, layer, close=False): msp.add_lwpolyline(pts, close=close, dxfattribs={"layer": layer})
def ln(a,b,layer): msp.add_line(a,b,dxfattribs={"layer":layer})
W,H = 32000, 20000
# --- dış duvar: kapı boşlukları (yükleme kapısı 4 m güneyde, giriş 1.2 m batıda) ve pencereler kesiksiz
def wall_run(x0,y0,x1,y1,th,gaps=()):
    """Eksen boyunca çift çizgili duvar; gaps: (başlangıç, bitiş) eksen konumları."""
    horiz = y0 == y1
    a, b = (x0, x1) if horiz else (y0, y1)
    pts = [a]
    for g0, g1 in sorted(gaps): pts += [g0, g1]
    pts.append(b)
    for i in range(0, len(pts), 2):
        s, e = pts[i], pts[i+1]
        if horiz:
            ln((s,y0),(e,y0),"A-DUVAR"); ln((s,y0+th),(e,y0+th),"A-DUVAR")
            for x in (s,e):
                if x not in (x0,x1): ln((x,y0),(x,y0+th),"A-DUVAR")
        else:
            ln((x0,s),(x0,e),"A-DUVAR"); ln((x0+th,s),(x0+th,e),"A-DUVAR")
            for y in (s,e):
                if y not in (y0,y1): ln((x0,y),(x0+th,y),"A-DUVAR")
wall_run(0,0,W,0,T, gaps=[(18000,22000),(26000,26900)])      # güney: yükleme kapısı + personel kapısı
wall_run(0,H-T,W,H-T,T)                                      # kuzey
wall_run(0,0,0,H,T, gaps=[(3000,4200)])                      # batı: ana giriş
wall_run(W-T,0,W-T,H,T)                                      # doğu
# --- ofis bloğu (batı tarafı, x 0..10000): koridor y 8000..9800
wall_run(10000,T,10000,H-T,t, gaps=[(8200,9600)])             # ofis/depo ayırma, koridordan depoya geçiş
wall_run(T,8000,10000,8000,t, gaps=[(1500,2400),(6000,6900)]) # koridor güney duvarı, kapılar
wall_run(T,9800,10000,9800,t, gaps=[(1500,2400),(5200,6100),(8200,9100)])  # koridor kuzey duvarı
wall_run(4500,T,4500,8000,t)                                   # güneyde iki ofis
wall_run(4000,9950,4000,H-T,t)                                 # kuzeyde toplantı / müdür
wall_run(7500,9950,7500,H-T,t)                                 # kuzeyde WC
# --- kolonlar (depo, 8 m aks)
for x in (14000, 22000, 30000):
    for y in (6000, 14000):
        pl([(x-200,y-200),(x+200,y-200),(x+200,y+200),(x-200,y+200)],"A-KOLON",True)
        hatch = msp.add_hatch(color=1, dxfattribs={"layer":"A-KOLON"}); hatch.paths.add_polyline_path([(x-200,y-200),(x+200,y-200),(x+200,y+200),(x-200,y+200)])
# --- kapı bloğu (90 cm, yay)
for name, w in (("KAPI90",900),("KAPI120",1200)):
    b = doc.blocks.new(name); b.add_line((0,0),(w,0)); b.add_arc((0,0),w,0,90); b.add_line((0,0),(0,w))
for (x,y,rot,name) in [(1500,8000,0,"KAPI90"),(6000,8000,0,"KAPI90"),(1500,9950,0,"KAPI90"),(5200,9950,0,"KAPI90"),(8200,9950,0,"KAPI90"),
                       (26000,T,0,"KAPI90"),(T,3000,90,"KAPI120")]:
    msp.add_blockref(name,(x,y),dxfattribs={"layer":"A-KAPI","rotation":rot})
# yükleme kapısı (seksiyonel, çizgi)
pl([(18000,-300),(22000,-300)],"A-KAPI")
# --- pencereler (dış duvar ortasında üçlü çizgi)
for x0 in (1000, 5500, 11000, 15000, 24000, 28000):
    for k in (0.3,0.5,0.7): ln((x0,H-T*(1-k)),(x0+1800,H-T*(1-k)),"A-PENCERE")
# --- raflar (depo, 1.1 m derin, 2.8 m koridor)
for i in range(5):
    x = 11500 + i*3900
    for half in ((T+1500, 8200),(10600, H-T-1500)):
        pl([(x,half[0]),(x+1100,half[0]),(x+1100,half[1]),(x,half[1])],"A-RAF",True)
        pl([(x+550,half[0]),(x+550,half[1])],"A-RAF")
# --- ofis mobilyası
for (x,y) in [(1200,1500),(1200,4500),(5500,1500),(5500,4500)]:
    pl([(x,y),(x+1600,y),(x+1600,y+800),(x,y+800)],"A-MOBILYA",True)
    msp.add_circle((x+800,y+1200),300,dxfattribs={"layer":"A-MOBILYA"})
pl([(1000,13000),(3000,13000),(3000,17000),(1000,17000)],"A-MOBILYA",True)  # toplantı masası
# --- yazılar
for txt,(x,y) in [("OFIS 1",(1800,6500)),("OFIS 2",(6500,6500)),("KORIDOR",(4000,8700)),("TOPLANTI",(1200,18500)),
                  ("MUDUR",(5000,18500)),("WC",(8300,18500)),("DEPO",(20000,10000)),("YUKLEME",(19300,1200))]:
    msp.add_text(txt, height=350, dxfattribs={"layer":"A-YAZI"}).set_placement((x,y))
# --- akslar ve ölçüler
for x in (14000,22000,30000): ln((x,-2000),(x,H+1500),"A-AKS")
msp.add_linear_dim(base=(0,-1500), p1=(0,0), p2=(W,0), dxfattribs={"layer":"A-OLCU"}).render()
msp.add_linear_dim(base=(-1500,0), p1=(0,0), p2=(0,H), angle=90, dxfattribs={"layer":"A-OLCU"}).render()
out = sys.argv[1]; doc.saveas(out); print("yazıldı", out)
