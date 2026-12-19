// stdio MCP "computer-use": Windows desktop control through UI Automation (PowerShell + .NET
// UIAutomationClient). Goose 1.62's builtin computercontroller has no desktop tools (only
// docx/pdf/xlsx), so this server is the primary desktop driver. S20-G: only the control tools
// (launch, type, keys, close) show the HUD banner and take the global Esc; list/read/wait do not.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { runStdioMcpServer } from './mcp-stdio.mjs';
import {
  assertScreenshotFile,
  normalizeToolArgs,
  screenshotDirectory,
  screenshotFileName,
  screenshotResource,
} from './computer-use-core.mjs';

const PS_PRELUDE = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms
if (-not ('SkeinWin' -as [type])) {
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Threading;
public static class SkeinWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, int data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out RECT val, int size);
  public static void EnableDpi() { try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { } }
  public static void Chord(byte mod, byte key) {
    keybd_event(mod, 0, 0, UIntPtr.Zero); keybd_event(key, 0, 0, UIntPtr.Zero);
    keybd_event(key, 0, 2, UIntPtr.Zero); keybd_event(mod, 0, 2, UIntPtr.Zero);
  }
  public static long[] WindowBounds(long h) {
    RECT r = new RECT();
    bool ok = false;
    try { ok = DwmGetWindowAttribute(new IntPtr(h), 9, out r, Marshal.SizeOf(typeof(RECT))) == 0; } catch { ok = false; }
    if (!ok) { try { ok = GetWindowRect(new IntPtr(h), out r); } catch { ok = false; } }
    long[] b = new long[4];
    if (!ok) { return b; }
    b[0] = r.Left; b[1] = r.Top; b[2] = r.Right - r.Left; b[3] = r.Bottom - r.Top;
    return b;
  }
  private static void Flags(string button, out uint down, out uint up) {
    down = 0x0002u; up = 0x0004u;
    if (button == "right") { down = 0x0008u; up = 0x0010u; }
    else if (button == "middle") { down = 0x0020u; up = 0x0040u; }
  }
  public static void ClickAt(int x, int y, string button, int count) {
    uint down; uint up; Flags(button, out down, out up);
    SetCursorPos(x, y); Thread.Sleep(50);
    for (int i = 0; i < count; i++) {
      mouse_event(down, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(40);
      mouse_event(up, 0, 0, 0, UIntPtr.Zero);
      if (i + 1 < count) Thread.Sleep(90);
    }
  }
  public static void DragTo(int x1, int y1, int x2, int y2, int steps, string button) {
    uint down; uint up; Flags(button, out down, out up);
    SetCursorPos(x1, y1); Thread.Sleep(80);
    mouse_event(down, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(80);
    for (int i = 1; i <= steps; i++) {
      int nx = x1 + (x2 - x1) * i / steps;
      int ny = y1 + (y2 - y1) * i / steps;
      SetCursorPos(nx, ny); Thread.Sleep(16);
    }
    Thread.Sleep(80);
    mouse_event(up, 0, 0, 0, UIntPtr.Zero);
  }
  public static void ScrollAt(int x, int y, int delta) {
    SetCursorPos(x, y); Thread.Sleep(60);
    int remaining = delta;
    while (remaining != 0) {
      int chunk = Math.Abs(remaining) > 120 ? Math.Sign(remaining) * 120 : remaining;
      mouse_event(0x0800u, 0, 0, chunk, UIntPtr.Zero);
      remaining -= chunk; Thread.Sleep(30);
    }
  }
}
"@
}
try { [SkeinWin]::EnableDpi() } catch { }
$A = [System.Windows.Automation.AutomationElement]
$T = [System.Windows.Automation.TreeScope]
$CT = [System.Windows.Automation.ControlType]

