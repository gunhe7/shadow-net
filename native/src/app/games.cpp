// 게임을 받아서 놓고, 켜고, 지운다 (globalThis.nativeGames)
#include "games.hpp"
#include "app.hpp"
#include "../host/host.hpp"
#include "../net/disk.hpp"
#include "../net/web.hpp"
#include "../ui/draw.hpp"
#include "../ui/window.hpp"
#include <map>
#include <shellapi.h>
#include <shlobj.h>

namespace Games {
using std::wstring;
constexpr int64_t SPARE = 64 << 20; // 다 받고도 이만큼은 남아야 한다
const vector<Game> &all() {
  static const vector<Game> l{
    {"shadows", L"SHADOWS", L"SHADOWS.exe", L"SHADOWS-Hex", L"SHADOWS.Game", "https://gunhe7.github.io/seven-shadows/app.json", "https://github.com/gunhe7/seven-shadows/releases/download/", "https://gunhe7.github.io/seven-shadows/", "shadows.txt", "shadows-account", true},
    {"soul", L"Soul of Shadows", L"Soul of Shadows.exe", L"SoulOfShadows", L"SoulOfShadows.Game", "https://gunhe7.github.io/soul-of-shadows/app.json", "https://github.com/gunhe7/soul-of-shadows/releases/download/", "https://gunhe7.github.io/soul-of-shadows/", "soul.txt", "account", false},
  };
  return l;
}
const Game *of(const string &id) { for (const Game &g : all()) if (id == g.id) return &g; return nullptr; }

// ------------------------------------------------ 이 컴퓨터의 게임
using Disk::ours, Disk::room;
static wstring keyOf(const Game &g) { return Disk::key(g.key); }
static string newsOf(const Game &g) { const char *t = Web::sealed ? getenv("SHADOWNET_GAMES") : nullptr; return t ? string(t) + g.id + "/app.json" : g.news; }
static string fromOf(const Game &g) { const char *t = Web::sealed ? getenv("SHADOWNET_GAMES") : nullptr; return t ? string(t) + g.id + "/" : g.from; }
Here look(const Game &g) {
  Here h;
  wstring dir = Disk::value(keyOf(g), L"InstallLocation");
  while (!dir.empty() && dir.back() == L'\\') dir.pop_back();
  if (dir.size() < 4 || !ours(dir) || !Disk::exists(dir + L"\\" + g.exe)) return h;
  h.installed = true, h.dir = dir, h.version = Disk::version(dir + L"\\" + g.exe);
  if (h.version.empty()) h.version = Disk::narrow(Disk::value(keyOf(g), L"DisplayVersion")); else Disk::label(keyOf(g), h.version);
  return h;
}
bool running(const Game &g) {
  const HANDLE h = OpenMutexW(SYNCHRONIZE, FALSE, (wstring(g.mutex) + (Web::sealed ? L".Test." + Disk::penName() : L"")).c_str());
  if (h) CloseHandle(h);
  return h != nullptr || GetLastError() == ERROR_ACCESS_DENIED;
}

// ------------------------------------------------ 새 버전 목록
struct Item { wstring to; string url, hash; int64_t size = 0; };
struct News { string version; vector<string> notes; vector<Item> files; };
static std::map<string, News> known;
static void answer(const Keep &done, const V &v) { settle(static_cast<Promise *>(done.get().c()), v), Web::flush(); }
/** {state: 'ok' | 'none'(아직 나오지 않음) | 'offline', version, notes, size} */
static Later<void> ask(const Game *g, Keep done) {
  int status = 0;
  string body;
  try { const Web::Reply r = co_await Web::fetch(newsOf(*g)); status = r.status, body = r.body; } catch (const Fail &) { /* 인터넷이 없다 */ }
  const Json j = Json::parse(status == 200 ? body : "");
  News n;
  n.version = j["version"].str;
  for (const Json &t : j["notes"].arr) if (n.notes.size() < 12 && !t.str.empty()) n.notes.push_back(t.str);
  bool good = !n.version.empty() && n.version.find_first_not_of("0123456789.") == string::npos;
  double size = 0;
  for (const Json &f : j["files"].arr) {
    const string name = f["name"].str, url = f["url"].str, hash = f["sha256"].str;
    Item i{name == "game.pak" ? L"game.pak" : Disk::wide(name) == g->exe ? g->exe : L"", url, hash, (int64_t)f["size"].n()};
    good &= !i.to.empty() && url.starts_with(fromOf(*g)) && hash.size() == 64 && hash.find_first_not_of("0123456789abcdef") == string::npos && i.size > 0 && i.size < (int64_t)8 << 30; // 우리 것이 아니면 받지 않는다
    size += f["size"].n(), n.files.push_back(i);
  }
  good &= n.files.size() == 2 && n.files[0].to != n.files[1].to;
  if (!good) co_return answer(done, obj({{A_state, V(status == 200 || status == 404 ? "none" : "offline")}}));
  V notes = arr();
  for (const string &s : n.notes) R(notes)->v.push_back(V(s));
  known[g->id] = n;
  answer(done, obj({{A_state, V("ok")}, {A_version, V(n.version)}, {A_notes, notes}, {A_size, V(size)}}));
}

// ------------------------------------------------ 받아서 놓기
struct Job { const Game *g; News n; wstring dir; bool desk; vector<u8> papers; Web::Flow flow; std::atomic<int64_t> all{0}; std::atomic<int> stage{0}; };
static std::map<string, std::shared_ptr<Job>> jobs;
static void enlist(const Job &j) { // 게임의 설치 파일이 적는 것과 같다 (게임의 tools\app\setup.cs)
  int64_t size = 0;
  for (const Item &f : j.n.files) size += f.size;
  Disk::enlist({keyOf(*j.g), j.g->title, j.g->exe, Disk::wide(j.n.version), j.g->title, j.dir, Disk::wide(j.g->site), size});
}
/** 있는 파일은 견주어 보고 다른 것만 받는다. 그래서 설치, 업데이트, 파일 검사가 모두 이 하나다 */
static const char *carry(void *root, Job &j) {
  const wstring dir = j.dir + L"\\", next = dir + L"next\\";
  SHCreateDirectoryExW(nullptr, j.dir.c_str(), nullptr), CreateDirectoryW(next.c_str(), nullptr);
  { const wstring probe = next + L"probe"; FILE *f = _wfopen(probe.c_str(), L"wb"); if (!f) return "write"; fclose(f), DeleteFileW(probe.c_str()); }
  DeleteFileW((next + L"ready").c_str()); // 게임이 스스로 받아 두었던 옛 버전으로 되돌아가지 않게
  const auto part = [&](const Item &f) { return next + Disk::wide(f.hash.substr(0, 16)) + L".part"; };
  for (const wstring &old : Disk::files(next, L"*")) { bool mine = false; for (const Item &f : j.n.files) mine |= Disk::same(old, part(f)); if (!mine) DeleteFileW(old.c_str()); }
  vector<const Item *> want;
  int64_t all = 0, have = 0;
  for (const Item &f : j.n.files) {
    if (j.flow.stop) return "stop";
    if (Disk::size(dir + f.to) == f.size && Web::hashOf(dir + f.to) == f.hash) continue;
    want.push_back(&f), all += f.size, have += clampd((double)Disk::size(part(f)), 0, (double)f.size);
  }
  j.all = all;
  if (const double free = room(j.dir); free >= 0 && free < (double)(all - have + SPARE)) return "room";
  j.stage = 1;
  for (const Item *f : want) for (int tries = 0;; tries++) {
    const int64_t was = j.flow.got;
    switch (Web::haul(root, f->url, part(*f), f->size, j.flow)) {
      case Web::Haul::ok: break;
      case Web::Haul::stop: return "stop";
      case Web::Haul::disk: return room(j.dir) < 1 << 20 ? "room" : "write";
      default: return "net";
    }
    if (Web::hashOf(part(*f)) == f->hash) break;
    DeleteFileW(part(*f).c_str()), j.flow.got = was; // 받던 것이 상했다. 한 번은 처음부터 다시 받는다
    if (tries) return "wrong";
  }
  if (j.flow.stop) return "stop";
  j.stage = 2;
  if (!want.empty() && running(*j.g)) return "running"; // 받은 것은 남겨 둔다. 게임을 끄고 다시 누르면 바로 놓는다
  vector<std::pair<wstring, wstring>> moved; // 놓은 곳, 있던 것을 둔 곳
  for (const Item *f : want) {
    const wstring to = dir + f->to, was = next + f->to + L".was";
    const bool old = Disk::exists(to);
    if ((old && !Disk::put(to, was)) || !Disk::put(part(*f), to)) { // 하나라도 놓지 못하면 모두 되돌린다
      if (old && !Disk::exists(to)) Disk::put(was, to);
      for (const auto &[a, b] : moved) if (!b.empty()) Disk::put(b, a); else DeleteFileW(a.c_str());
      return "write";
    }
    moved.emplace_back(to, old ? was : L"");
  }
  if (!j.papers.empty()) if (FILE *f = _wfopen((dir + L"licenses.txt").c_str(), L"wb")) fwrite(j.papers.data(), 1, j.papers.size(), f), fclose(f);
  const bool first = Disk::value(keyOf(*j.g), L"InstallLocation").empty();
  enlist(j), Disk::wipe(dir + L"next");
  if (first) { CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED), Disk::link(dir + j.g->exe, j.g->title, j.desk), CoUninitialize(); }
  return "ok";
}
/** take(게임, 폴더, 바탕화면에도 바로 가기를 둘지) -> 'ok' stop net room write wrong running */
static V take(const A &a) {
  const Game *g = of(str(a[0]));
  if (!g || !known.count(g->id) || jobs.count(g->id)) return resolved(V("net"));
  const auto j = std::make_shared<Job>();
  j->g = g, j->n = known[g->id], j->dir = Disk::wide(str(a[1])), j->desk = truthy(a[2]);
  while (!j->dir.empty() && j->dir.back() == L'\\') j->dir.pop_back();
  if (j->dir.size() < 4 || !ours(j->dir)) return resolved(V("write"));
  if (const string p = string("file/") + g->papers; Web::pack->has(p)) j->papers = Web::pack->raw(p);
  jobs[g->id] = j;
  V out;
  Web::promised(out);
  const Keep done = out;
  const auto end = [done, id = string(g->id)](const char *how) { Web::post([=] { jobs.erase(id), answer(done, V(how)); }); };
  if (!Web::work([=](void *root) { end(carry(root, *j)); })) end("net");
  return out;
}

