// Last recorded value at or before t, for [ms, value, ms, value, ...] lists.
function valueAt(list, t) {
  let value;
  for (let i = 0; i < (list?.length || 0) && list[i] <= t; i += 2) value = list[i + 1];
  return value;
}
// BuildState: 0 complete, 1 partly built, 2 not built. A HAB is usable when it was
// completed once, its radio allows spawning, no enemy pressure is flagged and the
// activation countdown is over.
function habState(hab, radio, t) {
  if (t < hab.start || t >= hab.end) return "none";
  let done = false;
  for (let i = 0; i < (hab.build?.length || 0) && hab.build[i] <= t; i += 2)
    if (hab.build[i + 1] === 0) done = true;
  if (!done) return "building";
  if (!radio || t >= radio.end || valueAt(radio.spawning, t) === 0) return "radio";
  // The spawn point of the HAB tells it directly, a rebuilt HAB has several in turn.
  if (hab.opens) {
    const point = hab.opens.filter((o) => o.start <= t).at(-1);
    if (!point) return "waiting";
    if (t >= point.end) return "building";
    return valueAt(point.open, t) ? "open" : valueAt(point.sieged, t) ? "sieged" : "waiting";
  }
  if (valueAt(radio.sieged, t)) return "sieged";
  // The spawn point appears about a second after completion and starts the countdown,
  // so one finished countdown is needed after it.
  const counted = (radio.timer || []).some(
    (v, i, h) => i % 2 === 0 && v >= hab.spawn && v <= t && h[i + 1] === 0,
  );
  return counted && valueAt(radio.timer, t) === 0 ? "open" : "waiting";
}
// Damage to a vehicle, grouped into blows. Losses less than 300 ms apart belong together.
// The shooter is named only when every matched impact on the vehicle names the same player.
function vehicleBlows(match, a) {
  const steps = [];
  const drops = (list, part) => {
    // Health is first sent when it changes. That first value is a loss of unknown size.
    if (list?.length && a.points?.length && list[0] - a.points[0] > 1000) steps.push({ ms: list[0], part, loss: 0, left: list[1] });
    for (let i = 2; i < (list?.length || 0); i += 2)
      if (list[i - 1] - list[i + 1] >= 0.5) steps.push({ ms: list[i], part, loss: list[i - 1] - list[i + 1], now: list[i + 1] });
  };
  drops(a.hp);
  for (const part of a.parts || []) drops(part.hp, part);
  steps.sort((x, y) => x.ms - y.ms);
  const blows = [];
  let last = -Infinity;
  for (const { ms, part, loss, left, now } of steps) {
    if (ms - last > 300) blows.push({ ms, end: ms, hull: 0, parts: new Map() });
    const blow = blows.at(-1);
    blow.end = last = ms;
    let on = blow;
    if (part) {
      if (!blow.parts.has(part)) blow.parts.set(part, { part, loss: 0 });
      on = blow.parts.get(part);
      on.loss += loss;
    } else blow.hull += loss;
    if (left != null) on.left = left;
    else if (on.left != null) on.left = now;
  }
  const impacts = match.contacts.filter((c) => c.target === a.id);
  for (const blow of blows) {
    const by = new Set(impacts.filter((c) => c.ms >= blow.ms - 300 && c.ms <= blow.end + 300).map((c) => c.state));
    if (by.size === 1) [blow.by] = by;
    blow.parts = [...blow.parts.values()];
  }
  // A burning vehicle loses the same 2.5 to 6 points of hull every second. Such a chain is
  // one entry. Other amounts, or hits that each name their shooter, are a weapon.
  const merged = [];
  for (const blow of blows) {
    const last = merged.at(-1);
    if (last && blow.hull > 2.3 && blow.hull < 6.5 && !(blow.by && last.by) && !blow.parts.length && !last.parts.length && Math.abs(blow.hull - last.tick) < 0.15 && Math.abs(blow.ms - last.end - 1000) < 200) {
      last.burning = true;
      last.hull += blow.hull;
      last.end = blow.end;
      last.by = undefined;
    } else merged.push(Object.assign(blow, { tick: blow.hull }));
  }
  return merged;
}
// Who brought a radio down, from its last full health to its end. A shovel takes 6 or 12
// points every 1.44 s and its user stands within 1.5 m. Shells name their shooter themselves.
// Only the side that can have done it is credited: enemies when it is lost, else its own team.
function takedown(match, radio, lost) {
  const h = radio.health || [],
    top = Math.max(0, ...h.filter((v, i) => i % 2));
  let from = 0;
  for (let i = 0; i < h.length; i += 2) if (h[i + 1] > top - 0.1) from = i;
  const dead = new Map((match.events || []).filter((e) => e[2] === "dead").map((e) => [e[1], e[0]]));
  const at2m = (t) => {
    const found = [];
    for (const a of match.tracks) {
      const p = a.points,
        player = a.owner || a.bindings?.[1];
      if (!a.side || (a.side !== radio.side) !== lost || !player || !p.length || p[0] > t || dead.get(a.id) < t || valueAt(a.wounds, t)) continue;
      let l = 0,
        r = p.length / 6;
      while (l < r) {
        const k = (l + r) >> 1;
        if (p[k * 6] <= t) l = k + 1;
        else r = k;
      }
      const i = (l - 1) * 6;
      if (i === p.length - 6 && t - p[i] > 8000) continue;
      if (Math.hypot(p[i + 1] - radio.x, p[i + 2] - radio.y, p[i + 3] - radio.z) <= 200)
        found.push(player);
    }
    return [...new Set(found)];
  };
  const sized = (i) => {
    const loss = h[i - 1] - h[i + 1],
      k = Math.round(loss / 6);
    return loss > 0 && (([1, 2, 4].includes(k) && Math.abs(loss - 6 * k) < 0.05) || (h[i + 1] < 24.05 && loss < 12.05));
  };
  const rhythm = (i) =>
    h.some((v, j) => j % 2 === 0 && j > 1 && sized(j) && Math.abs(Math.abs(v - h[i]) - 1440) < 100);
  const dug = new Map(),
    shot = new Map();
  let steps = 0,
    unknown = 0,
    blast = 0,
    run;
  const runs = [];
  for (let i = from + 2; i < h.length; i += 2) {
    const t = h[i],
      loss = h[i - 1] - h[i + 1];
    if (loss <= 0) continue;
    const shell = (match.contacts || []).find(
      (c) => c.target === radio.id && c.state && t - c.ms > -200 && t - c.ms < 600,
    );
    if (shell) {
      shot.set(shell.state, (shot.get(shell.state) || 0) + 1);
      continue;
    }
    const near = sized(i) && rhythm(i) ? at2m(t) : [];
    if (!near.length) {
      unknown++;
      blast += loss;
      continue;
    }
    steps++;
    if (!run || t - run.last > 2000) runs.push((run = { size: 0, all: near }));
    run.size++;
    run.last = t;
    run.all = run.all.filter((x) => near.includes(x));
    for (const player of near) {
      const row = dug.get(player) || { player, alone: 0, shared: 0 };
      row[near.length === 1 ? "alone" : "shared"]++;
      dug.set(player, row);
    }
  }
  // Certain when alone at three steps, or the only one present through a whole run.
  for (const row of dug.values())
    row.sure = row.alone > 2 || runs.some((x) => x.size > 2 && x.all.length === 1 && x.all[0] === row.player);
  return {
    steps,
    unknown,
    blast: Math.round(blast),
    dug: [...dug.values()].sort((a, b) => b.sure - a.sure || b.alone - a.alone || b.shared - a.shared),
    shot: [...shot].map(([player, hits]) => ({ player, hits })).sort((a, b) => b.hits - a.hits),
  };
}
function habOpened(hab, radio) {
  if (hab.opens) {
    const times = hab.opens.flatMap((o) => (o.open || []).filter((v, i, h) => i % 2 === 0 && h[i + 1]));
    return times.find((t) => habState(hab, radio, t) === "open");
  }
  const changes = [hab.build, radio?.spawning, radio?.sieged, radio?.timer].flatMap((h) =>
    (h || []).filter((v, i) => i % 2 === 0),
  );
  return [hab.spawn, ...changes]
    .sort((a, b) => a - b)
    .find((t) => habState(hab, radio, t) === "open");
}
// A soldier bound to several player states has no owner.
function ownerOf(a) {
  if (!a?.bindings) return a?.owner;
  const ids = new Set(a.bindings.filter((v, i) => i % 2 && v));
  return ids.size === 1 ? [...ids][0] : undefined;
}
// Last sample at or before t. Stale samples are not used as a location.
function placeOf(a, t, maxAge = 2000) {
  const p = a?.points;
  if (!p?.length || p[0] > t) return null;
  let lo = 0,
    hi = p.length / 6;
  while (lo + 1 < hi) {
    const k = (lo + hi) >> 1;
    if (p[6 * k] <= t) lo = k;
    else hi = k;
  }
  return t - p[6 * lo] <= maxAge ? [p[6 * lo + 1], p[6 * lo + 2]] : null;
}
// Match summary built only from decoded records. Times in ms, positions in cm.
function summarize(match) {
  const RADIUS = 15000, // cm around the seed wound
    WINDOW = 30000, // ms before and after the seed wound
    MIN_WOUNDS = 5,
    MAX_FIGHTS = 8;
  const tracks = new Map(match.tracks.map((a) => [a.id, a]));
  const bySide = () => Object.fromEntries(match.sides.map((s) => [s, 0]));

  // The game's own scoreboard. A state that was continued after a reconnect shows
  // nothing, because its counters live on in the newer state. Counters the game did
  // not carry over are added there.
  const continued = new Set(
    Object.values(match.players || {}).map((p) => p.restored).filter(Boolean),
  );
  function official(id) {
    const p = match.players?.[id],
      last = continued.has(id) ? null : p?.tally?.at(-1) || {};
    const first = p?.restored ? p.tally[1] : {},
      old = p?.restored ? match.players[p.restored].tally.at(-1) : {};
    const pick = (key) =>
      last ? (last[key] || 0) + (first[key] ? 0 : old[key] || 0) : null;
    return {
      kills: pick("kills"),
      deaths: pick("deaths"),
      wounds: pick("wounds"),
      revives: pick("revives"),
      vehicles: pick("vehicles"),
      teamkills: pick("teamkills"),
      score: last ? p?.score?.at(-1) || 0 : null,
    };
  }
  const owners = new Map(match.tracks.map((a) => [a.id, ownerOf(a)]));
  const rows = new Map(),
    unowned = { wounded: 0, downs: 0, hits: 0 };
  for (const a of match.tracks) {
    const id = owners.get(a.id);
    if (!a.side || !id) continue;
    if (!rows.has(id))
      rows.set(id, { id, side: a.side, lives: 0, wounded: 0, downs: 0, hits: 0,
        ...official(id) });
    const row = rows.get(id);
    row.side = a.side;
    row.lives++;
  }
  const credit = (actor, key) => (rows.get(owners.get(actor)) || unowned)[key]++;
  function relation(victim, source) {
    const a = tracks.get(victim),
      b = tracks.get(source);
    if (!b?.side || !a?.side) return "unknown";
    if (a === b || (owners.get(a.id) && owners.get(a.id) === owners.get(b.id)))
      return "self";
    return a.side === b.side ? "friendly" : "enemy";
  }

  const rides = new Map();
  for (const r of match.rides || []) {
    if (!rides.has(r.soldier)) rides.set(r.soldier, []);
    rides.get(r.soldier).push(r);
  }
  const wounds = { total: 0, enemy: 0, friendly: 0, self: 0, unknown: 0 },
    downs = bySide(),
    placed = [],
    losses = [];
  let lost = 0;
  for (const [ms, id, type, , d] of match.events) {
    if (type === "lost") {
      lost++;
      // A parked vehicle may stay silent for long, its last position still holds.
      const xy = placeOf(tracks.get(id), ms, Infinity);
      if (xy) losses.push({ ms, x: xy[0], y: xy[1] });
    }
    if (type === "hit" && relation(id, d?.source) === "enemy") credit(d.source, "hits");
    if (type !== "down") continue;
    const kind = relation(id, d?.source),
      side = tracks.get(id)?.side;
    wounds.total++;
    wounds[kind]++;
    credit(id, "downs");
    if (kind === "enemy") credit(d.source, "wounded");
    if (side) downs[side]++;
    // A seated soldier stops sending positions, so use the vehicle instead.
    const ride = rides.get(id)?.find((r) => r.start <= ms && ms <= r.end);
    const xy = placeOf(tracks.get(id), ms) || placeOf(tracks.get(ride?.vehicle), ms);
    if (xy) placed.push({ ms, side, x: xy[0], y: xy[1] });
  }
  placed.sort((a, b) => a.ms - b.ms);

  // Densest groups first. Every wound belongs to at most one fight.
  const fights = [];
  let pool = placed;
  while (fights.length < MAX_FIGHTS) {
    let best = [];
    for (const seed of pool) {
      const group = pool.filter(
        (w) =>
          Math.abs(w.ms - seed.ms) <= WINDOW &&
          Math.hypot(w.x - seed.x, w.y - seed.y) <= RADIUS,
      );
      if (group.length > best.length) best = group;
    }
    if (best.length < MIN_WOUNDS) break;
    const sides = bySide();
    for (const w of best) if (w.side) sides[w.side]++;
    const mean = (k) => best.reduce((n, w) => n + w[k], 0) / best.length;
    const start = best[0].ms,
      end = best.at(-1).ms,
      x = mean("x"),
      y = mean("y");
    fights.push({
      start,
      end,
      count: best.length,
      sides,
      x,
      y,
      // One side only, within seconds: a hit on a group rather than a firefight.
      burst: end - start <= 10000 && Object.values(sides).filter(Boolean).length === 1,
      lost: losses.filter(
        (v) =>
          v.ms >= start - 5000 &&
          v.ms <= end + 5000 &&
          Math.hypot(v.x - x, v.y - y) <= RADIUS,
      ).length,
    });
    const used = new Set(best);
    pool = pool.filter((w) => !used.has(w));
  }
  fights.sort((a, b) => a.start - b.start);

  const moments = fights.map((fight) => ({ kind: "fight", ms: fight.start, fight }));
  for (const zone of match.objectives)
    for (let i = 0; i < (zone.owner?.length || 0); i += 2)
      moments.push({ kind: "zone", ms: zone.owner[i], zone, owner: zone.owner[i + 1] });
  // A radio that ends while bleeding was taken out. The rest were removed.
  const bases = (match.objects || [])
    .filter((o) => o.marker === "FOB")
    .map((radio) => ({
      radio,
      parts: match.objects.filter((o) => o.fob === radio.id && o !== radio),
      ended: radio.end < match.duration,
      lost: radio.end < match.duration && !!valueAt(radio.bleeding, radio.end),
    }));
  for (const base of bases)
    if (base.ended) {
      base.takedown = takedown(match, base.radio, base.lost);
      moments.push({ kind: "base", ms: base.radio.end, base });
    }
  moments.sort((a, b) => a.ms - b.ms);

  const tickets = Object.fromEntries(match.sides.map((s) => [s, []]));
  for (const [ms, id, n] of [...match.tickets].sort((a, b) => a[0] - b[0])) {
    const side = match.sides.find((s) => match.teams[s] === id);
    if (side) tickets[side].push(ms, n);
  }

  // The match is decided when a side runs out, or else when the game announces the
  // result. Later ticket updates are not the result.
  const ends = Object.values(tickets).map((v) => {
    for (let i = 2; i < v.length; i += 2) if (v[i + 1] <= 0 && v[i - 1] > 0) return v[i];
    return Infinity;
  });
  const empty = Math.min(Infinity, ...ends),
    ended = Number.isFinite(empty) ? empty : (match.outcome?.ms ?? Infinity),
    winner = match.outcome
      ? match.sides.find((s) => match.teams[s] === match.outcome.team)
      : undefined,
    final = { ms: Number.isFinite(ended) ? ended : null, scores: {}, winner };
  for (const side of match.sides) {
    const v = tickets[side];
    for (let i = 0; i < v.length && v[i] <= ended; i += 2) final.scores[side] = v[i + 1];
  }
  // Some recordings name the winner without its tickets. The last count stands then.
  if (winner && match.outcome.tickets != null) final.scores[winner] = match.outcome.tickets;

  return {
    final,
    totals: Object.fromEntries(
      match.sides.map((s) => [s, match.totals?.[match.teams[s]] || {}]),
    ),
    wounds,
    downs,
    lost,
    placed: placed.length,
    unowned,
    fights,
    bases,
    moments,
    tickets,
    players: [...rows.values()].sort(
      (a, b) => b.wounded - a.wounded || b.hits - a.hits || a.downs - b.downs || a.id - b.id,
    ),
  };
}
// The whole match of one player or one squad. Totals are the game's own counters. The lists
// come from events, so they are shorter where the recording does not name who did it.
function cardsOf(match, overview) {
  const tracks = new Map(match.tracks.map((a) => [a.id, a])),
    newer = new Map();
  for (const [id, p] of Object.entries(match.players)) if (p.restored) newer.set(p.restored, +id);
  // A reconnect makes a new player state. Both are one person, named by the newest.
  const person = (id) => {
    while (newer.has(id)) id = newer.get(id);
    return id;
  };
  const states = new Map();
  for (const id of Object.keys(match.players).map(Number))
    states.set(person(id), [...(states.get(person(id)) || []), id]);
  const owners = new Map(match.tracks.map((a) => [a.id, a.side && ownerOf(a)])),
    whose = (track) => owners.get(track) && person(owners.get(track));
  const rides = new Map();
  for (const r of match.rides || [])
    if (r.end > r.start && owners.get(r.soldier) === r.player) rides.set(r.soldier, [...(rides.get(r.soldier) || []), r]);
  const rideAt = (track, t) => rides.get(track)?.find((r) => r.start <= t && t <= r.end),
    // A seated soldier stops sending positions, so use the vehicle instead.
    spot = (track, t) => placeOf(tracks.get(track), t) || placeOf(tracks.get(rideAt(track, t)?.vehicle), t, Infinity);

  // One take is an enemy, a teammate or oneself put on the ground, or killed outright.
  const order = { hit: 0, down: 1, up: 2, dead: 3 },
    takes = [],
    revives = [],
    falls = new Map(),
    open = new Map(),
    hits = new Map();
  for (const [ms, id, type, , d] of match.events.filter((e) => e[2] in order).sort((a, b) => a[0] - b[0] || order[a[2]] - order[b[2]])) {
    const by = whose(d?.source);
    if (type === "hit") {
      if (d?.causer) hits.set(id, { ms, by, weapon: d.causer });
      continue;
    }
    if (type === "up") {
      revives.push({ ms, by, who: whose(id), body: id, source: d?.source });
      open.delete(id);
      continue;
    }
    let take = type === "dead" && open.get(id);
    if (!take) {
      const hit = hits.get(id),
        to = spot(id, ms),
        from = by && spot(d.source, ms),
        a = tracks.get(id),
        b = tracks.get(d?.source);
      take = { ms, victim: whose(id), by, body: id, source: d?.source, at: to, from,
        weapon: d?.causer ?? (type === "dead" && hit && hit.by === by && ms - hit.ms < 1000 ? hit.weapon : undefined),
        kind: !a?.side || !b?.side ? "unknown" : a === b || (by && by === whose(id)) ? "self" : a.side === b.side ? "friendly" : "enemy",
        range: to && from ? Math.hypot(to[0] - from[0], to[1] - from[1]) / 100 : undefined,
        ride: by && rideAt(d.source, ms)?.role,
        killed: false };
      takes.push(take);
      if (type === "down") open.set(id, take);
    }
    if (type === "dead") {
      take.killed = true;
      open.delete(id);
      falls.set(id, ms);
    }
  }

  const merge = (list) => {
    const out = [];
    for (const [from, to] of list.sort((a, b) => a[0] - b[0]))
      if (out.length && from <= out.at(-1)[1]) out.at(-1)[1] = Math.max(out.at(-1)[1], to);
      else out.push([from, to]);
    return out;
  };
  const total = (list) => list.reduce((n, [from, to]) => n + to - from, 0);
  const count = (list, key) => {
    const found = new Map();
    for (const item of list) if (item[key]) found.set(item[key], (found.get(item[key]) || 0) + 1);
    return [...found].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || a.id - b.id);
  };
  const clip = (list, [from, to]) => list.map(([a, b]) => [Math.max(a, from), Math.min(b, to)]).filter(([a, b]) => a < b);
  // Stretches of a [ms, value, ...] history until the state ends.
  const stretches = (history, end) => {
    const out = [];
    for (let i = 0; i < (history?.length || 0); i += 2) {
      const to = Math.min(history[i + 2] ?? Infinity, end, match.duration);
      if (history[i + 1] && to > history[i])
        if (out.at(-1)?.value === history[i + 1] && out.at(-1).to === history[i]) out.at(-1).to = to;
        else out.push({ value: history[i + 1], from: history[i], to });
    }
    return out;
  };
  const bodies = (id) => match.tracks.filter((a) => a.side && whose(a.id) === id),
    livesOf = (id) =>
      merge(bodies(id).map((a) => {
        const from = Math.min(a.bindings ? a.bindings[a.bindings.findIndex((v, i) => i % 2 && v) - 1] : a.points[0], ...(rides.get(a.id) || []).map((r) => r.start));
        return [from, Math.max(from, Math.min(falls.get(a.id) ?? a.end ?? match.duration, match.duration))];
      })),
    ridesOf = (id) => bodies(id).flatMap((a) => (rides.get(a.id) || []).map((r) => ({ ...r, end: Math.min(r.end, match.duration) })));
  // Time by vehicle type. Changing the seat does not make it a second ride.
  function vehicles(list) {
    const types = new Map();
    for (const r of list) {
      if (!types.has(r.role)) types.set(r.role, new Map());
      const own = types.get(r.role);
      own.set(r.vehicle, [...(own.get(r.vehicle) || []), [r.start, r.end]]);
    }
    return [...types].map(([name, own]) => ({ name, count: own.size, ms: total(merge([...own.values()].flat().map((x) => [...x]))) }))
      .sort((a, b) => b.ms - a.ms);
  }
  // What both kinds of card show, from lists that already belong to their owner.
  function common(did, got, gave, had, built, seats) {
    const weapons = new Map();
    for (const t of did) {
      if (!weapons.has(t.weapon)) weapons.set(t.weapon, { name: t.weapon, count: 0, killed: 0, range: 0 });
      const w = weapons.get(t.weapon);
      w.count++;
      w.killed += t.killed;
      w.range = Math.max(w.range, t.range || 0);
    }
    return {
      takes: did,
      taken: got,
      revives: gave,
      revived: had,
      // Unknown weapons close the list.
      weapons: [...weapons.values()].sort((a, b) => !a.name - !b.name || b.count - a.count || b.killed - a.killed),
      victims: count(did, "victim"),
      killers: count(got.filter((t) => t.kind === "enemy"), "by"),
      farthest: did.filter((t) => t.range).sort((a, b) => b.range - a.range)[0],
      built: count(built.map((o) => ({ marker: o.marker })), "marker").map(({ id, count }) => ({ marker: id, count })),
      rides: vehicles(seats),
      seated: merge(seats.map((r) => [r.start, r.end])),
    };
  }
  function player(any) {
    const id = person(any),
      rows = overview.players.filter((p) => person(p.id) === id),
      row = rows.find((p) => p.id === id) || rows[0];
    if (!row) return null;
    const own = states.get(id) || [id],
      did = takes.filter((t) => t.by === id && t.kind === "enemy"),
      lives = livesOf(id),
      card = common(did, takes.filter((t) => t.victim === id), revives.filter((r) => r.by === id), revives.filter((r) => r.who === id),
        (match.objects || []).filter((o) => o.by && person(o.by) === id), ridesOf(id));
    const kits = new Map();
    for (const state of own)
      for (const { value, from, to } of stretches(match.players[state]?.kit, match.players[state]?.end ?? Infinity))
        kits.set(value, (kits.get(value) || 0) + total(clip(lives, [from, to])));
    return Object.assign(card, {
      id,
      side: row.side,
      totals: row,
      missing: Math.max(0, (row.wounds || 0) - did.length),
      lives,
      alive: total(lives),
      seatedMs: total(card.seated),
      falls: bodies(id).map((a) => falls.get(a.id)).filter((t) => t != null).sort((a, b) => a - b),
      kits: [...kits].map(([name, ms]) => ({ name, ms })).filter((k) => k.ms > 0).sort((a, b) => b.ms - a.ms),
      squads: own.flatMap((state) => stretches(match.players[state]?.squad, match.players[state]?.end ?? Infinity)
        .map(({ value, from, to }) => ({ id: value, from, to }))).sort((a, b) => a.from - b.from),
      dug: overview.bases.filter((b) => b.lost && b.takedown?.dug.some((d) => d.sure && person(d.player) === id)).map((b) => b.radio.end),
    });
  }
  const KEYS = ["kills", "wounds", "deaths", "revives"];
  function squad(id) {
    const info = match.squads?.[id];
    if (!info) return null;
    const stays = [];
    for (const [state, p] of Object.entries(match.players))
      for (const { value, from, to } of stretches(p.squad, p.end ?? Infinity))
        if (value === id) stays.push({ state: +state, id: person(+state), from, to });
    if (!stays.length) return null;
    const members = new Map(),
      inside = (who, t) => stays.some((s) => s.id === who && s.from <= t && t < s.to);
    for (const { state, id: who, from, to } of stays) {
      if (!members.has(who)) members.set(who, { id: who, ms: 0, led: 0, kills: 0, wounds: 0, deaths: 0, revives: 0 });
      const m = members.get(who),
        p = match.players[state],
        end = valueAt(p.tally, to) || {};
      // A restored state starts with the counters of the old connection.
      let start = valueAt(p.tally, from);
      if (p.restored && p.tally && from <= p.tally[0]) start = p.tally[1];
      m.ms += to - from;
      for (const key of KEYS) m[key] += Math.max(0, (end[key] || 0) - (start?.[key] || 0));
      for (const lead of stretches(match.leaders?.[id], info.end ?? Infinity))
        if (lead.value === state) m.led += Math.max(0, Math.min(to, lead.to) - Math.max(from, lead.from));
    }
    const list = [...members.values()].sort((a, b) => b.wounds - a.wounds || b.kills - a.kills || b.ms - a.ms || a.id - b.id),
      from = Math.min(...stays.map((s) => s.from)),
      to = Math.max(...stays.map((s) => s.to)),
      seats = list.flatMap((m) => ridesOf(m.id)).flatMap((r) =>
        stays.filter((s) => s.id === person(r.player)).flatMap((s) => clip([[r.start, r.end]], [s.from, s.to]).map(([start, end]) => ({ ...r, start, end })))),
      side = overview.players.find((p) => members.has(person(p.id)))?.side;
    const did = takes.filter((t) => t.kind === "enemy" && inside(t.by, t.ms)),
      totals = Object.fromEntries(KEYS.map((key) => [key, list.reduce((n, m) => n + m[key], 0)]));
    return Object.assign(
      common(did, takes.filter((t) => inside(t.victim, t.ms)),
        revives.filter((r) => inside(r.by, r.ms)), revives.filter((r) => inside(r.who, r.ms)),
        (match.objects || []).filter((o) => o.by && inside(person(o.by), o.start)), seats),
      {
        id,
        side,
        members: list,
        founder: info.founder && person(info.founder),
        totals,
        missing: Math.max(0, totals.wounds - did.length),
        lives: merge(stays.map((s) => [s.from, s.to])),
        from,
        to,
        falls: takes.filter((t) => t.killed && inside(t.victim, t.ms)).map((t) => t.ms),
      },
    );
  }
  return { person, player, squad };
}
if (typeof module !== "undefined") module.exports = Object.assign(summarize, { habState, habOpened, valueAt, vehicleBlows, cardsOf });
