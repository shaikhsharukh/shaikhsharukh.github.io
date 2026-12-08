// Scene lifecycle: fallback → starting → running ⇄ paused → degraded → fallback.
// The CSS backdrop is always underneath, so every exit from here is safe.
import { createPipeline } from './pipeline.js';
import { stateIndex } from './states.js';

const root = document.documentElement;
const SLOW_FRAME_MS = 22; // ~45 fps
const WINDOW = 90; // frames averaged before judging
const TIERS = [1, 0.5, 0.25]; // share of particles kept at each quality step

export async function startScene(canvas, getScrollState) {
  if (!navigator.gpu || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const sections = [...document.querySelectorAll('main > section')];
  const states = sections.map(stateIndex);

  // Starting budget from screen size: roughly one particle per 55 CSS pixels², within sane bounds.
  const maxCount = Math.round(Math.min(50000, Math.max(9000, (innerWidth * innerHeight) / 55)));
  let tier = 0;
  let scale = Math.min(devicePixelRatio || 1, 1.5);
  let retried = false;
  let pipeline = null;
  let raf = 0;
  let last = 0;
  let time = 0;
  let slowSum = 0;
  let slowFrames = 0;
  const pointer = { x: 0, y: 0, strength: 0, target: 0 };

  const fallback = (why) => {
    console.debug('Scene stopped, using fallback backdrop:', why);
    cancelAnimationFrame(raf);
    raf = 0;
    root.dataset.scene = 'fallback';
    pipeline?.destroy();
    pipeline = null;
  };

  const resize = () => {
    canvas.width = Math.max(1, Math.floor(innerWidth * scale));
    canvas.height = Math.max(1, Math.floor(innerHeight * scale));
  };

  // Pointer and touch are read from the window; the canvas never intercepts input or scrolling.
  const track = (x, y) => {
    const aspect = innerWidth / innerHeight;
    pointer.x = ((x / innerWidth) * 2 - 1) * aspect;
    pointer.y = -((y / innerHeight) * 2 - 1);
    pointer.target = 1;
  };
  addEventListener('pointermove', (e) => track(e.clientX, e.clientY), { passive: true });
  addEventListener('touchmove', (e) => e.touches[0] && track(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
  addEventListener('resize', resize, { passive: true });

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const elapsed = now - last;
    last = now;
    const dt = Math.min(elapsed / 1000, 1 / 30);
    time += dt;

    // Pointer influence fades in on movement and out when it rests.
    pointer.strength += (pointer.target - pointer.strength) * Math.min(1, dt * 6);
    pointer.target *= Math.exp(-dt * 1.2);

    const s = getScrollState();
    pipeline.frame(
      {
        time,
        dt,
        blend: s.blend,
        aspect: canvas.width / canvas.height,
        pointerX: pointer.x,
        pointerY: pointer.y,
        pointerStrength: pointer.strength,
        stateA: states[s.a],
        stateB: states[s.b],
        pixel: (2 * scale) / canvas.height,
      },
      Math.floor(maxCount * TIERS[tier]),
    );
    if (root.dataset.scene !== 'webgpu') root.dataset.scene = 'webgpu';

    // Self-tuning: sustained slow frames step quality down; at the floor, give the page back.
    slowSum += elapsed;
    if (++slowFrames >= WINDOW) {
      const average = slowSum / slowFrames;
      slowSum = slowFrames = 0;
      if (average > SLOW_FRAME_MS) {
        if (++tier >= TIERS.length) return fallback(`frames averaged ${average.toFixed(1)} ms at the lowest quality`);
        scale = Math.max(0.75, scale * 0.75);
        resize();
      }
    }
  }

  const run = () => {
    if (raf || !pipeline) return;
    last = performance.now();
    slowSum = slowFrames = 0; // time spent hidden must not count as slow frames
    raf = requestAnimationFrame(frame);
  };
  const pause = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };
  document.addEventListener('visibilitychange', () => (document.hidden ? pause() : run()));

  async function init(powerPreference) {
    resize();
    pipeline = await createPipeline(canvas, maxCount, powerPreference);
    pipeline.device.lost.then(async (info) => {
      if (info.reason === 'destroyed') return; // we did that ourselves
      pause();
      pipeline = null;
      root.dataset.scene = 'fallback';
      if (retried) return;
      retried = true;
      try {
        // Dual-GPU laptops: the discrete card can fail under the browser while the integrated one works.
        await init('low-power');
      } catch (error) {
        fallback(`device lost (${info.reason || 'unknown'}), restart failed: ${error.message}`);
      }
    });
    if (!document.hidden) run();
  }

  try {
    await init();
  } catch (error) {
    fallback(error.message);
    throw error; // main.js swallows it; nothing is shown to the visitor
  }
}
