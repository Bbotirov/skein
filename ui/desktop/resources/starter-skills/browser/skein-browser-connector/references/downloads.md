# Downloads, uploads and file pickers

- A click on a download link is a normal navigation/click as far as the connector sees it. Chrome saves the file
  to the user's Downloads folder; the connector cannot list downloads or follow their progress. Tell the user to
  check Chrome's downloads shelf.
- File inputs open the operating system's file picker, which the extension cannot see or fill from the page.
  Ask the user to choose the file themselves, then continue with the page after the picker closes.
- Never try to type a local path into a file input. It will not work and may submit the wrong data.
- If a link opens a new window or popup, it may not be part of the current scope. Call `connector_list_tabs` to
  find the new tab, then read it before continuing.
- After a download or upload starts, capture the page state with `connector_snapshot` or `connector_screenshot`
  so the user can confirm the result.
