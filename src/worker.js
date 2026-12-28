import { DurableObject } from "cloudflare:workers";
import { fresh, join, act, view, Oops } from "./game.js";

const QUIET = 25_000;              // no ping for this long: shown as offline
const TICK = 10_000;
const FORGET = 12 * 60 * 60_000;   // an unused table clears itself after 12 hours

export default {
  fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname !== "/ws") return new Response("Not found", { status: 404 });
    if (req.headers.get("Upgrade") !== "websocket") return new Response("WebSocket only", { status: 426 });
    const room = (url.searchParams.get("room") || "main").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 24) || "main";
    return env.ROOM.get(env.ROOM.idFromName(room)).fetch(req);
  },
};

/** One table. State is written to disk after every change, so restarts lose nothing. */
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    ctx.blockConcurrencyWhile(async () => {
      this.s = (await ctx.storage.get("s")) ?? fresh();
      this.at = (await ctx.storage.get("at")) ?? 0;
    });
  }

  async fetch() {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id: null, at: Date.now() });
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + TICK);
    return new Response(null, { status: 101, webSocket: client });
  }

  seen(ws) {
    return Math.max(ws.deserializeAttachment()?.at ?? 0, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0);
  }
  online(except) {
    const now = Date.now(), set = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      const id = ws.deserializeAttachment()?.id;
      if (id && ws !== except && ws.readyState === 1 && now - this.seen(ws) < QUIET) set.add(id);
    }
    return set;
  }
  send(ws, msg) { try { ws.send(JSON.stringify(msg)); } catch { /* already gone */ } }

  broadcast(except) {
    const online = this.online(except);
    this.shown = [...online].sort().join();
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (!a?.id || ws === except) continue;
      if (this.s.players.some((p) => p.id === a.id)) this.send(ws, { t: "state", v: view(this.s, a.id, online) });
      else { ws.serializeAttachment({ ...a, id: null }); this.send(ws, { t: "out" }); }
    }
  }
  async save() {
    this.at = Date.now();
    await this.ctx.storage.put({ s: this.s, at: this.at });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== "string" || raw.length > 2000 || raw === "ping") return;
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== "object") return;
    const a = ws.deserializeAttachment();
    try {
      if (m.t === "join") {
        if (Date.now() - this.at > FORGET && !this.online().size) this.s = fresh();
        if (!m.name && !this.s.players.some((p) => p.token === m.token)) return this.send(ws, { t: "out" });
        const p = join(this.s, m, this.online());
        ws.serializeAttachment({ id: p.id, at: Date.now() });
        this.send(ws, { t: "you", token: p.token, name: p.name });
      } else if (m.t === "act" && a.id) {
        ws.serializeAttachment({ ...a, at: Date.now() });
        act(this.s, a.id, m, this.online());
      } else return;
      await this.save();
      this.broadcast();
    } catch (e) {
      if (!(e instanceof Oops)) console.error(e);
      this.send(ws, { t: "err", msg: e instanceof Oops ? e.message : "Something went wrong. Try again." });
    }
  }

  webSocketClose(ws) { try { ws.close(); } catch {} this.broadcast(ws); }
  webSocketError(ws) { this.broadcast(ws); }

  async alarm() {
    const all = this.ctx.getWebSockets();
    for (const ws of all) if (Date.now() - this.seen(ws) > QUIET * 3) try { ws.close(4000, "quiet"); } catch {}
    if ([...this.online()].sort().join() !== this.shown) this.broadcast();
    if (all.length) await this.ctx.storage.setAlarm(Date.now() + TICK);
  }
}
