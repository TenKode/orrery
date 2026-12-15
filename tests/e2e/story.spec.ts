import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function settle(page: Page) {
  await page.locator('.win').first().waitFor();
  // Only the desktop sweep and window draw-in; the terminal cursor blinks forever.
  await page.evaluate(() => Promise.all([...document.querySelectorAll('.win, .os-arrive')].flatMap((w) => w.getAnimations()).map((a) => a.finished)));
}

async function run(page: Page, cmd: string) {
  const input = page.locator('[data-app="terminal"] .term-capture');
  await input.fill(cmd);
  await input.press('Enter');
  // Output streams a few lines per frame; wait until the queue drains.
  await expect(page.locator('[data-app="terminal"] .term-input.busy')).toHaveCount(0);
}

test('first boot plays in full, skips to identification, and lands on the desktop', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.boot')).toBeVisible();
  await expect(page.locator('.boot-line').first()).toContainText('ORRERY ROM');
  await page.keyboard.press('Space');
  await expect(page.locator('.boot-auth')).toBeVisible();
  await expect(page.locator('.boot-auth-field')).toHaveText(/OQC-[A-Z]{2}-\d{3}-\d{2}/, { timeout: 5000 });
  await expect(page.locator('.boot')).toHaveCount(0, { timeout: 15000 });
  await expect(page.locator('[data-app="terminal"]')).toBeVisible();
});

test('a returning operator gets the short boot', async ({ page }) => {
  await page.goto('/?noboot');
  await settle(page);
  await page.waitForTimeout(1200);
  await page.goto('/');
  await expect(page.locator('.boot-line').first()).toContainText('warm start');
  await expect(page.locator('.boot-auth')).toHaveCount(0);
  await expect(page.locator('.boot')).toHaveCount(0, { timeout: 6000 });
});

test('terminal: history, completion and hidden files', async ({ page }) => {
  await page.goto('/?noboot');
  await settle(page);
  const term = page.locator('[data-app="terminal"]');
  await run(page, 'ls');
  await expect(term.locator('.term-line').last()).toContainText('notes.txt');
  await run(page, 'ls -a');
  await expect(term.locator('.term-line').last()).toContainText('.handover');
  const input = term.locator('.term-capture');
  await input.fill('cat /var/lo');
  await input.press('Tab');
  await expect(input).toHaveValue('cat /var/log/');
  await input.fill('');
  await input.press('ArrowUp');
  await expect(input).toHaveValue('ls -a');
});

test('the operator can earn ASH clearance by reading', async ({ page }) => {
  // The AXIOM review alone takes about 20 seconds of simulated time.
  test.setTimeout(90_000);
  await page.goto('/?noboot');
  await settle(page);
  await run(page, 'cat ~/.handover');
  await run(page, 'cat /var/log/boot.log');
  await run(page, 'archive read INC-1983-0001');
  await run(page, 'archive read DIR-1983-0001');
  // Read the third case in the Archive program instead of the terminal.
  await run(page, 'open archive');
  await settle(page);
  await page.locator('.arc-row', { hasText: 'MEM-2026-1102' }).click();
  await expect(page.locator('.arc-title')).toHaveText('Terminal reassignment: T-11');
  await page.locator('[data-app="terminal"] .win-title').click();
  await run(page, 'clearance request');
  await expect(page.locator('[data-app="terminal"] .term-line').last()).toContainText('review requested');
  await expect(page.locator('.sysbar')).toContainText('C2 ASH', { timeout: 30_000 });
  // Sealed material opens once cleared.
  await page.locator('.taskbar button', { hasText: 'Archive' }).click();
  await page.locator('.arc-row', { hasText: 'LED-2004-0031' }).click();
  await expect(page.locator('.arc-body')).toContainText('1,204');
});

test('archive: sealed cases are denied and the denial is logged', async ({ page }) => {
  await page.goto('/?noboot');
  await settle(page);
  await run(page, 'open archive');
  await settle(page);
  await page.locator('.arc-row', { hasText: 'RES-2009-0007' }).click();
  await expect(page.locator('.arc-denied')).toContainText('Requires C4 OBSIDIAN');
  await expect(page.locator('.arc-body')).toHaveCount(0);
  await expect(page.locator('.klog-line', { hasText: 'access denied' })).toHaveCount(1);
});
