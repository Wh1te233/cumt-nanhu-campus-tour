// 无头 Chrome 逐帧渲染 → PNG 管道 → ffmpeg 封装
// 用法：node render.mjs out.mp4 [--fps 30] [--dur 20]
//       node render3.mjs --preview 2,4.5,7.3     （导出预览帧到 prev3/）
//       node render3.mjs --aerial campus.png      （单帧无 HUD 的校园俯瞰图）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const FPS = +opt('--fps', 60), DUR = +opt('--dur', 40);
const preview = opt('--preview', null)?.split(',').map(Number);
const out = argv.find(a => a.endsWith('.mp4'));
const aerial = opt('--aerial', null);
if (argv.includes('--aerial') && (!aerial || path.extname(aerial).toLowerCase() !== '.png' || preview || out)) {
  throw new Error('Usage: node render3.mjs --aerial campus.png');
}
const width = aerial ? 3200 : 1920, height = aerial ? 1800 : 1080;
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const root = path.resolve('web3');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.ttf': 'font/ttf', '.TTF': 'font/ttf', '.m4a': 'audio/mp4', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.css': 'text/css' };
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p === '/') p = '/index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => srv.listen(0, '127.0.0.1', r));

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true,
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--force-device-scale-factor=1', '--hide-scrollbars', '--mute-audio'],
});
const page = await browser.newPage();
await page.setViewport({ width, height, deviceScaleFactor: 1 });
page.on('console', m => console.log('[page]', m.text()));
page.on('pageerror', e => console.error('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:${srv.address().port}/?fps=${FPS}&dur=${DUR}${aerial ? '&aerial=1' : ''}${process.env.QS || ''}`);
await page.waitForFunction('window.ready === true || window.initError', { timeout: 600000 });
const err = await page.evaluate('window.initError');
if (err) { console.error('init failed:', err); process.exit(1); }
console.log('GL renderer:', await page.evaluate('window.glInfo'));
const cuts = await page.evaluate('window.CUTS || null'); if (cuts) fs.writeFileSync('cuts.json', JSON.stringify({ total: await page.evaluate('window.TOTAL'), cuts }, null, 1));

const cdp = await page.createCDPSession();
const grab = async i => {
  await page.evaluate(i => window.renderFrame(i), i);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 }, optimizeForSpeed: true });
  return Buffer.from(data, 'base64');
};

if (aerial) {
  fs.writeFileSync(aerial, await grab(Math.round(8.4 * FPS)));
  console.log('aerial frame:', aerial);
} else if (preview) {
  fs.mkdirSync('prev3', { recursive: true });
  for (const [n, t] of preview.entries()) fs.writeFileSync(`prev3/p_${String(n).padStart(2, '0')}.png`, await grab(Math.round(t * FPS)));
  console.log('preview frames:', preview.length);
} else {
  const N = Math.round(DUR * FPS);
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-c:v', 'png', '-framerate', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p',
    '-t', String(DUR), '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const t0 = Date.now();
  for (let i = 0; i < N; i++) {
    if (!ff.stdin.write(await grab(i))) await new Promise(r => ff.stdin.once('drain', r));
    if (i % 60 === 0) console.log(`${i}/${N}  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
  ff.stdin.end();
  await new Promise(r => ff.on('close', r));
  console.log('done', out);
}
await browser.close(); srv.close();
