#!/usr/bin/env python3
"""Сведение звука ролика по журналу событий: музыка, атмосфера, эффекты.

python3 tools/mix.py  ->  zvuk/panel/{music,ambience,effects}.wav|m4a, zvuk/mix.wav,
                         zvuk/журнал_звуков.md, zvuk/источники.md
Все записи — настоящие (Epidemic Sound). Код только режет, сдвигает, меняет высоту и громкость.
"""
import math, os, subprocess, json
import numpy as np
from scipy.signal import fftconvolve, butter, sosfilt

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'zvuk', 'src')
OUT = os.path.join(ROOT, 'zvuk')
SR, DUR, FPS = 48000, 60.0, 60
K = 1.2                      # показ медленнее сцены в 1,2 раза (как SLOWK в src/scene.js): ролик 72 с
N = int(SR * DUR)            # длина в времени сцены (музыка, атмосфера, сплошные слои — потом растягиваются)
NV = int(round(SR * DUR * K))  # длина ролика: короткие эффекты кладутся сразу сюда, в момент события × K
rng = np.random.default_rng(20261130)

def load(name):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(SRC, name + '.wav'), '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).astype(np.float64)
_cache = {}
def S(name):
    if name not in _cache: _cache[name] = load(name)
    return _cache[name]

def env_rms(x, win=480):
    m = (x ** 2).mean(1)
    return np.sqrt(np.convolve(m, np.ones(win) / win, 'same'))
def onset(x, thr=0.12):
    e = env_rms(x); i = int(np.argmax(e > thr * e.max())); return max(0, i - 96)
def peak_index(x):
    return int(np.argmax(env_rms(x, 2400)))
def resample(x, p):
    if abs(p - 1) < 1e-6: return x
    n = int(len(x) / p); t = np.arange(n) * p; i = np.clip(t.astype(np.int64), 0, len(x) - 2); f = (t - i)[:, None]
    return x[i] * (1 - f) + x[i + 1] * f
def fades(x, fi=0.008, fo=0.12):
    n = len(x); a = np.ones(n)
    k = min(n, max(1, int(fi * SR))); a[:k] *= np.sin(np.linspace(0, np.pi / 2, k)) ** 2
    k2 = min(n, max(1, int(fo * SR))); a[n - k2:] *= np.cos(np.linspace(0, np.pi / 2, k2)) ** 2
    return x * a[:, None]
def panb(x, p):
    th = (p + 1) * np.pi / 4
    return np.stack([x[:, 0] * math.cos(th) * math.sqrt(2), x[:, 1] * math.sin(th) * math.sqrt(2)], 1)
def lowpass(x, fc, order=2):
    sos = butter(order, fc, 'low', fs=SR, output='sos'); return sosfilt(sos, x, axis=0)
def highpass(x, fc, order=2):
    sos = butter(order, fc, 'high', fs=SR, output='sos'); return sosfilt(sos, x, axis=0)
def curve(points, n=N):
    """кусочно-линейная автоматизация в дБ: [(t, dB), ...] -> множитель по сэмплам"""
    ts = np.array([p[0] for p in points]); ds = np.array([p[1] for p in points])
    t = np.arange(n) / SR
    return 10 ** (np.interp(t, ts, ds) / 20)

journal = []
def place(bus, name, t, db, pan=0.0, pitch=1.0, what='', start=None, dur=None, fi=0.008, fo=0.12, lp=None, align='onset', reverse=False, busname='Эффекты'):
    x = S(name)
    if reverse: x = x[::-1]
    if start is not None: x = x[int(start * SR):]
    elif align == 'onset': x = x[onset(x):]
    if pitch != 1: x = resample(x, pitch)
    shift = 0
    if align == 'peak': shift = peak_index(x)
    if dur: x = x[:int(dur * SR)]
    if lp: x = lowpass(x, lp)
    x = fades(x, fi, fo) * 10 ** (db / 20)
    x = panb(x, pan)
    i0 = int(round(t * K * SR)) - shift   # время сцены → время ролика; сам звук не растягивается
    a = max(0, i0); b = min(len(bus), i0 + len(x))
    if b > a: bus[a:b] += x[a - i0:b - i0]
    journal.append((t, round(t * FPS), what or name, name, db, pan, pitch, busname))

