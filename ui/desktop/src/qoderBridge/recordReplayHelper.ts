// Own Record & Replay Windows helper (no third-party code): low-level keyboard + mouse hooks in a hidden
// PowerShell process (WH_KEYBOARD_LL / WH_MOUSE_LL), batches raw input events and posts them to the
// loopback endpoint with a per-run token. UIA focused element + foreground window travel with each batch.
// Shares the hook approach of the AppShot helper (appshotScripts.ts); synthetic (injected) input is ignored.

export const RECORD_HELPER_PS1 = String.raw`param(
  [Parameter(Mandatory = $true)][int]$Port,
  [Parameter(Mandatory = $true)][string]$Token
)
$ErrorActionPreference = 'Stop'
$code = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class SkeinRecordHook {
  private delegate IntPtr HookProc(int nCode, IntPtr wParam, IntPtr lParam);
  [StructLayout(LayoutKind.Sequential)] private struct KBDLLHOOKSTRUCT { public uint vkCode; public uint scanCode; public uint flags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] private struct MSLLHOOKSTRUCT { public int ptX; public int ptY; public uint mouseData; public uint flags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] private struct POINT { public int X; public int Y; }
  [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr SetWindowsHookEx(int idHook, HookProc lpfn, IntPtr hMod, uint dwThreadId);
  [DllImport("user32.dll")] private static extern bool UnhookWindowsHookEx(IntPtr hhk);
  [DllImport("user32.dll")] private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);
  [DllImport("kernel32.dll")] private static extern IntPtr GetModuleHandle(string lpModuleName);
  [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int vKey);
  [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);

  private const int WH_KEYBOARD_LL = 13;
  private const int WH_MOUSE_LL = 14;
  private static HookProc kbdProc;
  private static HookProc mouseProc;
  private static IntPtr kbdHook = IntPtr.Zero;
  private static IntPtr mouseHook = IntPtr.Zero;
  private static readonly Queue<string> queue = new Queue<string>();
  private static readonly object gate = new object();
  private static bool leftDown = false;
  private static int downX = 0, downY = 0;
  private static bool dragged = false;

  private static bool Down(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }
  private static string B(bool v) { return v ? "true" : "false"; }
  private static void Push(string s) { lock (gate) { if (queue.Count < 4000) queue.Enqueue(s); } }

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

  private static IntPtr KbdCallback(int nCode, IntPtr wParam, IntPtr lParam) {
    try {
      if (nCode >= 0) {
        KBDLLHOOKSTRUCT info = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
        if ((info.flags & 0x10) == 0) {
          int msg = wParam.ToInt32();
          bool down = msg == 0x0100 || msg == 0x0104;
          bool up = msg == 0x0101 || msg == 0x0105;
          if (down || up) {
            bool ctrl = Down(0x11) || Down(0xA2) || Down(0xA3);
            bool alt = Down(0x12) || Down(0xA4) || Down(0xA5);
            bool shift = Down(0x10) || Down(0xA0) || Down(0xA1);
            bool win = Down(0x5B) || Down(0x5C);
            Push("{\"type\":\"key\",\"vk\":" + info.vkCode + ",\"down\":" + B(down) + ",\"ctrl\":" + B(ctrl) + ",\"alt\":" + B(alt) + ",\"shift\":" + B(shift) + ",\"win\":" + B(win) + "}");
          }
        }
      }
    } catch { }
    return CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
  }

  private static IntPtr MouseCallback(int nCode, IntPtr wParam, IntPtr lParam) {
    try {
      if (nCode >= 0) {
        MSLLHOOKSTRUCT info = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
        if ((info.flags & 0x02) == 0) {
          int msg = wParam.ToInt32();
          if (msg == 0x0201) {
            leftDown = true; dragged = false; downX = info.ptX; downY = info.ptY;
          } else if (msg == 0x0200) {
            if (leftDown && (Math.Abs(info.ptX - downX) + Math.Abs(info.ptY - downY)) > 8) dragged = true;
          } else if (msg == 0x0202) {
            if (leftDown) {
              if (dragged) {
                Push("{\"type\":\"mouse\",\"action\":\"drag\",\"button\":\"left\",\"x1\":" + downX + ",\"y1\":" + downY + ",\"x2\":" + info.ptX + ",\"y2\":" + info.ptY + "}");
              } else {
                Push("{\"type\":\"mouse\",\"action\":\"click\",\"button\":\"left\",\"x\":" + info.ptX + ",\"y\":" + info.ptY + "}");
              }
            }
            leftDown = false; dragged = false;
          } else if (msg == 0x0204) {
            Push("{\"type\":\"mouse\",\"action\":\"click\",\"button\":\"right\",\"x\":" + info.ptX + ",\"y\":" + info.ptY + "}");
          }
        }
      }
    } catch { }
    return CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
  }

  public static bool Start() {
    kbdProc = KbdCallback;
    mouseProc = MouseCallback;
    IntPtr mod = GetModuleHandle(null);
    kbdHook = SetWindowsHookEx(WH_KEYBOARD_LL, kbdProc, mod, 0);
    mouseHook = SetWindowsHookEx(WH_MOUSE_LL, mouseProc, mod, 0);
    return kbdHook != IntPtr.Zero && mouseHook != IntPtr.Zero;
  }

  public static string Drain() {
    var sb = new StringBuilder();
    lock (gate) {
      while (queue.Count > 0) {
        if (sb.Length > 0) sb.Append(',');
        sb.Append(queue.Dequeue());
      }
    }
    return sb.ToString();
  }

  public static string WindowInfo() {
    try {
      IntPtr h = GetForegroundWindow();
      if (h == IntPtr.Zero) return "{\"title\":\"\",\"processName\":\"\",\"hwnd\":0}";
      uint pid; GetWindowThreadProcessId(h, out pid);
      var sb = new StringBuilder(512); GetWindowText(h, sb, 512);
      string proc = "";
      try { proc = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch { }
      return "{\"title\":\"" + Esc(sb.ToString()) + "\",\"processName\":\"" + Esc(proc) + "\",\"hwnd\":" + h.ToInt64() + "}";
    } catch { return "{\"title\":\"\",\"processName\":\"\",\"hwnd\":0}"; }
  }
}
'@
Add-Type -TypeDefinition $code -Language CSharp
Add-Type -AssemblyName System.Windows.Forms, UIAutomationClient, UIAutomationTypes
if (-not [SkeinRecordHook]::Start()) { throw 'Could not install low-level input hooks' }
$endpoint = "http://127.0.0.1:$Port/helper/events"

function Get-FocusedElement {
  try {
    $el = [System.Windows.Automation.AutomationElement]::FocusedElement
    if ($el) {
      $name = [string]$el.Current.Name
      $role = [string]$el.Current.ControlType.ProgrammaticName
      if ($name) { return ($name.Substring(0, [Math]::Min(160, $name.Length))) }
      if ($role) { return $role }
    }
  } catch { }
  return ''
}

function Post-Batch($body) {
  try {
    $req = [System.Net.HttpWebRequest]::Create($endpoint)
    $req.Method = 'POST'
    $req.Timeout = 1500
    $req.ReadWriteTimeout = 1500
    $req.ContentType = 'application/json'
    $req.Headers.Add('X-Skein-Token', $Token)
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($body)
    $stream = $req.GetRequestStream()
    $stream.Write($bytes, 0, $bytes.Length)
    $stream.Close()
    $resp = $req.GetResponse()
    $resp.Close()
  } catch { }
}

while ($true) {
  [System.Windows.Forms.Application]::DoEvents()
  Start-Sleep -Milliseconds 120
  $raw = [SkeinRecordHook]::Drain()
  $win = [SkeinRecordHook]::WindowInfo()
  if ($raw -or $true) {
    $focus = Get-FocusedElement
    $body = '{"events":[' + $raw + '],"window":' + $win + ',"focusedElement":"' + ($focus -replace '\\', '\\\\' -replace '"', '\"') + '"}'
    Post-Batch $body
  }
}
`;