// ------------------------------------------------ 켜기, 지우기
/** play(게임) -> 'ok' off(윈도우가 묻는 창에서 아니라고 했다) no */
static V play(const A &a) {
  const Game *g = of(str(a[0]));
  const Here h = g ? look(*g) : Here{};
  bool off = false;
  return V(!h.installed || !Disk::start(h.dir + L"\\" + g->exe, h.dir, L"", &off) ? "no" : off ? "off" : "ok");
}
/** remove(게임, 저장한 것도 지울지) -> 'ok' running write */
static V remove(const A &a) {
  const Game *g = of(str(a[0]));
  const Here h = g ? look(*g) : Here{};
  if (!h.installed || jobs.count(g->id)) return resolved(V("write"));
  if (running(*g)) return resolved(V("running"));
  V out;
  Web::promised(out);
  const Keep done = out;
  const auto end = [done](const char *how) { Web::post([=] { answer(done, V(how)); }); };
  if (!Web::work([=, data = truthy(a[1])](void *) {
    const wstring dir = h.dir + L"\\", exe = dir + g->exe;
    bool gone = false;
    for (int i = 0; i < 20 && !gone; i++) if (!(gone = DeleteFileW(exe.c_str()))) Sleep(100);
    if (!gone) return end("write");
    for (const wchar_t *f : {L"game.pak", L"old.exe", L"licenses.txt"}) DeleteFileW((dir + f).c_str()); // 설치할 때 넣은 것만 지운다
    Disk::wipe(dir + L"next");
    if (data) Disk::wipe(dir + L"data");
    CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED), Disk::unlink(exe, g->title), CoUninitialize();
    RegDeleteTreeW(HKEY_CURRENT_USER, keyOf(*g).c_str()), RemoveDirectoryW(h.dir.c_str()); // 폴더는 비었을 때만 지워진다
    end("ok");
  })) end("write");
  return out;
}
/** 윈도우의 폴더 고르기. 다른 가닥에서 띄워 화면이 멈추지 않는다. 고른 게임 폴더, 그만두었으면 null */
static V pick(const A &a) {
  const Game *g = of(str(a[0]));
  const wstring from = Disk::wide(str(a[1]));
  V out;
  Web::promised(out);
  const Keep done = out;
  const auto end = [done](const wstring &s) { Web::post([=] { answer(done, s.empty() ? V(nullptr) : V(Disk::narrow(s))); }); };
  if (!g || Web::sealed || !Web::work([=](void *) {
    const wstring d = Disk::pick(Window::hwnd, wstring(g->title) + L" 설치 위치", from);
    end(d.empty() ? d : Disk::inside(d, g->title));
  })) end(L"");
  return out;
}

