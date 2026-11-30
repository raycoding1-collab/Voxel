// Simulate GitHub Pages (both "/docs" and "/ (root)" folder settings) under the real hostname.
import { createRequire } from 'node:module';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json', '.ts': 'video/mp2t' };
const ROOT = process.cwd();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const mode of ['docs', 'root']) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const base = mode === 'docs' ? join(ROOT, 'docs') : ROOT;
  await ctx.route('https://raycoding1-collab.github.io/**', (route) => {
    const u = new URL(route.request().url());
    let p = decodeURIComponent(u.pathname.replace(/^\/Voxel/, ''));
    if (p.endsWith('/')) p += 'index.html';
    const f = join(base, p);
    if (!existsSync(f) || statSync(f).isDirectory()) return route.fulfill({ status: 404, body: 'Not found', contentType: 'text/html' });
    route.fulfill({ status: 200, body: readFileSync(f), contentType: MIME[extname(f)] ?? 'application/octet-stream' });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('https://raycoding1-collab.github.io/Voxel/#meadow');
  const ok = await page.waitForFunction(() => window.__voxel && window.__voxel.ready, null, { timeout: 240000 }).then(() => true, () => false);
  await page.waitForTimeout(2500);
  const st = await page.evaluate(() => ({ url: location.href, boot: document.getElementById('boot-msg')?.textContent ?? '', mobile: window.__voxel?.cfg?.mobile }));
  await page.screenshot({ path: `shots/pages-${mode}.png` });
  console.log(`${ok && !errors.length ? 'PASS' : 'FAIL'} pages folder=${mode} url=${st.url} mobile=${st.mobile} boot="${st.boot}" errors=${errors.slice(0, 3).join(' | ')}`);
  await ctx.close();
}
await browser.close();
