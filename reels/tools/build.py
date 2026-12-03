#!/usr/bin/env python3
"""Сборка одного HTML-файла с панелью правок vizavi.academy.

python3 tools/build.py v1  ->  talab_video_v1.html (Three.js с CDN, для человека)
                               panel_test.html     (Three.js из папки three/, для проверки здесь)
Шрифты и звук вшиваются ссылками data:, код сцены и панель — внутрь файла.
"""
import base64, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKILL = '/root/.claude/plugins/synced/b90015ea-3218-40d1-8c26-624a64937e3e_a8272add-f8c3-4c02-b238-0818b1709b7b/vizavi-motion-3d/skills/vizavi-motion-3d'
ver = sys.argv[1] if len(sys.argv) > 1 else 'v1'
fps = int(sys.argv[sys.argv.index('--fps') + 1]) if '--fps' in sys.argv else 30   # python3 tools/build.py v19 --fps 60
scale = float(sys.argv[sys.argv.index('--scale') + 1]) if '--scale' in sys.argv else 1   # --scale 2: сохранение 4K (2160×3840)
saveq = int(sys.argv[sys.argv.index('--saveq') + 1]) if '--saveq' in sys.argv else 32   # подкадров на кадр при сохранении

FONTS = {
    'Inter Display': 'fonts/InterDisplay-ExtraBold.otf',
    'Inter Black': 'fonts/InterDisplay-Black.otf',
    'JetBrains Mono': 'fonts/JetBrainsMono-ExtraBold.ttf',
    'DejaVu Serif': 'fonts/DejaVuSerif-Bold.ttf',
    'Liberation Sans': 'fonts/LiberationSans-Bold.ttf',
}
AUDIO = [('Музыка', 'zvuk/panel/music.m4a'), ('Атмосфера', 'zvuk/panel/ambience.m4a'), ('Эффекты', 'zvuk/panel/effects.m4a'),
         ('Голос', 'zvuk/panel/voice.m4a')]   # голос — только когда есть озвучка (tools/mix.py пишет voice.m4a)

def b64(path):
    with open(os.path.join(ROOT, path), 'rb') as f:
        return base64.b64encode(f.read()).decode('ascii')

fonts = {k: b64(v) for k, v in FONTS.items()}
audio = [{'name': n, 'src': 'data:audio/mp4;base64,' + b64(p)} for n, p in AUDIO if os.path.exists(os.path.join(ROOT, p))]
scene = open(os.path.join(ROOT, 'src/scene.js'), encoding='utf-8').read()
editor = open(os.path.join(SKILL, 'assets/vizavi-editor.js'), encoding='utf-8').read()
assert '</script' not in scene and '</script' not in editor
# 4K при 60 к/с — уровень H.264 5.2; поток ~16 Мбит/с на каждые 1080p пикселей (4K ≈ 64 Мбит/с, а не 240)
_codecs = "for (const [codec, mbit] of [['avc1.640033', 60], ['avc1.64002A', 45], ['avc1.640028', 16]]) {"
assert editor.count(_codecs) == 1
editor = editor.replace(_codecs, "for (const [codec, mbit] of (px > 1.5 ? [['avc1.640034', 16], ['avc1.640033', 16], ['avc1.64002A', 16]] : [['avc1.640033', 30], ['avc1.64002A', 30], ['avc1.640028', 16]])) {")   # 1080p: 30 Мбит/с (~270 МБ), а не 60

# ---- плавность (круг 16): сцена собрана в 4K, а кадр на экране ~500 точек в ширину. Просмотр, перемотка, пауза,
# поиск видимых предметов и замер компьютера рисуются в размере окна кадра; полный размер (Full HD или 4K на выбор) —
# только «Сохранить видео» и «Плавный просмотр». Каждая заплатка находит своё место в панели ровно один раз.
def patch(old, new):
    global editor
    assert editor.count(old) == 1, 'панель: не найдено место заплатки: ' + old[:70]
    editor = editor.replace(old, new)

patch("  #vz-q-h { color:var(--mute); font-size:12px; font-weight:500; }",
      "  #vz-q-h { color:var(--mute); font-size:12px; font-weight:500; }\n"
      "  #vz-res { display:flex; flex-direction:column; gap:6px; }\n  #vz-res .vz-seg button { padding:7px 4px; font-size:12.5px; }\n"
      "  #vz-res-h { color:var(--mute); font-size:12px; font-weight:500; }")
