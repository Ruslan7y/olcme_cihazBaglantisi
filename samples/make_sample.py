"""Test için örnek bir kat planı (DXF, santimetre) üretir: 3 oda + koridor, kapılar, mobilya, yazılar."""
import sys
from pathlib import Path

import ezdxf

out = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).with_name("ornek_plan.dxf"))
doc = ezdxf.new("R2010", setup=True)
doc.header["$INSUNITS"] = 5  # cm
for name, color in (("DUVAR", 7), ("KAPI", 3), ("PENCERE", 4), ("MOBILYA", 8), ("YAZI", 2), ("OLCU", 1)):
    doc.layers.add(name, color=color)
msp = doc.modelspace()
T = 20  # duvar kalınlığı (cm)


def wall_rect(x0, y0, x1, y1):
    msp.add_lwpolyline([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], close=True, dxfattribs={"layer": "DUVAR"})


# Dış duvar (çift çizgi) 1800 x 1200 cm, giriş kapısı boşluğu alt duvarda 800-900
outer = [(0, 0), (1800, 0), (1800, 1200), (0, 1200)]
inner = [(T, T), (1800 - T, T), (1800 - T, 1200 - T), (T, 1200 - T)]
# dış hat: kapı boşluğu bırakılarak çizilir
msp.add_lwpolyline([(900, 0), (1800, 0), (1800, 1200), (0, 1200), (0, 0), (800, 0)], dxfattribs={"layer": "DUVAR"})
msp.add_lwpolyline([(900, T), (1800 - T, T), (1800 - T, 1200 - T), (T, 1200 - T), (T, T), (800, T)], dxfattribs={"layer": "DUVAR"})
msp.add_line((800, 0), (800, T), dxfattribs={"layer": "DUVAR"})
msp.add_line((900, 0), (900, T), dxfattribs={"layer": "DUVAR"})

# İç duvarlar (tek kalın blok olarak kapalı dikdörtgenler, kapı boşluklu)
# Yatay koridor duvarı y=700..720, x=20..1780, kapı boşlukları 300-390, 1100-1190
for x0, x1 in ((T, 300), (390, 1100), (1190, 1800 - T)):
    wall_rect(x0, 700, x1, 700 + T)
# Dikey bölme x=600..620 (y=720..1180) ve x=1200..1220
wall_rect(600, 720, 620, 1200 - T)
wall_rect(1200, 720, 1220, 1200 - T)
# Alt bölgede depo bölmesi x=1300..1320, y=20..450 + kapı boşluğu 450..540
wall_rect(1300, T, 1320, 450)
wall_rect(1300, 540, 1320, 700)

# Kapılar (blok olarak) - '0' katmanında çizilip KAPI katmanına yerleştirilir
door = doc.blocks.new("KAPI90")
door.add_line((0, 0), (90, 0))
door.add_arc((0, 0), 90, 0, 90)
door.add_line((0, 0), (0, 90))
msp.add_blockref("KAPI90", (300, 720), dxfattribs={"layer": "KAPI"})
msp.add_blockref("KAPI90", (1100, 720), dxfattribs={"layer": "KAPI"})
msp.add_blockref("KAPI90", (800, T), dxfattribs={"layer": "KAPI"})

# Pencereler
for x in (150, 900, 1500):
    msp.add_line((x, 1200 - T / 2), (x + 120, 1200 - T / 2), dxfattribs={"layer": "PENCERE"})

# Mobilya: raflar ve masa
for i in range(4):
    msp.add_lwpolyline([(1400, 80 + i * 150), (1740, 80 + i * 150), (1740, 130 + i * 150), (1400, 130 + i * 150)],
                       close=True, dxfattribs={"layer": "MOBILYA"})
msp.add_circle((300, 950), 60, dxfattribs={"layer": "MOBILYA"})

msp.add_text("OFIS 1", height=30, dxfattribs={"layer": "YAZI"}).set_placement((250, 1050))
msp.add_text("DEPO", height=30, dxfattribs={"layer": "YAZI"}).set_placement((1450, 600))
dim = msp.add_linear_dim(base=(0, -100), p1=(0, 0), p2=(1800, 0), dxfattribs={"layer": "OLCU"})
dim.render()

doc.saveas(out)
print("yazıldı:", out)