music = np.zeros((N, 2)); amb = np.zeros((N, 2)); fxc = np.zeros((N, 2)); fx = np.zeros((NV, 2))   # fxc — сплошные слои эффектов во времени сцены
def stretch(x, k):   # растянуть по времени в k раз без смены высоты (rubberband), проверено: сдвиг атак ≤ 15 мс
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-af', f'rubberband=tempo={1 / k:.6f}:transients=crisp:detector=compound:channels=together:pitchq=quality', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-'], input=x.astype(np.float32).tobytes(), capture_output=True, check=True).stdout
    y = np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64); n = int(round(len(x) * k))
    return np.pad(y, ((0, max(0, n - len(y))), (0, 0)))[:n]

# ---------------------------------------------------------------- музыка: монтаж по тактам (130 BPM, такт 1.846 с)
track = S('music_full')
parts = [(0.0, 9.09, 49.70), (40.61, 81.08, 95.85), (55.38, 158.62, 163.24)]
XF = 0.04
for k, (vs, ta, tb) in enumerate(parts):
    a0 = int((ta - XF) * SR); a1 = int((tb + XF) * SR); seg = track[a0:a1].copy()
    n = len(seg); w = np.ones(n); kx = int(2 * XF * SR)
    if k > 0: w[:kx] = np.sin(np.linspace(0, np.pi / 2, kx)) ** 2
    if k < len(parts) - 1: w[n - kx:] = np.cos(np.linspace(0, np.pi / 2, kx)) ** 2
    seg *= w[:, None]
    i0 = int(round((vs - XF) * SR)); a = max(0, i0); b = min(N, i0 + n)
    music[a:b] += seg[a - i0:b - i0]
mus_auto = curve([(0, -60), (0.9, 0), (7.9, 0), (8.0, -7), (8.6, -5), (9.18, -4), (9.24, 0), (46.9, 0), (47.55, -6), (47.64, -32), (47.97, -32), (48.0, -3), (48.25, 0), (58.4, 0), (60, -60)])
music *= mus_auto[:, None] * 10 ** (-5 / 20)
journal.append((0.0, 0, 'Музыка: A Tiny Spark — вступление (трек 9.09–49.70 с)', 'music_full', 0, 0, 1, 'Музыка'))
journal.append((9.23, 277, 'Музыка: вход бита — выход из замедления', 'music_full', 0, 0, 1, 'Музыка'))
journal.append((40.61, 1218, 'Музыка: склейка на границе такта (трек 81.08 с)', 'music_full', 0, 0, 1, 'Музыка'))
journal.append((48.0, 1440, 'Музыка: кульминация — вспышка павильона', 'music_full', 0, 0, 1, 'Музыка'))
journal.append((55.38, 1661, 'Музыка: переход к финальной ноте (трек 158.62 с)', 'music_full', 0, 0, 1, 'Музыка'))
journal.append((57.23, 1717, 'Музыка: финальная нота под телефоном', 'music_full', 0, 0, 1, 'Музыка'))

# ---------------------------------------------------------------- атмосфера
city = highpass(S('citynight'), 110)
city = np.concatenate([city, city])[:N] if len(city) < N else city[:N]
amb += 10 ** (-3 / 20) * city * curve([(0, -60), (0.6, -21), (7.9, -21), (8.0, -27), (9.2, -27), (9.3, -21), (47.5, -21), (47.65, -30), (48.0, -22), (53, -22), (55, -40), (60, -60)])[:, None]
crowd = highpass(S('crowd')[int(20 * SR):int(20 * SR) + N], 140)
amb += 10 ** (2 / 20) * crowd * curve([(0, -80), (12.4, -80), (14.0, -30), (19, -23), (22.5, -19), (26, -21), (28, -27), (31, -29), (39, -22), (46, -20), (47.55, -20), (47.65, -36), (48.0, -21), (48.6, -16), (53, -19), (57, -30), (60, -60)])[:, None]   # толпа слышна, как только появилась в кадре
journal.append((0.0, 0, 'Атмосфера: ночной город вдали (весь ролик)', 'citynight', -21, 0, 1, 'Атмосфера'))
journal.append((13.0, 390, 'Атмосфера: гул толпы, идущей за искрой (с 13 с, громче вблизи)', 'crowd', -21, 0, 1, 'Атмосфера'))

# замедление: музыка и атмосфера глохнут (срезаем верх), как будто время вязнет
slow = np.clip((np.arange(N) / SR - 8.0) / 0.06, 0, 1) * np.clip((9.23 - np.arange(N) / SR) / 0.08, 0, 1)
for bus in (music, amb):
    lpv = lowpass(bus, 520, 2); bus[:] = bus * (1 - slow[:, None]) + lpv * slow[:, None]

# ---------------------------------------------------------------- эффекты
def h1(n):
    s = math.sin(n * 127.1 + 311.7) * 43758.5453; return s - math.floor(s)
