#include "../ui/draw.hpp"
#include "disk.hpp"
#include "web.hpp"
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <shlobj.h>

namespace Disk {
wstring shelf;
wstring wide(const string &s) { wstring w((size_t)MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), nullptr, 0), 0); MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), w.data(), (int)w.size()); return w; }
string narrow(const wstring &s) { string o((size_t)WideCharToMultiByte(CP_UTF8, 0, s.data(), (int)s.size(), nullptr, 0, nullptr, nullptr), 0); WideCharToMultiByte(CP_UTF8, 0, s.data(), (int)s.size(), o.data(), (int)o.size(), nullptr, nullptr); return o; }
bool exists(const wstring &p) { return GetFileAttributesW(p.c_str()) != INVALID_FILE_ATTRIBUTES; }
int64_t size(const wstring &p) { WIN32_FILE_ATTRIBUTE_DATA a{}; return GetFileAttributesExW(p.c_str(), GetFileExInfoStandard, &a) ? (int64_t)a.nFileSizeHigh << 32 | a.nFileSizeLow : -1; }
vector<wstring> files(const wstring &dir, const wchar_t *what) {
  vector<wstring> l;
  WIN32_FIND_DATAW d;
  const HANDLE h = FindFirstFileW((dir + what).c_str(), &d);
  if (h == INVALID_HANDLE_VALUE) return l;
  do if (!(d.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)) l.push_back(dir + d.cFileName); while (FindNextFileW(h, &d));
  FindClose(h);
  return l;
}
void wipe(const wstring &dir) {
  WIN32_FIND_DATAW d;
  const HANDLE h = FindFirstFileW((dir + L"\\*").c_str(), &d);
  if (h == INVALID_HANDLE_VALUE) return;
  do {
    const wstring n = d.cFileName, p = dir + L"\\" + n;
    if (n == L"." || n == L"..") continue;
    if (d.dwFileAttributes & FILE_ATTRIBUTE_READONLY) SetFileAttributesW(p.c_str(), FILE_ATTRIBUTE_NORMAL);
    if (!(d.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)) DeleteFileW(p.c_str());
    else if (d.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) RemoveDirectoryW(p.c_str());
    else wipe(p);
  } while (FindNextFileW(h, &d));
  FindClose(h), RemoveDirectoryW(dir.c_str());
}
bool put(const wstring &a, const wstring &b) {
  for (int i = 0; i < 20; i++) { if (MoveFileExW(a.c_str(), b.c_str(), MOVEFILE_REPLACE_EXISTING)) return true; Sleep(100); }
  return false;
}
bool same(const wstring &a, const wstring &b) { return CompareStringOrdinal(a.c_str(), -1, b.c_str(), -1, TRUE) == CSTR_EQUAL; }
string version(const wstring &exe) {
  DWORD none = 0;
  const DWORD n = GetFileVersionInfoSizeW(exe.c_str(), &none);
  if (!n) return "";
  vector<u8> b(n);
  VS_FIXEDFILEINFO *f = nullptr;
  UINT size = 0;
  if (!GetFileVersionInfoW(exe.c_str(), 0, n, b.data()) || !VerQueryValueW(b.data(), L"\\", (void **)&f, &size) || !f) return "";
  char s[48];
  snprintf(s, sizeof s, "%u.%u.%u", HIWORD(f->dwFileVersionMS), LOWORD(f->dwFileVersionMS), HIWORD(f->dwFileVersionLS));
  return s;
}
/** 늘 관리자 권한으로 켜라고 해 둔 프로그램은 윈도우가 먼저 묻는다. 아니라고 했으면 더 말하지 않는다 */
static bool asked(const wstring &exe, const wstring &dir, const wstring &more, bool *off) {
  SHELLEXECUTEINFOW s{sizeof s};
  s.fMask = SEE_MASK_NOASYNC, s.lpVerb = L"open", s.lpFile = exe.c_str(), s.lpParameters = more.c_str(), s.lpDirectory = dir.c_str(), s.nShow = SW_SHOWNORMAL;
  if (ShellExecuteExW(&s)) return true;
  const bool no = GetLastError() == ERROR_CANCELLED;
  if (off) *off = no;
  return no;
}
bool start(const wstring &exe, const wstring &dir, const wstring &more, bool *off) {
  STARTUPINFOW s{sizeof s};
  PROCESS_INFORMATION p{};
  wstring line = L"\"" + exe + L"\"" + (more.empty() ? L"" : L" " + more);
  if (!CreateProcessW(exe.c_str(), line.data(), nullptr, nullptr, FALSE, 0, nullptr, dir.c_str(), &s, &p)) return GetLastError() == ERROR_ELEVATION_REQUIRED && !Web::sealed && asked(exe, dir, more, off);
  AllowSetForegroundWindow(p.dwProcessId), CloseHandle(p.hThread), CloseHandle(p.hProcess);
  return true;
}
wstring value(const wstring &key, const wchar_t *name) { wchar_t b[1024]; DWORD n = sizeof b; return RegGetValueW(HKEY_CURRENT_USER, key.c_str(), name, RRF_RT_REG_SZ, nullptr, b, &n) == ERROR_SUCCESS ? b : L""; }
void label(const wstring &key, const string &version) {
  const wstring now = wide(version), was = value(key, L"DisplayVersion");
  if (!now.empty() && !was.empty() && was != now) RegSetKeyValueW(HKEY_CURRENT_USER, key.c_str(), L"DisplayVersion", REG_SZ, now.c_str(), (DWORD)((now.size() + 1) * 2));
}

