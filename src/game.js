// Avalon rules. No networking here, so it can be tested on its own.
export const TEAMS = { 5: [3, 2], 6: [4, 2], 7: [4, 3], 8: [5, 3], 9: [6, 3], 10: [6, 4] };
export const SIZES = {
  5: [2, 3, 2, 3, 3], 6: [2, 3, 4, 3, 4], 7: [2, 3, 3, 4, 4],
  8: [3, 4, 4, 5, 5], 9: [3, 4, 4, 5, 5], 10: [3, 4, 4, 5, 5],
};
const EVIL = new Set(["assassin", "morgana", "mordred", "oberon", "minion"]);
const OPTIONS = ["percival", "morgana", "mordred", "oberon", "lady"];
const MAX_PLAYERS = 10, MAX_PEOPLE = 30;

export class Oops extends Error {}
const need = (ok, msg) => { if (!ok) throw new Oops(msg); };
const isEvil = (role) => EVIL.has(role);
export const failsNeeded = (n, quest) => (n >= 7 && quest === 3 ? 2 : 1);

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function rand(n) {
  // Rejection sampling keeps every value equally likely.
  const limit = Math.floor(2 ** 32 / n) * n;
  const b = new Uint32Array(1);
  do crypto.getRandomValues(b); while (b[0] >= limit);
  return b[0] % n;
}

export function recommended(n) {
  return { percival: true, morgana: true, mordred: n >= 9, oberon: n === 7 || n === 10, lady: false };
}
export function fresh() {
  return { phase: "lobby", gameNo: 0, host: null, players: [], auto: true, settings: recommended(5), g: null, notice: null };
}

export const cleanName = (s) => String(s ?? "").normalize("NFKC").replace(/[\p{C}\s]+/gu, " ").trim().slice(0, 16).trim();
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const seated = (s) => s.players.filter((p) => !p.spec);
const find = (s, id) => s.players.find((p) => p.id === id);
const nameOf = (s, id) => find(s, id)?.name ?? "?";

function sync(s) {
  if (s.phase !== "lobby") return;
  // Watchers move into free seats as soon as there is no game running.
  for (const p of s.players) if (p.spec && seated(s).length < MAX_PLAYERS) p.spec = false;
  if (!find(s, s.host)) s.host = seated(s)[0]?.id ?? null;
  if (s.auto) s.settings = { ...recommended(seated(s).length), lady: s.settings.lady };
}

/** Sit down, or come back. Returns the player. `online` is the set of connected player ids. */
export function join(s, { token, name }, online) {
  if (token) {
    const p = s.players.find((x) => x.token === token);
    if (p) return p;
  }
  name = cleanName(name);
  need(name, "Enter your name to join.");
  const old = s.players.find((p) => same(p.name, name));
  if (old) {
    // Same name, no saved key: a new browser or cleared storage. Only an empty seat can be taken back.
    need(!online.has(old.id), `${old.name} is already connected. If that is you, close the other page and try again in 30 seconds. Otherwise pick another name.`);
    if (s.phase !== "lobby") s.notice = `${old.name} came back on a different browser.`;
    return old;
  }
  need(s.players.length < MAX_PEOPLE, "This table is full.");
  const p = { id: crypto.randomUUID().slice(0, 8), token: crypto.randomUUID(), name, spec: s.phase !== "lobby" || seated(s).length >= MAX_PLAYERS };
  s.players.push(p);
  sync(s);
  return p;
}

export function setupProblem(s) {
  const n = seated(s).length;
  if (n < 5) return `${5 - n} more ${n === 4 ? "player" : "players"} needed`;
  const o = s.settings, special = 1 + !!o.morgana + !!o.mordred + !!o.oberon, evil = TEAMS[n][1];
  if (special > evil) return `Too many evil roles: ${n} players have ${evil} evil seats, including the Assassin`;
  return null;
}

export const keyOf = (s) => (s.g ? `${s.gameNo}.${s.g.quest}.${s.g.attempt}.${s.phase}` : `${s.gameNo}.lobby`);

