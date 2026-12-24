const assert = require("node:assert/strict");
const fs = require("node:fs"),
  decode = require("./decoder.js"),
  summarize = require("./summary.js"),
  files = require("./pack.js");
require("./zones.js");
// The film file: every box fits its parent, and the index points at the frames.
const filmCheck = async () => {
  const frames = [5, 3, 9].map((n, i) => ({ data: new Uint8Array(n).fill(i + 1), key: i === 0 })),
    file = Buffer.from(await require("./film.js")({ width: 1280, height: 720, rate: 30, config: new Uint8Array([1, 66, 0, 31]), color: null, frames }).arrayBuffer()),
    found = {},
    inside = { moov: 8, trak: 8, mdia: 8, minf: 8, dinf: 8, stbl: 8, dref: 16, stsd: 16, avc1: 86 },
    walk = (at, end) => {
      while (at < end) {
        const size = file.readUInt32BE(at), name = file.toString("latin1", at + 4, at + 8);
        assert(size >= 8 && at + size <= end, "Box " + name + " does not fit");
        found[name] = at;
        if (inside[name]) walk(at + inside[name], at + size);
        at += size;
      }
      assert.equal(at, end);
    };
  walk(0, file.length);
  assert.deepEqual(Object.keys(found).filter((n) => !["free"].includes(n)), ["ftyp", "moov", "mvhd", "trak", "tkhd", "mdia", "mdhd", "hdlr", "minf", "vmhd", "dinf", "dref", "url ", "stbl", "stsd", "avc1", "avcC", "stts", "stss", "stsc", "stsz", "stco", "mdat"]);
  const offset = file.readUInt32BE(found.stco + 16);
  assert.equal(offset, found.mdat + 8);
  assert.deepEqual([...file.subarray(offset)], frames.flatMap((f) => [...f.data]));
  assert.deepEqual([0, 1, 2].map((i) => file.readUInt32BE(found.stsz + 20 + i * 4)), [5, 3, 9]);
  assert.equal(file.readUInt32BE(found.mvhd + 24) / file.readUInt32BE(found.mvhd + 20), 0.1);
};
const buffer = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
// The first place where two results differ. Only places, directions and angles may be rounded.
const rounded = /\.(x|y|z|points|aim|flight|turn|origin|direction|normal|surfaceNormal|center|xyz|rawHit|traceStart|traceEnd|position|hit|start)(\.\d+)*$/;
function difference(a, b, where = "") {
  if (a === b || (a == null && b == null)) return;
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= 0.051 && rounded.test(where) ? undefined : `${where}: ${a} / ${b}`;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return `${where}: ${typeof a} / ${typeof b}`;
  if (a instanceof Map) [a, b] = [[...a], [...b]];
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const found = difference(a[key], b[key], where + "." + key);
    if (found) return found;
  }
}
// The small file must give the same summary, cards and records, and never a name.
async function smallFile(match, size) {
  const names = [...new Set(Object.values(match.players).map((p) => p.alias).filter((n) => n?.length > 3))],
    text = (bytes) => require("node:zlib").gunzipSync(bytes.subarray(12)).toString("utf8"),
    bytes = await files.pack(match, false),
    back = await files.unpack(buffer(bytes));
  assert(!names.some((n) => text(bytes).includes(n)), "A player name is in the small file");
  assert(Object.values(back.players).every((p) => p.alias === undefined));
  assert(bytes.length < 8e6 && (size < 5e6 || bytes.length < size / 12), "Small file is not small: " + bytes.length);
  const full = await files.pack(match, true);
  assert.deepEqual(Object.values((await files.unpack(buffer(full))).players).map((p) => p.alias), Object.values(match.players).map((p) => p.alias));
  // Taking the names out of a small file changes nothing else.
  assert.equal(difference((await files.unpack(buffer(await files.again(buffer(full), false)))), back), undefined);
  const bare = { ...match, players: Object.fromEntries(Object.entries(match.players).map(([id, { alias, ...p }]) => [id, p])) },
    own = summarize(match), other = summarize(back);
  assert.equal(difference(own, other, "summary"), undefined);
  assert.deepEqual([other.players.map((p) => p.score), back.totals], [own.players.map((p) => p.score), match.totals]);
  const cards = summarize.cardsOf(match, own), again = summarize.cardsOf(back, other);
  for (const kind of ["player", "squad"])
    for (const id of Object.keys(kind === "player" ? match.players : match.squads))
      assert.equal(difference(cards[kind](+id), again[kind](+id), kind + " " + id), undefined);
  const rest = ({ tracks, ...m }) => ({ ...m, tracks: tracks.map(({ points, roll, look, ...a }) => a) });
  assert.equal(difference(rest(bare), rest(back), "match"), undefined);
  // Every recorded position is close to the one the player shows from the small file, and gaps stay gaps.
  let off = 0;
  match.tracks.forEach(({ points: p }, n) => {
    const q = back.tracks[n].points;
    assert.deepEqual([p[0], p.at(-6), p.length > 6], [q[0], q.at(-6), q.length > 6]);
    for (let i = 0, j = 0; i < p.length; i += 6) {
      while (j + 6 < q.length && q[j + 6] <= p[i]) j += 6;
      const gap = q[j + 6] - q[j], f = gap > 0 && gap <= 500 ? (p[i] - q[j]) / gap : 0;
      if (!f) assert(p[i] - q[j] < 1, "A sample is missing");
      off = Math.max(off, Math.hypot(...[1, 2].map((c) => q[j + c] + (f && f * (q[j + 6 + c] - q[j + c])) - p[i + c])));
    }
  });
  assert(off < 37, "Off by " + off + " cm");
}
const later = [
  // Damaged, foreign and newer files end in a known message or an error, never in half a match.
  async () => {
    const tiny = { duration: 5000, layer: "Test_AAS_v1", sides: ["A"], teams: { A: 1 }, players: { 4: { alias: "Somebody", kit: [0, "Medic"] } },
      events: [], tickets: [], objectives: [], objects: [], marks: [], air: [], shots: [{ ms: 5, direction: [0.12345, 1, 0] }], rides: [],
      tracks: [{ id: 1, side: "A", points: Float32Array.from({ length: 300 }, (_, i) => (i % 6 ? (i % 6) * 10 : (i / 6) * 100)), end: 5000 }] };
    tiny.contacts = [{ shot: tiny.shots[0] }, undefined];
    const good = await files.pack(tiny, false), back = await files.unpack(buffer(good));
    assert(files.is(buffer(good)) && !files.is(new ArrayBuffer(4)));
    assert.equal(back.contacts[0].shot, back.shots[0]);
    assert.equal(back.contacts[1], undefined);
    assert.equal(back.contacts.length, 2);
    assert.deepEqual(back.shots[0].direction, [0.12345, 1, 0]);
    assert.deepEqual(back.players, { 4: { kit: [0, "Medic"] } });
    const newer = good.slice();
    newer[10] = 50;
    await assert.rejects(files.unpack(buffer(newer)), /^Error: error\.newer$/);
    for (const cut of [12, 40, good.length - 9]) await assert.rejects(files.unpack(buffer(good.slice(0, cut))));
    await assert.rejects(files.unpack(buffer(await files.pack({ ...tiny, tracks: [{ id: 1, points: new Float32Array(0) }] }, false))));
  },
];
assert.throws(() => decode(new ArrayBuffer(128)), /^Error: error\.container$/);
// Synthetic match: enemy, friendly, self and unattributed wounds stay separate.
{
  const line = (id, side, owner, x) => ({ id, side, owner,
    points: Float64Array.from([0, x, 0, 0, 0, 0, 60000, x, 0, 0, 0, 0]) });
  const tracks = [line(1, "A", 10, 0), line(2, "B", 20, 500), line(3, "B", 30, 900),
    line(4, "A", 10, 90000), { id: 9, vehicle: true, points: new Float64Array(6) }];
  const down = (ms, id, source) => [ms, id, "down", undefined, source && { source }];
  const s = summarize({ tracks, sides: ["A", "B"], teams: { A: 100, B: 200 },
    tickets: [[5, 200, 50], [0, 100, 50], [900, 100, 49], [950, 777, 3]],
    objectives: [{ name: "Z", owner: [700, 1, 800, 0] }],
    events: [down(60100, 2, 1), down(60200, 3, 4), down(60300, 3, 2), down(60400, 1, 1),
      down(60500, 1), [60100, 2, "hit", 80, { source: 1 }], [60300, 3, "hit", 9, { source: 2 }],
      [61000, 9, "lost"]] });
  const row = (id) => { const p = s.players.find((x) => x.id === id);
    return [p.side, p.wounded, p.downs, p.hits]; };
  assert.deepEqual(row(10), ["A", 2, 2, 1]);
  assert.deepEqual(row(20), ["B", 0, 1, 0]);
  assert.deepEqual(row(30), ["B", 0, 2, 0]);
  assert.deepEqual(s.wounds, { total: 5, enemy: 2, friendly: 1, self: 1, unknown: 1 });
  assert.deepEqual(s.downs, { A: 2, B: 3 });
  assert.deepEqual(s.tickets.A, [0, 50, 900, 49]);
  assert.deepEqual(s.tickets.B, [5, 50]);
  assert.deepEqual(s.final, { ms: null, scores: { A: 49, B: 50 }, winner: undefined });
  const over = summarize({ tracks: [], sides: ["A", "B"], teams: { A: 1, B: 2 }, objectives: [], events: [],
    tickets: [[0, 1, 9], [0, 2, 9], [50, 1, 0], [90, 2, 4]] });
  assert.deepEqual(over.final, { ms: 50, scores: { A: 0, B: 9 }, winner: undefined });
  // The announced result decides when nobody runs out of tickets.
  const timed = summarize({ tracks: [], sides: ["A", "B"], teams: { A: 1, B: 2 }, objectives: [], events: [],
    outcome: { ms: 60, team: 2, tickets: 8 }, totals: { 2: { kills: 3 } },
    tickets: [[0, 1, 9], [0, 2, 9], [50, 1, 5], [90, 2, 4]] });
  assert.deepEqual(timed.final, { ms: 60, scores: { A: 5, B: 8 }, winner: "B" });
  assert.deepEqual(timed.totals, { A: {}, B: { kills: 3 } });
  // The winner can be named without its tickets.
  const bare = summarize({ tracks: [], sides: ["A", "B"], teams: { A: 1, B: 2 }, objectives: [], events: [],
    outcome: { ms: 60, team: 2 }, tickets: [[0, 1, 9], [0, 2, 9], [50, 1, 0], [55, 2, 7]] });
  assert.deepEqual(bare.final, { ms: 50, scores: { A: 0, B: 9 }, winner: "B" });
  // After a reconnect only the newer state shows a score, without losing counters.
  const back = summarize({ tracks: [line(1, "A", 10, 0), line(2, "A", 11, 0), line(3, "A", 12, 0)],
    sides: ["A"], teams: {}, tickets: [], objectives: [], events: [], players: {
      10: { tally: [5, { kills: 3, deaths: 4, wounds: 4, revives: 2 }] },
      11: { restored: 10, score: [8, 70], tally: [8, { kills: 3, deaths: 4, wounds: 4 }, 9, { kills: 5, deaths: 4, wounds: 6 }] },
      12: {} } });
  const board = (id) => { const p = back.players.find((x) => x.id === id);
    return [p.kills, p.deaths, p.wounds, p.revives, p.score]; };
  assert.deepEqual(board(10), [null, null, null, null, null]);
  assert.deepEqual(board(11), [5, 4, 6, 2, 70]);
  assert.deepEqual(board(12), [0, 0, 0, 0, 0]);
  const unset = summarize({ tracks: [], sides: ["A", "B"], teams: { A: 1, B: 2 }, objectives: [], events: [],
    tickets: [[0, 1, 0], [5, 1, 9], [6, 2, 8]] });
  assert.equal(unset.final.ms, null);
  assert.equal(s.fights.length, 1);
  assert.deepEqual([s.fights[0].start, s.fights[0].end, s.fights[0].count, s.fights[0].sides],
    [60100, 60500, 5, { A: 2, B: 3 }]);
  assert.deepEqual([s.fights[0].lost, s.fights[0].burst], [1, false]);
  const truck = summarize({ tracks: [1, 2, 3, 4, 5].map((id) => line(id, "A", id * 10, id)),
    sides: ["A", "B"], teams: {}, tickets: [], objectives: [],
    events: [1, 2, 3, 4, 5].map((id) => down(1000 + id, id)) });
  assert.equal(truck.fights[0].burst, true);
  assert.deepEqual(s.moments.map((m) => [m.kind, m.ms]),
    [["zone", 700], ["zone", 800], ["fight", 60100]]);
  const empty = summarize({ tracks: [], sides: [], teams: {}, tickets: [], objectives: [], events: [] });
  assert.deepEqual([empty.players, empty.fights, empty.moments], [[], [], []]);
}
// A HAB opens only when built, with a working radio, no pressure and no countdown.
{
  const { habState } = summarize;
  const radio = { id: 1, marker: "FOB", start: 0, end: 900, spawning: [500, 0, 600, 1],
    sieged: [300, 1, 400, 0], timer: [210, 5, 240, 0, 400, 5, 430, 0], bleeding: [850, 1] };
  const hab = { id: 2, marker: "HAB", fob: 1, start: 100, end: 1000, spawn: 205, build: [150, 1, 200, 0, 700, 1] };
  assert.deepEqual([50, 120, 160, 202, 207, 220, 250, 350, 410, 450, 550, 650, 750, 950, 1000].map((t) => habState(hab, radio, t)),
    ["none", "building", "building", "waiting", "waiting", "waiting", "open", "sieged", "waiting", "open", "radio",
      "open", "open", "radio", "none"]);
  assert.equal(habState(hab, undefined, 250), "radio");
  assert.equal(summarize.habOpened({ ...hab, spawn: 210 }, radio), 240);
  assert.equal(summarize.habOpened({ ...hab, spawn: undefined }, radio), undefined);
  // With spawn points in the recording those decide, and a rebuilt HAB has a second one.
  const told = { ...hab, opens: [{ start: 205, end: 260, open: [205, 0, 230, 1, 245, 0], sieged: [244, 1] }, { start: 290, end: 1000, open: [290, 0, 320, 1] }] };
  assert.deepEqual([203, 210, 235, 250, 270, 300, 330, 550].map((t) => habState(told, radio, t)),
    ["waiting", "waiting", "open", "sieged", "building", "waiting", "open", "radio"]);
  assert.equal(summarize.habOpened(told, radio), 230);
  const s = summarize({ tracks: [], sides: [], teams: {}, tickets: [], objectives: [], events: [], duration: 1000,
    objects: [radio, hab, { id: 3, marker: "FOB", start: 0, end: 800 }, { id: 4, marker: "FOB", start: 0, end: 1000, bleeding: [990, 1] }] });
  assert.deepEqual(s.bases.map((b) => [b.parts.length, b.ended, b.lost]), [[1, true, true], [0, true, false], [0, false, false]]);
  assert.deepEqual(s.moments.map((m) => [m.kind, m.ms]), [["base", 800], ["base", 900]]);
}
// Losses close in time are one blow, repairs are none, and two shooters leave it open.
{
  const wheel = { id: 5, name: "wheel_L1", kind: "wheel", hp: [0, 300, 1000, 200, 5000, 250, 9000, 100] },
    truck = { id: 1, hp: [0, 750, 1200, 700, 5000, 750], parts: [wheel] },
    hit = (ms, state, target = 1) => ({ ms, state, target });
  const { vehicleBlows } = summarize;
  const blows = vehicleBlows({ contacts: [hit(1100, 7), hit(1150, 7), hit(9000, 7), hit(9100, 8), hit(1100, 9, 2)] }, truck);
  assert.deepEqual(blows.map((b) => [b.ms, b.hull, b.parts.map((p) => p.loss).join(), b.by]),
    [[1000, 50, "100", 7], [9000, 0, "150", undefined]]);
  assert.deepEqual(vehicleBlows({ contacts: [] }, { id: 3 }), []);
  // Fire takes the same amount every second and becomes one entry, a new hit does not join it.
  const burning = { id: 4, hp: [0, 300, 1000, 200, 2000, 197, 3000, 194, 4010, 191, 5000, 100] };
  assert.deepEqual(vehicleBlows({ contacts: [] }, burning).map((b) => [b.ms, b.end, b.hull, !!b.burning]),
    [[1000, 1000, 100, false], [2000, 4010, 9, true], [5000, 5000, 91, false]]);
  // Tracked vehicles burn faster, up to 5.8 a second.
  const tracked = { id: 9, hp: [0, 300, 1000, 294.2, 2000, 288.4, 3000, 282.6] };
  assert.equal(vehicleBlows({ contacts: [] }, tracked).length, 1);
  // Equal hits of a weapon one second apart are not a fire.
  const shelled = { id: 5, hp: [0, 300, 1000, 290.1, 2000, 280.2, 3000, 270.3] };
  assert.equal(vehicleBlows({ contacts: [] }, shelled).length, 3);
  // Nor are smaller ones, or hits that each name their shooter.
  const pricked = { id: 6, hp: [0, 300, 1000, 299, 2000, 298, 3000, 297] },
    shot = { id: 7, hp: [0, 300, 1000, 297, 2000, 294] };
  assert.equal(vehicleBlows({ contacts: [] }, pricked).length, 3);
  assert.deepEqual(vehicleBlows({ contacts: [hit(1000, 7, 7), hit(2000, 7, 7)] }, shot).map((b) => b.by), [7, 7]);
  // Health is first sent when it changes: the first value is a blow of unknown size.
  const late = { id: 8, points: [0, 0, 0, 0, 0, 0], hp: [9000, 125, 9100, 100], parts: [{ id: 9, hp: [9050, 40] }] };
  assert.deepEqual(vehicleBlows({ contacts: [hit(9000, 7, 8)] }, late).map((b) => [b.ms, b.hull, b.left, b.parts.map((p) => [p.loss, p.left]), b.by]),
    [[9000, 25, 100, [[0, 40]], 7]]);
  assert.deepEqual(vehicleBlows({ contacts: [] }, { ...late, points: [8500, 0, 0, 0, 0, 0], hp: [9000, 125], parts: [] }), []);
}
const expected = {
  2372649: [0, 730479, 190839, 45, 274, 24],
  694746: [2, 311059, 35782, 23, 230, 12],
  759873: [2, 349463, 28072, 27, 261, 13],
  1780376: [0, 640891, 120159, 46, 355, 26],
};
// The card of a player or squad: counters of the game, lists from the events.
{
  const body = (id, side, owner, x, start = 0) => ({ id, side, name: "S", bindings: [start, owner], start, end: 90000,
    points: Float64Array.from({ length: 6 * (90 - start / 1000) }, (_, i) => i % 6 === 0 ? start + i / 6 * 1000 : i % 6 === 1 ? x : 0) });
  const row = (kills, deaths, wounds, revives) => ({ kills, deaths, wounds, revives });
  const match = { duration: 100000, sides: ["A", "B"], teams: { A: 1, B: 2 }, tickets: [], objectives: [],
    tracks: [body(1, "A", 10, 0), body(2, "B", 20, 30000), body(3, "B", 30, 5000), body(4, "A", 11, 0, 50000), body(5, "A", 40, 100),
      { id: 9, vehicle: true, name: "BP_Tank_C", points: Float64Array.from([0, 0, 0, 0, 0, 0]) }],
    squads: { 7: { start: 0, end: 100000, founder: 10 }, 8: { start: 0, end: 100000 } }, leaders: { 7: [0, 10] },
    rides: [{ soldier: 1, player: 10, vehicle: 9, role: "BP_Tank_C", start: 1000, end: 9000 },
      { soldier: 1, player: 10, vehicle: 9, role: "BP_Tank_C", start: 9000, end: 11000 }],
    objects: [{ id: 70, marker: "FOB", name: "R", by: 10, start: 3000, end: 100000 }],
    players: {
      10: { end: 45000, squad: [0, 7], kit: [0, "A_SL_01"], tally: [2000, row(0, 0, 1, 0), 3000, row(1, 0, 2, 1), 40000, row(1, 1, 2, 1)] },
      // The same person after a reconnect, now in another squad.
      11: { end: 100000, restored: 10, squad: [50000, 8], tally: [50000, row(1, 1, 2, 1), 60000, row(1, 1, 3, 1)], score: [60000, 80] },
      20: { end: 100000 }, 30: { end: 100000 }, 40: { end: 100000, squad: [0, 7] } },
    events: [
      [2000, 2, "hit", 90, { source: 1, causer: "BP_Gun_C" }], [2000, 2, "down", undefined, { source: 1, causer: "BP_Gun_C" }],
      [2500, 2, "dead", undefined, { source: 1, wounder: true }],
      // Killed outright: no wound, the weapon is in the damage of the same moment.
      [3000, 3, "hit", 200, { source: 1, causer: "BP_Shell_C" }], [3000, 3, "dead", undefined, { source: 1, tallied: true }],
      [4000, 5, "down", undefined, { source: 2, causer: "BP_Foe_C" }], [5000, 5, "up", undefined, { source: 1, tallied: true }],
      // A teammate is not a takedown.
      [6000, 5, "down", undefined, { source: 1, causer: "BP_Gun_C" }],
      [40000, 1, "down"], [40500, 1, "dead"],
      [60000, 2, "down", undefined, { source: 4 }]] };
  const cards = summarize.cardsOf(match, summarize(match));
  assert.equal(cards.person(10), 11);
  const me = cards.player(10);
  assert.deepEqual([me.id, me.side, me.totals.kills, me.totals.wounds, me.totals.score], [11, "A", 1, 3, 80]);
  assert.deepEqual(me.takes.map((t) => [t.ms, t.victim, t.weapon, t.killed, Math.round(t.range)]),
    [[2000, 20, "BP_Gun_C", true, 300], [3000, 30, "BP_Shell_C", true, 50], [60000, 20, undefined, false, 300]]);
  assert.equal(me.takes[0].ride, "BP_Tank_C");
  assert.equal(me.missing, 0);
  assert.deepEqual(me.weapons.map((w) => [w.name, w.count, w.killed]), [["BP_Gun_C", 1, 1], ["BP_Shell_C", 1, 1], [undefined, 1, 0]]);
  assert.deepEqual(me.victims, [{ id: 20, count: 2 }, { id: 30, count: 1 }]);
  assert.deepEqual([me.taken.length, me.taken[0].by, me.falls], [1, undefined, [40500]]);
  assert.deepEqual([me.revives.map((r) => [r.ms, r.body]), me.revived], [[[5000, 5]], []]);
  // Two seats of one vehicle are one stretch, and the time between two bodies does not count.
  assert.deepEqual([me.rides, me.seated], [[{ name: "BP_Tank_C", ms: 10000, count: 1 }], [[1000, 11000]]]);
  assert.deepEqual([me.lives, me.alive], [[[0, 40500], [50000, 90000]], 80500]);
  assert.deepEqual(me.squads.map((s) => [s.id, s.from, s.to]), [[7, 0, 45000], [8, 50000, 100000]]);
  assert.deepEqual(me.built, [{ marker: "FOB", count: 1 }]);
  // The squad gets what its members did while they were in it.
  const squad = cards.squad(7);
  assert.deepEqual(squad.members.map((m) => [m.id, m.ms, m.wounds, m.kills, m.deaths, m.revives, m.led]),
    [[11, 45000, 2, 1, 1, 1, 45000], [40, 100000, 0, 0, 0, 0, 0]]);
  assert.deepEqual([squad.totals.wounds, squad.totals.kills, squad.takes.length, squad.taken.length, squad.side], [2, 1, 2, 3, "A"]);
  assert.deepEqual(cards.squad(8).members.map((m) => [m.id, m.wounds, m.kills, m.deaths]), [[11, 1, 0, 0]]);
  assert.equal(cards.player(999), null);
  assert.equal(cards.squad(999), null);
}
for (const path of process.argv.slice(2)) {
  const data = fs.readFileSync(path),
    buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  const r = decode(buf);
  assert(/^10\.\d+\.\d+/.test(r.version));
  assert.equal(r.tested, /^10\.(6\.0|7\.1)/.test(r.version));
  // A version nobody has tried yet opens with a warning. When it cannot be read, the
  // message names the version as the likely reason instead of a damaged file.
  if (r.packets === 694746) {
    const later = new Uint8Array(buf.slice(0)),
      at = Buffer.from(later.buffer, 0, 4096).indexOf("//Squad/v10.7.1");
    later.set(Buffer.from("//Squad/v10.9.9"), at);
    const other = decode(later.buffer);
    assert.deepEqual([other.version, other.tested, other.samples], ["10.9.9", false, r.samples]);
    assert.throws(() => decode(later.buffer.slice(0, later.length >> 1)), /^Error: error\.version$/);
    assert.throws(() => decode(buf.slice(0, buf.byteLength >> 1)), /^Error: error\.damaged$/);
  }
  const expectedFire = {
    2372649: [21397,10523,1072,206,110],
    694746: [6935,4067,55,170,125],
    759873: [8577,5243,66,219,138],
  };
  const candidates = r.events.filter(e => e[4]?.candidate);
  if (expectedFire[r.packets]) {
    assert.deepEqual([r.shots.length, r.shots.filter(s => s.batch).length,
      r.shots.filter(s => s.ref).length, candidates.length,
      r.events.filter(e => e[4]?.candidates > 1).length], expectedFire[r.packets]);
    assert.equal(r.fireErrors.invalid, 0);
    assert(r.shots.every(s => s.origin?.every(Number.isFinite) &&
      Math.abs(Math.hypot(...s.direction)-1) < 0.0005));
  }
  for (const [t,,, ,d] of candidates) {
    const {shot, offset} = d.candidate;
    assert(!shot.batch && shot.weapon === d.weapon && d.candidates === 1);
    assert(shot.ms <= t && t - shot.ms <= 1000 && offset < 100);
  }
  assert(!r.events.some(e => e[4]?.candidates > 1 && e[4].candidate));
  const expectedContacts = {
    2372649: [1020,64,12297,6,569,1],
    694746: [47,15,5412,0,494,0],
    759873: [61,14,6834,0,667,0],
  };
  if (expectedContacts[r.packets]) {
    const vehicles = new Set(r.tracks.filter(x => x.vehicle).map(x => x.id));
    assert.deepEqual([r.contacts.length, r.contacts.filter(x => vehicles.has(x.target)).length,
      r.shots.reduce((n,s) => n + (s.effects?.length || 0), 0), r.incompleteEffects,
      r.events.filter(e => e[4]?.trace).length, r.events.filter(e => e[4]?.traceCount > 1).length],
      expectedContacts[r.packets]);
    assert.equal(r.fireErrors.partialImpact + r.fireErrors.unknownBatch, 0);
    assert.equal(new Set(r.contacts.map(x => x.ref)).size, r.contacts.length);
    for (const x of r.contacts) {
      assert(x.shot && x.shot.ms <= x.ms && x.ref === x.shot.ref);
      assert.equal(BigInt(x.ref).toString(), x.ref);
    }
  }
  for (const [t, id,,,d] of r.events) {
    if (!d?.trace) continue;
    const {effect, index} = d.trace, x = effect.effects[index];
    assert.equal(d.traceCount, 1);
    assert.equal(effect.weapon, d.weapon);
    assert.equal(x.target, id);
    assert.deepEqual(x.position, d.hit);
    assert.deepEqual(x.start, d.origin);
    assert(!d.bone || x.bone === d.bone);
    assert(Math.abs(t - effect.ms) <= 500);
  }
  const expectedV7 = {
    2372649: [45,40,3216,30],
    694746: [15,12,2239,34],
    759873: [14,10,2927,57],
  };
  if (expectedV7[r.packets]) {
    const poses = r.contacts.filter(x => x.vehiclePose);
    for (const x of poses) {
      assert(x.vehiclePose.age >= 0 && x.vehiclePose.xyz.every(Number.isFinite));
    }
    assert.deepEqual([poses.length, poses.filter(x => x.vehiclePose.age <= 250).length,
      r.shots.flatMap(s => s.effects || []).filter(x => x?.secondary).length,
      r.events.filter(e => e[4]?.trace?.index > 0).length], expectedV7[r.packets]);
  }
  const expectedV3 = {
    2372649: [537, 114, 117, 63],
    694746: [164, 40, 40, 54],
    759873: [130, 42, 42, 63],
  };
  const byId = new Map(r.tracks.map((a) => [a.id, a]));
  if (expectedV3[r.packets]) {
    assert.deepEqual(
      [
        r.rides.length,
        new Set(r.tracks.filter((a) => a.side).map((a) => a.player)).size,
        Object.values(r.players).filter((p) => p.kit).length,
        r.objects.filter((o) => o.marker !== "YP").length,
      ],
      expectedV3[r.packets],
    );
    assert(Object.values(r.seatErrors).every((n) => !n));
    for (const seat of r.rides) {
      assert(seat.start < seat.end);
      assert.equal(byId.get(seat.soldier).player, seat.player);
      assert(
        r.players[seat.player].seat.some((v, i) => i % 2 && v === seat.seat),
      );
    }
  }
  // A wound is joined only to damage carried by the same actor update.
  const downs = r.events.filter((e) => e[2] === "down");
  const sum = summarize(r);
  // Every card agrees with the scoreboard, and its lists never name more than the game counted.
  {
    const cards = summarize.cardsOf(r, sum), seen = { wounds: 0, listed: 0, weapon: 0, over: 0 };
    for (const p of sum.players) {
      const card = cards.player(p.id);
      assert.equal(card.id, cards.person(p.id));
      if (p.kills == null) continue;
      for (const key of ["kills", "deaths", "wounds", "revives", "score"]) assert.equal(card.totals[key], p[key]);
      assert.equal(card.takes.length + card.missing, Math.max(p.wounds, card.takes.length));
      seen.over += card.takes.length > p.wounds;
      seen.wounds += p.wounds;
      seen.listed += card.takes.length;
      seen.weapon += card.takes.filter((t) => t.weapon).length;
      assert.equal(card.weapons.reduce((n, w) => n + w.count, 0), card.takes.length);
      assert(card.alive <= r.duration && card.seatedMs <= card.alive + 1000, p.id + " longer in vehicles than alive");
      for (const list of [card.lives, card.seated])
        list.forEach(([from, to], i) => assert(from <= to && to <= r.duration && (!i || from >= list[i - 1][1])));
    }
    assert.equal(seen.over, 0, "A card lists more than the game counted");
    assert(seen.listed >= seen.wounds * 0.9 || seen.wounds < 20, JSON.stringify(seen));
    // Counters split over the squads of a player never add up to more than the player has.
    const parts = new Map();
    for (const id of Object.keys(r.squads)) {
      const squad = cards.squad(+id);
      if (squad) {
        assert(squad.takes.length <= squad.totals.wounds, "Squad " + id + " lists more than the game counted");
        assert.equal(squad.missing, squad.totals.wounds - squad.takes.length);
      }
      for (const m of squad?.members || []) {
        assert(m.kills >= 0 && m.wounds >= 0 && m.deaths >= 0 && m.revives >= 0);
        parts.set(m.id, (parts.get(m.id) || 0) + m.wounds);
      }
    }
    for (const p of sum.players) if (p.wounds != null) assert((parts.get(p.id) || 0) <= p.wounds, p.id + " has more in squads");
    if (process.env.SHOW_CARDS) console.log(JSON.stringify(seen));
  }
  for (const [t, id, , n, d] of downs) {
    assert.equal(n, undefined);
    if (!d) continue;
    if (d.tallied && !("causer" in d)) continue; // wound without a damage record
    if (d.seated) assert(r.rides.some((x) => x.soldier === d.source && x.start <= t && t < x.end));
    assert(r.events.some((e) => e[2] === "hit" && e[0] === t && e[1] === id &&
      e[4].source === d.source && e[4].causer === d.causer && e[4].bone === d.bone));
  }
  assert.equal(sum.wounds.total, downs.length);
  assert.equal(sum.wounds.enemy + sum.wounds.friendly + sum.wounds.self + sum.wounds.unknown, downs.length);
  assert.equal(sum.players.reduce((k, p) => k + p.wounded, 0) + sum.unowned.wounded, sum.wounds.enemy);
  assert.equal(sum.players.reduce((k, p) => k + p.downs, 0) + sum.unowned.downs, downs.length);
  // history() keeps repeats, so prove that every wound flag follows a cleared one.
  for (const { wounds: w = [] } of r.tracks)
    for (let i = 3; i < w.length; i += 2) assert(!(w[i] && w[i - 2]), "Repeated wound flag");
  // Sources read from the recording itself, before the score counters are used.
  const direct = downs.filter((e) => e[4] && !e[4].tallied);
  const expectedV8 = {
    2372649: [334, 326, 281, 312, 8, 254, 114, 33, 253],
    694746: [255, 251, 250, 251, 8, 246, 40, 14, 142],
    759873: [314, 308, 308, 311, 8, 304, 42, 14, 94],
  };
  if (expectedV8[r.packets])
    assert.deepEqual([downs.length, downs.filter((e) => e[4] && "causer" in e[4]).length,
      direct.filter((e) => e[4].source).length,
      sum.placed, sum.fights.length,
      sum.wounds.enemy - downs.filter((e) => e[4]?.tallied).length, sum.players.length,
      downs.filter((e) => e[4]?.seated).length, Math.max(...Object.values(sum.final.scores))], expectedV8[r.packets]);
  // The scoreboard must agree with the totals the game keeps per team.
  assert.equal(r.scoreErrors.invalid, 0);
  const everyone = (key) => sum.players.reduce((n, p) => n + (p[key] || 0), 0);
  const byTeam = (key) => Object.values(sum.totals).reduce((n, t) => n + (t[key] || 0), 0);
  for (const [t, id, type, , d] of r.events) {
    if (!d?.tallied) continue;
    const a = byId.get(id), b = byId.get(d.source);
    assert(a.player !== b.player && (a.side === b.side) === (type === "up"));
    const key = { up: "revives", dead: "kills" }[type] || "wounds", rows = r.players[b.player].tally;
    assert(rows.some((v, i) => i % 2 === 0 && v >= t - 150 && v <= t + 1100 &&
      rows[i + 1][key] > (rows[i - 1]?.[key] || 0)));
  }
  // Two revives at once: only the one player within 5 m of the wounded is named. The same
  // rule must agree with every reviver the counters alone have settled.
  {
    const place = (a, t) => {
      let i = 0;
      while (i + 6 < a.points.length && a.points[i + 6] <= t) i += 6;
      return a.points.slice(i + 1, i + 4);
    }, metres = (a, b, t) => Math.hypot(...place(a, t).map((v, i) => v - place(b, t)[i])) / 100;
    const ups = r.events.filter((e) => e[2] === "up" && e[4]?.source);
    for (const [t, id, , , d] of ups) if (d.nearest) assert(metres(byId.get(id), byId.get(d.source), t) <= 5);
    const known = ups.filter((e) => !e[4].nearest);
    assert(known.filter(([t, id, , , d]) => metres(byId.get(id), byId.get(d.source), t) <= 5).length >= 0.97 * known.length);
    const expectedUps = { 2372649: [80, 80, 0], 694746: [54, 54, 0], 759873: [67, 67, 2], 1780376: [134, 134, 4], 2906438: [146, 146, 10] };
    const all = r.events.filter((e) => e[2] === "up").length;
    if (expectedUps[r.packets]) assert.deepEqual([all, ups.length, ups.length - known.length], expectedUps[r.packets]);
  }
  // Structures by marker, each once and inside the map.
  {
    assert.equal(new Set(r.objects.map((o) => o.id)).size, r.objects.length);
    assert(r.objects.every((o) => Math.abs(o.x) < 400000 && Math.abs(o.y) < 400000));
    const expectedObjects = { 2372649: 144, 694746: 64, 759873: 78, 1780376: 155, 356597: 38, 2906438: 148, 3198377: 566 };
    if (expectedObjects[r.packets]) assert.equal(r.objects.length, expectedObjects[r.packets]);
  }
  const count = (type, test = () => true) => r.events.filter((e) => e[2] === type && test(e[4])).length;
  // score rows, kills, deaths, wounds, revives | deaths, killers, revives, medics, new wound sources
  const expectedV10 = {
    2372649: [6898, 236, 260, 323, 80, 273, 198, 80, 80, 47],
    694746: [2370, 191, 192, 255, 54, 195, 163, 54, 54, 4],
    759873: [3146, 237, 238, 318, 67, 240, 201, 67, 67, 6],
  };
  // Deaths credited to the last wounder: same soldier, no revive in between, never the victim.
  for (const [t, id, , , d] of r.events.filter((e) => e[2] === "dead" && e[4]?.wounder)) {
    const last = r.events.filter((e) => e[1] === id && e[0] <= t && ["down", "up"].includes(e[2])).sort((a, b) => a[0] - b[0]).at(-1);
    assert(last[2] === "down" && last[4].source === d.source && !d.tallied);
    assert.notEqual(byId.get(id).player, byId.get(d.source).player);
  }
  // The game leaves deaths caused by a teammate out of the counter, and only those.
  const taken = new Set(), left = { mate: 0, foe: 0 };
  let mateCounted = 0;
  for (const [t, id, , , d] of r.events.filter((e) => e[2] === "dead").sort((a, b) => a[0] - b[0])) {
    const a = byId.get(id), rows = r.players[a.player]?.tally;
    if (!rows || !d?.source) continue;
    let i = 0;
    for (; i < rows.length; i += 2)
      if (rows[i] >= t - 150 && rows[i] <= t + 1500 && !taken.has(rows[i + 1]) &&
        (rows[i + 1].deaths || 0) > (rows[i - 1]?.deaths || 0)) break;
    const mate = byId.get(d.source).side === a.side;
    if (i >= rows.length) left[mate ? "mate" : "foe"]++;
    else {
      taken.add(rows[i + 1]);
      if (mate) mateCounted++;
    }
  }
  // Ended radios: [shovel steps, certain diggers, players only near, shooters, other losses]
  const downed = sum.bases.filter((b) => b.ended).map(({ takedown: k }) =>
    [k.steps, k.dug.filter((x) => x.sure).length, k.dug.filter((x) => !x.sure).length, k.shot.length, k.unknown].join());
  const expectedV13 = {
    2372649: [10, 0, 0, ["0,0,0,1,6", "48,1,3,0,1", "46,1,2,0,0", "46,2,4,0,1", "48,0,6,0,1", "48,1,2,0,1"]],
    694746: [2, 0, 0, ["46,1,0,0,0"]],
    759873: [3, 0, 0, ["23,1,0,0,0", "44,2,0,0,2", "8,1,0,0,1"]],
  };
  if (expectedV13[r.packets]) {
    assert.deepEqual([left.mate, left.foe, mateCounted, downed], expectedV13[r.packets]);
  }
  const expectedV12 = { 2372649: 47, 694746: 30, 759873: 39 };
  if (expectedV12[r.packets]) assert.equal(count("dead", (d) => d?.wounder), expectedV12[r.packets]);
  // Narva, Squad 10.6.0. Deaths and killers come from the events, the rest must equal the team totals.
  if (r.packets === 1780376) {
    assert.deepEqual([downs.length, count("down", (d) => d?.source), count("dead"), count("dead", (d) => d?.source),
      count("up"), r.rides.length, sum.bases.length, r.objectives.length], [482, 480, 349, 337, 134, 405, 10, 7]);
    for (const key of ["kills", "deaths", "wounds", "revives"]) assert.equal(everyone(key), byTeam(key));
    assert.deepEqual([everyone("kills"), everyone("wounds"), everyone("revives")], [331, 479, 134]);
    assert.equal(r.outcome.tickets, 103);
  }
  if (expectedV10[r.packets]) {
    assert.deepEqual([r.scoreErrors.rows, everyone("kills"), everyone("deaths"), everyone("wounds"),
      everyone("revives"), count("dead"), count("dead", (d) => d?.tallied), count("up"), count("up", Boolean),
      count("down", (d) => d?.tallied)], expectedV10[r.packets]);
    for (const key of ["kills", "wounds", "revives"]) assert.equal(everyone(key), byTeam(key));
    assert(byTeam("deaths") - everyone("deaths") <= 1);
    assert.equal(r.outcome.tickets, sum.final.scores[sum.final.winner]);
    assert.equal(r.teams[sum.final.winner], r.outcome.team);
  }
  // Structures and vehicle claims, tested against data they are not derived from.
  const { habState, valueAt } = summarize;
  const radios = new Map(sum.bases.map((b) => [b.radio.id, b.radio]));
  const born = {};
  for (const hab of r.objects.filter((o) => o.marker === "HAB"))
    for (const { side, points: p } of r.tracks)
      if (side && p[0] >= 60000 && Math.hypot(p[1] - hab.x, p[2] - hab.y) < 1500 && Math.abs(p[3] - hab.z) < 1000) {
        // The opening moment comes from the game clock and can be a few packets late.
        const now = habState(hab, radios.get(hab.fob), p[0]),
          k = now === "waiting" ? habState(hab, radios.get(hab.fob), p[0] + 250) : now;
        born[k] = (born[k] || 0) + 1;
      }
  // The spawn point says itself when it is open: nobody appears at a HAB that is closed.
  assert.equal(r.partErrors.invalid, 0);
  for (const s of r.spawns) assert(r.objects.some((o) => o.id === s.object && o.marker === s.kind), "Spawn without a structure");
  assert(["sieged", "building", "radio"].every((k) => !born[k]), JSON.stringify(born));
  // Vehicle guns: a shot that leaves next to exactly one armed vehicle goes where its gun points.
  {
    const near = (p, t) => {
      let i = p.findLastIndex((v, k) => k % 6 === 0 && v <= t);
      return i >= 0 && t - p[i] < 400 ? i : -1;
    };
    const off = [], guns = r.guns.filter((g) => g.vehicle && !g.on);
    for (const s of r.shots.filter((s) => s.origin && s.direction).filter((s, i, all) => i % Math.ceil(all.length / 3000) === 0)) {
      const found = guns.filter((g) => s.ms >= g.start && s.ms < g.end).flatMap((g) => {
        const p = byId.get(g.vehicle)?.points, i = p ? near(p, s.ms) : -1;
        return i >= 0 && Math.hypot(p[i + 1] - s.origin[0], p[i + 2] - s.origin[1], p[i + 3] - s.origin[2]) < 500 ? [[g, p[i + 4]]] : [];
      });
      if (found.length !== 1 || /Soldier|Rifle|M4A1|AK|M240|M249|RP[KD]|SVD|M110/.test(s.name)) continue;
      const [g, hull] = found[0], k = g.aim.findLastIndex((v, j) => j % 3 === 0 && v <= s.ms);
      if (k < 0) continue;
      const shot = (Math.atan2(s.direction[1], s.direction[0]) * 180) / Math.PI;
      off.push(Math.abs(((((hull + g.base + g.aim[k + 1] - shot + 540) % 360) + 360) % 360) - 180));
    }
    off.sort((a, b) => a - b);
    if (process.env.SHOW) console.log("guns", off.length, "median", off[off.length >> 1]?.toFixed(2), "within 10", (off.filter((x) => x < 10).length / off.length).toFixed(3));
    if (off.length >= 30) assert(off[off.length >> 1] < 3, "Gun lines are off: " + off[off.length >> 1]);
  }
  // Only the squad leader of that moment holds the radio, although nothing in the decoder says so.
  for (const a of r.tracks)
    for (let i = 0; i < (a.radio?.length || 0); i += 2)
      if (a.radio[i + 1]) assert.equal(valueAt(r.leaders[valueAt(r.players[a.owner]?.squad, a.radio[i])], a.radio[i]), a.owner);
  assert(r.server.every((v, i) => (i % 2 ? v > 0 && v < 200 : i === 0 || v > r.server[i - 2])));
  for (const { ping } of Object.values(r.players)) assert(!ping || ping.every((v, i) => i % 2 === 0 || (v >= 0 && v <= 1020 && v % 4 === 0)));
  for (const z of r.objectives) assert(!z.advantage || z.advantage.every((v, i) => i % 2 === 0 || (v >= 0 && Number.isInteger(v))), "Advantage");
  assert(!r.idleZones.some((z) => z.owner || z.capturing || z.progress));
  let claimed = 0, sameSquad = 0;
  for (const ride of r.rides) {
    const claim = valueAt(byId.get(ride.vehicle)?.claim, ride.start + 500),
      squad = valueAt(r.players[ride.player].squad, ride.start + 500);
    if (!claim || !squad) continue;
    assert.equal(r.teamIds[claim], r.teamIds[squad]);
    claimed++;
    if (claim === squad) sameSquad++;
  }
  // Losing a radio costs 20 tickets, removing one costs none. Tickets stop with the match.
  for (const { radio, ended, lost } of sum.bases) {
    const series = sum.tickets[radio.side] || [];
    const cost = series.some((v, i) => i > 1 && i % 2 === 0 && Math.abs(v - radio.end) < 2500 &&
      series[i - 1] - series[i + 1] === 20);
    if (ended && expected[r.packets] && radio.end < r.outcome.ms) assert.equal(cost, lost);
  }
  for (const o of r.objects) {
    if (!expected[r.packets]) break;
    if (o.fob) assert(o.side && o.side === radios.get(o.fob)?.side);
    if (o.marker === "RP") assert(r.squadNumbers[o.squad] && r.teamIds[o.squad]);
  }
  if (expected[r.packets])
    assert.equal(r.objects.filter((o) => o.fob && !o.by).length, r.packets === 1780376 ? 1 : 0);
  // Vehicle parts: health stays within the full value, and most losses coincide with an
  // impact message that names the very same part. That message is decoded separately.
  {
    const touched = new Map();
    for (const shot of r.shots)
      for (const x of shot.effects || [])
        if (x) touched.set(x.component, [...(touched.get(x.component) || []), shot.ms]);
    const parts = r.tracks.flatMap((a) => a.parts || []);
    let losses = 0, seen = 0;
    for (const part of parts)
      for (let i = 0; i < part.hp.length; i += 2) {
        assert(part.hp[i + 1] > -1 && part.hp[i + 1] <= 5000);
        if (part.full) assert(part.hp[i + 1] <= part.full + 0.5);
        if (!i || part.hp[i + 1] >= part.hp[i - 1]) continue;
        losses++;
        if (touched.get(part.id)?.some((t) => Math.abs(t - part.hp[i]) <= 300)) seen++;
      }
    // A first value that arrives late counts as a blow: the part is gone,
    // was higher later or on another vehicle of that type, a hit names it,
    // or the hull took damage at that very moment.
    const highest = new Map();
    for (const a of r.tracks)
      for (const p of a.parts || [])
        for (let i = 1; i < p.hp.length; i += 2)
          highest.set(a.name + p.name, Math.max(highest.get(a.name + p.name) || 0, p.hp[i]));
    for (const a of r.tracks.filter((x) => x.vehicle))
      for (const blow of summarize.vehicleBlows(r, a))
        for (const { part, left } of blow.parts)
          if (left != null)
            assert(part.hp[1] <= 0 || a.hp.some((v, i) => i % 2 === 0 && v === part.hp[0]) || highest.get(a.name + part.name) > part.hp[1] + 0.5 || touched.get(part.id)?.some((t) => Math.abs(t - part.hp[0]) <= 300), a.name + " " + part.name);
    const expectedParts = {
      2372649: [252, 313, 293, 311],
      694746: [136, 76, 71, 91],
      759873: [158, 68, 62, 62],
      1780376: [271, 424, 373, 309],
      2906438: [204, 148, 117, 335],
      3198377: [334, 318, 256, 557],
    };
    if (expectedParts[r.packets])
      assert.deepEqual([parts.length, losses, seen, r.tracks.filter((a) => a.vehicle)
        .reduce((n, a) => n + summarize.vehicleBlows(r, a).length, 0)], expectedParts[r.packets]);
  }
  // Al Basrah, an invasion with insurgents: motorcycles, their own radio, explosives with a
  // scale of their own, and a winner without a ticket count.
  if (r.packets === 3198377) {
    const kind = (m) => r.objects.filter((o) => o.marker === m).length;
    assert.deepEqual(["FOB", "HAB", "RP", "AM", "YP"].map(kind), [6, 7, 18, 26, 509]);
    assert(r.objects.some((o) => o.name === "BP_FobRadio_INS_C" && o.marker === "FOB"));
    assert.deepEqual(sum.final, { ms: 3288802, scores: { INS: 552, USA: 0 }, winner: "INS" });
    assert.equal(r.outcome.tickets, undefined);
    // The attackers gain tickets within a second of each zone they take.
    assert.deepEqual(r.objectives.map((z) => [z.name, z.owner]), [["01-BasrahAirport_14", [874323, 0, 994917, 1]],
      ["01-BasrahAirport_15", [2384844, 0, 2453480, 1]]]);
    const attack = r.tickets.filter((t) => t[1] === r.teams.USA);
    const gains = attack.filter((t, i) => i && t[2] > attack[i - 1][2]).map((t) => t[0]);
    assert.equal(gains.length, 2);
    r.objectives.forEach((z, i) => assert(gains[i] > z.owner[2] && gains[i] - z.owner[2] < 1000));
    const wheels = r.tracks.flatMap((a) => a.parts || []).filter((p) => /^(Front|Rear)_wheel/i.test(p.name));
    assert(wheels.length && wheels.every((p) => p.kind === "wheel"));
    assert.deepEqual([downs.length, count("dead"), count("up"), wheels.length], [550, 468, 118, 42]);
    for (const key of ["kills", "revives"]) assert.equal(everyone(key), byTeam(key));
    assert.deepEqual([everyone("kills"), everyone("wounds"), byTeam("wounds")], [424, 549, 551]);
  }
  // Marks of squad and fireteam leaders. What enemy marks mean is tested against where the
  // enemy really was: whatever stands within 60 m of such a mark belongs to the other side.
  {
    const expectedMarks = { 356597: 167, 694746: 1081, 759873: 1073, 1780376: 1148, 2372649: 1752, 2906438: 1900, 3198377: 1492 };
    if (expectedMarks[r.packets]) assert.equal(r.marks.length, expectedMarks[r.packets]);
    assert.equal(r.markErrors.invalid, 0);
    for (const m of r.marks) {
      assert(m.start <= m.end && m.end <= r.duration && Math.abs(m.x) < 400000 && Math.abs(m.y) < 400000);
      assert(r.squads[m.squad] && r.teamIds[m.squad] === m.team && r.squadNumbers[m.squad] === m.number);
    }
    const numbers = {};
    for (const a of r.tracks) {
      const squads = r.players[a.owner || a.bindings?.[1]]?.squad || [];
      if (a.side) for (let i = 1; i < squads.length; i += 2) if (r.teamIds[squads[i]]) {
        const row = (numbers[a.side] ??= {});
        row[r.teamIds[squads[i]]] = (row[r.teamIds[squads[i]]] || 0) + 1;
      }
    }
    const teamOf = (side) => +Object.entries(numbers[side] || {}).sort((a, b) => b[1] - a[1])[0]?.[0];
    let foe = 0, own = 0;
    for (const m of r.marks) {
      const marker = { Option_FOB: "FOB", Option_HAB: "HAB", Option_Rally: "RP" }[m.kind];
      const near = r.objects.filter((o) => marker === o.marker && o.side && o.start <= m.start && o.end >= m.start)
        .sort((a, b) => Math.hypot(a.x - m.x, a.y - m.y) - Math.hypot(b.x - m.x, b.y - m.y))[0];
      if (near && Math.hypot(near.x - m.x, near.y - m.y) <= 6000) teamOf(near.side) === m.team ? own++ : foe++;
    }
    assert.equal(own, 0);
    // Direction arrows run from 50 to 500 m and lie flat.
    const arrows = r.marks.filter((m) => m.aim), expectedArrows = { 694746: 2, 759873: 6, 1780376: 9, 2372649: 10, 2906438: 29, 3198377: 7 };
    if (expectedArrows[r.packets]) assert.equal(arrows.length, expectedArrows[r.packets]);
    for (const m of arrows) assert(/Director$|^CO_Orderline$/.test(m.kind) && m.aim[0] >= 5000 && m.aim[0] <= 50000 && Math.abs(m.aim[1]) <= 180 && !m.aim[2]);
    const expectedFoes = { 694746: 9, 759873: 6, 1780376: 19, 2372649: 7, 2906438: 17, 3198377: 11 };
    if (expectedFoes[r.packets]) assert.equal(foe, expectedFoes[r.packets]);
  }
  // Every zone of a known layer has a place on the map.
  {
    const spots = globalThis.replayZones[r.layer];
    if (r.objectives.length) assert(spots, r.layer);
    for (const z of r.objectives) assert(spots[z.name] || spots[z.name.split("_UAID_")[0]], z.name);
  }
  // No structure stands further from its radio than the drawn build range.
  for (const base of sum.bases)
    for (const o of base.parts) assert(Math.hypot(o.x - base.radio.x, o.y - base.radio.y) <= 15000, o.name);
  // Thrown items start at the hand of the soldier the recording names, blasts match the
  // damage they did, and every squad has its founder and at most nine members.
  {
    const track = new Map(r.tracks.map((a) => [a.id, a])), value = summarize.valueAt;
    assert.equal(r.looseErrors, 0);
    for (const item of r.air) {
      const p = item.points, hand = track.get(item.by)?.points;
      if (item.kind === "uav") { assert(item.radius > 5000 && item.arrived > item.start && item.turn.length > 100); continue; }
      let i = 0;
      while (i + 6 < hand.length && hand[i + 6] <= p[0]) i += 6;
      assert(Math.hypot(p[1] - hand[i + 1], p[2] - hand[i + 2], p[3] - hand[i + 3]) < 300, item.name);
      if (item.seen) assert(item.blast - item.start > 3000 && item.blast - item.start < 4200);
    }
    const squads = Object.entries(r.squads);
    for (const [id, s] of squads)
      for (let t = s.start; t < s.end; t += 60000)
        assert(Object.values(r.players).filter((p) => t < p.end && value(p.squad, t) === +id).length <= 9);
    for (const h of r.commanders)
      for (let i = 0; i < h.length; i += 2) {
        if (!h[i + 1]) continue;
        const squad = value(r.players[h[i + 1]].squad, h[i] + 1000);
        assert(value(r.squads[squad].command, h[i] + 1000) && value(r.leaders[squad], h[i] + 1000) === h[i + 1]);
      }
    const kinds = (k) => r.air.filter((a) => a.kind === k).length,
      expectedAir = {
        2372649: [128, 4, 1, 10, 31, 31, 2],
        694746: [84, 0, 0, 13, 17, 17, 0],
        759873: [97, 0, 0, 10, 15, 15, 0],
        1780376: [164, 6, 1, 22, 23, 23, 2],
        356597: [13, 1, 0, 1, 29, 29, 1],
        2906438: [209, 8, 2, 40, 32, 32, 2],
      };
    if (expectedAir[r.packets])
      assert.deepEqual([kinds("thrown"), kinds("drone"), kinds("uav"), r.air.filter((a) => a.seen).length,
        squads.length, squads.filter((s) => s[1].founder).length, r.commanders.length], expectedAir[r.packets]);
  }
  const expectedV11 = {
    2372649: [10, 3, 3, 81, { open: 102 }, 534, 445],
    694746: [3, 1, 0, 10, { open: 30 }, 164, 148],
    759873: [4, 3, 0, 15, { open: 87 }, 130, 119],
  };
  if (expectedV11[r.packets])
    assert.deepEqual([sum.bases.length, sum.bases.filter((b) => b.lost).length,
      sum.bases.filter((b) => b.ended && !b.lost).length,
      r.objects.filter((o) => o.marker === "YP").length, born, claimed, sameSquad], expectedV11[r.packets]);
  if (process.env.SHOW_SUMMARY)
    console.log(sum.wounds, sum.unowned, sum.downs, sum.fights, sum.players.length, sum.players.slice(0, 4));
  const flight = r.tracks.filter((a) => a.air);
  const totals = [
    r.objectives.length,
    r.objectives.reduce((n, z) => n + z.progress.length / 2, 0),
    r.objectives.reduce((n, z) => n + (z.owner?.length || 0) / 2, 0),
  ];
  const expectedZones = {
    2372649: [7, 1173, 11],
    694746: [4, 999, 7],
    759873: [3, 1120, 11],
  };
  if (expectedZones[r.packets]) {
    assert.equal(r.objectiveErrors.invalid, 0);
    assert.deepEqual(totals, expectedZones[r.packets]);
    assert.equal(flight.length, r.layout === 0 ? 6 : 0);
    assert.equal(
      flight.reduce((sum, a) => sum + a.points.length / 6, 0),
      r.layout === 0 ? 23346 : 0,
    );
    for (const a of flight) {
      assert.equal(a.points.length / 6, a.flight.length / 5);
      assert(a.flight.every(Number.isFinite));
    }
  }
  const soldiers = r.tracks
    .filter((t) => t.side)
    .reduce((sum, t) => sum + t.points.length / 6, 0);
  const result = [
    r.layout,
    soldiers,
    r.samples - soldiers,
    r.tracks.filter((t) => t.vehicle).length,
    r.tickets.length,
    r.events.filter((e) => e[2] === "lost").length,
  ];
  assert(
    r.tracks.every(
      (t) => t.points.length % 6 === 0 && t.points.every(Number.isFinite),
    ),
  );
  later.push(() => smallFile(r, buf.byteLength));
  if (expected[r.packets]) assert.deepEqual(result, expected[r.packets]);
  const expectedDetails = {
    2372649: [939, 586, 161],
    694746: [578, 495, 34],
    759873: [732, 669, 38],
  };
  const hits = r.events.filter((e) => e[2] === "hit");
  if (expectedDetails[r.packets]) {
    assert.deepEqual(
      [
        hits.length,
        hits.filter((e) => e[4].bone).length,
        hits.filter((e) => e[4].center).length,
      ],
      expectedDetails[r.packets],
    );
    assert.equal(r.skippedHitInfo, 0);
  }
  assert.throws(() => decode(buf.slice(0, Math.floor(buf.byteLength / 2))));
  console.log(r.layer, r.packets, result);
}
(async () => {
  await filmCheck();
  for (const run of later) await run();
  console.log("PASS");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
