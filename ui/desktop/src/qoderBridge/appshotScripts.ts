// Own AppShot helper scripts (no third-party code): a hidden PowerShell process with a low-level
// keyboard hook (WH_KEYBOARD_LL) that reports the double-tap of the selected modifier to the
// loopback endpoint with a per-run token, and a one-shot foreground-window probe (DPI aware Win32).

export const APPSHOT_HELPER_PS1 = String.raw`param(
  [Parameter(Mandatory = $true)][int]$Port,
  [Parameter(Mandatory = $true)][string]$Token,
  [Parameter(Mandatory = $true)][string]$Modifier
)
$ErrorActionPreference = 'Stop'
$code = @'
using System;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class SkeinAppShotHook {
  private delegate IntPtr HookProc(int nCode, IntPtr wParam, IntPtr lParam);
  [StructLayout(LayoutKind.Sequential)] private struct KBDLLHOOKSTRUCT { public uint vkCode; public uint scanCode; public uint flags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] private struct MSG { public IntPtr hwnd; public uint message; public UIntPtr wParam; public IntPtr lParam; public uint time; public int ptX; public int ptY; }

  [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr SetWindowsHookEx(int idHook, HookProc lpfn, IntPtr hMod, uint dwThreadId);
  [DllImport("user32.dll")] private static extern bool UnhookWindowsHookEx(IntPtr hhk);
  [DllImport("user32.dll")] private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] private static extern int GetMessage(out MSG lpMsg, IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax);
  [DllImport("user32.dll")] private static extern bool TranslateMessage(ref MSG lpMsg);
  [DllImport("user32.dll")] private static extern IntPtr DispatchMessage(ref MSG lpMsg);
  [DllImport("kernel32.dll")] private static extern IntPtr GetModuleHandle(string lpModuleName);

  private const int WH_KEYBOARD_LL = 13;
  private const int WM_KEYDOWN = 0x0100;
  private const int WM_KEYUP = 0x0101;
  private const int WM_SYSKEYDOWN = 0x0104;
  private const int WM_SYSKEYUP = 0x0105;
  private const long TapMaxHoldMs = 400;
  private const long GapMs = 250;

  private static HookProc proc;
  private static int port;
  private static string token;
  private static string modifier = "";
  private static int state = 0; // 0 idle, 1 down, 2 armed, 3 secondDown
  private static long downAt = 0;
  private static long armedUpAt = 0;

  private static bool IsTarget(uint vk) {
    if (modifier == "shiftShift") return vk == 0x10 || vk == 0xA0 || vk == 0xA1;
    if (modifier == "ctrlCtrl") return vk == 0x11 || vk == 0xA2 || vk == 0xA3;
    if (modifier == "altAlt") return vk == 0x12 || vk == 0xA4 || vk == 0xA5;
    return false;
  }
  private static bool IsAnyModifier(uint vk) {
    return vk == 0x10 || vk == 0xA0 || vk == 0xA1 || vk == 0x11 || vk == 0xA2 || vk == 0xA3 || vk == 0x12 || vk == 0xA4 || vk == 0xA5;
  }

  private static void Reset() { state = 0; downAt = 0; armedUpAt = 0; }
  // .NET Framework (Windows PowerShell 5.1) has no 64-bit tick counter; unsigned int subtraction stays wrap-safe.
  private static long Now() { return (long)(uint)Environment.TickCount; }
  private static long Elapsed(long from, long to) { return (long)((uint)to - (uint)from); }

  private static bool Handle(uint vk, bool down, long now) {
    if (!IsAnyModifier(vk)) return false;
    if (!IsTarget(vk)) { Reset(); return false; }
    if (down) {
      if (state == 2 && Elapsed(armedUpAt, now) <= GapMs) { state = 3; downAt = now; }
      else { state = 1; downAt = now; }
      return false;
    }
    if (state == 3) {
      long held = Elapsed(downAt, now);
      Reset();
      return held >= 0 && held <= TapMaxHoldMs;
    }
    if (state == 1) {
      long held = Elapsed(downAt, now);
      if (held >= 0 && held <= TapMaxHoldMs) { state = 2; armedUpAt = now; }
      else Reset();
      return false;
    }
    Reset();
    return false;
  }

  private static void PostTrigger() {
    try {
      HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/appshot-trigger");
      req.Method = "POST";
      req.Timeout = 2000;
      req.ReadWriteTimeout = 2000;
      req.ContentType = "application/json";
      req.Headers.Add("X-Skein-Token", token);
      byte[] body = Encoding.UTF8.GetBytes("{\"modifier\":\"" + modifier + "\"}");
      using (var s = req.GetRequestStream()) { s.Write(body, 0, body.Length); }
      using (var resp = (HttpWebResponse)req.GetResponse()) { }
    } catch { }
  }

  private static IntPtr Callback(int nCode, IntPtr wParam, IntPtr lParam) {
    try {
      if (nCode >= 0) {
        KBDLLHOOKSTRUCT info = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
        int msg = wParam.ToInt32();
        bool down = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
        bool up = msg == WM_KEYUP || msg == WM_SYSKEYUP;
        if ((down || up) && (info.flags & 0x10) == 0) {
          if (Handle(info.vkCode, down, Now())) {
            ThreadPool.QueueUserWorkItem(delegate { PostTrigger(); });
          }
        }
      }
    } catch { }
    return CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
  }

  public static void Run(int p, string t, string m) {
    port = p; token = t; modifier = m;
    if (m != "shiftShift" && m != "ctrlCtrl" && m != "altAlt") return;
    Reset();
    proc = Callback;
    IntPtr hook = SetWindowsHookEx(WH_KEYBOARD_LL, proc, GetModuleHandle(null), 0);
    if (hook == IntPtr.Zero) { Environment.ExitCode = 2; return; }
    try {
      MSG msg;
      while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) {
        TranslateMessage(ref msg);
        DispatchMessage(ref msg);
      }
    } finally {
      UnhookWindowsHookEx(hook);
    }
  }
}
'@
Add-Type -TypeDefinition $code -Language CSharp
[SkeinAppShotHook]::Run($Port, $Token, $Modifier)
`;

