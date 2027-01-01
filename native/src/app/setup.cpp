// 설치 파일. SHADOW.net.exe 의 뒤에 꾸러미(shadow.pak)와 둘의 크기와 지문을 이어 붙인 것이 SHADOW.net-Setup.exe 이다 (native/tools/release.mjs)
// 이렇게 켜지면 로그인 화면 대신 설치 화면(src/setup.js)이 뜨고, 제 앞부분과 꾸러미를 떼어 놓은 다음 그것을 켠다. 관리자 권한 없이 내 계정에만 설치한다
//   SHADOW.net-Setup.exe                   창을 띄워 설치한다
//   SHADOW.net-Setup.exe /install "폴더"   창 없이 그 폴더에 설치한다
//   SHADOW.net-Setup.exe /unpack "폴더"    풀기만 한다. 바로 가기와 등록은 하지 않는다 (시험용)
#include "setup.hpp"
#include "app.hpp"
#include "../host/host.hpp"
#include "../net/care.hpp"
#include "../net/disk.hpp"
#include "../net/web.hpp"
#include "../ui/window.hpp"
#include <shellapi.h>
#include <shlobj.h>

namespace Setup {
using std::wstring;
static const wchar_t *NAME = L"SHADOW.net", *EXE = L"SHADOW.net.exe", *PAK = L"shadow.pak";
struct Parts { wstring file; uint64_t exe = 0, pak = 0; string hash; };
/** 이 프로그램에 이어져 있는 것 */
static const Parts &parts() {
  static const Parts p = [] {
    Parts q;
    wchar_t me[MAX_PATH * 4];
    GetModuleFileNameW(nullptr, me, (DWORD)std::size(me)), q.file = me;
    if (const wchar_t *t = Web::sealed ? _wgetenv(L"SHADOWNET_SETUP") : nullptr) q.file = t; // 시험할 때는 만들어 둔 설치 파일을 읽는다
    struct { uint64_t exe, pak; char hash[64], sign[8]; } tail{};
    FILE *f = _wfopen(q.file.c_str(), L"rb");
    if (!f) return q;
    const bool got = _fseeki64(f, -(int64_t)sizeof tail, SEEK_END) == 0 && fread(&tail, sizeof tail, 1, f) == 1;
    fclose(f);
    if (got && !memcmp(tail.sign, "SNSETUP1", 8) && tail.exe && tail.pak && (int64_t)(tail.exe + tail.pak + sizeof tail) == Disk::size(q.file)) q.exe = tail.exe, q.pak = tail.pak, q.hash.assign(tail.hash, 64);
    return q;
  }();
  return p;
}
bool here() { return parts().pak != 0; }
static vector<u8> cut(uint64_t at, uint64_t n) {
  vector<u8> v((size_t)n);
  FILE *f = _wfopen(parts().file.c_str(), L"rb");
  if (!f) return {};
  const bool got = _fseeki64(f, (int64_t)at, SEEK_SET) == 0 && fread(v.data(), 1, v.size(), f) == v.size();
  fclose(f);
  return got ? v : vector<u8>{};
}
vector<u8> pak() { return cut(parts().exe, parts().pak); }

/** 켜져 있는 SHADOW.net 을 끝낸다. 끝나지 않으면 거짓 */
static bool shut() {
  if (Web::sealed) return true;
  for (int i = 0; i < 80; i++) {
    const HANDLE h = OpenMutexW(SYNCHRONIZE, FALSE, L"SHADOW.net.App");
    if (!h && GetLastError() != ERROR_ACCESS_DENIED) return true;
    if (h) CloseHandle(h);
    if (i % 20 == 0) for (HWND w = nullptr; (w = FindWindowExW(nullptr, w, L"SHADOW.net.Window", nullptr));) { DWORD id = 0; if (GetWindowThreadProcessId(w, &id), id != GetCurrentProcessId()) PostMessageW(w, LEAVE, 0, 0); }
    Sleep(100);
  }
  return false;
}
/** 놓는다. 먼저 옆(next)에 다 적은 다음 바꿔 끼우므로, 도중에 잘못되면 있던 것이 그대로 남는다. enroll = 바로 가기와 등록까지 */
static const char *put(const wstring &to, bool desk, bool enroll) {
  const wstring dir = to + L"\\", next = dir + L"next\\";
  const auto all = cut(0, parts().exe + parts().pak);
  if (Web::sha256({(const char *)all.data(), all.size()}) != parts().hash) return "broken"; // 내려받다 상했다
  const vector<u8> exe(all.begin(), all.begin() + (ptrdiff_t)parts().exe), pak(all.begin() + (ptrdiff_t)parts().exe, all.end());
  Pack p;
  if (!p.take(pak)) return "broken";
  const auto papers = p.raw("file/net.txt");
  if (const double free = Disk::room(to); free >= 0 && free < (double)(exe.size() + pak.size()) + (32 << 20)) return "room";
  if (enroll && !shut()) return "running";
  SHCreateDirectoryExW(nullptr, to.c_str(), nullptr), Disk::wipe(dir + L"next"), CreateDirectoryW(next.c_str(), nullptr);
  const auto write = [&](const wchar_t *name, const vector<u8> &b) {
    FILE *f = _wfopen((next + name).c_str(), L"wb");
    if (!f) return false;
    const bool good = fwrite(b.data(), 1, b.size(), f) == b.size();
    return fclose(f) == 0 && good;
  };
  if (!write(EXE, exe) || !write(PAK, pak) || !write(L"licenses.txt", papers)) return Disk::wipe(dir + L"next"), "write";
  vector<wstring> done;
  for (const wchar_t *n : {EXE, PAK, L"licenses.txt"}) {
    const wstring was = next + n + L".was";
    const bool old = Disk::exists(dir + n);
    if ((old && !Disk::put(dir + n, was)) || !Disk::put(next + n, dir + n)) {
      if (old && !Disk::exists(dir + n)) Disk::put(was, dir + n);
      for (const wstring &d : done) if (Disk::exists(next + d + L".was")) Disk::put(next + d + L".was", dir + d); else DeleteFileW((dir + d).c_str());
      Disk::wipe(dir + L"next");
      return "write";
    }
    done.push_back(n);
  }
  Disk::wipe(dir + L"next");
  if (!enroll) return "ok";
  Disk::enlist({Disk::key(NAME), NAME, EXE, Disk::wide(Care::VERSION), L"SHADOW", to, L"https://gunhe7.github.io/shadow-net/", (int64_t)(exe.size() + pak.size() + papers.size())});
  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED), Disk::link(dir + EXE, NAME, desk), CoUninitialize();
  return "ok";
}
static bool fine(wstring &dir) { while (!dir.empty() && dir.back() == L'\\') dir.pop_back(); return dir.size() > 3 && Disk::ours(dir); }
bool silent(const wstring &line, int &code) {
  if (!here()) return false;
  int n = 0;
  LPWSTR *a = CommandLineToArgvW(line.c_str(), &n);
  const bool unpack = n == 2 && !wcscmp(a[0], L"/unpack"), mine = unpack || (n == 2 && !wcscmp(a[0], L"/install"));
  if (mine) {
    wchar_t full[MAX_PATH * 4];
    wstring dir = GetFullPathNameW(a[1], (DWORD)std::size(full), full, nullptr) ? full : L"";
    code = fine(dir) && !strcmp(put(dir, true, !unpack), "ok") ? 0 : 1;
  }
  LocalFree(a);
  return mine;
}

