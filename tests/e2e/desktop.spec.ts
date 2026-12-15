import { expect, test } from '@playwright/test';

// Each test gets a fresh browser context, so storage starts empty.
test.beforeEach(async ({ page }) => {
  await page.goto('/?noboot');
  await settle(page);
});

/** Waits for window-open animations: a window is clipped (and not hit-testable) while it draws in. */
async function settle(page: import('@playwright/test').Page) {
  await page.locator('.win').first().waitFor();
  // Only the desktop sweep and window draw-in; the terminal cursor blinks forever.
  await page.evaluate(() => Promise.all([...document.querySelectorAll('.win, .os-arrive')].flatMap((w) => w.getAnimations()).map((a) => a.finished)));
}

/** Writes storage from a same-origin page that does not run the OS, so no unload handler can overwrite it. */
async function seedStorage(page: import('@playwright/test').Page, key: string, value: string) {
  await page.route('**/__blank', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>blank</title>' }));
  await page.goto('/__blank');
  await page.evaluate(([k, v]) => localStorage.setItem(k!, v!), [key, value]);
  await page.goto('/?noboot');
}

test('first link opens the terminal, session monitor and kernel log', async ({ page }) => {
  await expect(page.locator('[data-app="terminal"]')).toBeVisible();
  await expect(page.locator('.sysbar')).toContainText(/OQC-[A-Z]{2}-\d{3}-\d{2}/);
  await expect(page.locator('[data-app="sysstat"]')).toBeVisible();
  await expect(page.locator('[data-app="klog"]')).toBeVisible();
  await expect(page.locator('.klog-line', { hasText: 'ORRERY/K 7.3.1-q4' })).toHaveCount(1);
});

test('windows drag, persist across reload, and keep the same operator', async ({ page }) => {
  const operator = await page.locator('.sess-opr').textContent();
  const win = page.locator('[data-app="sysstat"]');
  const title = win.locator('.win-title');
  const before = await win.boundingBox();
  const t = await title.boundingBox();
  if (!before || !t) throw new Error('no geometry');
  await page.mouse.move(t.x + 60, t.y + 10);
  await page.mouse.down();
  await page.mouse.move(t.x + 160, t.y + 70, { steps: 8 });
  await page.mouse.up();
  const after = await win.boundingBox();
  expect(Math.round(after!.x - before.x)).toBe(100);
  expect(Math.round(after!.y - before.y)).toBe(60);

  await page.waitForTimeout(1300); // NVRAM debounce
  await page.reload();
  await settle(page);
  const restored = await page.locator('[data-app="sysstat"]').boundingBox();
  expect(Math.round(restored!.x)).toBe(Math.round(after!.x));
  expect(await page.locator('.sess-opr').textContent()).toBe(operator);
  await expect(page.locator('.taskbar')).toContainText('SES 002');
});

test('resize respects the minimum size', async ({ page }) => {
  const win = page.locator('[data-app="sysstat"]');
  const handle = win.locator('.rs-se');
  const h = await handle.boundingBox();
  await page.mouse.move(h!.x + 4, h!.y + 4);
  await page.mouse.down();
  await page.mouse.move(h!.x - 800, h!.y - 800, { steps: 6 });
  await page.mouse.up();
  const box = await win.boundingBox();
  expect(Math.round(box!.width)).toBe(360);
  expect(Math.round(box!.height)).toBe(320);
});

test('keyboard: run menu launches an app, Alt+W closes it', async ({ page }) => {
  await page.keyboard.press('Alt+KeyR');
  await expect(page.locator('.launcher')).toBeVisible();
  await page.locator('.launcher-item', { hasText: 'Config' }).click();
  await settle(page);
  await expect(page.locator('[data-app="config"]')).toBeVisible();
  await page.keyboard.press('Alt+KeyW');
  await expect(page.locator('[data-app="config"]')).toHaveCount(0);
});

test('snapping to the left edge fills the left half', async ({ page }) => {
  const area = await page.locator('.desk-area').boundingBox();
  const t = await page.locator('[data-app="sysstat"] .win-title').boundingBox();
  await page.mouse.move(t!.x + 40, t!.y + 10);
  await page.mouse.down();
  await page.mouse.move(area!.x + 1, t!.y + 200, { steps: 10 });
  await expect(page.locator('.snap-preview')).toBeVisible();
  await page.mouse.up();
  const box = await page.locator('[data-app="sysstat"]').boundingBox();
  expect(Math.round(box!.x)).toBe(Math.round(area!.x));
  expect(Math.round(box!.width)).toBe(Math.floor(area!.width / 2));
});

test('a corrupted record is recovered and reported in-fiction', async ({ page }) => {
  await seedStorage(page, 'orrery.nvram', '{"v":1,"data":{"operator":"OQC-KV-417-');
  await expect(page.locator('.klog-line.crit')).toContainText('record damaged');
  await expect(page.locator('.sysbar')).toContainText(/OQC-/);
  const backups = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('orrery.nvram.damaged.')));
  expect(backups).toHaveLength(1);
});

test('no network requests beyond the app’s own assets', async ({ page }) => {
  const foreign: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('http://localhost:4173') && !r.url().startsWith('data:')) foreign.push(r.url());
  });
  await page.reload();
  await page.waitForTimeout(1500);
  expect(foreign).toEqual([]);
});
