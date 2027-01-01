// 통합 계정: 아이디와 비밀번호 하나로 두 게임의 계정을 연다. Firebase 를 주소로 바로 부른다 (화면 없음).
//
// 게임 계정은 SHADOWS 와 Soul of Shadows 가 함께 쓰는 16자리 복구 코드 하나로 열린다 (four-shadows/src/cloud.js 와 같은 계산).
// 이 앱은 그 코드를 비밀번호로 봉해 서버에 맡겨 둔다. 서버는 비밀번호도, 코드도 알 수 없다.
//   L  로그인 계정  아이디에서 만든 이름, 비밀번호에서 만든 암호(auth).  logs/{L} = 금고: 비밀번호에서 만든 열쇠(key)로 봉한 코드
//   G  게임 계정    코드에서 만든 이름과 암호.  이름, 고유 코드, 친구, 점수가 모두 여기에 있다
//   R  되찾는 계정  코드에서 만든 이름과 암호.  logs/{R} = 코드로 봉한 { id, auth }. 비밀번호를 잊었을 때 코드로 연다
// 비밀번호를 바꾸는 차례: R 에 옛것과 새것을 함께 적음 -> 금고에 옛것과 새것을 함께 적음 -> 서버의 암호를 바꿈 -> 옛것을 지움.
// 어디에서 끊겨도 옛 비밀번호나 새 비밀번호 가운데 하나로는 반드시 열린다.
const PROJECT = 'shadows-hex-sxt6o', KEY = 'AIzaSyDetDWBgHMrKjWzdewnSeI8eQ61yi0I64E'; // 공개 값이다. 지키는 일은 서버 규칙이 한다
const AUTH = 'https://identitytoolkit.googleapis.com/v1', TOKEN = 'https://securetoken.googleapis.com/v1', DB = 'https://firestore.googleapis.com/v1';
const ROOT = `projects/${PROJECT}/databases/(default)/documents`;
const KEPT = 'net-account', KNOWN = 'net-known'; // 이어 둔 로그인, 이 앱에서 로그인한 적 있는 계정들
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 헷갈리는 0/O, 1/I 제외
const CODE_LEN = 16, ROUNDS = 600000;
const vault = globalThis.nativeVault;
export const fail = (type, more = {}) => Object.assign(new Error(type), { type }, more);

// -- 통신 -----------------------------------
async function call(url, body, headers = {}) {
  let res, left = /:commit$|accounts:signUp/.test(url.split('?')[0]) ? 0 : 1; // 이어져 있던 길이 막 끊긴 순간이면 한 번 더 부른다. 두 번 해도 같은 일만
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 12000);
  try {
    while (!res) {
      try {
        res = await fetch(url, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body), signal: stop.signal });
      } catch {
        if (!left-- || stop.signal.aborted) throw fail('offline');
      }
    }
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  const text = data.error?.message || String(res.status);
  if (/TOO_MANY_ATTEMPTS/.test(text)) throw fail('many');
  if (res.status === 403) throw fail('denied', { text });
  if (res.status === 404) throw fail('missing', { text });
  if (res.status === 409 || res.status === 412) throw fail('conflict', { text });
  if (res.status === 429 || res.status >= 500) throw fail('offline', { text });
  throw fail('bad', { text });
}
const hex = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const random = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => ALPHABET[b % ALPHABET.length]).join('');

// -- 계정 열기. 연 것은 { uid, refresh, token, until } 로 들고 다닌다 --------
const opened = (d) => ({ uid: d.localId || d.user_id, refresh: d.refreshToken || d.refresh_token, token: d.idToken || d.id_token, until: Date.now() + (Number(d.expiresIn || d.expires_in) - 120) * 1000 });
const enter = async (k) => opened(await call(`${AUTH}/accounts:signInWithPassword?key=${KEY}`, { ...k, returnSecureToken: true }));
const create = async (k) => opened(await call(`${AUTH}/accounts:signUp?key=${KEY}`, { ...k, returnSecureToken: true }));
/** s 의 이름표. 오래됐으면 새로 받는다. keys = 새로 받지도 못할 때 처음부터 다시 여는 값 */
async function bearer(s) {
  if (!s.token || Date.now() >= s.until) {
    try {
      Object.assign(s, opened(await call(`${TOKEN}/token?key=${KEY}`, { grant_type: 'refresh_token', refresh_token: s.refresh })));
    } catch (e) {
      if (e.type !== 'bad' || !s.keys) throw e;
      Object.assign(s, await enter(await s.keys()));
    }
  }
  return { Authorization: `Bearer ${s.token}` };
}
const mail = async (salt, v) => `${(await hex(`${salt}:${v}`)).slice(0, 24)}@players.shadows.invalid`;
const loginKeys = async (id, auth) => ({ email: await mail('shadow-net-id', id), password: auth });
const gameKeys = async (code) => ({ email: await mail('shadows-id', code), password: (await hex(`shadows-key:${code}`)).slice(0, 48) });
const backKeys = async (code) => ({ email: await mail('shadow-net-back-id', code), password: (await hex(`shadow-net-back-key:${code}`)).slice(0, 48) });
const backBox = (code) => hex(`shadow-net-back-box:${code}`);
/** 비밀번호 -> { auth: 서버에 보내는 암호, key: 금고의 열쇠 }. 일부러 오래 걸리게 해 넘겨짚기 어렵게 한다 */
async function derive(id, word) {
  const d = await vault.derive(word, await hex(`shadow-net-salt:${id}`), ROUNDS);
  if (!d) throw fail('offline');
  return d;
}

