"use strict";
// Writes H.264 frames into an MP4 file: one picture track, no sound. The index comes first,
// so the film starts before it is fully loaded. Every frame lasts equally long.
function mp4({ width, height, rate, config, color, frames }) {
  const u16 = (...list) => list.flatMap((n) => [(n >> 8) & 255, n & 255]),
    u32 = (...list) => list.flatMap((n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]),
    text = (s) => [...s].map((c) => c.charCodeAt(0)),
    none = (n) => Array(n).fill(0),
    join = (parts) => {
      const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) {
        all.set(p, at);
        at += p.length;
      }
      return all;
    },
    box = (name, ...parts) => {
      const body = join(parts);
      return join([u32(body.length + 8), text(name), body]);
    };
  const step = 1000,
    scale = rate * step,
    length = frames.length * step,
    matrix = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000),
    // The numbers of the standard for the color spaces a browser names.
    kinds = { bt709: 1, bt470bg: 5, smpte170m: 6, "iec61966-2-1": 13, bt2020: 9, "bt2020-ncl": 9, rgb: 0 },
    kind = (name) => kinds[name] ?? 2,
    keys = frames.flatMap((f, i) => (f.key ? [i + 1] : []));
  const avc1 = box(
    "avc1",
    none(6), u16(1), none(16), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), none(32), u16(24, 0xffff),
    box("avcC", config),
    ...(color ? [box("colr", text("nclx"), u16(kind(color.primaries), kind(color.transfer), kind(color.matrix)), [color.fullRange ? 128 : 0])] : []),
  );
  const index = (offset) =>
    box(
      "moov",
      box("mvhd", u32(0, 0, 0, scale, length, 0x10000), u16(0x100), none(10), matrix, none(24), u32(2)),
      box(
        "trak",
        box("tkhd", u32(3, 0, 0, 1, 0, length), none(16), matrix, u32(width << 16, height << 16)),
        box(
          "mdia",
          box("mdhd", u32(0, 0, 0, scale, length), u16(0x55c4, 0)),
          box("hdlr", u32(0, 0), text("vide"), none(12), text("Open Replay"), [0]),
          box(
            "minf",
            box("vmhd", u32(1, 0, 0)),
            box("dinf", box("dref", u32(0, 1), box("url ", u32(1)))),
            box(
              "stbl",
              box("stsd", u32(0, 1), avc1),
              box("stts", u32(0, 1, frames.length, step)),
              box("stss", u32(0, keys.length), u32(...keys)),
              box("stsc", u32(0, 1, 1, frames.length, 1)),
              box("stsz", u32(0, 0, frames.length), u32(...frames.map((f) => f.data.length))),
              box("stco", u32(0, 1, offset)),
            ),
          ),
        ),
      ),
    );
  const type = box("ftyp", text("isom"), u32(512), text("isomiso2avc1mp41")),
    size = frames.reduce((n, f) => n + f.data.length, 0),
    // The offset has a fixed width, so a first draft tells how long the index is.
    start = type.length + index(0).length + 8;
  return new Blob([type, index(start), new Uint8Array([...u32(size + 8), ...text("mdat")]), ...frames.map((f) => f.data)], { type: "video/mp4" });
}
if (typeof module !== "undefined") module.exports = mp4;
