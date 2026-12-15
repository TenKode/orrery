import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { overrideCode } from '../../src/engine/subsystems/world';
import { linkAt, run, settle } from './util';

type Hook = {
  __orrery: {
    engine: { dispatch(i: object): void; step(n: number): void; getState(): { seed: number; world: { mail: { id: string }[] } } };
    nvram: { update(f: (d: { lastSeen: number }) => object): void; flush(): void };
  };
};

const force = (page: Page, kind: string) => page.evaluate((k) => (window as unknown as Hook).__orrery.engine.dispatch({ type: 'event/force', kind: k }), kind);

test('a breach turns the alert rail red and closes into an incident report when contained', async ({ page }) => {
  test.setTimeout(60_000);
  await linkAt(page, 2);
  await run(page, 'open opscen');
  await settle(page);
  await expect(page.locator('.ops-rail')).toContainText('NO ACTIVE ALERTS');
  await force(page, 'breach');
  await expect(page.locator('.ops-rail.crit')).toContainText('BREACH');
  await expect(page.locator('.notice.crit').first()).toContainText('BREACH');
  await expect(page.locator('.light-dot.crit.blink')).toHaveCount(1);
  await run(page, 'kill 1nk0');
  await expect(page.locator('[data-app="terminal"]')).toContainText('sent SIGTERM');
  await expect(page.locator('.ops-rail')).toContainText('NO ACTIVE ALERTS');
  const report = page.locator('.ops-inc-row', { hasText: 'Foreign traffic' }).first();
  await expect(report).toBeVisible();
  await report.click();
  await settle(page);
  await expect(page.locator('.arc-paper')).toContainText('1nk0 terminated by');
});

test('mail arrives, is announced, and reads', async ({ page }) => {
  await page.goto('/?noboot&diag');
  await settle(page);
  await page.evaluate(() => (window as unknown as Hook).__orrery.engine.step(40));
  const light = page.locator('.light-btn', { hasText: 'MSG 1' });
  await expect(light).toBeVisible();
  await light.click();
  await settle(page);
  await page.locator('.mail-row', { hasText: 'T-11 assignment' }).click();
  await expect(page.locator('.mail-body')).toContainText('You are assigned terminal T-11');
  await expect(page.locator('.light-btn', { hasText: /^MSG$/ })).toBeVisible();
});

test('returning after ten minutes opens the Operations Center on what happened', async ({ page }) => {
  test.setTimeout(60_000);
  await linkAt(page, 2);
  await page.evaluate(() => {
    const o = (window as unknown as Hook).__orrery;
    o.nvram.update((d) => ({ ...d, lastSeen: Date.now() - 10 * 60_000 }));
    o.nvram.flush();
    // Leaving would stamp lastSeen again; pretend the tab was closed ten minutes ago instead.
    o.nvram.update = () => undefined;
  });
  await page.goto('/?noboot&diag');
  await settle(page);
  const banner = page.locator('.ops-away');
  await expect(banner).toContainText('WHILE THE LINK WAS CLOSED');
  await expect(banner).toContainText('comms lines from the field');
  await expect(page.locator('.ops-comms li').first()).toBeVisible();
});

test('a lockdown suspends every program but the terminal until the override', async ({ page }) => {
  test.setTimeout(60_000);
  await linkAt(page, 3);
  await force(page, 'lockdown');
  await expect(page.locator('.lockdown')).toContainText('AXIOM LOCKDOWN');
  await expect(page.locator('.desktop[data-lockdown]')).toHaveCount(1);
  await run(page, 'ls');
  await expect(page.locator('[data-app="terminal"]')).toContainText('restricted during lockdown');
  const seed = await page.evaluate(() => (window as unknown as Hook).__orrery.engine.getState().seed);
  await run(page, `override ${overrideCode(seed)}`);
  await expect(page.locator('[data-app="terminal"]')).toContainText('override accepted');
  await expect(page.locator('.lockdown')).toHaveCount(0);
});
