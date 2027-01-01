// 통합 계정 시험: node native/test/account.mjs. 가짜 서버에서 src/cloud.js 를 그대로 돌린다 (진짜 서버에 닿지 않는다)
import { pbkdf2Sync, createHmac, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { startFake } from './fake-firebase.mjs';

const f = await startFake(), at = f.cloud.hosts.auth, real = globalThis.fetch;
let cut = 0, calls = 0; // cut = 이만큼 부른 뒤 인터넷이 끊긴다
globalThis.fetch = (u, o) => {
  calls++;
  if (cut && --cut === 0) { cut = 1; return Promise.reject(new Error('끊김')); }
  return real(String(u).replace(/^https:\/\/\w+\.googleapis\.com/, at), o);
};
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, String(v)), removeItem: (k) => void mem.delete(k) };
const mac = (k, s) => createHmac('sha256', k).update(s).digest('hex');
globalThis.nativeVault = {
  derive: async (w, salt) => { const k = pbkdf2Sync(w, salt, 10, 32, 'sha256'); return { auth: mac(k, 'auth').slice(0, 48), key: mac(k, 'vault') }; },
  seal: (key, text, label) => { const n = randomBytes(12), c = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), n); c.setAAD(Buffer.from(label)); const b = Buffer.concat([c.update(text, 'utf8'), c.final()]); return Buffer.concat([n, c.getAuthTag(), b]).toString('base64'); },
  unseal: (key, box, label) => { try { const b = Buffer.from(box, 'base64'), d = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), b.subarray(0, 12)); d.setAAD(Buffer.from(label)), d.setAuthTag(b.subarray(12, 28)); return d.update(b.subarray(28), null, 'utf8') + d.final('utf8'); } catch { return null; } },
  guard: (s) => Buffer.from(s).toString('base64'),
  unguard: (s) => Buffer.from(s, 'base64').toString(),
};
const C = await import('../../src/cloud.js');
let bad = 0;
const ok = (what, v) => { if (!v) bad++; console.log(`${v ? '  맞음' : '틀림!!'}  ${what}`); };
const type = async (p) => { try { await p; return 'ok'; } catch (e) { return e.type || String(e.stack); } };
const settle = () => new Promise((r) => setTimeout(r, 120));

const a = await C.signUp('Hong_1', 'password-1', { name: '홍길동' });
ok(`새 아이디 ${a.id} ${a.name}#${a.tag}`, a.id === 'hong_1' && a.name === '홍길동' && /^\d{5,7}$/.test(a.tag) && a.code.length === 16);
ok('서버에 코드도 비밀번호도 없다', ![...f.docs.values()].some((d) => JSON.stringify(d).includes(a.code)) && ![...f.users.values()].some((u) => u.password.includes('password')));
ok('같은 아이디는 못 만든다', (await type(C.signUp('hong_1', 'other-pass', { name: '남' }))) === 'taken');
ok('짧은 아이디', (await type(C.signUp('ab', 'password-1', { name: '남' }))) === 'id');
ok('틀린 비밀번호', (await type(C.signIn('hong_1', 'wrong', true))) === 'login');
ok('없는 아이디', (await type(C.signIn('nobody', 'password-1', true))) === 'login');
const b = await C.signIn('hong_1', 'password-1', true);
ok('로그인하면 같은 게임 계정', b.uid === a.uid && b.code === a.code && b.tag === a.tag);
ok('이어 둔 로그인', C.resume()?.uid === a.uid && (await C.sync())?.name === '홍길동');
ok('이 기록으로 또 만들 수 없다', (await type(C.signUp('second', 'password-2', { code: a.code }))) === 'linked');
ok('복구 코드로 아이디를 찾는다', (await C.findId(a.code)).id === 'hong_1');
ok('이름 바꾸기', (await C.rename('임꺽정')) === '임꺽정' && (await C.sync()).name === '임꺽정');
ok('틀린 지금 비밀번호', (await type(C.changeWord('nope', 'password-3'))) === 'word');
await C.changeWord('password-1', 'password-3');
ok('바꾼 비밀번호로', (await type(C.signIn('hong_1', 'password-1', true))) === 'login' && (await C.signIn('hong_1', 'password-3', true)).code === a.code);
const old = mem.get('net-account');
await C.reset(a.code, 'password-4', true);
ok('잊은 비밀번호 다시 정하기', (await C.signIn('hong_1', 'password-4', true)).uid === a.uid && (await type(C.signIn('hong_1', 'password-3', true))) === 'login');
mem.set('net-account', old);
let gone = false;
C.whenGone(() => (gone = true)), C.resume();
ok('다른 컴퓨터에서 바꾸면 로그인이 풀린다', (await type(C.sync())) === 'bad' && gone && !mem.has('net-account'));

