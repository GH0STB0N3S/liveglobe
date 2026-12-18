// Opening screen: the letters T, T, O stacked in the middle. They slide left, and the rest of each word
// types out to the right of its letter: TACTICAL, then TECH, then OPERATIONS, one row under the other.
// A tap skips it. It fades away when the last word is in.
const ROWS = [
  {lead: 'T', rest: 'ACTICAL'},
  {lead: 'T', rest: 'ECH'},
  {lead: 'O', rest: 'PERATIONS'},
];
const HOLD_MS = 900; // pause on the stacked letters before they slide
const SLIDE_MS = 800; // the slide to the left (matches the CSS transition)
const CHAR_MS = 70; // time between letters
const ROW_PAUSE_MS = 210; // pause between words
const END_HOLD_MS = 900; // pause after the last letter
const FADE_MS = 600;

// The Orbitron font is only known to the page once Google's stylesheet has loaded. Until then
// document.fonts.load() finds nothing to load, so wait for the face to appear, then load it.
// After 4 seconds, carry on anyway.
function waitForOrbitron(maxMs = 4000) {
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      const known = document.fonts ? [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'Orbitron') : false;
      if (known) {
        document.fonts.load('700 40px "Orbitron"').catch(() => {}).then(resolve);
        return;
      }
      if (Date.now() - started > maxMs) {
        resolve();
        return;
      }
      setTimeout(tick, 100);
    };
    tick();
  });
}

export function showSplash() {
  // index.html already paints a black #splash at the very start, so the intro fills that one.
  const existing = document.getElementById('splash');
  const wrap = existing || document.createElement('div');
  wrap.id = 'splash';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-label', 'Tactical Tech Operations');
  wrap.removeAttribute('aria-hidden');

  const stack = document.createElement('div');
  stack.className = 'splash-stack';
  const rests = ROWS.map((row) => {
    const line = document.createElement('div');
    line.className = 'splash-row';
    const lead = document.createElement('span');
    lead.textContent = row.lead;
    const rest = document.createElement('span');
    rest.className = 'splash-rest';
    line.append(lead, rest);
    stack.append(line);
    return rest;
  });
  wrap.append(stack);
  stack.style.visibility = 'hidden'; // shown once the Orbitron font has loaded, so no fallback font shows
  if (!existing) document.body.append(wrap);

  let timer = null;
  let done = false;
  function finish() {
    if (done) return;
    done = true;
    clearTimeout(timer);
    wrap.classList.add('splash-out');
    setTimeout(() => wrap.remove(), FADE_MS);
  }
  wrap.addEventListener('click', finish);

  // Row by row: type out the rest of the word one letter at a time.
  let row = 0;
  let pos = 0;
  function typeNext() {
    if (done) return;
    if (row >= ROWS.length) {
      timer = setTimeout(finish, END_HOLD_MS);
      return;
    }
    const word = ROWS[row].rest;
    pos += 1;
    rests[row].textContent = word.slice(0, pos);
    if (pos >= word.length) {
      row += 1;
      pos = 0;
      timer = setTimeout(typeNext, ROW_PAUSE_MS);
    } else {
      timer = setTimeout(typeNext, CHAR_MS);
    }
  }

  // Wait for the Orbitron font before anything shows, so the letters are never drawn in a fallback font.
  // Then: stacked letters in the middle, the slide left, and the typing.
  const fontReady = waitForOrbitron();
  fontReady.then(() => {
    if (done) return;
    stack.style.visibility = '';
    timer = setTimeout(() => {
      stack.classList.add('splash-left');
      timer = setTimeout(typeNext, SLIDE_MS);
    }, HOLD_MS);
  });
}
