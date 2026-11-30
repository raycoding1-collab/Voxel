import './hud.css';
import '@fontsource-variable/inter';
import { Simulation } from '../sim/simulation';
import { FixedClock } from '../core/clock';
import { DAYS_PER_YEAR } from '../config';
import { SimEvent } from '../core/events';
import { fullscreenSupported, isFullscreen, enterFullscreen, toggleFullscreen, isStandalone, isIOS } from './fullscreen';

const ICON = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 7 5.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4.2" height="14" rx="1.2"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.2"/></svg>',
  dice: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="9" cy="9" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="15" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="9" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="15" r="1.3" fill="currentColor" stroke="none"/></svg>',
  fsOn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  fsOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>',
  restart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/></svg>',
};
const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
const WEATHER: Record<string, string> = { clear: 'Clear skies', cloudy: 'Overcast', rain: 'Rain', snow: 'Snow' };
export const SPEEDS = [1, 2, 5, 10, 20];

export interface HudActions {
  newSeed(): void;
  restart(): void;
}

/** Minimal overlay. Reads simulation state; the only things it changes are clock speed/pause and reloads. */
export class Hud {
  private root: HTMLElement;
  private el: Record<string, HTMLElement> = {};
  private captionTimer = 0;
  private captionQueue: Array<{ kicker: string; title: string }> = [];
  private shown = new Set<string>();
  private perfOn = false;
  private toastTimer = 0;

  private onKeyBound = (e: KeyboardEvent) => this.onKey(e);
  private onDown = (e: PointerEvent) => { this.downAt = { x: e.clientX, y: e.clientY, t: performance.now() }; };
  private onUp = (e: PointerEvent) => {
    const d = this.downAt;
    this.downAt = null;
    if (!d) return;
    const tap = Math.hypot(e.clientX - d.x, e.clientY - d.y) < 10 && performance.now() - d.t < 350;
    if (!tap) return;
    if (this.mobile && !this.fsTried && fullscreenSupported() && !isFullscreen() && !isStandalone()) {
      this.fsTried = true;
      enterFullscreen();
    }
    if (this.isIdle()) this.wake();
    else if (e.pointerType !== 'mouse') this.sleep();
  };
  private onMove = (e: PointerEvent) => { if (e.pointerType === 'mouse' && !this.downAt) this.wake(); };
  /** Seconds of no activity before the controls fade away. */
  idleAfter = 3;
  /** Real time of the last user activity. */
  private activity = -1e9;
  private clockS = 0;
  private hovering = false;
  private fsTried = false;
  private hintMs = 0;
  private hintTimer = 0;
  private mobile: boolean;
  private onFsChange = () => this.refreshFs();
  private onDbl = () => { if (!this.mobile && fullscreenSupported()) toggleFullscreen(); };
  private downAt: { x: number; y: number; t: number } | null = null;

