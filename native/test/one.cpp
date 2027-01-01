// 하나만 켜지는 것(one.cpp)을 시험하는 작은 프로그램 (native/test/one.mjs)
//   one <이름> first <창이 뜰 때까지> <창을 둘 동안> <창을 감춘 뒤 끝날 때까지>   첫째 흉내. 받은 말을 적는다 (모두 ms)
//   one <이름> next <몇째 게임> [quiet]                                          둘째. 어떻게 되었는지 적는다
//   ONE_STUCK 이 있으면 새로 켜지 못한다 (설치 창은 새로 켜지 않고 스스로 이어받는다)
#include "one.hpp"
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <cstdio>
#include <string>
#include <windows.h>
using std::wstring;
constexpr UINT SHOW = WM_APP + 2;
static void note(const char *s, int n = 0) { if (FILE *f = _wfopen(_wgetenv(L"ONE_LOG"), L"ab")) fprintf(f, "%s %d\n", s, n), fclose(f); }
static LRESULT CALLBACK proc(HWND w, UINT m, WPARAM a, LPARAM l) { if (m == SHOW) note("heard", (int)a); return DefWindowProcW(w, m, a, l); }
static void pump(int ms) { for (const ULONGLONG end = GetTickCount64() + (ULONGLONG)ms; GetTickCount64() < end; Sleep(5)) for (MSG q; PeekMessageW(&q, nullptr, 0, 0, PM_REMOVE);) DispatchMessageW(&q); }
int wmain(int n, wchar_t **a) {
  if (n < 4) return 2;
  const wstring name = a[1], what = a[2], mutex = name + L".Mutex", kind = name + L".Window";
  const One::Names names{mutex.c_str(), kind.c_str(), L"SHADOW.net"};
  void *one = nullptr;
  const bool first = One::take(one, names, SHOW, what == L"next" ? _wtoi(a[3]) : 0, n > 4 && wstring(a[4]) == L"quiet", [] { if (_wgetenv(L"ONE_STUCK")) { Sleep(300); return false; } note("fresh"); return true; });
  note(what == L"first" ? (first ? "first" : "first-lost") : first ? "took" : "left");
  if (!first || what != L"first") return 0;
  Sleep((DWORD)_wtoi(a[3]));
  WNDCLASSW c{};
  c.lpfnWndProc = proc, c.hInstance = GetModuleHandleW(nullptr), c.lpszClassName = kind.c_str(), RegisterClassW(&c);
  const HWND w = CreateWindowW(kind.c_str(), L"SHADOW.net", WS_POPUP, 0, 0, 10, 10, nullptr, nullptr, c.hInstance, nullptr); // 보이지 않는 창
  One::hear(w, SHOW), pump(_wtoi(a[4])), SetWindowTextW(w, L""), pump(_wtoi(a[5]));
  CloseHandle((HANDLE)one), note("over");
  return 0;
}
