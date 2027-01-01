// 앱이 켜지는 중이거나 끝나는 중에 또 켜도 창이 뜨는지: node native/test/one.mjs
// 이름이 다른 작은 프로그램으로 본다. 켜져 있는 진짜 SHADOW.net 에는 닿지 않는다
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { OUT, ZIG } from '../tools/build.mjs';

const HOME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), dir = path.join(OUT, 'one'), exe = path.join(dir, 'one.exe'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
fs.rmSync(dir, { recursive: true, force: true }), fs.mkdirSync(dir, { recursive: true });
const made = spawnSync(ZIG, ['c++', '-target', 'x86_64-windows-gnu', '-std=c++20', '-O1', '-DUNICODE', '-D_UNICODE', '-municode', `-I${path.join(HOME, 'src/app')}`, path.join(HOME, 'test/one.cpp'), path.join(HOME, 'src/app/one.cpp'), '-o', exe, '-luser32'], { env: { ...process.env, ZIG_GLOBAL_CACHE_DIR: path.join(OUT, 'zig'), ZIG_LOCAL_CACHE_DIR: path.join(OUT, 'zig') }, encoding: 'utf8' });
if (made.status) console.log(made.stderr), process.exit(1);

/** 첫째를 켜고 after 뒤에 둘째를 켠다. 적힌 것이 want 와 맞는지 본다 */
async function play(what, first, after, next, want, heirs = []) {
  const name = `One.Test.${process.pid}.${bad}.${Math.random().toString(36).slice(2)}`, log = path.join(dir, `${name}.txt`), env = { ...process.env, ONE_LOG: log };
  const go = (more, a) => new Promise((ok) => spawn(exe, [name, ...a], { env: { ...env, ...more }, stdio: 'ignore', windowsHide: true }).on('close', ok)), run = (...a) => go({}, a);
  const a = first && run('first', ...first.map(String));
  await wait(after);
  await Promise.all([next && run('next', ...next), ...heirs.map((h) => go({ ONE_STUCK: '1' }, ['first', ...h.map(String)])), a]);
  const said = fs.readFileSync(log, 'utf8').trim().split('\n').join(', '), yes = want.test(said);
  if (!yes) bad++;
  console.log(`${yes ? '  맞음' : '  틀림 !!'}  ${what}  (${said})`);
}
await Promise.all([
  play('혼자면 첫째가 된다', null, 0, ['0'], /^took 0$/),
  play('켜져 있으면 그 창에 몇째 게임인지 알린다', [0, 1800, 0], 900, ['2'], /^first 0, (left 0, heard 2|heard 2, left 0), over 0$/),
  play('켜지는 중이면 창이 생길 때까지 기다린다', [2000, 1500, 0], 700, ['1'], /^first 0, (left 0, heard 1|heard 1, left 0), over 0$/),
  play('끝나는 중이면 끝나기를 기다렸다가 새로 켠다', [0, 300, 2000], 900, ['1'], /^first 0, over 0, fresh 0, left 0$/),
  play('조용히 켜질 때는 부르지 않고 끝난다', [0, 1800, 0], 900, ['0', 'quiet'], /^first 0, left 0, over 0$/),
  play('기다리던 둘 가운데 하나만 이어받는다', [0, 300, 1200], 900, null, /^first 0, over 0, first 0, (first-lost 0, heard 0|heard 0, first-lost 0), over 0$/, [[0, 1500, 0], [0, 1500, 0]]),
]);
await wait(200), fs.rmSync(dir, { recursive: true, force: true });
console.log(bad ? '틀린 것이 있음' : '모두 맞음'), process.exit(bad ? 1 : 0);
