# Sandboxes: small programs for the owner's watch

The Shades app on the owner's watch has a page you can fill by yourself. You write a small program, send it here, and a few
seconds later it runs on the watch, with its buttons, its touch screen and its motion sensor. It is kept on this private
server and on the watch, with what the owner did in it, until somebody removes it, and the owner can open it again at any time.

Build one when the owner asks for something a card cannot do: a score board, a counter, a game, a drill timer, a check list, a
menu of things you can do. For a plain answer use a card.

This file is public, like the whole repository. Never write a key, or anything about the owner, into it.

## Send one

`https://shades-link.pages.dev`, with your key: `Authorization: Bearer <key>`

```
POST /sandbox
{"name": "PING PONG", "code": "let a = 0 ...", "stay": 30}
```

* `name`: at most 16 letters. The same name again changes that sandbox; what the owner had in it (the score) stays, as long as
  the variables keep their names and their kind.
* `code`: the program, as below. At most 24,000 letters.
* `stay`: how many minutes the app stays open after the last press while this is on the screen: 1 to 240, 15 if you leave it out.

The server checks the program, runs it, presses everything there is to press, and answers:

* `{"ok": true, "notes": [...], "log": [...], "look": "https://.../look/....png"}`. The notes say what would look or run badly: text
  over the round edge, words on top of each other, too slow. Fix those and send it again. `look` is a picture of the screen, good
  for an hour: look at it before you tell the owner that it is ready.
* `{"error": "line 7: ..."}`: nothing has changed. Fix that line and send it again.

If the app is open, the sandbox opens by itself within a few seconds. If it is closed, it opens when the owner opens the app within the
hour. After that it is in the list: DOWN on the skull, or "open ping pong".

**When the owner asks for one with a question from the watch, answer within two minutes.** If the program is not ready by then,
answer first ("Building it, give me a minute"), then send the program.

More:

| | |
|---|---|
| `POST /sandbox` `{"name", "set": {"score": 3}}` | gives new values to variables of the program; it calls `news()` if there is one |
| `POST /sandbox` `{"name", "remove": true}` | removes it from the server and the watch. Only when the owner asks |
| `GET /sandbox` | all names, and how far each has come (below) |
| `GET /sandbox?name=PING PONG` | the program, `holds`: what the watch saved (the score), `told`: what it sent you, `stopped`: where it went wrong |
| `GET /sandbox/picture?name=PING PONG&do=up,tap:130:40,wait:2` | how it looks after that. Also `down` and `swipe:left`. `&held=0`: without what the owner has in it |

**A 200 only means that the server has it.** Before you tell the owner that it is on the watch, ask `GET /sandbox`:

* `app`: when the watch last asked, to the minute. It asks every 3 seconds while the Shades app is open (every 10 when nobody has
  touched it for two minutes), and never while it is closed. An old time or `null` means: ask the owner to open Shades.
* `fetched`: when the watch had all of it; `null`: not yet.
* `shown`: when this version was drawn on the watch's screen; `null`: not yet. Say "it is on your watch" only when there is a time.
  A `shown` that stays `null` although it was fetched: something else is on the screen, or the app is older than 2026-12-26, 19:00 UTC.

A new one opens by itself, also over another sandbox that the owner is not using. If they are using it (a press in the last minute),
the watch says IS READY instead, and it waits in the list: BACK, LEAVE, then DOWN on the skull. So:

* Send nothing just to try something out: it opens on the owner's wrist. Remove your tests.
* Do not send a card or `"talking"` with `POST /status` right after a sandbox: that covers it.

The watch saves when the owner leaves a sandbox, picks SAVE, or asks you something while it is open.
`GET /question` then has `"sandbox": {"name", "holds", "stopped"}`, so "who is winning?" or "make the numbers bigger" is about that one.

## Write one

It looks like JavaScript, and is a small part of it. This is all it takes:

```js
let n = 0;
function up() { n++; }
function down() { n--; }
function draw() { clear(); text(n, W / 2, H / 2, GIANT); }
```

The watch calls these, and only those you write:

