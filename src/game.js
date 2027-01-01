// 게임마다 한 쪽: 온 화면 그림, 큰 단추(설치, 업데이트, 플레이), 받는 중의 막대, 게임 관리, 바뀐 점
import * as Art from './art.js';
import * as Cloud from './cloud.js';
import * as Prefs from './settings.js';
import { $, $$, act, ask, bytes, copy, esc, glow, make, say, sleep, tick, ticked, way } from './ui.js';

const N = globalThis.nativeGames, App = globalThis.nativeApp;
export const GAMES = [
  { id: 'shadows', name: 'SHADOWS', art: 'board.jpg', logo: 'logo-shadows.webp', line: '말 열둘 가운데<br>진짜는 둘' },
  { id: 'soul', name: 'Soul of Shadows', art: 'souls.jpg', logo: 'logo-soul.webp', line: '다섯 그림자 사이를 옮겨 다니는 영혼' },
];
const SAYS = {
  net: '받다가 인터넷이 끊겼습니다. 다시 누르면 이어서 받습니다.',
  room: '디스크에 남은 공간이 모자랍니다. 설치 위치를 바꾸거나 공간을 비워 주세요.',
  write: '파일을 놓지 못했습니다. 이 폴더에 쓸 수 있는지 확인해 주세요.',
  wrong: '받은 파일이 원래 것과 다릅니다. 다시 눌러 처음부터 받아 주세요.',
  running: '게임이 켜져 있습니다. 게임을 끈 뒤 다시 눌러 주세요.',
};
const state = new Map(GAMES.map((g) => [g.id, { g, here: N.look(g.id), news: null, asking: false, flow: null, speed: 0, running: false, opening: false, wrong: '', page: null, told: '' }]));
let onChange = () => {}, onDeep = () => {}; // onDeep(굴려 내려갔는지)
/** 지금 하고 있는 게임. 없으면 'net' */
export const doing = () => GAMES.find((g) => state.get(g.id).running)?.id || 'net';
export const busy = () => [...state.values()].some((s) => s.flow);
export const nameOf = (id) => GAMES.find((g) => g.id === id)?.name || '';
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const stale = (s) => s.here.installed && s.news?.state === 'ok' && newer(s.news.version, s.here.version);

// -- 그리기 ----------------------------------
/** 단추가 있는 자리에 지금 무엇을 보일지. 같으면 다시 그리지 않는다 */
function deed(s) {
  const n = s.news, h = s.here;
  if (s.flow) return { k: 'flow' };
  if (s.running) return { k: 'on', html: `${act('플레이 중', Art.play, 'disabled')}`, fine: `버전 ${h.version}` };
  if (s.opening) return { k: 'open', html: `${act('여는 중', Art.play, 'disabled')}`, fine: `버전 ${h.version}` };
  const manage = h.installed ? way('게임 관리', 'data-do="manage"') : '';
  if (stale(s)) return { k: 'new', html: act('업데이트', Art.down, 'data-do="update"') + manage, fine: `새 버전 ${n.version} (${bytes(n.size)}), 지금 버전 ${h.version}` };
  if (h.installed) return { k: 'play', html: act('플레이', Art.play, 'data-do="play"') + manage, fine: `버전 ${h.version}` };
  if (!n || s.asking) return { k: 'wait', html: act('확인하는 중', Art.down, 'disabled'), fine: '' };
  if (n.state === 'offline') return { k: 'off', html: act('다시 확인', '', 'data-do="check"'), fine: '인터넷에 연결되면 설치할 수 있습니다.' };
  if (n.state !== 'ok') return { k: 'none', html: act('브라우저에서 플레이', Art.play, 'data-do="site"'), fine: '설치해서 하는 윈도우판을 준비하고 있습니다.' };
  return { k: 'get', html: act('설치', Art.down, 'data-do="install"'), fine: `버전 ${n.version}, ${bytes(n.size)}` };
}
function draw(s) {
  if (!s.page) return;
  const d = deed(s), key = JSON.stringify(d) + s.wrong, slot = $('.deed', s.page);
  if (key !== s.told) {
    s.told = key;
    if (d.k === 'flow') slot.innerHTML = `<div class="flow"><div class="bar"><i></i></div><p><b></b><span class="how"></span>${way('멈추기', 'data-do="halt"')}</p></div>`;
    else slot.innerHTML = `<div class="acts">${d.html}</div><p class="fine">${esc(d.fine)}</p><p class="wrong" role="alert">${esc(s.wrong)}</p>`;
  }
  if (d.k === 'flow') {
    const f = s.flow, p = f.all ? Math.min(1, f.got / f.all) : 0, left = s.speed > 1e4 ? (f.all - f.got) / s.speed : 0;
    $('.bar i', slot).style.width = `${(p * 100).toFixed(2)}%`;
    $('b', slot).textContent = f.stopping ? '멈추는 중' : f.stage === 0 ? '파일을 살펴보는 중' : f.stage === 2 ? '파일을 놓는 중' : `받는 중 ${Math.floor(p * 100)}%`;
    $('.how', slot).textContent = f.stage === 1 && !f.stopping ? `${bytes(f.got)} / ${bytes(f.all)}${s.speed > 1e4 ? `, ${bytes(s.speed)}/초` : ''}${left > 1 ? `, ${left > 90 ? `${Math.ceil(left / 60)}분` : `${Math.ceil(left)}초`} 남음` : ''}` : '';
    $('.way', slot).hidden = f.stage === 2 || f.stopping;
  }
  const notes = s.news?.notes || [], list = $('.rows', s.page), word = `${s.news?.version}|${notes.length}`;
  if (list.dataset.of !== word) {
    list.dataset.of = word;
    $('.news', s.page).hidden = $('.peek', s.page).hidden = !notes.length;
    $('.news h2 small', s.page).textContent = s.news?.version || '';
    list.innerHTML = notes.map((t) => `<li>${esc(t)}</li>`).join('');
  }
}
const drawAll = () => { for (const s of state.values()) draw(s); onChange(); };

