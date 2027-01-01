// 새 버전 받기, 지우기
#include "care.hpp"
#include "disk.hpp"
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>

namespace Care {
using std::wstring;
using namespace Disk;
const char *VERSION = "1.1.1"; // 내보낼 때마다 올린다 (native/tools/app/build.ps1 이 여기서 읽는다)
constexpr const wchar_t *TITLE = L"SHADOW.net", *EXE = L"SHADOW.net.exe", *PAK = L"shadow.pak", *KEY = L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\SHADOW.net", *RUN = L"Software\\Microsoft\\Windows\\CurrentVersion\\Run";

// ------------------------------------------------ 새 버전. 목록(app.json)의 버전이 높으면 화면에 알린다. 누르면 바뀐 파일만 next 폴더에 받고, 프로그램을 끝내며 바꿔 끼운 다음 새것을 켠다
static string site = "https://gunhe7.github.io/shadow-net/app.json", from = "https://github.com/gunhe7/shadow-net/releases/download/";
void trial(const string &s) { site = s + "app.json", from = s; }
bool start(const wstring &folder, void *one, const wstring &said) {
  if (one) CloseHandle((HANDLE)one);
  return Disk::start(folder + EXE, folder, said);
}
bool swap(const wstring &folder, void *one, const wstring &said) {
  const wstring next = folder + L"next\\", mine = folder + EXE, was = folder + L"old.exe";
  DeleteFileW(was.c_str());
  if (!exists(next + L"ready")) return false;
  const bool fresh = exists(next + EXE);
  if (fresh) { // 켜져 있는 프로그램은 지울 수 없지만 이름은 바꿀 수 있다
    if (!put(mine, was)) return false;
    if (!put(next + EXE, mine)) { put(was, mine); return false; }
  }
  if (exists(next + PAK) && !put(next + PAK, folder + PAK)) { // 하나라도 못 바꾸면 모두 되돌린다. 다음에 켤 때 다시 한다
    if (fresh) put(mine, next + EXE), put(was, mine);
    return false;
  }
  wipe(folder + L"next");
  if (fresh) start(folder, one, said);
  return fresh;
}
void label(const wstring &folder) { if (!Web::sealed && same(value(KEY, L"InstallLocation") + L"\\", folder)) Disk::label(KEY, VERSION); }
static vector<int> parts(const string &v) { vector<int> n; for (const char *p = v.c_str(); *p;) { char *e; n.push_back((int)strtol(p, &e, 10)); p = e == p ? p + 1 : *e ? e + 1 : e; } return n; }
Later<std::optional<News>> ask(wstring folder) {
  string body;
  try { const Web::Reply r = co_await Web::fetch(site); if (r.status == 200) body = r.body; } catch (const Fail &) { /* 인터넷이 없으면 가진 것으로 한다 */ }
  const Json j = Json::parse(body);
  News n;
  n.version = j["version"].str;
  if (parts(n.version) < parts(VERSION)) co_return std::nullopt;
  static bool seen = false; // 가진 파일은 켤 때 한 번만 본다
  if ((n.altered = parts(n.version) == parts(VERSION)) && std::exchange(seen, true)) co_return std::nullopt;
  for (const Json &t : j["notes"].arr) if (n.notes.size() < 8 && !t.str.empty()) n.notes.push_back(t.str);
  for (const Json &f : j["files"].arr) {
    const string name = f["name"].str, url = f["url"].str, hash = f["sha256"].str;
    const wchar_t *to = name == "shadow.pak" ? PAK : name == "SHADOW.net.exe" ? EXE : nullptr;
    if (!to || !url.starts_with(from) || hash.size() != 64) co_return std::nullopt; // 우리 것이 아니면 받지 않는다
    if (co_await Web::hash(folder + to) != hash) n.files.push_back({to, url, hash}), n.size += f["size"].n();
  }
  if (n.files.empty()) co_return std::nullopt;
  co_return n;
}
Later<bool> take(wstring folder, News n, std::shared_ptr<Web::Flow> flow) {
  const wstring next = folder + L"next\\", ready = next + L"ready";
  CreateDirectoryW(next.c_str(), nullptr), DeleteFileW(ready.c_str());
  for (const wchar_t *f : {EXE, PAK}) { bool want = false; for (const File &q : n.files) want |= q.to == f; if (!want) DeleteFileW((next + f).c_str()); } // 지난번에 받다 만 다른 버전의 것
  for (const File &f : n.files) if (!co_await Web::save(f.url, next + f.to, f.hash, flow) || flow->stop) co_return false;
  FILE *f = _wfopen(ready.c_str(), L"wb");
  co_return f && fclose(f) == 0;
}

// ------------------------------------------------ 윈도우를 켤 때 함께 켜기
bool early() { return !Web::sealed && !value(RUN, TITLE).empty(); }
bool early(bool on) {
  if (Web::sealed) return false; // 시험은 이 컴퓨터의 진짜 설정에 닿지 않는다
  if (!on) return RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN, TITLE), false;
  wchar_t me[MAX_PATH * 4];
  GetModuleFileNameW(nullptr, me, (DWORD)std::size(me));
  const wstring line = L"\"" + wstring(me) + L"\" /quiet";
  return RegSetKeyValueW(HKEY_CURRENT_USER, RUN, TITLE, REG_SZ, line.c_str(), (DWORD)((line.size() + 1) * 2)) == ERROR_SUCCESS;
}