// -- 문서 읽고 쓰기 --------------------------
const enc = (v) => (Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : v === null ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: v });
const dec = (v) => ('arrayValue' in v ? (v.arrayValue.values || []).map(dec) : 'integerValue' in v ? Number(v.integerValue) : 'timestampValue' in v ? v.timestampValue : 'nullValue' in v ? null : (v.stringValue ?? v.booleanValue ?? null));
const plain = (d) => Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, dec(v)]));
const read = async (s, path) => plain(await call(`${DB}/${ROOT}/${path}`, null, await bearer(s)));
/** now = 서버 시각을 적을 칸. isNew = 없을 때만 만든다 */
const put = (path, data, { now = [], isNew = false } = {}) => ({
  update: { name: `${ROOT}/${path}`, fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)])) },
  ...(isNew ? {} : { updateMask: { fieldPaths: Object.keys(data) } }),
  ...(now.length ? { updateTransforms: now.map((fieldPath) => ({ fieldPath, setToServerValue: 'REQUEST_TIME' })) } : {}),
  currentDocument: { exists: !isNew },
});
const commit = async (s, ...writes) => call(`${DB}/${ROOT}:commit`, { writes }, await bearer(s));
/** logs/{나} 의 글 하나 */
const keepNote = async (s, o) => commit(s, { update: { name: `${ROOT}/logs/${s.uid}`, fields: { log: enc(JSON.stringify(o)) } } });
async function note(s) {
  try {
    return JSON.parse((await read(s, `logs/${s.uid}`)).log);
  } catch (e) {
    if (e.type === 'missing' || e instanceof SyntaxError) return null;
    throw e;
  }
}

