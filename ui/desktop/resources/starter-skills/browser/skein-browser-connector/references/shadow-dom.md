# Shadow DOM and web components

- Many modern sites (design systems, embedded checkouts, video players) render controls inside shadow roots.
  A snapshot may show the host element but not the buttons inside it.
- The connector walks open shadow roots and nested frames when it can, and can target elements found there by
  the refs it returns. Use refs from the latest snapshot rather than guessing a CSS selector that stops at the
  shadow boundary.
- Closed shadow roots are invisible to page scripts and to the connector. If a control is missing from the
  snapshot, do not assume it is absent — take a screenshot and tell the user it sits in a closed component.
- Custom elements often update asynchronously. After clicking inside a component, wait a moment and take a new
  snapshot before concluding nothing happened.
- Do not inject scripts or rely on browser internals; the extension exposes only the page snapshot and the
  standard click/type/select/scroll actions.
