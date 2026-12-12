// S24-J: window.confirm was replaced by the in-app confirm dialog (role=dialog, confirm-ok / confirm-cancel).
// clickAndConfirm clicks the trigger, waits for the dialog, accepts it and returns the dialog's text, so the
// suites that used page.once('dialog') keep asserting the same message.
export async function clickAndConfirm(page, trigger, { timeoutMs = 5000, accept = true } = {}) {
  await trigger.click();
  const ok = page.locator('[data-testid="confirm-ok"]');
  await ok.waitFor({ state: 'visible', timeout: timeoutMs });
  const dialog = page.locator('[role="dialog"][aria-modal="true"]').filter({ has: ok }).last();
  const text = (await dialog.innerText().catch(() => '')) || '';
  await page.locator(accept ? '[data-testid="confirm-ok"]' : '[data-testid="confirm-cancel"]').click();
  await ok.waitFor({ state: 'detached', timeout: timeoutMs }).catch(() => undefined);
  return text;
}