function Out-Json($o) { [Console]::Out.Write((ConvertTo-Json -InputObject $o -Compress -Depth 5)) }
function Get-Win([int64]$h) {
  if (-not [SkeinWin]::IsWindow([IntPtr]$h)) { throw "Window $h no longer exists" }
  $A::FromHandle([IntPtr]$h)
}
function Describe-Win($e) {
  $h = [int64]$e.Current.NativeWindowHandle
  $b = [SkeinWin]::WindowBounds($h)
  [pscustomobject]@{
    hwnd = $h
    title = $e.Current.Name
    pid = $e.Current.ProcessId
    className = $e.Current.ClassName
    bounds = [pscustomobject]@{ x = [int]$b[0]; y = [int]$b[1]; width = [int]$b[2]; height = [int]$b[3] }
  }
}
function Get-TopWindows {
  $cond = [System.Windows.Automation.Condition]::TrueCondition
  @($A::RootElement.FindAll($T::Children, $cond) | Where-Object { $_.Current.NativeWindowHandle -ne 0 -and $_.Current.Name })
}
function Focus-Win([int64]$h) {
  $hw = [IntPtr]$h
  for ($try = 0; $try -lt 3 -and [SkeinWin]::GetForegroundWindow() -ne $hw; $try++) {
    [SkeinWin]::ShowWindow($hw, 9) | Out-Null
    if ($try -gt 0) {
      [SkeinWin]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
      [SkeinWin]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
      Start-Sleep -Milliseconds 40
    }
    $fg = [SkeinWin]::GetForegroundWindow()
    $null = 0; $fgPid = 0
    $fgThread = [SkeinWin]::GetWindowThreadProcessId($fg, [ref]$fgPid)
    $me = [SkeinWin]::GetCurrentThreadId()
    [SkeinWin]::AttachThreadInput($me, $fgThread, $true) | Out-Null
    [SkeinWin]::BringWindowToTop($hw) | Out-Null
    [SkeinWin]::SetForegroundWindow($hw) | Out-Null
    [SkeinWin]::AttachThreadInput($me, $fgThread, $false) | Out-Null
    for ($i = 0; $i -lt 10 -and [SkeinWin]::GetForegroundWindow() -ne $hw; $i++) { Start-Sleep -Milliseconds 50 }
  }
  if ([SkeinWin]::GetForegroundWindow() -ne $hw) { throw "Could not bring window $h to the foreground" }
}
function Get-TextTarget($win) {
  foreach ($type in @($CT::Document, $CT::Edit)) {
    $cond = New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, $type)
    $el = $win.FindFirst($T::Descendants, $cond)
    if ($el) { return $el }
  }
  return $null
}
function Read-ElementText($el) {
  $tp = $null
  if ($el.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$tp)) {
    return $tp.DocumentRange.GetText(200000)
  }
  $vp = $null
  if ($el.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) {
    return $vp.Current.Value
  }
  return $el.Current.Name
}
function Escape-SendKeys([string]$s) {
  ($s.ToCharArray() | ForEach-Object {
    if ('+^%~(){}[]'.Contains([string]$_)) { '{' + $_ + '}' }
    elseif ($_ -eq [char]10) { '{ENTER}' }
    elseif ($_ -eq [char]13) { '' }
    else { [string]$_ }
  }) -join ''
}
`;

// One-shot scripts reach PowerShell through stdin in the console code page, so they stay ASCII-only;
// localized strings travel in the arguments (environment / base64 UTF-8 for the worker).
const DONT_SAVE_NAMES = ["Don't save", 'Don’t save', 'Не сохранять', 'Не сохранять изменения', 'Nicht speichern'];

const SCRIPTS = {
  list_windows: String.raw`
$filter = [string]$P.title_contains
$list = Get-TopWindows | Where-Object { -not $filter -or $_.Current.Name -like "*$filter*" } | ForEach-Object { Describe-Win $_ }
Out-Json @($list)
`,
  launch_app: String.raw`
$before = @{}
foreach ($w in Get-TopWindows) { $before[[int64]$w.Current.NativeWindowHandle] = $true }
$argList = @($P.args | Where-Object { $_ -ne $null })
if ($argList.Count -gt 0) { Start-Process -FilePath $P.command -ArgumentList $argList | Out-Null } else { Start-Process -FilePath $P.command | Out-Null }
$wait = [string]$P.wait_title
$deadline = (Get-Date).AddSeconds([Math]::Max(1, [Math]::Min(60, [int]($P.timeout_s + 0))))
if (-not $P.timeout_s) { $deadline = (Get-Date).AddSeconds(20) }
while ((Get-Date) -lt $deadline) {
  foreach ($w in Get-TopWindows) {
    $h = [int64]$w.Current.NativeWindowHandle
    $match = if ($wait) { $w.Current.Name -like "*$wait*" } else { -not $before.ContainsKey($h) }
    if ($match) { Out-Json (Describe-Win $w); return }
  }
  Start-Sleep -Milliseconds 250
}
throw "No window appeared for '$($P.command)'$(if ($wait) { " with title containing '$wait'" })"
`,
  read_text: String.raw`