// -- 나 ------------------------------------
let me = null; // { id, code, name, tag, L, G }
let onGone = () => {};
export const whenGone = (f) => (onGone = f); // 다른 곳에서 비밀번호가 바뀌어 로그인이 풀렸을 때
export const account = () => me && { id: me.id, uid: me.G.uid, name: me.name, tag: me.tag, code: me.code, refresh: me.G.refresh, login: me.L.refresh };
/** 네 글자씩 끊어 읽기 쉽게 */
export const showCode = () => (me?.code || '').replace(/(.{4})(?=.)/g, '$1-');
export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const cleanName = (s) => String(s ?? '').normalize('NFC').replace(/[^0-9A-Za-z_가-힣ㄱ-ㅎㅏ-ㅣ ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 10);
const cleanTag = (s) => /(?:^|#)\s*([1-9]\d{4,6})\s*$/.exec(String(s ?? '').trim())?.[1] || '';
export { cleanTag };
const load = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
let staying = false;
function keep() {
  const known = load(KNOWN) || [];
  if (!known.includes(me.G.uid)) localStorage.setItem(KNOWN, JSON.stringify([...known, me.G.uid].slice(-20)));
  if (!staying) return localStorage.removeItem(KEPT);
  const box = vault.guard(JSON.stringify({ code: me.code, L: { uid: me.L.uid, refresh: me.L.refresh }, G: { uid: me.G.uid, refresh: me.G.refresh } }));
  if (box) localStorage.setItem(KEPT, JSON.stringify({ id: me.id, name: me.name, tag: me.tag, box }));
}
/** 이 앱에서 로그인한 적 있는 계정인지. 게임에 적힌 것이 모르는 계정이면 바꾸기 전에 묻는다 */
export const known = (uid) => (load(KNOWN) || []).includes(uid);

/** 게임 계정을 (없으면 만들어) 열고 이름과 고유 코드를 가져온다. name = 처음 만들 때 쓸 이름 */
async function openGame(code, name) {
  let G;
  try {
    G = await enter(await gameKeys(code));
  } catch (e) {
    if (e.type !== 'bad') throw e;
    G = await create(await gameKeys(code));
  }
  G.keys = () => gameKeys(code);
  return { G, ...(await card(G, name)) };
}
async function card(G, name) {
  let doc;
  try {
    doc = await read(G, `players/${G.uid}`);
  } catch (e) {
    if (e.type !== 'missing') throw e;
    doc = { name: cleanName(name) || '이름 없음', hidden: 1250, points: null, placed: 0, wins: 0, losses: 0, streak: 0, guard: false, peak: null, voids: 0, open: null, last: null };
    await commit(G, put(`players/${G.uid}`, doc, { now: ['made'], isNew: true }));
  }
  return { name: cleanName(doc.name) || '이름 없음', tag: cleanTag(doc.tag) || (await claimTag(G).catch(() => '')) }; // 고유 코드가 없어도 게임은 할 수 있다. 다음에 다시 받는다
}
/** 고유 코드를 하나 차지한다. 다섯 자리에서 고르고, 자꾸 겹치면 자리를 늘린다 */
async function claimTag(G) {
  for (let i = 0; i < 8; i++) {
    const lo = 10 ** (i < 5 ? 4 : 6), tag = String(lo + (crypto.getRandomValues(new Uint32Array(1))[0] % (lo * 9)));
    try {
      await read(G, `tags/${tag}`); // 이미 누가 쓰고 있다
    } catch (e) {
      if (e.type !== 'missing') throw e;
      try {
        await commit(G, put(`tags/${tag}`, { uid: G.uid }, { isNew: true }), put(`players/${G.uid}`, { tag }));
        return tag;
      } catch (x) {
        if (x.type !== 'conflict' && x.type !== 'denied') throw x;
        const got = cleanTag((await read(G, `players/${G.uid}`)).tag); // 그사이 누가 차지했거나, 다른 곳에서 이미 정했다
        if (got) return got;
      }
    }
  }
  throw fail('denied');
}

// -- 금고와 되찾는 계정 -----------------------
const label = (id) => `shadow-net-vault:${id}`;
const sealed = (id, key, code) => vault.seal(key, JSON.stringify({ code }), label(id));
const unsealed = (id, key, box) => { const s = box && vault.unseal(key, box, label(id)); return s ? JSON.parse(s).code : ''; };
/** 되찾는 계정에 아이디와 암호를 적어 둔다. next = 바꾸는 중인 새 암호 */
async function keepBack(code, id, auth, next = '') {
  const k = await backKeys(code);
  let R;
  try {
    R = await enter(k);
  } catch (e) {
    if (e.type !== 'bad') throw e;
    R = await create(k);
  }
  await keepNote(R, { v: 1, box: vault.seal(await backBox(code), JSON.stringify({ id, auth, next }), 'shadow-net-back') });
}
/** 이 코드로 만든 아이디. 없으면 null */
async function back(code) {
  let R;
  try {
    R = await enter(await backKeys(code));
  } catch (e) {
    if (e.type === 'bad') return null;
    throw e;
  }
  const n = await note(R), s = n && vault.unseal(await backBox(code), n.box, 'shadow-net-back');
  return s ? JSON.parse(s) : null;
}
/** 코드가 진짜 게임 계정의 것인지 보고 그 사람의 이름을 가져온다 */
export async function peek(raw) {
  const code = cleanCode(raw);
  if (code.length !== CODE_LEN) throw fail('code');
  let G;
  try {
    G = await enter(await gameKeys(code));
  } catch (e) {
    throw e.type === 'bad' ? fail('code') : e;
  }
  return { code, ...(await card(G, '')), id: (await back(code))?.id || '' };
}

// -- 들어오기 --------------------------------
export const ID = /^[a-z][a-z0-9_]{3,15}$/;
export const cleanId = (s) => String(s || '').trim().toLowerCase();
async function welcome(id, code, L, name, stay) {
  const g = await openGame(code, name);
  me = { id, code, L, G: g.G, name: g.name, tag: g.tag };
  staying = stay;
  keep();
  return account();
}
export async function signIn(rawId, word, stay) {
  const id = cleanId(rawId);
  if (!ID.test(id)) throw fail('login');
  const d = await derive(id, word);
  let L;
  try {
    L = await enter(await loginKeys(id, d.auth));
  } catch (e) {
    throw e.type === 'bad' ? fail('login') : e;
  }
  const n = await note(L);
  if (!n) throw fail('half');
  const code = unsealed(id, d.key, n.box) || unsealed(id, d.key, n.old);
  if (!code) throw fail('broken');
  const who = await welcome(id, code, L, '', stay);
  if (!n.back || n.old) finish(id, code, d, L).catch(() => {}); // 지난번에 다 적지 못한 것을 마저 적는다
  return who;
}
async function finish(id, code, d, L) {
  await keepBack(code, id, d.auth);
  await keepNote(L, { v: 1, box: sealed(id, d.key, code), back: true });
}
/** 새 아이디. code = 이어서 쓸 게임 기록의 복구 코드, 없으면 name 으로 새 기록을 만든다 */
export async function signUp(rawId, word, { code: raw = '', name = '', stay = true }) {
  const id = cleanId(rawId);
  if (!ID.test(id)) throw fail('id');
  if (raw) { const p = await peek(raw); if (p.id && p.id !== id) throw fail('linked', { id: p.id }); }
  const d = await derive(id, word), k = await loginKeys(id, d.auth);
  let L, code = raw ? cleanCode(raw) : random(CODE_LEN);
  try {
    L = await create(k);
  } catch (e) {
    if (e.type !== 'bad') throw e;
    try { // 내가 만들다 만 아이디면 이어서 마무리한다
      L = await enter(k);
    } catch (x) {
      throw x.type === 'bad' ? fail('taken') : x;
    }
    const n = await note(L), had = n && (unsealed(id, d.key, n.box) || unsealed(id, d.key, n.old));
    if (n && (!had || (raw && had !== code))) throw fail('taken');
    if (had) code = had; // 금고까지 만들고 끊겼다. 비밀번호가 맞으니 그 기록의 주인이다
  }
  await keepNote(L, { v: 1, box: sealed(id, d.key, code), back: false });
  const who = await welcome(id, code, L, name, stay);
  await finish(id, code, d, L).catch(() => {}); // 못 적었으면 다음에 로그인할 때 적는다
  return who;
}
/** 비밀번호를 바꾼다. L = 지금 암호로 연 로그인 계정, now = { auth 지금 암호, key 지금 열쇠(복구 코드로 들어왔으면 모른다) }. 금고의 of = old 를 여는 암호의 표시: 지난번에 끊긴 금고에서 어느 쪽이 지금 것인지 가린다 */
async function change(id, code, L, now, word) {
  const d = await derive(id, word), was = await note(L), of = await hex(`shadow-net-of:${now.auth}`);
  await keepBack(code, id, now.auth, d.auth);
  await keepNote(L, { v: 1, box: sealed(id, d.key, code), old: now.key ? sealed(id, now.key, code) : (was?.of === of && was.old) || was?.box || '', of, back: true }); // 끊기고 또 끊겨도 지금 비밀번호로 여는 것이 남는다
  Object.assign(L, opened(await call(`${AUTH}/accounts:update?key=${KEY}`, { idToken: L.token, password: d.auth, returnSecureToken: true })));
  await finish(id, code, d, L).catch(() => {});
  return L;
}
/** 비밀번호를 잊었을 때: 복구 코드로 아이디를 찾는다 */
export async function findId(raw) {
  const p = await peek(raw);
  if (!p.id) throw fail('nologin', { name: p.name });
  return p;
}
export async function reset(raw, word, stay) {
  const code = cleanCode(raw), b = await back(code);
  if (!b) throw fail('nologin');
  let L, now = { auth: b.auth };
  try {
    L = await enter(await loginKeys(b.id, now.auth));
  } catch (e) {
    if (e.type !== 'bad' || !b.next) throw e;
    now = { auth: b.next }; // 지난번에 암호까지 바꾸고 끊겼다
    L = await enter(await loginKeys(b.id, now.auth));
  }
  return welcome(b.id, code, await change(b.id, code, L, now, word), '', stay);
}
export async function changeWord(now, word) {
  const d = await derive(me.id, now);
  let L;
  try {
    L = await enter(await loginKeys(me.id, d.auth));
  } catch (e) {
    throw e.type === 'bad' ? fail('word') : e;
  }
  me.L = await change(me.id, me.code, L, d, word);
  keep();
}
/** 이어 둔 로그인으로 바로 들어간다. 인터넷이 없어도 된다. 없으면 null */
export function resume() {
  const k = load(KEPT), s = k && vault.unguard(k.box);
  if (!s) return null;
  const o = JSON.parse(s);
  me = { id: k.id, name: k.name, tag: k.tag, code: o.code, L: o.L, G: { ...o.G, keys: () => gameKeys(o.code) } };
  staying = true;
  return account();
}
/** 들어온 뒤 서버와 맞춘다: 로그인이 아직 살아 있는지, 이름이 바뀌지 않았는지 */
export async function sync() {
  const who = me;
  try {
    await bearer(who.L);
  } catch (e) {
    if (e.type === 'bad' && who === me) signOut(), onGone();
    throw e;
  }
  const c = await card(who.G, who.name);
  if (who !== me) return null;
  Object.assign(me, c);
  keep();
  return account();
}
export function signOut() {
  me = null;
  localStorage.removeItem(KEPT);
}
export async function rename(raw) {
  const name = cleanName(raw);
  if (!name) throw fail('name');
  await commit(me.G, put(`players/${me.G.uid}`, { name }));
  me.name = name;
  keep();
  return name;
}

// -- 고유 코드와 친구 ------------------------
/** 다른 사람의 이름과 고유 코드 */
export async function playerCard(uid) {
  const d = await read(me.G, `players/${uid}`);
  return { uid, name: cleanName(d.name) || '이름 없음', tag: cleanTag(d.tag) };
}
export async function findByTag(tag) {
  try {
    return await playerCard((await read(me.G, `tags/${tag}`)).uid);
  } catch (e) {
    throw e.type === 'missing' ? fail('tag') : e;
  }
}
/** 나와 이어진 사람 모두: { id, uid: 상대, mine: 내가 보낸 요청인지, ok: 친구인지, key, at } */
export async function links() {
  const G = me.G;
  const rows = await call(`${DB}/${ROOT}:runQuery`, { structuredQuery: { from: [{ collectionId: 'links' }], where: { fieldFilter: { field: { fieldPath: 'who' }, op: 'ARRAY_CONTAINS', value: enc(G.uid) } }, limit: 200 } }, await bearer(G));
  return rows.filter((r) => r.document).map((r) => [r.document.name.split('/').pop(), plain(r.document)]).map(([id, d]) => ({ id, uid: d.who.find((u) => u !== G.uid), mine: d.from === G.uid, ok: d.ok, key: d.key, at: Date.parse(d.at) || 0 }));
}
export async function askLink(uid) {
  const who = [me.G.uid, uid].sort();
  await commit(me.G, put(`links/${who.join('_')}`, { who, from: me.G.uid, ok: false, key: random(32) }, { now: ['at'], isNew: true }));
}
export const acceptLink = (id) => commit(me.G, put(`links/${id}`, { ok: true }));
/** 거절, 요청 취소, 친구 끊기 */
export const cutLink = (id) => commit(me.G, { delete: `${ROOT}/links/${id}` });
/** 두 사람만 아는 값으로 내가 진짜임을 보인다 (값 자체는 보내지 않는다) */
export const proof = (key, nonce, uid) => hex(`shadows-link:${key}:${nonce}:${uid}`);

/** 오류를 사람이 읽을 문장으로 */
export function errorText(e) {
  switch (e?.type) {
    case 'offline': return '서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.';
    case 'many': return '너무 여러 번 시도했습니다. 몇 분 뒤에 다시 시도하세요.';
    case 'login': return '아이디나 비밀번호가 맞지 않습니다.';
    case 'word': return '지금 비밀번호가 맞지 않습니다.';
    case 'half': return '만들다 만 아이디입니다. 새 계정 만들기에서 같은 아이디와 비밀번호를 넣으면 이어집니다.';
    case 'broken': return '계정에 저장된 기록을 열지 못했습니다. 비밀번호 찾기에서 다시 정하세요.';
    case 'id': return '아이디는 영문 소문자로 시작하는 4~16자입니다. 숫자와 밑줄도 쓸 수 있습니다.';
    case 'taken': return '이미 있는 아이디입니다. 다른 아이디를 넣어 주세요.';
    case 'linked': return `이 기록은 이미 아이디 ${e.id}에 이어져 있습니다. 그 아이디로 로그인하세요.`;
    case 'nologin': return '이 기록으로 만든 아이디가 없습니다. 새 계정 만들기에서 이 기록으로 시작할 수 있습니다.';
    case 'code': return '맞는 기록이 없습니다. 복구 코드를 다시 확인하세요.';
    case 'name': return '이름은 한글, 영문, 숫자로 1~10자입니다.';
    case 'tag': return '그 코드를 쓰는 사람이 없습니다. 숫자를 다시 확인하세요.';
    default: return '서버가 요청을 받아들이지 않았습니다. 잠시 뒤 다시 시도하세요.';
  }
}
