"use strict";
// Shares the moment on the map as a picture, as a short film or, in the sample match, as a link.
const FILM = { width: 1280, height: 720, rate: 30, longest: 60000, bits: 72e6, best: 4e6 },
  SITE = "https://thenoban.github.io/open-replay/";
// What the map showed when the dialog was opened, and the instant chosen since then.
let shown,
  moment,
  filming;

// Paints the map of a view with a line above and below it. The player itself is put back
// before anything else runs.
function mapPicture(c, view, w, h) {
  const kept = [ctx, width, height, time, panX, panY, zoom, match.fit, selected, focusEvent],
    k = Math.min(w / view.width, h / view.height);
  try {
    [width, height, time, panX, panY] = [w, h, view.time, view.panX, view.panY];
    [zoom, match.fit, selected, focusEvent] = [view.zoom * k, view.fit * k, view.selected, view.focusEvent];
    c.fillStyle = INK.panel;
    c.fillRect(0, 0, w, h + 76);
    c.fillStyle = INK.text;
    c.font = "600 20px " + DIN;
    c.fillText(clock(time), 14, 29);
    let x = 14 + c.measureText(clock(time)).width + 22;
    match.sides.forEach((side, i) => {
      const text = side + "  " + (at(overview.tickets[side]) ?? "–");
      c.fillStyle = colors[i % 4];
      c.fillRect(x, 15, 5, 17);
      c.fillStyle = INK.text;
      c.fillText(text, x + 12, 29);
      x += 12 + c.measureText(text).width + 22;
    });
    c.font = "16px " + DIN;
    c.fillStyle = INK.soft;
    if (x + c.measureText($("layer").textContent).width < w - 14) c.fillText($("layer").textContent, x, 29);
    c.save();
    try {
      c.translate(0, 44);
      c.beginPath();
      c.rect(0, 0, w, h);
      c.clip();
      ctx = c;
      paint();
      // Painting starts with a cleared canvas, so the ground goes underneath afterwards.
      c.globalCompositeOperation = "destination-over";
      c.fillStyle = "#15191b";
      c.fillRect(0, 0, w, h);
    } finally {
      c.restore();
    }
    const long = parseFloat($("scale").style.width);
    c.fillStyle = INK.text;
    c.fillRect(14, h + 59, long, 2);
    c.font = "14px " + DIN;
    c.fillText($("scale").textContent, 14, h + 54);
    if (w > 480) signature(c, w - 14, h + 64);
    // The camera stays with the followed soldier, also after the soldier is gone.
    Object.assign(view, { panX, panY, selected });
  } finally {
    [ctx, width, height, time, panX, panY, zoom, match.fit, selected, focusEvent] = kept;
  }
}

