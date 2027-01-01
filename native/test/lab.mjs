// 시험장: 가짜 서버들(계정, 이름표, 게임 내려받기)을 이 컴퓨터에 띄우고 play.exe 를 시킨 대로 몇 개든 한꺼번에 돌린다. 진짜 서버에는 닿지 않는다
//   node native/test/lab.mjs <결과 폴더> <크기=1440x880> <시킬 말 파일> [...]
// 파일에 적는 것 (나머지는 drive.cpp): as <아이디> (로그인 화면을 거쳐 그 사람으로 들어간다), env <이름> <값>, {code:<아이디>} (그 사람의 복구 코드)
//   had <게임> <계정> <버전> (그 계정으로 하던 게임이 이미 설치되어 있다. old = 게임에서만 쓰던 손님 계정, none = 로그인하지 않고 단계 모드만 한 사람. 끝에 id 를 붙이면 게임에서 SHADOW 아이디로 로그인해 둔 것, 또 aside 를 붙이면 아이디가 없던 때 남긴 것까지 있다), shop <slow=초당 바이트> <pak=크기> <spoil=망가뜨려 줄 파일> (저만의 가게)
//   start <말> (그 말을 붙여 켠다. /open soul 은 게임을 직접 켰을 때), --- (껐다가 그대로 다시 켠다), elsewhere <아이디> <새 비밀번호> (그 사이 다른 컴퓨터에서 비밀번호를 바꾼다)
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { pbkdf2Sync, createHmac, createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { startFake } from './fake-firebase.mjs';
import { startNames } from './names.mjs';
import { play } from './play.mjs';
import { OUT } from '../tools/build.mjs';

/** 노드에서 src/cloud.js 를 돌릴 수 있게 앱의 금고를 흉내 낸다. rounds 를 주면 그만큼만 되풀이한다 */
export async function cloudOf(at, rounds = 0) {
  const real = globalThis.fetch, mem = new Map(), mac = (k, s) => createHmac('sha256', k).update(s).digest('hex');
  globalThis.fetch = (u, o) => real(String(u).replace(/^https:\/\/\w+\.googleapis\.com/, at), o);
  globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, String(v)), removeItem: (k) => void mem.delete(k) };
  globalThis.nativeVault = {
    derive: async (w, salt, n) => { const k = pbkdf2Sync(w, salt, rounds || n, 32, 'sha256'); return { auth: mac(k, 'auth').slice(0, 48), key: mac(k, 'vault') }; },
    seal: (key, text, label) => { const n = randomBytes(12), c = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), n); c.setAAD(Buffer.from(label)); const b = Buffer.concat([c.update(text, 'utf8'), c.final()]); return Buffer.concat([n, c.getAuthTag(), b]).toString('base64'); },
    unseal: (key, box, label) => { try { const b = Buffer.from(box, 'base64'), d = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), b.subarray(0, 12)); d.setAAD(Buffer.from(label)), d.setAuthTag(b.subarray(12, 28)); return d.update(b.subarray(28), null, 'utf8') + d.final('utf8'); } catch { return null; } },
    guard: (s) => Buffer.from(s).toString('base64'), unguard: (s) => Buffer.from(s, 'base64').toString(),
  };
  return import('../../src/cloud.js');
}
/** 사람들: 홍길동에게는 친구 다섯, 받은 요청 하나, 보낸 요청 하나가 있다 */
export async function people(at, docs) {
  const C = await cloudOf(at), who = {};
  for (const [id, name] of [['hong_1', '홍길동'], ['mina_2', '미나'], ['wind_3', '바람의노래'], ['moon_4', '달그림자'], ['tower_5', '검은탑'], ['long_6', '이름이열글자인친구다'], ['guest_7', '낯선손님'], ['wait_8', '느린답장']]) who[id] = await C.signUp(id, 'password-1', { name });
  const as = (id) => C.signIn(id, 'password-1', true), link = async (from, to, ok) => { await as(from); await C.askLink(who[to].uid); if (ok) { await as(to); await C.acceptLink((await C.links()).find((l) => l.uid === who[from].uid).id); } };
  for (const id of ['mina_2', 'wind_3', 'moon_4', 'tower_5', 'long_6']) await link(id, 'hong_1', true);
  await link('guest_7', 'hong_1', false), await link('hong_1', 'wait_8', false);
  // 게임에서만 쓰던 손님: 아이디가 없다
  const h = (s) => createHash('sha256').update(s).digest('hex'), code = 'QRSTUVWXYZ234567', made = await (await fetch(`${at}/accounts:signUp`, { method: 'POST', body: JSON.stringify({ email: `${h(`shadows-id:${code}`).slice(0, 24)}@players.shadows.invalid`, password: h(`shadows-key:${code}`).slice(0, 48) }) })).json();
  docs.set(`players/${made.localId}`, { name: '옛손님', tag: '77777', hidden: 1400, points: 1400, placed: 5, wins: 9, losses: 3, streak: 1, guard: false, peak: 1400, voids: 0, open: null, last: null, made: 1 }), docs.set('tags/77777', { uid: made.localId });
  who.none = { name: '그림자1234', trial: 7 };
  who.old = { uid: made.localId, code, name: '옛손님', tag: '77777', refresh: made.refreshToken };
  return who;
}
/** 게임을 내려받는 곳. games/<아이디>/ 의 파일로 목록을 만든다. slow = 초당 바이트, broken = 한 번만 엉뚱한 것을 준다 */
export function shop(dir, { slow = 0 } = {}) {
  const hits = [], spoil = new Set();
  const server = http.createServer((q, r) => {
    const url = decodeURIComponent(q.url.split('?')[0]), f = path.join(dir, url);
    hits.push(`${url} ${q.headers.range || ''}`.trim());
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return void ((r.statusCode = 404), r.end());
    let b = fs.readFileSync(f);
    if (spoil.delete(url)) b = Buffer.from(b.map((v, i) => (i % 1000 ? v : v ^ 1)));
    const from = Number(/bytes=(\d+)-/.exec(q.headers.range || '')?.[1] || 0);
    if (from) r.writeHead(206, { 'Content-Range': `bytes ${from}-${b.length - 1}/${b.length}`, 'Content-Length': b.length - from }); else r.writeHead(200, { 'Content-Length': b.length });
    if (!slow) return void r.end(b.subarray(from));
    let at = from;
    const go = () => { if (r.destroyed) return; if (at >= b.length) return void r.end(); r.write(b.subarray(at, (at += slow / 20))), setTimeout(go, 50); };
    go();
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done({ at: `http://127.0.0.1:${server.address().port}/`, hits, spoil, close: () => server.close() })));
}
/** 진짜 설치 폴더, 바로 가기의 모습. 시험은 이것을 바꾸면 안 된다 (게임이 스스로 적는 data 는 빼고 본다) */
export function real() {
  const l = [], base = path.join(process.env.LOCALAPPDATA, 'Programs'), menu = path.join(process.env.APPDATA, 'Microsoft/Windows/Start Menu/Programs');
  const see = (d, want) => { if (fs.existsSync(d)) for (const n of fs.readdirSync(d)) if (want(n)) { const s = fs.statSync(path.join(d, n)); if (s.isFile()) l.push(`${path.join(d, n)} ${s.size} ${s.mtimeMs}`); } };
  for (const g of ['SHADOWS', 'Soul of Shadows', 'SHADOW.net']) see(path.join(base, g), () => true);
  for (const d of [menu, path.join(process.env.USERPROFILE, 'Desktop'), path.join(process.env.OneDrive || process.env.USERPROFILE, 'Desktop')]) see(d, (n) => /shadow/i.test(n));
  return l.sort();
}
const sha = (b) => createHash('sha256').update(b).digest('hex');
/** 게임 하나를 가게에 내놓는다. files = { 이름: 내용 } */
export function stock(dir, at, id, version, notes, files) {
  const to = path.join(dir, id);
  fs.mkdirSync(to, { recursive: true });
  const list = Object.entries(files).map(([name, b]) => { const as = name.replace(/ /g, '.'); fs.writeFileSync(path.join(to, as), b); return { name, url: `${at}${id}/${as}`, size: b.length, sha256: sha(b) }; });
  fs.writeFileSync(path.join(to, 'app.json'), JSON.stringify({ version, notes, files: list }));
}