// ------------------------------------------------ 설치 화면에 내놓는 것
/** 처음 보여 줄 설치 위치: 전에 설치한 곳이 있으면 그곳 */
static wstring spot() {
  const wstring was = Disk::value(Disk::key(NAME), L"InstallLocation");
  return was.size() > 3 && Disk::exists(was) ? was : Disk::place(NAME);
}
static void answer(const Keep &done, const V &v) { settle(static_cast<Promise *>(done.get().c()), v), Web::flush(); }
/** 다른 가닥에서 f 를 하고, 그것이 준 것을 약속한 답으로 돌려준다 */
template <class F> static V aside(F f) {
  V out;
  Web::promised(out);
  const Keep done = out;
  if (!Web::work([=](void *) { const auto r = f(); Web::post([=] { answer(done, r.empty() ? V(nullptr) : V(r)); }); })) answer(done, V(nullptr));
  return out;
}
void open() {
  offer("nativeSetup", obj({
    {A_spot, fn([](const A &) -> V { return V(Disk::narrow(spot())); })},
    {A_size, V((double)(parts().exe + parts().pak))},
    {A_room, fn([](const A &a) -> V { return V(Disk::room(Disk::wide(str(a[0])))); })},
    {A_pick, fn([](const A &a) -> V { return aside([from = Disk::wide(str(a[0]))] { const wstring d = Web::sealed ? L"" : Disk::pick(Window::hwnd, L"SHADOW.net 설치 위치", from); return d.empty() ? string() : Disk::narrow(Disk::inside(d, NAME)); }); })},
    {A_take, fn([](const A &a) -> V { return aside([dir = Disk::wide(str(a[0])), desk = truthy(a[1])] { wstring d = dir; return string(fine(d) ? put(d, desk, true) : "write"); }); })}, // 'ok' room write running broken
    {A_play, fn([](const A &a) -> V { const wstring dir = Disk::wide(str(a[0])); return !Web::sealed && Disk::start(dir + L"\\" + EXE, dir); })},
  }));
}
} // namespace Setup