$win = Get-Win $P.hwnd
$el = Get-TextTarget $win
if (-not $el) { throw "No text control (Document/Edit) in window $($P.hwnd)" }
Out-Json ([pscustomobject]@{ hwnd = [int64]$P.hwnd; title = $win.Current.Name; text = (Read-ElementText $el) })
`,
  type_text: String.raw`
$win = Get-Win $P.hwnd
Focus-Win $P.hwnd
$el = Get-TextTarget $win
if ($el) { try { $el.SetFocus() } catch {} }
[System.Windows.Forms.SendKeys]::SendWait((Escape-SendKeys ([string]$P.text)))
Start-Sleep -Milliseconds 60
Out-Json ([pscustomobject]@{ hwnd = [int64]$P.hwnd; typed = ([string]$P.text).Length })
`,
  press_keys: String.raw`
Focus-Win $P.hwnd
[System.Windows.Forms.SendKeys]::SendWait([string]$P.keys)
Start-Sleep -Milliseconds 60
Out-Json ([pscustomobject]@{ hwnd = [int64]$P.hwnd; keys = [string]$P.keys })
`,
  close_document: String.raw`
$win = Get-Win $P.hwnd
$expected = [string]$P.title_contains
if (-not $expected) { throw 'title_contains is required: name the document you mean to close' }
if ($win.Current.Name -notlike "*$expected*") {
  throw "The active document of window $($P.hwnd) is not '$expected' (title: '$($win.Current.Name)'); nothing was closed"
}
$procId = $win.Current.ProcessId
$tabCond = New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, $CT::TabItem)
$btnCond = New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, $CT::Button)
$tabs = @($win.FindAll($T::Descendants, $tabCond))
$selected = $null
foreach ($tabItem in $tabs) {
  $sp = $null
  if ($tabItem.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$sp) -and $sp.Current.IsSelected) { $selected = $tabItem; break }
}
Focus-Win $P.hwnd
$closeButton = if ($selected) { $selected.FindFirst($T::Descendants, $btnCond) } else { $null }
$method = 'ctrl+w'
if ($closeButton) {
  $closeButton.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
  $method = 'tab close button'
} else {
  # Virtual-key chord: SendKeys('^w') turns into a Unicode packet under non-Latin layouts.
  [SkeinWin]::Chord(0x11, 0x57)
}
$names = @($P._dontSaveNames)
$answered = $false
$seen = @()
$deadline = (Get-Date).AddSeconds(5)
while ((Get-Date) -lt $deadline -and -not $answered) {
  $roots = @()
  if ([SkeinWin]::IsWindow([IntPtr]$P.hwnd)) { $roots += $A::FromHandle([IntPtr]$P.hwnd) }
  $roots += Get-TopWindows | Where-Object { $_.Current.ProcessId -eq $procId }
  foreach ($r in $roots) {
    foreach ($b in $r.FindAll($T::Descendants, $btnCond)) {
      $seen += $b.Current.Name
      $isDialogSecondary = $b.Current.AutomationId -eq 'SecondaryButton' -and $r.FindFirst($T::Descendants, (New-Object System.Windows.Automation.PropertyCondition($A::AutomationIdProperty, 'PrimaryButton')))
      if (($names -contains $b.Current.Name) -or $isDialogSecondary) {
        $b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
        $answered = $true
        break
      }
    }
    if ($answered) { break }
  }
  if (-not $answered) { Start-Sleep -Milliseconds 200 }
}
Start-Sleep -Milliseconds 400
$open = [SkeinWin]::IsWindow([IntPtr]$P.hwnd)
$tabsAfter = if ($open) { @($A::FromHandle([IntPtr]$P.hwnd).FindAll($T::Descendants, $tabCond)).Count } else { 0 }
$result = [pscustomobject]@{
  hwnd = [int64]$P.hwnd
  closedTab = $(if ($selected) { $selected.Current.Name } else { $null })
  method = $method
  discardedChanges = $answered
  tabsBefore = $tabs.Count
  tabsAfter = $tabsAfter
  windowOpen = $open
}
Out-Json $result
`,
  close_window: String.raw`
