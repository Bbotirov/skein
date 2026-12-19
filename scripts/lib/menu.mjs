// Steady clicks in popup menus for E2E runs (S19-E, extended after the S19 regression).
//
// Why: after a long or busy turn the chat re-renders and a `.menu-popup` item can move or be
// replaced between Playwright's "visible and stable" wait and the click ("element is not stable",
// "element was detached from the DOM"). Each attempt opens the menu, waits for the open popup,
// lets it settle, clicks with a long timeout and checks the effect; between attempts menus are
// closed with a click on an empty spot of the chat, not Escape (Escape also reaches the composer
// and the running-turn handlers).

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function closeMenus(page) {
  if ((await page.locator('.menu-popup').count()) === 0) return;
  const box = await page.locator('main').first().boundingBox();
  if (box) await page.mouse.click(box.x + 3, box.y + box.height / 2);
  const end = Date.now() + 3000;
  while (Date.now() < end && (await page.locator('.menu-popup').count()) > 0) await sleep(100);
}

/**
 * Runs `open` (opens the menu), clicks `item()` (a locator factory: it is re-resolved each attempt)
 * and waits for `done()` to return true. Throws the last error after `attempts`.
 */
export async function clickMenuItem(page, { open, item, done, label = 'menu item', attempts = 5, log = () => undefined }) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await closeMenus(page);
      await open();
      await page.locator('.menu-popup').first().waitFor({ state: 'visible', timeout: 5000 });
      const target = item();
      await target.waitFor({ state: 'visible', timeout: 5000 });
      await sleep(150);
      await target.click({ timeout: 10000 });
      if (done) {
        const end = Date.now() + 5000;
        let ok = false;
        while (Date.now() < end && !(ok = await done())) await sleep(100);
        if (!ok) throw new Error(`${label}: click had no effect`);
      }
      if (attempt > 1) log(`${label} succeeded on attempt ${attempt}`);
      return;
    } catch (err) {
      if (attempt >= attempts) throw err;
      log(`${label} attempt ${attempt} failed (${String(err?.message ?? err).split('\n')[0]}), retrying`);
      await sleep(1000);
    }
  }
}

/** New Task, then pick the mock model in the composer's model menu; checks the button shows it. */
export async function startNewMockTaskSteady(page, { model = 'e2e-mock-model', log } = {}) {
  const sidebarNewTask = page.locator('aside button', { hasText: 'New Task' }).filter({ has: page.locator('.sidebar-nav-label') });
  if ((await sidebarNewTask.count()) > 0) await sidebarNewTask.first().click();
  else await page.locator('.left-rail-new').first().click();
  await page.locator('[data-testid="new-task-drop-zone"]').waitFor({ state: 'visible', timeout: 5000 });
  const btn = page.locator('[data-testid="new-task-drop-zone"] [data-testid="composer-model-btn"]');
  const button = (await btn.count()) > 0 ? btn : page.locator('[data-testid="composer-model-btn"]').first();
  await clickMenuItem(page, {
    label: 'model menu',
    log,
    open: () => button.click({ timeout: 10000 }),
    item: () => page.locator('.menu-popup button.menu-item').filter({ hasText: model }).first(),
    done: async () => (await button.innerText()).includes(model),
  });
  await closeMenus(page);
}
