// Shared E2E step: add a model through the Add model dialog (Base URL + API key → Connect → pick → Save).
// The key is typed into the password field like a user would; callers must never print it.

/** Picks a model from the list the endpoint returned. Prefer an explicit id, then small/fast-looking ones. */
export function pickLiveModel(ids, preferred = process.env.SKEIN_LIVE_MODEL) {
  if (preferred && ids.includes(preferred)) return preferred;
  const patterns = [/nemotron.*(lightning|nano|flash)/i, /(lightning|flash|nano|mini)/i];
  for (const re of patterns) {
    const hit = ids.find((id) => re.test(id) && !/(embed|rerank|guard|vision|vl\b|ocr|parse|safety|reward|retriev)/i.test(id));
    if (hit) return hit;
  }
  return ids[0];
}

export async function openSettingsModels(page) {
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.locator('button[aria-label="Profile & Settings"]').click();
  await page.locator('.menu-popup button', { hasText: 'Settings' }).click();
  await page.locator('[data-testid="settings-nav-models"]').click();
  await page.locator('[data-testid="settings-page-models"]').waitFor({ state: 'visible', timeout: 5000 });
}

/**
 * Opens Add model (from the composer when no model exists yet, otherwise via the store), fills it,
 * connects, picks a model and saves. Returns { modelId, models, providerId }.
 */
export async function addModelViaUi(page, { baseUrl, apiKey, pick = pickLiveModel, manualModelId, thinking = false } = {}) {
  const composerAdd = page.locator('[data-testid="composer-add-model"]');
  if (await composerAdd.isVisible().catch(() => false)) {
    await composerAdd.click();
  } else {
    await openSettingsModels(page);
    await page.locator('[data-testid="settings-add-model"]').click();
  }
  const modal = page.locator('[data-testid="add-model-modal"]');
  await modal.waitFor({ state: 'visible', timeout: 5000 });
  await modal.locator('[data-testid="add-model-base-url"]').fill(baseUrl);
  await modal.locator('[data-testid="add-model-api-key"]').fill(apiKey);
  const keyType = await modal.locator('[data-testid="add-model-api-key"]').getAttribute('type');
  if (keyType !== 'password') throw new Error(`API key field must be masked, got type=${keyType}`);
  await modal.locator('[data-testid="add-model-connect"]').click();
  const status = modal.locator('[data-testid="add-model-status"]');
  await status.waitFor({ state: 'visible', timeout: 20000 });

  const list = modal.locator('[data-testid="add-model-list"]');
  const manual = modal.locator('[data-testid="add-model-model-id"]');
  await Promise.race([
    list.waitFor({ state: 'visible', timeout: 20000 }),
    manual.waitFor({ state: 'visible', timeout: 20000 }),
  ]).catch(async () => {
    throw new Error(`Connect failed: ${await status.innerText()}`);
  });

  let models = [];
  let modelId;
  if (await list.isVisible()) {
    models = await list.locator('[data-testid="add-model-option"]').allInnerTexts();
    models = models.map((s) => s.trim()).filter(Boolean);
    modelId = pick(models);
    await list.locator('[data-testid="add-model-option"]', { hasText: modelId }).first().click();
  } else {
    modelId = manualModelId;
    if (!modelId) throw new Error('Endpoint has no model list and no manualModelId was given');
    await manual.fill(modelId);
  }
  if (thinking) {
    const box = modal.locator('[data-testid="add-model-reasoning"]');
    if (!(await box.isChecked().catch(() => false))) await box.check();
  }
  await modal.locator('[data-testid="add-model-save"]').click();
  await modal.waitFor({ state: 'hidden', timeout: 20000 });
  const providerId = await page.evaluate(async (mid) => {
    const res = await window.qoder.models.list();
    return res.providers.find((p) => p.models.includes(mid))?.id ?? null;
  }, modelId);
  return { modelId, models, providerId };
}
