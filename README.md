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
| Internet outages | Cloudflare Radar API | 5 min | Needs a free token, entered once in the key box (top right). Stored only in this browser. Radar data is CC BY-NC 4.0 |

A satellite view is in `satellite.html`. It shows NASA GIBS true-colour tiles on a flat map, loading only the tiles in view.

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

## Not built, and why

- Plane weather (METAR): aviationweather.gov says cross-origin requests are not permitted, so the browser can't read it directly. It would need a proxy.
- Lightning strikes: Blitzortung does not allow third-party use of its raw data. Lightning maps are allowed with attribution, but a data layer is not.
- Wildfires (NASA FIRMS) and air quality (AirNow): need their own keys. Add them to `KEY_DEFS` in `src/keys.js` and a layer module to use them.
- Ship tracking (AIS): needs an SDR on a laptop, so it can't run in the browser alone.
- Tides and some NOAA data: NOAA's tide service has blocked browser requests in the past. Not tested here.

## Known limits

- Browsers can only read a feed if the site allows it. If a layer shows an error, the site may not allow browser access.
- No API keys are in this repo. Keys are entered in the browser and stored in its localStorage. Any script on this site can read that storage, so only add trusted third-party scripts.
- Lint and browser screenshot tests are not set up yet.
- Not tested here: whether each feed and tile server allows browser requests. Test each one in Safari.