// The preview is the film's own canvas, so it shows exactly what the film will show.
let bare = false;
function filmCanvas() {
  const canvas = make("canvas");
  canvas.id = "momentView";
  canvas.width = FILM.width;
  canvas.height = FILM.height;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", say("moment.preview"));
  canvas.getContext("2d").scale(4 / 3, 4 / 3);
  $("momentView").replaceWith(canvas);
}
function filmFrame(view) {
  plain = bare;
  try {
    mapPicture($("momentView").getContext("2d"), view, 960, 464);
  } finally {
    plain = false;
  }
}
// A page opened from disk may not save the game's pictures. Then the film goes without them.
function clean(test) {
  try {
    return test();
  } catch (e) {
    if (bare || e.name !== "SecurityError") throw e;
    bare = true;
    filmCanvas();
  }
}
function preview(first) {
  const draw = () => {
    filmFrame({ ...shown, time: moment });
    // Reading the canvas often would make it slow, and what may be saved does not change.
    if (first) $("momentView").getContext("2d").getImageData(0, 0, 1, 1);
    return true;
  };
  clean(draw) || draw();
  paint();
  $("momentClock").textContent = clock(moment);
  $("momentBack").disabled = moment <= 0;
  $("momentNext").disabled = moment >= match.duration;
  const [from, to, pace] = filmSpan();
  $("clipRange").textContent = say("moment.range", { from: clock(from), to: clock(to), n: fmt(Math.max(1, Math.round((to - from) / pace / 1000))) });
}
// A film near the end of the match starts earlier instead of getting shorter.
function filmSpan() {
  const long = Math.min(Number($("clipLength").value), match.duration),
    from = Math.min(moment, match.duration - long);
  return [from, from + long, Number($("clipSpeed").value)];
}
// Long stretches need a higher speed, because a film lasts a minute at most.
function filmSpeeds() {
  const long = Number($("clipLength").value);
  for (const option of $("clipSpeed").options) option.disabled = long / Number(option.value) > FILM.longest;
  if ($("clipSpeed").selectedOptions[0]?.disabled) $("clipSpeed").value = [...$("clipSpeed").options].find((o) => !o.disabled).value;
}
function momentNote(key, values) {
  $("momentNote").textContent = key ? say(key, values) : "";
}
$("momentOpen").onclick = () => {
  shown = { time, panX, panY, zoom, fit: match.fit, width, height, selected, focusEvent, playing };
  moment = time;
  playing = false;
  bare = false;
  const chosen = [$("clipLength").value || "20000", $("clipSpeed").value || "1"];
  $("clipLength").replaceChildren(...[10, 20, 30, 60, 120, 300].map((s) =>
    new Option(s < 60 ? say("moment.seconds", { n: s }) : say("moment.minutes", { n: s / 60 }), s * 1000)));
  $("clipSpeed").replaceChildren(...[1, 2, 4, 8].map((n) => new Option(n + "×", n)));
  [$("clipLength").value, $("clipSpeed").value] = chosen;
  $("momentNames").checked = $("names").checked;
  $("copyLink").hidden = !sampleOpen;
  $("momentLink").hidden = true;
  stopFilm();
  filmCanvas();
  filmSpeeds();
  preview(true);
  $("clipSave").disabled = typeof VideoEncoder === "undefined";
  if ($("clipSave").disabled) momentNote("error.noFilm");
  $("moment").showModal();
};
$("moment").onclose = () => {
  stopFilm();
  if (!match || !shown) return;
  playing = shown.playing;
  shown = null;
  last = performance.now();
  paint();
};
for (const [id, by] of [["momentBack", -5000], ["momentNext", 5000]])
  $(id).onclick = () => {
    moment = Math.min(match.duration, Math.max(0, moment + by));
    $("momentLink").hidden = true;
    momentNote();
    preview();
  };
$("clipLength").onchange = $("clipSpeed").onchange = () => {
  filmSpeeds();
  momentNote();
  preview();
};
$("momentNames").onchange = () => {
  $("names").click();
  momentNote();
  preview();
};
$("saveMap").onclick = async () => {
  const view = { ...shown, time: moment };
  momentNote(await savePicture(fileStem() + "-" + clock(moment).replace(":", "-"), view.width, view.height + 76, Math.max(2, devicePixelRatio || 1), (c) =>
    mapPicture(c, { ...view }, view.width, view.height)));
  paint();
};

function stopFilm() {
  if (filming) filming.stopped = true;
  filming = null;
  $("clipProgress").hidden = $("clipCancel").hidden = true;
  for (const el of $("moment").querySelectorAll(".busy")) el.disabled = false;
  $("momentNames").disabled = !match || nameless();
  momentNote();
}
// Lets the page answer between two frames. A timer would nearly stop in a hidden tab.
const pause = () =>
  new Promise((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => (port1.close(), done());
    port2.postMessage(0);
  });