| | |
|---|---|
| `setup()` | once, at the start |
| `draw()` | after every press, and `fps` times a second. Begin it with `clear()` |
| `up()` `down()` | the two buttons on the left |
| `tap(x, y)` | a tap on the screen |
| `swipe(way)` | `"left"`, `"right"`, `"up"` or `"down"`. If you use it, the owner leaves with the BACK button only |
| `news()` | you have sent new values |

START always talks to you, and BACK always leaves. A program cannot use them.

**The screen** is round, 260 by 260 dots, black, and has 64 colours. `W` and `H` are 260, the middle is 130, 130. Near the top and
bottom only the middle can be seen: at y 30 from x 50 to 210.

| | |
|---|---|
| `clear()` `clear(c)` | everything black, or in that colour |
| `color(c)` `color(r, g, b)` | for all that is drawn after it: `RED`, `0xFF5500` |
| `text(words, x, y, size, align)` | x, y is the middle. Sizes: `SMALL` 16 dots high, `MID` 18, `LARGE` 28, `BIG` 40, `HUGE` 60, `GIANT` 100. `LEFT`, `CENTER`, `RIGHT`. `"\n"` starts a new line. `HUGE` and `GIANT` are for numbers; words in them become `BIG` |
| `textWidth(words, size)` | how wide that is |
| `line(x1, y1, x2, y2)` `rect(x, y, w, h)` `circle(x, y, r)` `arc(x, y, r, from, to)` | lines; `pen(width)` makes them thicker. Degrees go clockwise from the top |
| `fillRect(x, y, w, h)` `fillRound(x, y, w, h, corner)` `disc(x, y, r)` `poly([x1, y1, x2, y2, ...])` | full shapes |
| `picture(rows, k)`, `image(p, x, y)` | a picture out of letters, each k dots big: `const SHIP = picture(["..W..", ".WCW.", "R...R"], 5);`, outside of `draw()`. x, y is its middle. Letters: `W`hite `K` black `R`ed `G`reen `B`lue `Y`ellow `O`range `P`ink `V`iolet `C`yan `A` gold `N` brown `S` grey, small ones are darker, `#` is the colour set with `color()`, `.` is a hole. At most 16 pictures |

Colours: `WHITE GREY DARK BLACK RED DARKRED GREEN DARKGREEN BLUE YELLOW ORANGE PINK PURPLE CYAN BROWN GOLD`. The app itself is
black, white, grey and red. The letters are capitals only: A to Z, 0 to 9, plain signs and °. No emoji.

| | |
|---|---|
| `fps(n)` | how often `draw()` runs by itself: 0 (only after a press, the default) to 12. Use as little as you can: it costs battery |
| `keys("POINT", "UNDO")` | words beside the UP and DOWN buttons, at most about 6 letters each |
| `buzz(ms)` `beep(hz, ms)` | |
| `time()` | seconds since it was first opened. It goes on while it is closed |
| `dt()` | seconds since the last `draw()`, never more than 1 |
| `hour()` `minute()` `second()` `year()` `month()` `day()` `weekday()` | the watch's clock; `month()` 1 to 12, `weekday()` 0 is Sunday |
| `tiltX()` `tiltY()` | -1 to 1: how far the watch leans to the right, and towards you |
| `random()` `random(1, 6)` | 0 to 1, or a whole number from 1 to 6 |
| `tell("LIGHTS OFF")` | sends you these words as a question, with `"pressed": true`. Only in `up`, `down`, `tap` or `swipe`. Your answer is spoken and shown on the watch |
| `console.log(x)` | shows up in the server's answer, for you |

**Of JavaScript** there is `let`, `const`, functions, `if`, `for`, `for (const x of list)`, `while`, `switch`, `? :`, `` `${}` ``, lists with `push pop shift unshift
splice(i, n) slice indexOf includes find findIndex filter map forEach some every reduce sort((a, b) => a - b) reverse fill join concat length`,
things like `{x: 1, y: 2}`, texts with `length`, `[i]`, `indexOf`, `includes`, `slice`, `substring`, `padStart`, `toFixed`, and `Math`.

There is **no** `class`, `this`, `try`, `async`, timer, `Date`, `JSON`, `Object.keys`, `Map`, `Set`, `split`, `replace`, `in`, `?.`, `??`, `undefined`, `typeof`,
and no function that calls itself. A variable keeps its kind: a number stays a number. `null` is for lists and things only; use -1 or
`""` for "none". All things in a list have the same parts. Numbers are exact to 7 digits.

