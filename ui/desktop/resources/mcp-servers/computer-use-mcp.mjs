// stdio MCP "computer-use": Windows desktop control through UI Automation (PowerShell + .NET
// UIAutomationClient). Goose 1.62's builtin computercontroller has no desktop tools (only
// docx/pdf/xlsx), so this server is the primary desktop driver. S20-G: only the control tools
// (launch, type, keys, close) show the HUD banner and take the global Esc; list/read/wait do not.
import { spawn } from 'node:child_process';
import { runStdioMcpServer } from './mcp-stdio.mjs';

const PS_PRELUDE = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms
if (-not ('SkeinWin' -as [type])) {
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class SkeinWin {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  public static void Chord(byte mod, byte key) {
    keybd_event(mod, 0, 0, UIntPtr.Zero); keybd_event(key, 0, 0, UIntPtr.Zero);
    keybd_event(key, 0, 2, UIntPtr.Zero); keybd_event(mod, 0, 2, UIntPtr.Zero);
  }
}
"@
}
$A = [System.Windows.Automation.AutomationElement]
$T = [System.Windows.Automation.TreeScope]
$CT = [System.Windows.Automation.ControlType]
$P = $env:SKEIN_UIA_ARGS | ConvertFrom-Json

function Out-Json($o) { [Console]::Out.Write((ConvertTo-Json -InputObject $o -Compress -Depth 5)) }
function Get-Win([int64]$h) {
  if (-not [SkeinWin]::IsWindow([IntPtr]$h)) { throw "Window $h no longer exists" }
  $A::FromHandle([IntPtr]$h)
}
function Describe-Win($e) {
  [pscustomobject]@{
    hwnd = [int64]$e.Current.NativeWindowHandle
    title = $e.Current.Name
    pid = $e.Current.ProcessId
    className = $e.Current.ClassName
  }
}
function Get-TopWindows {
  $cond = [System.Windows.Automation.Condition]::TrueCondition
  @($A::RootElement.FindAll($T::Children, $cond) | Where-Object { $_.Current.NativeWindowHandle -ne 0 -and $_.Current.Name })
}
function Focus-Win([int64]$h) {
  $hw = [IntPtr]$h
  [SkeinWin]::ShowWindow($hw, 9) | Out-Null
  $fg = [SkeinWin]::GetForegroundWindow()
  $null = 0; $fgPid = 0
  $fgThread = [SkeinWin]::GetWindowThreadProcessId($fg, [ref]$fgPid)
  $me = [SkeinWin]::GetCurrentThreadId()
  [SkeinWin]::AttachThreadInput($me, $fgThread, $true) | Out-Null
  [SkeinWin]::SetForegroundWindow($hw) | Out-Null
  [SkeinWin]::AttachThreadInput($me, $fgThread, $false) | Out-Null
  for ($i = 0; $i -lt 20 -and [SkeinWin]::GetForegroundWindow() -ne $hw; $i++) { Start-Sleep -Milliseconds 50 }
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

// Scripts reach PowerShell through stdin in the console code page, so they stay ASCII-only;
// localized strings travel in SKEIN_UIA_ARGS (environment, UTF-16).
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
if ($argList.Count -gt 0) { Start-Process -FilePath $P.command -ArgumentList $argList | Out-Null }
else { Start-Process -FilePath $P.command | Out-Null }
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
Start-Sleep -Milliseconds 200
Out-Json ([pscustomobject]@{ hwnd = [int64]$P.hwnd; typed = ([string]$P.text).Length })
`,
  press_keys: String.raw`
Focus-Win $P.hwnd
[System.Windows.Forms.SendKeys]::SendWait([string]$P.keys)
Start-Sleep -Milliseconds 200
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
};

function runPowerShell(tool, args, signal) {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') {
      reject(new Error('computer-use desktop tools are available on Windows only'));
      return;
    }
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
    child.stdin.end(`${PS_PRELUDE}\n${SCRIPTS[tool]}\n`);
  });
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
];

runStdioMcpServer({
  name: 'computer-use',
  tools: TOOLS,
  handlers: Object.fromEntries(
    TOOLS.map((t) => [t.name, (args, { signal }) => runPowerShell(t.name, args, signal)]),
  ),
});