// 비밀번호를 바꾸다 어디에서 끊겨도 옛것이나 새것 가운데 하나로 열린다
let now = 'password-4';
for (let n = 1; n < 20; n++) {
  const next = `next-word-${n}`;
  cut = n;
  const how = await type(C.reset(a.code, next, true));
  await settle(), (cut = 0);
  const was = await type(C.signIn('hong_1', now, true)), is = await type(C.signIn('hong_1', next, true));
  await settle();
  ok(`바꾸다 ${n}번째 말에서 끊김 (${how}): 옛것 ${was}, 새것 ${is}`, (was === 'ok') !== (is === 'ok') && C.account().code === a.code);
  if (is === 'ok') now = next;
  if (how === 'ok') break;
}
// 두 번 이어서 끊겨도 지금 비밀번호로 열린다. 설정에서 바꾸는 것과 복구 코드로 다시 정하는 것 모두
const brief = () => new Promise((r) => setTimeout(r, 25)), part = process.argv[2] || ''; // 설정 | 복구: 그 갈래만 (오래 걸리므로 나누어 함께 돌린다)
for (const [what, change] of [['설정에서', (w) => C.changeWord(now, w)], ['복구 코드로', (w) => C.reset(a.code, w, true)]].filter(([w]) => w.startsWith(part))) {
  let wrong = 0, tried = 0;
  for (let n = 1; n < 14; n++) for (let m = 1; m < 14; m++) {
    const words = [`one-${n}-${m}-${what.length}`, `two-${n}-${m}-${what.length}`];
    await C.signIn('hong_1', now, true), await brief();
    for (const [w, k] of [[words[0], n], [words[1], m]]) { cut = k, await type(change(w)), await brief(), (cut = 0); }
    const open = [];
    for (const w of [now, ...words]) if ((await type(C.signIn('hong_1', w, true))) === 'ok' && C.account().code === a.code) open.push(w);
    tried++;
    if (open.length !== 1) { wrong++, console.log(`   ${what} ${n}번째, ${m}번째 말에서 끊김: 열리는 비밀번호 ${open.length}개`); await C.reset(a.code, words[1], true); now = words[1]; } else now = open[0];
    await brief();
  }
  ok(`${what} 바꾸다 두 번 이어서 끊긴 ${tried}가지: 늘 하나로 열린다`, !wrong);
}
// 세 번 이어서 끊긴다: 설정에서 바꾸다, 그다음 또 바꾸거나 들어오다, 마지막으로 복구 코드로 다시 정하다. 그때는 지금 열쇠를 몰라 금고의 어느 쪽이 지금 것인지 가려야 한다
if (!part || part === '세번') {
  let wrong = 0, tried = 0, turn = 0;
  for (const first of [5, 6, 7, 8, 9, 10]) for (const second of ['', '바꿈 5', '바꿈 6', '들어옴 7', '들어옴 8', '들어옴 9', '들어옴 10']) for (const last of [7, 8, 9]) {
    if (process.argv[3] && turn++ % 2 !== Number(process.argv[3])) continue; // 0 | 1: 반씩 나누어 함께 돌린다
    const words = [1, 2, 3].map((k) => `w${k}-${first}-${second}-${last}`), [what, k] = second.split(' ');
    await C.signIn('hong_1', now, true), await brief();
    cut = first;
    const is = (await type(C.changeWord(now, words[0]))) === 'ok' ? words[0] : now;
    await brief(), (cut = 0);
    if (what) cut = Number(k), await type(what === '바꿈' ? C.changeWord(is, words[1]) : C.signIn('hong_1', is, true)), await brief(), (cut = 0);
    cut = last, await type(C.reset(a.code, words[2], true)), await brief(), (cut = 0);
    const open = [];
    for (const w of [now, ...words]) if ((await type(C.signIn('hong_1', w, true))) === 'ok' && C.account().code === a.code) open.push(w);
    tried++;
    if (open.length !== 1) { wrong++, console.log(`   ${first} / ${second} / ${last}번째 말에서 끊김: 열리는 비밀번호 ${open.length}개`); await C.reset(a.code, words[2], true); now = words[2]; } else now = open[0];
    await brief();
  }
  ok(`세 번 이어서 끊긴 ${tried}가지: 늘 하나로 열린다`, !wrong);
}
ok('끊긴 뒤에도 다시 정할 수 있다', (await type(C.reset(a.code, 'password-5', true))) === 'ok' && (await type(C.signIn('hong_1', 'password-5', true))) === 'ok');

