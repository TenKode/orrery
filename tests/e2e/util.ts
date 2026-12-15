import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/** Waits for window-open animations: a window is clipped (and not hit-testable) while it draws in. */
export async function settle(page: Page) {
  await page.locator('.win').first().waitFor();
  // Only the desktop sweep and window draw-in; the terminal cursor blinks forever.
  await page.evaluate(() => Promise.all([...document.querySelectorAll('.win, .os-arrive')].flatMap((w) => w.getAnimations()).map((a) => a.finished)));
}

/** Runs a terminal command and waits until its output has finished streaming. */
export async function run(page: Page, cmd: string) {
  const input = page.locator('[data-app="terminal"] .term-capture').first();
  await input.fill(cmd);
  await input.press('Enter');
  await expect(page.locator('[data-app="terminal"] .term-input.busy')).toHaveCount(0);
}

/** Starts a session at a given clearance by editing the operator record through the diagnostic hook. */
export async function linkAt(page: Page, clearance: number) {
  await page.goto('/?noboot&diag');
  await settle(page);
  await page.evaluate((c) => {
    const o = (window as unknown as { __orrery: { nvram: { update(f: (d: object) => object): void; flush(): void } } }).__orrery;
    o.nvram.update((d) => ({ ...d, clearance: c }));
    o.nvram.flush();
  }, clearance);
  await page.goto('/?noboot&diag');
  await settle(page);
}
