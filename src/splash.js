// Opening screen: TTO in large letters, then the words typed out left to right, stacked.
// It sits over the app, lasts a few seconds, fades away, and a tap skips it.
const LINES = ['TACTICAL', 'TECH', 'OPERATIONS'];
const CHAR_MS = 70; // time between letters
const HOLD_MS = 900; // pause after the last word
const FADE_MS = 600;

export function showSplash() {
  const wrap = document.createElement('div');
  wrap.id = 'splash';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-label', 'Tactical Tech Operations');
  const mark = document.createElement('div');
  mark.className = 'splash-mark';
  mark.textContent = 'TTO';
  wrap.append(mark);
  const words = LINES.map(() => {
    const line = document.createElement('div');
    line.className = 'splash-line';
    wrap.append(line);
    return line;
  });
  document.body.append(wrap);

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

  let line = 0;
  let pos = 0;
  function step() {
    if (done) return;
    if (line >= LINES.length) {
      timer = setTimeout(finish, HOLD_MS);
      return;
    }
    pos += 1;
    words[line].textContent = LINES[line].slice(0, pos);
    if (pos >= LINES[line].length) {
      line += 1;
      pos = 0;
      timer = setTimeout(step, CHAR_MS * 3); // short pause between words
    } else {
      timer = setTimeout(step, CHAR_MS);
    }
  }
  timer = setTimeout(step, 400); // the mark shows first, then the typing starts
}
