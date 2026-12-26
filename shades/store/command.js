// What the watch can do by itself, found in the words of a question. The watch has ears of its own, but small ones: what
// they could not place comes here as a question, and with better ears it may still turn out to be "set a timer".
//   command('Set a timer for 5 minutes.') is 'timer 300'; a real question, for the assistant, is null.
// The watch has the same rules (fenix8-face repo, shades/app/source/Words.mc), and carries the line out (Do.mc).
const list = s => new Set(s.split(' '));

// the words that count, with other forms of the same word; words that say nothing are left out; any other word means that
// the question is about something the watch knows nothing of
const FORMS = `second=seconds,sec,secs minute=minutes,min,mins hour=hours,hr,hrs day=days timer=timers alarm=alarms time=times night=tonight resume=resumed
lap=laps finish=finished run=running,runs jog=jogging walk=walking bike=cycling,bicycle,biking ride=riding hike=hiking
swim=swimming workout=workouts row=rowing ski=skiing climb=climbing steps=step stress=stressed breathing=breath,breathe
floors=floor calories=calorie rain=raining light=lights joke=jokes fact=facts number=numbers command=commands
count=counter,counting thanks=thank shades=shade quiet=quieter stars=star half am pm morning evening afternoon noon midnight
today tomorrow date stopwatch countdown wake set start begin go stop pause continue cancel clear reset delete end save add
again repeat gym strength yoga training exercise golf tennis football basketball heart rate pulse battery body energy recovery
oxygen stairs distance activity weather temperature hot cold wind sun sunrise sunset moon altitude height elevation pressure
compass north direction left home back location place spot position mark remember where flashlight torch on off red flash
emergency coin flip dice roll random lucky yes no help how who name love sing song hello hey good goodbye bye volume louder
mute silence up down close radar bible plus`;
const WORD = new Map(FORMS.split(/\s+/).flatMap(f => { const [w, more] = f.split('='); return [w, ...(more ? more.split(',') : [])].map(x => [x, w]); }));
const SAYS_NOTHING = list(`a air am an and another are at be blood burn but by can check could did do does doing don't far for from fun `
  + `give going had has have he her his how's i i'm if in is it its just keep last let level like long m make many me mind much `
  + `my never new not now o'clock of ok okay open or our outside p pick please say she should show so something speak speed take `
  + `tell than that the their then there they this to toss turn us want was watch way we were what what's when which will with `
  + `work would you your list`);
const NUMBERS = new Map(['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'].map((w, i) => [w, i]).concat([['oh', 0], ['twenty', 20], ['thirty', 30],
  ['forty', 40], ['fifty', 50], ['sixty', 60], ['seventy', 70], ['eighty', 80], ['ninety', 90]]));
const UNITS = {second: 1, minute: 60, hour: 3600};
const SPORTS = list('run jog walk bike ride hike swim workout gym strength yoga training exercise row ski climb golf tennis football basketball');
const OFF = list('stop cancel clear delete off end finish');
const LIGHTS = list('light flashlight torch flash emergency');
const PLACES = list('place spot position location');
// one thing asked for by its own name
const ONE = new Map(Object.entries({time: 'time', date: 'date day', battery: 'battery', heart: 'heart pulse', steps: 'steps', body: 'energy',
  stress: 'stress', calories: 'calories', distance: 'distance', floors: 'floors stairs', oxygen: 'oxygen', breath: 'breathing',
  recovery: 'recovery', activity: 'activity', weather: 'weather', temperature: 'temperature hot cold', rain: 'rain', wind: 'wind',
  sun: 'sunrise sunset sun', moon: 'moon', altitude: 'altitude height elevation', pressure: 'pressure', compass: 'compass north direction',
  where: 'location position where', back: 'home back', light: 'light flashlight torch', sos: 'emergency', joke: 'joke', fact: 'fact',
  coin: 'coin flip', dice: 'dice roll', help: 'help command', thanks: 'thanks', love: 'love', bye: 'bye goodbye close', louder: 'louder',
  quieter: 'quiet mute silence', again: 'again repeat', yes: 'yes', no: 'no', radar: 'radar', stars: 'stars', bible: 'bible', count: 'count',
  sing: 'sing song', number: 'number random lucky', stop: 'stop', start: 'start begin go', pause: 'pause', resume: 'resume continue',
  cancel: 'cancel', reset: 'reset clear', lap: 'lap', finish: 'finish end save', delete: 'delete', hello: 'hello hey', who: 'name who'})
  .flatMap(([what, words]) => words.split(' ').map(w => [w, what])));

