# Live Globe

A live 3D globe of aircraft, earthquakes, US weather alerts and the ISS. Static site, no build step. Works as a Home Screen web app on iPhone.

## Run it

Serve the folder with any static server, then open it in a browser:

```
python3 -m http.server 8000
```

Or host it on GitHub Pages or Cloudflare Pages. Nothing needs to be built.

On iPhone, open the page in Safari, tap Share, then Add to Home Screen.

## Layers

| Layer | Source | Refresh | Notes |
| --- | --- | --- | --- |
| Earthquakes (past hour) | USGS GeoJSON feed | 60 s | Public domain |
| Aircraft (ADS-B) | adsb.lol public API | 10 s | Center and radius are editable. Personal, non-commercial use |
| US weather alerts | NWS API | 2 min | Alerts without a shape are skipped |
| ISS position | wheretheiss.at | 5 s | |

## Code layout

- `index.html`: the page shell.
- `styles.css`: layout and panel styles.
- `src/app.js`: entry point. Starts and stops layer timers and pauses while the page is hidden.
- `src/globe.js`: the only module that touches the globe.gl global.
- `src/ui.js`: the layer panel. Uses DOM calls only, never HTML from feed data.
- `src/feed.js`: fetches a JSON feed with a timeout and a cancel signal.
- `src/layers/`: one file per data source. Each has a `url()` and a `parse()`, and `parse()` is pure, so it can be tested.
- `src/util.js`: shared helpers.
- `tests/`: tests for the parsers and the fetch wrapper. Run with `npm test`.

## Known limits

- Browsers can only read a feed if the site allows it. If a layer shows an error, the site may not allow browser access.
- No API keys are in this repo. Feeds that need a key should read it from the browser or a server, never from the code.
- Lint and browser screenshot tests are not set up yet.
