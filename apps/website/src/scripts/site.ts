import { BozoPlayer, type Atlas } from '@bozo/sprites';
import { BASE, RELEASES_URL } from '../config';
import { fetchLatestRelease, releaseSummary } from '../lib/release';

const motion = matchMedia('(prefers-reduced-motion: reduce)');

interface Managed {
  player: BozoPlayer;
  canvas: HTMLCanvasElement;
  visible: boolean;
  beatDriven: boolean;
  timer?: number;
}

async function mountSprites(): Promise<Managed[]> {
  const base = `${BASE}sprites/`;
  const response = await fetch(`${base}bozo-anims.json`);
  if (!response.ok) throw new Error('Sprite atlas unavailable');
  const atlas: Atlas = await response.json();
  const sheet = new Image();
  sheet.src = base + atlas.meta.sheet;
  await sheet.decode();

  return Array.from(document.querySelectorAll<HTMLCanvasElement>('canvas[data-sprite]'), canvas => {
    const player = new BozoPlayer({
      canvas, atlas, sheet,
      animation: canvas.dataset.animation, face: canvas.dataset.face,
      scale: Number(canvas.dataset.scale), reduceMotion: motion.matches,
    });
    player.draw();
    canvas.dataset.ready = '';
    return { player, canvas, visible: false, beatDriven: false };
  });
}

function syncPlayback(item: Managed): void {
  const { player, canvas } = item;
  clearInterval(item.timer);
  if (motion.matches || document.hidden || !item.visible || item.beatDriven) {
    player.stop();
    return;
  }
  player.start();
  const faces = canvas.hasAttribute('data-all-faces');
  const sequence = faces ? Object.keys(player.atlas.faces) : canvas.dataset.cycle?.split(',');
  if (!sequence?.length) return;
  item.timer = window.setInterval(() => {
    const current = faces ? player.face : player.animation;
    const next = sequence[(sequence.indexOf(current) + 1) % sequence.length]!;
    if (faces) player.setFace(next);
    else player.setAnimation(next);
  }, faces ? 1400 : 3200);
}

function animateShowcases(managed: Managed[]): void {
  const byCanvas = new Map(managed.map(item => [item.canvas, item]));
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const item = byCanvas.get(entry.target as HTMLCanvasElement)!;
      item.visible = entry.isIntersecting;
      syncPlayback(item);
    }
  });
  for (const { canvas } of managed) observer.observe(canvas);
  document.addEventListener('visibilitychange', () => managed.forEach(syncPlayback));

  const hero = managed.find(item => item.canvas.hasAttribute('data-hero'));
  function wave() {
    if (!hero) return;
    hero.canvas.classList.remove('arriving');
    hero.player.setAnimation('wave', { restart: true, onComplete: () => hero.player.setAnimation('idle') });
  }
  if (hero && !motion.matches) {
    hero.player.setAnimation('walk_right');
    hero.canvas.classList.add('arriving');
    hero.canvas.addEventListener('animationend', wave, { once: true });
  }
  motion.addEventListener('change', () => {
    if (motion.matches && hero?.canvas.classList.contains('arriving')) wave();
    for (const item of managed) {
      item.player.setReduceMotion(motion.matches);
      syncPlayback(item);
    }
  });
}

/* ------------------------------------------------------------- the toy */

function buildSandbox(managed: Managed[]): void {
  const toy = managed.find((m) => m.canvas.dataset.toy !== undefined);
  if (!toy) return;

  const animBox = document.querySelector<HTMLElement>('[data-toy-animations]');
  const faceBox = document.querySelector<HTMLElement>('[data-toy-faces]');
  if (!animBox || !faceBox) return;

  const atlas = toy.player.atlas;

  const makeChips = (
    host: HTMLElement,
    names: string[],
    current: () => string,
    apply: (name: string) => void,
  ) => {
    for (const name of names) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chip';
      // The atlas uses machine names; people read words.
      button.textContent = name.replace(/_/g, ' ');
      button.setAttribute('aria-pressed', String(name === current()));
      button.addEventListener('click', () => {
        apply(name);
        for (const other of host.querySelectorAll('button')) {
          other.setAttribute('aria-pressed', String(other === button));
        }
      });
      host.append(button);
    }
  };

  makeChips(
    animBox,
    Object.keys(atlas.animations),
    () => toy.player.animation,
    (name) => {
      toy.player.setAnimation(name, { restart: true });
    },
  );

  makeChips(
    faceBox,
    Object.keys(atlas.faces),
    () => toy.player.face,
    (name) => {
      toy.player.setFace(name, { restart: true });
    },
  );
}

/* --------------------------------------------------------------- sound */

