// SHADOW.net 의 창: 테두리를 직접 그리는 창 하나와 트레이. 바뀐 것이 없으면 그리지 않고 쉰다
#include "app.hpp"
#include "games.hpp"
#include "one.hpp"
#include "setup.hpp"
#include "../host/host.hpp"
#include "../host/store.hpp"
#include "../net/care.hpp"
#include "../net/disk.hpp"
#include "../net/net.hpp"
#include "../net/peer.hpp"
#include "../net/web.hpp"
#include "../ui/draw.hpp"
#include "../ui/input.hpp"
#include "../ui/panel.hpp"
#include "../ui/window.hpp"
#include <commctrl.h>
#include <deque>
#include <dwmapi.h>
#include <dxgi1_2.h>
#include <imm.h>
#include <shellapi.h>
#include <windowsx.h>
#if __has_include("seal.hpp")
#include "seal.hpp"
#else
#define SEAL_PAK ""
#endif

extern double (*nowMs)();
using Ui::El;
using Ui::ElP;
using std::wstring;
void (*afterFrame)(double now) = nullptr; // 시험할 때 장면마다 부르는 것 (native/test/drive.cpp)
double laps[8];                           // 한 장면의 마디마다 든 시간의 합 (ms)
static void lap(int i) { static double was = 0; if (!afterFrame) return; const double t = nowMs(); if (i >= 0) laps[i] += t - was; was = t; }
static const wchar_t *TITLE = L"SHADOW.net", *SETUP = L"SHADOW.net 설치";
constexpr UINT TRAY = WM_APP + 1, SHOW = WM_APP + 2;
static std::wstring folder;          // 프로그램이 있는 곳
static const char *trial = nullptr;  // 새 버전 받기를 시험할 때: 진짜 주소 대신 볼 곳
static bool setup = false;           // 설치 파일로 켜졌다. 이 컴퓨터에는 놓는 것 말고 아무것도 적지 않는다
static double ratio = 1;
static int W = 0, H = 0;
static bool leaving = false, shown = false, sized = false, afresh = false, opened = false, astir = true, quiet = false; // astir: 창에 무슨 일이 있었다, quiet: 트레이에서 조용히 켜졌다

// ------------------------------------------------ 창의 모습
static RECT room{}; // 창의 자리
static bool big() { return IsZoomed(Window::hwnd); }
static void remember() {
  WINDOWPLACEMENT p{sizeof p};
  if (afterFrame || setup || !GetWindowPlacement(Window::hwnd, &p)) return;
  room = p.rcNormalPosition;
  Json j = Json::object();
  j.set("big", big()), j.set("x", (int)room.left), j.set("y", (int)room.top), j.set("w", (int)(room.right - room.left)), j.set("h", (int)(room.bottom - room.top)), Web::Store::set("app-window", j.dump());
}
static void tellWindow(const char *type) { Ui::Event e; e.type = type, Ui::heard(nullptr, 2, e, false); }
/** 숨겨 두었던 창을 보인다. 첫 장면이 그려질 때까지 빈 창이 비치지 않게, 검게 칠한 다음에 가린 것을 걷는다 */
static void show() {
  const HWND w = Window::hwnd;
  if (afterFrame) return;
  if (IsIconic(w)) ShowWindow(w, SW_RESTORE);
  else if (!IsWindowVisible(w)) {
    const auto cloak = [w](BOOL on) { DwmSetWindowAttribute(w, 13 /* DWMWA_CLOAK */, &on, sizeof on); };
    if (shown) ShowWindow(w, SW_SHOW);
    else {
      const string *kept = Web::Store::get("app-window");
      cloak(TRUE), ShowWindow(w, kept && Json::parse(*kept)["big"] ? SW_SHOWMAXIMIZED : SW_SHOW);
      Web::mainGl(), glBindFramebuffer(GL_FRAMEBUFFER, 0), glClearColor(0.027f, 0.024f, 0.043f, 1), glClear(GL_COLOR_BUFFER_BIT), Window::present(), DwmFlush(), cloak(FALSE);
    }
  }
  shown = true, astir = true, SetForegroundWindow(w);
}

