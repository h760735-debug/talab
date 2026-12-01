// Рендер куска ролика сразу в MP4 (без PNG на диске): кадры [from, to) → ffmpeg.
// node tools/render_mp4.mjs --from 0 --to 150 --sub 8 --scale 1 --out проверка/mp4/seg_000.mp4
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = {}; for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const from = parseInt(args.from), to = parseInt(args.to), sub = parseInt(args.sub || '8'), scale = args.scale || '1', fps = parseInt(args.fps || '30');
const out = path.resolve(ROOT, args.out), tmp = out + '.part.mp4';
fs.mkdirSync(path.dirname(out), { recursive: true });

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.otf': 'font/otf', '.ttf': 'font/ttf', '.png': 'image/png', '.m4a': 'audio/mp4' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  fs.readFile(p, (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); res.end(d); });
});
await new Promise(r => server.listen(0, r));
const port = server.address().port;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'] });
const page = await browser.newPage({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 1 });
page.on('pageerror', e => console.log('pageerror:', e.message));
await page.goto(`http://localhost:${port}/${args.page || 'dev.html'}?scale=${scale}&sub=${sub}&fps=${fps}`);
await page.waitForFunction(() => window.sceneReady === true, null, { timeout: 180000 });
const [sceneFps, sceneFrames] = await page.evaluate(() => [window.vizaviScene.fps, window.vizaviScene.frames]);
if (sceneFps !== fps) { console.log(`сцена работает на ${sceneFps} к/с (${sceneFrames} кадров), а нужно ${fps}`); await browser.close(); server.close(); process.exit(1); }

// Цвет: RGB→YUV по матрице bt709 и метки bt709 в файле. Без этого ffmpeg берёт матрицу bt601
// и не ставит меток, а телефоны и Instagram читают HD как bt709: зелёный темнеет, красный уходит в оранжевый.
// 60 к/с: уровень 4.2 (4.1 не пропускает 1080×1920 при 60 к/с) и потолок битрейта выше, ключевой кадр раз в 2 с.
const hi = fps > 30;
const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-i', '-',
  '-vf', 'scale=out_color_matrix=bt709:out_range=tv',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-maxrate', hi ? '20M' : '16M', '-bufsize', hi ? '40M' : '32M', '-profile:v', 'high', '-level:v', hi ? '4.2' : '4.1', '-pix_fmt', 'yuv420p',
  '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-r', String(fps), '-g', String(2 * fps), tmp], { stdio: ['pipe', 'inherit', 'inherit'] });
const done = new Promise(r => ff.on('close', r));
const t0 = Date.now();
for (let f = from; f < to; f++) {
  const data = await page.evaluate(async ({ f, sub }) => { const v = window.vizaviScene; v.setQuality(sub); await v.renderFrame(f); return v.canvas.toDataURL('image/png'); }, { f, sub });
  const buf = Buffer.from(data.split(',')[1], 'base64');
  if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  if ((f - from) % 10 === 9 || f === to - 1) console.log(`frame ${f} (${(f / fps).toFixed(2)}s) avg ${((Date.now() - t0) / 1000 / (f - from + 1)).toFixed(1)}s/frame`);
}
ff.stdin.end();
const code = await done;
await browser.close(); server.close();
if (code === 0) { fs.renameSync(tmp, out); console.log('segment done', path.relative(ROOT, out)); } else { console.log('ffmpeg failed', code); process.exit(1); }
