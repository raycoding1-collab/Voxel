// Screenshot + console + perf harness.
// Usage: node scripts/shoot.mjs --seed abc --warp 0 --tod 0.4 --views overview,close --name m1 [--w 1280 --h 720] [--wait 4000]
import { createServer } from 'vite';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { mkdirSync } from 'node:fs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => {
    if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true']);
    return acc;
  }, []),
);
const seed = args.seed ?? 'meadow';
const name = args.name ?? 'shot';
const views = (args.views ?? 'overview').split(',');
const W = Number(args.w ?? 1280), H = Number(args.h ?? 720);
const out = args.out ?? 'shots';
mkdirSync(out, { recursive: true });

const server = await createServer({ server: { port: 5199, strictPort: false }, logLevel: 'error' });
await server.listen();
const port = server.config.server.port ?? 5199;
const url = new URL(`http://localhost:${server.resolvedUrls?.local?.[0] ? new URL(server.resolvedUrls.local[0]).port : port}/`);
url.searchParams.set('seed', seed);
for (const k of ['warp', 'tod', 'size', 'height', 'speed']) if (args[k]) url.searchParams.set(k, args[k]);
if (args.extra) for (const kv of args.extra.split('&')) { const [k, v] = kv.split('='); url.searchParams.set(k, v ?? ''); }
if (!args.director) url.searchParams.set('nodirector', '1');
url.searchParams.set('fixedres', '1');

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('GPU stall due to ReadPixels')) errors.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => { errors.push(`[pageerror] ${e.message}`); console.log('PAGEERROR', e.message, e.stack?.split('\n').slice(0, 3).join(' | ')); });
const t0 = Date.now();
await page.goto(url.toString());
await page.waitForFunction(() => window.__voxel && window.__voxel.ready, null, { timeout: 180000 }).catch((e) => { console.log('NOT READY', errors.join('\n')); throw e; });
console.log(`ready in ${Date.now() - t0} ms  url=${url.search}`);

for (const v of views) {
  await page.evaluate((v) => {
    const vx = window.__voxel;
    const s = vx.sim, W = s.world.W, D = s.world.D, f = s.terrain.founding, wl = s.terrain.waterLevel;
    let cam;
    if (v === 'overview') cam = [W * 1.15, W * 0.85, D * 1.25, W / 2, wl, D / 2];
    else if (v === 'overview2') cam = [-W * 0.2, W * 0.7, -D * 0.15, W / 2, wl, D / 2];
    else if (v === 'top') cam = [W / 2 + 1, W * 1.3, D / 2 + 30, W / 2, 0, D / 2];
    else if (v === 'close') cam = [f.x + 30, wl + 22, f.z + 38, f.x, wl + 2, f.z];
    else if (v === 'mid') cam = [f.x + 70, wl + 60, f.z + 90, f.x, wl + 2, f.z];
    else if (v === 'edge') cam = [W + 30, 30, D * 0.6, W - 20, 8, D * 0.5];
    else if (v.startsWith('cam:')) cam = v.slice(4).split('_').map(Number);
    else if (v === 'car') {
      const cars = s.traffic.cars.filter((c) => !c.turning);
      const c = cars[Math.floor(cars.length * 0.37)];
      if (c) cam = [c.x + 12, c.y + 20, c.z + 15, c.x, c.y, c.z];
    }
    else if (v.startsWith('b-')) {
      const type = v.slice(2);
      const bs = s.dev.buildings.filter((b) => b.alive && b.type === type);
      const b = bs[Math.floor(bs.length * 0.5)];
      if (b) {
        const fx = (b.foot.x0 + b.foot.x1) / 2, fz = (b.foot.z0 + b.foot.z1) / 2, hh = b.topY - b.baseY;
        cam = [fx + 14 + hh * 0.5, b.baseY + 10 + hh * 0.8, fz + 18 + hh * 0.5, fx, b.baseY + hh * 0.35, fz];
      }
    }
    else if (v === 'ped') {
      const ps = s.pedestrians.peds.filter((p) => !p.cross);
      const p = ps[Math.floor(ps.length * 0.5)];
      if (p) cam = [p.x + 5, p.y + 6, p.z + 6, p.x, p.y + 0.5, p.z];
    }
    else if (v === 'site' || v === 'site2') {
      const sites = [...s.dev.construction.sites].sort((a, b) => (b.bp.topY - b.bp.baseY) - (a.bp.topY - a.bp.baseY));
      const st = sites[v === 'site2' ? 1 : 0];
      if (st) {
        const fx = (st.bp.foot.x0 + st.bp.foot.x1) / 2, fz = (st.bp.foot.z0 + st.bp.foot.z1) / 2;
        const hh = st.bp.topY - st.bp.baseY;
        cam = [fx + 18 + hh * 0.6, st.bp.baseY + 14 + hh * 0.7, fz + 26 + hh * 0.6, fx, st.bp.baseY + hh * 0.45, fz];
      }
    }
    if (cam) {
      // keep the camera out of buildings: raise it above anything along the last stretch of the view ray
      const [px, py, pz, tx, ty, tz] = cam;
      let y = py;
      for (let k = 0; k <= 10; k++) {
        const u = k / 10 * 0.5;
        const x = Math.floor(px + (tx - px) * u), z = Math.floor(pz + (tz - pz) * u);
        if (x < 0 || z < 0 || x >= W || z >= D) continue;
        const top = s.world.top[x + W * z];
        const ry = py + (ty - py) * u;
        if (top + 2 > ry) y = Math.max(y, py + (top + 2 - ry) / (1 - u));
      }
      vx.setCamera(px, y, pz, tx, ty, tz);
    }
  }, v);
  await page.waitForTimeout(Number(args.settle ?? 1500));
  if (args.keys) for (const k of args.keys.split(',')) await page.keyboard.press(k);
  await page.waitForFunction(() => window.__voxel.ready, null, { timeout: 60000 });
  const file = `${out}/${name}-${v.replace(/[^a-z0-9]+/gi, '_')}.png`;
  await page.screenshot({ path: file });
  console.log('saved', file);
}

const perf = await page.evaluate(async () => {
  const vx = window.__voxel;
  // sample CPU cost of a few frames
  const samples = [];
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    samples.push({ ...vx.view.perf, simMs: vx.simMs });
  }
  const avg = (k) => samples.reduce((a, s) => a + s[k], 0) / samples.length;
  return {
    fps: avg('fps').toFixed(1), frameMs: avg('frameMs').toFixed(2), renderMs: avg('renderMs').toFixed(2), simMs: avg('simMs').toFixed(3),
    calls: samples.at(-1).calls, tris: samples.at(-1).tris, chunkTris: vx.view.chunks.stats.triangles, meshes: vx.view.chunks.stats.meshesBuilt,
    extra: vx.debugInfo ? vx.debugInfo() : undefined,
  };
});
console.log('perf', JSON.stringify(perf));
if (errors.length) { console.log('CONSOLE ISSUES:'); for (const e of errors.slice(0, 30)) console.log('  ' + e); } else console.log('console: clean');
await browser.close();
await server.close();