if (process.argv[1]?.endsWith('lab.mjs')) {
  const [, , out, size, ...files] = process.argv, dir = path.resolve(out), t0 = Date.now();
  fs.mkdirSync(dir, { recursive: true });
  const cloud = await startFake(), names = await startNames(), port = +new URL(cloud.cloud.hosts.auth).port;
  const goods = path.join(dir, 'shop'), store = await shop(goods, { slow: Number(process.env.SLOW) || 0 });
  const fake = process.env.FAKE || path.join(OUT, 'fake-game.exe'), exe = fs.existsSync(fake) ? fs.readFileSync(fake) : Buffer.from('MZ');
  stock(goods, store.at, 'soul', '2.4.0', ['균열의 몬스터 넷을 새로 만들었습니다.', '홈 화면에서 캐릭터를 더 크게 볼 수 있습니다.', '한타에서 프레임이 떨어지던 문제를 고쳤습니다.'], { 'Soul of Shadows.exe': exe, 'game.pak': randomBytes(Number(process.env.PAK) || 3e6) });
  if (process.env.SHADOWS) stock(goods, store.at, 'shadows', process.env.SHADOWS, ['브라우저 없이 켜지는 윈도우판이 나왔습니다.', '구슬을 끼울 때의 소리를 다시 만들었습니다.'], { 'SHADOWS.exe': exe, 'game.pak': randomBytes(2e6) });
  const who = await people(cloud.cloud.hosts.auth, cloud.docs), C = await cloudOf(cloud.cloud.hosts.auth);
  console.log(`준비 ${((Date.now() - t0) / 1000).toFixed(1)}초`);
  const was = real();
  const all = await Promise.all(files.map(async (file) => {
    const name = path.basename(file, '.txt'), env = { SHADOWNET_NAMES: String(names.port), SHADOWNET_CLOUD: String(port), SHADOWNET_GAMES: store.at };
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('//')).filter((l) => { const m = /^env (\S+) (.*)$/.exec(l); if (m) env[m[1]] = m[2]; return !m; });
    const as = lines.findIndex((l) => l.startsWith('as '));
    if (as >= 0) lines.splice(as, 1, 'until .gate .act', 'click input[name="id"]', `type ${lines[as].slice(3)}`, 'click input[name="word"]', 'type password-1', 'click .gate .act', 'until .home .side .pal', 'wait 1');
    const home = path.join(dir, `${name}-home`), key = `HKCU\\Software\\SHADOW.net.Test\\${path.basename(home)}`, data = path.join(dir, `${name}-save.json`);
    fs.rmSync(home, { recursive: true, force: true }), fs.rmSync(data, { force: true }), fs.rmSync(data + '.old', { force: true });
    Object.assign(env, { SHADOWNET_HOME: home, SHADOWNET_DATA: data });
    const GAME = { soul: ['Soul of Shadows', 'SoulOfShadows'], shadows: ['SHADOWS', 'SHADOWS-Hex'] };
    const phases = [[]];
    let out = `==== ${name}\n`, own = null;
    for (const l of lines) {
      const had = /^had (\S+) (\S+) (\S+)( id)?( aside)?$/.exec(l), open = /^shop (.*)$/.exec(l);
      if (had) { // 이미 설치되어 있던 것처럼 놓는다 (시험 폴더와 시험 등록에만)
        const [title, reg] = GAME[had[1]], to = path.join(home, 'Programs', title), a = who[had[2]], me = { uid: a.uid, code: a.code, refresh: a.refresh || '', tag: a.tag, ...(had[4] ? { id: a.id, login: a.login } : {}) };
        fs.mkdirSync(path.join(to, 'data'), { recursive: true }), fs.writeFileSync(path.join(to, `${title}.exe`), exe), fs.writeFileSync(path.join(to, 'game.pak'), '옛 꾸러미');
        const left = had[5] ? [{ uid: a.uid, code: a.code }] : null, save = JSON.stringify(had[1] === 'soul' ? { account: me, name: a.name, settings: { volume: 3 }, ...(left && { 'accounts-left': left }) } : { 'shadows-account': JSON.stringify(me), 'shadows-profile': JSON.stringify({ name: a.name, trial: a.trial || 0 }), 'shadows-settings': 'x', ...(left && { 'shadows-accounts-left': JSON.stringify(left) }) });
        fs.writeFileSync(path.join(to, 'data/save.json'), save);
        if (had[1] === 'shadows' && a.uid) fs.writeFileSync(path.join(to, 'data/save.json.old'), save); // SHADOWS 는 한 번 전의 것을 남긴다
        if (left) fs.writeFileSync(path.join(to, `data/save-${a.uid.slice(0, 12)}.json`), save);
        for (const [k, v] of [['InstallLocation', to], ['DisplayVersion', had[3]]]) spawnSync('reg', ['add', `${key}\\${reg}`, '/v', k, '/d', v, '/f'], { stdio: 'ignore' });
      } else if (open) {
        const o = Object.fromEntries(open[1].split(' ').map((x) => x.split('='))), d = path.join(dir, `${name}-shop`);
        own = await shop(d, { slow: Number(o.slow) || 0 }), env.SHADOWNET_GAMES = own.at;
        stock(d, own.at, 'soul', '2.4.0', ['균열의 몬스터 넷을 새로 만들었습니다.'], { 'Soul of Shadows.exe': exe, 'game.pak': randomBytes(Number(o.pak) || 3e6) });
        stock(d, own.at, 'shadows', '1.0.0', ['브라우저 없이 켜지는 윈도우판이 나왔습니다.', '구슬을 끼울 때의 소리를 다시 만들었습니다.'], { 'SHADOWS.exe': exe, 'game.pak': randomBytes(2e6) });
        if (o.spoil) own.spoil.add(o.spoil);
      } else if (l === '---') phases.push([]); else phases.at(-1).push(l.replace(/\{code:(\w+)\}/g, (_, id) => who[id].code));
    }
    for (const [i, part] of phases.entries()) {
      const else_ = part.findIndex((l) => l.startsWith('elsewhere '));
      if (else_ >= 0) { const [, id, word] = part.splice(else_, 1)[0].split(' '); await C.reset(who[id].code, word, false); }
      const begin = part.findIndex((l) => l.startsWith('start ')), args = begin >= 0 ? part.splice(begin, 1)[0].slice(6).split(' ') : [];
      const r = await play(part, dir, { size, sec: 75, env, name, args });
      out += `${i ? '-- 다시 켬\n' : ''}${r.log}${r.err ? `---- 말썽\n${r.err.slice(0, 4000)}` : ''}끝난 값 ${r.code}\n`;
    }
    for (const [g, [title, reg]] of Object.entries(GAME)) { // 윈도우에 적힌 버전, 게임에 적힌 계정
      const v = /DisplayVersion\s+REG_SZ\s+(\S+)/.exec(spawnSync('reg', ['query', `${key}\\${reg}`, '/v', 'DisplayVersion'], { encoding: 'utf8' }).stdout || '')?.[1];
      if (v) out += `${title} 등록된 버전 ${v}\n`;
      const d = path.join(home, 'Programs', title, 'data');
      if (fs.existsSync(d)) for (const f of fs.readdirSync(d)) { const j = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')), a = g === 'soul' ? j.account : JSON.parse(j['shadows-account'] || '{}'), id = a?.uid ? Object.keys(who).find((k) => who[k].uid === a.uid && who[k].code === a.code) : '(계정 없음)'; out += `${title} ${f.replace(a?.uid?.slice(0, 12), '<uid>')}: ${id || '(새 계정)'} [${Object.keys(j)}]${a?.id ? ` 아이디 ${a.id}${a.login ? ', 로그인 표 있음' : ''}` : ''}\n`; }
    }
    spawnSync('reg', ['delete', key, '/f'], { stdio: 'ignore' });
    if (own) out += `저만의 가게: ${own.hits.join(' | ')}\n`;
    return out;
  }));
  console.log(all.join('\n'));
  const now = real(), moved = [...was.filter((x) => !now.includes(x)), ...now.filter((x) => !was.includes(x))];
  console.log(moved.length ? `!!!! 진짜 설치 폴더나 바로 가기가 바뀌었다\n${moved.join('\n')}` : `진짜 설치 폴더와 바로 가기 ${was.length}개 그대로`);
  if (cloud.log.length) console.log('규칙이 거절:', cloud.log.slice(0, 8));
  console.log(`이름표 서버: ${names.log.slice(0, 10).join(' | ')}\n가게: ${store.hits.slice(0, 14).join(' | ')}\n모두 ${((Date.now() - t0) / 1000).toFixed(0)}초`);
  process.exit(0);
}
