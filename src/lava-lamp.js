// Greyscale lava-lamp background for the top weather card: soft blobs drifting and pulsing behind the frosted glass.
// Drawn at half size (the glass blurs it anyway) and capped at about 30 frames a second.
// It pauses while the card is off screen or the page is hidden.

const BLOBS = [
  {c: 235, r: 0.26, px: 0.0, py: 1.1, sx: 0.00021, sy: 0.00017, ph: 0.4},
  {c: 170, r: 0.34, px: 2.1, py: 0.3, sx: 0.00016, sy: 0.00024, ph: 1.7},
  {c: 215, r: 0.22, px: 4.0, py: 2.2, sx: 0.00026, sy: 0.00013, ph: 3.1},
  {c: 140, r: 0.38, px: 1.2, py: 4.1, sx: 0.00012, sy: 0.00019, ph: 5.0},
  {c: 200, r: 0.24, px: 5.2, py: 5.5, sx: 0.00019, sy: 0.00021, ph: 2.2},
];
const FRAME_MS = 1000 / 30;

export function startLavaLamp(canvas, report = () => {}) {
  const ctx = canvas.getContext ? canvas.getContext('2d') : null;
  if (!ctx) return {stop() {}};
  let raf = 0;
  let last = 0;
  let visible = true;
  let running = false;
  let frames = 0;
  let why = 'starting';
  let lastReport = 0;

  function size() {
    const w = Math.max(1, Math.round(canvas.clientWidth / 2));
    const h = Math.max(1, Math.round(canvas.clientHeight / 2));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
  }

  function draw(t) {
    const W = canvas.width;
    const H = canvas.height;
    const base = ctx.createLinearGradient(0, 0, 0, H);
    base.addColorStop(0, '#1a1a1a');
    base.addColorStop(1, '#070707');
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    const R = Math.min(W, H) * 0.9;
    for (const b of BLOBS) {
      const x = W * (0.5 + 0.42 * Math.sin(t * b.sx + b.px));
      const y = H * (0.5 + 0.42 * Math.sin(t * b.sy + b.py));
      const r = R * b.r * (1 + 0.12 * Math.sin(t * 0.0012 + b.ph));
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${b.c},${b.c},${b.c},0.5)`);
      g.addColorStop(0.55, `rgba(${b.c},${b.c},${b.c},0.2)`);
      g.addColorStop(1, `rgba(${b.c},${b.c},${b.c},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function frame(t) {
    raf = 0;
    if (!running) return;
    if (t - last >= FRAME_MS) {
      last = t;
      draw(t);
      frames++;
    }
    if (t - lastReport >= 1000) { // one line a second: running state and frame count
      lastReport = t;
      report(`lava ${running ? 'running' : 'paused'} · ${frames} frames · ${why}`);
    }
    raf = requestAnimationFrame(frame);
  }

  function run() {
    if (running || !visible || document.hidden) { why = !visible ? 'off screen' : document.hidden ? 'app in background' : why; return; }
    why = 'running';
    size();
    running = true;
    raf = requestAnimationFrame(frame);
  }

  function halt() {
    running = false;
    why = why === 'running' ? 'halted' : why;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  const onVis = () => (document.hidden ? halt() : run());
  const onResize = () => { size(); };
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('resize', onResize);

  let watcher = null;
  if (typeof IntersectionObserver !== 'undefined') {
    watcher = new IntersectionObserver((entries) => {
      visible = entries.some((e) => e.isIntersecting);
      if (visible) run();
      else halt();
    });
    watcher.observe(canvas);
  }

  size();
  run();
  return {
    stop() {
      halt();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('resize', onResize);
      if (watcher) watcher.disconnect();
    },
  };
}
