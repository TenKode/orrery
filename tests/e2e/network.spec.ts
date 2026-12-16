import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { linkAt, run, settle } from './util';

const sightMbps = async (page: Page) => Number((await page.locator('.nmon-depts li', { hasText: 'SIGHT' }).locator('span').last().textContent()) ?? 'NaN');

test('the map opens on a node and shows its details at the right clearance', async ({ page }) => {
  await page.goto('/?noboot');
  await settle(page);
  await run(page, 'open netmap KV');
  await settle(page);
  await expect(page.locator('.nm-title')).toHaveText('SIGHT-KV');
  await expect(page.locator('.nm-sheet')).toContainText('Node inspection requires C2 ASH');
  // Restricted sites show only a designator.
  await expect(page.locator('.nm-node.k-base text').first()).toContainText('??');
  await page.locator('.nm-x-btn').click();
  await expect(page.locator('.nm-list').first()).toContainText('ORRERY-1');
});

test('killing a process shows on the monitor, the map and diagnostics at once', async ({ page }) => {
  test.setTimeout(90_000);
  await linkAt(page, 2);
  await run(page, 'open netmon');
  await settle(page);
  await expect.poll(() => sightMbps(page)).toBeGreaterThan(100);
  const before = await sightMbps(page);
  await run(page, 'open netmap KV');
  await settle(page);
  const kvLoad = page.locator('.nm-h', { hasText: 'Load' }).locator('.nm-aside');
  await expect(kvLoad).toContainText('% of 320');
  await run(page, 'open diagd');
  await settle(page);
  const row = page.locator('.diag-table tr', { hasText: 'sightrecv' });
  await row.getByRole('button', { name: 'Kill sightrecv' }).click();
  await row.getByRole('button', { name: 'Confirm sightrecv' }).click();
  // Diagnostics: the process is gone and the watchdog is on it.
  await expect(page.locator('.diag-table tr', { hasText: 'sightrecv' })).toHaveCount(0);
  await expect(page.locator('.diag-foot')).toContainText('sightrecv restarting');
  // Monitor: SIGHT traffic collapses to retries.
  await expect.poll(() => sightMbps(page)).toBeLessThan(before * 0.1);
  // Map: the station's load falls with it.
  await expect.poll(async () => Number(((await kvLoad.textContent()) ?? '').split('%')[0])).toBeLessThan(15);
  // Kernel log agrees.
  await expect(page.locator('.klog-line', { hasText: 'sightrecv (pid' })).toHaveCount(1);
});

test('isolating a node darkens it everywhere and survives a reload', async ({ page }) => {
  await linkAt(page, 2);
  await run(page, 'isolate HL --confirm');
  await expect(page.locator('[data-app="terminal"] .term-line').last()).toContainText('isolated');
  await run(page, 'open diagd');
  await settle(page);
  await expect(page.locator('.diag-sites li', { hasText: 'SIGHT-HL' })).toContainText('ISOLATED');
  await run(page, 'open netmap');
  await settle(page);
  await expect(page.locator('.nm-node.s-down')).toHaveCount(1);
  await page.reload();
  await settle(page);
  await run(page, 'trace HL');
  await expect(page.locator('[data-app="terminal"]')).toContainText('host isolated');
});

test('the network monitor filter narrows the capture and reports bad syntax', async ({ page }) => {
  await linkAt(page, 2);
  await run(page, 'open netmon');
  await settle(page);
  const filter = page.locator('.nmon-filter input');
  await filter.fill('proto:AUD');
  await expect(page.locator('.nmon-count')).toHaveText(/^\d+\/\d+ pkts$/);
  await filter.fill('colour:red');
  await expect(page.locator('.nmon-count')).toContainText('unknown field');
});
