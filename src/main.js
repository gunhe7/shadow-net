// SHADOW.net: 로그인 하나로 SHADOW 의 게임을 설치하고 켜는 앱. 위쪽 줄, 창의 일, 들어오고 나가기
import './site.css';
import './act.css';
import './gate.css';
import './home.css';
import * as Art from './art.js';
import * as Cloud from './cloud.js';
import * as Game from './game.js';
import * as Prefs from './settings.js';
import * as Social from './social.js';
import { openLogin } from './login.js';
import { openSetup, putting } from './setup.js';
import { $, $$, ask, make, say, way } from './ui.js';

const App = globalThis.nativeApp, app = $('#app');
const top = make(`<header class="top" data-grip><div class="brand" aria-label="SHADOW.net">${Art.mark()}${Art.name()}</div><nav class="nav" aria-label="게임">${Game.GAMES.map((g) => `<button type="button" data-id="${g.id}">${g.name}</button>`).join('')}</nav><div class="fresh"></div><div class="win"><button type="button" data-w="set" aria-label="설정">${Art.gear}</button><button type="button" data-w="lower" aria-label="내리기">${Art.shrink}</button><button type="button" data-w="grow" aria-label="키우기">${Art.grow}</button><button type="button" data-w="shut" aria-label="닫기">${Art.cross}</button></div></header>`);
app.append(top);
let home = null;

// -- 게임 갈피 --------------------------------
function turn(id) {
  for (const b of $$('.nav button', top)) b.setAttribute('aria-current', String(b.dataset.id === id));
  localStorage.setItem('net-page', id);
  Game.show(id);
}
$('.nav', top).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) turn(b.dataset.id); });

// -- 창 -------------------------------------
async function shut() {
  if (globalThis.nativeSetup) { if (!putting()) App.quit(); return; }
  if (home && Prefs.get('close') === 'tray') {
    App.away();
    if (!localStorage.getItem('net-tray')) { localStorage.setItem('net-tray', '1'); App.tell('SHADOW.net', '트레이에서 계속 켜져 있습니다. 설정에서 바꿀 수 있습니다.'); }
    return;
  }
  if (Game.busy() && !(await ask({ title: '받는 중입니다', body: '<p>지금 끝내면 받던 것은 남겨 두고, 다음에 이어서 받습니다.</p>', acts: [['끝내기', true], ['계속 받기', null]] }))) return;
  App.quit();
}
const WIN = { set: () => home && Prefs.openSettings({ renamed: Social.announce, leave, fresh }), lower: () => App.lower(), grow: () => App.grow(), shut };
$('.win', top).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) WIN[b.dataset.w](); });
addEventListener('shut', shut);
addEventListener('trayplay', () => { const id = App.picked(); if (!home) return App.reveal(); if (id) { turn(id); Game.play(id); } }); // 로그인하지 않았으면 그 화면을 보여 준다
/** 게임을 직접 켜면 게임 대신 이 앱이 그 게임의 쪽으로 열린다 */
addEventListener('turnpage', () => { const id = App.picked(); if (home) turn(id); else localStorage.setItem('net-page', id); });
addEventListener('winsize', () => top.classList.toggle('large', App.large()));

// -- 이 앱의 새 버전: 조용히 받아 두고, 다시 켤 때 바뀐다 -------------
let taken = '', looking = false;
async function restart() {
  if (Game.busy() && !(await ask({ title: '게임을 받는 중입니다', body: '<p>다시 켜면 받던 것은 남겨 두고 이어서 받습니다.</p>', acts: [['다시 켜기', true], ['나중에', null]] }))) return;
  App.again();
}
async function fresh(loud = false) {
  if (looking && loud) say('새 버전을 확인하고 있습니다.');
  if (looking || globalThis.nativeSetup) return;
  looking = true;
  const n = taken ? { version: taken } : await App.news();
  if (!n) { if (loud) say(`SHADOW.net ${App.version}은 최신 버전입니다.`); looking = false; return; }
  if (!taken && loud) say(`새 버전 ${n.version}을 받고 있습니다.`);
  if (taken || (await App.take())) {
    taken = n.version;
    const slot = $('.fresh', top);
    if (!slot.childElementCount) { slot.append(make(way('새 버전으로 다시 켜기'))); slot.firstElementChild.addEventListener('click', restart); }
  } else if (loud) say('새 버전을 받지 못했습니다. 잠시 뒤 다시 시도하세요.', true);
  looking = false;
}
setInterval(() => fresh(), 6 * 3600000);

// -- 들어오고 나가기 ----------------------------
async function gate(said = '') {
  document.body.classList.add('out');
  await openLogin(app, said);
  enter();
}
function enter() {
  document.body.classList.remove('out');
  home = make('<main class="home"></main>');
  app.prepend(home);
  Game.openGames(home, () => Social.announce(), (on) => top.classList.toggle('deep', on));
  Social.openSocial(home);
  const last = localStorage.getItem('net-page');
  turn(Game.GAMES.some((g) => g.id === last) ? last : Game.first());
}
function leave(said = '') {
  if (!home) return;
  Cloud.signOut();
  Social.closeSocial();
  Game.closeGames();
  home.remove();
  home = null;
  gate(said);
}
Cloud.whenGone(() => leave('비밀번호가 바뀌어 로그인이 풀렸습니다. 새 비밀번호로 로그인하세요.'));
if (App.picked()) localStorage.setItem('net-page', App.picked()); // 게임을 직접 켜서 열렸다
if (globalThis.nativeSetup) {
  document.body.classList.add('out', 'setup');
  openSetup(app);
} else if (Cloud.resume()) {
  enter();
  Cloud.sync().then(() => Social.announce(), (e) => { if (e.type !== 'bad') console.warn('맞추지 못함', e.type); });
} else gate();
App.seen();
setTimeout(() => fresh(), 4000);