// 가입하다 끊겨도 같은 아이디와 비밀번호로 이어진다
for (let n = 1; n < 20; n++) {
  const id = `cut_${n}`;
  cut = n;
  const how = await type(C.signUp(id, 'password-1', { name: '끊김' }));
  await settle(), (cut = 0);
  let then = await type(C.signIn(id, 'password-1', true));
  if (then === 'half' || then === 'login') then = await type(C.signUp(id, 'password-1', { name: '끊김' }));
  await settle();
  const again = await type(C.signIn(id, 'password-1', true)), found = (await C.findId(C.account().code)).id;
  ok(`가입하다 ${n}번째 말에서 끊김 (${how}): 다시 ${then}, 로그인 ${again}`, then === 'ok' && again === 'ok' && found === id);
  if (how === 'ok' && n > 12) break;
}

// 끊긴 뒤 같은 칸에서 그대로 다시 눌러도 이어진다
for (let n = 1, over = false; n < 30 && !over; n++) {
  const id = `again_${n}`;
  cut = n;
  const how = await type(C.signUp(id, 'password-1', { name: '다시' }));
  await settle(), (cut = 0);
  const then = await type(C.signUp(id, 'password-1', { name: '다시' })), code = C.account()?.code;
  await settle();
  const again = await type(C.signIn(id, 'password-1', true));
  ok(`가입하다 ${n}번째 말에서 끊기고 다시 누름 (${how}): ${then}`, then === 'ok' && again === 'ok' && C.account().code === code && C.account().name === '다시' && (await C.findId(code)).id === id);
  over = how === 'ok' && n > 12;
}
ok('남의 아이디는 비밀번호를 모르면 못 잇는다', (await type(C.signUp('again_1', 'password-2', { name: '남' }))) === 'taken');

// 게임에서 쓰던 기록으로 시작
const key = async (c) => {
  const h = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, '0')).join('');
  return { email: `${(await h(`shadows-id:${c}`)).slice(0, 24)}@players.shadows.invalid`, password: (await h(`shadows-key:${c}`)).slice(0, 48) };
};
const made = await (await real(`${at}/accounts:signUp`, { method: 'POST', body: JSON.stringify(await key('ABCDEFGHJKLMNPQR')) })).json();
f.docs.set(`players/${made.localId}`, { name: '게임친구', tag: '54321', hidden: 1400, points: 1400, placed: 5, wins: 9, losses: 3, streak: 1, guard: false, peak: 1400, voids: 0, open: null, last: null, made: 1 });
f.docs.set('tags/54321', { uid: made.localId });
ok('없는 복구 코드', (await type(C.signUp('third', 'password-1', { code: 'ZZZZZZZZZZZZZZZZ' }))) === 'code');
const c = await C.signUp('third', 'password-1', { code: 'abcd-efgh-jklm-npqr' });
ok('다른 기록을 이미 있는 내 아이디에 덮어쓰지 않는다', (await type(C.signUp('hong_1', 'password-5', { code: 'abcd-efgh-jklm-npqr' }))) === 'linked' && (await type(C.signUp('again_2', 'password-1', { code: a.code }))) === 'linked');
ok('쓰던 기록이 그대로 이어진다', c.uid === made.localId && c.name === '게임친구' && c.tag === '54321');

// 친구
await C.askLink(a.uid);
ok('요청을 보냈다', (await C.links()).some((l) => l.uid === a.uid && l.mine && !l.ok));
await C.signIn('hong_1', 'password-5', true);
const ask = (await C.links()).find((l) => l.uid === c.uid);
ok('요청이 왔다', ask && !ask.mine && !ask.ok);
await C.acceptLink(ask.id);
ok('친구가 됐다', (await C.links()).find((l) => l.uid === c.uid).ok && (await C.findByTag('54321')).name === '게임친구' && (await type(C.findByTag('99999'))) === 'tag');
await C.cutLink(ask.id);
ok('끊었다', !(await C.links()).length);
ok('규칙이 거절한 적 없음', !f.log.length);
console.log(bad ? `\n틀린 것 ${bad}개` : `\n모두 맞음 (서버를 부른 횟수 ${calls})`);
if (f.log.length) console.log(f.log.slice(0, 5));
process.exit(bad ? 1 : 0);
