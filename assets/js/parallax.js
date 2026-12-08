// Scroll position → CSS custom properties. Three layers read them at different rates:
// backdrop (--scroll), mid-ground accents and foreground content (--p per section).
let sections = [];
let queued = false;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (t) => t * t * (3 - 2 * t);

function update() {
  queued = false;
  const vh = window.innerHeight;
  const max = document.documentElement.scrollHeight - vh;
  document.documentElement.style.setProperty('--scroll', max > 0 ? (window.scrollY / max).toFixed(4) : '0');
  for (const s of sections) {
    const { top, bottom } = s.getBoundingClientRect();
    if (bottom < -vh || top > 2 * vh) continue; // far off-screen: leave it alone
    s.style.setProperty('--p', clamp(top / vh, -1.5, 1.5).toFixed(4));
  }
}

export function startParallax(list) {
  sections = list;
  const request = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(update);
    }
  };
  addEventListener('scroll', request, { passive: true });
  addEventListener('resize', request, { passive: true });
  update();
}

// Which two scene states to blend. The morph happens across each section boundary
// (half a viewport either side), so long sections hold their own state while you read them.
export function getScrollState() {
  const mid = window.innerHeight / 2;
  const span = window.innerHeight * 0.5;
  for (let i = 0; i < sections.length; i++) {
    const { top, bottom } = sections[i].getBoundingClientRect();
    if (mid < top || mid >= bottom) continue;
    if (bottom - mid < span && i < sections.length - 1) return { a: i, b: i + 1, blend: smooth(0.5 * (1 - (bottom - mid) / span)) };
    if (mid - top < span && i > 0) return { a: i - 1, b: i, blend: smooth(0.5 + (0.5 * (mid - top)) / span) };
    return { a: i, b: i, blend: 0 };
  }
  const last = sections.length - 1;
  return window.scrollY <= 0 ? { a: 0, b: 0, blend: 0 } : { a: last, b: last, blend: 0 };
}