patch('      <button class="vz-btn main" id="vz-save">Сохранить видео</button>',
      '      <div id="vz-res"><p class="vz-h" style="margin:0">Размер видео</p><div class="vz-seg" id="vz-res-seg"></div><div id="vz-res-h"></div></div>\n'
      '      <button class="vz-btn main" id="vz-save">Сохранить видео</button>')
patch("const PKEY = 'vzx:' + (sc.title || location.pathname) + ':' + sc.frames;",
      "const PKEY = 'vzx:' + (sc.title || location.pathname) + ':' + sc.frames + ':превью';   // замер компьютера — в размере превью, старый (в 4K) не берём")
patch("  const px = (sc.width * sc.height) / (1920 * 1080);",
      "  useSave(); encW = sc.canvas.width; encH = sc.canvas.height;   // кадры ролика — в выбранном размере\n  const px = (encW * encH) / (1920 * 1080);")
patch("    const c = { codec, width: sc.width, height: sc.height, bitrate:",
      "    const c = { codec, width: encW, height: encH, bitrate:")
patch("  if (!config) { status.textContent = 'Кодек видео недоступен в этом браузере.'; return null; }",
      "  if (!config) { usePreview(); status.textContent = 'Кодек видео недоступен в этом браузере.'; return null; }")
patch("    for (let n = 0; n < total; n++) {",
      "    const tSave = performance.now();\n    for (let n = 0; n < total; n++) {")
patch("      status.textContent = `${label}: кадр ${n + 1} из ${total}`;",
      "      status.textContent = `${label}: кадр ${n + 1} из ${total}` + etaText(n + 1, total, tSave);")
patch("  busy = false; setButtons(false); frame = keep;\n  return chunks;",
      "  usePreview(); busy = false; setButtons(false); frame = keep;\n  return chunks;")
patch("video: { codec: 'avc', width: sc.width, height: sc.height }",
      "video: { codec: 'avc', width: encW, height: encH }")
patch("setMode('scene'); renderList(); renderShotMarks(); renderQ(); refresh();", r"""// ---- talab: превью под окно кадра, сохранение — в выбранном размере (заплатка tools/build.py) ----
let encW = sc.width, encH = sc.height, saveK = +(store.get('vzx:saveK') || 0.5);
const SAVE_KS = [[0.5, 'Full HD 1080×1920', 'Быстрее. Максимум Instagram Reels — как готовый MP4.'], [1, '4K 2160×3840', 'В 4 раза больше точек: сохраняется заметно дольше.']];
if (!SAVE_KS.some(([k]) => k === saveK)) saveK = 0.5;
const prevK = () => { const r = frameBox.getBoundingClientRect(), need = (Math.max(r.height, 120) * (window.devicePixelRatio || 1)) / sc.height; return Math.min(1, Math.max(0.15, Math.ceil(need * 16) / 16)); };
function usePreview() { if (sc.setRenderScale) sc.setRenderScale(prevK()); }
function useSave() { if (sc.setRenderScale) sc.setRenderScale(saveK); }
function etaText(d, T, t0) { if (d < 20) return ''; const s = ((performance.now() - t0) / d) * (T - d) / 1000; return s >= 90 ? ` · осталось ~${Math.ceil(s / 60)} мин` : ` · осталось ~${Math.max(1, Math.ceil(s))} с`; }
function renderRes() {
  const box = $('vz-res-seg'); if (!box) return; box.innerHTML = '';
  SAVE_KS.forEach(([k, label]) => { const b = el('button', { 'aria-pressed': String(saveK === k) }, label);
    b.addEventListener('click', () => { if (busy || saveK === k) return; saveK = k; store.set('vzx:saveK', k); invalidate(); renderRes(); });
    box.appendChild(b); });
  const cur = SAVE_KS.find(([k]) => k === saveK); $('vz-res-h').textContent = cur ? cur[2] : '';
}
renderRes(); usePreview();
{ let rt = 0; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (busy || !sc.renderScale || Math.abs(prevK() - sc.renderScale()) < 1e-3) return; usePreview(); if (!playing && !smooth) refresh(); }, 200); }); }
window.vizaviSize = () => ({ canvas: [sc.canvas.width, sc.canvas.height], full: [sc.width, sc.height], saveK, enc: [encW, encH] });
setMode('scene'); renderList(); renderShotMarks(); renderQ(); refresh();""")

