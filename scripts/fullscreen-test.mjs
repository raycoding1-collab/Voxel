// Full-screen behaviour on the simulated Pages site: Android first-tap, iPhone home-screen tip, bar fit.
import { createRequire } from 'node:module';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const DOCS = join(process.cwd(), 'docs');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const check = (name, ok, extra = '') => console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`);
async function open(device, init) {
  const ctx = await browser.newContext({ ...devices[device] });
  if (init) await ctx.addInitScript(init);
  await ctx.route('https://raycoding1-collab.github.io/**', (route) => {
    let p = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/Voxel/, ''));
    if (p.endsWith('/')) p += 'index.html';
    const f = join(DOCS, p);
    if (!existsSync(f) || statSync(f).isDirectory()) return route.fulfill({ status: 404, body: 'nf' });
    route.fulfill({ status: 200, body: readFileSync(f), contentType: MIME[extname(f)] ?? 'application/octet-stream' });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('https://raycoding1-collab.github.io/Voxel/#meadow');
  await page.waitForFunction(() => window.__voxel && window.__voxel.ready, null, { timeout: 240000 });
  // wait for the fade-in overlay to finish (it sits above the UI)
  await page.waitForFunction(() => Number(getComputedStyle(document.getElementById('fade')).opacity) < 0.02, null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(500);
  return { ctx, page, errors };
}
{ // Android
  const { ctx, page, errors } = await open('Pixel 7', () => {
    window.__fsLog = [];
    const orig = Element.prototype.requestFullscreen;
    Element.prototype.requestFullscreen = function (o) { window.__fsLog.push('called active=' + navigator.userActivation?.isActive); return orig.call(this, o).then(() => window.__fsLog.push('ok'), (e) => { window.__fsLog.push('rejected ' + e.message); throw e; }); };
    const ex = Document.prototype.exitFullscreen;
    Document.prototype.exitFullscreen = function () { window.__fsLog.push('EXIT called ' + new Error().stack.split('\n').slice(1, 4).join(' <- ')); return ex.call(this); };
    document.addEventListener('fullscreenchange', () => window.__fsLog.push('change fs=' + !!document.fullscreenElement + '@' + Math.round(performance.now()) + ' ' + innerWidth + 'x' + innerHeight));
    window.addEventListener('resize', () => window.__fsLog.push('resize ' + innerWidth + 'x' + innerHeight));
    for (const t of ['pointerdown', 'pointerup']) window.addEventListener(t, (e) => window.__fsLog.push(t + ':' + e.pointerType + '@' + Math.round(performance.now())), true);
  });
  const hint = await page.textContent('[data-k="touchHint"]');
  check('android hint mentions full screen', /full screen/i.test(hint), `"${hint}"`);
  await page.touchscreen.tap(200, 380);
  // full-screen changes land on the next rendered frame, and emulated frames are slow
  await page.waitForFunction(() => !!document.fullscreenElement, null, { timeout: 30000 }).catch(() => {});
  check('android: first tap enters full screen', await page.evaluate(() => !!document.fullscreenElement), await page.evaluate(() => window.__fsLog.join(' ')));
  const bar = await page.evaluate(() => { const r = document.querySelector('.bar').getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), w: innerWidth }; });
  check('android: control bar fits', bar.l >= 0 && bar.r <= bar.w, JSON.stringify(bar));
  await page.screenshot({ path: 'shots/android-fullscreen.png' });
  check('android: no errors', !errors.length, errors.join(' | '));
  await ctx.close();
}
{ // iPhone (Safari has no element full screen: emulate that)
  const { ctx, page, errors } = await open('iPhone 13', () => {
    Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false });
    Object.defineProperty(Document.prototype, 'webkitFullscreenEnabled', { get: () => false });
  });
  const hint = await page.textContent('[data-k="touchHint"]');
  const visible = await page.evaluate(() => !document.querySelector('[data-k="touchHint"]').classList.contains('gone'));
  check('iphone: home-screen tip shown', /Add to Home Screen/.test(hint) && visible, `"${hint}" visible=${visible}`);
  // the emulator renders a frame every few seconds, so pin the tip on before capturing it
  await page.evaluate(() => document.querySelector('[data-k="touchHint"]').classList.remove('gone'));
  await page.waitForTimeout(2500);
  await page.screenshot({ path: 'shots/iphone-tip.png' });
  check('iphone: no full-screen button', await page.evaluate(() => getComputedStyle(document.querySelector('[data-k="fs"]')).display === 'none'));
  const bar = await page.evaluate(() => { const r = document.querySelector('.bar').getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), w: innerWidth }; });
  check('iphone: control bar fits', bar.l >= 0 && bar.r <= bar.w, JSON.stringify(bar));
  check('iphone: no errors', !errors.length, errors.join(' | '));
  await ctx.close();
}
await browser.close();
