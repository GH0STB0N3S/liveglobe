// What Shades says to a command that the watch carries out (command.js). The watch shows its own numbers, the heart rate and
// all the rest. They are never sent here, so there are none in the words, and the words must fit whatever the number is.
// When the command came to nothing (no timer was running) the watch says so on its screen and leaves the words out.
//   says('timer 300', when) is 'Five minutes. Go.'; null when another app opens, which would cut the words off
// when: the watch's time t ("14:05"), its date d ("2026-12-26"), and us when it counts in feet, so hours from 1 to 12 too
const SAYS = {
  timer: "Here's your timer.", 'timer stop': "Timer's off.", 'timer pause': 'Paused.', 'timer resume': 'Back on.', 'timer reset': 'From the top.',
  alarm: 'Your next alarm.', 'alarm stop': "Alarm's off.", stopwatch: 'Go.', 'stopwatch stop': 'Stopped.', 'stopwatch reset': 'Cleared.',
  sport: 'Recording. Go.', lap: 'Lap.', finish: 'Done.', stop: 'Okay.', cancel: 'Okay.', delete: 'Okay.', pause: 'Paused.', resume: 'Back on.',
  start: 'Go.', reset: 'Reset.', time: "Here's the time.", date: "Here's the date.",
  heart: 'Your heart rate.', steps: 'Your steps today.', body: 'Your body battery.', stress: 'Your stress level.', calories: 'Your calories today.',
  distance: 'Your distance.', floors: 'Your floors today.', oxygen: 'Your blood oxygen.', breath: 'Your breathing.', recovery: 'Your recovery time.',
  activity: 'Your week so far.', weather: "Here's the weather.", temperature: "Here's the temperature.", rain: 'The chance of rain.',
  wind: "Here's the wind.", tomorrow: "Here's tomorrow.", sun: 'Sunrise and sunset.', moon: 'The moon tonight.', altitude: 'Your altitude.',
  pressure: 'The air pressure.', compass: 'Your compass.', where: 'You are here.', mark: 'Marking this spot.', back: 'Follow the arrow.',
  battery: "The watch's battery.", light: "Light's on.", red: 'Red light on.', sos: 'Flashing.', dark: "Light's off.", count: 'Plus one.',
  help: "Here's what I can do.", louder: 'Louder.', quieter: 'Quieter.', bye: 'Later.', box: 'Here you go.',
};
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen',
  'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

export function says(line, when) {
  const [what, more = ''] = line.split(/ (.*)/), n = Number(more);
  if (what === 'timer' && n) return big(lasting(n)) + '. Go.';
  if (what === 'add') return big(lasting(n)) + ' more.';
  if (what === 'coin') return big(more) + '.';
  if (what === 'dice' || what === 'number') return big(words(n)) + '.';
  if (what === 'time' && when.t) return `It's ${clock(minutes(when.t), when.us)}.`;
  if (what === 'date' && when.d) return `It's ${date(when.d)}.`;
  if (what === 'alarm' && /\d/.test(more)) return alarm(more, when);
  return SAYS[line] ?? SAYS[what] ?? null;
}

const big = s => s[0].toUpperCase() + s.slice(1);
const words = n => n < 20 ? ONES[n] : n === 100 ? 'a hundred' : TENS[Math.floor(n / 10) - 2] + (n % 10 ? '-' + ONES[n % 10] : '');

// 4500 seconds as "one hour and fifteen minutes"
function lasting(s) {
  const parts = [[Math.floor(s / 3600), 'hour'], [Math.floor(s / 60) % 60, 'minute'], [s % 60, 'second']].filter(([n]) => n);
  return parts.map(([n, what]) => `${words(n)} ${what}${n === 1 ? '' : 's'}`).join(parts.length > 2 ? ', ' : ' and ');
}

const minutes = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
function clock(at, us) {
  const h = Math.floor(at / 60) % 24, m = String(at % 60).padStart(2, '0');
  return us ? `${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}` : `${h}:${m}`;
}

function date(d) {
  const at = new Date(d + 'T12:00:00Z'), n = at.getUTCDate(), name = what => at.toLocaleDateString('en-US', {...what, timeZone: 'UTC'});
  return `${name({weekday: 'long'})}, ${name({month: 'long'})} ${n}${n > 10 && n < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

// "7:30a": the next time it is that, found as the watch finds it (moment in Do.mc)
function alarm(said, {t, us}) {
  if (!t) return 'Alarm set.';
  const [, h, m, part] = /^(\d+):(\d\d)(.*)$/.exec(said), now = minutes(t);
  let at = h % 12 * 60 + Number(m) + (part.includes('p') ? 720 : 0);
  if (part.includes('t')) at += 1440;
  while (at <= now) at += part ? 1440 : 720;
  return `Alarm, ${clock(at, us)}${at >= 1440 ? ' tomorrow' : ''}.`;
}
