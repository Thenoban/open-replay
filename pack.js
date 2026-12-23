// The small match file (.openreplay): a decoded match, thinned and compressed.
// One function, because the page sends its text to a worker.
// Layout: "OPENREPLAY1\n", then gzip of [JSON length, uint32][JSON][number columns].
function matchFile() {
  const MAGIC = "OPENREPLAY",
    VERSION = 1,
    MAX_OPEN = 512 * 1024 ** 2, // decompressed bytes
    WIDTH = { points: 6, flight: 5, aim: 3 },
    // Largest distance between a dropped sample and the line that replaces it: cm and degrees.
    OFF = [0, 25, 25, 50, 8, 5, 5],
    GAP = 500, // ms, the player does not connect samples further apart
    STEP = 250, // ms between the samples put back when the file is opened
    // Places, directions and angles are rounded: 0.01 cm or 0.1 degrees. Every other number stays as recorded.
    ROUND = ["points", "roll", "aim", "flight", "turn"],
    PLACE = ["origin", "direction", "hit", "center", "rawHit", "surfaceNormal", "traceStart", "traceEnd", "position", "start", "normal", "xyz", "x", "y", "z", "effects"];
  const turn = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

  // Which samples of a track stay. Everything else lies close to a line between two of them.
  function keep(a, pins) {
    const p = a.points,
      n = p.length / 6,
      kept = n ? [0] : [],
      fits = (i, j) => {
        const s = i * 6, e = j * 6, span = p[e] - p[s];
        if (!(span > 0)) return false;
        for (let k = i + 1; k <= j; k++) {
          const c = k * 6;
          if (p[c] - p[c - 6] > GAP || (k < j && pins?.has(k))) return false;
          const f = (p[c] - p[s]) / span;
          for (let v = 1; v < 4; v++) if (Math.abs(p[s + v] + f * (p[e + v] - p[s + v]) - p[c + v]) > OFF[v]) return false;
          for (let v = 4; v < 6; v++) if (Math.abs(turn(p[s + v] + f * turn(p[e + v] - p[s + v]) - p[c + v])) > OFF[v]) return false;
          if (a.roll && Math.abs(turn(a.roll[i] + f * turn(a.roll[j] - a.roll[i]) - a.roll[k])) > OFF[6]) return false;
        }
        return true;
      };
    for (let i = 0; i < n - 1; ) {
      let best = i + 1;
      for (let step = 1, j = i + 2; j < n && fits(i, j); step = Math.min(step * 2, 32), j += step) best = j;
      kept.push(best);
      i = best;
    }
    return kept;
  }
  function thin(match) {
    // The samples around every event stay, so distances and fights come out the same.
    const byId = new Map(match.tracks.map((a) => [a.id, a])),
      pins = new Map(),
      // With a spot, only a body within 4 m of it matters.
      pin = (id, ms, spot) => {
        const p = byId.get(id)?.points;
        if (!p?.length) return;
        let lo = 0, hi = p.length / 6;
        while (lo + 1 < hi) {
          const k = (lo + hi) >> 1;
          if (p[6 * k] <= ms) lo = k;
          else hi = k;
        }
        if (spot && Math.hypot(p[6 * lo + 1] - spot.x, p[6 * lo + 2] - spot.y) > 400) return;
        if (!pins.has(id)) pins.set(id, new Set());
        pins.get(id).add(lo).add(lo + 1);
      };
    const rides = new Map();
    for (const r of match.rides) rides.set(r.soldier, [...(rides.get(r.soldier) || []), r]);
    for (const [ms, id, , , d] of match.events)
      for (const body of [id, d?.source])
        if (body) {
          pin(body, ms);
          for (const r of rides.get(body) || []) if (r.start <= ms && ms <= r.end) pin(r.vehicle, ms);
        }
    // Who digs down a radio is told by who stands within 2 m when it loses health.
    const soldiers = match.tracks.filter((a) => a.side);
    for (const o of match.objects)
      for (let i = 2; i < (o.health?.length || 0); i += 2)
        if (o.health[i + 1] < o.health[i - 1])
          for (const a of soldiers) if (a.points[0] <= o.health[i] && a.end >= o.health[i] - 8000) pin(a.id, o.health[i], o);
    return match.tracks.map((a) => {
      // The pitch of a soldier's view is not shown anywhere.
      const { look, ...rest } = a;
      if (a.flight || (a.roll && a.roll.length !== a.points.length / 6)) return rest;
      const kept = keep(a, pins.get(a.id)),
        points = new Float32Array(kept.length * 6);
      kept.forEach((k, i) => points.set(a.points.subarray(k * 6, k * 6 + 6), i * 6));
      const row = { ...rest, points, joined: kept.map((k, i) => (i && k - kept[i - 1] > 1 ? 1 : 0)) };
      if (a.roll) row.roll = Float32Array.from(kept, (k) => a.roll[k]);
      return row;
    });
  }
  // Samples between two joined ones come back on the line, close enough for the player to connect.
  function fill(a) {
    const { points: p, roll, joined } = a;
    delete a.joined;
    if (!joined) return;
    const out = [], rolls = [];
    for (let i = 0; i < p.length / 6; i++) {
      const c = i * 6, s = c - 6, span = joined[i] ? p[c] - p[s] : 0;
      for (let k = 1, parts = Math.ceil(span / STEP); k < parts; k++) {
        const f = k / parts;
        out.push(Math.round(p[s] + f * span));
        for (let v = 1; v < 4; v++) out.push(p[s + v] + f * (p[c + v] - p[s + v]));
        for (let v = 4; v < 6; v++) out.push(p[s + v] + f * turn(p[c + v] - p[s + v]));
        if (roll) rolls.push(roll[i - 1] + f * turn(roll[i] - roll[i - 1]));
      }
      for (let v = 0; v < 6; v++) out.push(p[c + v]);
      if (roll) rolls.push(roll[i]);
    }
    a.points = new Float32Array(out);
    if (roll) a.roll = new Float32Array(rolls);
  }

  const word = new DataView(new ArrayBuffer(4)),
    bits = (v) => (word.setFloat32(0, v), word.getInt32(0)),
    number = (v) => (word.setInt32(0, v), word.getFloat32(0));
  // Numbers go into columns of differences, everything else into JSON.
  function encode(match) {
    let bytes = new Uint8Array(1 << 20), size = 0;
    const write = (v) => {
      if (size + 10 > bytes.length) {
        const more = new Uint8Array(bytes.length * 2);
        more.set(bytes);
        bytes = more;
      }
      for (v = v < 0 ? -v * 2 - 1 : v * 2; v > 127; v = Math.floor(v / 128)) bytes[size++] = (v % 128) + 128;
      bytes[size++] = v;
    };
    const column = (list, key) => {
      // Build points are also called "points", but only recorded paths are typed arrays.
      const place = ArrayBuffer.isView(list) && ROUND.includes(key),
        width = (place && WIDTH[key]) || 2,
        w = list.length % width ? 1 : width,
        scales = [], from = size;
      for (let c = 0; c < w; c++) {
        let whole = true;
        for (let i = c; i < list.length && whole; i += w) whole = Number.isInteger(list[i]);
        // Scale 0 keeps the bits of a 32-bit number.
        const scale = whole ? 1 : !place ? 0 : c > 3 || key === "roll" || (c && key === "aim") ? 10 : 100;
        scales.push(scale);
        for (let i = c, last = 0; i < list.length; i += w) {
          const v = scale ? Math.round(list[i] * scale) : bits(list[i]);
          write(v - last);
          last = v;
        }
      }
      return { "#": [ArrayBuffer.isView(list) ? 1 : 0, list.length, from, ...scales] };
    };
    const seen = new Map(), shared = [];
    const count = (v) => {
      if (!v || typeof v !== "object" || ArrayBuffer.isView(v)) return;
      const n = seen.get(v) || 0;
      seen.set(v, n + 1);
      if (!n) for (const k in v) count(v[k]);
    };
    count(match);
    const slots = new Map();
    const plain = (v, key, place) => {
      if (typeof v === "number") {
        if (!Number.isFinite(v)) throw Error("number");
        if (Number.isInteger(v)) return v;
        const scale = Math.abs(v) >= 100 ? 100 : 1e5;
        return place || PLACE.includes(key) ? Math.round(v * scale) / scale : v;
      }
      if (v === undefined) return { $: -1 };
      if (!v || typeof v !== "object") return v;
      // An object that is used twice is stored once.
      if (seen.get(v) > 1) {
        if (!slots.has(v)) {
          const slot = shared.push(null) - 1;
          slots.set(v, slot);
          shared[slot] = body(v, key, place);
        }
        return { $: slots.get(v) };
      }
      return body(v, key, place);
    };
    const single = (v) => Number.isFinite(v) && Math.fround(v) === v;
    const body = (v, key, place = PLACE.includes(key)) => {
      if (ArrayBuffer.isView(v)) return column(v, key);
      if (Array.isArray(v))
        return v.length > 7 && v.every(single) ? column(v, key) : v.map((x) => plain(x, "", place));
      return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, plain(x, k, place || undefined)]));
    };
    const text = new TextEncoder().encode(JSON.stringify({ match: plain(match), shared }));
    return join(text, bytes.subarray(0, size));
  }
  function join(text, columns) {
    const all = new Uint8Array(4 + text.length + columns.length);
    new DataView(all.buffer).setUint32(0, text.length);
    all.set(text, 4);
    all.set(columns, 4 + text.length);
    return all;
  }
  function split(all) {
    const length = new DataView(all.buffer, all.byteOffset).getUint32(0);
    if (length > all.length - 4) throw Error("error.damaged");
    return [JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + length))), all.subarray(4 + length)];
  }
  function decode(all) {
    const [{ match, shared }, columns] = split(all);
    const column = ([typed, length, from, ...scales]) => {
      const w = scales.length;
      if (!(w > 0 && length >= 0 && from >= 0 && length <= columns.length - from)) throw Error("error.damaged");
      const list = typed ? new Float32Array(length) : new Array(length).fill(0);
      let at = from;
      for (let c = 0; c < w; c++)
        for (let i = c, last = 0; i < length; i += w) {
          let v = 0, scale = 1, byte;
          do {
            byte = columns[at++];
            if (byte === undefined) throw Error("error.damaged");
            v += (byte % 128) * scale;
            scale *= 128;
          } while (byte > 127);
          last += v % 2 ? -(v + 1) / 2 : v / 2;
          list[i] = scales[c] ? last / scales[c] : number(last);
        }
      return list;
    };
    const value = (v) => {
      if (!v || typeof v !== "object") return v;
      if (v["#"]) return column(v["#"]);
      if (v.$ !== undefined) return v.$ < 0 ? undefined : done[v.$];
      for (const k of Object.keys(v)) v[k] = value(v[k]);
      return v;
    };
    // Columns inside the shared list first, so that a reference finds the finished object.
    const done = shared.map((v) => (v["#"] ? column(v["#"]) : v));
    done.forEach((v, i) => shared[i]["#"] || value(v));
    value(match);
    return match;
  }
  async function squeeze(all) {
    const stream = new Blob([all]).stream().pipeThrough(new CompressionStream("gzip"));
    return new Uint8Array(await new Response(new Blob([MAGIC + VERSION + "\n", await new Response(stream).blob()]).stream()).arrayBuffer());
  }
  const head = (buffer) => new TextDecoder("latin1").decode(new Uint8Array(buffer, 0, Math.min(12, buffer.byteLength)));
  async function unzip(buffer) {
    if (head(buffer) !== MAGIC + VERSION + "\n") throw Error("error.newer");
    const reader = new Blob([new Uint8Array(buffer, 12)]).stream().pipeThrough(new DecompressionStream("gzip")).getReader(),
      parts = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > MAX_OPEN) throw Error("error.damaged");
      parts.push(value);
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const part of parts) all.set(part, (at += part.length) - part.length);
    return all;
  }
  const nameless = (players) =>
    Object.fromEntries(Object.entries(players).map(([id, { alias, ...rest }]) => [id, rest]));

  return {
    is: (buffer) => head(buffer).startsWith(MAGIC),
    async pack(match, names) {
      const players = names ? match.players : nameless(match.players);
      return squeeze(encode({ ...match, players, tracks: thin(match) }));
    },
    async unpack(buffer) {
      const match = decode(await unzip(buffer));
      match.tracks.forEach(fill);
      const ok =
        Number.isFinite(match.duration) && typeof match.layer === "string" && match.players && match.teams &&
        ["tracks", "events", "tickets", "sides", "objectives", "objects", "marks", "air", "shots", "rides"].every((k) => Array.isArray(match[k])) &&
        match.tracks.every((a) => a.points instanceof Float32Array && a.points.length && a.points.length % 6 === 0);
      if (!ok) throw Error("error.damaged");
      return match;
    },
    // Save a small file again. It is not thinned a second time.
    async again(buffer, names) {
      if (names) return new Uint8Array(buffer);
      const [json, columns] = split(await unzip(buffer));
      json.match.players = nameless(json.match.players);
      return squeeze(join(new TextEncoder().encode(JSON.stringify(json)), columns));
    },
  };
}
if (typeof module !== "undefined") module.exports = matchFile();
