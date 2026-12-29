import {DurableObject} from 'cloudflare:workers';
import * as sat from 'satellite.js';
import {Keeper} from './sats.js';

export default {fetch: () => new Response('not found', {status: 404})};

export class Sats extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    sql.exec('CREATE TABLE IF NOT EXISTS part (i INTEGER PRIMARY KEY, s TEXT)');
    this.keeper = new Keeper({
      sat, from: env.FROM, later: (p) => ctx.waitUntil(p),
      load: () => sql.exec('SELECT s FROM part ORDER BY i').toArray().map((x) => x.s),
      save: (parts) => ctx.storage.transactionSync(() => {
        sql.exec('DELETE FROM part');
        parts.forEach((s, i) => sql.exec('INSERT INTO part VALUES (?, ?)', i, s));
      }),
    });
  }
  async fetch(request) {
    const [, what, la, lo] = /^\/(sats|junk)\/(-?\d+)_(-?\d+)$/.exec(new URL(request.url).pathname);
    const {status, body} = await this.keeper.square(Number(la), Number(lo), Date.now() / 1000, what === 'junk');
    return new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
  }
}