// ------------------------------------------------ 트레이
static NOTIFYICONDATAW tray{};
static void hangTray() {
  if (afterFrame) return;
  tray.cbSize = sizeof tray, tray.hWnd = Window::hwnd, tray.uID = 1, tray.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP | NIF_SHOWTIP, tray.uCallbackMessage = TRAY;
  tray.hIcon = (HICON)LoadImageW(GetModuleHandleW(nullptr), MAKEINTRESOURCEW(1), IMAGE_ICON, GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), LR_SHARED);
  wcscpy_s(tray.szTip, TITLE), Shell_NotifyIconW(NIM_ADD, &tray), tray.uVersion = NOTIFYICON_VERSION_4, Shell_NotifyIconW(NIM_SETVERSION, &tray);
}
static void trayMenu(int x, int y) {
  const HMENU m = CreatePopupMenu();
  vector<const Games::Game *> can;
  AppendMenuW(m, MF_STRING, 1, L"SHADOW.net 열기");
  for (const Games::Game &g : Games::all()) if (Games::look(g).installed) { if (can.empty()) AppendMenuW(m, MF_SEPARATOR, 0, nullptr); can.push_back(&g), AppendMenuW(m, MF_STRING, 9 + can.size(), (wstring(g.title) + L" 플레이").c_str()); }
  AppendMenuW(m, MF_SEPARATOR, 0, nullptr), AppendMenuW(m, MF_STRING, 2, L"끝내기"), SetMenuDefaultItem(m, 1, FALSE);
  SetForegroundWindow(Window::hwnd); // 다른 곳을 누르면 닫히게
  const int k = TrackPopupMenu(m, TPM_RETURNCMD | TPM_RIGHTBUTTON | (GetSystemMetrics(SM_MENUDROPALIGNMENT) ? TPM_RIGHTALIGN : TPM_LEFTALIGN), x, y, 0, Window::hwnd, nullptr);
  DestroyMenu(m);
  if (k == 1) show(); else if (k == 2) App::quit(); else if (k >= 10) App::playing = can[(size_t)k - 10]->id, tellWindow("trayplay");
}
namespace App {
bool focused = true;
string playing;
std::wstring home() { return folder; }
bool large() { return big(); }
bool seen() { return shown && IsWindowVisible(Window::hwnd) && !IsIconic(Window::hwnd); }
void reveal() { show(); }
void away() { if (!afterFrame) ShowWindow(Window::hwnd, SW_HIDE); }
void lower() { if (!afterFrame) ShowWindow(Window::hwnd, SW_MINIMIZE); }
void grow() { if (!afterFrame) ShowWindow(Window::hwnd, big() ? SW_RESTORE : SW_MAXIMIZE); }
void tell(const string &title, const string &text) {
  if (afterFrame) return;
  NOTIFYICONDATAW n = tray;
  n.uFlags = NIF_INFO, n.dwInfoFlags = NIIF_USER | NIIF_NOSOUND | NIIF_RESPECT_QUIET_TIME;
  wcsncpy_s(n.szInfoTitle, Disk::wide(title).c_str(), _TRUNCATE), wcsncpy_s(n.szInfo, Disk::wide(text).c_str(), _TRUNCATE), Shell_NotifyIconW(NIM_MODIFY, &n);
}
void link(const string &url) { if (!afterFrame && url.starts_with("https://")) ShellExecuteW(nullptr, L"open", std::wstring(url.begin(), url.end()).c_str(), nullptr, nullptr, SW_SHOWNORMAL); }
void quit() { if (leaving) return; leaving = true, remember(), tellWindow("pagehide"), afterFrame ? TRUE : SetWindowTextW(Window::hwnd, L""), ShowWindow(Window::hwnd, SW_HIDE), Ui::after(250, [] { PostQuitMessage(0); }); } // 친구들에게 나간다는 말이 갈 틈을 준다. 이름을 지워 두면 그사이 또 켠 것이 이 창을 부르지 않는다 (one.cpp)
void again() { if (!leaving) afresh = true, quit(); }
} // namespace App

// ------------------------------------------------ 커서와 말풍선
static HCURSOR cursorOf(const string &css) {
  const auto is = [&](std::initializer_list<const char *> l) { for (const char *s : l) if (css == s) return true; return false; };
  return LoadCursorW(nullptr, is({"pointer", "grab"}) ? IDC_HAND : is({"grabbing", "move"}) ? IDC_SIZEALL : css == "text" ? IDC_IBEAM : is({"not-allowed", "no-drop"}) ? IDC_NO : is({"ew-resize", "col-resize"}) ? IDC_SIZEWE : is({"ns-resize", "row-resize"}) ? IDC_SIZENS : css == "crosshair" ? IDC_CROSS : css == "wait" ? IDC_WAIT : css == "help" ? IDC_HELP : IDC_ARROW);
}
static void showCursor() { SetCursor(Ui::cursor() == "none" ? nullptr : cursorOf(Ui::cursor())); }
/** title 이 적힌 것 위에 잠깐 머물면 윈도우의 말풍선을 띄운다 */
static void bubble(double now) {
  static HWND tip = nullptr;
  static string text;
  static double since = 0, x = 0, y = 0;
  static bool up = false;
  static std::wstring wide;
  if (afterFrame) return;
  El *e = App::focused && !Ui::buttons() ? Ui::pick(Ui::mouseX(), Ui::mouseY()) : nullptr;
  while (e && e->attr("title").empty()) e = e->parent;
  const string t = e ? e->attr("title") : "";
  TTTOOLINFOW q{};
  q.cbSize = TTTOOLINFOW_V1_SIZE, q.uFlags = TTF_TRACK | TTF_ABSOLUTE, q.hwnd = Window::hwnd, q.uId = 1;
  if (t != text) { text = t, since = now; if (up) SendMessageW(tip, TTM_TRACKACTIVATE, FALSE, (LPARAM)&q), up = false; }
  if (x != Ui::mouseX() || y != Ui::mouseY()) { x = Ui::mouseX(), y = Ui::mouseY(); if (!up) since = now; }
  if (text.empty() || up || now - since < 500) return;
  wide.resize(MultiByteToWideChar(CP_UTF8, 0, text.data(), (int)text.size(), nullptr, 0)), MultiByteToWideChar(CP_UTF8, 0, text.data(), (int)text.size(), wide.data(), (int)wide.size());
  q.lpszText = wide.data();
  if (!tip) {
    tip = CreateWindowExW(WS_EX_TOPMOST | WS_EX_TRANSPARENT, TOOLTIPS_CLASSW, nullptr, WS_POPUP | TTS_NOPREFIX | TTS_ALWAYSTIP, 0, 0, 0, 0, Window::hwnd, nullptr, GetModuleHandleW(nullptr), nullptr);
    SendMessageW(tip, TTM_SETMAXTIPWIDTH, 0, 400), SendMessageW(tip, TTM_ADDTOOLW, 0, (LPARAM)&q);
  } else SendMessageW(tip, TTM_UPDATETIPTEXTW, 0, (LPARAM)&q);
  POINT p;
  GetCursorPos(&p), SendMessageW(tip, TTM_TRACKPOSITION, 0, MAKELPARAM(p.x + 2, p.y + 21)), SendMessageW(tip, TTM_TRACKACTIVATE, TRUE, (LPARAM)&q), up = true;
}