/** The same 8-bit beep the app plays before Bozo speaks. */
async function beep(): Promise<void> {
  const Ctor = window.AudioContext;
  if (!Ctor) return;
  const context = new Ctor();
  try {
    if (context.state === 'suspended') await context.resume();
    const now = context.currentTime;
    const gain = context.createGain();
    gain.connect(context.destination);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.setValueAtTime(0.12, now + 0.085);
    gain.gain.setValueAtTime(0, now + 0.09);
    const osc = context.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.setValueAtTime(880, now + 0.045);
    osc.connect(gain);
    osc.start(now);
    osc.stop(now + 0.1);
    await new Promise<void>((resolve) => {
      const done = () => resolve();
      setTimeout(done, 400);
      osc.onended = done;
    });
  } finally {
    await context.close().catch(() => {});
  }
}

/**
 * A short chiptune loop, synthesised rather than shipped — a few square-wave
 * notes weigh nothing and match the sprite's era. Muted until clicked (§6.2).
 */
function chiptune(onBeat: () => void): { stop: () => void } {
  const Ctor = window.AudioContext;
  if (!Ctor) return { stop: () => {} };
  const context = new Ctor();

  // A simple arpeggio in A minor at 120 BPM.
  const notes = [440, 523.25, 659.25, 523.25, 440, 392, 440, 523.25];
  const beatMs = 500;
  let index = 0;
  let stopped = false;

  const gain = context.createGain();
  gain.gain.value = 0.07;
  gain.connect(context.destination);

  const tick = () => {
    if (stopped) return;
    const now = context.currentTime;
    const osc = context.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(notes[index % notes.length] as number, now);
    osc.connect(gain);
    osc.start(now);
    osc.stop(now + 0.18);
    index += 1;
    onBeat();
  };

  void context.resume().then(tick).catch(() => {});
  const timer = setInterval(tick, beatMs);

  return {
    stop: () => {
      stopped = true;
      clearInterval(timer);
      void context.close().catch(() => {});
    },
  };
}

function wireSound(managed: Managed[]): void {
  const sample = document.querySelector<HTMLButtonElement>('[data-beep]');
  const button = document.querySelector<HTMLButtonElement>('[data-chiptune]');
  if (!window.AudioContext) {
    if (sample) sample.disabled = true;
    if (button) button.disabled = true;
    return;
  }
  // The app's own voice test: the beep, then a line in the app's default pitch and rate.
  sample?.addEventListener('click', () => void beep().catch(() => {}).then(() => {
    if (!window.speechSynthesis) return;
    speechSynthesis.cancel();
    const line = new SpeechSynthesisUtterance('Hi! This is how I sound.');
    line.pitch = 1.4;
    line.rate = 1.05;
    speechSynthesis.speak(line);
  }));
  const dancer = managed.find(item => item.canvas.dataset.animation === 'dance');
  if (!button) return;
  if (!dancer) { button.disabled = true; return; }
  let playing: ReturnType<typeof chiptune> | null = null;
  const label = button.textContent;
  const stop = () => {
    if (!playing) return;
    playing.stop();
    playing = null;
    dancer.beatDriven = false;
    syncPlayback(dancer);
    button.setAttribute('aria-pressed', 'false');
    button.textContent = label;
  };
  button.addEventListener('click', () => {
    if (playing) return stop();
    dancer.beatDriven = true;
    syncPlayback(dancer);
    playing = chiptune(() => {
      if (dancer.visible && !motion.matches) dancer.player.stepFrame();
    });
    button.setAttribute('aria-pressed', 'true');
    button.textContent = 'Stop the tune';
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  window.addEventListener('pagehide', stop);
}

async function refreshDownload(): Promise<void> {
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform
    || navigator.platform;
  const note = document.querySelector<HTMLElement>('[data-platform-note]');
  if (note) note.hidden = /^win/i.test(platform) || /\bWindows\b/i.test(navigator.userAgent);
  if (!RELEASES_URL) return;
  const release = await fetchLatestRelease();
  for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-download]')) {
    link.href = release?.url ?? RELEASES_URL;
  }
  const summary = document.querySelector<HTMLElement>('[data-release-summary]');
  if (summary) summary.textContent = release ? releaseSummary(release) : 'Windows 10 or 11 · x64';
}

export async function bootSite(): Promise<void> {
  void refreshDownload();
  let managed: Managed[] = [];
  try {
    managed = await mountSprites();
  } catch {
    const notice = document.querySelector<HTMLElement>('[data-sprite-error]');
    if (notice) notice.hidden = false;
  }
  if (managed.length) {
    animateShowcases(managed);
    buildSandbox(managed);
  }
  wireSound(managed);
}
