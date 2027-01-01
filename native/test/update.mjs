// 앱 자체의 업데이트를 처음부터 끝까지: node native/test/update.mjs <결과 폴더>
// 가짜 서버에 새 버전을 올려 두고, 조용히 받아 두는지, 단추를 누르면 바꿔 끼우고 로그인한 채로 다시 켜지는지 본다. 진짜 서버에는 닿지 않는다
//   받기: 처음부터 잘 된다.  끊김: 받다가 끊기고, 설정에서 다시 확인하면 이어진다.  고침: 버전은 같은데 가진 프로그램이 원래 것과 다르다.  상함: 받은 것이 목록과 다르다
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { OUT } from '../tools/build.mjs';
import { startFake } from './fake-firebase.mjs';
import { cloudOf, real } from './lab.mjs';
import { startNames } from './names.mjs';
import { png } from './play.mjs';

const base = path.resolve(process.argv[2]), t0 = Date.now(), was = real();
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), sha = (b) => createHash('sha256').update(b).digest('hex');
let bad = 0;
const ok = (how, what, yes, more = '') => { if (!yes) bad++; console.log(`${yes ? '  맞음' : '  틀림 !!'}  ${how}: ${what}${more ? `  (${more})` : ''}`); };
const VERSION = /VERSION = "([\d.]+)"/.exec(fs.readFileSync(new URL('../src/net/care.cpp', import.meta.url), 'utf8'))[1];
const cloud = await startFake(), names = await startNames(), port = new URL(cloud.cloud.hosts.auth).port;
await (await cloudOf(cloud.cloud.hosts.auth)).signUp('hong_1', 'password-1', { name: '홍길동' });
const exe = fs.readFileSync(path.join(OUT, 'play.exe')), pak = fs.readFileSync(path.join(OUT, 'shadow.pak')), mark = Buffer.from('새것');
const EXE = 'SHADOW.net.exe', PAK = 'shadow.pak';

