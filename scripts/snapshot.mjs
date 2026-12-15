// Visual check: screenshots the built site served by `npm run preview`.
// Usage: node scripts/snapshot.mjs <out.png> [width] [height] [run|config]
import { chromium } from '@playwright/test';
const [, , out = 'scratch/shot.png', w = '1600', h = '960', action = ''] = process.argv;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +w, height: +h } });
p.on('pageerror', e => console.log('pageerror:', e.message));
p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log(m.type(), m.text()); });
await p.goto('http://localhost:4173/');
await p.waitForTimeout(2500);
if (action === 'run') { await p.keyboard.press('Alt+KeyR'); await p.waitForTimeout(400); }
if (action === 'config') { await p.keyboard.press('Alt+KeyR'); await p.waitForTimeout(300); await p.locator('.launcher-item', { hasText: 'Config' }).click(); await p.waitForTimeout(600); }
await p.screenshot({ path: out });
await b.close();
