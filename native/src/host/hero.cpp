// 로그인 화면의 장면: 안개 낀 벌판에 선 SHADOW 돌기둥과 사람. 홈페이지 첫 화면(shadow-site/js/hero.js)과 같은 계산이다.
// 블렌더에서 뽑은 밑그림(은은한 빛, 법선, 거칠기, 깊이) 위에 빛 하나를 실시간으로 놓는다. 그림을 올리고 빛을 움직이는 일은 src/hero.js 가 한다.
#include "gl.hpp"
#include "../ui/gl.hpp"
#include <algorithm>
#include <cmath>
#include <cstring>

namespace Nat {
int glCreateShader(int type);
void glShaderSource(int sh, const char *a, int an, const char *b, int bn);
int glCreateProgram(int vs, int fs);
void glUseProgram(int p);
int glUniformLocation(int p, const char *s, int n);
void glUniform1i(int u, int v);
void glUniform1f(int u, float v);
void glUniform2f(int u, float a, float b);
void glUniform3f(int u, float a, float b, float c);
void glUniform4f(int u, float a, float b, float c, float d);
int glCreateBuffer();
void glBindBuffer(int t, int b);
void glBufferData(int t, const void *p, int n, int usage);
int glCreateVertexArray();
void glBindVertexArray(int v);
void glVertexAttrib(int loc, int size, int stride, int off, int div);
void glDrawArraysInstanced(int m, int first, int n, int k);
int glCreateTexture();
void glDeleteTexture(int t);
void glActiveTexture(int unit);
void glBindTexture(int target, int t);
void glTexImage(int lv, int ifmt, int w, int h, int fmt, int type);
void glTexParam(int k, int v);
void glGenerateMipmap();
int glCreateFramebuffer();
void glDeleteFramebuffer(int f);
void glBindFramebuffer(int t, int f);
void glFramebufferTexture(int att, int t);
void glDrawBuffers(int n);
void glViewport(int w, int h);
void glEnable(int c);
void glDisable(int c);
void glBlendFunc(int s, int d);

namespace Hero {
// 세계의 치수 (hero.py 와 같은 값): x 오른쪽, y 안쪽, z 위
static const char COMMON[] = R"(
precision highp float;
precision highp sampler2D;
const vec3 E = vec3(0., -73., 2.7);
const float MAN = -57.5, FOV = .5625, RISE = .050625;
const float R = .85;
uniform vec3 L;
uniform vec3 uCol;
uniform float uPow, uT;
uniform vec4 uFit;            // 화면 -> 그림의 자리 (넓이 배율, 높이 배율, 밀기)
uniform sampler2D tA, tN, tI, tW, tF;
vec3 ray(vec2 p) { return vec3(p.x * FOV, 1., p.y * FOV * .5625 + RISE); }
vec2 screen(vec3 q) { vec3 d = (q - E) / (q.y - E.y); return vec2(d.x / FOV, (d.z - RISE) / (FOV * .5625)); }
vec2 tc(vec2 p) { return p * vec2(.5, -.5) + .5; }
const vec3 SIG = vec3(.0114, .0134, .0064);   // 안개가 빛을 먹는 정도: 멀수록 보랏빛만 남는다
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
/* 글자 기둥이 막는 만큼. q = 기둥 면의 (x, z), r = 그 자리에서 빛이 번진 너비 */
float word(vec2 q, float r) {
  vec2 uv = vec2((q.x / .12 + 285.5) / 571., 1. - (q.y / .12 + 20.) / 143.);
  if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) return 0.;
  return textureLod(tW, uv, log2(max(r * 2. / .0335, 1.))).r;
}
/* q 에서 빛이 얼마나 보이는가 */
float seen(vec3 q) {
  float v = 1.;
  vec3 d = L - q;
  if (q.y < 3.9) {
    float o = 0.;
    for (int i = 0; i < 3; i++) {
      float y = max(.35 + 1.6 * float(i), q.y + .25);
      if (y > 3.75) break;
      float k = (y - q.y) / d.y;
      o = max(o, word((q + d * k).xz, R * k));
    }
    v *= 1. - o;
  }
  if (q.y < MAN - .3) {
    float k = (MAN - q.y) / d.y;
    vec3 h = q + d * k;
    if (h.z < 3.4 && abs(h.x) < 2.) v *= 1. - textureLod(tI, tc(screen(h)), log2(max(R * k * 2. / .0068, 1.))).g;
  }
  return v;
}
float drift(vec3 q) {   // 흘러가는 안개의 짙고 옅음
  float a = textureLod(tF, vec2(q.x * .011 + uT * .0032, q.y * .009 + q.z * .016), 0.).r;
  float b = textureLod(tF, vec2(q.x * .031 - uT * .0065, q.y * .024 - q.z * .05 + uT * .002), 0.).g;
  return .16 + 2.5 * a * a + .95 * b * a;
}
)";
static const char VS[] = "layout(location = 0) in vec2 a; out vec2 v; void main() { v = a; gl_Position = vec4(a, 0., 1.); }";
// 1) 절반 크기: 안개 속을 지나는 빛
static const char FOG[] = R"(
in vec2 v;
layout(location = 0) out vec4 oF;
layout(location = 1) out vec4 oS;
void main() {
  vec2 p = v * uFit.xy + uFit.zw;
  vec3 d = ray(p);
  vec2 uv = tc(p);
  bool inside = abs(p.x) < 1. && abs(p.y) < 1.;
  vec4 id = inside ? textureLod(tI, uv, 1.) : vec4(0.);
  float t = d.z < -1e-4 ? -E.z / d.z : 400.;
  float kind = d.z < -1e-4 ? 1. : 0.;
  if (id.g > .5) t = MAN - E.y, kind = 3.; else if (id.r > .5) t = -E.y + id.b * 4., kind = 2.;
  t = min(t, 400.);
  float len = length(d);
  vec3 D = d / len;
  float tm = t * len;
  // 빛 가까이를 촘촘히 재는 걸음
  float dl = dot(L - E, D), h = max(length(E + D * dl - L), .35);
  float a0 = atan(-dl, h), a1 = atan(tm - dl, h);
  float j = ign(gl_FragCoord.xy);
  vec3 s = vec3(0.);
  const int N = 26;
  for (int i = 0; i < N; i++) {
    float an = mix(a0, a1, (float(i) + j) / float(N)), q = h * tan(an), T = dl + q;
    vec3 P = E + D * T;
    float dist = sqrt(h * h + q * q);
    float c = dot(D, (L - P) / dist);           // 빛을 마주 볼수록 밝다
    float ph = .034 + .33 / pow(1.42 - 1.28 * c, 1.5) * .30;
    float low = (.5 + .95 * exp(-max(P.z, 0.) * .2)) * mix(.5, 1., smoothstep(-40., 4., P.y));
    s += exp(-SIG * (T + dist)) * (ph * seen(P) * low * drift(P) * smoothstep(-1.5, .6, P.z));
  }
  s *= uCol * uPow * .0095 * (a1 - a0) / h / float(N);
  // 빛 그 자체
  float disc = kind < 2. && tm > dl ? exp(-pow(length(E + D * dl - L) / 1.05, 2.)) : 0.;
  vec3 sun = uCol * uPow * .010 * disc * exp(-SIG * dl * .6);
  // 안개 낀 밤하늘의 밑빛
  float up = clamp(d.z * 2.2, 0., 1.);
  vec3 night = mix(vec3(.0066, .0056, .0165), vec3(.0016, .0014, .0046), up) * (.6 + .8 * textureLod(tF, vec2(p.x * .22 + uT * .003, p.y * .3), 0.).r);
  night *= 1. - exp(-SIG * tm);
  vec3 T = exp(-SIG * tm);
  oF = vec4(s + night, kind < .5 ? 40. : t * .1);
  vec3 body = vec3(0.);
  if (kind > 1.5) body = pow(textureLod(tA, uv, 2.).rgb, vec3(2.2)) * .035 * T;
  oS = vec4(s + night + sun + body, 1.);
})";
// 2) 두 번 쓸어 안개의 낟알을 없앤다 (깊이가 다른 곳끼리는 섞지 않는다)
static const char BLUR[] = R"(
precision highp float; precision highp sampler2D;
in vec2 v; out vec4 o; uniform sampler2D t; uniform vec2 dir;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy), m = textureSize(t, 0) - 1;
  vec4 a = texelFetch(t, c, 0), s = vec4(0.); float w = 0.;
  for (int i = -4; i <= 4; i++) {
    vec4 b = texelFetch(t, clamp(c + ivec2(dir) * i, ivec2(0), m), 0);
    float k = exp(-float(i * i) / 9.) * (abs(b.a - a.a) < .06 * a.a + .15 ? 1. : 0.);
    s += b * k, w += k;
  }
  o = vec4((s / w).rgb, a.a);
})";
// 3) 온 크기: 바닥과 기둥과 사람에 빛을 놓고 합친다
static const char LAST[] = R"(
in vec2 v; out vec4 o;
uniform sampler2D tV, tS;
uniform float uFade;
float ggx(float nh, float a) { float a2 = a * a, q = nh * nh * (a2 - 1.) + 1.; return a2 / (3.14159 * q * q); }
vec3 lit(vec3 P, vec3 N, vec3 V, float rough, vec3 f0, vec3 alb, float s) {
  vec3 d = L - P; float r2 = dot(d, d), r = sqrt(r2); d /= r;
  float nl = max(dot(N, d), 0.);
  if (nl <= 0. || s <= 0.) return vec3(0.);
  vec3 H = normalize(d + V);
  float a = rough * rough; float a_ = min(1., a + R / (2. * r));
  float nv = max(abs(dot(N, V)), .02), k = a * .5 + .02;
  float g = 1. / ((nl * (1. - k) + k) * (nv * (1. - k) + k)) * .25;
  vec3 F = f0 + (1. - f0) * pow(1. - max(dot(H, V), 0.), 5.);
  float n = a / a_; n *= n;
  return (alb / 3.14159 + F * (ggx(max(dot(N, H), 0.), a) * mix(n, 1., .35) * g)) * nl * s / r2 * uCol * uPow * exp(-SIG * r);
}
vec4 fogAt(vec2 uv, float t) {   // 깊이가 맞는 이웃만 골라 키운다
  vec2 sz = vec2(textureSize(tV, 0)), q = uv * sz - .5, f = fract(q); ivec2 b = ivec2(floor(q)), m = ivec2(sz) - 1;
  vec4 s = vec4(0.); float w = 0.;
  for (int i = 0; i < 4; i++) {
    ivec2 e = ivec2(i & 1, i >> 1); vec4 c = texelFetch(tV, clamp(b + e, ivec2(0), m), 0);
    float k = mix(1. - f.x, f.x, float(e.x)) * mix(1. - f.y, f.y, float(e.y)) * (1e-3 + exp(-abs(c.a - t) * 2.2)) + 1e-5;
    s += c * k, w += k;
  }
  return s / w;
}
vec3 film(vec3 c) {
  c *= .72; c = clamp(c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14), 0., 1.);
  return pow(c, vec3(1.1));
}
void main() {
  vec2 suv = v * .5 + .5, p = v * uFit.xy + uFit.zw, uv = tc(p);
  vec3 d = ray(p), V = -normalize(d);
  float len = length(d);
  float in_ = smoothstep(.99, .78, abs(p.x)) * smoothstep(1., .9, -p.y) * step(p.y, 1.);
  vec3 I = texture(tI, uv).rgb * step(.001, in_), n3 = texture(tN, uv).rgb;
  vec3 amb = pow(texture(tA, uv).rgb, vec3(2.2)) * in_;
  float wW = clamp(I.r, 0., 1.), wM = clamp(I.g, 0., 1.);
  float fl = d.z < -1e-4 ? 1. : 0.;
  float tf = fl > .5 ? min(-E.z / d.z, 400.) : 400.;
  vec2 nx = n3.rg * 2. - 1.;
  vec3 c = vec3(0.);
  float t = tf;
  // 바닥
  if (fl > .5 && wW + wM < .99) {
    vec3 P = E + d * tf;
    vec3 N = normalize(vec3(nx * in_, sqrt(max(1. - dot(nx, nx), .02))));
    float gold = I.b * (1. - wW), rough = mix(.5, clamp(n3.b, .05, 1.), in_);
    float s = seen(P + vec3(0., 0., .02));
    vec3 f0 = mix(vec3(.035), vec3(.55, .40, .24) * (.55 + .9 * textureLod(tF, P.xy * .21, 0.).r), gold), alb = vec3(.040, .037, .046) * (1. - gold);
    vec3 b = lit(P, N, V, max(rough, .16), f0, alb, s) * .9;
    // 젖은 바닥에 거꾸로 비친 기둥과 안개
    vec3 rd = reflect(-V, normalize(mix(vec3(0., 0., 1.), N, .55)));
    vec3 hit = P + rd * ((0. - P.y) / max(rd.y, .05));
    vec2 rp = (screen(hit) - uFit.zw) / uFit.xy * .5 + .5;
    float fr = .03 + .97 * pow(1. - max(dot(N, V), 0.), 5.);
    float lod = 1. + rough * 7.;
    vec3 mir = textureLod(tS, rp, lod).rgb * .6 + textureLod(tS, rp + vec2(0., .012 * (1. + rough * 5.)), lod + .6).rgb * .4;
    b += mir * mix(vec3(fr), f0, gold) * (1. - rough * .55) * (1. - smoothstep(.45, .8, rough) * .5);
    b += amb * (.030 + .16 * gold);
    c = b * exp(-SIG * tf * len);
  }
  // 기둥: 빛을 마주한 옆면이 달아오르고 앞면은 밤빛만 받는다
  if (wW > .01) {
    float y = I.b * 4.; t = mix(t, -E.y + y, step(.5, wW));
    vec3 P = E + d * (-E.y + y), N = normalize(vec3(nx.x, -sqrt(max(1. - dot(nx, nx), .0)), nx.y));
    float e = length(L - P);
    vec3 back = normalize(vec3(nx.x, .75 * smoothstep(.55, 1., length(nx)), nx.y));   // 모서리를 감싸 넘어오는 빛
    float s = seen(P + N * .12);
    vec3 b = lit(P, N, V, n3.b, vec3(.045), vec3(.100, .084, .070), s) * vec3(2.35, 2.05, 1.72);
    b += uCol * uPow * .00045 * pow(smoothstep(.72, 1., length(nx)), 2.) * max(dot(back, normalize(L - P)), 0.) * exp(-e * .045) * exp(-SIG * e);
    b += amb * .050;
    c = mix(c, b * exp(-SIG * 73. * len), wW);
  }
  // 사람
  if (wM > .01) {
    t = mix(t, MAN - E.y, step(.5, wM));
    vec3 P = E + d * (MAN - E.y);
    float rim = pow(smoothstep(.62, 1., length(nx)), 2.);
    vec3 to = normalize(L - P);
    float s = seen(vec3(P.x + nx.x * .25, MAN + .2, max(P.z + .15, .3)));
    vec3 b = uCol * uPow * s * rim * max(dot(vec2(nx.x, nx.y * .8 + .25), vec2(to.x * 1.6, .55)), 0.) * .00055 * exp(-SIG * length(L - P));
    b *= mix(vec3(1.), amb / max(max(amb.r, max(amb.g, amb.b)), .012), .62) * 1.25; // 테두리의 빛도 천의 남색과 금실의 빛을 띤다
    float ly = dot(amb, vec3(.3, .55, .15)); b += mix(vec3(ly), amb, .95) * .20 + amb * amb * amb * vec3(.56, .50, .42);
    c = mix(c, b * exp(-SIG * 15.5 * len), wM);
  }
  // 가장자리에서는 앞과 뒤의 안개를 걸친 만큼 섞어 계단이 지지 않게 한다
  float far_ = fl > .5 ? tf * .1 : 40., wk = (-E.y + I.b * 4.) * .1, cov = wM > .01 ? wM : wW;
  float back = wM > .01 && wW > .5 ? wk : far_, front = wM > .01 ? (MAN - E.y) * .1 : wk;
  vec3 fg = cov < .99 ? fogAt(suv, back).rgb : vec3(0.);
  if (cov > .01) fg = mix(fg, fogAt(suv, front).rgb, cov);
  c += fg;
  // 빛 그 자체와, 렌즈 안에서 번지는 빛
  vec3 D = d / len; float dl = dot(L - E, D), miss = length(E + D * dl - L);
  c += uCol * uPow * .010 * exp(-pow(miss / 1.05, 2.)) * (1. - wW) * (1. - wM) * (fl > .5 ? smoothstep(98., 106., tf) : 1.) * exp(-SIG * dl * .6);
  vec3 bl = textureLod(tS, suv, 3.).rgb * .05 + textureLod(tS, suv, 4.6).rgb * .06 + textureLod(tS, suv, 6.2).rgb * .07;
  c = c * .93 + bl;
  vec2 q = v * vec2(.9, 1.); c *= 1. - .55 * smoothstep(.5, 1.45, length(q));
  c = film(c * 1.25 * uFade);
  c = pow(c, vec3(1. / 2.2));
  c += (ign(gl_FragCoord.xy + 17.) - .5) / 255.;
  o = vec4(c, 1.);
})";
// 4) 떠도는 먼지: 빛줄기에 들어올 때만 반짝인다
static const char DUST_V[] = R"(
layout(location = 0) in vec4 s; out float k; out vec3 col; uniform vec2 uRes;
void main() {
  vec3 q = vec3(mix(-24., 24., s.x), mix(-66., 6., s.y * s.y * .6 + s.y * .4), mix(.1, 11., s.z));
  float w = s.w * 6.283;
  q += vec3(sin(uT * .11 + w) * 1.6 + sin(uT * .05 + w * 3.) * 2.2, cos(uT * .07 + w * 2.), sin(uT * .09 + w * 5.) * .9);
  q.z = mod(q.z + uT * (.05 + .1 * s.w), 11.);
  float t = q.y - E.y;
  vec2 p = (screen(q) - uFit.zw) / uFit.xy;
  vec3 d = L - q; float r = length(d);
  float c = dot(normalize(q - E), d / r);
  float vis = seen(q);
  k = vis * (.25 + 1.5 * pow(max(c, 0.), 6.)) * exp(-r * .012) * smoothstep(4., 9., t) * smoothstep(0., 1.2, q.z);
  k *= .55 + .45 * sin(uT * (.6 + s.w) + w * 9.);
  col = vec3(1., .86, .74) * uPow * .0000042;
  gl_Position = vec4(p, 0., 1.);
  float z = uRes.y / uFit.y * .05 / t * (.5 + s.w);
  gl_PointSize = clamp(z, 1.4, 9.) * 2.2; k *= min(1., z / 1.2);
})";
static const char DUST_F[] = R"(
precision highp float; in float k; in vec3 col; out vec4 o; uniform float uFade;
void main() { vec2 p = gl_PointCoord * 2. - 1.; float a = exp(-dot(p, p) * 3.2) * k; o = vec4(col * a * uFade, 0.); })";