function start(s) {
  const problem = setupProblem(s);
  need(!problem, problem);
  const seats = seated(s).map((p) => p.id), n = seats.length, [good, evil] = TEAMS[n], o = s.settings;
  const g1 = ["merlin", ...(o.percival ? ["percival"] : [])];
  const e1 = ["assassin", ...["morgana", "mordred", "oberon"].filter((r) => o[r])];
  while (g1.length < good) g1.push("servant");
  while (e1.length < evil) e1.push("minion");
  const deck = shuffle([...g1, ...e1]), leader = rand(n);
  s.gameNo++;
  s.phase = "reveal";
  s.notice = null;
  s.g = {
    seats, roles: Object.fromEntries(seats.map((id, i) => [id, deck[i]])), ready: [], leader, quest: 0, attempt: 1,
    draft: [], votes: {}, cards: {}, results: [], history: [],
    lady: o.lady ? { holder: seats[(leader + n - 1) % n], used: [seats[(leader + n - 1) % n]], log: [] } : null,
    winner: null, reason: "", target: null,
  };
}

function propose(s) { s.phase = "propose"; s.g.draft = []; s.g.votes = {}; s.g.cards = {}; }
function finish(s, winner, reason) { s.phase = "end"; s.g.winner = winner; s.g.reason = reason; }
function nextQuest(s) { const g = s.g; g.quest++; g.attempt = 1; g.leader = (g.leader + 1) % g.seats.length; propose(s); }

function countVotes(s) {
  const g = s.g, n = g.seats.length;
  const yes = Object.values(g.votes).filter(Boolean).length, approved = yes * 2 > n;
  g.history.push({ quest: g.quest, attempt: g.attempt, leader: g.seats[g.leader], team: g.draft, votes: g.votes, approved });
  if (approved) { s.phase = "quest"; g.cards = {}; return; }
  if (g.attempt === 5) return finish(s, "evil", "Five teams in a row were rejected.");
  g.attempt++;
  g.leader = (g.leader + 1) % n;
  propose(s);
}

function countCards(s) {
  const g = s.g, n = g.seats.length;
  const fails = Object.values(g.cards).filter((c) => c === "fail").length;
  g.results.push({ team: g.draft, fails, success: fails < failsNeeded(n, g.quest) });
  g.cards = {};
  const won = g.results.filter((r) => r.success).length, lost = g.results.length - won;
  if (lost === 3) return finish(s, "evil", "Three quests failed.");
  if (won === 3) { s.phase = "assassin"; return; }
  if (g.lady && g.quest >= 1) { s.phase = "lady"; return; }
  nextQuest(s);
}

function toLobby(s) { s.phase = "lobby"; s.g = null; s.notice = null; sync(s); }

/** Apply one action from player `id`. Throws Oops with a message for that player only. */
export function act(s, id, m, online) {
  const me = find(s, id), g = s.g;
  need(me, "You are not at this table.");
  const hostOnly = () => need(s.host === id, "Only the host can do that.");

  if (m.a === "claimHost") {
    need(!online.has(s.host), "The host is still connected.");
    s.host = id;
    return;
  }
  // A tap that arrives after the game has moved on is dropped.
  if (m.k !== keyOf(s)) return;

  switch (m.a) {
    case "set":
      hostOnly(); need(s.phase === "lobby" && OPTIONS.includes(m.o), "Not now.");
      s.settings = { ...s.settings, [m.o]: !!m.on };
      if (m.o !== "lady") s.auto = false;
      return;
    case "auto": hostOnly(); s.auto = true; sync(s); return;
    case "move": {
      hostOnly(); need(s.phase === "lobby", "Not now.");
      const i = s.players.findIndex((p) => p.id === m.id);
      if (i > 0) [s.players[i - 1], s.players[i]] = [s.players[i], s.players[i - 1]];
      return;
    }
    case "kick":
      hostOnly(); need(s.phase === "lobby" && m.id !== id, "Not now.");
      s.players = s.players.filter((p) => p.id !== m.id); sync(s); return;
    case "leave":
      need(s.phase === "lobby" || me.spec, "Finish the game first. You can close the page and come back any time.");
      s.players = s.players.filter((p) => p.id !== id); sync(s);
      if (!find(s, s.host)) s.host = s.players[0]?.id ?? null;
      return;
    case "start": hostOnly(); need(s.phase === "lobby", "Not now."); start(s); return;
    case "lobby": hostOnly(); if (g) toLobby(s); return;
  }

  need(g && g.seats.includes(id), "You are watching this game.");
  const leader = g.seats[g.leader], n = g.seats.length;
  const isSeat = (x) => need(g.seats.includes(x), "Pick a player at the table.");
  switch (m.a) {
    case "ready":
      if (s.phase !== "reveal") return;
      if (!g.ready.includes(id)) g.ready.push(id);
      if (g.ready.length === n) propose(s);
      return;
    case "pick": {
      if (s.phase !== "propose") return;
      need(id === leader, "Only the leader picks the team."); isSeat(m.id);
      if (g.draft.includes(m.id)) g.draft = g.draft.filter((x) => x !== m.id);
      else { need(g.draft.length < SIZES[n][g.quest], `This quest takes ${SIZES[n][g.quest]} players. Remove someone first.`); g.draft = [...g.draft, m.id]; }
      return;
    }
    case "propose":
      if (s.phase !== "propose") return;
      need(id === leader, "Only the leader picks the team.");
      need(g.draft.length === SIZES[n][g.quest], `Pick ${SIZES[n][g.quest]} players.`);
      s.phase = "vote"; g.votes = {};
      return;
    case "vote":
      if (s.phase !== "vote" || id in g.votes) return;
      g.votes[id] = !!m.yes;
      if (Object.keys(g.votes).length === n) countVotes(s);
      return;
    case "card":
      if (s.phase !== "quest" || id in g.cards) return;
      need(g.draft.includes(id), "You are not on this quest.");
      need(m.c === "success" || m.c === "fail", "Pick a card.");
      need(m.c === "success" || isEvil(g.roles[id]), "Your role can only play Success. Choose Success and send again.");
      g.cards[id] = m.c;
      if (Object.keys(g.cards).length === g.draft.length) countCards(s);
      return;
    case "lady":
      if (s.phase !== "lady") return;
      need(id === g.lady.holder, "Only the Lady of the Lake can choose."); isSeat(m.id);
      need(!g.lady.used.includes(m.id), "That player has already held the Lady of the Lake.");
      g.lady.log.push({ from: id, to: m.id }); g.lady.used.push(m.id); g.lady.holder = m.id;
      nextQuest(s);
      return;
    case "stab":
      if (s.phase !== "assassin") return;
      need(g.roles[id] === "assassin", "Only the Assassin can choose."); isSeat(m.id);
      need(!isEvil(g.roles[m.id]), "Pick someone who is not evil.");
      g.target = m.id;
      if (g.roles[m.id] === "merlin") finish(s, "evil", `The Assassin found Merlin: ${nameOf(s, m.id)}.`);
      else finish(s, "good", `Three quests succeeded, and the Assassin missed Merlin.`);
      return;
  }
}

