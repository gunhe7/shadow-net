// 설치 파일로 켰을 때의 화면: 어디에 놓을지 묻고, 놓고, 그것을 켠다. 로그인 화면과 같은 장면이라 켜진 앱으로 그대로 이어진다
import * as Art from './art.js';
import { openHero } from './hero.js';
import { $, act, bytes, make, sleep, tick, ticked, way } from './ui.js';

const SAYS = {
  room: '디스크에 남은 공간이 모자랍니다. 다른 위치를 고르거나 공간을 비워 주세요.',
  write: '이 폴더에는 설치할 수 없습니다. 다른 위치를 골라 주세요.',
  running: 'SHADOW.net이 켜져 있습니다. 끝낸 뒤 다시 눌러 주세요.',
  broken: '설치 파일이 망가졌습니다. 설치 파일을 다시 받아 주세요.',
};
let busy = false;
/** 놓는 중인지. 그동안은 창을 닫지 않는다 */
export const putting = () => busy;
export function openSetup(root) {
  const S = globalThis.nativeSetup, App = globalThis.nativeApp;
  let dir = S.spot();
  const page = make(`<section class="gate"><div class="sight"></div><div class="dusk" data-grip></div><div class="post"><div class="seal">${Art.mark()}${Art.name()}</div><div class="form"><h1>SHADOW의 모든 게임을<br>한곳에서</h1><div class="spot"><span>설치 위치</span><b></b><small></small>${way('다른 위치 고르기', 'data-pick')}</div>${tick('desk', '바탕 화면에 바로 가기 만들기', true)}<p class="wrong" role="alert"></p>${act('설치', Art.down)}</div></div></section>`);
  const go = $('.act', page), wrong = $('.wrong', page), other = $('[data-pick]', page);
  const show = () => {
    const free = S.room(dir);
    $('.spot b', page).textContent = dir;
    $('.spot small', page).textContent = `필요한 공간 ${bytes(S.size)}, 남은 공간 ${bytes(free)}`;
  };
  root.append(page);
  openHero($('.sight', page));
  show();
  go.focus();
  other.addEventListener('click', async () => {
    if (busy) return;
    const d = await S.pick(dir);
    if (d && !busy) dir = d, wrong.textContent = '', show();
  });
  go.addEventListener('click', async () => {
    if (busy) return;
    busy = true, go.disabled = true, wrong.textContent = '';
    $('span', go).textContent = '설치하는 중';
    const [how] = await Promise.all([S.take(dir, ticked(page, 'desk')), sleep(700)]); // 눈 깜짝할 새 끝나도 무슨 일이 있었는지 보이게
    if (how === 'ok') {
      $('span', go).textContent = '여는 중';
      S.play(dir);
      await sleep(900); // 켜진 앱의 창이 뜰 때까지 이 창이 자리를 지킨다
      App.quit();
      return;
    }
    busy = false, go.disabled = false;
    $('span', go).textContent = '다시 설치';
    wrong.textContent = SAYS[how] || SAYS.write;
    show();
  });
}
