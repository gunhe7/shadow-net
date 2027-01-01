// 들어오는 화면: 로그인, 새 계정 만들기, 비밀번호 찾기. 왼쪽은 홈페이지의 첫 장면이고 오른쪽 기둥에 양식이 있다
import * as Art from './art.js';
import * as Cloud from './cloud.js';
import { $, $$, act, copy, esc, field, make, tick, ticked, way } from './ui.js';
import { openHero } from './hero.js';

const GAMES = { shadows: 'SHADOWS', soul: 'Soul of Shadows' };
/** 이 컴퓨터의 게임에 적힌 기록들. 같은 계정은 하나로 모은다 */
function records() {
  const all = new Map();
  for (const id of ['soul', 'shadows']) {
    const k = globalThis.nativeGames.kept(id);
    if (!k?.code) continue;
    const was = all.get(k.uid);
    all.set(k.uid, { ...k, name: Cloud.cleanName(k.name) || was?.name || '이름 없음', games: [...(was?.games || []), GAMES[id]] });
  }
  return [...all.values()];
}

/** 화면을 연다. 들어온 사람을 돌려준다 */
export function openLogin(root, said = '') {
  return new Promise((done) => {
    const page = make(`<section class="gate"><div class="sight"></div><div class="dusk" data-grip></div><div class="post"><div class="seal">${Art.mark()}${Art.name()}</div><div class="slot"></div></div></section>`);
    root.append(page);
    const slot = $('.slot', page), shut = openHero($('.sight', page));
    let id = '', busy = false;
    const enter = (who) => {
      page.classList.add('bye');
      setTimeout(() => { shut(); page.remove(); }, 520);
      done(who);
    };
    /** 양식 하나를 놓는다. go = 큰 단추를 눌렀을 때 */
    const form = (cls, html, go) => {
      const f = make(`<form class="form ${cls}">${html}</form>`), wrong = $('.wrong', f);
      const run = async () => {
        if (busy || !go) return;
        const b = $('.act', f), label = $('span', b), was = label.textContent;
        busy = true, b.disabled = true, wrong.textContent = '';
        label.textContent = b.dataset.busy || was;
        try {
          await go(f);
        } catch (e) {
          if (!e.type && !e.said) console.error(e);
          wrong.textContent = e.said || Cloud.errorText(e);
          const all = $$('input', f).filter((i) => i.offsetWidth), at = e.at || { id: 'id', taken: 'id', code: 'code', linked: 'code' }[e.type]; // 고쳐 쓸 칸으로
          const again = all.find((i) => i.name === at) || all.find((i) => !i.value) || all[all.length - 1];
          if (e.type === 'login') again.value = '';
          again?.focus();
        }
        busy = false, b.disabled = false, label.textContent = was;
      };
      $('.act', f)?.addEventListener('click', run);
      f.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing || e.target.tagName !== 'INPUT') return;
        e.preventDefault();
        const all = $$('input', f).filter((i) => i.offsetWidth), next = all[all.indexOf(e.target) + 1];
        if (next && !next.value) next.focus(); else run();
      });
      for (const b of $$('[data-go]', f)) b.addEventListener('click', () => { if (!busy) steps[b.dataset.go](); });
      slot.replaceChildren(f);
      const first = $$('input', f).find((i) => !i.value);
      if (first) first.focus();
      return f;
    };
    const value = (f, n) => $(`input[name="${n}"]`, f).value;
    const need = (v, text, at = '') => { if (!v) throw Object.assign(new Error(text), { said: text, at }); };
    const word = (w) => need(w.length >= 8, '비밀번호는 여덟 자 이상으로 정해 주세요.', 'word');

    const pick = (v, title, text, on) => `<button class="pick" type="button" role="radio" data-v="${v}" aria-checked="${on}"><i></i><b>${title}</b><small>${text}</small></button>`;
    const mine = (kept, text) => kept.map((k, i) => pick(i, `${esc(k.name)}${k.tag ? `<em>#${esc(k.tag)}</em>` : ''}`, `이 컴퓨터의 ${k.games.join('와 ')} ${text}`, !i)).join('');
    /** 고른 것에 딸린 칸만 보인다 */
    const picking = (f, first) => {
      const show = (v) => { for (const p of $$('.pick', f)) p.setAttribute('aria-checked', String(p.dataset.v === v)); for (const x of $$('.extra', f)) x.classList.toggle('on', x.classList.contains(`x-${v}`)); };
      for (const p of $$('.pick', f)) p.addEventListener('click', () => { show(p.dataset.v); $(`.extra.x-${p.dataset.v} input`, f)?.focus(); });
      show(first);
    };
    const picked = (f) => $('.pick[aria-checked="true"]', f)?.dataset.v || 'code';
    const steps = {
      in() {
        const f = form('', `<h1>로그인</h1>${field('id', '아이디', { max: 16, plain: true, value: id })}${field('word', '비밀번호', { type: 'password', max: 64, see: true })}${tick('stay', '로그인 유지', true)}<p class="wrong" role="alert"></p>${act('로그인', '', 'data-busy="확인하는 중"')}<div class="foot">${way('새 계정 만들기', 'data-go="up"')}${way('비밀번호 찾기', 'data-go="lost"')}</div>`, async (f) => {
          id = Cloud.cleanId(value(f, 'id'));
          need(id, '아이디를 넣어 주세요.');
          need(value(f, 'word'), '비밀번호를 넣어 주세요.');
          enter(await Cloud.signIn(id, value(f, 'word'), ticked(f, 'stay')));
        });
        if (said) { $('.wrong', f).textContent = said; said = ''; }
      },
      // 새 계정: 아이디와 비밀번호를 정하고, 어느 기록으로 시작할지 고른다
      up() {
        const kept = records().filter((k) => !k.id);
        const f = form('long', `<h1>새 계정 만들기</h1>${field('id', '아이디', { max: 16, plain: true, value: id, hint: '영문 소문자로 시작하는 4~16자' })}${field('word', '비밀번호', { type: 'password', max: 64, see: true, hint: '여덟 자 이상' })}<div class="picks" role="radiogroup" aria-label="시작할 기록">${mine(kept, '기록으로 시작')}${pick('new', '새 기록', '이름을 정하고 처음부터 시작', !kept.length)}${pick('code', '복구 코드', '다른 곳에서 쓰던 기록으로 시작', false)}</div><div class="extra x-new">${field('name', '게임에서 쓸 이름', { max: 10 })}</div><div class="extra x-code">${field('code', '복구 코드 16자리', { max: 19, plain: true })}</div><p class="wrong" role="alert"></p>${act('계정 만들기', '', 'data-busy="만드는 중"')}<div class="foot">${way('로그인으로 돌아가기', 'data-go="in"')}</div>`, async (f) => {
          id = Cloud.cleanId(value(f, 'id'));
          if (!Cloud.ID.test(id)) throw Cloud.fail('id');
          word(value(f, 'word'));
          const v = picked(f), name = Cloud.cleanName(value(f, 'name'));
          if (v === 'new') need(name, '게임에서 쓸 이름을 넣어 주세요.', 'name');
          const code = v === 'new' ? '' : v === 'code' ? value(f, 'code') : kept[Number(v)].code;
          if (v === 'code') need(Cloud.cleanCode(code).length === 16, '복구 코드 16자리를 모두 넣어 주세요.', 'code');
          const who = await Cloud.signUp(id, value(f, 'word'), { code, name });
          steps.keep(who);
        });
        picking(f, kept.length ? '0' : 'new');
      },
      // 만든 뒤: 비밀번호를 잊었을 때 쓸 복구 코드를 보여 준다
      keep(who) {
        const f = form('', `<h1>${esc(who.name)}<em>#${esc(who.tag)}</em></h1><p class="tell">계정을 만들었습니다. 비밀번호를 잊었을 때 아래 복구 코드로 되찾습니다. 적어 두고 아무에게도 알려 주지 마세요.</p><button class="code" type="button" aria-label="복구 코드 복사">${esc(Cloud.showCode())}${Art.copy}</button><p class="wrong" role="alert"></p>${act('시작하기')}`, async () => enter(who));
        $('.code', f).addEventListener('click', () => copy(Cloud.showCode(), '복구 코드를 복사했습니다.'));
        $('.act', f).focus();
      },
      // 비밀번호 찾기: 이 컴퓨터의 게임에 로그인해 둔 기록이 있으면 그것을 고르고, 없으면 복구 코드를 넣는다
      lost() {
        const kept = records(), code = field('code', '복구 코드 16자리', { max: 19, plain: true });
        const f = form(kept.length ? 'long' : '', `<h1>비밀번호 찾기</h1><p class="tell">${kept.length ? '아래에서 내 기록을 고르면 아이디를 알려 주고 비밀번호를 다시 정합니다.' : '계정을 만들 때 받은 복구 코드를 넣으면 아이디를 알려 주고 비밀번호를 다시 정합니다. 게임에 로그인해 둔 컴퓨터에서는 코드 없이 할 수 있습니다.'}</p>${kept.length ? `<div class="picks" role="radiogroup" aria-label="찾을 기록">${mine(kept, '기록')}${pick('code', '복구 코드', '계정을 만들 때 받은 코드로 찾기', false)}</div><div class="extra x-code">${code}</div>` : code}<p class="wrong" role="alert"></p>${act('아이디 찾기', '', 'data-busy="찾는 중"')}<div class="foot">${way('로그인으로 돌아가기', 'data-go="in"')}</div>`, async (f) => {
          const v = picked(f), code = Cloud.cleanCode(v === 'code' ? value(f, 'code') : kept[Number(v)].code);
          need(code.length === 16, '복구 코드 16자리를 모두 넣어 주세요.', 'code');
          steps.again(code, await Cloud.findId(code));
        });
        if (kept.length) picking(f, '0');
      },
      again(code, p) {
        form('', `<h1>${esc(p.id)}</h1><p class="tell">${esc(p.name)} 님의 아이디입니다. 새로 쓸 비밀번호를 정해 주세요.</p>${field('word', '새 비밀번호', { type: 'password', max: 64, see: true, hint: '여덟 자 이상' })}<p class="wrong" role="alert"></p>${act('바꾸고 로그인', '', 'data-busy="바꾸는 중"')}<div class="foot">${way('로그인으로 돌아가기', 'data-go="in"')}</div>`, async (f) => {
          word(value(f, 'word'));
          enter(await Cloud.reset(code, value(f, 'word'), true));
        });
        id = p.id;
      },
    };
    steps.in();
  });
}