def page(importmap):
    return f'''<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>talab — город спроса</title>
<style>html,body{{margin:0;background:#000}}
/* вертикальный ролик 9:16: окно кадра панели под эти пропорции */
#vz-frame{{aspect-ratio:9/16 !important;width:min(100%, calc((100vh - 124px) * 9 / 16)) !important;margin-left:auto !important;margin-right:auto !important}}</style>
<script type="importmap">{json.dumps({"imports": importmap})}</script>
</head>
<body>
<script>window.__FPS = {fps}; window.__SCALE = {scale}; window.__SAVEQ = {saveq}; window.__WARM = 1;
window.__FONTS = {json.dumps(fonts)};
window.__AUDIO = {json.dumps(audio, ensure_ascii=False)};</script>
<script type="module">
{scene}
</script>
<script>
{editor}
</script>
</body>
</html>
'''

cdn = {"three": "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js", "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/"}
local = {"three": "./three/three.module.js", "three/addons/": "./three/addons/"}
out = os.path.join(ROOT, f'talab_video_{ver}.html')
with open(out, 'w', encoding='utf-8') as f:
    f.write(page(cdn))
with open(os.path.join(ROOT, 'panel_test.html'), 'w', encoding='utf-8') as f:
    f.write(page(local))
print(out, round(os.path.getsize(out) / 1024), 'KB; audio tracks:', len(audio))

