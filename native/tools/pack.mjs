// 프로그램이 읽는 꾸러미(shadow.pak)를 굽는다: node native/tools/pack.mjs
// src/*.css, art/ 의 그림, 글꼴. 그림은 보이지 않는 브라우저가 점으로 풀어 준다.
// 묶는 법: 'SOSP', 개수, [이름 길이, 이름, 자리, 담긴 크기, 푼 크기] ..., 그 뒤에 deflate 로 눌러 담은 것들
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { OUT } from './build.mjs';
import { CHROME } from './chrome.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const got = new Map();
const TYPE = { '.webp': 'image/webp', '.png': 'image/png', '.avif': 'image/avif', '.jpg': 'image/jpeg' };

// 스타일: index.html 의 것 다음에 main.js 가 부르는 차례대로. 글로 적힌 그림(data:svg)은 네 배로 크게 구워 이름을 붙인다 (이름@4)
const pictures = [];
const sheets = [...read('src/main.js').matchAll(/^import '\.\/([\w-]+\.css)';/gm)].map((m) => [m[1], read(`src/${m[1]}`)]);
const css = sheets.map(([, s]) => s).join('\n').replace(/url\("(data:image\/[^"]+)"\)/g, (all, src) => {
  const name = `cut-${pictures.length}@4`;
  pictures.push([name, src]);
  return `url(${name})`;
});
// 그림: art/ 의 것 모두
for (const f of fs.readdirSync(path.join(ROOT, 'art'))) if (TYPE[path.extname(f)] && !f.endsWith('.jpg')) pictures.push([f, `/art/${f}`]);
/** JPEG 은 눌린 그대로 담고 앞에 크기만 적는다 (윈도우가 푼다: draw.cpp 의 pixels) */
function jpeg(f) {
  const b = fs.readFileSync(path.join(ROOT, 'art', f)), head = Buffer.alloc(4);
  for (let i = 2; i < b.length; i += 2 + b.readUInt16BE(i + 2)) if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xc3) { head.writeUInt16LE(b.readUInt16BE(i + 7), 0), head.writeUInt16LE(b.readUInt16BE(i + 5), 2); return Buffer.concat([head, b]); }
  throw new Error(`${f}: 크기를 찾지 못했습니다`);
}

/** 점마다 이웃과의 차이로 바꿔 더 작게 눌리게 한다 (PNG 의 거르개와 같다). 줄마다 가장 고른 것을 고른다 */
function sieve(b) {
  const w = b.readUInt16LE(0) * 4, h = b.readUInt16LE(2), out = Buffer.alloc(4 + h * (w + 1)), tries = [0, 1, 2, 3].map(() => Buffer.alloc(w));
  b.copy(out, 0, 0, 4);
  for (let y = 0; y < h; y++) {
    const at = 4 + y * w, sum = [0, 0, 0, 0];
    for (let x = 0; x < w; x++) {
      const v = b[at + x], l = x > 3 ? b[at + x - 4] : 0, u = y ? b[at + x - w] : 0, c = y && x > 3 ? b[at + x - w - 4] : 0, p = l + u - c, pl = Math.abs(p - l), pu = Math.abs(p - u), pc = Math.abs(p - c);
      const g = [v, v - l, v - u, v - (pl <= pu && pl <= pc ? l : pu <= pc ? u : c)];
      for (let k = 0; k < 4; k++) { const q = g[k] & 255; (tries[k][x] = q), (sum[k] += q < 128 ? q : 256 - q); }
    }
    const best = sum.indexOf(Math.min(...sum)), o = 4 + y * (w + 1);
    (out[o] = best), tries[best].copy(out, o + 1);
  }
  return out;
}