  constructor(private sim: Simulation, private clock: FixedClock, name: string, private actions: HudActions, private perf: () => string, private canvas: HTMLCanvasElement, mobile = false) {
    this.mobile = mobile;
    this.root = document.getElementById('ui')!;
    this.root.classList.toggle('mobile', mobile);
    this.root.classList.remove('hidden');
    this.root.classList.add('idle');
    document.body.classList.add('ui-idle');
    this.root.innerHTML = `
      <div class="panel stats" data-k="stats">
        <div class="name">${name}</div>
        <div class="date"><span data-k="date"></span><span>·</span><span class="clock" data-k="clock"></span></div>
        <div class="grid">
          <span class="k">Population</span><span class="v" data-k="pop"></span>
          <span class="k">Buildings</span><span class="v" data-k="bld"></span>
          <span class="k">Roads</span><span class="v" data-k="roads"></span>
          <span class="k">Under construction</span><span class="v" data-k="sites"></span>
        </div>
        <div class="weather" data-k="weather"></div>
      </div>
      <div class="panel bar">
        <button data-k="play" title="Play / pause (Space)"></button>
        <div class="speeds" data-k="speeds">${SPEEDS.map((s, i) => `<button data-speed="${s}" title="${s}× (${i + 1})">${s}×</button>`).join('')}</div>
        <div class="sep"></div>
        <button data-k="seed" class="seed" title="Copy this city's seed"></button>
        <button data-k="new" title="New city (N)" aria-label="New city">${ICON.dice}</button>
        <button data-k="restart" title="Restart (R)" aria-label="Restart">${ICON.restart}</button>
        <button data-k="fs" title="Full screen (double-click)" aria-label="Full screen">${ICON.fsOn}</button>
      </div>
      <div class="caption" data-k="caption"><div class="kicker" data-k="kicker"></div><div class="title" data-k="title"></div></div>
      <div class="hint"><kbd>H</kbd> keep hidden · <kbd>F</kbd> stats · drag to look around</div>
      <div class="hint-touch" data-k="touchHint">Tap for controls · drag to look around · pinch to zoom</div>
      <div class="panel perf" data-k="perf"></div>
      <div class="panel toast" data-k="toast"></div>`;
    this.root.querySelectorAll<HTMLElement>('[data-k]').forEach((e) => (this.el[e.dataset.k!] = e));
    this.el.seed.textContent = `#${sim.seed}`;
    this.el.play.addEventListener('click', () => { this.togglePause(); this.wake(); });
    this.el.speeds.querySelectorAll<HTMLElement>('button').forEach((b) => b.addEventListener('click', () => this.setSpeed(Number(b.dataset.speed))));
    this.el.new.addEventListener('click', () => actions.newSeed());
    this.el.restart.addEventListener('click', () => actions.restart());
    this.el.seed.addEventListener('click', () => {
      const text = sim.seed;
      try {
        navigator.clipboard.writeText(text).then(() => this.toast(`Seed “${text}” copied`), () => this.toast(`Seed: ${text}`));
      } catch { this.toast(`Seed: ${text}`); }
    });
    this.el.stats.addEventListener('click', () => { if (mobile) this.el.stats.classList.toggle('collapsed'); });
    window.addEventListener('keydown', this.onKeyBound);
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointermove', this.onMove);
    for (const k of ['stats', 'bar']) {
      const el = k === 'bar' ? this.root.querySelector<HTMLElement>('.bar')! : this.el.stats;
      el.addEventListener('pointerenter', () => { this.hovering = true; });
      el.addEventListener('pointerleave', () => { this.hovering = false; this.activity = this.clockS; });
      el.addEventListener('pointerdown', () => this.wake());
    }
    // full screen: first tap on phones, button + double-click everywhere; iPhones get the home-screen tip
    const canFs = fullscreenSupported() && !isStandalone();
    this.el.fs.style.display = canFs ? '' : 'none';
    this.el.fs.addEventListener('click', () => { toggleFullscreen(); this.wake(); });
    canvas.addEventListener('dblclick', this.onDbl);
    document.addEventListener('fullscreenchange', this.onFsChange);
    document.addEventListener('webkitfullscreenchange', this.onFsChange);
    if (mobile) {
      if (canFs) this.el.touchHint.textContent = 'Tap for full screen · drag to look around · pinch to zoom';
      else if (isIOS() && !isStandalone()) {
        this.el.touchHint.innerHTML = 'For full screen: tap <b>Share</b> → <b>Add to Home Screen</b>';
        this.el.touchHint.classList.add('wrap');
      }
      this.hintMs = isIOS() && !canFs ? 12000 : 6000;
    }
    sim.events.on((e) => this.onEvent(e));
    this.refreshControls();
    this.caption(`Year 1 · ${SEASONS[0]}`, name);
  }