// the text as the words that count, numbers as numbers; null when there is a word in it the watch knows nothing of
function words(text) {
  const t = text.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\b([ap])\.? ?m\b\.?/g, ' $1m ')
    .replace(/\b(\d{1,2})[:.](\d\d)\b/g, (_, h, m) => ` ${h} ${+m === 0 ? '' : +m < 10 ? '0 ' + +m : m} `)          // 7:05 is "seven oh five"
    .replace(/\b(\d{1,2})(\d\d)(?= *[ap]m )/g, (_, h, m) => `${h} ${+m === 0 ? '' : +m < 10 ? '0 ' + +m : m}`)       // "730 am"
    .replace(/\b(\d+)\.5\b/g, '$1 and a half').replace(/[-\u2013\u2014/]/g, ' ').replace(/(\d)(?=[a-z])/g, '$1 ');
  const out = [];
  for (const raw of t.split(/\s+/)) {
    const w = raw.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''), b = w.replace(/'s$/, '');
    if (!w) continue;
    if (/^\d+$/.test(w)) out.push(+w);
    else if ((w === 'am' || w === 'pm') && (typeof out.at(-1) === 'number')) out.push(w);
    else if (SAYS_NOTHING.has(w)) continue;
    else if (NUMBERS.has(b)) out.push(NUMBERS.get(b));
    else if (WORD.has(b)) out.push(WORD.get(b));
    else if (!SAYS_NOTHING.has(b)) return null;
  }
  return out;
}

// each of these reads from place i on: [value, next place], or null
function number(w, i) {
  const t = w[i], d = w[i + 1];
  if (typeof t !== 'number') return null;
  return t >= 20 && t !== 60 && t < 100 && t % 10 === 0 && d >= 1 && d <= 9 ? [t + d, i + 2] : [t, i + 1];
}
// "one hour thirty minutes", in seconds
function length(w) {
  let i = 0, total = 0, last = 0, any = false;
  while (i < w.length) {
    if (w[i] === 'half' && UNITS[w[i + 1]]) { total += Math.floor(UNITS[w[i + 1]] / 2); i += 2; any = true; continue; }
    if (w[i] === 'half' && last) { total += Math.floor(last / 2); last = 1; i++; continue; }          // "an hour and a half"
    if (UNITS[w[i]] && !any) { total += last = UNITS[w[i]]; i++; any = true; continue; }              // "a minute"
    const n = number(w, i);
    if (!n) return null;
    const half = w[n[1]] === 'half' && UNITS[w[n[1] + 1]] ? 1 : 0, u = UNITS[w[n[1] + half]];         // "two and a half minutes"
    if (u) {
      if (last && u >= last) return null;
      total += n[0] * u + half * Math.floor(u / 2); last = u; i = n[1] + 1 + half; any = true;
    } else if (last >= 60 && n[1] === w.length) return total + n[0] * last / 60;                      // "five minutes thirty"
    else return null;
  }
  return any && total > 0 ? total : null;
}
// "seven thirty pm" is 7:30p: a for the morning, p for later, t for tomorrow, nothing when it was not said
function moment(w) {
  if ((w[0] === 'noon' || w[0] === 'midnight') && w.length === 1) return w[0];
  const h = w[0];
  if (!(h >= 1 && h <= 12)) return null;
  let i = 1, m = 0, part = '';
  if (w[1] === 0 && w[2] >= 1 && w[2] <= 9) { m = w[2]; i = 3; }
  else if (typeof w[1] === 'number') {
    [m, i] = number(w, 1);
    if (m < 10 || m > 59) return null;
  }
  for (; i < w.length; i++) {
    if (w[i] === 'tomorrow') part ||= 't';
    else if (['am', 'morning'].includes(w[i])) part = 'a';
    else if (['pm', 'evening', 'afternoon', 'night'].includes(w[i])) part = 'p';
    else if (w[i] !== 'today') return null;
  }
  return `${h}:${String(m).padStart(2, '0')}${part}`;
}