// 브라우저에서 할 일: 그림을 원래 색 그대로(색 맞추기도, 투명도 곱하기도 없이) 점으로 풀어 보낸다
const PAGE = `<!doctype html><meta charset="utf-8"><canvas id="c"></canvas><script>
(async () => {
  const gl = document.querySelector('#c').getContext('webgl2', { preserveDrawingBuffer: true }), tex = gl.createTexture(), fb = gl.createFramebuffer();
  for (const [name, src] of await (await fetch('/pictures')).json()) {
    let pic;
    if (src.startsWith('data:')) { const i = Object.assign(new Image(), { src }); await i.decode(); const c = Object.assign(document.createElement('canvas'), { width: i.naturalWidth * 4, height: i.naturalHeight * 4 }); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); pic = c; }
    else pic = await createImageBitmap(await (await fetch(src)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const w = pic.width, h = pic.height, px = new Uint8Array(4 + w * h * 4);
    gl.bindTexture(gl.TEXTURE_2D, tex), gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE), gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, pic), gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb), gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px.subarray(4));
    new DataView(px.buffer).setUint16(0, w, true), new DataView(px.buffer).setUint16(2, h, true);
    if (gl.getError()) throw new Error(name);
    await fetch('/pack/' + encodeURIComponent(name), { method: 'POST', body: px });
  }
})().then(() => 'ok', (e) => String(e && e.stack || e)).then((s) => fetch('/done', { method: 'POST', body: s }));
</script>`;
let finish;
const done = new Promise((ok) => (finish = ok));
const server = http.createServer((q, r) => {
  const url = decodeURIComponent(q.url.split('?')[0]);
  if (q.method === 'POST') {
    const bits = [];
    q.on('data', (b) => bits.push(b)).on('end', () => { const b = Buffer.concat(bits); url === '/done' ? finish(b.toString()) : got.set(`img/${url.slice(6)}`, b); r.end('ok'); });
    return;
  }
  if (url === '/') return void (r.setHeader('Content-Type', 'text/html'), r.end(PAGE));
  if (url === '/pictures') return void r.end(JSON.stringify(pictures));
  const f = path.join(ROOT, url);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return void ((r.statusCode = 404), r.end());
  r.setHeader('Content-Type', TYPE[path.extname(f)] || 'application/octet-stream'), fs.createReadStream(f).pipe(r);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const home = fs.mkdtempSync(path.join(OUT, 'pack-')); // C 드라이브가 좁아도 되게 결과 폴더에 둔다
const chrome = spawn(CHROME, ['--headless=new', '--no-first-run', '--use-angle=d3d11', `--user-data-dir=${home}`, `http://127.0.0.1:${server.address().port}/`], { stdio: 'ignore' });
const late = setTimeout(() => finish('시간 초과'), 120000);
const said = await done;
clearTimeout(late), chrome.kill(), server.close(), server.closeAllConnections();
await new Promise((ok) => (chrome.exitCode === null ? chrome.on('exit', ok) : ok()));
try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch { /* 나중에 윈도우가 치운다 */ }
if (said !== 'ok') console.error('굽지 못했습니다:', said), process.exit(1);

for (const [name, d] of got) got.set(name, sieve(d));
for (const f of fs.readdirSync(path.join(ROOT, 'art'))) if (f.endsWith('.jpg')) got.set(`img/${f}`, jpeg(f));
got.set('css/all.css', Buffer.from(css));
for (const f of fs.readdirSync(path.join(ROOT, 'native/papers'))) got.set(`file/${f}`, fs.readFileSync(path.join(ROOT, 'native/papers', f))); // 게임과, 이 앱과 함께 놓을 저작권 글
for (const [d, list] of [['nanum-myeongjo', ['korean-400', 'korean-800', 'latin-400', 'latin-800']]]) for (const q of list) got.set(`font/${d}-${q}-normal.woff2`, fs.readFileSync(path.join(ROOT, `node_modules/@fontsource/${d}/files/${d}-${q}-normal.woff2`)));
const items = [...got].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, raw]) => ({ name: Buffer.from(name), raw, z: zlib.deflateRawSync(raw, { level: 9 }) }));
let at = 8 + items.reduce((s, i) => s + 14 + i.name.length, 0);
const head = Buffer.alloc(at);
head.write('SOSP', 0), head.writeUInt32LE(items.length, 4);
let o = 8;
for (const i of items) (o = head.writeUInt16LE(i.name.length, o)), (o += i.name.copy(head, o)), (o = head.writeUInt32LE(at, o)), (o = head.writeUInt32LE(i.z.length, o)), (o = head.writeUInt32LE(i.raw.length, o)), (at += i.z.length);
fs.writeFileSync(path.join(OUT, 'shadow.pak'), Buffer.concat([head, ...items.map((i) => i.z)]));
console.log(`shadow.pak ${(at / 1e6).toFixed(1)}MB, ${items.length}개 (푼 크기 ${(items.reduce((s, i) => s + i.raw.length, 0) / 1e6).toFixed(1)}MB)`);
process.exit(0);
