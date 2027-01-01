// 컴파일한다: node native/tools/build.mjs [app|play ...]
// 화면의 코드(src/*.js)를 C++ 로 옮기고(js2cpp.mjs), 바뀐 파일만 다시 컴파일한다. 컴파일러는 Zig 에 들어 있는 것을 쓴다.
// 결과는 native/build 에 둔다. 다른 곳에 두려면 그 자리를 native/out.txt 에 적는다 (저장소에는 올리지 않는다).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { translate } from './js2cpp.mjs';

const HOME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), ROOT = path.resolve(HOME, '..');
const note = path.join(HOME, 'out.txt');
export const OUT = fs.existsSync(note) ? fs.readFileSync(note, 'utf8').trim() : path.join(HOME, 'build');
const winget = path.join(process.env.LOCALAPPDATA || '', 'Microsoft/WinGet/Packages');
const find = () => { for (const d of fs.existsSync(winget) ? fs.readdirSync(winget).filter((q) => q.startsWith('zig.zig')) : []) for (const e of fs.readdirSync(path.join(winget, d))) { const f = path.join(winget, d, e, 'zig.exe'); if (fs.existsSync(f)) return f; } return 'zig'; };
export const ZIG = process.env.ZIG || find();
const LIBS = ['opengl32', 'gdi32', 'user32', 'shell32', 'ole32', 'oleaut32', 'dwrite', 'd2d1', 'd3d11', 'dxgi', 'windowscodecs', 'winhttp', 'advapi32', 'dwmapi', 'uuid', 'imm32', 'comctl32', 'dbghelp', 'bcrypt', 'ws2_32', 'secur32', 'ncrypt', 'crypt32', 'iphlpapi', 'version'];
const FLAGS = ['-target', 'x86_64-windows-gnu', '-std=c++20', '-DNDEBUG', '-DUNICODE', '-D_UNICODE', '-Wall', '-fno-caret-diagnostics', '-fno-color-diagnostics', '-Wno-missing-braces', '-Wno-unused-function', '-Wno-reorder-init-list', '-Wno-c++11-narrowing', '-Wno-unused-value', '-Wno-comma', '-fno-math-errno', '-ffp-contract=off', `-I${HOME}/src`, `-I${OUT}`];
const GEN = ['-O1', '-Wno-unused-variable', '-Wno-unused-but-set-variable', '-Wno-parentheses-equality', '-Wno-gnu-statement-expression', '-Wno-unused-lambda-capture', '-Wno-unreachable-code', '-Wno-misleading-indentation', '-Wno-shadow'];

const src = (d, keep = () => true) => fs.existsSync(path.join(HOME, 'src', d)) ? fs.readdirSync(path.join(HOME, 'src', d)).filter((f) => f.endsWith('.cpp') && keep(f)).map((f) => path.join(HOME, 'src', d, f)) : [];
const TARGETS = {
  app: { entries: [path.join(ROOT, 'src/main.js')], src: () => [...src('js'), ...src('ui'), ...src('host'), ...src('net'), ...src('app')], more: ['-municode', '-Wl,--subsystem,windows'], name: 'SHADOW.net' },
};
TARGETS.play = { ...TARGETS.app, src: () => [...TARGETS.app.src(), path.join(HOME, 'test/drive.cpp')], more: ['-municode'], name: 'play' }; // 시험용: 인터넷이 끊겨 있고 명령을 받는다

