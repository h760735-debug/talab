// Рендер контрольных кадров: node tools/render.mjs --frames 0,30,60 --sub 2 --out имя [--scale 1]
// Кадры: список через запятую, диапазон a-b:шаг, или секунды с суффиксом s (12.5s).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => { if (v.startsWith('--')) a.push([v.slice(2), arr[i + 1]]); return a; }, []));
const sub = parseInt(args.sub || '2');
const scale = parseFloat(args.scale || '1');
const out = path.join(ROOT, 'проверка', args.out || 'tmp');
const page_ = args.page || 'dev.html';
fs.mkdirSync(out, { recursive: true });

function parseFrames(s) {
  const res = [];
  for (const part of s.split(',')) {
    if (!part) continue;
    if (part.includes('-') && !part.startsWith('-')) {
      const [range, step] = part.split(':');
      const [a, b] = range.split('-').map(Number);
      for (let f = a; f <= b; f += Number(step || 1)) res.push(f);
    } else if (part.endsWith('s')) res.push(Math.round(parseFloat(part) * 30));
    else res.push(Number(part));
  }
  return res;
}
const frames = parseFrames(args.frames || '0');

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.otf': 'font/otf', '.ttf': 'font/ttf', '.png': 'image/png', '.wav': 'audio/wav', '.m4a': 'audio/mp4' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const f = path.join(ROOT, u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, r));
const port = server.address().port;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'] });
const page = await browser.newPage({ viewport: { width: parseInt(args.vw || '540'), height: parseInt(args.vh || '960') }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', m => { const t = m.text(); logs.push(t); if (m.type() === 'error' || t.startsWith('[scene]')) console.log('console:', t); });
page.on('pageerror', e => console.log('pageerror:', e.message));
const t0 = Date.now();
await page.goto(`http://localhost:${port}/${page_}?scale=${scale}&sub=${sub}`);
await page.waitForFunction(() => window.sceneReady === true, null, { timeout: 180000 });
console.log(`ready in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
if (args.pre) { const r0 = await page.evaluate(args.pre); if (r0 !== undefined) console.log('pre:', JSON.stringify(r0)); }
for (const f of frames) {
  const t1 = Date.now();
  const data = await page.evaluate(async ({ f, sub }) => {
    const v = window.vizaviScene; v.setQuality(sub); await v.renderFrame(f);
    return v.canvas.toDataURL('image/png');
  }, { f, sub });
  const file = path.join(out, `${args.prefix || 'f'}${String(f).padStart(4, '0')}.png`);
  fs.writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));
  console.log(`frame ${f} (${(f / 30).toFixed(2)}s) ${((Date.now() - t1) / 1000).toFixed(1)}s -> ${path.relative(ROOT, file)}`);
}
if (args.eval) { const r = await page.evaluate(args.eval); console.log('eval:', JSON.stringify(r)); }
if (args.shot) { await page.waitForTimeout(parseInt(args.wait || '4000')); await page.screenshot({ path: path.join(ROOT, 'проверка', args.shot) }); console.log('shot saved'); }
await browser.close();
server.close();