// ------------------------------------------------ 계정 넘기기. 게임은 저장한 것(data\save.json)에 적힌 계정으로 켜진다
static Json saved(const wstring &file) { const auto d = readFile(file); return Json::parse({(const char *)d.data(), d.size()}); }
static Json accountIn(const Game &g, const Json &all) { const Json &v = all[g.store]; return g.texts ? Json::parse(v.str) : v; }
static void drop(Json &all, std::initializer_list<const char *> keys) { std::erase_if(all.obj, [&](const auto &q) { return std::any_of(keys.begin(), keys.end(), [&](const char *k) { return q.first == k; }); }); }
/** 그 계정의 이름, 전적, 티어를 지운다. 게임이 서버에서 다시 가져온다. 다 적지 못한 경쟁전 결과는 그 계정으로 다시 들어왔을 때 쓰이므로 둔다 */
static void blank(const Game &g, Json &all) { if (g.texts) drop(all, {"shadows-profile"}); else drop(all, {"name", "named", "log", "rank", "rank-account", "rank-none"}); }
/** 옆에 다 적은 뒤에 바꿔 놓는다. 도중에 꺼져도 하나는 온전하다 */
static bool keep(const wstring &dir, const Json &all) {
  const wstring fresh = dir + L"save.json.net";
  const string s = all.dump();
  FILE *f = _wfopen(fresh.c_str(), L"wb");
  if (!f) return false;
  const bool good = fwrite(s.data(), 1, s.size(), f) == s.size();
  return fclose(f) == 0 && good && Disk::put(fresh, dir + L"save.json");
}
static wstring aside(const wstring &dir, const string &uid) { return dir + L"save-" + Disk::wide(uid.substr(0, 12)) + L".json"; }
/** 게임에서 다른 아이디로 들어왔을 때 게임이 따로 적어 둔, 아이디 없이 하던 계정들 */
static Json leftIn(const Game &g, const Json &all) { return g.texts ? Json::parse(all["shadows-accounts-left"].str) : all["accounts-left"]; }
static bool ancient(const Game &g, const wstring &dir) { return !g.texts && !Disk::exists(dir + L"save.json") && Disk::exists(dir + L"web"); } // Soul of Shadows 1.0.0 의 기록. 새 게임이 처음 켜질 때 옮긴다
/** 게임에 적힌 계정 {uid, code, tag, name, id}, 없으면 null. id 는 그 게임에서 로그인한 SHADOW 아이디 */
static V kept(const A &a) {
  const Game *g = of(str(a[0]));
  const Here h = g ? look(*g) : Here{};
  if (!h.installed) return nullptr;
  const Json s = saved(h.dir + L"\\data\\save.json"), c = accountIn(*g, s);
  if (c["uid"].str.empty() || c["code"].str.size() != 16) return nullptr;
  return obj({{A_uid, V(c["uid"].str)}, {A_code, V(c["code"].str)}, {A_tag, V(c["tag"].str)}, {A_id, V(c["id"].str)}, {A_name, V(g->texts ? Json::parse(s["shadows-profile"].str)["name"].str : s["name"].str)}});
}
/** hand(게임, uid, code, refresh, tag, 아이디, 그 아이디로 로그인한 표) -> 'ok' running write. 아이디가 없는 다른 계정이 적혀 있었으면 그 파일을 옆에 남겨 둔다 */
static V hand(const A &a) {
  const Game *g = of(str(a[0]));
  const Here h = g ? look(*g) : Here{};
  if (!h.installed) return V("write");
  if (running(*g)) return V("running");
  const wstring dir = h.dir + L"\\data\\", file = dir + L"save.json";
  const string uid = str(a[1]), id = str(a[5]), login = str(a[6]);
  if (ancient(*g, dir)) return V("ok"); // 먼저 적어 두면 옛 기록을 옮기지 않는다. 다음에 누를 때 어느 계정으로 할지 묻는다
  Json all = saved(file);
  const Json was = accountIn(*g, all);
  const bool same = was["uid"].str == uid && was["code"].str == str(a[2]), other = !same && !was["uid"].str.empty();
  if (same && was["id"].str == id && was["login"].str == login) return V("ok"); // 이미 이 계정이다
  CreateDirectoryW(dir.c_str(), nullptr);
  if (other && was["id"].str.empty()) CopyFileW(file.c_str(), aside(dir, was["uid"].str).c_str(), FALSE);
  if (all.kind != Json::Obj) all = Json::object();
  Json me = same ? was : Json::object(); // 같은 계정이면 로그인만 새로 적는다
  if (!same) me.set("uid", uid), me.set("code", str(a[2])), me.set("refresh", str(a[3])), me.set("tag", str(a[4]));
  me.set("id", id), me.set("login", login);
  all.set(g->store, g->texts ? Json(me.dump()) : me);
  if (other) blank(*g, all); // 로그인하지 않고 하던 기록(깬 단계, 전적)은 지우지 않는다. 게임이 이 계정에 더한다
  return V(keep(dir, all) ? "ok" : "write");
}
/** forget(게임, uid, 앱에서 지운 게임의 폴더) -> 'ok' running write. 앱에서 로그아웃한 계정을 게임에서도 지운다. 게임을 지우면서 남긴 저장 파일도 본다. 다른 계정이 적혀 있으면 그대로 둔다 */
static V forget(const A &a) {
  const Game *g = of(str(a[0]));
  const string uid = str(a[1]);
  if (!g || uid.empty()) return V("ok");
  if (running(*g)) return V("running");
  bool good = true;
  for (const wstring &root : {look(*g).dir, Disk::wide(str(a[2])), Disk::place(g->title)}) {
    const wstring dir = root + L"\\data\\";
    if (root.size() < 4 || !ours(root) || !Disk::exists(dir)) continue;
    DeleteFileW(aside(dir, uid).c_str()); // 아이디가 생기기 전에 남겨 둔 것
    if (const wstring old = dir + L"save.json.old"; accountIn(*g, saved(old))["uid"].str == uid) DeleteFileW(old.c_str()); // SHADOWS 가 한 번 전의 것을 남겨 둔다
    Json all = saved(dir + L"save.json"), left = leftIn(*g, all);
    const bool mine = accountIn(*g, all)["uid"].str == uid, listed = std::erase_if(left.arr, [&](const Json &q) { return q["uid"].str == uid; }) > 0;
    if (listed) all.set(g->texts ? "shadows-accounts-left" : "accounts-left", g->texts ? Json(left.dump()) : left);
    if (mine) drop(all, {g->store}), blank(*g, all);
    if (mine || listed) good = keep(dir, all) && good;
  }
  return V(good ? "ok" : "write");
}
/** lone(게임, uid): 아이디가 없어 이 컴퓨터에만 있는 기록이 있는지. uid = 지금 로그인한 계정. 로그인하지 않고 깬 단계와 전적도 친다 */
static V lone(const A &a) {
  const Game *g = of(str(a[0]));
  const Here h = g ? look(*g) : Here{};
  if (!h.installed) return V(false);
  const wstring dir = h.dir + L"\\data\\";
  const Json all = saved(dir + L"save.json"), was = accountIn(*g, all), left = leftIn(*g, all), p = Json::parse(all["shadows-profile"].str);
  const string me = str(a[1]), uid = was["uid"].str;
  const auto others = Disk::files(dir, L"save-*.json");
  if (ancient(*g, dir) || std::any_of(left.arr.begin(), left.arr.end(), [&](const Json &q) { return q["uid"].str != me; }) || std::any_of(others.begin(), others.end(), [&](const wstring &f) { return !Disk::same(f, aside(dir, me)); })) return V(true);
  return V(uid.empty() ? (g->texts ? p["trial"].n() > 0 || !p["history"].arr.empty() : !all["log"].arr.empty()) : was["id"].str.empty() && uid != me);
}
} // namespace Games

