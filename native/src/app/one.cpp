#include "one.hpp"
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>

namespace One {
bool take(void *&one, const Names &n, unsigned show, int turn, bool quiet, const std::function<bool()> &fresh) {
  one = CreateMutexW(nullptr, TRUE, n.mutex);
  const DWORD how = GetLastError();
  const bool denied = !one && how == ERROR_ACCESS_DENIED; // 관리자 권한으로 켜져 있다
  if (!denied && how != ERROR_ALREADY_EXISTS) return true;
  if (one) CloseHandle((HANDLE)one), one = nullptr; // 쥐고 기다리면, 첫째가 새 버전으로 바뀌며 켠 새 프로그램이 이미 켜져 있는 줄 알고 끝난다
  if (quiet) return false;
  for (int i = 0, deaf = 0; i < 200; i++, Sleep(100)) { // 첫째가 아직 창을 만드는 중이거나 끝나는 중일 수 있다
    if (HWND w = FindWindowW(n.kind, n.title)) {
      DWORD id = 0;
      GetWindowThreadProcessId(w, &id), AllowSetForegroundWindow(id);
      if (PostMessageW(w, show, (WPARAM)turn, 0)) return false;
      if (denied && ++deaf > 30) return true; // 창을 막 만들어 아직 듣지 못하는 것이 아니라 말이 닿지 않는 옛 버전이다. 아무 창도 안 뜨는 것보다는 따로 켜지는 것이 낫다
    } else if (const HANDLE h = OpenMutexW(SYNCHRONIZE, FALSE, n.mutex)) CloseHandle(h);
    else if (GetLastError() != ERROR_ACCESS_DENIED) { // 첫째가 끝났다. 그사이 새 버전으로 바뀌었을 수 있어 이어받지 않고 새로 켠다
      if (fresh()) return false;
      one = CreateMutexW(nullptr, TRUE, n.mutex);
      if (GetLastError() != ERROR_ALREADY_EXISTS) return true;
      if (one) CloseHandle((HANDLE)one), one = nullptr; // 함께 기다리던 다른 것이 먼저 이어받았다
    }
  }
  return false;
}
void hear(void *window, unsigned show) { ChangeWindowMessageFilterEx((HWND)window, show, MSGFLT_ALLOW, nullptr); }
} // namespace One