$win = Get-Win $P.hwnd
$wp = $win.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern)
$wp.Close()
$deadline = (Get-Date).AddSeconds(5)
while ((Get-Date) -lt $deadline -and [SkeinWin]::IsWindow([IntPtr]$P.hwnd)) { Start-Sleep -Milliseconds 100 }
Out-Json ([pscustomobject]@{ hwnd = [int64]$P.hwnd; windowOpen = [SkeinWin]::IsWindow([IntPtr]$P.hwnd) })
`,
  wait_for_window: String.raw`
$title = [string]$P.title_contains
$deadline = (Get-Date).AddSeconds([Math]::Max(1, [Math]::Min(300, [int]$P.timeout_s)))
while ((Get-Date) -lt $deadline) {
  $w = Get-TopWindows | Where-Object { $_.Current.Name -like "*$title*" } | Select-Object -First 1
  if ($w) { Out-Json (Describe-Win $w); return }
  Start-Sleep -Milliseconds 250
}
throw "No window with title containing '$title' within $($P.timeout_s)s"
`,
  list_monitors: String.raw`
$idx = 0
$list = New-Object System.Collections.ArrayList
foreach ($s in [System.Windows.Forms.Screen]::AllScreens) {
  [void]$list.Add([pscustomobject]@{
    index = $idx
    deviceName = [string]$s.DeviceName
    primary = [bool]$s.Primary
    bounds = [pscustomobject]@{ x = [int]$s.Bounds.X; y = [int]$s.Bounds.Y; width = [int]$s.Bounds.Width; height = [int]$s.Bounds.Height }
    workArea = [pscustomobject]@{ x = [int]$s.WorkingArea.X; y = [int]$s.WorkingArea.Y; width = [int]$s.WorkingArea.Width; height = [int]$s.WorkingArea.Height }
  })
  $idx++
}
Out-Json ([pscustomobject]@{ monitors = @($list); count = $list.Count })
`,
  screen_screenshot: String.raw`
Add-Type -AssemblyName System.Drawing
$screens = @([System.Windows.Forms.Screen]::AllScreens)
if ($screens.Count -eq 0) { throw 'No monitors reported' }
if ([bool]$P.all) {
  $left = ($screens | ForEach-Object { $_.Bounds.Left } | Measure-Object -Minimum).Minimum
  $top = ($screens | ForEach-Object { $_.Bounds.Top } | Measure-Object -Minimum).Minimum
  $right = ($screens | ForEach-Object { $_.Bounds.Right } | Measure-Object -Maximum).Maximum
  $bottom = ($screens | ForEach-Object { $_.Bounds.Bottom } | Measure-Object -Maximum).Maximum
  $rx = [int]$left; $ry = [int]$top; $rw = [int]($right - $left); $rh = [int]($bottom - $top)
  $label = 'all'
} elseif ($null -ne $P.monitor) {
  $mon = [int]$P.monitor
  if ($mon -lt 0 -or $mon -ge $screens.Count) { throw "Monitor index $mon is out of range (0..$($screens.Count - 1))" }
  $s = $screens[$mon]
  $rx = [int]$s.Bounds.X; $ry = [int]$s.Bounds.Y; $rw = [int]$s.Bounds.Width; $rh = [int]$s.Bounds.Height
  $label = "monitor $mon"
} else {
  $s = [System.Windows.Forms.Screen]::PrimaryScreen
  $rx = [int]$s.Bounds.X; $ry = [int]$s.Bounds.Y; $rw = [int]$s.Bounds.Width; $rh = [int]$s.Bounds.Height
  $label = 'primary'
}
if ($rw -lt 1 -or $rh -lt 1) { throw 'Screen area is empty' }
$outFile = [string]$P._out_file
$bmp = New-Object System.Drawing.Bitmap $rw, $rh
try {
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  try { $g.CopyFromScreen($rx, $ry, 0, 0, (New-Object System.Drawing.Size $rw, $rh)) } finally { $g.Dispose() }
  $bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)
} catch {
  $bmp.Dispose()
  throw ("Screen capture failed (is the desktop locked?): " + $_.Exception.Message)
}
$bmp.Dispose()
Out-Json ([pscustomobject]@{ kind = 'screen_screenshot'; label = $label; width = $rw; height = $rh; bounds = [pscustomobject]@{ x = $rx; y = $ry; width = $rw; height = $rh }; monitors = $screens.Count; path = $outFile })
`,
  window_screenshot: String.raw`
