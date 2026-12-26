# Placard atlas (2048 x 3072) and carbon-twill tile for the G 120TP cabin: placard.py <outdir>. Regions are listed in make_g120tppit.mjs.
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
D = sys.argv[1]; W, H = 2048, 3072; S = 2
im = Image.new('RGB', (W * S, H * S), (13, 13, 14)); d = ImageDraw.Draw(im); WH = (222, 224, 224); YE = (236, 178, 22)
def F(px, b=True):
    for n in (('arialnb.ttf', 'arialbd.ttf') if b else ('arialn.ttf', 'arial.ttf')):
        try: return ImageFont.truetype(n, int(px * S))
        except OSError: pass
def t(x, y, s, px=22, c=WH, a='mm', b=True):
    for i, l in enumerate(s.split('\n')): d.text((x * S, (y + i * px * 1.02) * S), l, fill=c, font=F(px, b), anchor=a)
R = lambda x0, y0, x1, y1, **k: d.rectangle((x0 * S, y0 * S, x1 * S, y1 * S), **k)
RR = lambda x0, y0, x1, y1, r, **k: d.rounded_rectangle((x0 * S, y0 * S, x1 * S, y1 * S), r * S, **k)
LN = lambda x0, y0, x1, y1, w=2, c=WH: d.line((x0 * S, y0 * S, x1 * S, y1 * S), fill=c, width=int(w * S))
def screw(x, y, r=9): d.ellipse(((x - r) * S, (y - r) * S, (x + r) * S, (y + r) * S), fill=(38, 39, 41)); LN(x - 5, y - 5, x + 5, y + 5, 2, (8, 8, 8)); LN(x - 5, y + 5, x + 5, y - 5, 2, (8, 8, 8))
# right switch panel 0,0 1560x360 (4 px / mm)
RR(40, 40, 1430, 320, 22, outline=(150, 152, 152), width=3 * S)
for i, (n, hi, lo) in enumerate([('IGN &\nSTART', '', 'BLOW'), ('CONT\nIGN', 'ON', 'OFF'), ('PROP\nGOV', '', 'TEST'), ('AVIONICS\nMASTER', 'ON', 'OFF'), ('EXTERNAL\nPOWER', 'ON', 'OFF'), ('FUEL\nPUMP', 'ON', 'AUTO'), ('GEN', 'ON', 'RESET'), ('BAT', 'ON', 'OFF')]):
    x = 126 + i * 172; t(x, 72, n, 27); t(x, 134, hi, 22); t(x, 272, lo, 24)
for x in (18, 1542): screw(x, 22); screw(x, 338)
# left switch panel 0,360
o = 360; t(100, o + 70, 'PANEL\nLIGHTS', 27)
for i, n in enumerate(['BEACON', 'NAV', 'STROBE', 'LANDING', 'TAXI', 'PITOT\nHEAT']):
    x = 268 + i * 145; t(x, o + 72, n, 27); t(x, o + 134, 'ON', 22); t(x, o + 272, 'OFF', 24)
RR(1118, o + 30, 1290, o + 330, 12, outline=WH, width=3 * S)
for x0 in (1124, 1250):
    m = Image.new('L', im.size, 0); q = ImageDraw.Draw(m); q.rectangle((x0 * S, (o + 60) * S, (x0 + 34) * S, (o + 300) * S), fill=255); st = Image.new('RGB', im.size, YE); q2 = ImageDraw.Draw(st)
    for k in range(-2, 12): y = (o + 60 + k * 30) * S; q2.polygon([(x0 * S, y), ((x0 + 34) * S, y - 26 * S), ((x0 + 34) * S, y - 11 * S), (x0 * S, y + 15 * S)], fill=(12, 12, 12))
    im.paste(st, mask=m)
t(1204, o + 46, 'ELT', 26); t(1204, o + 116, 'ON', 22); t(1204, o + 276, 'ARM', 24)
RR(1336, o + 30, 1530, o + 330, 8, outline=(70, 72, 74), width=2 * S, fill=(18, 18, 19)); R(1352, o + 50, 1470, o + 130, fill=(3, 4, 4)); t(1430, o + 170, 'UTC  ET', 20, (230, 120, 40)); t(1430, o + 300, 'CLOCK', 20)
# breaker rows: right 0,720 left 0,1000 (1560x280)
A = [['STBY\nINSTR', 'GYRO', 'NAV 1\nGPS', 'XPDR', 'COM 1', 'ADC\n1', 'AHRS 1', 'MFD 1', 'PFD 1', 'AUDIO'], ['PITCH\nTRIM', 'ROLL\nTRIM', 'STALL\nWARN', 'FUEL\nPUMP', 'AUTO\nPILOT', 'PROP\nGOV', 'TAXI\nLIGHT', 'LAND\nLIGHT', 'STROBE', 'NAV\nLIGHT']]
B = [['BUS\nTIE', 'BAT', 'GEN', 'AHRS 2', 'ADC\n2', 'PFD 2', 'MFD 2', 'COM 2', 'NAV 2', 'ELT'], ['PITOT\nHEAT', 'PANEL\nLIGHTS', 'ENG\nINSTR', 'IGN', 'START', 'GEAR\nCTRL', 'GEAR\nIND', 'FLAPS', 'HYD\nPUMP', 'BEACON']]
for oy, T in ((720, A), (1000, B)):
    for r, row in enumerate(T):
        for i, n in enumerate(row): t(86 + i * 154, oy + 88 + r * 140, n, 23)
    LN(20, oy + 139, 1540, oy + 139, 2, (60, 61, 63))
