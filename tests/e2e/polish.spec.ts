import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { linkAt, run, settle } from './util';

test('the SND light turns synthesised sound on and the settings follow', async ({ page }) => {
  await page.goto('/?noboot&diag');
  await settle(page);
  const snd = page.getByRole('button', { name: 'SND sound' });
  await expect(snd).toHaveAttribute('aria-pressed', 'false');
  await snd.click();
  await expect(snd).toHaveAttribute('aria-pressed', 'true');
  await run(page, 'open sysconf');
  await settle(page);
  const cfg = page.locator('[data-app="config"]');
  await expect(cfg.getByRole('radio', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
  await expect(cfg.getByRole('slider', { name: 'Master' })).toBeEnabled();
});

test('every program passes an automated accessibility audit', async ({ page }) => {
  test.setTimeout(90_000);
  await linkAt(page, 5);
  for (const exec of ['ledgerd', 'opscen', 'maild', 'cryptd', 'sigan', 'ginet', 'netmon', 'diagd', 'logview', 'sysconf']) await run(page, `open ${exec}`);
  await settle(page);
  // Contrast is checked by hand: process ids and disabled controls are dim by design.
  const r = await new AxeBuilder({ page }).disableRules(['color-contrast']).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`)).toEqual([]);
});