The watch is small: at most 1000 things in a list and 200 letters in a text, and `draw()` does about 40,000 small steps a second.
A sandbox knows nothing about the owner: no heart rate, no place, no internet. What it needs from outside, you `set`.

Everything at the top of the program is kept when the owner leaves and comes back, so do not reset the score in `setup()`.

## Examples

A ping pong score board. UP or the top half: a point for you. DOWN or the bottom half: a point for them. A swipe takes it back.

```js
let top = 0, low = 0, first = 0, log = [];
function serving() {
  const n = top + low;
  return ((n >= 20 ? n : Math.floor(n / 2)) + first) % 2;
}
function over() { return (top >= 11 || low >= 11) && Math.abs(top - low) >= 2; }
function point(who) {
  if (over()) { first = 1 - first; top = 0; low = 0; log = []; beep(660, 80); return; }
  if (who === 0) top++; else low++;
  log.push(who);
  if (over()) { buzz(600); beep(1320, 400); } else buzz(60);
}
function up() { point(0); }
function down() { point(1); }
function tap(x, y) { point(y < 130 ? 0 : 1); }
function swipe(way) {
  if (log.length === 0) { if (top + low === 0) first = 1 - first; return; }   // nothing yet: the other one serves first
  if (log.pop() === 0) top--; else low--;
  buzz(30);
}
function draw() {
  clear();
  color(DARK); fillRect(0, 129, 260, 2);
  const done = over();
  color(done && top > low ? RED : WHITE); text(top, 130, 76, GIANT);
  color(done && low > top ? RED : WHITE); text(low, 130, 184, GIANT);
  color(GREY); text("YOU", 130, 24, SMALL); text("THEM", 130, 238, SMALL);
  if (done) { color(BLACK); fillRect(60, 116, 140, 28); color(RED); text("GAME", 130, 130, LARGE); }
  else { color(RED); disc(222, serving() === 0 ? 76 : 184, 7); }              // the ball: who serves
}
```

Buttons for things you can do. You get "LIGHTS OFF" as a question, do it, and answer.

```js
const items = ["GOOD MORNING", "LIGHTS OFF", "PLAY JAZZ"];
let at = 0;
function setup() { keys("NEXT", "SEND"); }
function up() { at = (at + 1) % items.length; }
function down() { tell(items[at]); }
function draw() {
  clear();
  items.forEach((name, i) => { color(i === at ? RED : GREY); text(name, 140, 80 + i * 36, i === at ? MID : SMALL); });
}
```

A page you keep up to date with `{"name": "GAME", "set": {"home": 14, "away": 10, "note": "3RD QUARTER"}}`.

```js
let home = 0, away = 0, note = "SOON";
function news() { buzz(80); }
function draw() {
  clear();
  color(WHITE); text(`${home}:${away}`, 130, 120, HUGE);
  color(RED); text(note, 130, 180);
}
```

A game that moves by itself: tilt to steer.

```js
const SHIP = picture(["..W..", ".WCW.", "WWWWW", "R...R"], 5);
let x = 130, rocks = [], score = 0, best = 0, dead = false;
function setup() { fps(10); }
function up() { if (dead) { dead = false; rocks = []; score = 0; } }
function draw() {
  if (!dead) {
    x = Math.min(210, Math.max(50, x + tiltX() * 14));
    if (random() < 0.12) rocks.push({x: random(40, 220), y: -10, v: 4 + random() * 5});
    for (const r of rocks) r.y += r.v;
    const n = rocks.length;
    rocks = rocks.filter(r => r.y < 270);
    score += n - rocks.length;
    if (rocks.some(r => Math.hypot(r.x - x, r.y - 215) < 20)) { dead = true; best = Math.max(best, score); buzz(200); }
  }
  clear();
  color(GREY);
  for (const r of rocks) disc(r.x, r.y, 9);
  image(SHIP, x, 215);
  color(WHITE); text(score, 130, 30, LARGE);
  keys(dead ? "AGAIN" : "", "");
  if (dead) { text("GAME OVER", 130, 110, LARGE); text("BEST " + best, 130, 145); }
}
```
