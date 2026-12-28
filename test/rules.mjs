// Plays thousands of random games and checks the rules and the secrecy of each phone's view.
import assert from "node:assert/strict";
import { fresh, join, act, view, keyOf, TEAMS, SIZES, failsNeeded, Oops } from "../src/game.js";
const R = (n) => Math.floor(Math.random() * n), pick = (a) => a[R(a.length)];
const evil = (r) => ["assassin", "morgana", "mordred", "oberon", "minion"].includes(r);
const tally = {};
for (let run = 0; run < 6000; run++) {
  const n = 5 + (run % 6), s = fresh(), on = new Set(), ids = [];
  for (let i = 0; i < n; i++) { const p = join(s, { name: "P" + i }, on); ids.push(p.id); on.add(p.id); }
  const go = (id, a, x = {}) => act(s, id, { a, k: keyOf(s), ...x }, on), host = s.host;
  assert.equal(host, ids[0]);
  if (run % 2) go(host, "set", { o: "lady", on: true });
  if (run % 5 === 0) for (const o of ["percival", "morgana", "mordred", "oberon"]) go(host, "set", { o, on: R(2) === 1 });
  try { go(host, "start"); } catch (e) { assert(e instanceof Oops && /Too many evil/.test(e.message)); continue; }
  const roles = s.g.roles, late = join(s, { name: "Late" }, on);
  assert(late.spec); assert.equal(view(s, late.id, on).secret, undefined);
  assert.equal(ids.filter((i) => evil(roles[i])).length, TEAMS[n][1]);
  const check = () => {
    for (const id of ids) {
      const v = view(s, id, on), txt = JSON.stringify(v), r = roles[id];
      assert(!txt.includes(s.players[0].token));
      const sees = v.secret.sees.map((x) => x.id).sort(), want = ids.filter((x) => x !== id && (
        r === "merlin" ? evil(roles[x]) && roles[x] !== "mordred" : r === "percival" ? ["merlin", "morgana"].includes(roles[x]) :
        evil(r) && r !== "oberon" ? evil(roles[x]) && roles[x] !== "oberon" : false)).sort();
      assert.deepEqual(sees, want);
      if (!["end", "assassin"].includes(s.phase)) assert.deepEqual(v.g.shown, {});
      if (s.phase === "assassin") assert(!Object.values(v.g.shown).includes("merlin"));
      assert(!("votes" in v.g) && !("cards" in v.g) && !("roles" in v.g));
    }
    assert.deepEqual(view(s, late.id, on).secret, undefined);
  };
  let steps = 0;
  while (s.phase !== "end") {
    assert(++steps < 500); check();
    const g = s.g;
    if (s.phase === "reveal") for (const i of ids) go(i, "ready");
    else if (s.phase === "propose") {
      const L = g.seats[g.leader], size = SIZES[n][g.quest];
      assert.throws(() => go(ids.find((i) => i !== L), "pick", { id: L }), Oops);
      while (g.draft.length < size) { const c = pick(ids); if (!g.draft.includes(c)) go(L, "pick", { id: c }); }
      go(L, "propose");
    } else if (s.phase === "vote") {
      const h = g.history.length, k = keyOf(s), bias = run % 7 === 0 ? 0.2 : 0.65; let yes = 0;
      for (const i of ids) { const y = Math.random() < bias; yes += y; act(s, i, { a: "vote", k, yes: y }, on); }
      assert.equal(g.history.length, h + 1); assert.equal(g.history[h].approved, yes > n / 2);
    } else if (s.phase === "quest") {
      const q = g.quest, team = [...g.draft], k = keyOf(s); let f = 0;
      for (const i of team) {
        if (!evil(roles[i])) assert.throws(() => act(s, i, { a: "card", k, c: "fail" }, on), Oops);
        const c = evil(roles[i]) && R(2) ? "fail" : "success"; f += c === "fail"; act(s, i, { a: "card", k, c }, on);
      }
      assert.equal(g.results[q].fails, f); assert.equal(g.results[q].success, f < failsNeeded(n, q));
    } else if (s.phase === "lady") { const H = g.lady.holder, t = pick(ids.filter((i) => !g.lady.used.includes(i))); go(H, "lady", { id: t }); assert.equal(g.lady.holder, t); }
    else if (s.phase === "assassin") { const A = ids.find((i) => roles[i] === "assassin"); go(A, "stab", { id: pick(ids.filter((i) => !evil(roles[i]))) }); }
  }
  tally[s.g.winner + ": " + s.g.reason.replace(/P\d+/, "X")] = (tally[s.g.winner + ": " + s.g.reason.replace(/P\d+/, "X")] || 0) + 1;
  // Coming back: by key, by name when offline, refused when that seat is in use.
  const p0 = s.players[0];
  assert.equal(join(s, { token: p0.token }, on).id, p0.id);
  assert.throws(() => join(s, { name: " p0 " }, on), Oops);
  on.delete(p0.id); assert.equal(join(s, { name: "p0" }, on).id, p0.id);
  go(ids[1], "claimHost"); assert.equal(s.host, ids[1]);
  go(ids[1], "lobby"); assert.equal(s.phase, "lobby");
  assert.equal(s.players.filter((p) => !p.spec).length, Math.min(10, n + 1));
}
console.log("All games passed.", tally);
