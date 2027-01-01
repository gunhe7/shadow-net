# The real SHADOW.net.exe draws its own title bar, so the client area must fill the window from the very first frame.
#   powershell -ExecutionPolicy Bypass -File native/test/frame.ps1 <test folder> [release folder]
# Each case runs at the same time in its own folder, on a hidden desktop. The names of the mutex, window class and registry key
# are swapped for test names of the same length, so it never meets the copy this computer uses. The address of the version lists is
# swapped for a closed port of this computer, so nothing is read from the internet. ASCII only.
param([Parameter(Mandatory)]$to, $from, $case = 'all')
$ErrorActionPreference = 'Stop'
$here = Split-Path $MyInvocation.MyCommand.Path
if (-not $from) { $o = "$here\..\out.txt"; $from = $(if (Test-Path $o) { [IO.File]::ReadAllText($o).Trim() } else { "$here\..\build" }) + '\release' }
$kept = '{"app-window":"{\"big\":%,\"x\":176,\"y\":104,\"w\":1384,\"h\":889}"}'
$cases = [ordered]@{ first = @('', ''); kept = @('', $kept.Replace('%', 'false')); big = @('', $kept.Replace('%', 'true')); quiet = @('/quiet', ''); setup = @('', '') }
if ($case -eq 'all') {
  $all = foreach ($k in $cases.Keys) { $i = New-Object Diagnostics.ProcessStartInfo 'powershell', "-NoProfile -ExecutionPolicy Bypass -File `"$($MyInvocation.MyCommand.Path)`" `"$to`" `"$from`" $k"; $i.UseShellExecute = $false; $i.RedirectStandardOutput = $true; $i.CreateNoWindow = $true; [Diagnostics.Process]::Start($i) }
  $bad = 0; foreach ($p in $all) { $p.StandardOutput.ReadToEnd().TrimEnd(); $p.WaitForExit(); if ($p.ExitCode) { $bad++ } }
  if ($bad) { "BAD $bad"; exit 1 } else { 'ALL OK'; exit 0 }
}
Add-Type -TypeDefinition @'
using System; using System.Diagnostics; using System.Text; using System.Threading; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class Frame {
  public struct R { public int l, t, r, b; } public struct P { public int x, y; } public delegate bool E(IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct SI { public int cb; public string a, desk, title; public int x, y, w, h, cx, cy, fill, flags; public short show, n; public IntPtr r2, i, o, e; }
  public struct PI { public IntPtr p, t; public int pid, tid; }
  [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateDesktopW(string n, IntPtr a, IntPtr b, int f, uint access, IntPtr s);
  [DllImport("user32", SetLastError = true)] static extern bool SetThreadDesktop(IntPtr d);
  [DllImport("user32")] static extern bool EnumDesktopWindows(IntPtr d, E e, IntPtr l);
  [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcessW(string app, StringBuilder line, IntPtr a, IntPtr b, bool inherit, uint flags, IntPtr env, string cwd, ref SI si, out PI pi);
  [DllImport("user32")] static extern bool GetWindowRect(IntPtr w, out R r);
  [DllImport("user32")] static extern bool GetClientRect(IntPtr w, out R r);
  [DllImport("user32")] static extern bool ClientToScreen(IntPtr w, ref P p);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32")] static extern bool IsZoomed(IntPtr w);
  [DllImport("user32")] static extern bool ShowWindow(IntPtr w, int n);
  [DllImport("user32")] static extern bool SetWindowPos(IntPtr w, IntPtr a, int x, int y, int cx, int cy, uint f);
  [DllImport("user32")] static extern int GetSystemMetricsForDpi(int i, uint d);
  [DllImport("user32")] static extern uint GetDpiForWindow(IntPtr w);
  [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint p);
  [DllImport("user32")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr w, StringBuilder s, int n);
  public static int Swap(byte[] b, string from, string to, bool wide) {
    byte[] f = wide ? Encoding.Unicode.GetBytes(from + "\0") : Encoding.ASCII.GetBytes(from), t = wide ? Encoding.Unicode.GetBytes(to + "\0") : Encoding.ASCII.GetBytes(to); int n = 0; if (f.Length != t.Length) return -1;
    for (int i = 0; i + f.Length <= b.Length; i++) { if (b[i] != f[0] || b[i + 2] != f[2]) continue; int k = 0; while (k < f.Length && b[i + k] == f[k]) k++; if (k == f.Length) { Array.Copy(t, 0, b, i, t.Length); n++; i += k - 1; } }
    return n;
  }
  static int bad; static List<string> o = new List<string>();
  static void Fail(string s) { bad++; o.Add("BAD  " + s); }
  static void Look(IntPtr w, string when, bool big) {
    R a, b; P q = new P(); GetWindowRect(w, out a); GetClientRect(w, out b); ClientToScreen(w, ref q);
    uint d = GetDpiForWindow(w); int e = big ? GetSystemMetricsForDpi(32, d) + GetSystemMetricsForDpi(92, d) : 0;
    bool ok = IsZoomed(w) == big && q.x - a.l == e && q.y - a.t == e && b.r == a.r - a.l - 2 * e && b.b == a.b - a.t - 2 * e; if (!ok) bad++;
    o.Add(string.Format("{0} {1}: window {2}x{3}, inside {4}x{5} from +{6},+{7}", ok ? "OK  " : "BAD ", when, a.r - a.l, a.b - a.t, b.r, b.b, q.x - a.l, q.y - a.t));
  }
  static IntPtr desk; static string name, dir; static List<int> mine = new List<int>();
  static int Start(string exe, string args) {
    var si = new SI(); si.cb = Marshal.SizeOf(typeof(SI)); si.desk = "winsta0\\" + name; PI pi;
    if (!CreateProcessW(exe, new StringBuilder("\"" + exe + "\" " + args), IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, dir, ref si, out pi)) { Fail("start " + Marshal.GetLastWin32Error()); return 0; }
    mine.Add(pi.pid); return pi.pid;
  }
  static IntPtr Find(string cls, int ms) {
    IntPtr w = IntPtr.Zero;
    for (var t = Stopwatch.StartNew(); t.ElapsedMilliseconds < ms && w == IntPtr.Zero; Thread.Sleep(5)) EnumDesktopWindows(desk, (x, l) => { var c = new StringBuilder(99); GetClassNameW(x, c, 99); if (c.ToString() == cls && IsWindowVisible(x)) w = x; return true; }, IntPtr.Zero);
    return w;
  }
  static void Go(string exe, string args, string cls, string what) {
    name = "SHADOW.net.Frame." + Process.GetCurrentProcess().Id; desk = CreateDesktopW(name, IntPtr.Zero, IntPtr.Zero, 0, 0x1FF, IntPtr.Zero);
    if (desk == IntPtr.Zero || !SetThreadDesktop(desk)) { Fail("hidden desktop " + Marshal.GetLastWin32Error()); return; }
    SetThreadDpiAwarenessContext((IntPtr)(-4));
    int id = Start(exe, args); if (id == 0) return;
    if (what == "quiet") { if (Find(cls, 2500) != IntPtr.Zero) Fail("the quiet one showed a window"); Start(exe, ""); }
    IntPtr w = Find(cls, 12000);
    if (w == IntPtr.Zero) { var p = Process.GetProcesses(); bool on = false; foreach (var x in p) on |= x.Id == id; Fail("no window, still running " + on); return; }
    uint who; GetWindowThreadProcessId(w, out who); if (who != id) Fail("the window belongs to another one");
    bool big = what == "big";
    Look(w, "just shown", big); Thread.Sleep(2000); Look(w, "2s later", big);
    ShowWindow(w, 6); Thread.Sleep(400); ShowWindow(w, 9); Thread.Sleep(400); Look(w, "minimized and back", big);
    if (what == "setup") return;
    if (!big) { ShowWindow(w, 3); Thread.Sleep(400); Look(w, "maximized", true); }
    ShowWindow(w, 9); Thread.Sleep(400); Look(w, "not maximized", false);
    SetWindowPos(w, IntPtr.Zero, 60, 60, 1300, 800, 4 | 16); Thread.Sleep(300); Look(w, "another size", false);
  }
  public static int Run(string exe, string args, string folder, string cls, string what, out string said) {
    dir = folder; var t = new Thread(() => { try { Go(exe, args, cls, what); } catch (Exception x) { Fail(x.Message); } }); t.Start(); t.Join();
    if (!o.Exists(s => s.StartsWith("OK"))) Fail("nothing measured");
    foreach (int id in mine) try { var p = Process.GetProcessById(id); p.Kill(); p.WaitForExit(5000); } catch (Exception) { }
    said = string.Join("\r\n", o); return bad;
  }
}
'@
$k = [array]::IndexOf(@($cases.Keys), $case); $dir = "$to\frame-$case"; $exe = "$dir\SHADOW.net.exe"; $setup = $case -eq 'setup'
if (Test-Path $dir) { Remove-Item $dir -Recurse -Force -Confirm:$false }
New-Item -ItemType Directory "$dir\data" | Out-Null; if (-not $setup) { Copy-Item "$from\shadow.pak" $dir }
if ($cases[$case][1]) { [IO.File]::WriteAllText("$dir\data\save.json", $cases[$case][1]) }
$all = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\'; $mine = "Software\SHADOW.net.Test\frame$k".PadRight($all.Length - 1, 'x') + '\'; $class = "SHADOW.net.Framt$k"
$b = [IO.File]::ReadAllBytes("$from\$(if ($setup) { 'SHADOW.net-Setup.exe' } else { 'SHADOW.net.exe' })")
$n = @(@('SHADOW.net.App', "SHADOW.net.Fr$k"), @('SHADOW.net.Setup', "SHADOW.net.Frms$k"), @('SHADOW.net.Window', $class), @("${all}SHADOW.net", "${mine}SHADOW.net"), @($all, $mine) | ForEach-Object { [Frame]::Swap($b, $_[0], $_[1], $true) }) + [Frame]::Swap($b, 'https://gunhe7.github.io/', 'https://127.0.0.1:9/none/', $false)
"-- $case"; if (@($n | Where-Object { $_ -lt 1 }).Count -or $n.Count -ne 6) { "BAD  names $($n -join ',')"; exit 1 }
[IO.File]::WriteAllBytes($exe, $b); $said = ''; $bad = [Frame]::Run($exe, $cases[$case][0], $dir, $class, $case, [ref]$said); $said
if (Test-Path "$dir\data\error.txt") { $bad++; 'BAD  error.txt'; Get-Content "$dir\data\error.txt" -Encoding utf8 -Tail 4 }
Remove-Item "HKCU:\$($mine.TrimEnd('\'))" -Recurse -Force -Confirm:$false -ErrorAction SilentlyContinue
exit [int]($bad -gt 0)