async function encode(setup, count, draw, job) {
  const frames = [];
  let config, color, failed;
  const encoder = new VideoEncoder({
    output(chunk, meta) {
      if (meta?.decoderConfig?.description) {
        const d = meta.decoderConfig.description;
        config = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d).slice();
        color = meta.decoderConfig.colorSpace;
      }
      // The file has no place for frames that arrive in another order than they are shown.
      if (chunk.timestamp <= frames.at(-1)?.at) failed ??= Error("Frame order");
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      frames.push({ data, key: chunk.type === "key", at: chunk.timestamp });
    },
    error: (e) => (failed ??= e),
  });
  try {
    encoder.configure(setup);
    for (let i = 0; i < count; i++) {
      const frame = draw(i, { timestamp: Math.round((i * 1e6) / FILM.rate), duration: Math.round(1e6 / FILM.rate) });
      encoder.encode(frame, { keyFrame: i % (2 * FILM.rate) === 0 });
      frame.close();
      $("clipProgress").value = (i + 1) / count;
      await pause();
      while (encoder.encodeQueueSize > 8 && !failed && !job.stopped)
        await new Promise((done) => {
          encoder.ondequeue = done;
          setTimeout(done, 200);
        });
      if (job.stopped) return;
      if (failed) throw failed;
    }
    await encoder.flush();
    if (failed) throw failed;
    if (!config || frames.length !== count) throw Error("Frames are missing");
    return mp4({ ...FILM, config, color, frames });
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
}
// The game's icons load when they are first needed. Ask for those of the whole film now,
// or they would appear in the middle of it.
async function gatherIcons(from, to) {
  for (let i = 0; i <= 24; i++) filmFrame({ ...shown, time: from + ((to - from) * i) / 24 });
  const until = performance.now() + 3000;
  while ([...sources.values()].some((image) => !image.complete) && performance.now() < until) await new Promise((done) => setTimeout(done, 30));
}
async function makeFilm(job) {
  const [from, to, pace] = filmSpan(),
    seconds = (to - from) / pace / 1000,
    count = Math.max(1, Math.round(seconds * FILM.rate)),
    setup = { width: FILM.width, height: FILM.height, framerate: FILM.rate, bitrate: Math.round(Math.min(FILM.best, FILM.bits / seconds)), avc: { format: "avc" } };
  await gatherIcons(from, to);
  let fault = Error("error.noFilm");
  for (const codec of ["avc1.64001f", "avc1.4d001f", "avc1.42001f"]) {
    if (job.stopped) return;
    if (!(await VideoEncoder.isConfigSupported({ ...setup, codec })).supported) continue;
    const view = { ...shown };
    try {
      return await encode({ ...setup, codec }, count, (i, stamp) => {
        const shot = () => {
          filmFrame(Object.assign(view, { time: from + (i * 1000 * pace) / FILM.rate }));
          return new VideoFrame($("momentView"), stamp);
        };
        return clean(shot) || shot();
      }, job);
    } catch (e) {
      fault = e;
    }
  }
  throw fault;
}
$("clipSave").onclick = async () => {
  const [from] = filmSpan(),
    name = fileStem() + "-" + clock(from).replace(":", "-") + ".mp4",
    names = $("names").checked;
  stopFilm();
  const job = (filming = {});
  for (const el of $("moment").querySelectorAll(".busy")) el.disabled = true;
  $("momentNames").disabled = true;
  $("clipProgress").value = 0;
  $("clipProgress").hidden = $("clipCancel").hidden = false;
  momentNote("moment.working");
  let film, fault;
  try {
    film = await makeFilm(job);
  } catch (e) {
    console.warn(e);
    fault = e.message === "error.noFilm" ? e.message : "error.film";
  }
  if (job.stopped) return;
  stopFilm();
  preview();
  if (!film) return momentNote(fault);
  download(film, name);
  momentNote(names ? "moment.doneNames" : "moment.done", { size: fmt(film.size / 1e6, 1) });
  if (bare) $("momentNote").textContent += " " + say("moment.bare");
};
$("clipCancel").onclick = () => {
  stopFilm();
  preview();
};

// A link holds the time, the place on the map and the followed soldier, nothing about the match.
// The mark tells a replaced sample apart, in which the same numbers would mean something else.
const sampleMark = () => Math.round(match.duration).toString(36);
function momentLink() {
  const at = new URLSearchParams({ sample: sampleMark(), t: (moment / 1000).toFixed(1), x: Math.round(shown.panX), y: Math.round(shown.panY), z: (shown.zoom / shown.fit).toFixed(2) });
  if (shown.selected) at.set("u", shown.selected.id);
  return (/^https?:$/.test(location.protocol) ? location.origin + location.pathname : SITE) + "#" + at;
}
$("copyLink").onclick = async () => {
  const field = $("momentLink");
  field.value = momentLink();
  field.hidden = false;
  field.select();
  try {
    await navigator.clipboard.writeText(field.value);
    momentNote("moment.copied");
  } catch {
    momentNote("moment.copy");
  }
};
let landing;
// Goes to the moment of the link once the sample is open.
function land() {
  const at = landing,
    number = (key, low, high) => {
      const n = Number(at.get(key));
      return at.get(key) && Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : null;
    };
  landing = null;
  if (at?.get("sample") !== sampleMark()) return;
  const t = number("t", 0, match.duration / 1000),
    x = number("x", heat.left, heat.left + heat.side),
    y = number("y", heat.top, heat.top + heat.side),
    z = number("z", 0.5, 96);
  if (t != null) time = t * 1000;
  if (x != null && y != null && z != null) [panX, panY, zoom] = [x, y, z * match.fit];
  selected = tracks.get(number("u", 0, Infinity)) || null;
  last = performance.now();
  paint();
}
function followLink() {
  const at = new URLSearchParams(location.hash.slice(1));
  if (!at.has("sample")) return;
  landing = at;
  for (const box of document.querySelectorAll("dialog[open]")) box.close();
  if (match && sampleOpen) land();
  else $("sample").click();
}
addEventListener("hashchange", followLink);
followLink();