# ---------------------------------------------------------------- страница просмотра по ссылке claude.ai
# python3 tools/build.py v20 --fps 60 --watch  ->  watch.html (Three.js с CDN, для публикации), watch_test.html (проверка здесь)
# Без панели правок: кадр 9:16, кнопка «Смотреть», перемотка, один сведённый звук. Кадр рисуется по времени звука
# (на медленном устройстве лишние кадры пропускаются, звук не расходится с картинкой). Скачать видео отсюда нельзя.
if '--watch' in sys.argv:
    wav, m4a = os.path.join(ROOT, 'zvuk', 'mix.wav'), os.path.join(ROOT, 'zvuk', 'panel', 'mix.m4a')
    if not os.path.exists(m4a) or os.path.getmtime(m4a) < os.path.getmtime(wav):
        import subprocess
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-c:a', 'aac', '-b:a', '160k', m4a], check=True)
    mixsrc = 'data:audio/mp4;base64,' + b64(m4a)
    play_svg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg>'
    def watch(importmap):
        return f'''<title>talab «Город спроса»</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>
/* Тёмный зал: кадр 9:16 по центру экрана, под ним одна строка управления; одна тёмная гамма для обеих тем. */
:root {{ --bg: #05070e; --stage: #000; --panel: #0e1324; --fg: #e9edf6; --muted: #98a2bb; --accent: #f3a42c; --line: #232c4a;
  --text: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; --w: min(100%, calc((100dvh - 150px) * 9 / 16)); color-scheme: dark; }}
html, body {{ height: 100%; }}
body {{ background: var(--bg); color: var(--fg); font: 14px/1.45 var(--text); box-sizing: border-box; display: flex; flex-direction: column; align-items: center; gap: 10px;
  padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); padding-block: 12px; }}
body > canvas {{ display: none; }}
.stage {{ position: relative; width: var(--w); max-width: 100%; aspect-ratio: 9 / 16; background: var(--stage); border-radius: 12px; overflow: hidden; }}
.stage canvas {{ position: absolute; inset: 0; width: 100% !important; height: 100% !important; display: block; }}
.veil {{ position: absolute; inset: 0; display: grid; place-items: center; border: 0; background: color-mix(in srgb, var(--bg) 45%, transparent); color: var(--fg); font: 600 15px var(--text); cursor: pointer; }}
.big {{ width: 76px; height: 76px; border-radius: 50%; background: var(--accent); display: grid; place-items: center; }}
.big svg {{ width: 30px; height: 30px; fill: var(--bg); margin-left: 4px; }}
.bar, .note {{ width: var(--w); max-width: 100%; }}
.bar {{ display: flex; align-items: center; gap: 10px; }}
.bar button {{ flex: none; width: 40px; height: 40px; border-radius: 50%; border: 1px solid var(--line); background: var(--panel); color: var(--fg); cursor: pointer; display: grid; place-items: center; }}
.bar svg {{ width: 16px; height: 16px; fill: currentColor; }}
.bar input {{ flex: 1; min-width: 0; accent-color: var(--accent); }}
.bar time {{ flex: none; font-variant-numeric: tabular-nums; color: var(--muted); font-size: 13px; }}
.veil:focus-visible, .bar button:focus-visible, .bar input:focus-visible {{ outline: 2px solid var(--accent); outline-offset: 2px; }}
.note {{ margin: 0; color: var(--muted); font-size: 12.5px; }}
</style>
<div class="stage" id="stage"><button class="veil" id="veil" type="button" aria-label="Смотреть ролик" disabled><span id="veilText">Загружаю сцену…</span></button></div>
<div class="bar"><button id="play" type="button" aria-label="Смотреть" disabled>{play_svg}</button><input id="seek" type="range" min="0" max="4319" value="0" aria-label="Перемотка" disabled><time id="clock">0:00 / 1:12</time></div>
<p class="note">Ролик рисуется прямо в браузере, поэтому на слабом телефоне может идти рывками. Готовый файл MP4 приходит в чат.</p>
<script type="importmap">{json.dumps({"imports": importmap})}</script>
<script>window.__FPS = {fps}; window.__SCALE = 0.5; window.__SUB = 1; window.__WARM = 1;
window.__FONTS = {json.dumps(fonts)};
window.__AUDIO = [{json.dumps({"name": "Звук", "src": mixsrc})}];</script>
<script type="module">
{scene}
</script>
<script>
(() => {{
  const $ = id => document.getElementById(id), stage = $('stage'), veil = $('veil'), veilText = $('veilText'), play = $('play'), seek = $('seek'), clock = $('clock');
  const PLAY = '{play_svg}', PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4.5v16H6zm7.5 0H18v16h-4.5z"/></svg>';
  let v = null, audio = null, playing = false, last = -1, t0 = 0;
  const fmt = s => {{ s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }};
  const dur = () => v.frames / v.fps;
  const now = () => (audio && !audio.paused && !audio.error) ? audio.currentTime : (performance.now() - t0) / 1000;
  function show(n) {{ n = Math.max(0, Math.min(v.frames - 1, n | 0)); if (n !== last) {{ v.renderFrame(n); last = n; }} seek.value = n; clock.textContent = fmt(n / v.fps) + ' / ' + fmt(dur()); }}
  function tick() {{ if (!playing) return; const t = now(); if (t >= dur()) {{ pause(); show(v.frames - 1); return; }} show(Math.floor(t * v.fps)); requestAnimationFrame(tick); }}
  function start() {{ if (!v) return; let s = Number(seek.value) / v.fps; if (s >= dur() - 0.05) s = 0;
    playing = true; veil.hidden = true; play.innerHTML = PAUSE; play.setAttribute('aria-label', 'Пауза'); t0 = performance.now() - s * 1000;
    if (audio) {{ try {{ audio.currentTime = s; const p = audio.play(); if (p) p.catch(() => {{}}); }} catch (e) {{}} }}
    requestAnimationFrame(tick); }}
  function pause() {{ playing = false; if (audio) audio.pause(); play.innerHTML = PLAY; play.setAttribute('aria-label', 'Смотреть'); }}
  const wait = setInterval(() => {{
    if (!window.sceneReady || !window.vizaviScene) return; clearInterval(wait);
    v = window.vizaviScene; v.setQuality(1); stage.insertBefore(v.canvas, veil); seek.max = v.frames - 1;
    const src = (v.audio[0] || {{}}).src; if (src) {{ audio = new Audio(src); audio.preload = 'auto'; audio.addEventListener('ended', pause); }}
    show(Math.round(4 * v.fps));   // обложка: павильон, «Ваш бизнес открыт»
    veilText.innerHTML = '<span class="big">' + PLAY + '</span>'; veil.disabled = play.disabled = seek.disabled = false;
  }}, 100);
  veil.addEventListener('click', start);
  play.addEventListener('click', () => playing ? pause() : start());
  seek.addEventListener('input', () => {{ const n = Number(seek.value); if (playing) {{ t0 = performance.now() - n / v.fps * 1000; if (audio) audio.currentTime = n / v.fps; }} show(n); }});
  document.addEventListener('keydown', e => {{ if (e.code === 'Space' && v && e.target === document.body) {{ e.preventDefault(); playing ? pause() : start(); }} }});
}})();
</script>
'''
    for name, imap in [('watch.html', cdn), ('watch_test.html', local)]:
        with open(os.path.join(ROOT, name), 'w', encoding='utf-8') as f:
            f.write(watch(imap))
    print(os.path.join(ROOT, 'watch.html'), round(os.path.getsize(os.path.join(ROOT, 'watch.html')) / 1024), 'KB')
