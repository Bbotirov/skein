# Iframes

- The connector works with the top frame. `connector_read_tab` reads the main document, and actions target
  elements visible in that document.
- Same-origin child frames can be included in a snapshot so their fields and buttons get refs. Treat a ref from
  an iframe like any other: click it, then verify with a fresh snapshot.
- Cross-origin iframes (payment widgets, embedded sign-in, captcha) are a separate document the extension cannot
  script. If the control you need lives there, stop and ask the user to complete that part in the browser.
- Never try to bypass a cross-origin frame by navigating directly to its URL; session cookies and form state may
  not transfer, and payment or login steps belong to the user.
- If a page is mostly an iframe shell, take a screenshot to see what is actually rendered and explain the limit
  to the user. `connector_list_tabs` will not show frames as tabs.
