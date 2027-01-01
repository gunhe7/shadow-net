// 설치 파일 시험: node native/test/setup.mjs <결과 폴더>   (먼저 native/tools/release.mjs 로 만들어 둔다)
// 진짜 설치 파일은 /unpack(풀기만 한다)으로만 돌리고, 바로 가기와 등록까지 하는 것은 play.exe 가 시험 폴더 안에서만 한다
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { OUT } from '../tools/build.mjs';
import { real } from './lab.mjs';
import { play } from './play.mjs';

const VERSION = /VERSION = "([\d.]+)"/.exec(fs.readFileSync(new URL('../src/net/care.cpp', import.meta.url), 'utf8'))[1];
const dir = path.resolve(process.argv[2]), made = path.join(OUT, 'release'), setup = path.join(made, 'SHADOW.net-Setup.exe');
fs.mkdirSync(dir, { recursive: true });
let bad = 0;
const ok = (what, yes, more = '') => { if (!yes) bad++; console.log(`${yes ? '  맞음' : '  틀림 !!'}  ${what}${more ? `  (${more})` : ''}`); };
const same = (a, b) => fs.existsSync(a) && fs.readFileSync(a).equals(fs.readFileSync(b));
const fresh = (n) => { const d = path.join(dir, n); fs.rmSync(d, { recursive: true, force: true }), fs.mkdirSync(d, { recursive: true }); return d; };
const run = (exe, line) => new Promise((done) => spawn(exe, line, { stdio: 'ignore' }).on('close', done).on('error', () => done(-1)));
const key = (home) => `HKCU\\Software\\SHADOW.net.Test\\${path.basename(home)}`;
const reg = (home) => spawnSync('powershell', ['-NoProfile', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-ItemProperty 'HKCU:\\Software\\SHADOW.net.Test\\${path.basename(home)}\\SHADOW.net' | ConvertTo-Json`], { encoding: 'utf8' }).stdout;
/** 시험 폴더 안에서 설치 화면을 켠다 */
const screen = (name, lines, { before, file = setup, size = '1080x660', env = {} } = {}) => {
  const home = fresh(`${name}-home`), to = path.join(home, 'Programs', 'SHADOW.net');
  before?.(to);
  return play(lines, dir, { name, size, sec: 50, env: { SHADOWNET_SETUP: file, SHADOWNET_HOME: home, ...env } }).then((r) => ({ ...r, home, to }));
};
const was = real(), open = ['until .gate .spot b', 'wait 3.5'];
const spoiled = path.join(dir, 'spoiled.exe'), b = fs.readFileSync(setup);
b[b.length - 5000] ^= 1, fs.writeFileSync(spoiled, b);

await Promise.all([
  (async () => {
    const d = fresh('unpack'), code = await run(setup, ['/unpack', path.join(d, '앱')]);
    ok('풀면 만든 것과 똑같다', code === 0 && same(path.join(d, '앱/SHADOW.net.exe'), path.join(made, 'SHADOW.net.exe')) && same(path.join(d, '앱/shadow.pak'), path.join(made, 'shadow.pak')) && fs.readdirSync(path.join(d, '앱')).length === 3, `${code} ${fs.existsSync(path.join(d, '앱')) ? fs.readdirSync(path.join(d, '앱')) : ''}`);
    ok('망가진 설치 파일은 풀지 않는다', (await run(spoiled, ['/unpack', path.join(d, 'b')])) === 1 && !fs.existsSync(path.join(d, 'b')));
  })(),
  (async () => {
    const r = await screen('first', [...open, 'shot first', 'text .spot b', 'text .spot small', 'at 840 550', 'wait 0.6', 'shot hover', 'click .act', 'wait 0.25', 'shot busy', 'until .never']);
    ok('설치하고 스스로 끝난다', r.code === 0, `${r.code} ${r.log.trim().split('\n').slice(0, 5).join(' / ')} ${r.err}`);
    ok('파일이 놓인다', same(path.join(r.to, 'SHADOW.net.exe'), path.join(made, 'SHADOW.net.exe')) && same(path.join(r.to, 'shadow.pak'), path.join(made, 'shadow.pak')) && /나눔명조/.test(fs.readFileSync(path.join(r.to, 'licenses.txt'), 'utf8')) && !fs.existsSync(path.join(r.to, 'next')));
    ok('바로 가기 둘', ['menu', 'desk'].every((d) => fs.existsSync(path.join(r.home, 'links', d, 'SHADOW.net.lnk'))));
    const k = JSON.parse(reg(r.home) || '{}');
    ok('등록', k.DisplayVersion === VERSION && k.Publisher === 'SHADOW' && k.InstallLocation === r.to && k.UninstallString === `"${r.to}\\SHADOW.net.exe" /uninstall` && k.EstimatedSize > 9000, JSON.stringify(k).slice(0, 90));
    spawnSync('reg', ['delete', key(r.home), '/f'], { stdio: 'ignore' });
  })(),
  (async () => { // 있던 것 위에 다시 설치: 로그인과 설정은 남고, 바탕 화면에는 만들지 않는다
    const r = await screen('again', [...open, 'click .tick', 'click .act', 'until .never'], { before: (to) => { fs.mkdirSync(path.join(to, 'data'), { recursive: true }), fs.writeFileSync(path.join(to, 'data/save.json'), '{"a":"b"}'), fs.writeFileSync(path.join(to, 'SHADOW.net.exe'), '옛것'), fs.mkdirSync(path.join(to, 'next')), fs.writeFileSync(path.join(to, 'next/ready'), ''); } });
    ok('옛것 위에 설치하면 기록은 남는다', r.code === 0 && same(path.join(r.to, 'SHADOW.net.exe'), path.join(made, 'SHADOW.net.exe')) && fs.readFileSync(path.join(r.to, 'data/save.json'), 'utf8') === '{"a":"b"}' && !fs.existsSync(path.join(r.to, 'next')));
    ok('바탕 화면의 바로 가기는 고른 대로', fs.existsSync(path.join(r.home, 'links/menu/SHADOW.net.lnk')) && !fs.existsSync(path.join(r.home, 'links/desk/SHADOW.net.lnk')));
    spawnSync('reg', ['delete', key(r.home), '/f'], { stdio: 'ignore' });
  })(),
  (async () => {
    const r = await screen('locked', [...open, 'click .act', 'until .wrong', 'wait 1.2', 'text .wrong', 'text .act span', 'shot locked'], { before: (to) => { fs.mkdirSync(to, { recursive: true }), fs.writeFileSync(path.join(to, 'next'), ''), fs.writeFileSync(path.join(to, 'SHADOW.net.exe'), '옛것'); }, size: '1620x990', env: { SHADOWNET_DPI: '1.5' } });
    ok('놓지 못하면 까닭을 알리고 있던 것은 그대로', /설치할 수 없습니다/.test(r.log) && /다시 설치/.test(r.log) && fs.readFileSync(path.join(r.to, 'SHADOW.net.exe'), 'utf8') === '옛것', r.log.trim().split('\n').slice(0, 3).join(' / '));
  })(),
]);
const now = real();
ok(`진짜 설치 폴더와 바로 가기 ${was.length}개 그대로`, JSON.stringify(was) === JSON.stringify(now));
fs.rmSync(spoiled, { force: true });
console.log(bad ? `틀린 것 ${bad}개` : '모두 맞음'), process.exit(bad ? 1 : 0);