def neon_v(t):   # повторяет мигание вывески в сцене (neonFn)
    if t >= 48.0: return 1.0
    h = h1(math.floor(t * 14) * 1.37 + 0.5); h2 = h1(math.floor(t * 3.1) * 7.7 + 2.0)
    v = 0.9 + 0.25 * h
    if h2 < 0.32 and h < 0.6: v = 0.06
    if t > 47.55: v *= 0.12
    return v
neon = S('neon'); neon = np.concatenate([neon, neon])[:N]
tt = np.arange(N) / SR
vv = np.array([neon_v(x) for x in np.arange(0, DUR, 0.001)]); vv = np.interp(tt, np.arange(len(vv)) * 0.001, vv)
vv = np.convolve(vv, np.ones(96) / 96, 'same')
neon_env = curve([(0, -60), (0.15, -19), (2.6, -21), (5.3, -33), (8, -38), (47.4, -42), (47.6, -60), (48.0, -26), (52, -30), (55, -60)])
fxc += neon * (vv * neon_env)[:, None]
journal.append((0.0, 0, 'Гул неоновой вывески «ОТКРЫТО», мигает вместе с картинкой', 'neon', -19, 0, 1, 'Эффекты'))
prev = neon_v(0); clicks = 0
for x in np.arange(0.02, 8.0, 1 / 600):
    v = neon_v(x)
    if (prev > 0.5) != (v > 0.5) and clicks < 14:
        place(fx, 'switch2', x, -10 + rng.uniform(-1.5, 1), pan=-0.1, pitch=1.7 + rng.uniform(-0.1, 0.1), what='щелчок реле неона', dur=0.12, fo=0.05); clicks += 1
    prev = v
# надписи
# надписи: у каждой свой звук, без одинаковых пар
cap = [(2.7, 'whooshB', 'boom2', 1.0, -13), (5.35, 'whooshA', 'switch1', 0.55, -10), (10.6, 'whooshC', None, 1.0, -15), (29.6, 'whooshB', 'boom1', 0.95, -11), (39.7, 'whooshA', 'switch2', 0.7, -8), (49.2, 'whooshC', 'boom1', 0.9, -13)]
for t, sw, tick, p, db in cap:
    place(fx, sw, t + 0.06, db - 5, pan=rng.uniform(-0.2, 0.2), pitch=1.1, what='надпись: вдох воздуха', align='peak', reverse=True)
    if tick: place(fx, tick, t, db - 2, pan=rng.uniform(-0.15, 0.15), pitch=p, what='появление надписи', align='peak', dur=0.4, fo=0.2)
place(fx, 'shimmer', 10.25, -13, pitch=0.95, what='появление «talab» (сияние)', fo=0.9)
place(fx, 'boom1', 10.25, -14, pitch=0.95, what='появление «talab» (толчок)', align='peak', fo=0.2)
for t, p, db in [(54.0, 1.15, -10), (54.3, 1.3, -11), (54.6, 1.05, -9), (55.0, 1.45, -12)]:   # карточка — на долю раньше
    place(fx, 'whooshB', t + 0.04, db - 6, pan=rng.uniform(-0.12, 0.12), pitch=1.3, what='строка финальной карточки: вдох', align='peak', reverse=True)
    place(fx, 'switch1', t - 0.02, db, pan=rng.uniform(-0.12, 0.12), pitch=p * 0.7, what='строка финальной карточки ложится на доску', dur=0.25, fo=0.1)
# неисправная буква вывески сыплет искрами (в сцене — 0,32 и 1,62 с)
for t in (0.32, 1.62):
    place(fx, 'sparks', t, -12, pan=0.25, pitch=1.3, what='искры с неисправной буквы вывески', dur=0.7, fo=0.3)
