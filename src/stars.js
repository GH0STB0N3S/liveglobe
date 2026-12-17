// A starfield behind everything: drawn once on a fixed canvas, redrawn only when the window size changes.
// The stars are placed from a fixed seed, so every visit shows the same sky.
const STAR_COUNT = 260;

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function startStars(canvas) {
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return; // no canvas support: the page simply has no stars
  const rand = seeded(20261217);
  const stars = Array.from({length: STAR_COUNT}, () => ({
    x: rand(),
    y: rand(),
    r: 0.4 + rand() * 1.1,
    a: 0.35 + rand() * 0.65,
  }));

  function draw() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    for (const s of stars) {
      ctx.globalAlpha = s.a;
      ctx.fillStyle = '#e8fff0';
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  draw();
  window.addEventListener('resize', draw);
}