// -- 하는 일 ----------------------------------
/** 새 버전이 있는지 본다 */
export async function check(id, loud = false) {
  const s = state.get(id);
  if (s.asking || s.flow) return;
  s.asking = true, s.wrong = '', draw(s);
  const n = await N.news(id);
  s.asking = false;
  if (n.state !== 'offline' || s.news?.state !== 'ok') s.news = n; // 끊겼을 때는 아까 본 것을 그대로 둔다
  s.here = N.look(id);
  drawAll();
  if (loud) say(n.state === 'offline' ? '서버에 연결하지 못했습니다.' : stale(s) ? `새 버전 ${n.version}이 있습니다.` : '최신 버전입니다.', n.state === 'offline');
}
async function take(id, dir, desk) {
  const s = state.get(id), first = !s.here.installed;
  s.wrong = '', s.speed = 0, s.flow = { stage: 0, got: 0, all: s.news?.size || 0, stopping: false };
  drawAll();
  let last = { at: performance.now(), got: -1 };
  const beat = setInterval(() => {
    const f = N.flow(id), now = performance.now();
    if (!f || !s.flow) return;
    Object.assign(s.flow, f);
    if (now - last.at > 900) { if (last.got >= 0 && f.stage === 1) { const v = ((f.got - last.got) * 1000) / (now - last.at); s.speed = s.speed ? s.speed * 0.6 + v * 0.4 : v; } last = { at: now, got: f.got }; }
    draw(s);
  }, 120);
  const how = await N.take(id, dir, desk);
  clearInterval(beat);
  s.flow = null, s.here = N.look(id);
  s.wrong = how === 'ok' || how === 'stop' ? '' : SAYS[how];
  drawAll();
  if (how === 'ok' && !App.focused()) App.tell(s.g.name, first ? '설치가 끝났습니다. 플레이할 수 있습니다.' : '업데이트가 끝났습니다.');
  return how;
}
async function install(s) {
  let dir = N.spot(s.g.id, Prefs.get('base'));
  const show = (box) => { const free = N.room(dir); $('.spot b', box).textContent = dir; $('.spot small', box).textContent = `필요한 공간 ${bytes(s.news.size)}, 남은 공간 ${bytes(free)}`; $('.spot small', box).classList.toggle('bad', free < s.news.size * 1.05 + 7e7); };
  const ok = await ask({
    title: `${s.g.name} 설치`,
    body: `<div class="spot"><span>설치 위치</span><b></b><small></small>${way('다른 위치 고르기', 'data-pick')}</div>${tick('desk', '바탕 화면에 바로 가기 만들기', true)}`,
    acts: [['설치', true], ['취소', null]],
    wire: (box) => { show(box); $('[data-pick]', box).addEventListener('click', async () => { const d = await N.pick(s.g.id, dir); if (d) dir = d, show(box); }); },
    check: async (box) => ({ desk: ticked(box, 'desk') }),
  });
  if (ok) take(s.g.id, dir, ok.desk);
}
/** 처음 보일 게임: 하나만 설치되어 있으면 그것 */
export const first = () => (!N.look('soul').installed && N.look('shadows').installed ? 'shadows' : 'soul');
/** 게임을 켠다. 통합 계정을 먼저 넘긴다 */
export async function play(id) {
  const s = state.get(id), a = Cloud.account();
  if (!s?.here.installed || !a || s.opening || s.flow || s.running) return;
  const k = N.kept(id);
  if (k && k.uid !== a.uid && k.code && !Cloud.known(k.uid)) { // 로그인한 적 없는 계정의 기록이 있다
    const shown = k.code.replace(/(.{4})(?=.)/g, '$1-');
    App.reveal(); // 트레이에서 눌렀어도 묻는 말이 보이게
    const go = await ask({
      title: '게임에 다른 계정이 있습니다',
      body: `<p>이 컴퓨터의 ${s.g.name}에는 <b>${esc(k.name || '이름 없음')}${k.tag ? `#${esc(k.tag)}` : ''}</b> 계정이 이어져 있습니다. 계속하면 <b>${esc(a.name)}#${esc(a.tag)}</b> 계정으로 바꿔서 켭니다.</p>${k.id ? `<p>바꾸기 전의 계정은 아이디 <b>${esc(k.id)}</b>로 로그인하면 이어집니다. 비밀번호가 기억나지 않으면 먼저 취소하고, 로그아웃한 뒤 비밀번호 찾기에서 다시 정하세요.</p>` : `<p>바꾸기 전의 기록에는 아직 아이디가 없습니다. 이어 가려면 아래 복구 코드를 적어 두었다가 새 계정 만들기에서 넣으세요.</p><button class="code" type="button" aria-label="복구 코드 복사">${esc(shown)}${Art.copy}</button>`}`,
      acts: [['바꾸고 플레이', true], ['취소', null]],
      wire: (box) => $('.code', box)?.addEventListener('click', () => copy(shown, '복구 코드를 복사했습니다.')),
    });
    if (!go) return;
  }
  const how = N.hand(id, a.uid, a.code, a.refresh, a.tag, a.id, a.login);
  if (how === 'running') { s.running = true; return drawAll(); }
  const fail = (text) => { s.wrong = text, App.reveal(), draw(s); };
  if (how !== 'ok') return fail('계정을 게임에 넘기지 못했습니다. 설치한 폴더에 쓸 수 있는지 확인해 주세요.');
  const on = N.play(id);
  if (on === 'off') return; // 윈도우가 묻는 창에서 아니라고 했다
  if (on !== 'ok') return fail('게임을 켜지 못했습니다. 게임 관리에서 파일을 검사해 보세요.');
  s.wrong = '', s.opening = true;
  drawAll();
  for (let i = 0; i < 60 && !N.running(id); i++) await sleep(250);
  s.opening = false, s.running = N.running(id);
  drawAll();
  if (s.running && Prefs.get('play') === 'lower') App.lower();
}
async function manage(s) {
  const id = s.g.id;
  const pick = await ask({
    title: s.g.name,
    body: `<div class="list"><button type="button" data-v="check"><b>업데이트 확인</b><small>지금 버전 ${esc(s.here.version)}</small></button><button type="button" data-v="mend"><b>파일 검사</b><small>빠지거나 망가진 파일만 다시 받습니다</small></button><button type="button" data-v="reveal"><b>폴더 열기</b><small>${esc(s.here.dir)}</small></button><button type="button" data-v="remove"><b>게임 지우기</b><small>계정과 친구는 서버에 남습니다</small></button></div>`,
    acts: [],
    wire: (box, close) => { for (const b of $$('[data-v]', box)) b.addEventListener('click', () => close(b.dataset.v)); },
  });
  if (pick === 'check') check(id, true);
  if (pick === 'reveal') N.reveal(id);
  if (pick === 'mend') {
    await check(id);
    if (s.news?.state !== 'ok') return say('인터넷에 연결되어 있을 때 검사할 수 있습니다.', true);
    if ((await take(id, s.here.dir, false)) === 'ok') say('파일이 모두 온전합니다.');
  }
  if (pick === 'remove') {
    const lone = N.lone(id, Cloud.account().uid); // 아이디가 없는 기록은 이 컴퓨터에만 있다. 지우면 되찾을 수 없다
    const sure = await ask({ title: `${s.g.name}을 지울까요?`.replace('SHADOWS을', 'SHADOWS를').replace('Shadows을', 'Shadows를'), body: `<p>설치한 파일을 모두 지웁니다. 계정과 이름, 친구, 경쟁전 기록은 서버에 남아 다시 설치하면 이어집니다.</p>${lone ? '<p>아직 아이디가 없는 기록이 있어, 저장된 게임 설정은 이 컴퓨터에 남겨 둡니다.</p>' : tick('data', '이 컴퓨터에 저장된 게임 설정도 지우기', false)}`, acts: [['지우기', true], ['취소', null]], check: async (box) => ({ data: ticked(box, 'data') }) });
    if (!sure) return;
    const { dir } = s.here; // 지우는 동안 창이 앞으로 나오면 s.here 가 바뀐다
    const how = await N.remove(id, sure.data);
    if (how === 'ok') localStorage.setItem(`net-left-${id}`, sure.data ? '' : dir); // 로그아웃할 때 남겨 둔 저장 파일의 로그인도 지운다
    s.here = N.look(id);
    s.wrong = how === 'ok' ? '' : SAYS[how];
    drawAll();
    if (how === 'ok') say(`${s.g.name} 삭제가 끝났습니다.`);
  }
}
const DO = {
  play: (s) => play(s.g.id), install, manage, check: (s) => check(s.g.id), site: (s) => App.link(N.site(s.g.id)),
  update: (s) => take(s.g.id, s.here.dir, false),
  halt: (s) => { s.flow.stopping = true; N.halt(s.g.id); draw(s); },
};