export function command(text) {
  let w = typeof text === 'string' ? words(text) : null;
  if (!w) return null;
  if (w.length > 1) w = w.filter(x => x !== 'shades');
  if (w.length > 1 && (w[0] === 'hey' || w[0] === 'hello')) w = w.slice(1);
  const n = w.length, got = (...x) => x.some(y => w.includes(y)), some = set => w.some(x => set.has(x)), only = (...x) => w.every(y => x.includes(y));
  const without = (...x) => w.filter(y => !x.includes(y));
  if (!n) return null;
  if (['time left', 'how time left', 'how time'].includes(w.join(' '))) return 'timer';

  const timer = got('timer', 'countdown'), alarm = got('alarm', 'wake'), watch = got('stopwatch');
  if (timer || (!alarm && !watch && got('second', 'minute', 'hour'))) {
    const r = without('timer', 'countdown', 'set', 'start', 'begin', 'add', 'go');
    if (!r.length) return !timer ? null : got('start') ? 'timer resume' : 'timer';
    const s = length(r);
    if (s) return s < 5 || s >= 86400 ? null : `${got('add') ? 'add' : 'timer'} ${s}`;        // nobody asks for 3 seconds or 43 hours: misheard
    if (n === 2) {
      if (some(OFF)) return 'timer stop';
      if (got('pause')) return 'timer pause';
      if (got('resume', 'continue')) return 'timer resume';
      if (got('reset')) return 'timer reset';
    }
    return ['time', 'how time'].includes(r.join(' ')) ? 'timer' : null;
  }
  if (alarm) {
    const r = without('alarm', 'wake', 'set', 'start', 'up', 'add');
    if (!r.length) return got('alarm') ? 'alarm' : null;
    if (r.length === 1 && OFF.has(r[0])) return 'alarm stop';
    const at = moment(r);
    return at && `alarm ${at}`;
  }
  if (watch) return n === 1 ? 'stopwatch' : n > 2 ? null : got('set', 'start', 'begin', 'go', 'add') ? 'stopwatch' : some(OFF) ? 'stopwatch stop' : got('reset') ? 'stopwatch reset' : null;
  if (got('mark', 'remember') || (got('save') && some(PLACES))) return only('mark', 'remember', 'save', ...PLACES) ? 'mark' : null;
  if (some(SPORTS)) {
    const r = without(...SPORTS, 'start', 'begin', 'go'), s = w.filter(x => SPORTS.has(x));
    if (!r.length) return s.length <= 2 ? `sport ${s.join(' ')}` : null;
    if (r.length > 1) return null;
    if (OFF.has(r[0]) || r[0] === 'save') return r[0] === 'delete' ? 'delete' : 'finish';
    return r[0] === 'pause' ? 'pause' : r[0] === 'resume' || r[0] === 'continue' ? 'resume' : null;
  }
  if (n > 1 && got('yes') && only('yes', 'no')) return got('no') ? 'magic' : 'yes';
  if (got('good')) return n !== 2 ? null : got('night') ? 'bye' : got('morning', 'evening', 'afternoon') ? 'hello' : null;
  if (some(LIGHTS)) return !only(...LIGHTS, 'on', 'off', 'red') ? null : got('off') ? 'dark' : got('flash', 'emergency') ? 'sos' : got('red') ? 'red' : 'light';
  if (got('body')) return only('body', 'battery', 'how') ? 'body' : null;
  if (got('recovery')) return only('recovery', 'time', 'how') ? 'recovery' : null;
  if (got('sunrise', 'sunset', 'sun')) return only('sunrise', 'sunset', 'sun', 'time', 'set') ? 'sun' : null;
  if (got('tomorrow')) return got('weather') && only('tomorrow', 'weather') ? 'tomorrow' : null;
  if (got('volume') || only('up') || only('down')) return got('up') && only('volume', 'up') ? 'louder' : got('down') && only('volume', 'down') ? 'quieter' : null;
  if (got('plus')) return w.includes(1) && only('plus', 1) ? 'count' : null;
  if (got('count') && w.includes(1) && only('count', 1)) return 'count';
  if (only('song') || (got('how') && got('moon') && only('how', 'moon'))) return null;                  // "what song is this", "how far is the moon"
  if (only('how')) return 'how';
  if (got('how') && got('go') && only('how', 'go', 'today')) return 'distance';
  if (only('help')) return n > 1 ? 'sos' : 'help';
  if (only('shades')) return 'hello';
  if (only('today')) return 'date';
  if (got('no') && got('thanks') && only('no', 'thanks')) return 'no';
  if (got('back') && got('spot') && only('back', 'spot')) return 'back';
  if (got('random') && got('fact') && only('random', 'fact')) return 'fact';
  // one thing asked about, with nothing in the way but the words that go with it
  const r = n > 1 ? without('how', 'today', 'rate', 1, 'left', 'night') : w, what = new Set(r.map(x => ONE.get(x)));
  return what.size === 1 && !what.has(undefined) ? [...what][0] : null;
}