# tray 0,1280 720x960 (4 px / mm): throttle x 150, condition 370, trim 500, flaps 620; y grows aft
o = 1280; LN(262, o + 40, 262, o + 880, 3); LN(450, o + 40, 450, o + 880, 3); LN(548, o + 40, 548, o + 880, 3)
for x in (92, 208):
    for k, c in enumerate('MAX'): t(x, o + 60 + k * 28, c, 27)
    for k, c in enumerate('IDLE'): t(x, o + 420 + k * 28, c, 27)
    for k, c in enumerate('REVERSE'): t(x, o + 600 + k * 30, c, 27)
for x in (312, 428):
    for k, c in enumerate('RUN'): t(x, o + 110 + k * 28, c, 27)
    for k, c in enumerate('CUTOFF'): t(x, o + 330 + k * 28, c, 27)
for k in range(17): LN(468, o + 80 + k * 30, 484 if k % 4 else 492, o + 80 + k * 30, 5, YE); LN(514 if k % 4 else 506, o + 80 + k * 30, 530, o + 80 + k * 30, 5, YE)
t(499, o + 50, 'NOSE DN', 21); t(499, o + 590, 'NOSE UP', 21); R(466, o + 306, 532, o + 334, outline=(60, 220, 80), width=3 * S)
t(634, o + 60, 'FLAPS', 30); t(676, o + 120, 'UP', 25); t(676, o + 340, 'T/O', 25); t(676, o + 560, 'LDG', 25)
t(150, o + 900, 'THROTTLE', 30); t(358, o + 900, 'CONDITION', 30); t(499, o + 900, 'TRIM', 26); t(634, o + 900, 'FLAPS', 30)
# bezel 740,1280 890x1260 (5 px / mm): name, knob legends
R(740, 1280, 1630, 2540, fill=(17, 17, 18)); 
for x in (764, 1606):
    for y in (1304, 2516): screw(x, y)
t(890, 1312, 'EFIS', 26, (150, 152, 154))
for i, n in enumerate(['BRT', 'MENU', 'HDG', 'BARO']): t(860 + i * 218, 2526, n, 20)
# standby bezel 1640,700 .. 408x480
R(1640, 700, 2048, 1180, fill=(17, 17, 18)); t(1844, 1160, 'STBY', 22)
# gear panel 1580,0 360x660 (6 px / mm)
R(1580, 0, 1940, 660, fill=(10, 10, 11)); RR(1590, 10, 1930, 650, 10, outline=(80, 82, 84), width=2 * S)
for x in (1604, 1916):
    for y in (24, 636): screw(x, y, 8)
t(1760, 104, 'NOSE', 22); t(1650, 210, 'LEFT', 22); t(1870, 210, 'RIGHT', 22); t(1650, 300, 'UP', 28); t(1650, 470, 'DOWN', 28); t(1870, 600, 'MUTE', 24); t(1650, 628, 'UNSAFE', 20); t(1880, 390, '180 KT\nMAX', 21)
# autopilot 0,2560 1160x384 (8 px / mm)
R(0, 2560, 1160, 2944, fill=(15, 15, 16))
for x in (30, 1130):
    for y in (2660, 2850): screw(x, y, 15)
t(1050, 2580, 'S-TEC style', 1); 
# key glyphs 1180,2560: left arrow, right arrow (64 px cells); striped handle 1320,2560 380x120; button legends 0,2960 (10 cells 190x100)
d.polygon([(1192 * S, 2592 * S), (1222 * S, 2574 * S), (1222 * S, 2610 * S)], fill=WH); d.polygon([(1294 * S, 2592 * S), (1264 * S, 2574 * S), (1264 * S, 2610 * S)], fill=WH)
R(1320, 2560, 1700, 2680, fill=(238, 150, 14))
for k in range(-1, 9): x = 1320 + k * 52 + 120; d.polygon([(max(x, 1440) * S, 2680 * S), (min(x + 24, 1700) * S, 2680 * S), (min(x + 60, 1700) * S, 2560 * S), (min(max(x + 36, 1440), 1700) * S, 2560 * S)], fill=(14, 14, 14))
t(1382, 2620, 'MOR', 44, (14, 14, 14))
for i, n in enumerate(['HDG', 'NAV', 'AP', 'ALT', 'VS', 'APR', '', 'DN', 'IAS', 'UP']): RR(i * 190 + 4, 2964, i * 190 + 186, 3056, 10, fill=(24, 24, 25)); t(i * 190 + 95, 3010, n, 52)
im.resize((W, H), Image.LANCZOS).save(f'{D}/placard.png')
# 2x2 twill, 64 px
n = 64; y, x = np.mgrid[0:n, 0:n]; c = 16; cx, cy = x // c, y // c; warp = ((cx + cy) % 4) < 2; u = np.where(warp, (x % c) / c, (y % c) / c); v = 24 + 26 * np.sin(np.pi * u) + np.where(warp, 5, 0) + 3 * np.sin((np.where(warp, y, x)) * 1.6)
Image.fromarray(np.clip(np.dstack([v, v, v * 1.02]), 0, 255).astype(np.uint8)).resize((128, 128), Image.BICUBIC).save(f'{D}/carbon.png')
