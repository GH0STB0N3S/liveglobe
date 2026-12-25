# Shades server

A private message box between the Shades assistant and its watch app (fenix8-face repo, `shades/`). It has nothing to do with Live Globe's planes.

- `store/`: a Cloudflare Worker with one Durable Object. It holds the latest status and the latest card or filtered photo for 15 minutes, nothing older, and has no address of its own.
- `site/`: the Pages project in front of it (`shades-link.pages.dev`), which passes on six paths.
- `store/filter.js`: the hologram and retro pixel filter. The photo itself is never saved, only the 96 x 66 block picture.
- Two random keys: the watch's reads and asks its own questions, the assistant's can only write. This repo is public and holds only their SHA-256 fingerprints. To change a key, make a new 64-character hex one, put its fingerprint in `store/worker.js` and deploy.
- `POST /status` takes an optional `ms` with `"talking"` (500 to 120000): how long the spoken answer lasts. The watch then stops exactly at its end; `GET /watch` gives the milliseconds left as `e`. Without it, talking ends after 30 seconds.
- `store/voice.js`: the watch's own voice, with the watch's key. It is a separate assistant from the one on the glasses: it has no internet and none of its memory, messages or accounts, and it never touches the glasses' status.
  - `POST /ask?t=14:05&d=2026-12-25&w=Fri&u=us` (the watch's time and, with `u=us`, feet and Fahrenheit) with a short recording (Ogg/Opus or WAV, 200 bytes to 200 KB) answers `{"h": what it heard, "a": the answer, "c": a card if there is one, "v": voice number or 0}`, or an `"x"` with what to show when there is no answer.
  - `GET /voice?v=N&i=0`, then `i=1` and so on, gives the speech in 8000-byte pieces; a shorter one is the last. `&f=wav` gives WAV instead of Ogg/Opus.
  - It runs on Cloudflare's Workers AI and stops for the day (`DAILY LIMIT`) at an estimated 8,000 of the 10,000 free units, counted before each call. The day starts at 00:00 UTC. Only this worker's use is counted.
  - The recording is dropped once it is turned into text. The last answer's speech and the last three questions and answers stay in memory for 5 minutes at most. Nothing said is saved or logged; only the day's use, a number, is stored.
- `lab/`: server parts of experiments (loudness for the jaw, AI pictures and Spanish by voice, a connector for assistants). The live server does not use them. The watch parts are in the fenix8-face repo, `shades/lab/`.
- `node --test shades/test.mjs` tests it. A push that changes this folder deploys it (`.github/workflows/shades-deploy.yml`).