function secretFor(s, id) {
  const g = s.g, role = g.roles[id], sees = [];
  for (const x of g.seats) {
    if (x === id) continue;
    const r = g.roles[x];
    if (role === "merlin" && isEvil(r) && r !== "mordred") sees.push({ id: x, as: "Evil" });
    if (role === "percival" && (r === "merlin" || r === "morgana")) sees.push({ id: x, as: s.settings.morgana ? "Merlin or Morgana" : "Merlin" });
    if (isEvil(role) && role !== "oberon" && isEvil(r) && r !== "oberon") sees.push({ id: x, as: "Evil" });
  }
  return {
    role, side: isEvil(role) ? "evil" : "good", sees,
    lady: (g.lady?.log ?? []).filter((l) => l.from === id).map((l) => ({ id: l.to, as: isEvil(g.roles[l.to]) ? "Evil" : "Good" })),
  };
}

/** What one player is allowed to know. Everything sent to a phone goes through here. */
export function view(s, id, online) {
  const me = find(s, id), g = s.g, n = seated(s).length;
  const v = {
    phase: s.phase, key: keyOf(s), gameNo: s.gameNo, notice: s.notice, settings: s.settings, auto: s.auto, problem: g ? null : setupProblem(s),
    me: { id, name: me.name, spec: me.spec, host: s.host === id }, hostOnline: online.has(s.host),
    players: s.players.map((p) => ({ id: p.id, name: p.name, spec: p.spec, host: p.id === s.host, online: online.has(p.id) })),
    teams: TEAMS[g ? g.seats.length : n] ?? null,
  };
  if (!g) return v;
  const N = g.seats.length, open = s.phase === "end";
  v.g = {
    seats: g.seats, leader: g.seats[g.leader], quest: g.quest, attempt: g.attempt, sizes: SIZES[N],
    twoFails: N >= 7, draft: g.draft, ready: g.ready, voted: Object.keys(g.votes), played: Object.keys(g.cards),
    results: g.results, history: g.history, winner: g.winner, reason: g.reason, target: g.target,
    lady: g.lady && { holder: g.lady.holder, used: g.lady.used, log: g.lady.log }, shown: {},
  };
  if (s.phase !== "vote") v.g.voted = [];
  for (const x of g.seats) if (open || (s.phase === "assassin" && isEvil(g.roles[x]))) v.g.shown[x] = g.roles[x];
  if (g.seats.includes(id)) v.secret = secretFor(s, id);
  return v;
}
