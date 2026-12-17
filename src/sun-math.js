// Sun and sky text for the top weather card. No imports, so the tests can load it directly.

// Minutes after midnight from a local ISO time such as "2026-12-17T07:02".
export function minutesOf(iso) {
  const h = Number(iso.slice(11, 13));
  const m = Number(iso.slice(14, 16));
  return h * 60 + m;
}

// "7:02 AM" from minutes after midnight.
export function clockLabel(minutes) {
  const h24 = Math.floor(minutes / 60) % 24;
  const m = Math.round(minutes % 60);
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = ((h24 + 11) % 12) + 1;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

// How far through the daylight we are, 0 at sunrise, 1 at sunset, held at the ends outside daylight.
export function sunFraction(nowMin, riseMin, setMin) {
  if (setMin <= riseMin) return 0;
  return Math.max(0, Math.min(1, (nowMin - riseMin) / (setMin - riseMin)));
}

// Sky state for one hour: rain beats cloud, cloud beats clear.
export function skyState(precipitation, cloudCover) {
  if (precipitation > 0) return 'rain';
  if (cloudCover > 60) return 'cloudy';
  return 'clear';
}

const WORD = {rain: 'rain', cloudy: 'cloudy', clear: 'clear'};

// One sentence for the next hours, e.g. "Clear until 7 AM, then rain after noon".
// states[i] is the sky state i hours from now; labelAt(i) gives the hour label for that hour.
export function skyPhrase(states, labelAt) {
  if (!states.length) return '';
  const segs = [];
  for (let i = 0; i < states.length; i++) {
    const last = segs[segs.length - 1];
    if (last && last.state === states[i]) last.end = i;
    else segs.push({state: states[i], start: i, end: i});
  }
  if (segs.length === 1) return `${cap(WORD[segs[0].state])} for the next ${states.length} hours`;
  const parts = [];
  for (let j = 0; j < segs.length; j++) {
    const word = WORD[segs[j].state];
    const next = segs[j + 1];
    const lead = j === 0 ? '' : 'then ';
    parts.push(next ? `${lead}${word} until ${labelAt(next.start)}` : `${lead}${word}`);
  }
  return cap(parts.join(', '));
}

function cap(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
