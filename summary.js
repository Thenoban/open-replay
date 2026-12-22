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
// Match summary built only from decoded records. Times in ms, positions in cm.
function summarize(match) {
  const RADIUS = 15000, // cm around the seed wound
    WINDOW = 30000, // ms before and after the seed wound
    MIN_WOUNDS = 5,
    MAX_FIGHTS = 8;
  const tracks = new Map(match.tracks.map((a) => [a.id, a]));
  const bySide = () => Object.fromEntries(match.sides.map((s) => [s, 0]));

  // Same rule as the viewer: a soldier bound to several player states has no owner.
  function owner(a) {
    if (!a?.bindings) return a?.owner;
    const ids = new Set(a.bindings.filter((v, i) => i % 2 && v));
    return ids.size === 1 ? [...ids][0] : undefined;
  }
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
      score: last ? p?.score?.at(-1) || 0 : null,
    };
  }
  const owners = new Map(match.tracks.map((a) => [a.id, owner(a)]));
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

  // Last sample at or before t. Stale samples are not used as a location.
  function where(a, t, maxAge = 2000) {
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
      const xy = where(tracks.get(id), ms, Infinity);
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
    const xy = where(tracks.get(id), ms) || where(tracks.get(ride?.vehicle), ms);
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
if (typeof module !== "undefined") module.exports = Object.assign(summarize, { habState, habOpened, valueAt, vehicleBlows });