// ------------------------------------------------ 키와 마우스
/** 자판의 자리 -> 웹의 이름. 한글 자판이든 영문 자판이든 같다 */
static string codeOf(LPARAM l) {
  const int s = l >> 16 & 0xFF;
  static const char *PLAIN[] = {"", "Escape", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0", "Minus", "Equal", "Backspace", "Tab", "KeyQ", "KeyW", "KeyE", "KeyR", "KeyT", "KeyY", "KeyU", "KeyI", "KeyO", "KeyP", "BracketLeft", "BracketRight", "Enter", "ControlLeft", "KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK", "KeyL", "Semicolon", "Quote", "Backquote", "ShiftLeft", "Backslash", "KeyZ", "KeyX", "KeyC", "KeyV", "KeyB", "KeyN", "KeyM", "Comma", "Period", "Slash", "ShiftRight", "NumpadMultiply", "AltLeft", "Space", "CapsLock", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "Pause", "ScrollLock", "Numpad7", "Numpad8", "Numpad9", "NumpadSubtract", "Numpad4", "Numpad5", "Numpad6", "NumpadAdd", "Numpad1", "Numpad2", "Numpad3", "Numpad0", "NumpadDecimal", "", "", "IntlBackslash", "F11", "F12"};
  if (l >> 24 & 1) switch (s) {
    case 0x1C: return "NumpadEnter"; case 0x1D: return "ControlRight"; case 0x35: return "NumpadDivide"; case 0x37: return "PrintScreen"; case 0x38: return "AltRight"; case 0x45: return "NumLock"; case 0x47: return "Home"; case 0x48: return "ArrowUp"; case 0x49: return "PageUp";
    case 0x4B: return "ArrowLeft"; case 0x4D: return "ArrowRight"; case 0x4F: return "End"; case 0x50: return "ArrowDown"; case 0x51: return "PageDown"; case 0x52: return "Insert"; case 0x53: return "Delete"; default: return "";
  }
  return s < (int)std::size(PLAIN) ? PLAIN[s] : "";
}
static bool down(int vk) { return GetKeyState(vk) < 0; }
static struct { bool any = false; double x = 0, y = 0; } moved; // 한 장면에 여러 번 움직여도 마지막 자리만 본다
static void flush() { if (moved.any) moved.any = false, Ui::moved(moved.x, moved.y); }
static void press(int b, LPARAM l, bool on, int clicks) {
  flush();
  const double x = GET_X_LPARAM(l) / ratio, y = GET_Y_LPARAM(l) / ratio;
  if (on) SetCapture(Window::hwnd), Ui::pressed(b, x, y, clicks); else Ui::released(b, x, y);
  if (!on && !Ui::buttons()) ReleaseCapture();
}
static void compose(LPARAM what) {
  const HIMC c = ImmGetContext(Window::hwnd);
  if (!c) return;
  const auto text = [&](DWORD k) { std::wstring s(std::max(0L, ImmGetCompositionStringW(c, k, nullptr, 0)) / 2, 0); ImmGetCompositionStringW(c, k, s.data(), (DWORD)s.size() * 2); return s; };
  if (what & GCS_RESULTSTR) Ui::typed(text(GCS_RESULTSTR));
  if (what & GCS_COMPSTR) Ui::composed(text(GCS_COMPSTR));
  double x, y, h;
  if (Ui::caret(x, y, h)) { CANDIDATEFORM f{0, CFS_CANDIDATEPOS, {(int)(x * ratio), (int)((y + h) * ratio)}, {}}; ImmSetCandidateWindow(c, &f); }
  ImmReleaseContext(Window::hwnd, c);
}
static bool frame();
/** 창의 가장자리와 위쪽 줄. 위쪽 줄(data-grip)을 잡으면 창이 끌리고, 그 위의 단추는 그대로 눌린다 */
static LRESULT zone(LPARAM l) {
  RECT r;
  GetWindowRect(Window::hwnd, &r);
  const int x = GET_X_LPARAM(l), y = GET_Y_LPARAM(l), b = (int)(7 * ratio);
  if (!big() && !setup) {
    const bool L = x < r.left + b, R = x >= r.right - b, T = y < r.top + b, B = y >= r.bottom - b;
    if (T) return L ? HTTOPLEFT : R ? HTTOPRIGHT : HTTOP;
    if (B) return L ? HTBOTTOMLEFT : R ? HTBOTTOMRIGHT : HTBOTTOM;
    if (L) return HTLEFT;
    if (R) return HTRIGHT;
  }
  POINT p{x, y};
  ScreenToClient(Window::hwnd, &p);
  for (El *e = Ui::pick(p.x / ratio, p.y / ratio); e; e = e->parent) { if (e->tag == "button" || e->tag == "input") return HTCLIENT; if (e->hasAttr("data-grip")) return HTCAPTION; }
  return HTCLIENT;
}
static LRESULT CALLBACK proc(HWND w, UINT m, WPARAM a, LPARAM l) {
  // 창은 게임 코드보다 먼저 보인다(run). 그래서 윈도우가 그리는 테두리와 제목 줄은 opened 를 기다리지 않고 처음부터 없앤다 (native/test/frame.ps1)
  if (m == WM_NCCALCSIZE && !afterFrame) { // 안쪽이 창을 다 차지한다. 가장 크게 했을 때 넘치는 만큼만 들인다. a 가 0 이어도 l 의 맨 앞은 같은 RECT 다
    if (IsZoomed(w)) { RECT &r = *(RECT *)l; const UINT d = GetDpiForWindow(w); const int e = GetSystemMetricsForDpi(SM_CXSIZEFRAME, d) + GetSystemMetricsForDpi(SM_CXPADDEDBORDER, d); r.left += e, r.right -= e, r.top += e, r.bottom -= e; }
    return 0;
  }
  if (m == WM_NCACTIVATE) return DefWindowProcW(w, m, a, -1);
  if (!opened) return DefWindowProcW(w, m, a, l);
  switch (m) {
    case WM_CLOSE: tellWindow("shut"); return 0; // 트레이에 남을지 끝낼지는 설정대로 (src/main.js)
    case WM_QUERYENDSESSION: remember(), Web::Store::save(); return TRUE;
    case WM_ENDSESSION: if (a) Web::Store::save(), ExitProcess(0); return 0;
    case WM_DESTROY: return PostQuitMessage(0), 0;
    case WM_ERASEBKGND: return 1;
    case WM_PAINT: ValidateRect(w, nullptr), sized = true; return 0;
    case WM_NCHITTEST: if (afterFrame) break; return zone(l);
    case WM_NCMOUSEMOVE: if (!Ui::buttons()) moved.any = false, Ui::away(); break;
    case WM_SIZE: sized = true, tellWindow("winsize"); return 0;
    case WM_DPICHANGED: { const RECT &r = *(RECT *)l; SetWindowPos(w, nullptr, r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_NOZORDER | SWP_NOACTIVATE); sized = true; return 0; }
    case WM_GETMINMAXINFO: if (!setup) ((MINMAXINFO *)l)->ptMinTrackSize = {(LONG)(1120 * ratio), (LONG)(680 * ratio)}; return 0;
    case WM_ENTERSIZEMOVE: SetTimer(w, 1, 15, nullptr); return 0; // 창을 끄는 동안에도 화면이 이어진다
    case WM_EXITSIZEMOVE: KillTimer(w, 1), remember(); return 0;
    case WM_TIMER: if (a == 1) frame(); return 0;
    case TRAY: switch (LOWORD(l)) { case NIN_SELECT: case NIN_KEYSELECT: case WM_LBUTTONDBLCLK: case NIN_BALLOONUSERCLICK: show(); break; case WM_CONTEXTMENU: trayMenu(GET_X_LPARAM(a), GET_Y_LPARAM(a)); } return 0;
    case SHOW: if (a && a <= Games::all().size()) App::playing = Games::all()[a - 1].id, tellWindow("turnpage"); show(); return 0; // a = 몇째 게임의 쪽으로 열지. 0 이면 있던 쪽
    case Setup::LEAVE: App::quit(); return 0;
    case WM_SETFOCUS: App::focused = true, tellWindow("focus"); return 0;
    case WM_KILLFOCUS: App::focused = false, moved.any = false, Ui::away(), tellWindow("blur"); return 0;
    case WM_SETCURSOR: if (LOWORD(l) != HTCLIENT) break; showCursor(); return TRUE;
    case WM_MOUSEMOVE: moved = {true, GET_X_LPARAM(l) / ratio, GET_Y_LPARAM(l) / ratio}; { TRACKMOUSEEVENT t{sizeof t, TME_LEAVE, w, 0}; TrackMouseEvent(&t); } return 0;
    case WM_MOUSELEAVE: moved.any = false; if (!Ui::buttons()) Ui::away(); return 0;
    case WM_LBUTTONDOWN: case WM_LBUTTONDBLCLK: press(0, l, true, m == WM_LBUTTONDBLCLK ? 2 : 1); return 0;
    case WM_RBUTTONDOWN: case WM_RBUTTONDBLCLK: press(2, l, true, 1); return 0;
    case WM_MBUTTONDOWN: case WM_MBUTTONDBLCLK: press(1, l, true, 1); return 0;
    case WM_LBUTTONUP: press(0, l, false, 1); return 0;
    case WM_RBUTTONUP: press(2, l, false, 1); return 0;
    case WM_MBUTTONUP: press(1, l, false, 1); return 0;
    case WM_CAPTURECHANGED: return 0;
    case WM_MOUSEWHEEL: flush(), Ui::turned(-GET_WHEEL_DELTA_WPARAM(a) / 120.0 * 100); return 0;
    case WM_KEYDOWN: case WM_SYSKEYDOWN: {
      if (a == VK_PROCESSKEY) break; // 한글을 짓는 키
      const string c = codeOf(l);
      const bool again = l >> 30 & 1;
      if (c == "F4" && m == WM_SYSKEYDOWN) break;
      flush();
      if (!c.empty()) Ui::keyed(true, c, again, down(VK_SHIFT), down(VK_CONTROL), down(VK_MENU));
      return 0;
    }
    case WM_KEYUP: case WM_SYSKEYUP: { const string c = codeOf(l); if (!c.empty()) Ui::keyed(false, c, false, down(VK_SHIFT), down(VK_CONTROL), down(VK_MENU)); return 0; }
    case WM_CHAR: if (a >= 32 && a != 127) Ui::typed(std::wstring(1, (wchar_t)a)); return 0;
    case WM_SYSCHAR: return 0;
    case WM_SYSCOMMAND: if ((a & 0xFFF0) == SC_KEYMENU && !l) return 0; break;
    case WM_IME_SETCONTEXT: return DefWindowProcW(w, m, a, l & ~ISC_SHOWUICOMPOSITIONWINDOW);
    case WM_IME_STARTCOMPOSITION: return 0;
    case WM_IME_COMPOSITION: compose(l); return 0;
    case WM_IME_ENDCOMPOSITION: Ui::composed(L""); return 0;
  }
  static const UINT born = RegisterWindowMessageW(L"TaskbarCreated"); // 작업 표시줄이 다시 켜지면 트레이에도 다시 단다
  if (m == born) hangTray();
  return DefWindowProcW(w, m, a, l);
}

// ------------------------------------------------ 모니터의 박자
// 모니터 신호 n 번에 한 장을 그린다(n = 4/3 이면 네 번에 세 장). 1초에 165장까지만 그리고,
// 밀리면 한 단계 늦추고, 한동안 밀리지 않으면 다시 당겨 본다. 당겼다가 곧 밀리면 다음에는 두 배 오래 기다린다
static struct { double n = 1, tick = 17; vector<double> gaps; double was = 0, drawn = 0, phase = 0, sum = 0; int count = 0; double late = 0; int bad = 0; double calm = 0, hold = 12000, tried = 0; } beat;
static Ref<IDXGIOutput> screen;
static double period = 16; // 모니터가 스스로 밝힌 주기 (ms)
static void findScreen() {
  Ref<IDXGIFactory1> f;
  screen = nullptr;
  const HMONITOR want = afterFrame ? MonitorFromPoint({0, 0}, MONITOR_DEFAULTTOPRIMARY) : MonitorFromWindow(Window::hwnd, MONITOR_DEFAULTTONEAREST);
  MONITORINFOEXW info{};
  info.cbSize = sizeof info;
  DEVMODEW mode{};
  mode.dmSize = sizeof mode;
  if (GetMonitorInfoW(want, &info) && EnumDisplaySettingsW(info.szDevice, ENUM_CURRENT_SETTINGS, &mode) && mode.dmDisplayFrequency > 20) period = 1000.0 / mode.dmDisplayFrequency;
  if (FAILED(CreateDXGIFactory1(__uuidof(IDXGIFactory1), (void **)f.out()))) return;
  Ref<IDXGIAdapter1> a;
  for (UINT i = 0; f->EnumAdapters1(i, a.out()) == S_OK; i++) { Ref<IDXGIOutput> o; for (UINT k = 0; a->EnumOutputs(k, o.out()) == S_OK; k++) { DXGI_OUTPUT_DESC d; if (SUCCEEDED(o->GetDesc(&d)) && d.Monitor == want) { screen = o; return; } } }
}
static void vblank() {
  static double was = 0;
  static int quick = 0;
  static const HANDLE timer = CreateWaitableTimerExW(nullptr, nullptr, 2 /* HIGH_RESOLUTION */, TIMER_ALL_ACCESS);
  const double from = nowMs();
  if (!screen || FAILED(screen->WaitForVBlank())) DwmFlush();
  quick = nowMs() - from < 0.05 ? std::min(quick + 1, 20) : std::max(quick - 4, 0);
  if (const double left = was + period - nowMs(); quick > 9 && left > 0.2) { // 모니터가 꺼져 있으면 기다리지 않고 바로 돌아온다. 그때는 시계로 박자를 맞춘다
    LARGE_INTEGER t;
    t.QuadPart = -(LONGLONG)(left * 10000);
    if (timer && SetWaitableTimer(timer, &t, 0, nullptr, nullptr, FALSE)) WaitForSingleObject(timer, 50); else Sleep((DWORD)left);
  }
  was = nowMs();
}
static vector<double> paces() {
  vector<double> s;
  for (const double n : {1.0, 4 / 3.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0}) if (n * beat.tick >= 5.7 && n * beat.tick < 17.5) s.push_back(n);
  if (s.empty()) s.push_back(1);
  return s;
}
/** 아무것도 그리지 않는 동안 모니터의 주기를 잰다 */
static void findBeat() {
  vector<double> g;
  vblank();
  for (double was = nowMs(); g.size() < 11;) { vblank(); const double t = nowMs(); g.push_back(t - was), was = t; }
  std::sort(g.begin(), g.end()), beat.tick = std::max(clampd(g[5], 2, 17), period * 0.98), beat.was = nowMs(), beat.n = paces()[0];
}
static bool onBeat(double t) {
  const double gap = t - beat.was;
  const auto list = paces();
  beat.was = t;
  if (gap > 1 && gap < 60 && (beat.gaps.push_back(gap), beat.gaps.size() >= 90)) { // 매번 그리면서 밀리는 동안에는 주기가 실제보다 길게 재어지므로, 짧아졌을 때만 믿는다
    std::sort(beat.gaps.begin(), beat.gaps.end());
    if (const double g = std::max(beat.gaps[18], period * 0.98); g < beat.tick || beat.n > 1) beat.tick = g;
    beat.gaps.clear();
  }
  const double tick = beat.tick, ms = t - beat.drawn;
  int i = -1;
  for (int k = 0; k < (int)list.size(); k++) if (list[k] == beat.n) i = k;
  if (i < 0) { i = (int)list.size() - 1; for (int k = i; k >= 0; k--) if (list[k] > beat.n) i = k; beat.n = list[i]; } // 주기를 새로 재어 단계가 달라졌을 때
  beat.phase += std::max(1.0, jround(gap / tick));
  if (beat.phase < beat.n - 0.01) return false;
  beat.phase = std::min(beat.phase - beat.n, 1.0), beat.drawn = t;
  if (ms > 90) return true; // 화면을 옮기거나 창이 가려졌던 것
  const double cost = std::min(ms, 3 * beat.n * tick); // 한 번 길게 멈춘 것은 장면 수를 낮춘다고 나아지지 않으므로 조금만 친다
  beat.sum += cost, beat.count++, beat.late += ms > ceil(beat.n - 0.01) * tick + std::max(4.0, tick * 0.6) ? cost : 0;
  if (beat.sum < 1000) return true;
  const double bad = std::max(beat.late / beat.sum, 0.9 - beat.count * beat.n * tick / beat.sum); // 늦은 장면이 차지한 몫과, 그리지 못한 장면의 몫 가운데 큰 것
  beat.bad = bad > 0.12 ? beat.bad + 1 : 0; // 한 번 버벅인 것은 넘기고, 이어서 밀릴 때만 늦춘다
  beat.calm = bad < 0.05 ? beat.calm + beat.sum : 0, beat.tried -= beat.sum, beat.sum = beat.late = beat.count = 0;
  if (beat.bad > 1 && i < (int)list.size() - 1) beat.n = list[i + 1], beat.bad = 0, beat.calm = 0, beat.hold = beat.tried > 0 ? std::min(beat.hold * 2, 600000.0) : 12000;
  else if (beat.calm > beat.hold && i > 0) beat.n = list[i - 1], beat.calm = 0, beat.tried = 6000;
  return true;
}
void pulse(double &n, double &tick, double &gap) { n = beat.n, tick = beat.tick, gap = beat.gaps.empty() ? 0 : beat.gaps.back(); }

// ------------------------------------------------ 그려서 내보내기
Glass ui;                       // 메뉴의 판
static std::deque<Glass> above; // OpenGL 이 그린 그림판(판, 대장간 ...)이 있으면 그 위의 메뉴는 여기에
/** 메뉴를 칠할 판들. 앞의 것은 그림판의 뒤에, 다음 것은 그 앞에 놓인다 */
vector<Glass *> pages(size_t n) {
  vector<Glass *> v{&ui};
  while (above.size() < n) above.emplace_back();
  for (size_t i = 0; i < n; i++) { if (above[i].w != W || above[i].h != H) above[i].mine(), above[i].size(W, H); v.push_back(&above[i]); }
  return v;
}
void ink(const vector<Ui::Rect> &at) {
  const auto to = pages(Ui::split().size());
  vector<ID2D1Bitmap1 *> b;
  for (Glass *g : to) g->mine(), b.push_back(g->bmp.get());
  Ui::paint(b, at);
  vector<Ui::Rect> dots; // 화면의 점으로
  for (const Ui::Rect &r : at) dots.push_back({r.x * ratio, r.y * ratio, r.w * ratio, r.h * ratio});
  for (Glass *g : to) g->theirs(dots);
}
static void resize() {
  RECT r;
  GetClientRect(Window::hwnd, &r), r.bottom -= Window::lift;
  sized = false;
  if (r.right < 8 || r.bottom < 8) return;
  const char *fake = afterFrame ? getenv("SHADOWNET_DPI") : nullptr; // 시험할 때만: 화면 배율을 흉내 낸다
  const double k = fake ? atof(fake) : GetDpiForWindow(Window::hwnd) / 96.0;
  if (r.right == W && r.bottom == H && k == ratio) return;
  if (k != ratio) Ui::doc.mediaDirty = true; // 배율이 바뀌면 테두리의 두께부터 다시 잰다
  W = r.right, H = r.bottom, ratio = Ui::doc.ratio = k;
  Ui::size(W / k, H / k);
  ui.mine(), ui.size(W, H), ui.mine(), Draw::context()->Flush();
  Ui::doc.stains = {{0, 0, W / k, H / k}};
  if (opened) Web::resized();
  findScreen();
}
static bool busy = false;
/** 한 장면. 바뀐 것이 없으면 그리지 않고 거짓을 준다 */
static bool frame() {
  if (busy) return false; // 창을 끄는 동안의 타이머
  busy = true;
  const double now = nowMs();
  const bool alive = Web::busy(), anew = sized; // alive: 3D 그림판이 다음 장면을 그리겠다고 했다
  astir = false, lap(-1), Web::mainGl();
  if (sized) resize();
  flush(), Web::frame(now), lap(0);
  Ui::tick(now / 1000), Ui::settle(), Web::observe(), Ui::settle(), lap(1);
  Web::readyBoards(), Web::readyGl(), lap(2);
  const auto &panes = Ui::split();
  static size_t was = 0;
  const bool fresh = afterFrame || anew || !Ui::doc.stains.empty() || panes.size() != was || (alive && !panes.empty());
  was = panes.size();
  if (!Ui::doc.stains.empty()) { const auto at = std::move(Ui::doc.stains); Ui::doc.stains.clear(), ink(at); }
  lap(3);
  if (fresh) {
  glBindFramebuffer(GL_FRAMEBUFFER, 0), glDisable(GL_SCISSOR_TEST), glClearColor(0, 0, 0, 1), glClear(GL_COLOR_BUFFER_BIT), glViewport(0, Window::lift, W, H);
  Panel::lay(ui.tex);
  for (size_t i = 0; i < panes.size(); i++) { // 그림판과 그 위의 메뉴
    const El &e = *panes[i];
    const Ui::Rect r = Ui::snapped(e);
    if (e.misty) { const double l = e.pad[3] + e.bor[3], t = e.pad[0] + e.bor[0]; Panel::haze({jround((r.x - l) * ratio), jround((r.y - t) * ratio), jround((r.w + l + e.pad[1] + e.bor[1]) * ratio), jround((r.h + t + e.pad[2] + e.bor[2]) * ratio)}, W, H, e.l().back * ratio, e.l().opacity); }
    else if (e.l().opacity > 0) Panel::hang(e.glass, {jround(r.x * ratio), jround(r.y * ratio), jround(r.w * ratio), jround(r.h * ratio)}, H, e.l().opacity, e.upright);
    Panel::lay(above[i].tex);
  }
  lap(4);
  if (afterFrame) afterFrame(now), lap(-1);
  Window::present(), lap(5);
  }
  static string cur;
  if (Ui::cursor() != cur) { cur = Ui::cursor(); POINT p; GetCursorPos(&p); if (WindowFromPoint(p) == Window::hwnd && ScreenToClient(Window::hwnd, &p) && p.x >= 0 && p.y >= 0 && p.x < W && p.y < H) showCursor(); }
  bubble(now);
  static bool typing = true;
  if (Ui::hangul() != typing) { typing = Ui::hangul(); if (typing) ImmAssociateContextEx(Window::hwnd, nullptr, IACE_DEFAULT); else ImmAssociateContext(Window::hwnd, nullptr); } // 글을 쓰지 않을 때는 한글 자판이어도 키가 그대로 온다
  if (Web::idle()) sweepIfNeeded();
  lap(6), busy = false;
  return fresh;
}
/** 창이 가려져 있는 동안: 그리지 않고, 시간과 온라인만 잇는다 */
static void nap(double most) { MsgWaitForMultipleObjects(0, nullptr, FALSE, (DWORD)clampd(ceil(Web::upcoming() - nowMs()), 1, most), QS_ALLINPUT); }
static void rest() { Web::mainGl(), Web::frame(nowMs(), false); if (Web::idle()) sweepIfNeeded(); nap(1000); }
/** 아무것도 움직이지 않는지. 그러면 다음 일이 있을 때까지 쉰다 */
static bool still() { return !astir && !sized && !Web::busy() && !Ui::awake && !Ui::gliding() && Ui::doc.stains.empty(); }

/** 시험할 때는 화면 밖에 창을 놓아, 쓰는 사람을 가리지 않는다 */
static void testing() {
  int w = 1920, h = 1080;
  if (const char *s = getenv("SHADOWNET_SIZE")) sscanf(s, "%dx%d", &w, &h);
  SetWindowLongPtrW(Window::hwnd, GWL_STYLE, WS_POPUP), SetWindowLongPtrW(Window::hwnd, GWL_EXSTYLE, WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW);
  if (getenv("SHADOWNET_LIFT")) Window::lift = 1; // 전체 화면처럼 한 줄 긴 창
  SetWindowPos(Window::hwnd, HWND_BOTTOM, GetSystemMetrics(SM_XVIRTUALSCREEN) - w - 200, 0, w, h + Window::lift, SWP_FRAMECHANGED | SWP_NOACTIVATE), ShowWindow(Window::hwnd, SW_SHOWNOACTIVATE);
}
static void slipped(const char *what);
static int run() {
  static Pack pack; // 다른 가닥들도 본다
  const char *other = afterFrame ? getenv("SHADOWNET_PAK") : nullptr;
  if (setup ? !pack.take(Setup::pak()) : !pack.open(other ? std::wstring(other, other + strlen(other)) : folder + L"shadow.pak")) throw std::runtime_error("프로그램 파일(shadow.pak)이 없습니다.");
  std::future<bool> whole; // 꾸러미가 원래 것인지 다른 가닥에서 본다
  if (!afterFrame && *SEAL_PAK) whole = std::async(std::launch::async, [] { return Web::sha256({(const char *)pack.file.data(), pack.file.size()}) == SEAL_PAK; });
  Web::pack = &pack, Draw::ahead(), pack.ahead([](const string &n) { return n.starts_with("font/") || n.starts_with("css/"); });
  const char *store = afterFrame ? getenv("SHADOWNET_DATA") : nullptr;
  if (!setup) Web::Store::open(store ? std::wstring(store, store + strlen(store)) : folder + L"data\\save.json");
  const string *kept = Web::Store::get("app-window");
  const Json m = Json::parse(kept ? *kept : "");
  RECT area;
  SystemParametersInfoW(SPI_GETWORKAREA, 0, &area, 0);
  const double k = GetDpiForSystem() / 96.0;
  const int aw = area.right - area.left, ah = area.bottom - area.top, cx = std::min(aw * 9 / 10, (int)((setup ? 1080 : 1440) * k)), cy = std::min(ah * 9 / 10, (int)((setup ? 660 : 880) * k));
  room = {area.left + (aw - cx) / 2, area.top + (ah - cy) / 2, area.left + (aw + cx) / 2, area.top + (ah + cy) / 2};
  if (const RECT r{m["x"].i(), m["y"].i(), m["x"].i() + m["w"].i(), m["y"].i() + m["h"].i()}; m["w"].i() >= 960 && m["h"].i() >= 600 && MonitorFromRect(&r, MONITOR_DEFAULTTONULL)) room = r; // 지난번의 자리
  Window::open(setup ? SETUP : TITLE, 1280, 720, true, proc);
  Ui::window = Window::hwnd;
  if (!afterFrame) One::hear(Window::hwnd, SHOW);
  const BOOL dark = TRUE;
  const COLORREF rim = RGB(0x2b, 0x26, 0x36); // 윈도우 11 이 그리는 가는 테두리
  DwmSetWindowAttribute(Window::hwnd, 20, &dark, sizeof dark), DwmSetWindowAttribute(Window::hwnd, 34, &rim, sizeof rim);
  if (afterFrame) testing(), shown = true;
  else {
    const MARGINS one{0, 0, 1, 0};
    if (setup) SetWindowLongPtrW(Window::hwnd, GWL_STYLE, GetWindowLongPtrW(Window::hwnd, GWL_STYLE) & ~(WS_THICKFRAME | WS_MAXIMIZEBOX)); // 설치 창은 크기가 하나다
    DwmExtendFrameIntoClientArea(Window::hwnd, &one); // 테두리가 없어도 창의 그림자는 남긴다
    SetWindowPos(Window::hwnd, nullptr, room.left, room.top, room.right - room.left, room.bottom - room.top, SWP_NOZORDER | SWP_FRAMECHANGED | SWP_NOACTIVATE), sized = true;
  }
  Ui::Text::open(pack);
  if (!Draw::open(pack, (const char *)glGetString(GL_VENDOR))) throw std::runtime_error("메뉴를 그릴 장치를 열지 못했습니다.");
  Panel::init(pack);
  { const auto d = pack.get("css/all.css"); Ui::sheet({(const char *)d.data(), d.size()}); }
  Ui::doc.html = Ui::make("html"), Ui::doc.body = Ui::make("body"), Ui::doc.html->append(Ui::doc.body);
  for (const ElP &e : Ui::parse("<div id=\"app\"></div><div id=\"boot\"></div>")) Ui::doc.body->append(e);
  Ui::doc.mediaDirty = true;
  Web::wake = [] { PostMessageW(Window::hwnd, WM_NULL, 0, 0); };
  resize(), Window::vsync(1), findBeat();
  if (!setup) hangTray();
  if (!quiet) show();
  complain = [](const char *where, const std::string &what) { slipped((string(where) + ": " + what).c_str()); };
  // 게임 코드를 켠다
  openLib(), Web::openDom(), Web::openCanvas(), Web::openGl(), Web::openNet(), Web::openPeer(), App::open(trial);
  if (setup) Setup::open();
  Web::resized(), opened = true;
  try { startGame(); } catch (const Throw &t) { throw std::runtime_error("프로그램이 멈췄습니다: " + str(t.v)); }
  Web::flush();
  for (MSG msg;;) {
    if (whole.valid() && whole.wait_for(std::chrono::seconds(0)) == std::future_status::ready && !whole.get()) throw std::runtime_error("프로그램 파일(shadow.pak)이 원래 것과 다릅니다.");
    while (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) { if (msg.message == WM_QUIT) return 0; astir = true, TranslateMessage(&msg), DispatchMessageW(&msg); }
    const bool low = !afterFrame && (IsIconic(Window::hwnd) || !IsWindowVisible(Window::hwnd));
    Web::hidden(low);
    if (low) { rest(); continue; }
    if (!afterFrame && still()) { nap(App::focused ? 120 : 1000); MSG peek; if (!PeekMessageW(&peek, nullptr, 0, 0, PM_NOREMOVE)) { Web::mainGl(), frame(); } continue; }
    vblank();
    if (!onBeat(nowMs())) continue;
    static int bad = 0;
    try { frame(), bad = 0; } catch (const std::exception &e) { if (busy = false, ++bad > 60) throw; slipped(e.what()); }
  }
}
// ------------------------------------------------ 말썽을 적어 둔다: data\\error.txt. 줄마다 때, 버전, 까닭, 그때 지나던 곳(프로그램 처음부터의 거리)
static struct { void *at[24]; int n = 0; } trail;
static string steps() {
  static const auto base = (uintptr_t)GetModuleHandleW(nullptr);
  static const auto size = ((IMAGE_NT_HEADERS *)(base + ((IMAGE_DOS_HEADER *)base)->e_lfanew))->OptionalHeader.SizeOfImage;
  string s;
  for (int i = 0; i < trail.n; i++) if (const uintptr_t a = (uintptr_t)trail.at[i]; a > base && a < base + size) { char b[24]; snprintf(b, sizeof b, " %llx", (unsigned long long)(a - base)); s += b; }
  return s;
}
static LONG CALLBACK thrown(EXCEPTION_POINTERS *p) { if (p->ExceptionRecord->ExceptionCode == 0xE06D7363 || p->ExceptionRecord->ExceptionCode == 0x20474343) trail.n = RtlCaptureStackBackTrace(0, 24, trail.at, nullptr); return EXCEPTION_CONTINUE_SEARCH; }
static void slipped(const char *what) {
  static string last;
  static int same = 0;
  const string where = steps();
  if (afterFrame) fprintf(stderr, "말썽! %s%s\n", what, where.c_str()), fflush(stderr);
  if (last == what + where && ++same > 3) return; // 같은 것이 되풀이되면 몇 번만
  if (last != what + where) last = what + where, same = 0;
  if (afterFrame || setup) return;
  const std::wstring to = folder + L"data\\error.txt";
  WIN32_FILE_ATTRIBUTE_DATA a{};
  if (GetFileAttributesExW(to.c_str(), GetFileExInfoStandard, &a) && a.nFileSizeLow > 100000) DeleteFileW(to.c_str());
  SYSTEMTIME t;
  GetLocalTime(&t);
  if (FILE *f = _wfopen(to.c_str(), L"ab")) fprintf(f, "%04d-%02d-%02d %02d:%02d:%02d %s %s |%s\r\n", t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute, t.wSecond, Care::VERSION, what, where.c_str()), fclose(f);
}
static LONG WINAPI fell(EXCEPTION_POINTERS *p) {
  char b[60];
  snprintf(b, sizeof b, "0x%08lx", p->ExceptionRecord->ExceptionCode);
  trail.n = RtlCaptureStackBackTrace(0, 23, trail.at + 1, nullptr) + 1, trail.at[0] = p->ExceptionRecord->ExceptionAddress, slipped(b);
  Web::Store::save();
  if (!afterFrame) MessageBoxW(nullptr, L"SHADOW.net에 문제가 생겨 닫습니다. 다시 열어 주세요.", TITLE, MB_ICONERROR | MB_TOPMOST);
  ExitProcess(3);
}
int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR line, int) {
  wstring said = line ? line : L"";
  while (!said.empty() && said.back() == L' ') said.pop_back(); // 어떤 프로그램은 끝에 빈칸을 붙여 켠다
  if (int code = 0; !said.empty() && !afterFrame) { CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED); if (Setup::silent(said, code)) return code; if (Care::remove(said)) return 0; }
  setup = Setup::here();
  quiet = said == L"/quiet"; // 윈도우와 함께 켜질 때: 창을 띄우지 않고 트레이에 있는다
  const Games::Game *want = said.starts_with(L"/open ") ? Games::of(Disk::narrow(said.substr(6))) : nullptr; // 게임을 직접 켰을 때: 게임 대신 이 앱이 그 게임의 쪽으로 열린다
  if (want) App::playing = want->id;
  wchar_t me[MAX_PATH * 4];
  GetModuleFileNameW(nullptr, me, (DWORD)std::size(me));
  folder = me, folder.resize(folder.find_last_of(L'\\') + 1);
  void *one = nullptr;
  if (!afterFrame && !One::take(one, {setup ? L"SHADOW.net.Setup" : L"SHADOW.net.App", L"SHADOW.net.Window", setup ? SETUP : TITLE}, SHOW, want ? (int)(want - Games::all().data()) + 1 : 0, quiet, [&] { return !setup && Care::start(folder, nullptr, said); })) return 0; // 이미 켜져 있어 그 창을 앞으로 불렀다
  if (afterFrame && (trial = getenv("SHADOWNET_NEWS"))) Care::trial(trial);
  if (!setup && (!afterFrame || trial) && Care::swap(folder, one, said)) return 0;
  SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
  if (!afterFrame && !setup) CreateDirectoryW((folder + L"data").c_str(), nullptr), Care::label(folder);
  Web::slip = slipped, AddVectoredExceptionHandler(1, thrown);
  if (!afterFrame) SetUnhandledExceptionFilter(fell);
  int out = 0;
  try { out = run(); } catch (const std::exception &e) {
    slipped((opened ? string(e.what()) : e.what() + (" [" + Window::card + "]")).c_str());
    const bool paint = strstr(e.what(), "셰이더") || strstr(e.what(), "그래픽 드라이버");
    const bool altered = strstr(e.what(), "원래 것과 다릅니다");
    std::wstring s(MultiByteToWideChar(CP_UTF8, 0, e.what(), -1, nullptr, 0), 0);
    MultiByteToWideChar(CP_UTF8, 0, e.what(), -1, s.data(), (int)s.size());
    if (!afterFrame) MessageBoxW(Window::hwnd, ((altered ? L"SHADOW.net을 열 수 없습니다. 설치 파일을 다시 받아 설치하면 고쳐집니다.\n\n" : opened ? L"SHADOW.net에 문제가 생겨 닫습니다. 다시 열어 주세요.\n\n" : paint ? L"이 컴퓨터의 그래픽 드라이버로는 SHADOW.net을 열지 못했습니다. 그래픽 드라이버를 새로 설치하면 고쳐질 수 있습니다.\n\n" : L"SHADOW.net을 열지 못했습니다. 다시 설치하면 고쳐질 수 있습니다.\n\n") + s).c_str(), TITLE, MB_ICONERROR);
    out = 1;
  }
  if (tray.hWnd) Shell_NotifyIconW(NIM_DELETE, &tray);
  Web::Store::save(), Net::rtcClose(), Web::close();
  if (afresh) { if (!Care::swap(folder, one)) Care::start(folder, one); ExitProcess(0); } // 바꾸지 못했으면 있던 것으로 다시 켠다
  if (one) CloseHandle(one);
  ExitProcess(out); // 남은 것은 윈도우가 거둔다
}