fs.mkdirSync(path.join(OUT, 'zig'), { recursive: true });
const env = { ...process.env, ZIG_GLOBAL_CACHE_DIR: path.join(OUT, 'zig'), ZIG_LOCAL_CACHE_DIR: path.join(OUT, 'zig') };
const run = (a) => new Promise((ok) => { const p = spawn(ZIG, a, { cwd: HOME, env }); try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* 이미 끝났다 */ } let s = ''; p.stdout.on('data', (b) => (s += b)), p.stderr.on('data', (b) => (s += b)), p.on('close', (code) => ok({ code, s })), p.on('error', (e) => ok({ code: 1, s: String(e) })); });
/** 꾸러미의 지문(seal.hpp)이 바뀌면 main.cpp 를 반드시 다시 컴파일하게 한다. Zig 는 처음 컴파일할 때 없던 머리글이 나중에 생긴 것을 알아채지 못한다 */
const sealed = (f) => { const s = path.join(OUT, 'seal.hpp'); return path.basename(f) === 'main.cpp' && fs.existsSync(s) ? ['-DSEALED_' + (/"(\w*)"/.exec(fs.readFileSync(s, 'utf8'))?.[1] || 'none').slice(0, 16)] : []; };
const seen = new Map();
/** 파일과 그 파일이 불러 쓰는 머리글 가운데 가장 나중에 고친 때 */
const age = (f, dirs) => {
  if (seen.has(f)) return seen.get(f);
  seen.set(f, 0);
  let t = fs.statSync(f).mtimeMs;
  for (const m of fs.readFileSync(f, 'utf8').matchAll(/^#include "([^"]+)"/gm)) { const g = [path.dirname(f), ...dirs].map((d) => path.resolve(d, m[1])).find((q) => fs.existsSync(q)); if (g) t = Math.max(t, age(g, dirs)); }
  seen.set(f, t);
  return t;
};
export async function build(want) {
  for (const t of want) {
    const T = TARGETS[t], gen = path.join(OUT, 'gen', 'app'), obj = path.join(OUT, 'obj', 'app');
    fs.mkdirSync(obj, { recursive: true });
    const own = T.src(), heads = ['js', 'host', 'ui', 'app'].flatMap((d) => src(d)).filter((f) => own.includes(f));
    const r = translate({ entries: T.entries, out: gen, hosts: heads });
    const list = [...r.files.map((f) => path.join(gen, f)), ...own], dirs = [gen, path.join(HOME, 'src'), ROOT, OUT];
    const o = (f) => path.join(obj, path.relative(ROOT, f).replace(/^\.\.[\\/]/, '').replace(/[\\/:. ]+/g, '_') + '.o');
    const name = (f) => (f.startsWith(gen) ? path.join(obj, path.basename(f) + '.o') : o(f));
    const todo = list.filter((f) => !fs.existsSync(name(f)) || fs.statSync(name(f)).mtimeMs < age(f, dirs)).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
    const n = todo.length, t0 = Date.now();
    let bad = 0;
    await Promise.all(Array.from({ length: 7 }, async () => { while (todo.length && bad < 3) { const f = todo.shift(), q = await run(['c++', ...FLAGS, `-I${gen}`, `-I${ROOT}`, ...(f.startsWith(gen) ? GEN : ['-O2', ...sealed(f)]), '-c', f, '-o', name(f)]); if (q.s.trim()) console.log(q.s.trim().split('\n').slice(0, 40).join('\n')); if (q.code) bad++, fs.rmSync(name(f), { force: true }); } }));
    if (bad) return false;
    const exe = path.join(OUT, `${T.name}.exe`), res = path.join(OUT, 'app.res');
    const q = await run(['c++', '-target', 'x86_64-windows-gnu', ...(t === 'app' ? ['-s'] : []), ...list.map(name), ...(t === 'app' && fs.existsSync(res) ? [res] : []), '-o', exe, ...(T.more || []), ...LIBS.map((l) => `-l${l}`)]);
    if (q.code) { console.log(q.s.slice(0, 6000)); return false; }
    console.log(`${T.name}.exe ${(fs.statSync(exe).size / 1024).toFixed(0)}KB, 새로 컴파일한 파일 ${n}개, ${((Date.now() - t0) / 1000).toFixed(0)}초`);
  }
  return true;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) if (process.argv[2] === '--where') console.log(ZIG); else if (!(await build(process.argv.slice(2).length ? process.argv.slice(2) : ['app']))) process.exit(1);
