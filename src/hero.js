// 로그인 화면의 장면. 계산은 native/src/host/hero.cpp 가 하고, 여기서는 그림을 올리고 빛을 움직인다 (홈페이지의 첫 화면과 같은 움직임)
import { WORD } from './art.js';

const HOME = { x: 11.3, z: 7.4 }; // 빛이 쉬는 자리: O 의 눈
const COLUMN = 430; // 오른쪽 양식이 차지하는 너비. 장면의 가운데를 그만큼 왼쪽으로 옮긴다
const load = (k) => new Promise((ok, no) => { const m = new Image(); m.onload = () => ok(m); m.onerror = no; m.src = `hero-${k}.avif`; });

/** 장면을 켠다. 돌려주는 것: 끄는 함수. 그래픽카드가 못 하면 멈춘 그림(still)이 남는다 */
export function openHero(box) {
  const canvas = document.createElement('canvas');
  let on = true, ready = false, x = null, gl = null;
  const light = { x: HOME.x, z: -3, tx: HOME.x, tz: HOME.z, vx: 0, vz: 0, pow: 0 };
  let W = 0, H = 0, held = -1e9, t0 = 0, prev = 0, sum = 0, cnt = 0, scale = 1, before = 0, settled = false;
  const tex = (src) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.generateMipmap(gl.TEXTURE_2D);
    return t;
  };
  /** 그림자를 드리울 글자: 로고의 길을 그대로 칠한다 */
  const word = () => {
    const c = document.createElement('canvas');
    c.width = 2048, c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = '#000', g.fillRect(0, 0, 2048, 512);
    g.setTransform(2048 / 571, 0, 0, 512 / 143, (20 * 2048) / 571, (6 * 512) / 143);
    g.fillStyle = '#fff', g.fill(new Path2D(WORD));
    return tex(c);
  };
  /** 화면의 자리 -> 그림의 자리 */
  const fit = () => { const w = box.clientWidth || 1, h = box.clientHeight || 1, k = Math.max(1.02, (0.93 * w) / (w - COLUMN)), y = (k * 16) / 9 / (w / h); return [k, y, (k * COLUMN) / w, 0.1 * (y - 1)]; };
  const size = () => {
    const k = Math.min(devicePixelRatio || 1, 1.5) * scale, w = Math.max(2, Math.round(box.clientWidth * k)), h = Math.max(2, Math.round(box.clientHeight * k));
    if (w === W && h === H) return;
    canvas.width = W = w, canvas.height = H = h;
    x.size(w, h);
  };
  // 느린 컴퓨터에서는 해상도를 스스로 낮춘다. 낮춰도 빨라지지 않으면 막는 것이 그림이 아니므로 온 해상도로 되돌린다
  const judge = (ms) => {
    if (before && ms > before * 0.9) { scale = 1, settled = true; return; }
    if (ms < 24 || scale <= 0.5) { before = 0; return; }
    before = ms, scale *= 0.7;
  };
  const ease = (v) => 1 - Math.pow(1 - Math.min(1, Math.max(0, v)), 3);
  const tick = (now) => {
    if (!on || !ready) return;
    requestAnimationFrame(tick);
    if (!box.clientWidth || now - prev < 1000 / 72) return;
    size();
    const gap = now - prev, dt = Math.min(0.05, gap / 1000);
    if (now - t0 > 1500 && gap < 400 && !settled) { sum += gap, cnt++; if (cnt === 50) judge(sum / cnt), sum = 0, cnt = 0; }
    prev = now;
    const t = (now - t0) / 1000, idle = now - held > 2600;
    if (idle) { const k = t * 0.16; light.tx = HOME.x + Math.sin(k) * 15 - 4 * Math.sin(k * 2.3) * Math.sin(k), light.tz = HOME.z + Math.sin(k * 1.7) * 1.1; }
    const s = idle ? 1.1 : 3.4, f = 1 - Math.exp(-dt * s);
    light.vx += (light.tx - light.x - light.vx) * f, light.vz += (light.tz - light.z - light.vz) * f;
    light.x += light.vx * dt * s, light.z += light.vz * dt * s;
    light.pow = ease((t - 0.15) / 2.6) * (1 + 0.035 * Math.sin(t * 2.1) + 0.02 * Math.sin(t * 5.3 + 1));
    x.draw(light.x, light.z, light.pow, t, ...fit());
  };
  const move = (e) => {
    if (!W) return;
    const r = box.getBoundingClientRect(), F = fit(), u = (((e.clientX - r.left) / r.width) * 2 - 1) * F[0] + F[2], v = (1 - ((e.clientY - r.top) / r.height) * 2) * F[1] + F[3];
    held = performance.now();
    light.tx = Math.max(-42, Math.min(42, u * 0.5625 * 103)), light.tz = Math.max(4.2, Math.min(17, 2.7 + (v * 0.31640625 + 0.050625) * 103));
  };
  (async () => {
    const [a, n, i] = await Promise.all(['a', 'n', 'i'].map(load));
    if (!on) return;
    gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false });
    if (!gl) return;
    const env = globalThis.nativeGl(gl), { instance } = await WebAssembly.instantiate(new TextEncoder().encode('hero'), { env: env.env });
    x = instance.exports;
    x.open(tex(a), tex(n), tex(i), word());
    await env.settled();
    if (!on) return;
    x.ready();
    box.append(canvas);
    size();
    ready = true, t0 = performance.now(), prev = t0 - 16;
    addEventListener('pointermove', move);
    requestAnimationFrame(tick);
  })().catch((e) => { console.error(e); canvas.remove(); });
  return () => {
    on = ready = false;
    removeEventListener('pointermove', move);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    canvas.remove();
  };
}
