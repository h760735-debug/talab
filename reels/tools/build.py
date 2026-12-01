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

FONTS = {
    'Inter Display': 'fonts/InterDisplay-ExtraBold.otf',
    'Inter Black': 'fonts/InterDisplay-Black.otf',
    'JetBrains Mono': 'fonts/JetBrainsMono-ExtraBold.ttf',
    'DejaVu Serif': 'fonts/DejaVuSerif-Bold.ttf',
    'Liberation Sans': 'fonts/LiberationSans-Bold.ttf',
}
AUDIO = [('Музыка', 'zvuk/panel/music.m4a'), ('Атмосфера', 'zvuk/panel/ambience.m4a'), ('Эффекты', 'zvuk/panel/effects.m4a')]

def b64(path):
    with open(os.path.join(ROOT, path), 'rb') as f:
        return base64.b64encode(f.read()).decode('ascii')

fonts = {k: b64(v) for k, v in FONTS.items()}
audio = [{'name': n, 'src': 'data:audio/mp4;base64,' + b64(p)} for n, p in AUDIO if os.path.exists(os.path.join(ROOT, p))]
scene = open(os.path.join(ROOT, 'src/scene.js'), encoding='utf-8').read()
editor = open(os.path.join(SKILL, 'assets/vizavi-editor.js'), encoding='utf-8').read()
assert '</script' not in scene and '</script' not in editor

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
<script>window.__FPS = {fps};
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