// ------------------------------------------------ 지우기. 설치할 때 넣은 것만 지운다. 설치한 게임은 그대로 둔다
static void erase(wstring dir) {
  while (!dir.empty() && dir.back() == L'\\') dir.pop_back();
  const wstring exe = dir + L"\\" + EXE;
  if (dir.size() < 4 || !exists(exe) || !exists(dir + L"\\" + PAK)) return;
  bool gone = false;
  for (int i = 0; i < 40 && !gone; i++) if (!(gone = DeleteFileW(exe.c_str()))) Sleep(250);
  if (!gone) { MessageBoxW(nullptr, L"SHADOW.net이 켜져 있어 지우지 못했습니다. 작업 표시줄 오른쪽의 아이콘에서 끝낸 뒤 다시 해 주세요.", TITLE, MB_ICONINFORMATION); return; }
  for (const wchar_t *f : {PAK, L"old.exe", L"licenses.txt"}) DeleteFileW((dir + L"\\" + f).c_str());
  wipe(dir + L"\\next"), wipe(dir + L"\\data"), unlink(exe, TITLE); // 기록은 계정에 있다. 여기 남은 것은 로그인과 설정뿐이다
  if (same(value(KEY, L"InstallLocation"), dir)) RegDeleteTreeW(HKEY_CURRENT_USER, KEY);
  if (value(RUN, TITLE).find(exe) != wstring::npos) early(false);
  RemoveDirectoryW(dir.c_str()); // 비었을 때만 지워진다
  MessageBoxW(nullptr, L"SHADOW.net을 지웠습니다.", TITLE, MB_ICONINFORMATION);
}
bool remove(wstring line) {
  while (!line.empty() && line.back() == L' ') line.pop_back(); // 어떤 프로그램은 끝에 빈칸을 붙여 켠다
  if (line.starts_with(L"/remove \"") && line.back() == L'"') { erase(line.substr(9, line.size() - 10)); return true; }
  if (line != L"/uninstall") return false;
  if (MessageBoxW(nullptr, L"SHADOW.net을 이 컴퓨터에서 지울까요?\n설치한 게임과 계정의 기록은 남지만, 게임을 하려면 SHADOW.net을 다시 설치해야 합니다.", TITLE, MB_YESNO | MB_ICONQUESTION) != IDYES) return true;
  wchar_t me[MAX_PATH * 4], tmp[MAX_PATH + 1]; // 켜져 있는 파일은 스스로를 지울 수 없어 사본이 지운다
  GetModuleFileNameW(nullptr, me, (DWORD)std::size(me)), GetTempPathW(MAX_PATH, tmp);
  const wstring from = me, dir = from.substr(0, from.find_last_of(L'\\')), copy = wstring(tmp) + L"SHADOW.net-remove.exe";
  if (!CopyFileW(me, copy.c_str(), FALSE)) return true;
  STARTUPINFOW s{sizeof s};
  PROCESS_INFORMATION p{};
  wstring cmd = L"\"" + copy + L"\" /remove \"" + dir + L"\"";
  if (CreateProcessW(copy.c_str(), cmd.data(), nullptr, nullptr, FALSE, 0, nullptr, tmp, &s, &p)) CloseHandle(p.hThread), CloseHandle(p.hProcess);
  return true;
}
} // namespace Care
