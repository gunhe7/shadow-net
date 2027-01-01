// 오른쪽의 친구창: 내 이름, 받은 요청, 접속한 친구, 접속하지 않은 친구
import * as Art from './art.js';
import * as Cloud from './cloud.js';
import { createFriends, friendErrorText } from './friends.js';
import * as Game from './game.js';
import { $, ask, copy, esc, make, say, way } from './ui.js';

const App = globalThis.nativeApp;
const stateText = (s) => (s === 'net' ? '접속 중' : `${Game.nameOf(s)} 하는 중`);
let side = null, told = '', open = ''; // open = 펼쳐 둔 친구

const friends = createFriends({
  state: Game.doing,
  onChange: () => draw(),
  onAsk: (list, first) => {
    const text = list.length > 1 ? `${list[0].name} 님 말고도 ${list.length - 1}명이 친구 요청을 보냈습니다.` : `${list[0].name} 님이 친구 요청을 보냈습니다.`;
    if (first) return;
    if (App.focused()) say(text); else App.tell('친구 요청', text);
  },
  onAccepted: (c) => { const text = `${c.name} 님과 친구가 됐습니다.`; if (App.focused()) say(text); else App.tell('친구', text); },
  onState: (c, was, now) => { if (now !== 'net' && was && was !== now && !App.focused()) App.tell(c.name, `${Game.nameOf(now)}을 시작했습니다.`.replace('SHADOWS을', 'SHADOWS를').replace('Shadows을', 'Shadows를')); },
});
export const announce = () => { friends.announce(); drawMe(); };

function drawMe() {
  const a = Cloud.account();
  if (!side || !a) return;
  const now = Game.doing(), key = `${a.name}#${a.tag}|${now}`, box = $('.self', side);
  if (box.dataset.of === key) return;
  box.dataset.of = key;
  box.classList.toggle('play', now !== 'net');
  box.innerHTML = `${Art.spark}<button type="button" class="who" aria-label="내 코드 복사"><b>${esc(a.name)}</b><em>${a.tag ? `#${esc(a.tag)}` : ''}</em>${Art.copy}</button><small>${stateText(now)}</small>`;
}
const pal = (f) => {
  const on = open === f.uid;
  return `<li class="pal ${f.state ? (f.state === 'net' ? 'here' : 'here play') : ''} ${on ? 'open' : ''}" data-uid="${esc(f.uid)}"><button type="button" class="card" data-do="open" aria-expanded="${on}">${Art.spark}<b>${esc(f.name)}</b>${f.state ? `<small>${stateText(f.state)}</small>` : ''}</button>${on ? `<div class="more">${f.tag ? way(`#${esc(f.tag)} 복사`, 'data-do="tag"') : ''}${way('친구 끊기', 'data-do="cut"')}</div>` : ''}</li>`;
};
const askRow = (f) => `<li class="pal ask" data-uid="${esc(f.uid)}"><div class="card">${Art.spark}<b>${esc(f.name)}</b><small>${f.mine ? '수락을 기다리는 중' : '친구 요청을 보냈습니다'}</small></div><div class="more">${f.mine ? way('요청 취소', 'data-do="no"') : way('수락', 'data-do="yes"') + way('거절', 'data-do="no"')}</div></li>`;
function draw() {
  if (!side) return;
  const all = friends.list(), asks = all.filter((f) => !f.ok && !f.mine), sent = all.filter((f) => !f.ok && f.mine), pals = all.filter((f) => f.ok), here = pals.filter((f) => f.state), away = pals.filter((f) => !f.state);
  const part = (title, rows) => (rows.length ? `<h3>${title}</h3><ul>${rows.join('')}</ul>` : '');
  const bad = friends.trouble();
  const html = !friends.ready() || (bad && !all.length) ? (bad ? `<p class="none">${esc(Cloud.errorText(bad))}</p>${way('다시 불러오기', 'data-do="again"')}` : '<p class="none">친구를 불러오는 중입니다.</p>')
    : all.length ? part('받은 요청', asks.map(askRow)) + part(`접속 중 ${here.length}`, here.map(pal)) + part(`오프라인 ${away.length}`, away.map(pal)) + part('보낸 요청', sent.map(askRow))
    : '<p class="none">아직 친구가 없습니다. 친구의 <nobr>이름#코드</nobr>를 넣어 요청을 보내 보세요. 게임에서 사귄 친구도 여기에 함께 보입니다.</p>';
  if (html === told) return;
  told = html;
  $('.pals', side).innerHTML = html;
}
async function add() {
  const r = await ask({
    title: '친구 추가',
    body: `<p>친구의 이름과 코드를 넣어 주세요. 내 코드는 <b>${esc(Cloud.account().name)}#${esc(Cloud.account().tag)}</b>입니다.</p><label class="field"><span>이름#코드</span><input name="tag" type="text" maxlength="24" spellcheck="false" autocomplete="off"><i></i></label>`,
    acts: [['요청 보내기', true], ['취소', null]],
    check: (box) => friends.add($('input', box).value).catch((e) => { throw Object.assign(new Error('친구'), { said: friendErrorText(e) }); }),
  });
  if (r) say(r.friend ? `${r.card.name} 님과 친구가 됐습니다.` : `${r.card.name} 님에게 친구 요청을 보냈습니다.`);
}
const DO = {
  open: (uid) => { open = open === uid ? '' : uid; draw(); },
  tag: (uid) => { const f = friends.list().find((x) => x.uid === uid); copy(`${f.name}#${f.tag}`, '친구의 코드를 복사했습니다.'); },
  yes: async (uid) => { await friends.accept(uid); say('이제 친구입니다.'); },
  no: (uid) => friends.cut(uid),
  cut: async (uid) => { const f = friends.list().find((x) => x.uid === uid); if (await ask({ title: `${esc(f.name)} 님과 친구를 끊을까요?`, body: '<p>두 게임의 친구 목록에서도 함께 사라집니다.</p>', acts: [['친구 끊기', true], ['취소', null]] })) await friends.cut(uid); },
  again: () => friends.refresh(),
};
export function openSocial(root) {
  told = open = '';
  side = make(`<aside class="side" aria-label="친구"><div class="self"></div><div class="head"><h2>친구</h2><button type="button" class="plus" aria-label="친구 추가">${Art.plus}</button></div><div class="pals"></div></aside>`);
  side.addEventListener('click', (e) => {
    if (e.target.closest('.who')) { const a = Cloud.account(); return copy(`${a.name}#${a.tag}`, '내 코드를 복사했습니다. 친구에게 보내 주세요.'); }
    if (e.target.closest('.plus')) return add();
    const b = e.target.closest('[data-do]');
    if (b) Promise.resolve(DO[b.dataset.do](b.closest('.pal')?.dataset.uid)).catch((x) => say(friendErrorText(x), true));
  });
  root.append(side);
  drawMe(), draw();
  friends.start();
}
export function closeSocial() { friends.stop(); side?.remove(); side = null; }
addEventListener('focus', () => friends.look());
