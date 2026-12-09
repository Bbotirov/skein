---
name: windows-toolchain
description: Machine reference card for this Windows 11 dev box - where every tool lives and how to detect it fast. Use when checking whether node/pnpm/python/uv/ffmpeg/yt-dlp/jq/ripgrep/7z/pandoc/ImageMagick/sqlite3/adb/docker/playwright/git/gh are installed, resolving their paths, hitting PowerShell-vs-Git-Bash quoting differences, encoding or UTF-8 BOM problems, PATH not refreshing, long paths, spaces or Cyrillic folder names, or when deciding CPU-vs-GPU offload on the RTX 3050. Read before reinstalling any system tool.
metadata:
  short-description: Windows 11 tool paths, quoting traps, RTX 3050 VRAM rule
---

# Windows Toolchain (this machine)

Reference card both CLIs need. This is Windows 11 with **Git Bash** and
**PowerShell**. Node 24, npm, pnpm, Python 3.12 + uv/uvx, ffmpeg/ffprobe +
yt-dlp (WinGet Links), jq, ripgrep, 7-Zip, Pandoc, ImageMagick, sqlite3, adb
(platform-tools), Playwright, Docker CLI, WSL2 Ubuntu 26.04, RTX 3050 laptop.

## 0. Detect a tool fast (never assume it is installed)
Git Bash:
```bash
for t in node npm pnpm python uv uvx ffmpeg ffprobe yt-dlp jq rg 7z pandoc convert \
         magick sqlite3 adb docker git gh; do
  printf '%-9s ' "$t"; command -v "$t" >/dev/null && command -v "$t" || echo "MISSING"
done
node --version; python --version; ffmpeg -version 2>/dev/null | head -1
```
PowerShell equivalent (`Get-Command ffmpeg`), see `references/traps.md`.

## 1. Two shells, different quoting (pick deliberately)
- **Git Bash** = POSIX `sh`. Use `$HOME`, single/double quotes as usual, forward
  slashes. Best for ffmpeg pipelines, curl+jq, git.
- **PowerShell** = its own parser. Use `%env:VAR%`-style (`$env:VAR`), backtick
  for escapes, and `;` chaining. Windows path with spaces needs quoting.
- **cmd.exe** = `%VAR%` and no `~/`. Avoid unless a script targets it.
Rules for bundled scripts: `.sh` files target Git Bash and say so; `.ps1` files
target PowerShell and use `%USERPROFILE%` / `$env:USERPROFILE`, never `~/`.
Exact install paths: `references/paths.md`.

## 2. RTX 3050 GPU rule (HARD, do not violate)
Keep **>=900 MB VRAM free or the Windows desktop compositor crashes** (looks
like a reboot). Therefore:
- Prefer **CPU** for small models / transcription (int8). Only offload to GPU
  when you have confirmed free VRAM.
- Before any GPU run, check:
  ```bash
  nvidia-smi --query-gpu=memory.total,memory.used,memory.free --format=csv
  ```
  Proceed on GPU only if `memory.free` > ~900 MB, else run CPU.
- Never do "full offload" of a big model on this card. Set device limits.

## 3. Python env discipline (upgrade-safety)
- **Do NOT reinstall/upgrade system tools** (node, python, ffmpeg) as an agent.
- Prefer **per-project** virtualenvs: `uv venv` then `uv pip install ...`, or
  one-shot `uvx --from <pkg> <cmd>` / `uv run --with <pkg> <cmd>`.
- Never `pip install` into global Python for a project. Never run a global
  `npm i -g` unless the owner explicitly asks.

## 4. Media + CLI quick facts
- ffmpeg via WinGet Links: `ffmpeg`/`ffprobe` on PATH; `yt-dlp` alongside.
- ImageMagick: command may be `magick` (v7) or `convert`/`magick convert` -
  detect which exists before scripting.
- ripgrep = `rg`; JSON = `jq`; archives = `7z`; docs = `pandoc`; db = `sqlite3`.
- adb lives in platform-tools (often `%LOCALAPPDATA%\Android\Sdk\platform-tools`
  or a standalone folder) - detect, don't assume the path.
- Docker CLI + WSL2 Ubuntu 26.04: for Linux-only tools run through `wsl`.

## 5. Playwright
```bash
npx playwright --version
npx playwright install chromium   # only if browsers are actually missing
```
Browsers are normally preinstalled here - verify first (see data-automation).

## 6. Where artifacts go
Everything lives under `C:\Users\user\Desktop\Agent-Workspace` - NEVER temp,
and nothing gets auto-cleaned. Subfolders by project. Skills/config for both
CLIs are copied from `Desktop\Agent-Workspace\agent-config\skills`.

## 7. Common traps (read before debugging)
Full list in `references/traps.md`: UTF-8 BOM written by PowerShell, PATH not
refreshing in already-open Explorer/terminals, `\\?\` long-path limit, spaces in
paths, and Cyrillic folder names (e.g. `Desktop\Новая папка`) that break naive
quoting. When a command "works then stops working after install" -> new shell /
`PATH` not reloaded.

## Resources
- `references/paths.md` - absolute path table for every tool.
- `references/traps.md` - encoding, PATH, long-path, space/Cyrillic quoting traps.
