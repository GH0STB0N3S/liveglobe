// The owner's Govee lights, for the remote on the watch. The key of the Govee account is a secret of this server (GOVEE_API_KEY); the
// watch never sees it. Kept: the list of lights, so that a tap does not have to ask for it first. Nothing is logged.
//   GET  /lights                    {"l": [[id, name, on, brightness, colour, can], ...]}   on: 1, 0, or -1 when it does not answer;
//                                   can: 1 colours + 2 warm and cool white + 4 scenes
//   GET  /lights?i=ID&scenes=1      {"s": [name, ...]}
//   POST /lights?i=ID&do=on|off|bright|rgb|white|scene&v=N      {"ok": 1}      ID "all": every light
// Anything that goes wrong: {"x": words for the watch}
import {clean} from './text.js';

const API = 'https://openapi.api.govee.com/router/api/v1/';
export const LIST_MS = 10 * 60 * 1000, MOST = 24, SCENES = 40;
const WAIT_MS = 8000;
const CAP = 'devices.capabilities.';
const DO = {
  on: () => ['on_off', 'powerSwitch', 1], off: () => ['on_off', 'powerSwitch', 0],
  bright: v => v >= 1 && v <= 100 && ['range', 'brightness', v],
  rgb: v => v >= 0 && v <= 0xFFFFFF && ['color_setting', 'colorRgb', v],
  white: v => v >= 1000 && v <= 10000 && ['color_setting', 'colorTemperatureK', v],
};
class Trouble extends Error {}

export class Lights {
  constructor(db, key, now, ask = (...a) => fetch(...a)) { Object.assign(this, {db, key, now, ask, scenes: new Map()}); }

  async handle(posted, q) {
    try {
      if (!this.key) throw new Trouble('NO KEY');
      if (!posted) return q.has('scenes') ? {s: (await this.named(q.get('i'))).map(x => x.name)} : {l: await this.all()};
      const v = /^\d{1,8}$/.test(q.get('v') ?? '') ? Number(q.get('v')) : -1, what = q.get('do');
      if (what === 'scene') {
        const s = (await this.named(q.get('i')))[v];
        if (!s) throw new Trouble('NO SUCH SCENE');
        await this.tell(await this.one(q.get('i')), s.cap);
        return {ok: 1};
      }
      const cap = Object.hasOwn(DO, what) && DO[what](v);
      if (!cap) throw new Trouble('NOT UNDERSTOOD');
      const to = q.get('i') === 'all' ? await this.list() : [await this.one(q.get('i'))];
      const done = await Promise.allSettled(to.map(d => this.tell(d, {type: CAP + cap[0], instance: cap[1], value: cap[2]})));
      const bad = done.filter(r => r.status === 'rejected');
      // one that is unplugged does not spoil it for the others
      if (bad.length === done.length) throw bad[0]?.reason ?? new Trouble('NO LIGHTS');
      return bad.length ? {ok: 1, bad: bad.length} : {ok: 1};
    } catch (e) { return {x: e instanceof Trouble ? e.message : 'GOVEE IS SILENT'}; }
  }

  async call(path, payload) {
    const r = await this.ask(API + path, {
      method: payload ? 'POST' : 'GET', signal: AbortSignal.timeout(WAIT_MS),
      headers: {'Govee-API-Key': this.key, 'Content-Type': 'application/json'},
      body: payload && JSON.stringify({requestId: crypto.randomUUID(), payload}),
    });
    const d = await r.json().catch(() => ({})), code = r.ok ? d.code ?? 200 : r.status;
    if (code === 401 || code === 403) throw new Trouble('WRONG KEY');
    if (code === 429) throw new Trouble('TOO FAST, WAIT');
    if (code !== 200) throw new Trouble('GOVEE ERROR ' + code);
    return d;
  }
  tell(d, capability) { return this.call('device/control', {sku: d.sku, device: d.device, capability}); }

  // what can be dimmed is a light; plugs, fans and groups are not
  async list(fresh) {
    const had = await this.db.get('lights');
    if (had && !fresh && this.now() - had.at < LIST_MS) return had.l;
    const all = (await this.call('user/devices')).data ?? [], l = [], ids = new Set();
    for (const d of all) {
      const has = n => (d.capabilities ?? []).some(c => c.instance === n);
      if (!has('powerSwitch') || !has('brightness') || l.length >= MOST) continue;
      let id = String(d.device).replace(/[^0-9A-Za-z]/g, '').slice(-4).toLowerCase();
      while (ids.has(id) || id === 'all') id += 'x';
      ids.add(id);
      l.push({id, sku: d.sku, device: d.device, name: clean(d.deviceName || d.sku, 18) || 'LIGHT', can: (has('colorRgb') ? 1 : 0) + (has('colorTemperatureK') ? 2 : 0) + (has('lightScene') ? 4 : 0)});
    }
    await this.db.put('lights', {at: this.now(), l});
    return l;
  }
  async one(id) {
    const find = l => l.find(d => d.id === id), d = find(await this.list()) ?? find(await this.list(true));
    if (!d) throw new Trouble('NO SUCH LIGHT');
    return d;
  }
  async all() {
    const l = await this.list(true);
    return Promise.all(l.map(async d => {
      const s = {};
      try { for (const c of (await this.call('device/state', {sku: d.sku, device: d.device})).payload?.capabilities ?? []) s[c.instance] = c.state?.value; } catch { s.online = false; }
      const n = v => Number.isInteger(v) ? v : 0;
      return [d.id, d.name, s.online === false ? -1 : n(s.powerSwitch), n(s.brightness), n(s.colorRgb), d.can];
    }));
  }
  async named(id) {
    const d = await this.one(id);
    if (!this.scenes.has(id)) {
      const caps = (await this.call('device/scenes', {sku: d.sku, device: d.device})).payload?.capabilities ?? [], out = [];
      for (const c of caps) if (c.instance === 'lightScene') for (const o of c.parameters?.options ?? []) {
        if (out.length < SCENES) out.push({name: clean(o.name, 18) || 'SCENE', cap: {type: c.type, instance: c.instance, value: o.value}});
      }
      this.scenes.set(id, out);
    }
    return this.scenes.get(id);
  }
}