Add-Type -AssemblyName System.Drawing
if ($null -ne $P.hwnd) {
  $win = Get-Win ([int64]$P.hwnd)
} else {
  $filter = [string]$P.title_contains
  $win = Get-TopWindows | Where-Object { $_.Current.Name -like "*$filter*" } | Select-Object -First 1
  if (-not $win) { throw "No visible window with title containing '$filter'" }
}
$h = [int64]$win.Current.NativeWindowHandle
$b = [SkeinWin]::WindowBounds($h)
$rx = [int]$b[0]; $ry = [int]$b[1]; $rw = [int]$b[2]; $rh = [int]$b[3]
if ($rw -lt 2 -or $rh -lt 2) { throw "Window $h has no visible area (minimized or hidden)" }
$outFile = [string]$P._out_file
$bmp = New-Object System.Drawing.Bitmap $rw, $rh
try {
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  try { $g.CopyFromScreen($rx, $ry, 0, 0, (New-Object System.Drawing.Size $rw, $rh)) } finally { $g.Dispose() }
  $bmp.Save($outFile, [System.Drawing.Imaging.ImageFormat]::Png)
} catch {
  $bmp.Dispose()
  throw ("Window capture failed (is the desktop locked or the window covered?): " + $_.Exception.Message)
}
$bmp.Dispose()
Out-Json ([pscustomobject]@{ kind = 'window_screenshot'; hwnd = $h; title = [string]$win.Current.Name; pid = [int]$win.Current.ProcessId; width = $rw; height = $rh; bounds = [pscustomobject]@{ x = $rx; y = $ry; width = $rw; height = $rh }; path = $outFile })
`,
  click_at: String.raw`
[SkeinWin]::ClickAt([int]$P.x, [int]$P.y, [string]$P.button, 1)
Start-Sleep -Milliseconds 80
Out-Json ([pscustomobject]@{ action = 'click_at'; x = [int]$P.x; y = [int]$P.y; button = [string]$P.button })
`,
  double_click_at: String.raw`
[SkeinWin]::ClickAt([int]$P.x, [int]$P.y, [string]$P.button, 2)
Start-Sleep -Milliseconds 80
Out-Json ([pscustomobject]@{ action = 'double_click_at'; x = [int]$P.x; y = [int]$P.y; button = [string]$P.button; clicks = 2 })
`,
  drag: String.raw`
[SkeinWin]::DragTo([int]$P.x1, [int]$P.y1, [int]$P.x2, [int]$P.y2, [int]$P.steps, [string]$P.button)
Start-Sleep -Milliseconds 80
Out-Json ([pscustomobject]@{ action = 'drag'; from = @([int]$P.x1, [int]$P.y1); to = @([int]$P.x2, [int]$P.y2); button = [string]$P.button; steps = [int]$P.steps })
`,
  scroll_at: String.raw`
[SkeinWin]::ScrollAt([int]$P.x, [int]$P.y, [int]$P.delta)
Start-Sleep -Milliseconds 80
Out-Json ([pscustomobject]@{ action = 'scroll_at'; x = [int]$P.x; y = [int]$P.y; delta = [int]$P.delta })
`,
};

const SCREENSHOT_TOOLS = new Set(['screen_screenshot', 'window_screenshot']);

// One-shot mode (SKEIN_UIA_WORKER=0): a fresh PowerShell per call, as before S20. Kept for
// comparison runs and as a fallback when the worker cannot start.
function runPowerShellOnce(tool, args, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '-'],
      {
        env: { ...process.env, SKEIN_UIA_ARGS: JSON.stringify({ ...(args ?? {}), _dontSaveNames: DONT_SAVE_NAMES }) },
        windowsHide: true,
      },
    );
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    const onAbort = () => {
      child.kill();
      reject(new Error('Cancelled'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    child.on('error', reject);
    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) return;
      if (code === 0) resolve(out.trim() || '{}');
      else reject(new Error((err.match(/^(?!At line|\+ |    \+).+$/m)?.[0] ?? err).trim() || `PowerShell exited with ${code}`));
    });
    child.stdin.end(`${PS_PRELUDE}\n$P = $env:SKEIN_UIA_ARGS | ConvertFrom-Json\n${SCRIPTS[tool]}\n`);
  });
}

// S20-H: a persistent UIA worker. One powershell.exe loads the assemblies and Add-Type once,
// then serves JSON requests line by line; calls are queued (UI Automation is not re-entrant).
// Cancel or timeout kills the worker; the next call starts a new one.
const RESPONSE_MARK = '@@SKEIN@@';
const READY_MARK = '@@SKEIN-READY@@';
const WORKER_START_TIMEOUT_MS = 20000;

function workerScript() {
  const fns = Object.entries(SCRIPTS)
    .map(([name, body]) => `function Invoke-SkeinTool_${name}($P) {\n${body}\n}`)
    .join('\n');
  return `${PS_PRELUDE}