// -- 쪽 만들기 ---------------------------------
export function openGames(root, changed, deep) {
  onChange = changed, onDeep = deep;
  for (const g of GAMES) {
    const s = state.get(g.id);
    s.told = '';
    s.page = make(`<article class="page ${g.id}" aria-label="${g.name}"><section class="scene"><img class="key" src="${g.art}" alt=""><div class="tell"><img class="logo" src="${g.logo}" alt="${g.name}"><h1>${g.line}</h1><div class="deed"></div></div><div class="peek" hidden>${way('바뀐 점', 'data-peek')}</div></section><section class="wall news" hidden><h2>바뀐 점<small></small></h2><ul class="rows"></ul></section></article>`);
    s.page.addEventListener('click', (e) => {
      const b = e.target.closest('[data-do]');
      if (b && !b.disabled) DO[b.dataset.do](s);
      if (e.target.closest('[data-peek]')) $('.news', s.page).scrollIntoView({ behavior: 'smooth' });
    });
    s.page.addEventListener('scroll', () => { glow(); if (s.page.classList.contains('on')) onDeep(s.page.scrollTop > 40); });
    root.append(s.page);
    draw(s);
  }
  for (const g of GAMES) check(g.id);
}
export function closeGames() { for (const s of state.values()) s.page?.remove(), (s.page = null); }
export function show(id) {
  const p = state.get(id).page, again = p.classList.contains('on');
  for (const s of state.values()) s.page?.classList.toggle('on', s.g.id === id);
  if (again) $('.scene', p).scrollIntoView({ behavior: 'smooth' }); else onDeep(p.scrollTop > 40);
}
setInterval(() => {
  let moved = false;
  for (const s of state.values()) {
    if (!s.here.installed || s.opening) continue;
    const r = N.running(s.g.id);
    if (r !== s.running) { s.running = r, moved = true; if (!r) s.here = N.look(s.g.id); } // 게임이 스스로 새 버전으로 바뀌었을 수 있다
  }
  if (moved) drawAll();
}, 2000);
setInterval(() => { for (const g of GAMES) if (!state.get(g.id).running) check(g.id); }, 3 * 3600000);
addEventListener('focus', () => { for (const s of state.values()) if (!s.flow) { const h = N.look(s.g.id); if (h.installed !== s.here.installed || h.version !== s.here.version) s.here = h, drawAll(); } });