export const APPSHOT_FOREGROUND_PS1 = String.raw`param(
  [Parameter(Mandatory = $true)][int]$SelfPid,
  [string]$SelfHwnds = ''
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$code = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public static class SkeinAppShotForeground {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] private static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int idx);
  [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")] private static extern int DwmGetRect(IntPtr hwnd, int attr, out RECT val, int size);
  [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")] private static extern int DwmGetInt(IntPtr hwnd, int attr, out int val, int size);

  private static string Esc(string s) {
    if (s == null) return "";
    var sb = new StringBuilder();
    foreach (char c in s) {
      if (c == '\\') sb.Append("\\\\");
      else if (c == '"') sb.Append("\\\"");
      else if (c == '\n') sb.Append("\\n");
      else if (c == '\r') sb.Append("\\r");
      else if (c == '\t') sb.Append("\\t");
      else if (c < ' ') sb.Append(' ');
      else sb.Append(c);
    }
    return sb.ToString();
  }
  private static string TitleOf(IntPtr h) { var sb = new StringBuilder(512); GetWindowText(h, sb, 512); return sb.ToString().Trim(); }
  private static string ClassOf(IntPtr h) { var sb = new StringBuilder(256); GetClassName(h, sb, 256); return sb.ToString(); }
  private static string ProcessOf(uint pid) { try { return Process.GetProcessById((int)pid).ProcessName; } catch { return ""; } }
  private static bool Cloaked(IntPtr h) { int v = 0; try { if (DwmGetInt(h, 14, out v, 4) != 0) return false; } catch { return false; } return v != 0; }
  private static RECT RectOf(IntPtr h) {
    RECT r;
    try { if (DwmGetRect(h, 9, out r, Marshal.SizeOf(typeof(RECT))) == 0) return r; } catch { }
    GetWindowRect(h, out r);
    return r;
  }
  private static bool Self(IntPtr h, uint pid, int selfPid, HashSet<long> selfHwnds) {
    return (int)pid == selfPid || selfHwnds.Contains(h.ToInt64());
  }
  private static string Describe(IntPtr h, uint pid, RECT r, string title, string cls, bool self, bool fallback) {
    return "{\"ok\":true"
      + ",\"hwnd\":" + h.ToInt64()
      + ",\"pid\":" + pid
      + ",\"title\":\"" + Esc(title) + "\""
      + ",\"className\":\"" + Esc(cls) + "\""
      + ",\"processName\":\"" + Esc(ProcessOf(pid)) + "\""
      + ",\"rect\":{\"x\":" + r.Left + ",\"y\":" + r.Top + ",\"width\":" + (r.Right - r.Left) + ",\"height\":" + (r.Bottom - r.Top) + "}"
      + ",\"self\":" + (self ? "true" : "false")
      + ",\"fallbackUsed\":" + (fallback ? "true" : "false")
      + "}";
  }

  public static string Run(int selfPid, string selfHwndsCsv) {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
    var selfHwnds = new HashSet<long>();
    if (!string.IsNullOrEmpty(selfHwndsCsv)) {
      foreach (string part in selfHwndsCsv.Split(',')) {
        long v;
        if (long.TryParse(part.Trim(), out v)) selfHwnds.Add(v);
      }
    }
    IntPtr fg = GetForegroundWindow();
    if (fg == IntPtr.Zero) return "{\"ok\":false,\"error\":\"No foreground window\"}";
    uint pid; GetWindowThreadProcessId(fg, out pid);
    string title = TitleOf(fg);
    string cls = ClassOf(fg);
    RECT rect = RectOf(fg);
    bool isSelf = Self(fg, pid, selfPid, selfHwnds);
    if (!isSelf) {
      if (rect.Right - rect.Left < 2 || rect.Bottom - rect.Top < 2) return "{\"ok\":false,\"error\":\"Foreground window has no visible area\"}";
      return Describe(fg, pid, rect, title, cls, false, false);
    }
    // Skein itself is in front: use the top-most foreign window in z-order (the last other window used).
    IntPtr best = IntPtr.Zero; uint bestPid = 0; string bestTitle = ""; string bestCls = ""; RECT bestRect = new RECT();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (h == IntPtr.Zero || h == fg) return true;
      if (!IsWindowVisible(h) || IsIconic(h) || Cloaked(h)) return true;
      uint p; GetWindowThreadProcessId(h, out p);
      if (Self(h, p, selfPid, selfHwnds)) return true;
      string t = TitleOf(h);
      if (t.Length == 0) return true;
      string c = ClassOf(h);
      if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd") return true;
      long ex = GetWindowLongPtr(h, -20).ToInt64();
      if ((ex & 0x80L) != 0) return true; // WS_EX_TOOLWINDOW
      RECT r = RectOf(h);
      if (r.Right - r.Left < 80 || r.Bottom - r.Top < 60) return true;
      best = h; bestPid = p; bestTitle = t; bestCls = c; bestRect = r;
      return false;
    }, IntPtr.Zero);
    if (best == IntPtr.Zero) return "{\"ok\":false,\"error\":\"No other visible window to capture\"}";
    return Describe(best, bestPid, bestRect, bestTitle, bestCls, false, true);
  }
}
'@
Add-Type -TypeDefinition $code -Language CSharp
[Console]::Out.Write([SkeinAppShotForeground]::Run($SelfPid, $SelfHwnds))
`;