  private onKey(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement) return;
    const k = e.key.toLowerCase();
    if (k === 'h') { this.root.classList.toggle('hidden'); return; }
    this.wake();
    if (k === 'f') { this.perfOn = !this.perfOn; this.el.perf.classList.toggle('on', this.perfOn); }
    else if (k === ' ') { e.preventDefault(); this.togglePause(); }
    else if (k === 'n') this.actions.newSeed();
    else if (k === 'r') this.actions.restart();
    else if (k >= '1' && k <= '5') this.setSpeed(SPEEDS[Number(k) - 1]);
  }

  dispose() {
    window.removeEventListener('keydown', this.onKeyBound);
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('dblclick', this.onDbl);
    document.removeEventListener('fullscreenchange', this.onFsChange);
    document.removeEventListener('webkitfullscreenchange', this.onFsChange);
    document.body.classList.remove('ui-idle');
    clearTimeout(this.toastTimer);
    clearTimeout(this.hintTimer);
  }

  /** Called once the city is on screen: start the hint's clock now, not while loading. */
  onRevealed() {
    if (this.hintMs) this.hintTimer = window.setTimeout(() => this.el.touchHint.classList.add('gone'), this.hintMs);
  }

  private refreshFs() {
    this.el.fs.innerHTML = isFullscreen() ? ICON.fsOff : ICON.fsOn;
    this.el.fs.title = isFullscreen() ? 'Exit full screen' : 'Full screen (double-click)';
  }

  isIdle() {
    return this.root.classList.contains('idle');
  }

  /** Show the controls (they fade away again after a few quiet seconds). */
  wake() {
    this.activity = this.clockS;
    if (!this.isIdle()) return;
    this.root.classList.remove('idle');
    document.body.classList.remove('ui-idle');
    this.el.touchHint.classList.add('gone');
  }

  sleep() {
    this.root.classList.add('idle');
    document.body.classList.add('ui-idle');
    this.hovering = false;
  }

  togglePause() {
    this.clock.paused = !this.clock.paused;
    this.refreshControls();
  }

  setSpeed(s: number) {
    this.clock.speed = s;
    this.clock.paused = false;
    this.refreshControls();
  }

  private refreshControls() {
    this.el.play.innerHTML = this.clock.paused ? ICON.play : ICON.pause;
    this.el.speeds.querySelectorAll<HTMLElement>('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.speed) === this.clock.speed && !this.clock.paused));
  }

  private toast(msg: string) {
    this.el.toast.textContent = msg;
    this.el.toast.classList.add('show');
    clearTimeout(this.toastTimer);
    clearTimeout(this.hintTimer);
    this.toastTimer = window.setTimeout(() => this.el.toast.classList.remove('show'), 1600);
  }

  private onEvent(e: SimEvent) {
    const once = (key: string, kicker: string, title: string) => {
      if (this.shown.has(key)) return;
      this.shown.add(key);
      this.caption(kicker, title);
    };
    const when = this.dateLabel();
    if (e.type === 'buildingDone' && e.label === 'town hall') once('townhall', when, 'The town hall opens');
    else if (e.type === 'bridge') once('bridge' + Math.round(e.x / 40) + Math.round(e.z / 40), when, this.shown.has('bridge-any') ? 'Another bridge' : 'A bridge spans the water');
    else if (e.type === 'milestone' && e.label === 'first skyscraper') once('tower', when, 'The first skyscraper');
    else if (e.type === 'buildingDone' && e.label === 'church') once('church', when, 'A church is consecrated');
    else if (e.type === 'buildingDone' && e.label === 'harbor') once('harbor', when, 'The harbour opens');
    else if (e.type === 'demolish') once('redev', when, 'Old houses make way for the new');
    if (e.type === 'bridge') this.shown.add('bridge-any');
  }

  private caption(kicker: string, title: string) {
    this.captionQueue.push({ kicker, title });
  }

  private dateLabel() {
    const s = this.sim;
    return `Year ${s.year + 1} · Day ${s.dayOfYear + 1}`;
  }

  update(realDt: number) {
    this.clockS += Math.min(realDt, 1);
    if (!this.isIdle() && !this.hovering && this.clockS - this.activity > this.idleAfter) this.sleep();
    const s = this.sim;
    const tod = s.timeOfDay;
    const hh = Math.floor(tod * 24), mm = Math.floor((tod * 24 - hh) * 60);
    this.el.date.textContent = `Year ${s.year + 1} · Day ${s.dayOfYear + 1} of ${DAYS_PER_YEAR} · ${SEASONS[Math.floor(s.season) % 4]}`;
    this.el.clock.textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    this.el.pop.textContent = s.city.population.toLocaleString('en-US');
    this.el.bld.textContent = s.city.buildings.toLocaleString('en-US');
    const km = (s.roads.totalLength * 1.5) / 1000;
    this.el.roads.textContent = km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
    this.el.sites.textContent = String(s.dev.construction.active);
    const w = s.weather;
    this.el.weather.textContent = `${WEATHER[w.today] ?? ''}${w.snowCover > 0.3 ? ' · snow on the ground' : ''}`;
    if (this.perfOn) this.el.perf.textContent = this.perf();
    // captions: one at a time, held for a few seconds
    this.captionTimer -= realDt;
    if (this.captionTimer <= 0) {
      const cap = this.el.caption;
      if (cap.classList.contains('show')) { cap.classList.remove('show'); this.captionTimer = 1.4; }
      else if (this.captionQueue.length) {
        const c = this.captionQueue.shift()!;
        this.el.kicker.textContent = c.kicker;
        this.el.title.textContent = c.title;
        cap.classList.add('show');
        this.captionTimer = 4.5;
      }
    }
  }
}
