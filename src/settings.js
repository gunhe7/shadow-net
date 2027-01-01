// 설정. 이 컴퓨터에만 적는다: 닫기 단추, 게임을 켤 때의 창, 설치 위치. 계정 일도 여기서 한다
import * as Art from './art.js';
import * as Cloud from './cloud.js';
import { $, $$, ask, copy, esc, field, say, stop, way } from './ui.js';

const App = globalThis.nativeApp, KEY = 'net-settings', FIRST = { close: 'tray', play: 'lower', base: '' };
let now = { ...FIRST };
try { now = { ...FIRST, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* 처음 값으로 */ }
export const get = (k) => now[k];
export function set(k, v) { now[k] = v; localStorage.setItem(KEY, JSON.stringify(now)); }

const GAMES = [['shadows', 'SHADOWS'], ['soul', 'Soul of Shadows']];
const choice = (k, title, opts, v) => `<div class="row" data-k="${k}"><b>${title}</b><div class="two" role="radiogroup" aria-label="${title}">${opts.map(([id, l]) => `<button type="button" role="radio" data-v="${id}" aria-checked="${v === id}">${l}</button>`).join('')}</div></div>`;
const line = (title, text, button) => `<div class="row"><b>${title}</b><span>${text}</span>${button}</div>`;

/** hooks: renamed() 이름이 바뀜, leave() 로그아웃, fresh() 앱 업데이트 확인 */
export async function openSettings({ renamed, leave, fresh }) {
  const a = Cloud.account(), base = () => esc(now.base || globalThis.nativeGames.spot('soul').replace(/\\[^\\]+$/, ''));
  const pick = await ask({
    title: '설정', wide: true, acts: [],
    body: `<div class="rules"><section><h3>계정</h3>${line('아이디', esc(a.id), '')}${line('이름', `${esc(a.name)}<em>#${esc(a.tag)}</em>`, way('바꾸기', 'data-go="name"'))}${line('비밀번호', '', way('바꾸기', 'data-go="word"'))}${line('복구 코드', '', way('보기', 'data-go="code"'))}${line('로그인', '', way('로그아웃', 'data-go="out"'))}</section><section><h3>앱</h3>${choice('close', '닫기 단추를 누르면', [['tray', '트레이로 내리기'], ['quit', '끝내기']], now.close)}${choice('play', '게임을 켜면', [['lower', '창 내리기'], ['stay', '그대로 두기']], now.play)}${choice('early', '윈도우를 켤 때', [['on', '함께 켜기'], ['off', '켜지 않기']], App.early() ? 'on' : 'off')}${line('게임을 설치할 곳', `<span class="base">${base()}</span>`, way('바꾸기', 'data-base'))}${line('버전', App.version, way('업데이트 확인', 'data-go="fresh"'))}</section></div>`,
    wire: (box, close) => {
      for (const b of $$('[data-go]', box)) b.addEventListener('click', () => close(b.dataset.go));
      for (const b of $$('.two button', box)) b.addEventListener('click', () => {
        const k = b.closest('.row').dataset.k;
        for (const x of $$('button', b.parentElement)) x.setAttribute('aria-checked', String(x === b));
        if (k === 'early') App.early(b.dataset.v === 'on'); else set(k, b.dataset.v);
      });
      $('[data-base]', box).addEventListener('click', async () => {
        const d = await globalThis.nativeGames.pick('soul', globalThis.nativeGames.spot('soul', now.base));
        if (d) set('base', d.replace(/\\[^\\]+$/, '')), ($('.base', box).textContent = now.base);
      });
    },
  });
  const back = () => openSettings({ renamed, leave, fresh });
  if (pick === 'name') {
    const ok = await ask({ title: '이름 바꾸기', body: `<p>두 게임과 친구 목록에서 함께 쓰는 이름입니다. 게임에는 다음에 켤 때 바뀝니다.</p>${field('name', '이름', { max: 10, value: a.name })}`, acts: [['바꾸기', true], ['취소', null]], check: (box) => Cloud.rename($('input', box).value).catch((e) => { throw stop(Cloud.errorText(e)); }) });
    if (ok) renamed(), say('이름을 바꿨습니다.');
    return back();
  }
  if (pick === 'word') {
    const ok = await ask({
      title: '비밀번호 바꾸기', body: `<p>다른 컴퓨터에서는 새 비밀번호로 다시 로그인해야 합니다.</p>${field('now', '지금 비밀번호', { type: 'password', max: 64 })}${field('next', '새 비밀번호', { type: 'password', max: 64, see: true, hint: '여덟 자 이상' })}`, acts: [['바꾸기', true], ['취소', null]],
      check: async (box) => { const [was, next] = $$('input', box).map((i) => i.value); if (!was) throw stop('지금 비밀번호를 넣어 주세요.'); if (next.length < 8) throw stop('새 비밀번호는 여덟 자 이상으로 정해 주세요.'); await Cloud.changeWord(was, next).catch((e) => { throw stop(Cloud.errorText(e)); }); },
    });
    if (ok) say('비밀번호를 바꿨습니다.');
    return back();
  }
  if (pick === 'code') {
    await ask({ title: '복구 코드', body: `<p>비밀번호를 잊었을 때 계정을 되찾는 코드입니다. 이 코드를 아는 사람은 누구나 이 계정을 쓸 수 있으니 아무에게도 알려 주지 마세요.</p><button class="code" type="button" aria-label="복구 코드 복사">${esc(Cloud.showCode())}${Art.copy}</button>`, acts: [['확인', true]], wire: (box) => $('.code', box).addEventListener('click', () => copy(Cloud.showCode(), '복구 코드를 복사했습니다.')) });
    return back();
  }
  if (pick === 'out') {
    const ok = await ask({
      title: '로그아웃할까요?', body: '<p>이 컴퓨터의 두 게임에서도 로그아웃합니다. 설치한 게임은 그대로 남습니다.</p><p>Soul of Shadows의 최근 전적은 경쟁전을 한 적이 있을 때만 이어집니다.</p><p>비밀번호가 기억나지 않으면 먼저 복구 코드를 적어 두세요.</p>', acts: [['로그아웃', true], ['취소', null]],
      check: async () => { for (const [id, name] of GAMES) if (globalThis.nativeGames.running(id)) throw stop(`${name}를 끈 뒤 다시 눌러 주세요.`); },
    });
    if (!ok) return back();
    const left = GAMES.filter(([id]) => globalThis.nativeGames.forget(id, a.uid, localStorage.getItem(`net-left-${id}`) || '') !== 'ok'); // 다음 사람이 게임에 남은 로그인으로 들어가지 못하게
    leave();
    if (left.length) say(`${left.map(([, name]) => name).join(', ')}에 남은 로그인을 지우지 못했습니다. 다시 로그인한 뒤 한 번 더 로그아웃해 주세요.`, true);
    return;
  }
  if (pick === 'fresh') fresh(true);
}
