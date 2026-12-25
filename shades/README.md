# Shades server

A private message box between the Shades assistant and its watch app (fenix8-face repo, `shades/`). It has nothing to do with Live Globe's planes.

- `store/`: a Cloudflare Worker with one Durable Object. It holds the latest status and the latest card or filtered photo for 15 minutes, nothing older, and has no address of its own.
- `site/`: the Pages project in front of it (`shades-link.pages.dev`), which passes on four paths.
- `store/filter.js`: the hologram and retro pixel filter. The photo itself is never saved, only the 96 x 66 block picture.
- Two random keys: the watch's can only read, the assistant's can only write. This repo is public and holds only their SHA-256 fingerprints. To change a key, make a new 64-character hex one, put its fingerprint in `store/worker.js` and deploy.
- `node --test shades/test.mjs` tests it. A push that changes this folder deploys it (`.github/workflows/shades-deploy.yml`).