constexpr int COUNT = 420;
struct Pass { int p = 0, L = 0, uCol = 0, uPow = 0, uT = 0, uFit = 0, uRes = 0, uFade = 0; };
static Pass fog, last, dust;
static int blur = 0, blurT = 0, blurDir = 0, flat = 0, specks = 0, tex[5], fogT = 0, soft = 0, half = 0, fA = 0, fOne = 0, fB = 0, W = 0, H = 0;
static int part(int type, const char *head, const char *body) {
  string a = string("#version 430 core\n") + head;
  const int s = glCreateShader(type);
  glShaderSource(s, a.c_str(), (int)a.size(), body, (int)strlen(body));
  return s;
}
static int made(const char *vh, const char *vs, const char *fh, const char *fs) { return glCreateProgram(part(GL_VERTEX_SHADER, vh, vs), part(GL_FRAGMENT_SHADER, fh, fs)); }
static int at(int p, const char *n) { return glUniformLocation(p, n, (int)strlen(n)); }
static void find(Pass &q) {
  glUseProgram(q.p);
  q.L = at(q.p, "L"), q.uCol = at(q.p, "uCol"), q.uPow = at(q.p, "uPow"), q.uT = at(q.p, "uT"), q.uFit = at(q.p, "uFit"), q.uRes = at(q.p, "uRes"), q.uFade = at(q.p, "uFade");
  static const char *T[] = {"tA", "tN", "tI", "tW", "tF", "tV", "tS"};
  for (int i = 0; i < 7; i++) glUniform1i(at(q.p, T[i]), i);
}
static unsigned long long seed;
static float rnd() { return (float)((double)(seed = seed * 16807 % 2147483647) / 2147483647); }
/** 이음매 없는 안개 무늬 */
static int noise() {
  constexpr int n = 256;
  vector<unsigned char> out(n * n * 4);
  vector<float> f(n * n), g;
  for (int ch = 0; ch < 2; ch++) {
    std::fill(f.begin(), f.end(), 0.f);
    float amp = 1, tot = 0;
    for (int o = 0; o < 5; o++, tot += amp, amp *= .52f) {
      const int k = 4 << o;
      g.resize((size_t)k * k);
      for (float &v : g) v = rnd();
      for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) {
        const float u = (float)(x * k) / n, v = (float)(y * k) / n, a = u - floorf(u), b = v - floorf(v), p = a * a * (3 - 2 * a), q = b * b * (3 - 2 * b);
        const int i = (int)u, j = (int)v;
        const auto at = [&](int r, int s) { return g[(size_t)(s % k) * k + r % k]; };
        f[(size_t)y * n + x] += amp * ((at(i, j) * (1 - p) + at(i + 1, j) * p) * (1 - q) + (at(i, j + 1) * (1 - p) + at(i + 1, j + 1) * p) * q);
      }
    }
    for (size_t i = 0; i < f.size(); i++) out[i * 4 + ch] = (unsigned char)std::clamp(((f[i] / tot - .5f) * 1.7f + .5f) * 255, 0.f, 255.f);
  }
  const int t = glCreateTexture();
  glBindTexture(GL_TEXTURE_2D, t), glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, n, n, 0, GL_RGBA, GL_UNSIGNED_BYTE, out.data());
  glTexParam(GL_TEXTURE_MIN_FILTER, GL_LINEAR), glTexParam(GL_TEXTURE_MAG_FILTER, GL_LINEAR), glTexParam(GL_TEXTURE_WRAP_S, GL_REPEAT), glTexParam(GL_TEXTURE_WRAP_T, GL_REPEAT);
  return t;
}
/** 그림 네 장(은은한 빛, 법선, 이름표, 글자)을 받는다 */
static void open(int a, int n, int i, int w) {
  tex[0] = a, tex[1] = n, tex[2] = i, tex[3] = w;
  fog.p = made("", VS, COMMON, FOG), blur = made("", VS, "", BLUR), last.p = made("", VS, COMMON, LAST), dust.p = made(COMMON, DUST_V, "", DUST_F);
  flat = glCreateVertexArray(), glBindVertexArray(flat), glBindBuffer(GL_ARRAY_BUFFER, glCreateBuffer());
  static const float big[] = {-1, -1, 3, -1, -1, 3};
  glBufferData(GL_ARRAY_BUFFER, big, sizeof big, GL_STATIC_DRAW), glVertexAttrib(0, 2, 0, 0, 0);
  specks = glCreateVertexArray(), glBindVertexArray(specks), glBindBuffer(GL_ARRAY_BUFFER, glCreateBuffer());
  float s[COUNT * 4];
  seed = 7;
  for (float &v : s) v = rnd();
  glBufferData(GL_ARRAY_BUFFER, s, sizeof s, GL_STATIC_DRAW), glVertexAttrib(0, 4, 0, 0, 0), glBindVertexArray(0), glActiveTexture(7), tex[4] = noise();
  fogT = soft = half = fA = fOne = fB = W = H = 0;
}
/** 셰이더가 다 만들어진 뒤에 한 번 */
static void ready() {
  find(fog), find(last), find(dust);
  glUseProgram(blur), blurT = at(blur, "t"), blurDir = at(blur, "dir"), glUniform1i(blurT, 0);
}
static int sheet(int w, int h, bool mip) {
  const int t = glCreateTexture();
  glBindTexture(GL_TEXTURE_2D, t), glTexImage(0, GL_RGBA16F, w, h, GL_RGBA, GL_HALF_FLOAT);
  glTexParam(GL_TEXTURE_MIN_FILTER, mip ? GL_LINEAR_MIPMAP_LINEAR : GL_NEAREST), glTexParam(GL_TEXTURE_MAG_FILTER, mip ? GL_LINEAR : GL_NEAREST);
  glTexParam(GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE), glTexParam(GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
  if (mip) glGenerateMipmap();
  return t;
}
static int frame(int a, int b) {
  const int f = glCreateFramebuffer();
  glBindFramebuffer(GL_FRAMEBUFFER, f), glFramebufferTexture(GL_COLOR_ATTACHMENT0, a);
  if (b) glFramebufferTexture(GL_COLOR_ATTACHMENT0 + 1, b);
  glDrawBuffers(b ? 2 : 1);
  return f;
}
static void size(int w, int h) {
  if (w == W && h == H) return;
  W = w, H = h;
  if (fA) glDeleteFramebuffer(fA), glDeleteFramebuffer(fOne), glDeleteFramebuffer(fB), glDeleteTexture(fogT), glDeleteTexture(soft), glDeleteTexture(half);
  glActiveTexture(7);
  const int a = (w + 1) / 2, b = (h + 1) / 2;
  fogT = sheet(a, b, false), soft = sheet(a, b, true), half = sheet(a, b, false);
  fA = frame(fogT, soft), fOne = frame(fogT, 0), fB = frame(half, 0);
}
static void bind(int unit, int t) { glActiveTexture(unit), glBindTexture(GL_TEXTURE_2D, t); }
static void draw(float x, float z, float pow, float time, float fx, float fy, float fz, float fw) {
  const auto common = [&](const Pass &q) { glUseProgram(q.p), glUniform3f(q.L, x, 30, z), glUniform3f(q.uCol, 1, .985f, .51f), glUniform1f(q.uPow, 3900 * pow), glUniform1f(q.uT, time), glUniform4f(q.uFit, fx, fy, fz, fw), glUniform2f(q.uRes, (float)W, (float)H), glUniform1f(q.uFade, 1); };
  for (int i = 0; i < 5; i++) bind(i, tex[i]);
  glDisable(GL_BLEND), glDisable(GL_DEPTH_TEST), glDisable(GL_CULL_FACE), glViewport((W + 1) / 2, (H + 1) / 2), glBindVertexArray(flat);
  glBindFramebuffer(GL_FRAMEBUFFER, fA), common(fog), glDrawArraysInstanced(GL_TRIANGLES, 0, 3, 1);
  glUseProgram(blur), glBindFramebuffer(GL_FRAMEBUFFER, fB), bind(0, fogT), glUniform2f(blurDir, 1, 0), glDrawArraysInstanced(GL_TRIANGLES, 0, 3, 1);
  glBindFramebuffer(GL_FRAMEBUFFER, fOne), bind(0, half), glUniform2f(blurDir, 0, 1), glDrawArraysInstanced(GL_TRIANGLES, 0, 3, 1);
  bind(0, tex[0]), bind(5, fogT), bind(6, soft), glGenerateMipmap();
  glBindFramebuffer(GL_FRAMEBUFFER, 0), glViewport(W, H), common(last), glDrawArraysInstanced(GL_TRIANGLES, 0, 3, 1);
  glEnable(GL_BLEND), glBlendFunc(GL_ONE, GL_ONE), glEnable(GL_PROGRAM_POINT_SIZE);
  glBindVertexArray(specks), common(dust), glDrawArraysInstanced(GL_POINTS, 0, COUNT, 1);
  glDisable(GL_BLEND), glBindVertexArray(0);
}
static const bool in_ = (Web::addScene({"hero", "none", {{"open", Web::bound(open)}, {"ready", Web::bound(ready)}, {"size", Web::bound(size)}, {"draw", Web::bound(draw)}}}), true);
} // namespace Hero
} // namespace Nat