# падение искры и удар
place(fx, 'riser', 8.0 - 2.6, -19, start=5.41 - 2.6, what='нарастание перед ударом', fi=0.6, fo=0.05)
place(fx, 'whooshC', 7.3, -13, pan=0.15, pitch=0.62, what='свист падения искры (шар в кадре с 7,5 с)', fi=0.25, fo=0.1, dur=0.75)
place(fx, 'fireball', 7.9, -13, pan=0.2, what='искра падает с неба', align='peak', fo=0.2)
place(fx, 'whooshC', 7.5, -22, pan=0, pitch=1.0, what='камера рывком смотрит вверх', align='peak')
place(fx, 'boom1', 7.985, -3, what='УДАР искры о площадь (тело)', fo=0.8)
place(fx, 'boom2', 7.985, -9, pitch=0.9, what='удар (атака)', fo=0.6)
place(fx, 'ignite', 7.985, -12, pitch=0.85, what='огненный выброс при ударе', fo=0.6)
place(fx, 'sparks', 8.02, -17, pan=0.1, what='искры разлетаются', dur=1.6, fo=0.6)
place(fx, 'subwhoosh', 8.03, -12, pitch=0.55, what='замедление: время вязнет', dur=1.25, fi=0.05, fo=0.4)
place(fx, 'whooshA', 9.23, -17, pitch=0.9, what='выход из замедления', align='peak', reverse=True)
place(fx, 'boom1', 9.68, -9, pitch=1.05, what='отскок искры (удар о камень)', align='peak', fo=0.4)
place(fx, 'sparks', 9.69, -16, pitch=1.1, what='искры при отскоке', dur=0.5, fo=0.25)
place(fx, 'boom1', 9.90, -13, pitch=1.15, what='второй отскок', align='peak', fo=0.3)
# замах и рывок искры перед погоней (в сцене: откат 11,4–11,9 с, срыв на доле 12,0 с)
place(fx, 'subwhoosh', 11.97, -16, pitch=1.25, what='замах искры: втягивание перед рывком', align='peak', reverse=True)
place(fx, 'stone', 12.0, -10, pitch=0.6, what='рывок искры (толчок о мостовую)', dur=0.5, fo=0.2)
place(fx, 'sparks', 12.02, -14, pan=-0.1, pitch=1.2, what='искры из-под искры при рывке', dur=0.6, fo=0.3)
# качение: петля, громкость и высота по скорости искры (ключи как в сцене)
S_MARK = dict(cap1In=32.8, cap1Out=43.2, cap2In=101.0, cap2Out=111.4, plazaIn=143.1, spiralEnd=208.0, end=209.8)   # из журнала сцены: «spark path»
keys = [(9.23, 0), (9.88, 1.1), (11.4, 2.45), (11.95, 2.62), (12.4, 3.6), (14.31, 8.45), (17.0, 15.6), (18.6, 20.2), (21.6, 28.4), (23.0, S_MARK['cap1In']), (25.2, S_MARK['cap1Out']), (27.0, S_MARK['cap1Out'] + 6), (31.5, S_MARK['cap1Out'] + 26), (34.5, S_MARK['cap1Out'] + 42), (36.6, S_MARK['cap2In']), (39.0, S_MARK['cap2Out']), (41.5, S_MARK['cap2Out'] + 10), (44.0, S_MARK['plazaIn']), (45.2, S_MARK['plazaIn'] + 22), (46.4, S_MARK['plazaIn'] + 44), (47.2, S_MARK['spiralEnd'] - 4), (47.75, S_MARK['end'] - 0.25), (48.0, S_MARK['end'])]
kt = np.array([k[0] for k in keys]); ks = np.array([k[1] for k in keys])
speed = np.interp(tt, (kt[:-1] + kt[1:]) / 2, np.diff(ks) / np.diff(kt))
speed = np.convolve(speed, np.ones(SR // 5) / (SR // 5), 'same')
roll = S('roll'); roll = roll[onset(roll):]
loopn = len(roll) - int(0.5 * SR); xf = int(0.5 * SR)
big = np.zeros((N * 2, 2)); pos = 0
while pos < len(big) - len(roll):
    seg = roll.copy(); seg[:xf] *= np.linspace(0, 1, xf)[:, None]; seg[-xf:] *= np.linspace(1, 0, xf)[:, None]
    big[pos:pos + len(seg)] += seg; pos += loopn
pitch = 0.78 + 0.5 * np.clip(speed / 16, 0, 1)
ph = np.cumsum(pitch); ph = np.clip(ph, 0, len(big) - 2); i = ph.astype(np.int64); f = (ph - i)[:, None]
rollbed = big[i] * (1 - f) + big[i + 1] * f
gain = np.where((tt > 9.85) & (tt < 47.7), 10 ** ((-31 + 12 * np.clip(speed / 14, 0, 1)) / 20), 0)   # качение тише треска огня (+3 дБ: герой не тише щелчков)
gain = np.convolve(gain, np.ones(2400) / 2400, 'same')
fxc += lowpass(rollbed, 6500) * gain[:, None]
journal.append((9.9, 297, 'Качение искры (громкость и высота по скорости) — до 47.7 с', 'roll', -20, 0, 1, 'Эффекты'))
crk = S('sparks'); crk = crk[onset(crk):]; crk = np.concatenate([crk, crk[::-1], crk, crk[::-1]] * 12)[:N]
cgain = np.where((tt > 9.9) & (tt < 47.7), 10 ** ((-23 + 9 * np.clip(speed / 14, 0, 1)) / 20), 0)   # искра звучит огнём (+2 дБ)
cgain = np.convolve(cgain, np.ones(2400) / 2400, 'same')
fxc += highpass(crk, 900) * cgain[:, None]
journal.append((9.9, 297, 'Огненный треск плазмы искры (громкость по скорости) — до 47.7 с', 'sparks', -24, 0, 1, 'Эффекты'))
# ворота вырастают и вспыхивают
for k, t in enumerate([12.92, 17.54, 20.31]):   # ворота встают на долях за ~1,4 с до проезда искры
    place(fx, 'stone', t, -9, pan=-0.2 + 0.2 * k, pitch=0.85 + 0.05 * k, what=f'ворота {k + 1} вырастают из асфальта', dur=0.7, fo=0.25)
    place(fx, 'switch1', t, -10, pan=-0.2 + 0.2 * k, pitch=0.5, what=f'ворота {k + 1}: механический щелчок', dur=0.3, fo=0.1)
for k, t in enumerate([14.31, 18.46, 21.69]):
    place(fx, 'flyby', t + 0.08, -13, pan=0.25 * (1 if k % 2 else -1), pitch=1.0 + 0.06 * k, what='искра проносится под воротами', align='peak')
    place(fx, 'switch1', t, -10, pitch=0.75 - 0.04 * k, what=f'ворота {k + 1} зажигаются (щелчок)', dur=0.5, fo=0.2)
    place(fx, 'sparks', t + 0.02, -10, pan=0.1, pitch=1.1, what='искры с балки ворот', dur=0.7, fo=0.35)
# фонари включаются цепочкой
k = 0
lamp_r = np.random.default_rng(31); lt = []; x = 12.25
while x < 22.3: lt.append(x); x += lamp_r.uniform(0.5, 1.7)
x = 34.7
while x < 36.6: lt.append(x); x += lamp_r.uniform(0.45, 1.1)
for t in lt:
    nm = ['switch1', 'switch2'][lamp_r.integers(0, 2)]
    place(fx, nm, float(t), -9 + lamp_r.uniform(-1.0, 1.0) - (1 if nm == 'drop' else 0), pan=lamp_r.uniform(-0.3, 0.3), pitch=(1.6 if nm == 'drop' else 1.0) + lamp_r.uniform(-0.15, 0.2), what='фонарь включается', dur=0.25, fo=0.1); k += 1
# пролёты камеры
for t, nm, db, pn, p in [(2.5, 'whooshB', -27, -0.2, 0.9), (5.2, 'whooshC', -27, 0.2, 0.85), (12.75, 'flyby', -15, 0.3, 0.95), (15.1, 'whooshB', -24, -0.3, 1.1),
                         (17.55, 'whooshA', -22, 0.2, 0.9), (20.6, 'whooshA', -20, -0.2, 1.0), (23.08, 'whooshB', -21, 0.3, 0.95), (27.3, 'whooshC', -22, -0.2, 0.8),
                         (33.2, 'whooshA', -18, 0.1, 0.9), (34.6, 'whooshB', -22, -0.3, 1.05), (37.38, 'whooshC', -21, 0.25, 0.9), (39.7, 'whooshA', -23, -0.2, 1.1),
                         (44.3, 'whooshC', -22, 0.0, 0.85), (47.0, 'whooshB', -24, 0.2, 0.9), (48.6, 'subwhoosh', -15, 0.0, 0.8), (50.8, 'whooshC', -24, 0.0, 0.7)]:
    place(fx, nm, t, db, pan=pn, pitch=p, what='пролёт камеры', align='peak')
# минарет: фонарь загорается, когда искра входит в вираж (доля 23,08)
place(fx, 'switch1', 21.23, -8, pan=-0.1, pitch=0.62, what='часы на башне загораются (башня в кадре)', dur=0.4, fo=0.15)
place(fx, 'shimmer', 21.25, -11, pan=-0.1, pitch=1.15, what='свечение циферблатов башни', fo=0.8)
# рулетка, дверь, ступени
for k2, (t, pn) in enumerate([(44.25, -0.55), (44.95, 0.5), (45.6, -0.45), (46.2, 0.4), (46.75, -0.3)]):
    place(fx, 'whooshC', t, -14 - k2, pan=pn, pitch=1.05 + 0.06 * k2, what='искра проносится по кольцу вокруг павильона', align='peak')
place(fx, 'door', 47.45, -7, what='двери открываются', dur=1.2, fo=0.4)
for k, t in enumerate([47.55, 47.75]):   # касания ступеней в сцене — до входа в дверь
    place(fx, 'boom1', t, -11 - 2 * k, pitch=1.1 + 0.08 * k, what='искра прыгает по ступеням', align='peak', fo=0.12)
# вспышка павильона
place(fx, 'ignite', 48.0, -4, what='ВСПЫШКА павильона (свет изнутри)', fo=1.2)
place(fx, 'boom2', 48.0, -7, pitch=0.75, what='вспышка (низ)', fo=1.0)
place(fx, 'shimmer', 48.1, -17, what='сияние купола', fo=1.5)
place(fx, 'sparks', 48.05, -22, what='искры от купола', dur=1.2, fo=0.5)
place(fx, 'whooshA', 48.35, -17, pitch=0.8, what='волна света по крестам', align='peak')
for tn in (47.6, 47.73, 47.87):   # вывеска мигает, когда искра у порога
    place(fx, 'switch2', tn, -14, pan=0.05, pitch=1.6, what='щелчок реле неона (вывеска мигает у порога)', dur=0.12, fo=0.05)
# дома уходят в доску, логотип
place(fx, 'stone', 52.6, -10, pitch=0.75, what='дома уходят в доску', dur=2.2, fo=0.8)
place(fx, 'stone', 53.3, -13, pitch=0.6, pan=0.2, what='дома уходят в доску (второй слой)', dur=1.8, fo=0.7)
place(fx, 'shimmer', 53.7, -9, what='город складывается в логотип', fo=1.5)
place(fx, 'shimmer', 57.2, -13, pitch=1.2, what='блик на логотипе под финальную ноту', fo=1.5)

for k3, t in enumerate([14.31, 18.46, 21.69]):
    place(fx, 'stone', t + 0.25, -13, pan=-0.15 + 0.15 * k3, pitch=0.8 + 0.05 * k3, what=f'ворота {k3 + 1} уходят в асфальт', dur=0.6, fo=0.25)
    place(fx, 'switch1', t + 0.25, -10, pan=-0.15 + 0.15 * k3, pitch=0.5, what=f'ворота {k3 + 1}: механический щелчок', dur=0.3, fo=0.1)
place(fx, 'whooshA', 40.61, -18, pitch=0.85, what='камера опускается за искру (порыв на склейке музыки)', align='peak')

# ударные слои в начале медленных звуков: у события есть чёткая атака в нужный кадр
place(fx, 'boom1', 44.0, -7, pitch=1.0, what='искра ударяется о кольцо площади', align='peak', fo=0.2)
place(fx, 'subwhoosh', 52.6, -9, pitch=0.7, what='дома проседают в доску (гул)', fi=0.05, fo=0.8)
place(fx, 'pop', 53.7, -8, pitch=0.7, what='город складывается в логотип (щелчок)', dur=0.5, fo=0.15)
place(fx, 'shimmer', 57.2, -12, pitch=1.4, what='блик на логотипе (звон)', fo=0.8)

# ролик медленнее сцены в K раз: музыка, атмосфера и сплошные слои растягиваются без смены высоты
music, amb = stretch(music, K), stretch(amb, K); fx += stretch(fxc, K)

# музыка и атмосфера на мгновение уступают место коротким эффектам (приглушение по журналу событий)
DUCK_SKIP = ('вдох', 'проносится по кольцу', 'щелчок реле неона', 'строка финальной карточки', 'пролёт камеры', 'Качение', 'Гул', 'нарастание', 'замедление', 'втягивание', 'волна света', 'проносится под воротами', 'падает с неба', 'рывком смотрит')
duck_db = np.zeros(NV)
att, hold, rel = int(0.008 * SR), int(0.10 * SR), int(0.16 * SR)
for (t, fr, what, name, db, pn, p, bus) in journal:
    if bus != 'Эффекты' or any(k in what for k in DUCK_SKIP): continue
    depth = 3.5 if 'фонарь включается' in what else (4.0 if db <= -11 else 2.0)   # музыка проседает меньше прежнего (было 6/5/3 дБ): без «качания»
    hd = int(0.06 * SR) if ('фонарь включается' in what or 'щелчок' in what) else hold   # частые щелчки: короче, чтобы музыка не «качалась»
    seg = np.concatenate([np.linspace(0, depth, att, endpoint=False), np.full(hd, depth), np.linspace(depth, 0, rel)])
    lo = int(t * K * SR) - att; a0 = max(0, -lo); lo = max(0, lo); seg = seg[a0:][:max(0, NV - lo)]
    duck_db[lo:lo + len(seg)] = np.maximum(duck_db[lo:lo + len(seg)], seg)
gduck = 10 ** (-duck_db / 20)
music *= gduck[:, None]; amb *= gduck[:, None]
journal.append((0.0, 0, 'Музыка и атмосфера приглушаются на 3–5 дБ на 0,1 с под каждым коротким эффектом', '-', -5, 0, 1, 'Мастер'))

# общий отзвук на эффекты (маленький зал студии)
tir = np.arange(int(0.9 * SR)) / SR
ir = np.stack([rng.standard_normal(len(tir)), rng.standard_normal(len(tir))], 1) * np.exp(-tir / 0.11)[:, None]
ir = lowpass(ir, 5000); ir /= np.sqrt((ir ** 2).sum(0, keepdims=True))
wet = np.stack([fftconvolve(fx[:, c], ir[:, c])[:NV] for c in range(2)], 1)
fx = fx + wet * 10 ** (-13 / 20)

# ---------------------------------------------------------------- громкость: общий микс к −14 LUFS, пики ≤ −1 dBTP
def write_wav(path, x):
    pcm = np.clip(x, -1, 1)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'pcm_s16le', path], input=pcm.astype(np.float32).tobytes(), check=True)
