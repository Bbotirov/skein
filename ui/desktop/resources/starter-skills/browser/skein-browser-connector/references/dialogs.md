# Dialogs, permissions and confirmations

- **Site permission.** The first read or action on an origin opens a panel dialog: Allow once, Always allow, Read
  only or Deny. `Always allow` is saved in the allowlist and shown under Settings → Allowed sites. A denied or
  read-only origin returns an error; report it and stop instead of retrying.
- **Action confirmation.** Submit-like controls, password fields, sensitive navigation, clipboard writes and
  custom scripts open a second confirmation with the exact action and origin. Wait for the result; `cancelled by
  the user` means nothing happened.
- **JavaScript dialogs.** `alert`, `confirm` and `prompt` block page scripts. A snapshot or click may appear to
  hang while one is open; ask the user to accept or dismiss it in the browser, then re-read the page.
- **Login walls and consent.** Do not type passwords or accept account/consent prompts on the user's behalf. Stop
  and tell the user which page and control need their attention.
- Modal dialogs belong to the top page; content behind them can stay in the snapshot but clicks may not land.
  Verify with a fresh snapshot after the dialog closes.