// ------------------------------------------------ 놓을 곳
/** 시험할 때 무엇을 놓아도 되는 하나뿐인 폴더(SHADOWNET_HOME). 시험은 진짜로 설치된 것, 등록, 바로 가기에 절대로 닿지 않는다 */
static const wstring &pen() {
  static const wstring p = [] { const wchar_t *t = _wgetenv(L"SHADOWNET_HOME"); wstring w = t ? t : L""; while (!w.empty() && w.back() == L'\\') w.pop_back(); return w; }();
  return p;
}
wstring penName() { return Web::sealed ? pen().substr(pen().find_last_of(L'\\') + 1) : L""; }
bool ours(const wstring &dir) { return !Web::sealed || (pen().size() > 3 && dir.size() > pen().size() + 1 && dir.find(L"..") == wstring::npos && same(dir.substr(0, pen().size() + 1), pen() + L"\\")); }
wstring key(const wstring &name) { return (Web::sealed ? L"Software\\SHADOW.net.Test\\" + penName() + L"\\" : wstring(L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\")) + name; }
wstring place(const wstring &title) {
  if (Web::sealed) return pen() + L"\\Programs\\" + title;
  PWSTR p = nullptr;
  SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &p);
  const wstring d = wstring(p ? p : L"C:") + L"\\Programs\\" + title;
  CoTaskMemFree(p);
  return d;
}
double room(wstring dir) { // 아직 없는 폴더면 있는 곳까지 올라가 본다
  for (ULARGE_INTEGER n; !dir.empty(); dir.resize(dir.find_last_of(L'\\') == wstring::npos ? 0 : dir.find_last_of(L'\\'))) if (GetDiskFreeSpaceExW((dir + L"\\").c_str(), &n, nullptr, nullptr)) return (double)n.QuadPart;
  return -1;
}
wstring inside(wstring dir, const wstring &name) {
  while (!dir.empty() && dir.back() == L'\\') dir.pop_back();
  const size_t a = dir.find_last_of(L'\\');
  return a != wstring::npos && same(dir.substr(a + 1), name) ? dir : dir + L"\\" + name;
}
wstring pick(void *owner, const wstring &title, wstring at) {
  wstring got;
  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
  {
    Ref<IFileOpenDialog> d;
    if (SUCCEEDED(CoCreateInstance(CLSID_FileOpenDialog, nullptr, CLSCTX_INPROC_SERVER, IID_IFileOpenDialog, (void **)d.out()))) {
      DWORD o = 0;
      d->GetOptions(&o), d->SetOptions(o | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST), d->SetTitle(title.c_str());
      for (; at.size() > 2; at.resize(at.find_last_of(L'\\') == wstring::npos ? 0 : at.find_last_of(L'\\'))) { Ref<IShellItem> s; if (SUCCEEDED(SHCreateItemFromParsingName((at + L"\\").c_str(), nullptr, IID_IShellItem, (void **)s.out()))) { d->SetFolder(s.get()); break; } }
      Ref<IShellItem> r;
      PWSTR p = nullptr;
      if (SUCCEEDED(d->Show((HWND)owner)) && SUCCEEDED(d->GetResult(r.out())) && SUCCEEDED(r->GetDisplayName(SIGDN_FILESYSPATH, &p))) got = p, CoTaskMemFree(p);
    }
  }
  CoUninitialize();
  return got;
}
void enlist(const Card &c) {
  const wstring exe = c.dir + L"\\" + c.exe;
  HKEY k;
  if (RegCreateKeyExW(HKEY_CURRENT_USER, c.key.c_str(), 0, nullptr, 0, KEY_SET_VALUE, nullptr, &k, nullptr) != ERROR_SUCCESS) return;
  const auto text = [&](const wchar_t *n, const wstring &v) { RegSetValueExW(k, n, 0, REG_SZ, (const BYTE *)v.c_str(), (DWORD)((v.size() + 1) * 2)); };
  const auto number = [&](const wchar_t *n, DWORD v) { RegSetValueExW(k, n, 0, REG_DWORD, (const BYTE *)&v, sizeof v); };
  text(L"DisplayName", c.title), text(L"DisplayIcon", exe), text(L"DisplayVersion", c.version), text(L"Publisher", c.by), text(L"InstallLocation", c.dir), text(L"UninstallString", L"\"" + exe + L"\" /uninstall"), text(L"URLInfoAbout", c.site);
  number(L"EstimatedSize", (DWORD)(c.size / 1024)), number(L"NoModify", 1), number(L"NoRepair", 1), RegCloseKey(k);
}

// ------------------------------------------------ 바로 가기
static vector<wstring> places(bool desk) { // 시작 메뉴, 바탕화면
  vector<wstring> l;
  if (!shelf.empty()) { l.push_back(shelf + L"menu\\"); if (desk) l.push_back(shelf + L"desk\\"); return l; }
  for (const KNOWNFOLDERID &id : {FOLDERID_Programs, FOLDERID_Desktop}) {
    PWSTR p = nullptr;
    if (id == FOLDERID_Desktop && !desk) break;
    if (SUCCEEDED(SHGetKnownFolderPath(id, 0, nullptr, &p))) l.push_back(wstring(p) + L"\\");
    CoTaskMemFree(p);
  }
  return l;
}
/** 바로 가기 하나를 열어 f 에게 */
template <class F> static void opened(const wstring &file, F f) {
  Ref<IShellLinkW> l;
  Ref<IPersistFile> p;
  if (FAILED(CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER, IID_IShellLinkW, (void **)l.out())) || FAILED(l->QueryInterface(IID_IPersistFile, (void **)p.out()))) return;
  f(l.get(), p.get(), exists(file) && SUCCEEDED(p->Load(file.c_str(), STGM_READ)));
}
static wstring aim(const wstring &file) { wchar_t to[MAX_PATH * 2]{}; opened(file, [&](IShellLinkW *l, IPersistFile *, bool old) { if (old) l->GetPath(to, (int)std::size(to), nullptr, SLGP_RAWPATH); }); return to; }
void link(const wstring &exe, const wstring &title, bool desk) {
  const wstring name = exe.substr(exe.find_last_of(L'\\') + 1), dir = exe.substr(0, exe.find_last_of(L'\\'));
  for (const wstring &at : places(desk)) for (const wchar_t *more : {L"", L" PC", L" PC 2", L" PC 3"}) { // 크롬으로 설치한 앱처럼 이름이 같은 다른 바로 가기가 있으면 다음 이름으로
    const wstring file = at + title + more + L".lnk", was = exists(file) ? aim(file) : L"";
    if (exists(file) && !same(was.substr(was.find_last_of(L'\\') + 1), name)) continue;
    opened(file, [&](IShellLinkW *l, IPersistFile *p, bool) { l->SetPath(exe.c_str()), l->SetArguments(L""), l->SetWorkingDirectory(dir.c_str()), l->SetIconLocation(exe.c_str(), 0), p->Save(file.c_str(), TRUE); });
    break;
  }
}
void unlink(const wstring &exe, const wstring &title) { for (const wstring &at : places(true)) for (const wstring &f : files(at, (title + L"*.lnk").c_str())) if (same(aim(f), exe)) DeleteFileW(f.c_str()); }
} // namespace Disk
