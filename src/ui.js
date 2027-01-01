// 화면을 만드는 요령: 요소 만들기, 묻는 창, 짧은 알림, 단추에 비치는 빛
import * as Art from './art.js';

export const $ = (q, r = document) => r.querySelector(q);
export const $$ = (q, r = document) => [...r.querySelectorAll(q)];
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** 글로 적은 요소 하나를 만든다 */
export const make = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const act = (label, icon = '', more = '') => `<button class="act" type="button" ${more}><i></i>${icon}<span>${label}</span></button>`;
export const way = (label, more = '') => `<button class="way" type="button" ${more}>${label}</button>`;
/** 칸. plain = 영문만 쳐지는 칸. 비밀번호는 보이게 해 두었을 때도 그렇다 */
export const field = (name, label, { type = 'text', value = '', max = 0, plain = false, hint = '', see = false } = {}) =>
  `<label class="field" data-of="${name}"><span>${label}</span><input name="${name}" type="${type}" value="${esc(value)}" ${max ? `maxlength="${max}"` : ''} ${plain || type === 'password' ? 'data-plain' : ''} spellcheck="false" autocomplete="off">${see ? '<button class="see" type="button">보기</button>' : ''}<i></i>${hint ? `<small>${hint}</small>` : ''}</label>`;
/** 켜고 끄는 마름모 */
export const tick = (name, label, on) => `<button class="tick" type="button" role="checkbox" data-name="${name}" aria-checked="${!!on}"><i></i>${label}</button>`;
export const bytes = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}GB` : n >= 1e6 ? `${Math.round(n / 1e6)}MB` : `${Math.max(1, Math.round(n / 1e3))}KB`);

// -- 단추에 비치는 빛. 마우스 쪽 면이 빛나고 그림자는 반대로 눕는다 --------
let px = 0, py = 0, due = 0;
function shine() {
  due = 0;
  for (const e of $$('.act, .wall')) {
    const r = e.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight || !r.width) continue;
    const x = px - r.left, y = py - r.top;
    if (e.matches('.wall')) { e.style.setProperty('--mx', `${x.toFixed(0)}px`); e.style.setProperty('--my', `${y.toFixed(0)}px`); continue; }
    e.style.setProperty('--bx', `${x.toFixed(0)}px`);
    e.style.setProperty('--by', `${y.toFixed(0)}px`);
    e.style.setProperty('--bsx', (Math.max(-1, Math.min(1, (r.width / 2 - x) / 420)) * 13).toFixed(1));
  }
}
export const glow = () => (due ||= requestAnimationFrame(shine)); // 화면이 움직였을 때 빛을 다시 맞춘다
addEventListener('pointermove', (e) => { px = e.clientX; py = e.clientY; glow(); });
// 마름모와 비밀번호 보기는 어디에 있든 같은 일을 한다
document.addEventListener('click', (e) => {
  const t = e.target.closest('.tick'), s = e.target.closest('.see');
  if (t && !t.disabled) t.setAttribute('aria-checked', String(t.getAttribute('aria-checked') !== 'true'));
  if (s) { const i = $('input', s.parentElement), open = i.getAttribute('type') === 'password'; i.setAttribute('type', open ? 'text' : 'password'); s.textContent = open ? '가리기' : '보기'; i.focus(); }
});
export const ticked = (root, name) => $(`.tick[data-name="${name}"]`, root)?.getAttribute('aria-checked') === 'true';

// -- 짧은 알림 --------------------------------
let hush = 0;
export function say(text, bad = false) {
  let t = $('.say');
  if (!t) { t = make('<p class="say" role="status"></p>'); document.body.append(t); }
  t.textContent = text;
  t.classList.toggle('bad', bad);
  t.classList.add('on');
  clearTimeout(hush);
  hush = setTimeout(() => t.classList.remove('on'), Math.max(2600, text.length * 110));
}
export async function copy(text, done) {
  await navigator.clipboard.writeText(text);
  say(done);
}

// -- 묻는 창. 하나씩만 뜬다 ------------------------
let open = null;
export const asking = () => !!open;
/** body = 속의 글, acts = [[이름, 값], ...] 첫 것이 큰 단추. wire(box, close) 로 속을 잇는다. 돌려주는 값: 누른 것의 값, 닫으면 null */
export function ask({ title, body = '', acts = [['확인', true]], wide = false, wire = null, check = null }) {
  open?.(null);
  return new Promise((done) => {
    const back = document.activeElement;
    const veil = make(`<div class="veil"><section class="box ${wide ? 'wide' : ''}" role="dialog" aria-label="${esc(title)}"><button class="shut" type="button" aria-label="닫기">${Art.cross}</button><h2>${title}</h2><div class="in">${body}</div><p class="wrong" role="alert"></p>${acts.length ? `<div class="acts">${acts.map(([l], i) => (i ? way(l, `data-i="${i}"`) : act(l, '', `data-i="${i}"`))).join('')}</div>` : ''}</section></div>`);
    const box = $('.box', veil);
    let over = false;
    const close = (v) => {
      if (over) return;
      over = true;
      if (open === close) open = null;
      removeEventListener('keydown', keys, true);
      veil.classList.add('bye');
      setTimeout(() => veil.remove(), 220);
      if (back?.isConnected) back.focus();
      done(v);
    };
    const wrong = (s) => { $('.wrong', box).textContent = s || ''; };
    let busy = false;
    const choose = async (i) => {
      if (busy || over) return;
      if (i || !check) return close(acts[i][1]);
      const b = $('.act[data-i="0"]', box);
      busy = true, b.disabled = true, wrong('');
      const r = await check(box).then((v) => ({ v }), (e) => ({ e }));
      busy = false, b.disabled = false;
      if (r.e) wrong(r.e.said || String(r.e.message)); else close(r.v ?? acts[0][1]);
    };
    const keys = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); }
      if (e.key === 'Enter' && acts.length && e.target?.tagName === 'INPUT' && !e.isComposing) { e.preventDefault(); choose(0); }
    };
    veil.addEventListener('pointerdown', (e) => { if (e.target === veil) close(null); });
    $('.shut', box).addEventListener('click', () => close(null));
    for (const b of $$('[data-i]', box)) b.addEventListener('click', () => choose(Number(b.dataset.i)));
    addEventListener('keydown', keys, true);
    document.body.append(veil);
    open = close;
    wire?.(box, close);
    ($('input', box) || $('.act', box) || $('.shut', box)).focus();
  });
}
/** 묻는 창의 check 에서 까닭을 적고 멈춘다 */
export const stop = (said) => Object.assign(new Error(said), { said });
