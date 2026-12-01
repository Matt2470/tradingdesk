---
tags: [tradingdesk, howto]
---
# Daily use
Back to [[00 TradingDesk - Home]]

## The app on your PC
- It starts by itself when Windows starts (`start.vbs`, hidden window) and opens at `http://127.0.0.1:4780`.
- It only listens on your own PC (127.0.0.1). Nobody else can open it.
- Every minute it refreshes live prices; every 15 minutes (one minute after a bar closes) it downloads new bars,
  re-tests the charts with a new finished bar and lets the bots trade. See [[10 Architecture]].

## The three batch files you use
| File | When |
|---|---|
| `github-update.bat` | **After every code change**, first. Publishes the code to GitHub so the cloud runs the same version. |
| `restart.bat` | **After every code change**, second. Restarts the app with the new code. |
| `github-setup.bat` | Only once, to connect a GitHub repository (already done: `Matt2470/tradingdesk`). |

Others: `setup.bat` (first install), `remove-from-startup.bat` (stop starting with Windows).

## When the PC sleeps
GitHub runs the bots every 15 minutes (`.github/workflows/bots.yml`), on its own copy, and publishes the result on the
`bot-data` branch. When the PC wakes up it picks up from there. They take turns with a lease, so a bot is never stepped
twice. GitHub's schedule is unreliable (it runs late or skips hours); see [[30 Audit 2026-12-01]].

## Safety copy
`backups/TradingDesk-backup-2026-12-01.zip` holds the code, settings, the bots' state and your answers as of 1 Dec 2026
06:00. `RESTORE.txt` inside says how to go back. The code is also in Git history on GitHub.

## Checks (for Claude)
`bun run check` = unit tests + smoke run of every screen on synthetic data + docs check. A change is not finished until
it passes.
