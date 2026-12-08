// Everything here is an enhancement: the page is complete with this file missing.
const root = document.documentElement;
const sections = [...document.querySelectorAll('main > section')];
const backdrop = document.querySelector('.backdrop');
const navLinks = [...document.querySelectorAll('.site-header a[href^="#"]:not(.cta)')];
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Mark the section crossing the middle of the viewport, and move the fallback backdrop with it.
const current = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      backdrop.className = `backdrop ${entry.target.dataset.bg}`;
      for (const a of navLinks) {
        if (a.getAttribute('href') === `#${entry.target.id}`) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
      }
    }
  },
  { rootMargin: '-50% 0px -50% 0px' },
);
sections.forEach((s) => current.observe(s));

// Copy-to-clipboard for the email address.
const copy = document.getElementById('copy-email');
if (copy && navigator.clipboard) {
  const status = document.getElementById('copy-status');
  copy.hidden = false;
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(document.getElementById('email-text').textContent);
      status.textContent = 'Copied';
    } catch {
      status.textContent = 'Select the address to copy it';
    }
    setTimeout(() => (status.textContent = ''), 2500);
  });
}

if (!calm) {
  // Reveal on enter. The .js class is what hides things, so without this script nothing is hidden.
  const targets = document.querySelectorAll('.panel, .section h2, .stats');
  const reveal = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('in');
        reveal.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px' },
  );
  targets.forEach((t) => {
    t.classList.add('reveal');
    reveal.observe(t);
  });
  root.classList.add('js');

  // Project clips behave like GIFs, but only download and play while they are on screen.
  const clips = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) isIntersecting ? target.play().catch(() => {}) : target.pause();
  });
  document.querySelectorAll('.project video').forEach((v) => clips.observe(v));

  const { startParallax, getScrollState } = await import('./parallax.js');
  startParallax(sections);

  // Start the scene only after the content has painted, so it never delays reading.
  const idle = window.requestIdleCallback ?? ((fn) => setTimeout(fn, 200));
  idle(
    async () => {
      try {
        const { startScene } = await import('./scene/index.js');
        await startScene(document.getElementById('scene'), getScrollState);
      } catch {
        root.dataset.scene = 'fallback';
      }
    },
    { timeout: 1500 },
  );
}