def lufs(path):
    r = subprocess.run(['ffmpeg', '-v', 'info', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
    I = float(r.split('I:')[-1].split('LUFS')[0]); tp = float(r.split('Peak:')[-1].split('dBFS')[0])
    return I, tp
from scipy.ndimage import minimum_filter1d, uniform_filter1d
def measure(x):
    tmp = os.path.join(OUT, '_tmp_mix.wav'); sc = 0.5 / max(1e-9, np.abs(x).max()); write_wav(tmp, x * sc)
    I0, _ = lufs(tmp); os.remove(tmp); return I0 - 20 * math.log10(sc)
def limiter_gain(x, ceiling_db=-1.6):
    pk = np.abs(x).max(1); need = np.minimum(1.0, 10 ** (ceiling_db / 20) / np.maximum(pk, 1e-9))
    W = int(0.004 * SR); need = minimum_filter1d(need, 4 * W + 1); need = uniform_filter1d(need, 2 * W + 1)
    R = int(0.06 * SR); rel = minimum_filter1d(need, R + 1, origin=-(R // 2)); rel = uniform_filter1d(rel, R)
    return np.minimum(need, np.maximum(rel, need * 0 + rel))
mix = music + amb + fx
g = 10 ** ((-14 - measure(mix)) / 20)
for it in range(3):
    gr = limiter_gain(mix * g)
    lev = measure(mix * g * gr[:, None])
    g *= 10 ** ((-14 - lev) / 20)
gr = limiter_gain(mix * g)
music, amb, fx = music * gr[:, None], amb * gr[:, None], fx * gr[:, None]
journal.append((0.0, 0, 'Ограничитель пиков на общем миксе (та же кривая на всех дорожках)', '-', round(20 * math.log10(g), 1), 0, 1, 'Мастер'))
os.makedirs(os.path.join(OUT, 'panel'), exist_ok=True)
for nm, bus in [('music', music), ('ambience', amb), ('effects', fx)]:
    p = os.path.join(OUT, 'panel', nm + '.wav'); write_wav(p, bus * g)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', p, '-c:a', 'aac', '-b:a', '160k', os.path.join(OUT, 'panel', nm + '.m4a')], check=True)
mix = music + amb + fx
write_wav(os.path.join(OUT, 'mix.wav'), mix * g)
I, tp = lufs(os.path.join(OUT, 'mix.wav'))
np.save(os.path.join(OUT, '_fx_env.npy'), env_rms(fx * g, 480)[::480])
np.save(os.path.join(OUT, '_bg_env.npy'), env_rms((music + amb) * g, 480)[::480])

# журнал и источники
journal.sort(key=lambda r: r[0])
with open(os.path.join(OUT, 'журнал_звуков.md'), 'w', encoding='utf-8') as f:
    f.write('# Журнал звуков (время → кадр → событие)\n\n| Время, с | Кадр | Событие | Запись | Уровень, дБ | Панорама | Высота | Дорожка |\n|---|---|---|---|---|---|---|---|\n')
    for t, fr, what, name, db, pn, p, bus in journal:   # время и кадр — ролика (сцена × K, 60 к/с)
        f.write(f'| {t * K:.2f} | {round(t * K * FPS)} | {what} | {name} | {db:.0f} | {pn:+.2f} | {p:.2f} | {bus} |\n')
nfx = sum(1 for r in journal if r[7] == 'Эффекты')
with open(os.path.join(OUT, 'источники.md'), 'w', encoding='utf-8') as f:
    f.write('''# Источники звука (Epidemic Sound, подключённый аккаунт пользователя)

| Файл | Запись | ID |
|---|---|---|
| music_full | Edgar Hopp — «A Tiny Spark» (комп. Johannes Bornlöf), 130 BPM | b12969ed-e90f-3032-b98b-8fdbb791bdb8 |
| neon | Electricity, Buzz & Hum, Flickering Neon Light | 41f45a4d-ae2c-4260-842b-f6338714ae0d |
| roll | Toys, Misc, Marble, Roll On Wood | f3b73e16-78d1-40cb-8c3e-295c3d90ab4c |
| boom1 | Designed, Boom, Impact, Dark, Cinematic, Low Hit | d106e784-e06e-4673-ae48-a36e145a715d |
| boom2 | Designed, Boom, Cinematic, Deep, Boom, Impact | 2f0a40ab-f23a-4927-a911-1d70459d52e7 |
| fireball | Fire, Whoosh, Fireball, Big, Rope, Classic | cb1b6f77-6978-46a3-9f2e-ce7392dc70e5 |
| flyby | Fire, Whoosh, Fireball, Fly By 02 | 70537b49-8dea-4084-98c5-46374373e0a4 |
| switch1 / switch2 | Mechanical, Switch, Light Switch, Turn On, Off, Apartment 12 / 15 | aac759fc-27d8-471c-beb9-809af7373bd9 / 5d3ea912-92aa-4f08-8b04-a5dd1d1f8ce8 |
| citynight | Ambience, Air, City, Distant Traffic Tone, Night 04 | d0e6d61a-3b85-42b8-b75a-00cf24f884fc |
| crowd | Ambience, Public Place, Busy City Centre Street, People, Crowd, Vienna | 20280428-6bb6-4254-bf2c-fa79e744ae46 |
| whooshA | Designed, Whoosh, Air, Passby, Fast | 558b9994-34c0-4026-8e1f-20914ff21106 |
| whooshB | Swooshes, Whoosh, Short, Fast Passby, Reverbant Tail | 4f742697-024b-4902-b7c1-d90563376156 |
| whooshC | Swooshes, Whoosh, Fast, Whistling, Flying Mid Pitched, Airy, Passby | 2ff73d0e-7230-4c47-95db-f59092a18a8a |
| door | Doors, Wood, Open, Creak 01 | ae43fea0-42ab-4b5d-912b-dce5cdb4cd54 |
| riser | Designed, Riser, Build, Suspenseful, Cinematic | c0b19a7b-f315-4361-b493-4c0b445b4b9f |
| bounce | Toys, Misc, Marbles, Down, Bounce On Wood Floor | ad99cd80-bcdb-4a5d-8c88-5c5d1e1aa389 |
| drop | Toys, Misc, Marbles, Single, Small, Drop, Bounce In Ceramic Sink | ce85c70f-ef4f-42e5-9982-c3e2a14f6e4a |
| pop | User Interface, Click, Software, Interface, Pop Up, Neutral | a06451b9-c5ef-43c8-b237-b1aa9947ef0d |
| subwhoosh | Swooshes, Whoosh, Low, Sub, Cinematic 02 | 97af19db-228d-43e3-8932-731fffd95a43 |
| stone | Rocks, Friction, Sliding Stone, Heavy, Big 01 | ffb1504d-9e97-4f10-a6f8-e7a5f12bb21c |
| shimmer | Magic, Shimmer, Magic Transitions, Reverb, Ethereal 02 | 439529a1-e786-4ed1-ad79-170a3489b267 |
| ignite | Fire, Burst, Subby, Gas Flare, Gas Ignite | 5f6d7a64-66ca-447c-8f2c-74949a51b2f0 |
| sparks | Electricity, Sparks, Idle, Crackle, Sparks | bcacc783-64a9-4b9e-917a-89fc41dd58fd |

Лицензия: каталог Epidemic Sound по подписке аккаунта; для рекламы в Instagram нужен коммерческий тариф Epidemic Sound.
''')
print(json.dumps({'LUFS': I, 'truePeak_dBFS': tp, 'gain_dB': round(20 * math.log10(g), 2), 'fx_events': nfx, 'all_entries': len(journal)}, ensure_ascii=False))