namespace App {
void openGames() {
  using namespace Games;
  const auto game = [](const A &a) { return of(str(a[0])); };
  offer("nativeGames", obj({
    {A_look, fn([game](const A &a) -> V { const Game *g = game(a); if (!g) return nullptr; const Here h = look(*g); return obj({{A_installed, V(h.installed)}, {A_dir, V(Disk::narrow(h.dir))}, {A_version, V(h.version)}}); })},
    {A_running, fn([game](const A &a) -> V { const Game *g = game(a); return g && running(*g); })},
    {A_news, fn([game](const A &a) -> V { const Game *g = game(a); V out; Web::promised(out); ask(g, out); return out; })},
    {A_spot, fn([game](const A &a) -> V { const string base = str(a[1]); const Game *g = game(a); return V(Disk::narrow(base.empty() || isUndef(a[1]) ? Disk::place(g->title) : Disk::inside(Disk::wide(base), g->title))); })},
    {A_room, fn([](const A &a) -> V { return V(room(Disk::wide(str(a[0])))); })},
    {A_pick, fn(pick)}, {A_take, fn(take)}, {A_play, fn(play)}, {A_remove, fn(Games::remove)}, {A_kept, fn(kept)}, {A_hand, fn(hand)}, {A_forget, fn(forget)}, {A_lone, fn(lone)},
    {A_flow, fn([](const A &a) -> V { const auto j = jobs.find(str(a[0])); return j == jobs.end() ? V(nullptr) : obj({{A_stage, V((int)j->second->stage)}, {A_got, V((double)j->second->flow.got)}, {A_all, V((double)j->second->all)}}); })}, // 0 살펴봄 1 받음 2 놓음
    {A_halt, fn([](const A &a) -> V { if (const auto j = jobs.find(str(a[0])); j != jobs.end()) j->second->flow.stop = true; return V(); })},
    {A_reveal, fn([game](const A &a) -> V { const Game *g = game(a); if (const Here h = look(*g); h.installed && !Web::sealed) ShellExecuteW(nullptr, L"open", h.dir.c_str(), nullptr, nullptr, SW_SHOWNORMAL); return V(); })},
    {A_site, fn([game](const A &a) -> V { const Game *g = game(a); return V(g->site); })},
  }));
}
} // namespace App
