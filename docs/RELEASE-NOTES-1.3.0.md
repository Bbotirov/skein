# Skein 1.3.0 for Windows x64

## Browser Companion

- Resume a conversation after reopening the sidebar. Search saved conversations by text. The active conversation can supply up to 60 messages within a 24,000-character context budget.
- In standalone mode, **Settings → Privacy → Remember previous chats** can share excerpts from up to three other local conversations with your selected provider. This is off by default. Changing providers does not clear those conversations.
- Search the web using Chrome’s configured search engine. Site search is still available for searching within a specific page. If a search engine requests verification, complete it in Chrome.
- Review recent actions in the log. The extension records tool start and finish events without raw tool arguments.
- Browser actions now check the selected tab and its URL before using page context.

## Permissions

Chrome may ask you to approve the new **debugger** permission. Skein uses it for trusted keyboard and mouse input in full-access mode. Chrome can display a debugging notification.

**Allow all sites without asking** still keeps sensitive-action prompts. A separate **Full browser access** switch removes those prompts too, including for forms, passwords and payment actions. Leave it off unless you intend to grant that access.

## Desktop

- Improved recovery after renderer crashes, task retries, subagent previews and panel size persistence.
- Improved Git Bash path handling on Windows and shell discovery for hooks.
- Added support for more document formats and reduced rendering work for large file previews.

## Update

Use the setup executable for an installed copy or the portable ZIP for a separate folder. Verify the download against SHA256SUMS.txt. The Windows binaries are not code-signed.

If you load the extension unpacked, update its files in the same folder and reload Skein on chrome://extensions. Do not remove the extension first, as that can erase local chats. Open the Skein sidebar settings to check the new controls.
