import { expect, test } from '@playwright/test';
import { linkAt, run, settle } from './util';

type Hook = {
  __orrery: {
    engine: { dispatch(i: object): void; step(n: number): void; getState(): { flags: string[]; world: { mail: { id: string; kind: string }[] } } };
  };
};

test('the workbench decrypts the Reyes dossier with its key, and the archive shows the plaintext', async ({ page }) => {
  await linkAt(page, 3);
  await run(page, 'decrypt PER-2019-0412');
  await settle(page);
  const win = page.locator('[data-app="decrypt"]');
  await expect(win.locator('.dec-name')).toContainText('REYES');
  await win.getByRole('textbox', { name: /key/i }).fill('HORNVIK');
  await expect(win.locator('.dec-ok')).toContainText('PLAINTEXT RECOVERED');
  await expect(win.locator('.dec-row.sel .dec-state')).toHaveText('DECRYPTED');
  const flags = await page.evaluate(() => (window as unknown as Hook).__orrery.engine.getState().flags);
  expect(flags).toContain('solved:vig-reyes');
});

test('sealed material stays sealed in the workbench', async ({ page }) => {
  await linkAt(page, 2);
  await run(page, 'open cryptd');
  await settle(page);
  const win = page.locator('[data-app="decrypt"]');
  await win.locator('.dec-row', { hasText: 'ROTOR' }).click();
  await expect(win.locator('.dec-stamp')).toHaveText('SEALED');
});

test('a reply to staff mail is filed in SENT', async ({ page }) => {
  await linkAt(page, 2);
  await page.evaluate(() => (window as unknown as Hook).__orrery.engine.step(40));
  await run(page, 'open maild');
  await settle(page);
  const win = page.locator('[data-app="mail"]');
  await win.locator('.mail-row').first().click();
  await win.getByRole('button', { name: 'Reply' }).click();
  await win.getByRole('textbox', { name: 'Reply' }).fill('Understood. Starting at T-11 tonight.');
  await win.getByRole('button', { name: 'Send' }).click();
  await expect(win.locator('.mail-actions')).toContainText('Filed');
  await win.getByRole('tab', { name: 'SENT' }).click();
  await expect(win.locator('.mail-row')).toHaveCount(1);
  await expect(win.locator('.mail-row').first()).toContainText('Re:');
});

test('LACUNA takes the screen, sends once, and lets the operator back out', async ({ page }) => {
  await linkAt(page, 5);
  await run(page, 'lacuna');
  const lac = page.locator('.lacuna');
  await expect(lac).toBeVisible();
  await expect(lac).toContainText('SECOND CLOCK');
  await expect(lac.locator('.lacuna-lead')).toHaveText('+11.040 s');
  await lac.getByRole('textbox', { name: 'Message' }).fill('the clock is right');
  await lac.getByRole('textbox', { name: 'Message' }).press('Enter');
  await expect(lac.locator('.lacuna-heard')).toContainText('THE CLOCK IS RIGHT', { timeout: 12_000 });
  await expect(lac.locator('.lacuna-lead')).toHaveText('in step');
  await page.keyboard.press('Escape');
  await expect(lac).toHaveCount(0);
  await run(page, 'lacuna');
  await expect(page.locator('[data-app="terminal"]')).toContainText('received 1986-02-11 02:51:06 Z: THE CLOCK IS RIGHT');
  await expect(page.locator('.lacuna .lacuna-compose')).toHaveCount(0);
});

test('signal analysis fixes the precursor source on T-11', async ({ page }) => {
  await linkAt(page, 3);
  await run(page, 'open sigan');
  await settle(page);
  const win = page.locator('[data-app="signal"]');
  await expect(win.locator('.sig-title')).toHaveText('PRC-1983-0001');
  await win.getByRole('button', { name: 'All', exact: true }).click();
  await win.getByRole('button', { name: 'Fix' }).click();
  await expect(win.locator('.sig-fix')).toContainText('nearest ORRERY-1');
  await expect(win.locator('.sig-fixnote')).toContainText('T-11');
});

test('the log archive marks stamps that do not fit', async ({ page }) => {
  await page.goto('/?noboot&diag');
  await settle(page);
  await run(page, 'open logview');
  await settle(page);
  const win = page.locator('[data-app="logview"]');
  await win.getByRole('button', { name: /Bad stamps/ }).click();
  await expect(win.locator('.lv-line.bad').first()).toBeVisible();
  await expect(win.locator('.lv-lines')).toContainText('session opened for');
  await win.locator('.lv-file', { hasText: 'acct.table' }).click();
  await expect(win.locator('.lv-stamp')).toHaveText('SEALED');
});
