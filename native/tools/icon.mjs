// 앱 아이콘을 굽는다: node native/tools/icon.mjs  ->  native/tools/app/icon.ico
// 그림은 회사의 아이콘(shadow-site/art/icon.svg)과 같다. 작은 크기에서는 별이 가늘어 사라지므로 획을 굵게 한 것을 따로 쓴다
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { OUT } from './build.mjs';
import { CHROME } from './chrome.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** 별: w = 가운데의 굵기, x = 옆으로 뻗은 길이, t b = 위아래 끝 */
const star = (w, x, t, b) => {
  const m = 34, L = 50 - w, R = 50 + w, T = m - w, B = m + w;
  return `<path d="M50 ${m}L${R} ${T}L50 ${t}ZM50 ${m}L${R} ${B}L${50 + x} ${m}ZM50 ${m}L${L} ${B}L50 ${b}ZM50 ${m}L${L} ${T}L${50 - x} ${m}Z"/><path opacity=".42" d="M50 ${t}L${L} ${T}L50 ${m}ZM${50 + x} ${m}L${R} ${T}L50 ${m}ZM50 ${b}L${R} ${B}L50 ${m}ZM${50 - x} ${m}L${L} ${B}L50 ${m}Z"/>`;
};
const svg = (s) => {
  const small = s <= 24, mid = s <= 48, body = small ? star(7.5, 34, -2, 102) : mid ? star(5.2, 29, 2, 98) : star(3.7, 25, 4, 96);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 100 100"><defs><radialGradient id="g" cx=".5" cy=".36" r=".7"><stop offset="0" stop-color="#4b3b6e"/><stop offset=".55" stop-color="#1c1430"/><stop offset="1" stop-color="#07060b"/></radialGradient></defs><rect width="100" height="100" rx="${small ? 14 : 18}" fill="url(#g)"/><g fill="#f6ecdb" transform="translate(50 50) scale(1.02 .86) translate(-50 -50)">${body}</g></svg>`;
};
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const page = `<!doctype html><body><script>(async()=>{const o=[];for(const[s,u]of ${JSON.stringify(SIZES.map((s) => [s, 'data:image/svg+xml,' + encodeURIComponent(svg(s))]))}){const i=new Image();i.src=u;await i.decode();const c=document.createElement('canvas');c.width=c.height=s;c.getContext('2d').drawImage(i,0,0,s,s);o.push(c.toDataURL('image/png').split(',')[1])}document.body.textContent='['+o.join(' ')+']'})()</script>`;
const home = fs.mkdtempSync(path.join(OUT, 'icon-')), file = path.join(home, 'page.html');
fs.writeFileSync(file, page);
const r = spawnSync(CHROME, ['--headless=new', '--no-first-run', `--user-data-dir=${path.join(home, 'user')}`, '--virtual-time-budget=5000', '--dump-dom', `file:///${file.replace(/\\/g, '/')}`], { encoding: 'utf8', maxBuffer: 1 << 26, timeout: 60000 });
try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch { /* 나중에 치운다 */ }
const pics = /\[([A-Za-z0-9+/= ]+)\]/.exec(r.stdout || '')?.[1].split(' ').map((b) => Buffer.from(b, 'base64'));
if (pics?.length !== SIZES.length) throw new Error('아이콘을 굽지 못했습니다');
const head = Buffer.alloc(6 + 16 * pics.length);
head.writeUInt16LE(1, 2), head.writeUInt16LE(pics.length, 4);
let at = head.length;
pics.forEach((b, i) => { const o = 6 + 16 * i; head[o] = head[o + 1] = SIZES[i] % 256, head.writeUInt16LE(1, o + 4), head.writeUInt16LE(32, o + 6), head.writeUInt32LE(b.length, o + 8), head.writeUInt32LE(at, o + 12), (at += b.length); });
fs.writeFileSync(path.join(HERE, 'app/icon.ico'), Buffer.concat([head, ...pics]));
if (process.argv[2]) SIZES.forEach((s, i) => fs.writeFileSync(path.join(process.argv[2], `icon-${s}.png`), pics[i])); // 눈으로 볼 것
console.log(`icon.ico ${(at / 1024).toFixed(0)}KB`);