async function one(how, id) {
  const dir = path.join(base, id), at = (f) => path.join(dir, f), text = (f) => { try { return fs.readFileSync(at(f), 'utf8'); } catch { return ''; } };
  fs.rmSync(dir, { recursive: true, force: true }), fs.mkdirSync(at('data'), { recursive: true });
  fs.writeFileSync(at(EXE), how === '고침' ? Buffer.concat([exe, Buffer.from('고침')]) : exe), fs.writeFileSync(at(PAK), pak);
  const next = how === '고침' ? { [EXE]: exe, [PAK]: pak } : { [EXE]: Buffer.concat([exe, mark]), [PAK]: Buffer.concat([pak, mark]) }, asked = [];
  let cut = how === '끊김';
  const server = createServer(async (q, r) => {
    const f = q.url.slice(1), site = `http://127.0.0.1:${server.address().port}/`;
    asked.push(f);
    if (f === 'app.json') return void r.end(JSON.stringify({ version: how === '고침' ? VERSION : '9.8.7', notes: ['친구 목록이 빨라졌습니다.'], files: Object.entries(next).map(([n, b]) => ({ name: n, url: site + n, size: b.length, sha256: sha(b) })) }));
    const b = next[f] && (how === '상함' ? Buffer.from(next[f].map((v, i) => (i === 9000 ? v ^ 1 : v))) : next[f]);
    if (!b) return void ((r.statusCode = 404), r.end());
    r.setHeader('content-length', b.length);
    for (let i = 0; i < b.length; i += 1 << 20) {
      if (cut && f === PAK && i > b.length / 3) { cut = false; return void r.destroy(); }
      if (r.destroyed) return;
      r.write(b.subarray(i, i + (1 << 20))), await wait(20);
    }
    r.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const shot = (n) => `shot ${at(n)}`, again = ['click [data-w="set"]', 'until [data-go="fresh"]', 'wait 0.4', 'at 640 400', 'turn 900', 'wait 0.6', 'click [data-go="fresh"]', 'wait 0.7', 'text .say'];
  const first = ['say 켜짐', 'until .gate .act', 'click input[name="id"]', 'type hong_1', 'click input[name="word"]', 'type password-1', 'click .gate .act', 'until .home .self .who',
    ...(how === '끊김' || how === '상함' ? ['wait 5', 'count .fresh .way', ...again] : []),
    ...(how === '상함' ? ['wait 2.5', 'text .say', 'count .fresh .way', 'say 그대로', 'quit'] : ['until .fresh .way', 'wait 0.6', 'text .fresh .way', shot('ask'), 'click .fresh .way', 'wait 20', 'say 안바뀜', 'quit'])];
  const second = ['say 다시켜짐', 'until .home .self .who', 'text .self .who', 'wait 5', 'count .fresh .way', shot('after'), 'quit'];
  fs.writeFileSync(at('todo.txt'), first.join('\n') + '\n');
  const p = spawn(at(EXE), [], { cwd: dir, env: { ...process.env, SHADOWNET_TEST: '1', SHADOWNET_DRIVE: at('todo.txt'), SHADOWNET_LOG: at('log.txt'), SHADOWNET_SIZE: '1280x800', SHADOWNET_DATA: at('data/save.json'), SHADOWNET_HOME: at('home'), SHADOWNET_NEWS: `http://127.0.0.1:${server.address().port}/`, SHADOWNET_GAMES: `http://127.0.0.1:${server.address().port}/`, SHADOWNET_NAMES: String(names.port), SHADOWNET_CLOUD: port }, stdio: 'ignore' });
  p.on('error', (e) => ok(how, '켜진다', false, e.message));
  let said = '', code = null;
  p.on('close', (c) => (code = c));
  for (const t = Date.now(); Date.now() - t < 20000 && !/켜짐/.test(text('log.txt')) && code === null; ) await wait(5);
  if (how !== '상함') fs.writeFileSync(at('todo.txt'), second.join('\n') + '\n'); // 다시 켜진 것은 이것을 읽는다
  for (const t = Date.now(); Date.now() - t < 55000; await wait(20)) { const now = text('log.txt'); if (/다시켜짐/.test(now)) { if (/끝\s*$/.test(now)) break; } else if (now) said = now; if (code !== null && /끝\s*$/.test(now)) break; }
  await wait(300);
  const s = said + text('log.txt'), n = (f) => asked.filter((a) => a === f).length, now = (f) => (fs.existsSync(at(f)) ? sha(fs.readFileSync(at(f))) : ''), before = bad;
  if (how === '상함') ok(how, '원래 것과 다르면 바꾸지 않고 알린다', now(EXE) === sha(exe) && now(PAK) === sha(pak) && /받지 못했습니다/.test(s) && /그대로/.test(s) && !/\.way: [1-9]/.test(s));
  else {
    ok(how, '받아 두고 단추를 보인다', /\.fresh \.way: 새 버전으로 다시 켜기/.test(s));
    if (how === '끊김') ok(how, '끊겼을 때는 단추가 없고, 다시 확인하면 받는다', /\.fresh \.way: 0/.test(s) && n(PAK) === 2 && n(EXE) === 1, `${n(EXE)}, ${n(PAK)}`);
    else ok(how, '바뀐 것만 한 번씩 받는다', n(EXE) === 1 && n(PAK) === (how === '고침' ? 0 : 1), `${n(EXE)}, ${n(PAK)}`);
    ok(how, '새 파일로 바뀌었다', now(EXE) === sha(next[EXE]) && now(PAK) === sha(next[PAK]) && !fs.existsSync(at('next')));
    ok(how, '로그인한 채로 다시 켜졌다', /다시켜짐[\s\S]*\.self \.who: 홍길동/.test(s) && !/안바뀜/.test(s));
  }
  if (bad > before) console.log(s);
  for (const f of ['ask', 'after']) if (fs.existsSync(at(f))) fs.writeFileSync(path.join(base, `${id}-${f}.png`), png(fs.readFileSync(at(f))));
  server.close(), server.closeAllConnections(), p.kill();
}
await Promise.all([one('받기', 'a'), one('끊김', 'b'), one('고침', 'c'), one('상함', 'd')]);
await wait(500);
for (const d of 'abcd') fs.rmSync(path.join(base, d), { recursive: true, force: true });
ok('모두', `진짜 설치 폴더와 바로 가기 ${was.length}개 그대로`, JSON.stringify(was) === JSON.stringify(real()));
console.log(`${bad ? `틀린 것 ${bad}개` : '모두 맞음'}, ${((Date.now() - t0) / 1000).toFixed(0)}초`), process.exit(bad ? 1 : 0);
