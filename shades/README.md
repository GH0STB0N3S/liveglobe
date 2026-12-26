# Shades server

A private message box between the Shades assistant and its watch app (fenix8-face repo, `shades/`). It has nothing to do with Live Globe's planes.

- `store/`: a Cloudflare Worker with one Durable Object. It holds the latest status and the latest card or filtered photo for 15 minutes, nothing older, and has no address of its own.
- `site/`: the Pages project in front of it (`shades-link.pages.dev`), which passes on eight paths and keeps the bell (below).
- `store/filter.js`: the hologram and retro pixel filter. The photo itself is never saved, only the 96 x 66 block picture.
- Two random keys: the watch's reads and asks questions, the assistant's writes and fetches the question the watch is waiting on. This repo is public and holds only their SHA-256 fingerprints. To change a key, make a new 64-character hex one, put its fingerprint in `store/worker.js` and deploy. The bell's code works the same way (32 characters, `site/public/_worker.js`).
- `POST /status` takes an optional `ms` with `"talking"` (500 to 120000): how long the spoken answer lasts. The watch then stops exactly at its end; `GET /watch` gives the milliseconds left as `e`. Without it, talking ends after 30 seconds.
- `store/call.js`: calling the real Shades from the watch, like a radio, without the glasses.
  - The watch sends `POST /ask?to=shades` with a recording and gets `{"h": what was heard, "q": number}`. The bell rings.
  - `GET /bell/<code>?after=N` answers `{"summoned": true or false, "n": N}` as soon as it rings, or after 25 seconds (`&wait=S`, 0 to 50). It is for the assistant's small script, which cannot keep a key: the code opens nothing else. With `after`, the last `n` it got, one call never wakes the assistant twice. The store sleeps while the script waits, so listening day and night costs about 3,500 of the 100,000 free requests a day.
  - `GET /question` (assistant key) gives `{"n", "text", "when"}`; `?audio=1` the recording itself.
  - `POST /answer` (assistant key) takes `{"n", "text", "audio", "card"}`: the words, and the spoken answer as MP3, WAV or Ogg/Opus in base64, 45 seconds at most. Without `audio` the server speaks the text.
  - The watch asks `GET /watch?q=N` until `r` holds the answer. When nobody is at the bell the watch's own voice answers at once; when the assistant takes too long (12 seconds without a listener, 45 without a visit, 2 minutes without an answer) it does so then. Both say so: `"away": 1`.
- `store/sound.js` and `store/codec/`: turn any of those files into what the watch plays (Ogg/Opus, 16 kHz) and measure the jaw's movement from the sound, one digit for every 50 ms. The codec is libopus and miniaudio compiled to WebAssembly; `build.sh` says how.
- `store/voice.js`: the watch's own voice, with the watch's key. It is a separate assistant from the one on the glasses: it has no internet and none of its memory, messages or accounts, and it never touches the glasses' status.
  - `POST /ask?t=14:05&d=2026-12-25&w=Fri&u=us` (the watch's time and, with `u=us`, feet and Fahrenheit) with a short recording (Ogg/Opus or WAV, 200 bytes to 200 KB) answers `{"h": what it heard, "a": the answer, "c": a card if there is one, "v": voice number or 0}`, or an `"x"` with what to show when there is no answer. A long recording can come in parts: `&id=` a number for the recording, `&at=` where the part begins, `&all=` the whole size; every part but the last gets `{"at": how much has come}`.
  - `GET /voice?v=N&i=0`, then `i=1` and so on, gives the speech in 8000-byte pieces; a shorter one is the last. `&f=wav` gives WAV instead of Ogg/Opus, and `&j=1` puts the jaw's movement in front: two bytes with the number of digits, then the digits.
  - It runs on Cloudflare's Workers AI and stops for the day (`DAILY LIMIT`) at an estimated 8,000 of the 10,000 free units, counted before each call. The day starts at 00:00 UTC. Only this worker's use is counted.
  - The recording is dropped once it is turned into text. The last answer's speech and the last three questions and answers stay in memory for 5 minutes at most. Nothing said is saved or logged; only the day's use, a number, is stored.
- `lab/`: server parts of experiments (AI pictures and Spanish by voice, a connector for assistants). The live server does not use them. The watch parts are in the fenix8-face repo, `shades/lab/`.
- `node --test shades/test.mjs` tests it. A push that changes this folder deploys it (`.github/workflows/shades-deploy.yml`).