function Out-Json($o) { $global:__skeinOut = (ConvertTo-Json -InputObject $o -Compress -Depth 5) }
${fns}
[Console]::Out.WriteLine('${READY_MARK}')
[Console]::Out.Flush()
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  if (-not $line.Trim()) { continue }
  $req = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line)) | ConvertFrom-Json
  $global:__skeinOut = $null
  try {
    & ('Invoke-SkeinTool_' + $req.tool) $req.args | Out-Null
    $resp = [pscustomobject]@{ id = $req.id; ok = $true; result = $global:__skeinOut }
  } catch {
    $resp = [pscustomobject]@{ id = $req.id; ok = $false; error = $_.Exception.Message }
  }
  [Console]::Out.WriteLine('${RESPONSE_MARK}' + (ConvertTo-Json -InputObject $resp -Compress -Depth 3))
  [Console]::Out.Flush()
}
`;
}

/** How long one call may run before the worker is killed. */
function toolTimeoutMs(tool, args) {
  const secs = (v, def, max) => Math.max(1, Math.min(max, Number(v) || def));
  if (tool === 'wait_for_window') return (secs(args?.timeout_s, 1, 300) + 10) * 1000;
  if (tool === 'launch_app') return (secs(args?.timeout_s, 20, 60) + 10) * 1000;
  return 30000;
}

class UiaWorker {
  constructor() {
    this.child = null;
    this.ready = null;
    this.queue = [];
    this.current = null;
    this.buf = '';
    this.stderr = '';
    this.seq = 0;
    this.starts = 0;
  }

  start() {
    if (this.ready) return this.ready;
    this.starts += 1;
    const boot =
      "$ErrorActionPreference='Stop';$b=[Console]::In.ReadLine();" +
      '. ([scriptblock]::Create([System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b))))';
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(boot, 'utf16le').toString('base64')],
      { windowsHide: true },
    );
    this.child = child;
    this.buf = '';
    this.stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => (this.stderr = (this.stderr + d).slice(-4000)));
    this.ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.kill();
        reject(new Error(`UIA worker did not start in ${WORKER_START_TIMEOUT_MS / 1000}s`));
      }, WORKER_START_TIMEOUT_MS);
      child.stdout.on('data', (d) => {
        this.buf += d;
        let nl;
        while ((nl = this.buf.indexOf('\n')) >= 0) {
          const line = this.buf.slice(0, nl).trim();
          this.buf = this.buf.slice(nl + 1);
          if (line === READY_MARK) {
            clearTimeout(timer);
            resolve();
          } else if (line.startsWith(RESPONSE_MARK)) this.onResponse(line.slice(RESPONSE_MARK.length));
        }
      });
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on('exit', (code) => {
        clearTimeout(timer);
        if (this.child !== child) return;
        this.child = null;
        this.ready = null;
        const why = this.stderr.match(/^(?!At line|\+ |    \+).+$/m)?.[0]?.trim() || `UIA worker exited with ${code}`;
        reject(new Error(why));
        if (this.current) this.finish(this.current, new Error(why));
      });
    });
    child.stdin.write(`${Buffer.from(workerScript(), 'utf8').toString('base64')}\n`);
    return this.ready;
  }

  kill() {
    const child = this.child;
    this.child = null;
    this.ready = null;
    if (child && child.exitCode === null) child.kill();
  }

  call(tool, args, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new Error('Cancelled'));
      const job = { id: ++this.seq, tool, args: { ...(args ?? {}), _dontSaveNames: DONT_SAVE_NAMES }, resolve, reject, signal, timer: null };
      job.onAbort = () => {
        if (this.current === job) {
          this.kill();
          this.finish(job, new Error('Cancelled'));
        } else {
          this.queue = this.queue.filter((j) => j !== job);
          reject(new Error('Cancelled'));
        }
      };
      signal?.addEventListener('abort', job.onAbort, { once: true });
      this.queue.push(job);
      this.pump();
    });
  }

  async pump() {
    if (this.current || this.queue.length === 0) return;
    const job = this.queue.shift();
    this.current = job;
    try {
      await this.start();
    } catch (err) {
      this.finish(job, err);
      return;
    }
    if (this.current !== job) return;
    const ms = toolTimeoutMs(job.tool, job.args);
    job.timer = setTimeout(() => {
      this.kill();
      this.finish(job, new Error(`${job.tool} timed out after ${Math.round(ms / 1000)}s`));
    }, ms);
    const payload = Buffer.from(JSON.stringify({ id: job.id, tool: job.tool, args: job.args }), 'utf8').toString('base64');
    this.child.stdin.write(`${payload}\n`);
  }

  onResponse(json) {
    let resp;
    try {
      resp = JSON.parse(json);
    } catch {
      return;
    }
    const job = this.current;
    if (!job || resp.id !== job.id) return;
    if (resp.ok) this.finish(job, null, typeof resp.result === 'string' && resp.result.trim() ? resp.result.trim() : '{}');
    else this.finish(job, new Error(String(resp.error || 'UIA call failed')));
  }

  finish(job, err, result) {
    if (job.done) return;
    job.done = true;
    clearTimeout(job.timer);
    job.signal?.removeEventListener('abort', job.onAbort);
    if (this.current === job) this.current = null;
    if (err) job.reject(err);
    else job.resolve(result);
    this.pump();
  }
}

const useWorker = process.env.SKEIN_UIA_WORKER !== '0';
const worker = new UiaWorker();
process.on('exit', () => worker.kill());

function runPowerShell(tool, args, signal) {
  if (process.platform !== 'win32') return Promise.reject(new Error('computer-use desktop tools are available on Windows only'));
  return useWorker ? worker.call(tool, args, signal) : runPowerShellOnce(tool, args, signal);
}

const hwnd = { type: 'number', description: 'Window handle (hwnd) from list_windows / launch_app.' };

const TOOLS = [
  {
    name: 'list_windows',
    description: 'List visible top-level desktop windows (hwnd, title, pid, class).',
    inputSchema: {
      type: 'object',
      properties: { title_contains: { type: 'string', description: 'Optional title filter.' } },
    },
  },
  {
    name: 'launch_app',
    description:
      'Start a desktop application and wait for its window. Returns hwnd, title and pid of the window.',
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Executable, e.g. notepad.exe' },
        args: { type: 'array', items: { type: 'string' }, description: 'Command-line arguments.' },
        wait_title: { type: 'string', description: 'Wait for a window whose title contains this text.' },
        timeout_s: { type: 'number', description: 'Seconds to wait for the window (default 20).' },
      },
      required: ['command'],
    },
  },
  {
    name: 'read_text',
    description: 'Read the text of the main document/edit control of a window via UI Automation.',
    inputSchema: { type: 'object', properties: { hwnd }, required: ['hwnd'] },
  },
  {
    name: 'type_text',
    description: 'Bring a window to the front, focus its text control and type text as keystrokes.',
    inputSchema: {
      type: 'object',
      properties: { hwnd, text: { type: 'string', description: 'Text to type.' } },
      required: ['hwnd', 'text'],
    },
  },
  {
    name: 'press_keys',
    description: 'Bring a window to the front and send keys in SendKeys syntax (e.g. "^s", "{ENTER}").',
    inputSchema: {
      type: 'object',
      properties: { hwnd, keys: { type: 'string', description: 'SendKeys sequence.' } },
      required: ['hwnd', 'keys'],
    },
  },
  {
    name: 'close_document',
    description:
      'Close the active tab/document of a window (Ctrl+W) and answer a save prompt with "Don\'t save" (unsaved changes are discarded). ' +
      'Refuses unless the window title contains title_contains, so only the intended document is closed. Other tabs are left alone.',
    inputSchema: {
      type: 'object',
      properties: {
        hwnd,
        title_contains: { type: 'string', description: 'Text the window title must contain (the document name).' },
      },
      required: ['hwnd', 'title_contains'],
    },
  },
  {
    name: 'close_window',
    description: 'Close a window through UI Automation (WindowPattern.Close).',
    inputSchema: { type: 'object', properties: { hwnd }, required: ['hwnd'] },
  },
  {
    name: 'wait_for_window',
    description: 'Wait until a top-level window whose title contains the given text appears.',
    inputSchema: {
      type: 'object',
      properties: {
        title_contains: { type: 'string' },
        timeout_s: { type: 'number', description: 'Seconds to wait (1–300).' },
      },
      required: ['title_contains', 'timeout_s'],
    },
  },
  {
    name: 'list_monitors',
    description: 'List connected monitors with index, device name, primary flag, bounds and work area in physical pixels.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'screen_screenshot',
    description:
      'Capture the primary monitor, one monitor by index, or the whole virtual desktop (all: true). Returns the PNG as a resource link plus its saved path.',
    inputSchema: {
      type: 'object',
      properties: {
        monitor: { type: 'number', description: 'Monitor index from list_monitors (default: primary monitor).' },
        all: { type: 'boolean', description: 'Capture the whole virtual desktop across all monitors.' },
      },
    },
  },
  {
    name: 'window_screenshot',
    description: 'Capture one top-level window by hwnd or by a title fragment. Returns the PNG as a resource link plus its saved path.',
    inputSchema: {
      type: 'object',
      properties: {
        hwnd,
        title_contains: { type: 'string', description: 'Case-insensitive title fragment (first matching window).' },
      },
    },
  },
  {
    name: 'click_at',
    description: 'Move the cursor to screen coordinates (x, y) and click with the left (default), right or middle button.',
    inputSchema: {
      type: 'object',
      properties: {
        x: { type: 'number', description: 'Screen X in physical pixels.' },
        y: { type: 'number', description: 'Screen Y in physical pixels.' },
        button: { type: 'string', enum: ['left', 'right', 'middle'] },
      },
      required: ['x', 'y'],
    },
  },
  {
    name: 'double_click_at',
    description: 'Move the cursor to screen coordinates (x, y) and double-click.',
    inputSchema: {
      type: 'object',
      properties: {
        x: { type: 'number', description: 'Screen X in physical pixels.' },
        y: { type: 'number', description: 'Screen Y in physical pixels.' },
        button: { type: 'string', enum: ['left', 'right', 'middle'] },
      },
      required: ['x', 'y'],
    },
  },
  {
    name: 'drag',
    description: 'Press the mouse button at (x1, y1), drag to (x2, y2) and release.',
    inputSchema: {
      type: 'object',
      properties: {
        x1: { type: 'number' },
        y1: { type: 'number' },
        x2: { type: 'number' },
        y2: { type: 'number' },
        button: { type: 'string', enum: ['left', 'right', 'middle'] },
        steps: { type: 'number', description: 'Intermediate move steps (2–60, default 12).' },
      },
      required: ['x1', 'y1', 'x2', 'y2'],
    },
  },
  {
    name: 'scroll_at',
    description: 'Move the cursor to (x, y) and turn the mouse wheel by delta (120 = one notch up, -120 = down).',
    inputSchema: {
      type: 'object',
      properties: {
        x: { type: 'number' },
        y: { type: 'number' },
        delta: { type: 'number', description: 'Wheel delta; multiples of 120 are one notch each.' },
      },
      required: ['x', 'y', 'delta'],
    },
  },
];

async function callTool(tool, args, signal) {
  const normalized = normalizeToolArgs(tool, args);
  if (!SCREENSHOT_TOOLS.has(tool)) return runPowerShell(tool, normalized, signal);
  const dir = screenshotDirectory();
  fs.mkdirSync(dir, { recursive: true });
  const outFile = path.join(dir, screenshotFileName(tool));
  const raw = await runPowerShell(tool, { ...normalized, _out_file: outFile }, signal);
  let meta = {};
  try {
    meta = JSON.parse(raw);
  } catch {
    meta = { kind: tool };
  }
  assertScreenshotFile(outFile);
  return screenshotResource({ ...meta, path: outFile }, outFile);
}

runStdioMcpServer({
  name: 'computer-use',
  tools: TOOLS,
  handlers: Object.fromEntries(
    TOOLS.map((t) => [t.name, (args, { signal }) => callTool(t.name, args, signal)]),
  ),
});
