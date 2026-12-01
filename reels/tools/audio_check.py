#!/usr/bin/env python3
"""Проверка звука без ушей: картинки волны и спектра, попадание в кадр, щелчки, дыры, слышимость эффектов."""
import os, re, subprocess, numpy as np
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); Z = os.path.join(ROOT, 'zvuk'); P = os.path.join(ROOT, 'проверка')
SR = 48000
def load(p):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2)
for args, out in [(['-filter_complex', 'showwavespic=s=2400x400:split_channels=0:colors=0xffb020'], 'zvuk_wave.png'), (['-lavfi', 'showspectrumpic=s=2400x500:legend=0'], 'zvuk_spec.png')]:
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', os.path.join(Z, 'mix.wav')] + args + ['-frames:v', '1', os.path.join(P, out)])
mix = load(os.path.join(Z, 'mix.wav')); fx = load(os.path.join(Z, 'panel', 'effects.wav'))
bg = load(os.path.join(Z, 'panel', 'music.wav')) + load(os.path.join(Z, 'panel', 'ambience.wav'))
def env(x, w=240): m = (x.astype(np.float64) ** 2).mean(1); return np.sqrt(np.convolve(m, np.ones(w) / w, 'same'))
efx, ebg = env(fx), env(bg)
rows = [l for l in open(os.path.join(Z, 'журнал_звуков.md'), encoding='utf-8') if l.startswith('| ') and 'Эффекты' in l]
ok = late = 0; audible = 0; total = 0; worst = []
for l in rows:
    c = [x.strip() for x in l.strip('|\n').split('|')]
    t = float(c[0]); what = c[2]
    if what in ('пролёт камеры', 'искра падает с неба', 'камера рывком смотрит вверх', 'волна света по крестам', 'искра проносится под воротами', 'выход из замедления') or 'Качение' in what or 'Гул' in what or 'треск плазмы' in what: continue
    if any(k in what for k in ('вдох воздуха', 'втягивание', 'свист падения', 'нарастание', 'порыв на склейке', 'проносится по кольцу')): continue   # нарастающие звуки выровнены по пику, атаки у них нет
    total += 1
    a, b = int((t - 0.06) * SR), int((t + 0.06) * SR); d = np.diff(efx[a:b]); ton = a + int(np.argmax(d)); err = (ton - t * SR) / SR
    if abs(err) <= 1 / 30: ok += 1
    else: late += 1; worst.append((round(t, 2), what, round(err * 1000)))
    pk = efx[int(t * SR):int((t + 0.08) * SR)].max(); bb = ebg[int(t * SR):int((t + 0.08) * SR)].mean() + 1e-9
    if pk > bb: audible += 1
    else: worst.append((round(t, 2), what, f'тише фона на {20*np.log10(bb/pk):.1f} дБ'))
clip = int((np.abs(mix) > 0.999).sum())
sil = subprocess.run(['ffmpeg', '-v', 'info', '-i', os.path.join(Z, 'mix.wav'), '-af', 'silencedetect=noise=-50dB:d=0.25', '-f', 'null', '-'], capture_output=True, text=True).stderr
holes = re.findall(r'silence_start: ([\d.]+)', sil)
print(f'попадание в кадр: {ok}/{total} в пределах 1 кадра; слышно громче фона: {audible}/{total}; выбитых сэмплов: {clip}; дыры тишины: {holes}')
for w in worst: print('  ', w)
