"use strict";
const $ = (id) => document.getElementById(id),
  map = $("map");
// A saved picture is painted into another canvas for a moment.
let ctx = map.getContext("2d");
const colors = ["#56caff", "#ff9769", "#95e382", "#f5d472"],
  eventMarks = { lost: ["#c58cf5", 24], dead: ["#f0524f", 19], down: ["#f2b63c", 14], up: ["#6fd392", 10], hit: ["#8b979c", 6] },
  icons = {
    play: '<svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true"><path d="M4 2l12 7-12 7z"/></svg>',
    pause: '<svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true"><path d="M3.5 2.5h4v13h-4zM10.5 2.5h4v13h-4z"/></svg>',
    find: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="8" cy="8" r="4.5"/><path d="M8 1v4M8 11v4M1 8h4M11 8h4"/></svg>',
  };
// Play buttons are refreshed on every frame, so touch them only when the state changes.
function playIcon(button, on) {
  const name = on ? "pause" : "play";
  if (button.dataset.icon === name) return;
  button.dataset.icon = name;
  button.innerHTML = icons[name];
}
function make(tag, text, className) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (className) el.className = className;
  return el;
}
const clock = (t) =>
  [Math.floor(t / 60000), Math.floor(t / 1000) % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
let match,
  job,
  playing = false,
  time = 0,
  last = 0,
  tracks,
  panX = 0,
  panY = 0,
  zoom = 1,
  width,
  height,
  selected,
  drag,
  visible = [],
  filtered = [],
  current = -1;
// A fixed message keeps its key, so it follows a later language change.
let statusNow = [];
function status(key, values) {
  statusNow = [key, values];
  const el = $("status");
  if (key && !values) el.dataset.i18n = key;
  else delete el.dataset.i18n;
  el.textContent = key ? say(key, values) : "";
}
let noticeTimer;
function notice(key) {
  $("notice").dataset.i18n = key;
  $("notice").textContent = say(key);
  $("notice").hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => ($("notice").hidden = true), 6000);
}
function stopJob(message) {
  if (job) job.terminate();
  job = null;
  status(message);
  $("cancel").hidden = $("progress").hidden = true;
  $("select").hidden = false;
}
// Reads a recording, or makes the small file of it, without blocking the page.
function reader(task, on) {
  const code =
    decodeReplay.toString() + matchFile.toString() +
    `
 onmessage=async({data:{file,save,names}})=>{
 try{
 const small=matchFile(),buffer=await file.arrayBuffer(),is=small.is(buffer),
  read=()=>decodeReplay(buffer,n=>postMessage({progress:n}));
 // Small files need a browser that can compress, recordings do not.
 if((is||save)&&typeof DecompressionStream==="undefined")throw Error("error.worker");
 if(save){
  const bytes=is?await small.again(buffer,names):await small.pack(read(),names);
  return postMessage({bytes},[bytes.buffer]);
 }
 const data=is?await small.unpack(buffer):read();
 postMessage({data},data.tracks.map(t=>t.points.buffer))
 }catch(err){postMessage({error:err instanceof RangeError?"error.truncated":err.name==="NotReadableError"?"error.aborted":err.message})}
 }`;
  const url = URL.createObjectURL(
    new Blob([code], { type: "text/javascript" }),
  );
  let worker;
  try {
    worker = new Worker(url);
  } catch {
    return on({ error: "error.worker" });
  } finally {
    URL.revokeObjectURL(url);
  }
  worker.onerror = () => on({ error: "error.aborted" });
  // Anything that is not one of our codes is a decoding fault.
  worker.onmessage = ({ data }) =>
    on(data.error && !/^error\.\w+$/.test(data.error) ? { error: "error.damaged" } : data);
  worker.postMessage(task);
  return worker;
}
// The file of the open match. The small file is made from it again.
let source;
function load(file) {
  if (!file) return;
  playing = false;
  source = null;
  stopShare();
  match = null;
  $("altitude").actor = null;
  $("altitude").onclick = null;
  tracks = null;
  visible = [];
  filtered = [];
  $("events").replaceChildren();
  $("viewer").hidden = true;
  $("home").hidden = false;
  stopJob();
  if (
    !/\.(open)?replay$/i.test(file.name) ||
    file.size > 1024 ** 3 ||
    file.size < 64
  )
    return stopJob("error.select");
  $("cancel").hidden = $("progress").hidden = false;
  $("select").hidden = true;
  $("progress").value = 0;
  status("status.checking");
  const worker = reader({ file }, ({ error, data, progress }) => {
    if (worker && job !== worker) return;
    if (error) return stopJob(error);
    if (data) {
      stopJob();
      source = file;
      try {
        return start(data);
      } catch (e) {
        // A small file can be put together by hand, so it may lack what the player needs.
        console.error(e);
        match = source = null;
        $("viewer").hidden = true;
        $("home").hidden = false;
        return status("error.damaged");
      }
    }
    $("progress").value = progress;
    status("status.reading", { p: pct(Math.floor(progress * 100) / 100) });
  });
  job = worker;
}
// The sample is a script, because the page is not allowed to open connections.
$("sample").onclick = () => {
  const script = make("script"),
    done = (key) => {
      script.remove();
      $("sample").disabled = false;
      if (statusNow[0] === "status.sample") status(key);
      else return true;
    };
  script.src = "assets/sample.js";
  script.onerror = () => done("error.sample");
  script.onload = () => {
    const text = window.replaySample;
    delete window.replaySample;
    // Another file was opened in the meantime.
    if (done()) return;
    load(new File([Uint8Array.from(atob(text), (c) => c.charCodeAt(0))], "sample.openreplay"));
  };
  $("sample").disabled = true;
  status("status.sample");
  document.head.append(script);
};
let sharing;
function stopShare(key, values) {
  sharing?.terminate();
  sharing = null;
  $("shareProgress").hidden = true;
  $("shareSave").disabled = false;
  $("shareNote").textContent = key ? say(key, values) : "";
}
$("shareOpen").onclick = () => {
  if (!sharing) stopShare();
  $("shareNames").checked = false;
  $("shareNames").disabled = nameless();
  $("share").showModal();
};
$("share").onclose = () => sharing && stopShare();
$("shareNames").onchange = () => stopShare();
$("shareSave").onclick = () => {
  const names = $("shareNames").checked,
    name = fileStem() + ".openreplay";
  stopShare("share.working");
  $("shareSave").disabled = true;
  $("shareProgress").hidden = false;
  $("shareProgress").value = 0;
  sharing = reader({ file: source, save: true, names }, ({ error, bytes, progress }) => {
    if (error) return stopShare(error);
    if (!bytes) return ($("shareProgress").value = progress);
    download(new Blob([bytes], { type: "application/octet-stream" }), name);
    stopShare(names ? "share.doneNames" : "share.done", { size: fmt(bytes.length / 1e6, 1) });
  });
};
$("recordOpen").onclick = () => $("record").showModal();
for (const button of document.querySelectorAll("dialog .close")) button.onclick = () => button.closest("dialog").close();
const nameless = () => !Object.values(match.players).some((p) => p.alias);
for (const id of ["open", "select"]) $(id).onclick = () => $("file").click();
$("cancel").onclick = () => stopJob();
$("file").onchange = (e) => {
  load(e.target.files[0]);
  e.target.value = "";
};
window.ondragover = (e) => {
  e.preventDefault();
  document.body.classList.add("drag");
};
window.ondragleave = () => document.body.classList.remove("drag");
window.ondrop = (e) => {
  e.preventDefault();
  window.ondragleave();
  load(e.dataTransfer.files[0]);
};
function start(data) {
  selectedContact = null;
  layers(false);
  match = data;
  $("names").checked = false;
  // A small file usually comes without names.
  for (const id of ["names", "cardNames"]) {
    $(id).disabled = nameless();
    $(id).parentElement.title = $(id).disabled ? say("share.noNames") : "";
    if ($(id).disabled) $(id).parentElement.dataset.i18nTitle = "share.noNames";
    else delete $(id).parentElement.dataset.i18nTitle;
  }
  chooseMap();
  $("search").value = "";
  peopleView("roster");
  tab("overview");
  tracks = new Map(data.tracks.map((a) => [a.id, a]));
  playerFilter = null;
  preparePeople();
  overview = summarize(match);
  cards = null;
  $("card").close();
  sortKey = "kills";
  allPlayers = false;
  hoverTime = null;
  setupZones();
  setupOverview();
  match.events.sort((a, b) => a[0] - b[0]);
  for (const event of match.events) {
    const [ms, id, type, n, d] = event;
    if (type !== "hit") continue;
    for (const [actor, key] of [
      [id, "received"],
      [d?.source, "dealt"],
    ]) {
      const obj = tracks.get(actor);
      if (obj) {
        const series = (obj[key] ??= []);
        series.push(ms, series.length / 2 + 1);
      }
    }
  }
  match.tickets.sort((a, b) => a[0] - b[0]);
  $("home").hidden = true;
  $("viewer").hidden = false;
  $("layer").textContent = match.layer.replaceAll("_", " ");
  $("teams").replaceChildren();
  for (const [i, side] of match.sides.entries()) {
    const span = make("span", side);
    span.style.setProperty("--dot", colors[i % 4]);
    span.append(make("b"));
    $("teams").append(span);
  }
  for (const a of match.tracks)
    a.color = a.side ? colors[match.sides.indexOf(a.side) % 4] : "#f2dc98";
  focusEvent = null;
  time = 0;
  last = performance.now();
  playing = true;
  selected = null;
  $("seek").max = match.duration;
  $("speed").value = "1";
  $("filter").value = "";
  resize();
  fit();
  buildDensity();
  placeMoments();
  list();
  paint();
}
// One sample per second per tracked object. This is historical density, not terrain.
let heat;
function buildDensity() {
  const side = Math.max(width, height) / match.fit;
  const left = panX - side / 2,
    top = panY - side / 2;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 768;
  const c = canvas.getContext("2d"),
    counts = new Uint32Array(768 * 768);
  for (const { points: p } of match.tracks) {
    let t = -Infinity;
    for (let i = 0; i < p.length; i += 6) {
      if (p[i] - t < 1000) continue;
      t = p[i];
      const x = Math.floor(((p[i + 1] - left) / side) * 768),
        y = Math.floor(((p[i + 2] - top) / side) * 768);
      if (x >= 0 && x < 768 && y >= 0 && y < 768) counts[y * 768 + x]++;
    }
  }
  c.fillStyle = "#7fb4bc";
  for (let i = 0; i < counts.length; i++)
    if (counts[i]) {
      c.globalAlpha = Math.min(0.22, 0.055 * Math.log2(1 + counts[i]));
      c.fillRect((i % 768) - 1, Math.floor(i / 768) - 1, 3, 3);
    }
  heat = { canvas, left, top, side };
}
function resize() {
  const d = devicePixelRatio || 1;
  width = map.clientWidth;
  height = map.clientHeight;
  map.width = width * d;
  map.height = height * d;
  ctx.setTransform(d, 0, 0, d, 0, 0);
  if (!match) return;
  drawTimeline();
  ticketChart();
}
const SLOW = 40;
function drawTimeline() {
  if (!match) return;
  const d = devicePixelRatio || 1;
  const marks = $("marks"),
    mc = marks.getContext("2d");
  marks.width = marks.clientWidth * d;
  marks.height = 26 * d;
  mc.scale(d, d);
  $("ticks").replaceChildren(...Array.from({length:9},(_,i)=>make("span", clock(match.duration*i/8))));
  const w = marks.clientWidth;
  // Stretches where the server fell below 40 updates a second.
  const rate = match.server;
  for (let i = 0; i < rate.length; i += 2)
    if (rate[i + 1] < SLOW) {
      mc.fillStyle = rate[i + 1] < SLOW / 2 ? "#ff5a5a" : "#f0b43c";
      const x = (rate[i] / match.duration) * w,
        until = Math.min(rate[i + 2] ?? rate[i], rate[i] + 15000);
      mc.fillRect(x, 0, Math.max(2, (until / match.duration) * w - x), 3);
    }
  if (!$("events").hidden) {
    for (const [ms, , type] of filtered) {
      const [color, h] = eventMarks[type];
      mc.fillStyle = color;
      mc.fillRect((ms / match.duration) * w, 26 - h, 2, h);
    }
    return;
  }
  // Outside the event list only the intensity matters: wounds and deaths per slice.
  const bins = new Uint16Array(Math.max(1, Math.floor(w / 5)));
  for (const [ms, , type] of match.events)
    if (type === "down" || type === "dead")
      bins[Math.min(bins.length - 1, Math.floor((ms / match.duration) * bins.length))]++;
  const peak = Math.max(1, ...bins);
  mc.fillStyle = "#6d787c";
  bins.forEach((n, i) => {
    if (n) mc.fillRect(i * 5, 26 - 3 - (21 * n) / peak, 4, 3 + (21 * n) / peak);
  });
}
window.onresize = () => {
  if (match) {
    resize();
    fit();
    placeMoments();
    paint();
  }
};
function fit() {
  selected = null;
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const { points: v } of match.tracks)
    for (let j = 0; j < v.length; j += 6) {
      x1 = Math.min(x1, v[j + 1]);
      x2 = Math.max(x2, v[j + 1]);
      y1 = Math.min(y1, v[j + 2]);
      y2 = Math.max(y2, v[j + 2]);
    }
  panX = (x1 + x2) / 2;
  panY = (y1 + y2) / 2;
  zoom =
    0.82 *
    Math.min(width / Math.max(x2 - x1, 1000), height / Math.max(y2 - y1, 1000));
  match.fit = zoom;
}
const X = (x) => width / 2 + (x - panX) * zoom,
  Y = (y) => height / 2 + (y - panY) * zoom;
function pose(a) {
  const p = a.points;
  if (time < p[0] || time > a.end || time > p[p.length - 6] + 1200) return null;
  let lo = 0,
    hi = p.length / 6;
  while (lo + 1 < hi) {
    const k = (lo + hi) >> 1;
    if (p[6 * k] <= time) lo = k;
    else hi = k;
  }
  const i = lo * 6,
    gap = p[i + 6] - p[i],
    dt = time - p[i];
  if (gap > 1200 && dt > 1200) return null;
  let x = p[i + 1],
    y = p[i + 2],
    yaw = p[i + 4];
  if (
    gap > 0 &&
    gap <= 500 &&
    Math.hypot(x - p[i + 7], y - p[i + 8]) <
      Math.min(3000, 100 + gap * (a.air ? 12 : a.vehicle ? 6 : 1.2))
  ) {
    const k = dt / gap;
    // PCHIP-style bounded slopes preserve the sampled endpoints and avoid overshoot.
    function smooth(c) {
      const a = p[i + c],
        b = p[i + 6 + c],
        d = (b - a) / gap;
      const slope = (j) => {
        const g = p[j + 6] - p[j];
        if (
          !(g > 0 && g <= 500) ||
          Math.hypot(p[j + 7] - p[j + 1], p[j + 8] - p[j + 2]) > 3000
        )
          return d;
        const q = (p[j + c + 6] - p[j + c]) / g;
        return q * d > 0 ? (2 * d * q) / (d + q) : 0;
      };
      return (
        a +
        (b - a) * k * k * (3 - 2 * k) +
        gap * k * (1 - k) * ((1 - k) * slope(i - 6) - k * slope(i + 6))
      );
    }
    x = smooth(1);
    y = smooth(2);
    yaw += (((p[i + 10] - yaw + 540) % 360) - 180) * k;
  }
  return { x, y, yaw, i, a };
}
// Vehicles turn with their heading. A soldier is an arrow from afar and a role up close.
function gameIcon(a, yaw, color) {
  const angle = (yaw * Math.PI) / 180;
  if (a.vehicle) {
    const pic = picture(classIcon(a.name), color);
    if (!pic) return false;
    // The icons point up, a heading of 0 points right.
    ctx.rotate(angle + Math.PI / 2);
    stamp(pic, a.air ? 32 : 28);
    return true;
  }
  const word = zoom > match.fit * 1.6 && kitWord(at(match.players[a.owner]?.kit)),
    role = word && picture(atlas.roles[word], "#fff");
  if (!role) {
    const arrow = picture("map_player_new", color);
    if (!arrow) return false;
    ctx.rotate(angle + Math.PI / 4);
    stamp(arrow, 18);
    return true;
  }
  ctx.save();
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.strokeStyle = "#0b141b";
  ctx.beginPath();
  ctx.arc(0, 0, 11, 0.45, Math.PI * 2 - 0.45);
  ctx.lineTo(17, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  stamp(role, 20);
  return true;
}
// Two arcs beside a squad leader who holds the radio.
function radioWaves() {
  ctx.save();
  ctx.lineCap = "round";
  for (const [w, ink] of [[4.5, "#07191bcc"], [2, "#fff"]]) {
    ctx.lineWidth = w;
    ctx.strokeStyle = ink;
    for (const r of [18, 23]) {
      ctx.beginPath();
      ctx.arc(0, 0, r, -1.2, -0.4);
      ctx.stroke();
    }
  }
  ctx.restore();
}
// Where guns point: on a vehicle relative to its hull, on the ground on their own base.
let gunRows;
const turn = (from, to, k) => from + (((to - from + 540) % 360) - 180) * k;
function gunAim({ aim }) {
  let lo = 0,
    hi = aim.length / 3;
  if (!hi || aim[0] > time) return null;
  while (lo + 1 < hi) {
    const k = (lo + hi) >> 1;
    if (aim[3 * k] <= time) lo = k;
    else hi = k;
  }
  const i = lo * 3,
    gap = aim[i + 3] - aim[i];
  return gap > 0 && gap <= 1500 ? turn(aim[i + 1], aim[i + 4], (time - aim[i]) / gap) : aim[i + 1];
}
function gunAngle(gun, hull) {
  const own = gunAim(gun),
    under = gun.on && gunRows.byId.get(gun.on);
  return own == null ? null : hull + gun.base + own + (under ? gunAim(under) || 0 : 0);
}
function gunFrame() {
  if (gunRows?.match !== match) {
    gunRows = { match, byId: new Map(match.guns.map((g) => [g.id, g])), of: new Map(), ground: match.guns.filter((g) => !g.vehicle) };
    for (const g of match.guns) if (g.vehicle) gunRows.of.set(g.vehicle, [...(gunRows.of.get(g.vehicle) || []), g]);
  }
  const line = (x, y, angle, from, to, color) => {
    if (x < -30 || y < -30 || x > width + 30 || y > height + 30) return;
    const c = Math.cos((angle * Math.PI) / 180),
      s = Math.sin((angle * Math.PI) / 180);
    for (const [w, ink] of [[4, "#07191bcc"], [2, color]]) {
      ctx.lineWidth = w;
      ctx.strokeStyle = ink;
      ctx.beginPath();
      ctx.moveTo(x + c * from, y + s * from);
      ctx.lineTo(x + c * to, y + s * to);
      ctx.stroke();
    }
  };
  ctx.save();
  ctx.lineCap = "round";
  for (const { x, y, yaw, a } of visible)
    if (a.vehicle && !(at(a.hp) <= 0))
      for (const gun of gunRows.of.get(a.id) || []) {
        const angle = time >= gun.start && time < gun.end ? gunAngle(gun, yaw) : null;
        if (angle != null) line(X(x), Y(y), angle, gun.on ? 3 : 0, gun.on ? 16 : 24, gun.on ? "#ffd84a" : "#fff");
      }
  if ($("objects").checked && zoom >= match.fit * 1.4)
    for (const gun of gunRows.ground) {
      const angle = time >= gun.start && ongoing(gun) ? gunAngle(gun, 0) : null;
      if (angle != null) line(X(gun.x), Y(gun.y), angle, 6, 20, "#ffcd78");
    }
  ctx.restore();
}
// The game stores a ping of up to 1020 ms, anything above reads the same.
function pingText(a) {
  const ping = a.side && !(time > a.end) ? at(match.players[a.owner]?.ping) : null;
  return ping == null ? "" : say("unit.ping", { n: ping >= 1020 ? "1020+" : ping });
}
let weaponsById;
// What a soldier holds and does. The recording writes rounds twice a second, so they are close, not exact.
function gearText(a) {
  if (a.vehicle) {
    const build = at(a.cargoBuild),
      ammo = at(a.cargoAmmo);
    if (build == null && ammo == null) return "";
    return say("unit.cargo", { build: fmt(build || 0), ammo: fmt(ammo || 0) }) + (a.cargoLimit ? " " + say("unit.cargoLimit", { n: fmt(a.cargoLimit) }) : "");
  }
  if (!a.side || time < a.points[0] || time > a.end) return "";
  if (weaponsById?.match !== match) weaponsById = { match, map: new Map(match.weapons.map((w) => [w.id, w])) };
  const riding = activeRide.has(a.owner),
    item = !riding && !at(a.wounds) && weaponsById.map.get(at(a.hand)),
    held = item && time >= item.start && time < item.end ? item : null,
    // Knives, binoculars and some launchers never get a number.
    rounds = held?.rounds?.some((v, i) => i % 3 && v) ? held.rounds : null;
  let k = -3;
  while (rounds && k + 3 < rounds.length && rounds[k + 3] <= time) k += 3;
  const stance = riding || at(a.wounds) ? 0 : at(a.stance),
    lean = riding ? 1 : at(a.lean) ?? 1;
  return [
    stance === 1 && say("unit.crouched"),
    stance === 2 && say("unit.prone"),
    lean !== 1 && !riding && say(lean ? "unit.leanRight" : "unit.leanLeft"),
    held && role(held) + (k >= 0 ? " " + say("unit.rounds", { n: rounds[k + 1], spare: rounds[k + 2] }) : held.count ? " " + say("unit.count", { n: at(held.count) ?? 0 }) : ""),
    held && at(held.reload) && say("unit.reload"),
    held && at(held.sights) && say("unit.sights"),
    at(a.radio) && say("unit.radio"),
  ]
    .filter(Boolean)
    .join(", ");
}
function crewBadge(a, x, y) {
  if (!a.vehicle || !crew.has(a.id)) return;
  ctx.save();
  ctx.font = "bold 10px monospace";
  ctx.textAlign = "center";
  ctx.fillStyle = "#102332";
  ctx.beginPath();
  ctx.arc(x + 12, y - 12, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffdb80";
  ctx.fillText(crew.get(a.id).length, x + 12, y - 9);
  ctx.restore();
}
function paint() {
  if (!match) return;
  visible = [];
  inventory();
  if (focusEvent && time !== focusEvent[0]) focusEvent = null;
  if ($("link").checked && selected?.owner && !focusEvent)
    selected = personAt.get(selected.owner) || selected;
  const seated = activeRide.get(selected?.owner);
  const camera = seated ? tracks.get(seated.vehicle) : selected;
  let active;
  for (const a of match.tracks) {
    if (activeRide.has(a.owner)) continue;
    const s = pose(a);
    if (s) {
      visible.push(s);
      if (a === camera) active = s;
    }
  }
  const impact = focusEvent?.[4];
  if (impact?.candidate && $("fire").checked) {
    const o = impact.candidate.shot.origin;
    panX = (o[0] + impact.hit[0]) / 2;
    panY = (o[1] + impact.hit[1]) / 2;
  } else if (active) {
    panX = active.x;
    panY = active.y;
  }
  $("follow").hidden = !selected;
  if (selected)
    $("follow").textContent = say(active ? "follow.on" : "follow.lost", { name: title(selected) });
  ctx.clearRect(0, 0, width, height);
  ground();
  flightPanel(camera);
  reachFrame();
  drawObjects();
  zoneFrame();
  markFrame();
  overviewFrame();
  fireFrame();
  effects();
  looseFrame();
  panel(active);
  roster();
  squadCards();
  const occupied = new Set();
  for (const { x, y, yaw, i, a } of visible) {
    const sx = X(x),
      sy = Y(y);
    if (sx < -12 || sy < -12 || sx > width + 12 || sy > height + 12) continue;
    ctx.save();
    ctx.strokeStyle = a.color;
    if ($("trails").checked) {
      ctx.globalAlpha = 0.4;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      const v = a.points;
      for (let k = i; k >= 0 && v[k] > time - 5500; k -= 6) {
        if (
          k < i &&
          (v[k + 6] - v[k] > 500 ||
            Math.hypot(v[k + 1] - v[k + 7], v[k + 2] - v[k + 8]) > 3000)
        )
          break;
        ctx.lineTo(X(v[k + 1]), Y(v[k + 2]));
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.translate(sx, sy);
    const wounded = at(a.wounds);
    if (a === camera || ($("tags").checked && zoom > match.fit * 1.6)) {
      const cell = Math.round(sx / 115) + ":" + Math.round(sy / 23);
      if (a === camera || !occupied.has(cell)) {
        occupied.add(cell);
        const name = tagText(a).slice(0, 24);
        ctx.font = "600 11px system-ui";
        ctx.textAlign = "center";
        const w = ctx.measureText(name).width + 10;
        ctx.fillStyle = "#09141de8";
        ctx.fillRect(-w / 2, -31, w, 16);
        ctx.fillStyle = a.color;
        ctx.fillText(name, 0, -19);
      }
    }
    if (wounded) {
      ctx.fillStyle = "#a33035";
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.fillRect(-4, -1, 8, 2);
      ctx.fillRect(-1, -4, 2, 8);
      ctx.restore();
      continue;
    }
    if (a === camera) {
      ctx.beginPath();
      ctx.arc(0, 0, a.vehicle ? 19 : 18, 0, Math.PI * 2);
      ctx.stroke();
    }
    const sides = a.vehicle
      ? new Set((crew.get(a.id) || []).map((r) => tracks.get(r.soldier)?.color))
      : null;
    const color = sides?.size === 1 ? [...sides][0] : a.color;
    if (at(a.radio)) radioWaves();
    if (gameIcon(a, yaw, color)) {
      ctx.restore();
      crewBadge(a, sx, sy);
      continue;
    }
    ctx.rotate((yaw * Math.PI) / 180);
    ctx.fillStyle = color;
    ctx.strokeStyle = "#0b141b";
    ctx.beginPath();
    if (a.air) {
      ctx.ellipse(1, 0, 9, 4, 0, 0, 2 * Math.PI);
      ctx.rect(-14, -1, 11, 2);
      ctx.rect(-14, -4, 2, 8);
    } else if (a.vehicle) {
      ctx.roundRect(-8, -5, 16, 10, 2);
      ctx.moveTo(8, -1);
      ctx.lineTo(13, -1);
      ctx.lineTo(13, 1);
      ctx.lineTo(8, 1);
    } else {
      ctx.moveTo(7, 0);
      ctx.lineTo(-5, -4);
      ctx.lineTo(-3, 0);
      ctx.lineTo(-5, 4);
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();
    if (a.air) {
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#fff";
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.moveTo(0, -12);
      ctx.lineTo(0, 12);
      ctx.stroke();
    } else if (a.vehicle) {
      ctx.fillStyle = "#4f462e";
      ctx.fillRect(-5, -3, 6, 6);
    }
    ctx.restore();
    crewBadge(a, sx, sy);
  }
  gunFrame();
  contactMarker();
  const scores = new Map();
  for (const [ms, id, n] of match.tickets) {
    if (ms > time) break;
    scores.set(id, n);
  }
  match.sides.forEach(
    (s, i) =>
      ($("teams").children[i].lastChild.textContent = scores.get(match.teams[s]) ?? "–"),
  );
  playIcon($("play"), playing);
  $("seek").value = time;
  $("seek").setAttribute("aria-valuetext", clock(time));
  $("seek").style.setProperty("--done", (100 * time) / match.duration + "%");
  $("time").textContent = clock(time) + " / " + clock(match.duration);
  const rate = at(match.server);
  $("server").hidden = rate == null;
  $("server").textContent = rate == null ? "" : say("play.server", { n: Math.floor(rate) });
  $("server").classList.toggle("slow", rate < SLOW);
  let left = 0,
    right = filtered.length;
  while (left < right) {
    const k = (left + right) >> 1;
    if (filtered[k][0] <= time) left = k + 1;
    else right = k;
  }
  let pos = left - 1;
  if (focusEvent?.[0] === time && filtered.includes(focusEvent))
    pos = filtered.indexOf(focusEvent);
  if (pos !== current) {
    eventCount(pos + 1);
    const el = $("events");
    el.children[current]?.classList.remove("current");
    current = pos;
    el.children[pos]?.classList.add("current");
    if (pos < 0) el.scrollTop = 0;
    else if (!el.matches(":hover")) {
      const target = el.children[pos].getBoundingClientRect();
      const panel = el.getBoundingClientRect();
      if (target.top < panel.top || target.bottom > panel.bottom)
        el.scrollTop += target.top - panel.top - panel.height / 3;
    }
  }
}
const eventCount = (i) =>
  ($("eventCount").textContent = say("events.count", { i: fmt(i), n: filtered.length }));
let playerFilter = null;
function byPlayer(id) {
  playerFilter = id;
  $("filter").value = "";
  tab("events");
  list();
  paint();
}
$("resetPlayer").onclick = () => byPlayer(null);
function list() {
  $("resetPlayer").hidden = !playerFilter || $("events").hidden;
  $("resetPlayer").textContent = say("filter.clear", { name: personName(playerFilter) });
  const el = $("events");
  el.replaceChildren();
  current = -1;
  filtered = match.events.filter(
    (e) =>
      (!$("filter").value || e[2] === $("filter").value || ($("filter").value === "multi" && e[4]?.trace?.index > 0) || ($("filter").value === "trace" && e[4]?.trace) || ($("filter").value === "candidate" && e[4]?.candidate)) &&
      (!playerFilter ||
        tracks.get(e[1])?.owner === playerFilter ||
        tracks.get(e[4]?.source)?.owner === playerFilter),
  );
  drawTimeline();
  eventCount(0);
  if (!filtered.length) return el.append(make("p", say("events.none")));
  for (const evt of filtered) {
    const [ms, id, type, n, detail] = evt;
    const row = document.createElement("button"),
      stamp = document.createElement("span"),
      dot = document.createElement("i"),
      a = tracks.get(id);
    stamp.textContent = clock(ms);
    dot.style.setProperty("--dot", eventMarks[type][0]);
    const who = document.createElement("b"),
      desc = document.createElement("small");
    who.textContent =
      (a?.side ? a.side + "  " : "") + (a ? title(a, ms) : say("player.soldier", { id }));
    who.style.color = a?.color || "#f2dc98";
    const parts = [say("event." + type) + (type === "hit" ? " " + Math.round(n) + " HP" : "")];
    if (detail?.bone) parts.push(detail.bone.replace("Bip01_", ""));
    else if (detail?.center || detail?.area) parts.push(say("hit.area"));
    if (detail?.trace)
      parts.push(say("hit.contact", { i: detail.trace.index + 1, total: detail.trace.effect.effects.length }));
    if (detail?.candidate)
      parts.push(say("hit.candidate", { m: fmt(detail.candidate.distance / 100, 1) }));
    if (playerFilter && detail)
      parts.unshift(say(a?.owner === playerFilter ? "hit.taken" : "hit.dealt"));
    desc.textContent = parts.join(", ");
    row.append(stamp, dot, who, desc);
    row.onclick = () => {
      $("info").scrollTop = 0;
      focusEvent = evt;
      selected = a;
      time = ms;
      playing = false;
      if (a && !pose(a)) {
        const v = a.points;
        let j = 0;
        while (j + 6 < v.length && v[j + 6] <= ms) j += 6;
        if (v[j] <= ms && ms - v[j] <= 5000) {
          panX = v[j + 1];
          panY = v[j + 2];
        }
      }
      const location = detail?.hit || detail?.center;
      if (location && (!a || !pose(a))) {
        panX = location[0];
        panY = location[1];
      }
      if (a || location) zoom = Math.max(zoom, match.fit * 4);
      if (detail?.candidate && $("fire").checked)
        zoom = Math.max(match.fit * 0.5, Math.min(match.fit * 96,
          Math.min(width,height) * 0.72 / detail.candidate.distance));
      paint();
    };
    el.append(row);
  }
}
$("filter").onchange = () => {
  list();
  paint();
};
function jump(t) {
  time = Math.min(match.duration, Math.max(0, t));
  paint();
}
$("seek").oninput = (e) => jump(Number(e.target.value));
$("back").onclick = () => jump(time - 10000);
$("next").onclick = () => jump(time + 10000);
$("play").onclick = () => {
  if (time >= match.duration) time = 0;
  playing = !playing;
  last = performance.now();
  paint();
};
$("follow").onclick = () => {
  selected = null;
  paint();
};
$("fit").onclick = () => {
  fit();
  paint();
};
$("trails").onchange = paint;
$("density").onchange = paint;
function magnify(r, x = width / 2, y = height / 2) {
  const next = Math.max(match.fit * 0.5, Math.min(match.fit * 96, zoom * r));
  panX += (x - width / 2) * (1 / zoom - 1 / next);
  panY += (y - height / 2) * (1 / zoom - 1 / next);
  zoom = next;
  paint();
}
$("plus").onclick = () => magnify(1.6);
$("minus").onclick = () => magnify(1 / 1.6);
map.onwheel = (e) => {
  e.preventDefault();
  magnify(e.deltaY < 0 ? 1.25 : 0.8, e.offsetX, e.offsetY);
};
map.onpointerdown = (e) => {
  map.setPointerCapture(e.pointerId);
  drag = [e.offsetX, e.offsetY, panX, panY];
};
map.onpointermove = (e) => {
  if (drag) {
    selected = null;
    panX = drag[2] - (e.offsetX - drag[0]) / zoom;
    panY = drag[3] - (e.offsetY - drag[1]) / zoom;
    paint();
  }
};
map.onpointerup = (e) => {
  if (drag && Math.hypot(e.offsetX - drag[0], e.offsetY - drag[1]) < 5) {
    selected = null;
    let min = 16;
    for (const { x, y, a } of visible) {
      const d = Math.hypot(X(x) - e.offsetX, Y(y) - e.offsetY);
      if (d < min) {
        min = d;
        selected = a;
      }
    }
    paint();
  }
  drag = null;
};
map.onpointercancel = () => {
  drag = null;
};
// After a mouse click the shortcuts belong to the player, not to the clicked control.
let mouseFocus = false;
// A list that is rebuilt while a button is held down would swallow the click.
let pressed = false;
addEventListener("pointerdown", (e) => (pressed = !!e.target.closest?.("#roster, #squads")), true);
addEventListener("click", () => (pressed = false), true);
addEventListener("pointermove", (e) => e.buttons || (pressed = false), true);
for (const kind of ["pointerup", "pointercancel"])
  addEventListener(kind, () => setTimeout(() => (pressed = false)), true);
// Only the window itself: a control that loses the focus also reports a blur on its way.
addEventListener("blur", (e) => e.target === window && (pressed = false));
addEventListener("pointerdown", () => (mouseFocus = true), true);
addEventListener("change", (e) => {
  if (mouseFocus && e.target.matches("select, [type=checkbox]")) e.target.blur();
});
window.onkeydown = (e) => {
  if (e.key === "Tab") mouseFocus = false;
  const { tagName, id } = e.target;
  if (!match || document.querySelector("dialog[open]") || tagName === "SELECT" || (tagName === "INPUT" && id !== "seek")) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === "Space" && !mouseFocus && ["BUTTON", "SUMMARY"].includes(tagName)) return;
  if (id === "seek" && e.key.startsWith("Arrow")) e.preventDefault();
  if (e.code === "KeyJ") stepEvent(-1);
  if (e.code === "KeyK") stepEvent(1);
  if (e.code === "KeyF") $("fit").click();
  if (e.code === "Space") {
    e.preventDefault();
    $("play").click();
  }
  if (e.key === "ArrowRight") jump(time + 10000);
  if (e.key === "ArrowLeft") jump(time - 10000);
};
function frame(now) {
  // First, so that one failed picture does not end the playback.
  requestAnimationFrame(frame);
  if (match && playing) {
    time += Math.min(now - last, 250) * Number($("speed").value);
    if (time >= match.duration) {
      time = match.duration;
      playing = false;
    }
    paint();
  }
  last = now;
}
requestAnimationFrame(frame);

// What is still there when the recording stops stays on screen at its last moment.
const ongoing = (item) => time < item.end || item.end >= match.duration;
// Histories are sorted pairs. Never backfill an unknown value from the future.
function at(history, t = time) {
  if (!history) return;
  let l = 0,
    r = history.length / 2;
  while (l < r) {
    const k = (l + r) >> 1;
    if (history[k * 2] <= t) l = k + 1;
    else r = k;
  }
  return l ? history[l * 2 - 1] : undefined;
}
function role(a) {
  return (
    a?.name
      .replace(/^BP_(Soldier_|CSLFX_)?/, "")
      .replace(/_C$/, "")
      .replaceAll("_", " ") || say("unit.unrecorded")
  );
}
const personName = (id) =>
  ($("names").checked && match.players[id]?.alias) || say("player.id", { id });
function title(a, t = time) {
  if (!a) return say("unit.unknown");
  if (a.vehicle) return role(a);
  const key = a.owner || at(a.bindings, t);
  return key ? personName(key) : say("player.soldier", { id: a.id });
}
// Kit names look like PLA_SLCrewman_01. Unknown modded kits keep their own words.
function kitName(kit) {
  const words = kit.split("_"),
    known = words.find((w) => globalThis.replayLanguages.en["kit." + w]);
  return known ? say("kit." + known) : words.filter((w) => !/^\d+$/.test(w)).join(" ");
}
// On the map a squad number and a role say more than an id.
function tagText(a) {
  const player = !a.vehicle && match.players[a.owner],
    kit = player && at(player.kit);
  if (!player || $("names").checked || !kit) return title(a);
  const squad = match.squadNumbers[at(player.squad)];
  return (squad ? squad + " " : "") + kitName(kit);
}
// The game's own icons and minimaps are optional files next to the page. Without them
// the player draws its own shapes and shows where people have been instead of a map.
const atlas = globalThis.replayAtlas,
  classNames = new Map(
    Object.entries(atlas.classes).flatMap(([icon, names]) => names.split(" ").map((name) => [name, icon])),
  ),
  sources = new Map(),
  tinted = new Map();
// Camouflage and mod variants add words at the end, so drop them until a name is known.
function classIcon(name) {
  let key = name.replace(/^BP_|_C$/g, "");
  while (key && !classNames.has(key)) key = key.slice(0, Math.max(0, key.lastIndexOf("_")));
  return classNames.get(key);
}
// The white icon in one colour, its dark outline stays. Null while it is not loaded.
function picture(name, color) {
  if (!name || plain) return null;
  let source = sources.get(name);
  if (!source) {
    sources.set(name, (source = new Image()));
    source.onload = () => {
      legendIcons();
      if (match) paint();
    };
    source.src = "assets/icons/" + name + ".webp";
  }
  if (!source.complete || !source.naturalWidth) return null;
  const key = name + color;
  if (!tinted.has(key)) {
    const canvas = document.createElement("canvas"),
      c = canvas.getContext("2d");
    canvas.width = canvas.height = 64;
    c.drawImage(source, 0, 0);
    c.globalCompositeOperation = "multiply";
    c.fillStyle = color;
    c.fillRect(0, 0, 64, 64);
    c.globalCompositeOperation = "destination-in";
    c.drawImage(source, 0, 0);
    tinted.set(key, canvas);
  }
  return tinted.get(key);
}
const stamp = (pic, size) => ctx.drawImage(pic, -size / 2, -size / 2, size, size);
// The legend shows the same icons as the map.
function legendIcons() {
  for (const el of document.querySelectorAll("#legendPanel [data-icon]")) {
    const pic = picture(el.dataset.icon, el.dataset.icon === "map_apc" ? colors[1] : colors[0]);
    if (!pic) continue;
    const copy = make("canvas");
    copy.width = copy.height = 64;
    copy.getContext("2d").drawImage(pic, 0, 0);
    copy.setAttribute("aria-hidden", "true");
    el.replaceWith(copy);
  }
}
const kitWord = (kit) => kit?.split("_").find((word) => Object.hasOwn(atlas.roles, word));
let terrain,
  extent,
  focusEvent,
  showRoster = false,
  rosterTick = -1;
function chooseMap() {
  terrain = null;
  focusEvent = null;
  showRoster = false;
  const code = match.layer.split("_")[0];
  const [file, ...ground] = (Object.hasOwn(atlas.maps, code) && atlas.maps[code]) || [];
  extent = file ? ground : null;
  $("mapFile").hidden = !extent;
  // Mod layers can lack objective positions.
  $("legendZone").hidden = !Object.hasOwn(replayZones, match.layer);
  $("art").disabled = true;
  $("density").checked = true;
  $("art").checked = false;
  if (file) terrainLoad(window.localMaps?.[code] || "assets/maps/" + file + ".webp", true);
  legendIcons();
}
async function terrainLoad(url, optional) {
  const session = match,
    im = new Image();
  im.src = url;
  try {
    await im.decode();
  } catch {
    if (session === match && !optional) notice("error.mapImage");
    return;
  }
  if (session !== match) return;
  terrain = im;
  im.own = /^(blob|data):/.test(url);
  $("art").disabled = false;
  $("art").checked = true;
  $("density").checked = false;
  paint();
  if ($("card").open) drawCard();
}
$("mapFile").onclick = () => $("picture").click();
$("picture").onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(f.type) ||
    f.size > 32 * 1024 ** 2
  ) {
    notice("error.mapType");
    return;
  }
  const url = URL.createObjectURL(f);
  try {
    await terrainLoad(url);
  } finally {
    URL.revokeObjectURL(url);
  }
};
function ground() {
  const art = terrain && extent && $("art").checked && usable(terrain);
  if (art) {
    const [x, y, w, h] = extent;
    ctx.save();
    ctx.globalAlpha = Number($("shade").value) / 100;
    ctx.drawImage(terrain, X(x), Y(y), w * zoom, h * zoom);
    ctx.restore();
  }
  if (($("density").checked || (plain && $("art").checked && !art)) && heat)
    ctx.drawImage(
      heat.canvas,
      X(heat.left),
      Y(heat.top),
      heat.side * zoom,
      heat.side * zoom,
    );
  const step =
      [1000, 3000, 10000, 30000, 60000, 120000].find((v) => v * zoom > 65) ||
      240000,
    size = step * zoom;
  const [ox, oy] = extent || [0, 0];
  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = art ? "#e5ebeb42" : "#233943";
  ctx.fillStyle = "#c0d4db";
  ctx.font = "11px monospace";
  ctx.beginPath();
  for (let x = X(ox) % size; x < width; x += size) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let y = Y(oy) % size; y < height; y += size) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();
  ctx.restore();
  $("scale").style.width = Math.min(size, width * 0.35) + "px";
  $("scale").textContent =
    Math.round(Math.min(size, width * 0.35) / zoom / 100) + " m";
}
function panel(active) {
  const a = selected,
    info = $("info");
  info.hidden = !a;
  if (!a) return;
  const ownerLives = people.get(a.owner)?.lives || [a];
  const hp = at(a.hp),
    id = a.owner || at(a.bindings),
    squad = at(match.players[id]?.squad);
  unitControls(a);
  const kit = at(match.players[id]?.kit);
  const leader = squad && at(match.leaders[squad]) === id;
  $("unit").textContent = title(a);
  $("unit").style.color = a.color;
  $("role").textContent = [
    a.vehicle ? say("unit.vehicle", { id: a.id }) : kit ? kitName(kit) : role(a),
    a.vehicle && at(a.claim) && say("unit.claimed", { squad: squadLabel(at(a.claim)) }),
    squad && squadLabel(squad),
    // The squad leader kit already says it.
    leader && !/_SL/.test(kit || "") && say("unit.leader"),
    id && match.commanders.some((h) => at(h) === id) && say("unit.commander"),
  ]
    .filter(Boolean)
    .join(", ");
  $("health").textContent = [
    hp == null ? "HP –" : Math.max(0, hp).toFixed(0) + " HP",
    at(a.wounds) && say("unit.wounded"),
    active && activeRide.has(a.owner) && say("unit.riding"),
    // The switch stays on when the engine is destroyed.
    a.vehicle && at(a.engine) != null && !a.parts?.some((p) => p.kind === "engine" && at(p.hp) <= 0) && say(at(a.engine) ? "unit.engineOn" : "unit.engineOff"),
    active ? Math.round((active.yaw + 360) % 360) + "°" : say("unit.nowhere"),
    pingText(a),
  ]
    .filter(Boolean)
    .join(", ");
  const gear = gearText(a);
  $("gear").hidden = !gear;
  $("gear").textContent = gear;
  partsPanel(a);
  const flight = $("flight");
  flight.hidden = !active?.a.air;
  if (active?.a.air) {
    const j = (active.i / 6) * 5,
      vel = active.a.flight,
      alt = active.a.points[active.i + 3] / 100;
    flight.textContent = say("unit.flight", {
      speed: (Math.hypot(vel[j + 2], vel[j + 3], vel[j + 4]) * 0.036).toFixed(0),
      z: alt.toFixed(0),
    });
  }
  const count = (key) => ownerLives.reduce((n, life) => n + (at(life[key]) ?? 0), 0);
  $("stats").textContent = a.side
    ? say("unit.damage", { taken: count("received"), dealt: count("dealt") })
    : "";
  // The game's own counters at this moment, not a count of the events above.
  const state = a.side && match.players[a.owner],
    row = state?.tally && (at(state.tally) || {});
  $("tally").hidden = !row;
  $("tally").textContent = row
    ? say("tally.title") +
      " " +
      ["kills", "deaths", "wounds", "revives", "vehicles", "teamkills"]
        .filter((key, i) => i < 4 || row[key])
        .map((key) => say("tally." + key, { n: row[key] || 0 }))
        .concat(say("tally.score", { n: Math.round(at(state.score) || 0) }))
        .join(", ")
    : "";
  const e = focusEvent;
  let detail = "";
  if (e && e[1] === a.id && Math.abs(time - e[0]) < 3000) {
    const h = e[4];
    const parts = [say("event." + e[2]) + (h?.bone ? ", " + h.bone.replace("Bip01_", "") : "")];
    if (h?.center || h?.area) parts.push(say("hit.area"));
    if (h?.source && tracks.has(h.source))
      parts.push(
        say("source." + e[2], { name: title(tracks.get(h.source), e[0]) }) +
          (h.seated
            ? " " + say("how.seated")
            : h.tallied
              ? " " + say(h.nearest ? "how.nearest" : "how.tallied")
              : h.wounder
                ? " " + say("how.wounder")
                : ""),
      );
    if (e[2] === "dead" && h?.source && tracks.get(h.source)?.side === a.side)
      parts.push(say("detail.mate"));
    if (h?.causer) parts.push(role({ name: h.causer }));
    if (h?.trace) {
      const {effect, index} = h.trace;
      const x = effect.effects[index];
      parts.push(say("detail.effect", { i: index + 1, total: effect.effects.length }) +
        (x.surface ? ", " + x.surface.replace(/^PhysMat_/, "") : ""));
    } else if (h?.traceCount > 1) parts.push(say("detail.contacts"));
    if (h?.candidate) {
      const { shot, distance, offset } = h.candidate;
      parts.push(say("detail.shot", { m: fmt(distance / 100, 1), ms: e[0] - shot.ms, cm: offset.toFixed(0) }));
    } else if (h?.overflow) parts.push(say("detail.overflow"));
    else if (h?.candidates > 1) parts.push(say("detail.shots", { n: h.candidates }));
    detail = parts.join(". ");
  }
  tracePanel(detail ? e?.[4]?.trace : undefined);
  $("detail").textContent = detail;
  $("source").hidden = !(detail && e?.[4]?.source && tracks.has(e[4].source));
}
const partText = (part) => {
  const side = /(?:_L\d|Left)/.test(part.name) ? "Left" : "Right",
    number = part.name.match(/_[LR](\d+)$/)?.[1],
    end = part.name.match(/^(Front|Rear)_wheel/i)?.[1];
  if (end) return say(/^f/i.test(end) ? "part.wheelFront" : "part.wheelRear");
  if (part.kind === "wheel" || part.kind === "track") return say("part." + part.kind + side, { i: number });
  return say("part." + (part.kind === "rotor" ? (/^Main/.test(part.name) ? "mainRotor" : "tailRotor") : part.kind));
};
// Every part the recording reports for the chosen vehicle, with its health at this moment.
function partsPanel(a) {
  // Wheels and tracks first, left beside right.
  const order = ({ kind, name }) =>
    (kind === "wheel" || kind === "track" ? "0" : "1" + kind) + (name.match(/\d+$/)?.[0] || "") + (/_L|Left/.test(name) ? "a" : "b");
  const known = (a.parts || [])
      .filter((part) => at(part.hp) != null)
      .sort((p, q) => order(p).localeCompare(order(q))),
    box = $("parts");
  box.hidden = !known.length;
  box.replaceChildren(
    ...known.map((part) => {
      const hp = Math.max(0, at(part.hp)),
        // Without a full value the highest one so far tells whether the part is damaged.
        top = part.full || Math.max(...part.hp.filter((v, i) => i % 2 && part.hp[i - 1] <= time)),
        share = hp ? hp / top : 0,
        row = make("div", null, hp < 1 ? "gone" : share < 0.995 ? "hurt" : "");
      row.style.setProperty("--left", 100 * share + "%");
      row.style.setProperty("--state", share < 0.35 ? "var(--dead)" : share < 0.995 ? "var(--down)" : "var(--up)");
      row.append(make("span", partText(part)), make("span", hp < 1 ? say("part.gone") : fmt(Math.round(hp))));
      if (part.full || !hp) row.append(make("i"));
      return row;
    }),
  );
}
// Grenades, smoke, drones and command aircraft, each with the way it came.
const SMOKE_REACH = 1000;
function looseFrame() {
  if (!$("loose").checked) return;
  ctx.save();
  for (const item of match.air) {
    if (time < item.start || !ongoing(item)) continue;
    const { points: p } = item,
      color = tracks.get(item.by)?.color || "#f2dc98";
    if (item.kind === "uav") {
      uavFrame(item, color);
      continue;
    }
    const stop = item.kind === "drone" ? (item.dead ?? item.end) + 2000 : item.smoke ? item.end : (item.blast ?? p.at(-6)) + 900;
    if (time > stop) continue;
    let lo = 0,
      hi = p.length / 6;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (p[mid * 6] <= time) lo = mid + 1;
      else hi = mid;
    }
    const i = Math.max(0, lo - 1) * 6,
      next = i + 6 < p.length && p[i + 6] - p[i] <= 500,
      k = next ? (time - p[i]) / (p[i + 6] - p[i]) : 0,
      x = X(next ? p[i + 1] + (p[i + 7] - p[i + 1]) * k : p[i + 1]),
      y = Y(next ? p[i + 2] + (p[i + 8] - p[i + 2]) * k : p[i + 2]);
    // A drone shows its whole way, a grenade only while it matters.
    if (item.kind === "drone" || !item.smoke || time < p.at(-6) + 4000) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = 0.75;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(X(p[1]), Y(p[2]));
      for (let j = 6; j <= i; j += 6) ctx.lineTo(X(p[j + 1]), Y(p[j + 2]));
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    if (x < -60 || y < -60 || x > width + 60 || y > height + 60) continue;
    ctx.save();
    ctx.translate(x, y);
    if (item.kind === "drone") {
      if (time > (item.dead ?? Infinity)) ctx.globalAlpha = 0.45;
      const pic = picture("map_handhelddrone", color);
      if (pic) stamp(pic, 24);
      else {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (const [u, v] of [[6, 6], [6, -6]]) {
          ctx.moveTo(-u, -v);
          ctx.lineTo(u, v);
        }
        ctx.stroke();
      }
      looseLabel(say("loose.drone"), color);
    } else if (item.smoke) {
      const age = (time - item.start) / 1000,
        left = (item.end - time) / 1000,
        reach = Math.max(4, SMOKE_REACH * zoom * Math.min(1, 0.25 + age / 10));
      ctx.globalAlpha = 0.55 * Math.min(1, left / 15);
      ctx.fillStyle = item.tint
        ? "rgb(255 " + Math.round(255 * (item.tint.G ?? 1)) + " " + Math.round(255 * (item.tint.B ?? 1)) + ")"
        : "#e8ecec";
      ctx.beginPath();
      ctx.arc(0, 0, reach, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 1;
      ctx.stroke();
    } else {
      const age = item.blast == null ? 0 : (time - item.blast) / 900;
      ctx.fillStyle = "#ffce62";
      ctx.strokeStyle = "#0b141b";
      if (age > 0) {
        ctx.globalAlpha = 1 - age;
        ctx.strokeStyle = "#ffce62";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, 5 + 18 * age, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (age <= 0) ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}
function looseLabel(text, color) {
  if (!$("tags").checked) return;
  ctx.font = "600 11px system-ui";
  ctx.textAlign = "center";
  const w = ctx.measureText(text).width + 10;
  ctx.fillStyle = "#09141de8";
  ctx.fillRect(-w / 2, 13, w, 16);
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 25);
}
// The aircraft hangs on an arm that turns around the chosen point: the recording
// carries that point, the length of the arm and its angle.
function uavPlace(item, t) {
  const { points: p, turn = [], radius } = item;
  let lo = 0,
    hi = turn.length / 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (turn[mid * 2] <= t) lo = mid + 1;
    else hi = mid;
  }
  if (!lo || !radius) return;
  const i = lo * 2 - 2,
    gap = turn[i + 2] - turn[i],
    more = gap > 0 && gap <= 1000 ? ((turn[i + 3] - turn[i + 1]) * (t - turn[i])) / gap : 0,
    angle = ((turn[i + 1] + more) * Math.PI) / 180;
  return { x: p[1] - radius * Math.cos(angle), y: p[2] - radius * Math.sin(angle), heading: angle - Math.PI / 2 };
}
function uavFrame(item, color) {
  const at = uavPlace(item, time);
  if (!at) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.8;
  ctx.setLineDash([8, 7]);
  ctx.beginPath();
  ctx.arc(X(item.points[1]), Y(item.points[2]), item.radius * zoom, 0, Math.PI * 2);
  ctx.stroke();
  // Before it arrives only the circle it will fly is shown.
  if (time >= (item.arrived ?? Infinity)) {
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.translate(X(at.x), Y(at.y));
    looseLabel(say("loose.uav"), color);
    ctx.rotate(at.heading + Math.PI / 2);
    const pic = picture("map_uav", color);
    if (pic) stamp(pic, 34);
    else {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, -9);
      ctx.lineTo(8, 7);
      ctx.lineTo(-8, 7);
      ctx.fill();
    }
  }
  ctx.restore();
}
function fireFrame() {
  if (!$("fire").checked) return;
  const shots = match.shots;
  let lo = 0, hi = shots.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (shots[mid].ms < time - 550) lo = mid + 1;
    else hi = mid;
  }
  ctx.save();
  for (let i = lo; i < shots.length && shots[i].ms <= time; i++) {
    const s = shots[i];
    if (s.batch || !s.origin || !s.direction) continue;
    const x = X(s.origin[0]), y = Y(s.origin[1]);
    if (x < -24 || y < -24 || x > width + 24 || y > height + 24) continue;
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(Math.atan2(s.direction[1],s.direction[0]));
    ctx.globalAlpha = 1 - (time - s.ms) / 550;
    ctx.fillStyle = "#ffce62";
    ctx.beginPath();
    ctx.moveTo(5,0);
    ctx.lineTo(14,-3);
    ctx.lineTo(23,0);
    ctx.lineTo(14,3);
    ctx.fill();
    ctx.restore();
  }
  const d = focusEvent?.[4];
  if (d?.candidate) {
    const o = d.candidate.shot.origin;
    ctx.strokeStyle = "#ffce62";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(X(o[0]), Y(o[1]), 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([6,5]);
    ctx.beginPath();
    ctx.moveTo(X(o[0]),Y(o[1]));
    ctx.lineTo(X(d.hit[0]),Y(d.hit[1]));
    ctx.stroke();
  }
  ctx.restore();
}

function effects() {
  if (!$("impacts").checked) return;
  let lo = 0,
    hi = match.events.length;
  while (lo < hi) {
    let k = (lo + hi) >> 1;
    if (match.events[k][0] < time - 1700) lo = k + 1;
    else hi = k;
  }
  for (let j = lo; j < match.events.length; j++) {
    const [t, id, type, n, d] = match.events[j];
    if (t > time) break;
    const age = (time - t) / 1700,
      target = d?.center || d?.hit;
    if (!target) continue;
    const x = X(target[0]),
      y = Y(target[1]);
    ctx.save();
    ctx.globalAlpha = 1 - age;
    ctx.strokeStyle = d.center ? "#ffba4f" : "#ff7059";
    ctx.lineWidth = 2;
    if (d.origin && !d.center && !d.candidate) {
      ctx.beginPath();
      ctx.moveTo(X(d.origin[0]), Y(d.origin[1]));
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(x, y, 5 + age * (d.center ? 32 : 12), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function roster() {
  const box = $("roster");
  if (!showRoster || pressed) return;
  const tick = Math.floor(time / 500);
  if (rosterTick === tick) return;
  rosterTick = tick;
  // Turkish lower case turns I into a dotless i, which would hide INSURGENT from "insurgent".
  const lower = (text) =>
      text.toLocaleLowerCase(locale()).replaceAll("\u0131", "i").replaceAll("\u0307", ""),
    term = lower($("search").value.trim());
  const fragment = document.createDocumentFragment();
  for (const group of [...match.sides, null]) {
    const occupants = [...activeRide.values()].map((r) => ({
      a: tracks.get(r.soldier),
    }));
    const list = [...visible, ...occupants].filter(
      ({ a }) =>
        (a.side || null) === group &&
        lower(
          [title(a), a.id, role(a), at(match.players[a.owner]?.kit) || "", rosterNote(a), a.owner || ""].join(" "),
        ).includes(term),
    );
    if (!list.length) continue;
    const hd = document.createElement("strong");
    hd.textContent = (group ?? say("roster.vehicles")) + " (" + list.length + ")";
    fragment.append(hd);
    for (const { a } of list) {
      const b = document.createElement("button");
      b.style.setProperty("--dot", a.color);
      b.append(make("span", title(a)), make("span", rosterNote(a)));
      b.onclick = () => {
        selected = a;
        focusEvent = null;
        zoom = Math.max(zoom, match.fit * 5);
        paint();
      };
      fragment.append(b);
    }
  }
  if (!fragment.childNodes.length) fragment.append(make("p", say("roster.none")));
  box.replaceChildren(fragment);
}
// Every squad that exists at this moment, by side: size, leader, founder and lock.
let squadTick = -1;
function squadCards() {
  const box = $("squads");
  if (!showRoster || pressed || box.hidden) return;
  const tick = Math.floor(time / 500);
  if (squadTick === tick) return;
  squadTick = tick;
  const members = new Map();
  for (const [id, player] of Object.entries(match.players)) {
    const squad = ongoing(player) && at(player.squad);
    if (squad) members.set(squad, [...(members.get(squad) || []), +id]);
  }
  const person = (id, label) => {
    const b = make("button", label + ": " + personName(id));
    b.onclick = () => {
      const body = personAt.get(id);
      if (body) focusUnit(body);
      else byPlayer(id);
    };
    return b;
  };
  const rows = Object.entries(match.squads)
    .filter(([, s]) => s.start <= time && ongoing(s))
    .map(([id, s]) => ({ id: +id, ...s, side: sideIndex.get(match.teamIds[id]), number: match.squadNumbers[id] }))
    .sort((a, b) => a.number - b.number);
  const out = document.createDocumentFragment();
  for (const side of match.sides) {
    const list = rows.filter((s) => s.side === side);
    if (!list.length) continue;
    out.append(make("strong", side + " (" + list.length + ")"));
    for (const s of list) {
      const card = make("section", null, "squad"),
        size = members.get(s.id)?.length || 0,
        leader = at(match.leaders[s.id]);
      card.style.setProperty("--dot", colors[match.sides.indexOf(side) % 4]);
      card.append(
        make("b", squadLabel(s.id)),
        make("span", [say("squad.size", { n: size }), at(s.locked) && say("squad.locked"), at(s.command) && say("squad.command")].filter(Boolean).join(", ")),
      );
      const names = make("div");
      if (leader) names.append(person(leader, say(at(s.command) ? "unit.commander" : "unit.leader")));
      if (s.founder && s.founder !== leader) names.append(person(s.founder, say("squad.founder")));
      const report = make("button", say("card.open"));
      report.onclick = () => openCard("squad", s.id);
      names.append(report);
      card.append(names);
      out.append(card);
    }
  }
  if (!out.childNodes.length) out.append(make("p", say("squad.none")));
  box.replaceChildren(out);
}
function rosterNote(a) {
  if (a.vehicle) return "#" + a.id;
  const player = match.players[a.owner],
    squad = player && at(player.squad),
    kit = player && at(player.kit);
  return [
    squad && match.squadNumbers[squad] && squadLabel(squad),
    kit ? kitName(kit) : role(a),
    activeRide.has(a.owner) && say("unit.riding"),
  ]
    .filter(Boolean)
    .join(", ");
}
// The players tab shows either who is on the map now or the final scoreboard.
function peopleView(name) {
  for (const id of ["roster", "squads", "board"]) {
    $(id).hidden = id !== name;
    $(id + "Mode").classList.toggle("chosen", id === name);
    $(id + "Mode").setAttribute("aria-pressed", String(id === name));
  }
  $("search").hidden = name !== "roster";
}
$("rosterMode").onclick = () => peopleView("roster");
$("squadsMode").onclick = () => {
  peopleView("squads");
  squadTick = -1;
  squadCards();
};
$("boardMode").onclick = () => peopleView("board");
function tab(name) {
  for (const [id, view, button] of [
    ["overview", "overview", "overviewTab"],
    ["events", "events", "eventTab"],
    ["units", "people", "unitsTab"],
    ["zones", "zones", "zoneTab"],
  ]) {
    $(view).hidden = id !== name;
    $(button).classList.toggle("chosen", id === name);
    $(button).setAttribute("aria-pressed", String(id === name));
  }
  showRoster = name === "units";
  $("eventBar").hidden = name !== "events";
  $("resetPlayer").hidden = name !== "events" || !playerFilter;
  drawTimeline();
  ticketChart();
  rosterTick = -1;
  zoneStamp = null;
  squadTick = -1;
  roster();
  squadCards();
}
$("overviewTab").onclick = () => {
  tab("overview");
  paint();
};
$("unitsTab").onclick = () => tab("units");
$("eventTab").onclick = () => tab("events");
$("search").oninput = () => {
  rosterTick = -1;
  roster();
};
$("names").onchange = () => {
  squadTick = -1;
  rosterTick = -1;
  zoneStamp = null;
  list();
  playerTable();
  nameMachines();
  paint();
  if ($("card").open) drawCard();
};
for (const key of ["art", "fire", "impacts", "tags", "loose", "reach", "marksLead", "marksTeam", "marksFoe"]) $(key).onchange = paint;
$("wide").onclick = () => {
  document.body.classList.toggle("wide");
  resize();
  paint();
};

$("source").onclick = () => {
  const a = tracks.get(focusEvent?.[4]?.source);
  if (!a) return;
  selected = a;
  focusEvent = null;
  paint();
};

// Index by the replicated player state, never by an alias or inferred team.
let people, crew, personAt, activeRide, detailKey;
function preparePeople() {
  people = new Map();
  detailKey = null;
  for (const a of match.tracks) {
    if (!a.side) continue;
    const owners = new Set((a.bindings || []).filter((v, i) => i % 2 && v));
    if (owners.size !== 1) continue;
    const id = [...owners][0];
    if (!match.players[id]) continue;
    a.owner = id;
    if (!people.has(id)) people.set(id, { id, lives: [], rides: [] });
    people.get(id).lives.push(a);
  }
  for (const r of match.rides) {
    const person = people.get(r.player);
    if (
      !person ||
      tracks.get(r.soldier)?.owner !== r.player ||
      r.end <= r.start
    )
      continue;
    person.rides.push(r);
  }
  for (const p of people.values()) {
    for (const a of p.lives) {
      const binding = a.bindings.findIndex((id, i) => i % 2 && id === p.id);
      a.enter = Math.min(
        a.bindings[binding - 1],
        ...p.rides.filter((r) => r.soldier === a.id).map((r) => r.start),
      );
    }
    p.lives.sort((a, b) => a.enter - b.enter);
  }
}
function inventory() {
  crew = new Map();
  personAt = new Map();
  activeRide = new Map();
  for (const p of people.values()) {
    const inside = p.rides.filter((r) => r.start <= time && ongoing(r));
    if (inside.length === 1) {
      const r = inside[0];
      activeRide.set(p.id, r);
      personAt.set(p.id, tracks.get(r.soldier));
      if (!crew.has(r.vehicle)) crew.set(r.vehicle, []);
      crew.get(r.vehicle).push(r);
    } else if (!inside.length) {
      const candidates = p.lives.filter(
        (a) => time >= a.enter && ongoing(a) && at(a.bindings) === p.id,
      );
      if (candidates.length === 1) personAt.set(p.id, candidates[0]);
    }
  }
}
function focusUnit(a) {
  selected = a;
  focusEvent = null;
  zoom = Math.max(zoom, match.fit * 4);
  paint();
}
// How far from its radio a squad can build, in cm.
const BUILD_REACH = 15000;
function reachFrame() {
  if (!$("reach").checked) return;
  ctx.save();
  ctx.setLineDash([6, 5]);
  for (const { radio } of overview.bases) {
    if (time < radio.start || !ongoing(radio)) continue;
    ctx.strokeStyle = structureColor(radio) || "#c6d4da";
    ctx.fillStyle = ctx.strokeStyle + "18";
    ctx.beginPath();
    ctx.arc(X(radio.x), Y(radio.y), BUILD_REACH * zoom, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
function outlined(text, x, y, color) {
  ctx.font = "bold 11px sans-serif";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#07191be6";
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}
// Marks that squad and fireteam leaders set. The recording names squad and fireteam, not the player.
const markIcons = {
  FOB: "deployable_fob", HAB: "deployable_hab", Rally: "MapRallyPointTag", Tank: "map_tank", WheelIFV: "map_ifv", TrackIFV: "map_trackedifv",
  WheelAPC: "map_apc", TrackAPC: "map_trackedapc", Jeep: "map_jeep", TransJeep: "map_jeep_transport", ATJeep: "map_jeep_antitank",
  Truck: "map_truck_transport", LogiTruck: "map_truck_logistics", AAA: "map_antiair", Boat: "map_boat", Mortar: "deployable_mortars",
  HMG: "deployable_HMG", MG: "T_role_machinegunner", HAT: "T_role_heavyantitank", AT: "T_role_heavyantitank", LAT: "T_role_lightantitank",
  Marksman: "T_role_designatedmarksman", Infantry: "T_role_rifleman", HeavyVehicles: "map_tank", LightVehicles: "map_jeep",
  Mine: "map_mine", Helicopters: "map_transporthelo", Boats: "map_boat",
};
const supportIcons = { FOB: "fobrequest", Ammo: "resupply_ammo", Construction: "resupply_construction", Firemission: "firemission", Reinforcement: "reinforcement" };
const markWords = new Set("Move Attack Defend Observe Build Infantry HeavyVehicles LightVehicles Helicopters Boats Mine Ammo Construction Firemission Reinforcement".split(" "));
function markLook(m) {
  if (m.look) return m.look;
  const [, group, rest] = m.kind.match(/^(Action|GridHeader_Spotted|Option|Support)_(.+)$/) || [, "", m.kind],
    foe = group === "GridHeader_Spotted" || group === "Option" || m.kind === "EnemyDirector",
    lead = m.fireteam == null,
    word = rest.replace(/(SL|FT|Ping)$/, "");
  let icon;
  if (group === "Action") icon = "map_commandmarker_" + (lead ? "squad_" : "") + word.toLowerCase();
  else if (group === "Support") icon = Object.hasOwn(supportIcons, word) && "map_commandmarker_" + supportIcons[word];
  else if (foe) icon = Object.hasOwn(markIcons, word) && markIcons[word];
  return (m.look = { foe, lead, icon, word, layer: foe ? "marksFoe" : lead ? "marksLead" : "marksTeam", plain: !group && !foe });
}
const markWord = ({ word, plain }) => (markWords.has(word) ? say("sign." + word) : plain || /Director/.test(word) ? "" : word);
// Direction marks carry a length in cm and an angle in degrees on the map.
function markTip(m) {
  if (!m.aim) return null;
  const turn = (m.aim[1] * Math.PI) / 180;
  return [m.x + m.aim[0] * Math.cos(turn), m.y + m.aim[0] * Math.sin(turn)];
}
function arrow(dx, dy, color, edge, headed) {
  const long = Math.hypot(dx, dy),
    head = headed ? Math.min(14, long / 2) : 0;
  ctx.save();
  ctx.rotate(Math.atan2(dy, dx));
  ctx.beginPath();
  ctx.moveTo(0, -2);
  ctx.lineTo(long - head, -2);
  if (head) {
    ctx.lineTo(long - head, -head * 0.6);
    ctx.lineTo(long, 0);
    ctx.lineTo(long - head, head * 0.6);
  }
  ctx.lineTo(long - head, 2);
  ctx.lineTo(0, 2);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.strokeStyle = edge === color ? "#07191b" : edge;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fill();
  ctx.restore();
}
function markFrame() {
  const on = { marksLead: $("marksLead").checked, marksTeam: $("marksTeam").checked, marksFoe: $("marksFoe").checked },
    close = zoom / match.fit;
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (const m of match.marks) {
    if (time < m.start || time >= m.end) continue;
    const look = markLook(m);
    // Seen from afar only the orders of squad leaders and spotted enemies stay.
    if (!on[look.layer] || (close < 1.4 && ((look.plain && !m.aim) || look.layer === "marksTeam"))) continue;
    const x = X(m.x),
      y = Y(m.y);
    const tip = markTip(m),
      ex = tip ? X(tip[0]) : x,
      ey = tip ? Y(tip[1]) : y;
    if (Math.max(x, ex) < -20 || Math.max(y, ey) < -20 || Math.min(x, ex) > width + 20 || Math.min(y, ey) > height + 20) continue;
    const color = teamColor(m.team),
      size = (look.plain ? 7 : look.foe ? 18 : look.lead ? 24 : 18) * (close < 1.4 ? 0.7 : 1),
      pic = look.icon && picture(look.icon, look.foe ? "#ffd84a" : color);
    ctx.save();
    // A mark that has stood for minutes is probably out of date.
    ctx.globalAlpha = time - m.start > 300000 ? 0.45 : 0.95;
    ctx.translate(x, y);
    if (tip) arrow(ex - x, ey - y, look.foe ? "#ffd84a" : color, color, m.kind.endsWith("Director"));
    ctx.lineWidth = 1.5;
    if (!tip && (look.foe || !pic)) {
      const r = size * (look.foe ? 0.75 : 0.5);
      ctx.beginPath();
      if (look.foe) {
        ctx.moveTo(0, -r);
        ctx.lineTo(r, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-r, 0);
        ctx.closePath();
      } else ctx.arc(0, 0, r, 0, 2 * Math.PI);
      ctx.fillStyle = look.foe ? (pic ? "#07191bd9" : "#ffd84a") : color;
      ctx.strokeStyle = look.foe ? color : "#07191b";
      ctx.fill();
      ctx.stroke();
    }
    if (pic) stamp(pic, look.foe ? size * 0.9 : size);
    if ($("tags").checked && close >= (look.plain ? 6 : 3)) {
      const word = close >= 6 ? markWord(look) : "",
        who = m.number + (m.fireteam ? " " + say("mark.team", { n: m.fireteam }) : "");
      outlined(who + (word ? " " + word : ""), size / 2 + 4, 0, color);
    }
    ctx.restore();
  }
  ctx.restore();
}
function drawObjects() {
  if (!$("objects").checked) return;
  ctx.save();
  ctx.font = "bold 10px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const o of match.objects) {
    if (time < o.start || !ongoing(o)) continue;
    const small = o.marker === "AM" || o.marker === "YP";
    const x = X(o.x),
      y = Y(o.y);
    if (x < 0 || x > width || y < 0 || y > height) continue;
    if (small && zoom < match.fit * 1.4) continue;
    const color =
        o.marker === "RP" ? "#9df4be" : small ? "#ffcd78" : "#f8fafc",
      pic = small && picture(classIcon(o.name), structureColor(o) || color);
    if (pic) {
      ctx.save();
      ctx.translate(x, y);
      stamp(pic, 20);
      ctx.restore();
      continue;
    }
    const point = o.marker === "RP" && o.opens?.at(-1),
      closed = o.marker === "HAB" ? habState(o, radioOf(o), time) !== "open" : !!point && at(point.open) === 0,
      // Rally points spawn in waves, one a minute.
      wave = point?.wave && !closed && zoom >= match.fit * 4 && time >= point.start ? Math.ceil((((point.wave - time) % 60000) + 60000) % 60000 / 1000) : null,
      bleeding = o.marker === "FOB" && at(o.bleeding),
      number = o.marker === "RP" && zoom >= match.fit * 1.4 && match.squadNumbers[o.squad],
      text =
        o.marker === "YP" && zoom >= match.fit * 4
          ? role(o).slice(0, 22)
          : (o.marker === "AM" ? say("mark.ammo") : o.marker === "YP" ? say("mark.other") : o.marker) +
            (number ? " " + number : "") + (wave == null ? "" : " " + wave + "″");
    ctx.fillStyle = "#07191bd9";
    ctx.strokeStyle = bleeding ? "#ff5a5a" : color;
    ctx.lineWidth = bleeding ? 2 : 1;
    ctx.setLineDash(closed ? [3, 3] : []);
    const w = text.length * 6 + 8;
    ctx.fillRect(x - w / 2, y - 7, w, 14);
    ctx.strokeRect(x - w / 2, y - 7, w, 14);
    ctx.setLineDash([]);
    const team = structureColor(o);
    if (team) {
      ctx.fillStyle = team;
      ctx.fillRect(x - w / 2, y + 8, w, 3);
    }
    ctx.fillStyle = color;
    ctx.globalAlpha = closed ? 0.7 : 1;
    ctx.fillText(text, x, y);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}
const radioOf = (o) => overview.bases.find((b) => b.radio.id === o.fob)?.radio;
function structureColor(o) {
  const i = match.sides.indexOf(o.side ?? sideIndex.get(match.teamIds[o.squad]));
  return i >= 0 ? colors[i % 4] : null;
}
const squadLabel = (id) =>
  match.squadNumbers[id]
    ? say("squad.number", { number: match.squadNumbers[id] })
    : say("squad.ref", { id });
function locateButton(action) {
  const b = make("button", null, "quiet");
  b.innerHTML = icons.find;
  b.title = say("map.show");
  b.setAttribute("aria-label", b.title);
  b.onclick = action;
  return b;
}
let baseRows = [];
// One card per radio. Values follow the clock, the header stays fixed.
function setupBases(box) {
  baseRows = [];
  if (!overview.bases.length) return;
  const caption = document.createElement("h4");
  caption.textContent = say("bases.title", { n: overview.bases.length });
  box.append(caption);
  for (const base of overview.bases) {
    const { radio } = base,
      card = document.createElement("section"),
      head = document.createElement("b"),
      status = document.createElement("div"),
      note = document.createElement("small"),
      jumps = document.createElement("div");
    card.className = "fob";
    card.style.setProperty("--dot", structureColor(radio) || "#c6d4da");
    head.append(
      make("span", (radio.side || say("base.unknown")) + " FOB #" + radio.id),
      locateButton(() => showBase(radio, time)),
    );
    const go = (t, label) => {
      const b = document.createElement("button");
      b.textContent = clock(t) + " " + label;
      b.onclick = () => {
        playing = false;
        showBase(radio, t);
      };
      jumps.append(b);
    };
    go(radio.start, say("base.built"));
    for (const hab of base.parts.filter((o) => o.marker === "HAB")) {
      const t = habOpened(hab, radio);
      if (t != null) go(t, say("base.opened"));
    }
    if (base.ended) go(radio.end, endText(base));
    card.append(head, status, note, jumps);
    box.append(card);
    baseRows.push({ base, card, status, note });
  }
}
function showBase(radio, t) {
  selected = null;
  focusEvent = null;
  [panX, panY] = [radio.x, radio.y];
  zoom = Math.max(zoom, match.fit * 5);
  jump(t);
}
const endText = (base) => say(base.lost ? "base.lost" : "base.removed");
function takedownText({ lost, takedown: { dug, shot, blast } }) {
  const list = (rows) => rows.slice(0, 3).map((x) => personName(x.player)).join(", ") + (rows.length > 3 ? " +" + (rows.length - 3) : ""),
    sure = dug.filter((x) => x.sure),
    maybe = dug.filter((x) => !x.sure);
  return [
    sure.length && say("take.dug", { names: list(sure) }),
    maybe.length && say("take.near", { names: list(maybe) }),
    shot.length && say("take.shot", { names: list(shot) }),
    dug.length && blast > 30 && say("take.blast"),
    !lost && dug.length && say("take.own"),
  ]
    .filter(Boolean)
    .join(". ") || say(blast > 150 ? "take.blasted" : "take.unknown");
}
function baseFrame() {
  for (const { base, card, status, note } of baseRows) {
    const { radio, parts } = base,
      live = time >= radio.start && ongoing(radio);
    card.classList.toggle("off", !live);
    if (!live) {
      status.textContent =
        time < radio.start ? say("base.future") : endText(base);
      note.textContent = time < radio.start ? "" : takedownText(base);
      continue;
    }
    const n = (h) => fmt(Math.round(at(h) || 0));
    status.textContent =
      say("base.status", { ammo: n(radio.ammo), build: n(radio.points), health: n(radio.health) }) +
      (at(radio.bleeding) ? ". " + say("base.bleeding") : "");
    const standing = parts.filter((o) => time >= o.start && ongoing(o)),
      habs = standing.filter((o) => o.marker === "HAB");
    note.textContent = [
      ...(habs.length ? habs.map((h) => say("hab." + habState(h, radio, time))) : [say("hab.none")]),
      say("base.others", { n: standing.length - habs.length }),
      radio.by && say("base.by", { name: personName(radio.by) }),
    ]
      .filter(Boolean)
      .join(". ");
  }
}
function unitControls(a) {
  const el = $("connections"),
    p = people.get(a.owner),
    r = activeRide.get(a.owner);
  const passengers = crew.get(a.id) || [];
  const signature = [
    a.id,
    r?.seat,
    personAt.get(a.owner)?.id,
    $("names").checked,
    ...passengers.map((x) => x.player + ":" + x.seat),
  ].join("/");
  if (detailKey === signature) return;
  detailKey = signature;
  el.replaceChildren();
  function action(label, fn) {
    const btn = document.createElement("button");
    btn.textContent = label;
    btn.onclick = fn;
    el.append(btn);
  }
  function note(label) {
    const n = document.createElement("div");
    n.textContent = label;
    el.append(n);
  }
  function history(label, rows) {
    const select = document.createElement("select");
    select.setAttribute("aria-label", label);
    select.add(new Option(label, ""));
    rows.forEach(([ms, text], i) => select.add(new Option(clock(ms) + "  " + text, i)));
    select.onchange = () => {
      const go = rows[select.value]?.[2];
      select.value = "";
      go?.();
    };
    el.append(select);
  }
  if (a.vehicle) {
    note(say("ride.count", { n: passengers.length }));
    for (const ride of passengers) {
      const occupant = tracks.get(ride.soldier);
      action(say("ride.seat", { name: title(occupant), seat: ride.seat }), () =>
        focusUnit(occupant),
      );
    }
    const blows = (a.blows ??= vehicleBlows(match, a)),
      damage = (left, loss) => " " + (left == null ? "−" + Math.round(loss) : say("blow.left", { hp: Math.max(0, Math.round(left)) }));
    if (blows.length)
      history(say("blow.history", { n: blows.length }), blows.map((blow) => [
        blow.ms,
        [
          blow.burning && say("blow.burning", { n: Math.round((blow.end - blow.ms) / 1000) + 1 }),
          (blow.left != null || blow.hull >= 0.5) && say("blow.hull") + damage(blow.left, blow.hull),
          ...blow.parts.map(({ part, loss, left }) => partText(part) + damage(left, loss)),
          blow.by && say("take.shot", { names: personName(blow.by) }),
        ]
          .filter(Boolean)
          .join(", "),
        () => {
          playing = false;
          // Just after the last loss of the blow, so that the card shows the result.
          time = blow.end;
          focusUnit(a);
        },
      ]));
  } else if (p) {
    action(say("card.open"), () => openCard("player", p.id));
    action(say("person.events"), () => byPlayer(p.id));
    const idx = p.lives.indexOf(a);
    note(say("person.life", { name: personName(p.id), i: idx + 1, total: p.lives.length }));
    if (!personAt.has(p.id)) note(say("person.unverified"));
    if (r) {
      note(say("ride.seat", { name: role({ name: r.role }), seat: r.seat }));
      const vehicle = tracks.get(r.vehicle);
      if (vehicle) action(say("person.vehicle"), () => focusUnit(vehicle));
      else note(say("person.noVehicle"));
    }
    function go(other) {
      playing = false;
      time = other.enter;
      focusUnit(other);
    }
    if (idx > 0) action(say("person.previous"), () => go(p.lives[idx - 1]));
    if (idx + 1 < p.lives.length)
      action(say("person.next"), () => go(p.lives[idx + 1]));
    if (p.rides.length) {
      history(say("ride.history", { n: p.rides.length }), p.rides.map((ride) => [
        ride.start,
        role({ name: ride.role }) + " #" + ride.seat,
        () => {
          playing = false;
          time = ride.start;
          focusUnit(tracks.get(ride.soldier));
        },
      ]));
    }
  }
}
$("objects").onchange = paint;
$("link").onchange = paint;

// Team indices are learned from squad state, separately from team actor GUIDs.
let sideIndex, zoneRows, zoneStamp;
function projectilePanel(box) {
  const linked = match.contacts.filter(x => x.shot);
  const count = match.shots.reduce((n,s) => n + (s.effects?.length || 0), 0);
  const note = document.createElement("p");
  note.textContent = [
    say("advanced.positions", { n: match.samples }),
    say("advanced.shots", { n: match.shots.filter((s) => !s.batch).length }),
    match.fireErrors.invalid && say("advanced.unreadable", { n: match.fireErrors.invalid }),
    say("contact.title", { n: count }) +
      (match.incompleteEffects ? " (" + say("contact.missing", { n: match.incompleteEffects }) + ")" : ""),
  ]
    .filter(Boolean)
    .join(", ");
  box.append(note);
  if (!linked.length) return;
  const block = document.createElement("div");
  block.id = "projectiles";
  const pick = document.createElement("select");
  pick.setAttribute("aria-label", say("contact.pick"));
  const vehicleOnly = document.createElement("input");
  vehicleOnly.type = "checkbox";
  const label = document.createElement("label");
  label.append(vehicleOnly, " " + say("contact.vehicles"));
  const detail = document.createElement("div");
  const actions = document.createElement("div");
  const fire = document.createElement("button"), impact = document.createElement("button");
  fire.textContent = say("contact.toShot");
  impact.textContent = say("contact.toImpact");
  actions.append(fire, impact);
  block.append(pick, label, detail, actions);
  box.append(block);
  const material = x => x.surface?.replace(/^PhysMat_/, "").replaceAll("_"," ") || say("unit.unknown");
  function populate() {
    selectedContact = null;
    pick.replaceChildren();
    for (const [i,x] of linked.entries()) {
      if (vehicleOnly.checked && !tracks.get(x.target)?.vehicle) continue;
      pick.add(new Option(clock(x.ms) + " · " + role(x.shot) + " · " + material(x), i));
    }
    pick.add(new Option(say("contact.matched", { n: pick.length }), ""), 0);
    pick.value = "";
    detail.textContent = "";
    actions.hidden = true;
    if (!$("zones").hidden && match?.fit) paint();
  }
  vehicleOnly.onchange = populate;
  // Fills the text for the picked contact and returns the jump to its shot or impact.
  function describe() {
    const row = linked[+pick.value], s = row.shot;
    const target = tracks.get(row.target);
    const point = row.vehiclePose;
    detail.textContent = [
      "ID " + row.ref,
      role(s) + ", " + say("contact.state", { id: row.state }),
      (row.targetName ? role({name:row.targetName}) : say("contact.target")) +
        " #" + (row.target || "?") + ", " + material(row),
      say("contact.gap", { ms: row.ms - s.ms }),
      point && say("contact.age", { ms: point.age }),
      point && say(point.age > 250 ? "contact.old" : "contact.estimate"),
    ]
      .filter(Boolean)
      .join("\n");
    actions.hidden = false;
    fire.disabled = !s.origin;
    function go(atImpact) {
      playing = false;
      focusEvent = null;
      selected = null;
      selectedContact = atImpact ? row : null;
      time = atImpact ? row.ms : s.ms;
      const poseAtHit = atImpact && target && pose(target);
      if (poseAtHit) selected = target;
      else if (!atImpact && s.origin) [panX,panY] = s.origin;
      else fit();
      if (poseAtHit || (!atImpact && s.origin)) zoom = match.fit * 10;
      if (poseAtHit && point?.age <= 250) zoom = match.fit * 55;
      paint();
    }
    fire.onclick = () => go(false);
    impact.onclick = () => go(true);
    return go;
  }
  pick.onchange = () => (pick.value ? describe()(true) : populate());
  block.restore = (only, value) => {
    vehicleOnly.checked = only;
    populate();
    pick.value = value;
    if (value) describe();
  };
  populate();
}

function setupZones() {
  sideIndex = new Map();
  const seen = new Map();
  for (const a of match.tracks) {
    if (!a.side || !a.owner) continue;
    const ids = match.players[a.owner]?.squad || [];
    for (let j = 1; j < ids.length; j += 2) {
      const number = match.teamIds[ids[j]];
      if (!number) continue;
      if (!seen.has(number)) seen.set(number, new Set());
      seen.get(number).add(a.side);
    }
  }
  for (const [n, sides] of seen)
    if (sides.size === 1) sideIndex.set(n, [...sides][0]);
  zoneStamp = "";
  zoneRows = [];
  const box = $("zones");
  box.replaceChildren();
  objectiveCards(box);
  setupBases(box);
  const flights = match.tracks
    .filter((a) => a.air)
    .sort((a, b) => a.points[0] - b.points[0]);
  if (flights.length) {
    const caption = document.createElement("h4");
    caption.textContent = say("flights.title");
    box.append(caption);
    const fly = document.createElement("select");
    fly.id = "flights";
    fly.setAttribute("aria-label", say("flights.pick"));
    fly.add(new Option(say("flights.go", { n: flights.length }), ""));
    for (const a of flights)
      fly.add(
        new Option(clock(a.points[0]) + " · " + role(a) + " #" + a.id, a.id),
      );
    fly.onchange = () => {
      if (!fly.value) return;
      const a = tracks.get(+fly.value);
      playing = false;
      time = a.points[0];
      fly.value = "";
      focusUnit(a);
    };
    box.append(fly);
  }
  machines = match.air.filter((item) => item.kind === "drone" || (item.kind === "uav" && item.radius)).sort((a, b) => a.start - b.start);
  if (machines.length) {
    box.append(make("h4", say("loose.title")));
    const go = document.createElement("select");
    go.id = "machines";
    go.setAttribute("aria-label", say("loose.title"));
    go.add(new Option(say("flights.go", { n: machines.length }), ""));
    machines.forEach((item, i) => go.add(new Option("", i)));
    go.onchange = () => {
      if (!go.value) return;
      const item = machines[+go.value],
        p = item.points;
      go.value = "";
      playing = false;
      selected = focusEvent = null;
      $("loose").checked = true;
      time = item.arrived ?? item.start;
      panX = p[1];
      panY = p[2];
      zoom = item.kind === "uav" ? Math.min(width, height) / (item.radius * 2.6) : match.fit * 4;
      paint();
    };
    box.append(go);
    nameMachines();
  }
  const advanced = document.createElement("details");
  advanced.id = "advanced";
  advanced.append(make("summary", say("advanced.title")));
  box.append(advanced);
  projectilePanel(advanced);
}
let machines = [];
function nameMachines() {
  machines.forEach((item, i) => {
    const owner = tracks.get(item.by);
    $("machines").options[i + 1].text =
      clock(item.start) + " · " + [say("loose." + item.kind), owner && title(owner)].filter(Boolean).join(", ");
  });
}
function objectiveCards(box) {
  box.append(make("h4", say("zones.title", { n: match.objectives.length })));
  if (!match.objectives.length) box.append(make("p", say("zones.none")));
  // Somebody stood in these, but they never changed hands and their owner is not recorded.
  if (match.idleZones.length)
    box.append(make("p", say("zones.idle", { names: match.idleZones.map(zoneLabel).join(", ") })));
  for (const zone of [...match.objectives].sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const id = zone.name.split("_UAID_")[0];
    const xy = zoneSpot(zone);
    const label = zoneLabel(zone);
    const card = document.createElement("section"),
      head = document.createElement("b"),
      status = document.createElement("div"),
      bar = document.createElement("div"),
      fill = document.createElement("i"),
      changes = document.createElement("div");
    card.className = "objective";
    head.textContent = label;
    bar.className = "bar";
    bar.append(fill);
    function center() {
      if (!xy) return;
      selected = null;
      focusEvent = null;
      panX = xy[0];
      panY = xy[1];
      zoom = match.fit * 4;
      paint();
    }
    if (xy) {
      head.append(locateButton(center));
    }
    for (let i = 0; i < (zone.owner?.length || 0); i += 2) {
      const t = zone.owner[i],
        n = zone.owner[i + 1];
      const button = document.createElement("button");
      button.textContent = clock(t) + " " + teamLabel(n);
      button.style.color = teamColor(n);
      button.onclick = () => {
        playing = false;
        time = t;
        center();
        paint();
      };
      changes.append(button);
    }
    card.append(head, status, bar, changes);
    box.append(card);
    zoneRows.push({ zone, status, fill, xy, id });
  }
}
function zoneSpot({ name }) {
  const spots = Object.hasOwn(replayZones, match.layer) ? replayZones[match.layer] : {};
  return [name, name.split("_UAID_")[0]].filter((n) => Object.hasOwn(spots, n)).map((n) => spots[n])[0];
}
function zoneLabel(zone) {
  const plain = (z) => z.name.split("_UAID_")[0].replace(/_\d+$/, ""),
    // One place can have several zones. They are numbered in the order of their names.
    same = [...match.objectives, ...match.idleZones].filter((z) => plain(z) === plain(zone)).sort((a, b) => a.name.localeCompare(b.name));
  return (
    plain(zone)
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace("-", " · ") + (same.length > 1 ? " " + (same.indexOf(zone) + 1) : "")
  );
}
function teamColor(n) {
  const i = match.sides.indexOf(sideIndex.get(n));
  return i >= 0 ? colors[i % colors.length] : "#c6d4da";
}
function teamLabel(n) {
  return n == null
    ? say("team.unknown")
    : n === 0
      ? say("team.neutral")
      : sideIndex.get(n) || say("team.number", { number: n });
}
// More people of one side inside the zone. Without a team it is only a number.
function lead(zone, team) {
  const n = at(zone.advantage);
  return n > 0 ? ", " + (team ? say("zones.lead", { n, team: teamLabel(team) }) : say("zones.leadOnly", { n })) : "";
}
function zoneFrame() {
  const update = !$("zones").hidden && zoneStamp !== time;
  if (update) zoneStamp = time;
  if (update) baseFrame();
  for (const { zone: z, status, fill, xy, id } of zoneRows) {
    const owner = at(z.owner),
      cap = at(z.capturing),
      share = at(z.progress),
      color = teamColor(owner);
    if (update) {
      status.textContent =
        teamLabel(owner) +
        (cap ? " → " + teamLabel(cap) : "") +
        (share == null ? "" : ", " + pct(share)) +
        lead(z, cap || owner);
      status.style.color = color;
      fill.style.background = teamColor(cap || owner);
      fill.style.width =
        (share == null ? 0 : Math.min(100, Math.max(0, 100 * share))) + "%";
    }
    if (!xy || !$("objects").checked || (share == null && owner == null && !cap))
      continue;
    const x = X(xy[0]),
      y = Y(xy[1]);
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "#081620ee";
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 13, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    if (share != null) {
      ctx.strokeStyle = teamColor(cap || owner);
      ctx.beginPath();
      ctx.arc(0, 0, 17, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * share);
      ctx.stroke();
    }
    ctx.font = "bold 11px monospace";
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.fillText(id.split("-")[0], 0, 4);
    if ($("tags").checked && zoom >= match.fit * 1.8) outlined(zoneLabel(z).split(" · ").at(-1), 0, 30, "#fff");
    ctx.restore();
  }
}
$("zoneTab").onclick = () => {
  tab("zones");
  paint();
};

// Downsample the preview only. Scrubbing still selects the original replay clock.
function flightPanel(a) {
  const box = $("flightPanel");
  box.hidden = !a?.air;
  if (box.hidden) return;
  const p = a.points,
    first = p[0],
    last = p[p.length - 6],
    span = Math.max(1, last - first);
  const canvas = $("altitude"),
    c = canvas.getContext("2d");
  if (!a.profile) {
    let min = Infinity,
      max = -Infinity;
    const route = [];
    for (let i = 0; i < p.length; i += 6) {
      min = Math.min(min, p[i + 3]);
      max = Math.max(max, p[i + 3]);
      if (
        i === 0 ||
        i === p.length - 6 ||
        p[i] - p[route[route.length - 1]] >= 1000 ||
        p[i] - p[i - 6] > 500
      )
        route.push(i);
    }
    a.profile = { min, max, route };
  }
  const { min, max, route } = a.profile;
  if (canvas.actor !== a) {
    canvas.actor = a;
    const bg = document.createElement("canvas");
    bg.width = 540;
    bg.height = 90;
    const plot = bg.getContext("2d");
    plot.strokeStyle = "#7ce2d4";
    plot.lineWidth = 2;
    plot.beginPath();
    for (let i = 0; i < p.length; i += 6) {
      const x = (540 * (p[i] - first)) / span,
        y = 83 - (76 * (p[i + 3] - min)) / Math.max(max - min, 1);
      if (!i || p[i] - p[i - 6] > 500) plot.moveTo(x, y);
      else plot.lineTo(x, y);
    }
    plot.stroke();
    canvas.bg = bg;
    $("flightClock").textContent =
      clock(first) +
      " – " +
      clock(last) +
      " · Z " +
      Math.round(min / 100) +
      " … " +
      Math.round(max / 100) +
      " m";
    canvas.onclick = (e) => {
      playing = false;
      selected = a;
      focusEvent = null;
      jump(first + Math.round((span * e.offsetX) / canvas.clientWidth));
    };
  }
  c.clearRect(0, 0, 540, 90);
  c.drawImage(canvas.bg, 0, 0);
  c.fillStyle = "#ffca65";
  c.fillRect(
    Math.max(0, Math.min(537, (540 * (time - first)) / span)),
    0,
    3,
    90,
  );
  if (!$("fullPath").checked) return;
  ctx.save();
  ctx.strokeStyle = "#ffd782bb";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  for (const i of route) {
    const x = X(p[i + 1]),
      y = Y(p[i + 2]);
    if (!i || p[i] - p[i - 6] > 500) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}
$("fullPath").onchange = paint;

$("help").onclick = () => $("guide").showModal();
$("closeHelp").onclick = () => $("guide").close();
function stepEvent(dir) {
  if ($("events").hidden) tab("events");
  if (!filtered.length) return;
  const next = dir > 0 ? current + 1 :
    current >= 0 && filtered[current][0] < time ? current : current - 1;
  $("events").children[next]?.click();
}
$("prevEvent").onclick = () => stepEvent(-1);
$("nextEvent").onclick = () => stepEvent(1);
$("timebar").onpointermove = e => {
  if (!match) return;
  const bar = $("timebar").getBoundingClientRect();
  const x = Math.max(0, Math.min(bar.width, e.clientX - bar.left));
  const t = x / bar.width * match.duration;
  const tip = $("tip");
  const events = $("events").hidden ? match.events : filtered;
  let lo=0,hi=events.length;
  while(lo<hi){
    const mid=(lo+hi)>>1;
    if(events[mid][0]<t)lo=mid+1;
    else hi=mid;
  }
  const nearest = [events[lo-1],events[lo]].filter(Boolean)
    .sort((a,b)=>Math.abs(a[0]-t)-Math.abs(b[0]-t))[0];
  tip.textContent = clock(t) + (nearest && Math.abs(nearest[0]-t)<match.duration*6/bar.width
    ? "  " + say("event." + nearest[2]) + " " + clock(nearest[0]) : "");
  tip.hidden=false;
  const w=tip.offsetWidth/2;
  tip.style.left=Math.min(bar.width-w,Math.max(w,x))+"px";
};
$("timebar").onpointerleave = () => $("tip").hidden=true;


// Locally generated contour map. No demo data or imagery is embedded.
(() => {
  const canvas = $("terrainPreview"), c = canvas.getContext("2d");
  const sheet = document.createElement("canvas");
  sheet.width = canvas.width = 1600;
  sheet.height = canvas.height = 1440;
  const g = sheet.getContext("2d");
  g.scale(2,2);
  const {sin,cos} = Math;
  let seed = 731;
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const ridge = (x,y) => 9*sin(x/95 + sin(y/133)) + 7*cos(y/75+x/125)
    + 3*sin(y/39-x/83) + 1.5*cos(x/33+y/32) + .45*sin(x/14+sin(y/8)) + .24*cos(y/9-x/11);
  const img = g.createImageData(1600,1440);
  for(let j=0;j<1440;j+=2) for(let i=0;i<1600;i+=2) {
    const x=i/2,y=j/2,h=ridge(x,y), z=h+45;
    const contour = z%1 < .075 ? (z%5<.1 ? 28 : 13) : 0;
    const v = 13 + .41*h + contour + rand()*7 + 15*(ridge(x+1,y+1)-h);
    for(const k of [0,4,6400,6404]){
      const p=(j*1600+i)*4+k;
      img.data[p]=v*.83;img.data[p+1]=v*1.34+13;img.data[p+2]=v*1.2+17;img.data[p+3]=255;
    }
  }
  g.putImageData(img,0,0);
  function line(d,col,w) {
    g.lineWidth=w; g.strokeStyle=col; g.stroke(new Path2D(d));
  }
  const river="M680 -30 C690 160 410 75 475 240 S300 327 343 485 S600 616 562 780";
  line(river,"#58747b",33);line(river,"#123044",30);line(river,"#1c4153",24);
  const riverPath=new Path2D(river);
  for (let i=0;i<6500;i++) {
    const x=rand()*800,y=rand()*720;
    if(ridge(x,y)<6 || g.isPointInStroke(riverPath,x*2,y*2))continue;
    g.fillStyle=rand()>.5?"#41615165":"#081d1f6b";
    g.fillRect(x,y,rand()*4+1,rand()*4+1);
  }
  for(const [x,y,a,n] of [[310,265,-.21,8],[495,365,.34,10],[612,237,.34,6],[240,480,-.48,8],[594,555,-.32,7],[580,75,-.37,8]]){
    g.save();g.translate(x,y);g.rotate(a);
    for(let j=-3;j<3;j++){
      line("M-75 "+(j*20)+"h150","#64706988",1.4);
      for(let i=0;i<n;i++){
        if(rand()<.27)continue;
        g.fillStyle="#75807468";g.fillRect(i*16-65,j*20+4,5+rand()*9,4+rand()*7);
      }
    }
    g.restore();
  }
  for(const d of ["M65 775 Q270 615 243 488T338 268L458 215Q527 203 640 270L830 293","M55 205L269 252Q361 329 497 360T810 552","M100 544L330 444L497 360Q530 222 490 155L537 -20","M766 -10L662 274L585 527Q581 614 720 710"]){
    line(d,"#172128",7);line(d,"#8f9580",4);line(d,"#535e53",2);
  }
  g.font="10px monospace";g.fillStyle="#91beba99";
  for(let j=0;j<800;j+=80){
    line("M"+j+" 0v720M0 "+j+"h800","#b9eceb20",1);
    g.fillText(String.fromCharCode(65+j/80),j+6,35);
    g.fillText(String(j/80+1).padStart(2,"0"),740,j+14);
  }
  function label(x,y,text,color) {
    c.font="bold 11px monospace";
    const w=c.measureText(text).width+18;
    c.fillStyle="#081219ee";c.fillRect(x-w/2,y-14,w,22);
    c.fillStyle=color;c.fillText(text,x-w/2+9,y+1);
  }
  function draw(t){
    c.setTransform(2,0,0,2,0,0);c.drawImage(sheet,0,0,800,720);
    const blue="#5fc9ff",red="#ff9269",mint="#eef1f0";
    for(const [x,y,id,col] of [[245,483,"A",blue],[463,324,"B",mint],[628,177,"C",red]]){
      c.save(); c.translate(x,y);
      c.fillStyle=col+"14";c.strokeStyle=col+"aa";c.lineWidth=1.5;
      c.beginPath();c.arc(0,0,51,0,7);c.fill();c.setLineDash([4,4]);c.stroke();c.setLineDash([]);
      c.rotate(Math.PI/4);c.fillStyle="#0d2026";c.fillRect(-15,-15,30,30);c.strokeStyle=col;c.strokeRect(-15,-15,30,30);
      c.rotate(-Math.PI/4);c.fillStyle=col;c.font="bold 16px monospace";c.fillText(id,-5,6);c.restore();
    }
    for(const [x,y,dx,dy,col,txt] of [[239,433,173,-85,blue,"SQ 01"],[555,570,-78,-169,blue,"SQ 03"],[672,253,-147,51,red,"SQ 02"],[430,110,13,134,red,"SQ 04"]]){
      const u=.32+.68*t/60;
      const px=x+dx*u,py=y+dy*u;
      c.strokeStyle=col;c.lineWidth=1.6;c.setLineDash([6,5]);c.beginPath();c.moveTo(x,y);c.lineTo(px,py);c.stroke();c.setLineDash([]);
      for(let j=0;j<6;j++){
        c.save();c.translate(px+23*sin(j*4)*j/4,py+25*cos(j*4)*j/4);c.rotate(Math.atan2(dy,dx));
        c.fillStyle=col;c.strokeStyle="#091620";c.lineWidth=1.6;
        c.beginPath();c.moveTo(10,0);c.lineTo(-6,-6);c.lineTo(-3,0);c.lineTo(-6,6);c.closePath();c.fill();c.stroke();c.restore();
      }
      label(px,py-43,txt,col);
    }
    $("previewTime").value=clock(t*1000);
  }
  const input=$("previewSeek"),btn=$("previewPlay");
  let prev=0,id;
  function previewButton(on){
    playIcon(btn,on);
    btn.dataset.i18nLabel=on?"home.previewPause":"home.previewPlay";
    btn.setAttribute("aria-label",say(btn.dataset.i18nLabel));
  }
  function pause(){
    cancelAnimationFrame(id);id=0;previewButton(false);
  }
  function tick(now){
    if($("home").hidden || job)return pause();
    const t=+input.value+Math.min(100,now-prev)/1000;
    prev=now;input.value=t;draw(+input.value);
    if(t>=60)pause();else id=requestAnimationFrame(tick);
  }
  btn.onclick=()=>{
    if(id)return pause();
    if(+input.value>=60)input.value=0;
    previewButton(true);
    prev=performance.now();id=requestAnimationFrame(tick);
  };
  input.oninput=()=>draw(+input.value);
  draw(+input.value);
  previewButton(false);
})();

let selectedContact;
function contactMarker() {
  const row = selectedContact;
  if (!row || row.ms !== time || selected?.id !== row.target || $("zones").hidden) return;
  const point = row.vehiclePose;
  if (!point || point.age > 250) return;
  const [x,y] = point.xyz;
  ctx.save();
  ctx.translate(X(x),Y(y));
  ctx.strokeStyle = "#ffdf84";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0,0,12,0,Math.PI*2);
  ctx.moveTo(0,-18);ctx.lineTo(0,-8);
  ctx.moveTo(0,18);ctx.lineTo(0,8);
  ctx.moveTo(-18,0);ctx.lineTo(-8,0);
  ctx.moveTo(18,0);ctx.lineTo(8,0);
  ctx.stroke();
  ctx.fillStyle = "#101c24ee";
  ctx.font="bold 11px monospace";
  const w = ctx.measureText(say("contact.estimate")).width + 16;
  ctx.fillRect(-w/2,23,w,22);
  ctx.fillStyle = "#ffdf84";
  ctx.textAlign="center";
  ctx.fillText(say("contact.estimate"),0,38);
  ctx.restore();
}
function tracePanel(trace) {
  const box = $("tracePath");
  if (box.trace === trace) return;
  box.trace = trace;
  box.hidden = !trace;
  box.replaceChildren();
  if (!trace) return;
  const {effect,index} = trace;
  box.append(say("trace.title"));
  for (const [i,x] of effect.effects.entries()) {
    const row = document.createElement("div");
    row.classList.toggle("active",i === index);
    const surface = x?.surface?.replace(/^PhysMat_/,"").replaceAll("_"," ");
    row.textContent = (i+1) + ". " + (surface || say(x ? "trace.noMaterial" : "trace.unread")) +
      (x?.bone ? ", " + x.bone.replace(/^Bip01_/,"") : "") +
      (i === index ? ", " + say("trace.damage") : "");
    if (x?.secondary?.some(Boolean)) {
      const gap = Math.hypot(...x.secondary.map((v,j) => v-x.position[j]));
      row.textContent += ", " + say("trace.gap", { cm: fmt(gap, 1) });
    }
    box.append(row);
  }
  box.title = say("trace.note");
}


const layerButton = $("layerToggle");
function layers(open) {
  $("layers").hidden = !open;
  layerButton.setAttribute("aria-expanded", String(open));
}
layerButton.onclick = () => layers($("layers").hidden);
document.addEventListener("pointerdown", e => {
  if (!e.target.closest("#layers,#layerToggle")) layers(false);
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && !$("layers").hidden) {
    layers(false);
    layerButton.focus();
  }
});
$("shade").oninput = paint;
// Match overview. Numbers come from summary.js, this part only presents them.
let overview,
  momentRow = -1,
  sortKey = "kills",
  allPlayers = false,
  hoverTime = null;
function setupOverview() {
  momentRow = -1;
  const score = $("score"),
    { final, wounds, downs, lost, totals } = overview;
  $("versionNote").hidden = match.tested;
  $("versionNote").textContent = say("note.version", { version: match.version });
  $("scoreTitle").textContent =
    final.ms == null ? say("chart.record") : say("chart.end", { time: clock(final.ms) });
  score.replaceChildren();
  match.sides.forEach((side, i) => {
    const box = make("div");
    box.style.setProperty("--dot", colors[i % 4]);
    box.append(
      make("b", final.scores[side] ?? "–"),
      make("span", side === final.winner ? say("score.won", { side }) : side),
    );
    box.title = say(final.ms == null ? "score.tipRecord" : "score.tipEnd");
    score.append(box);
  });
  // Both sides next to each other. The bar shows the share of each side.
  const compare = $("compare"),
    [left, right] = match.sides;
  compare.replaceChildren();
  compare.style.setProperty("--a", colors[0]);
  compare.style.setProperty("--b", colors[1]);
  if (match.sides.length === 2)
    for (const key of ["kills", "wounds", "revives", "teamkills"]) {
      const value = (side) => (key === "wounds" ? downs[side] : totals[side][key]) || 0,
        name = make("div", say("compare." + key)),
        bar = make("i");
      bar.style.setProperty("--left", value(left));
      bar.style.setProperty("--right", value(right));
      name.append(bar);
      compare.append(make("b", value(left)), name, make("b", value(right)));
    }
  compare.append(make("p", say("fight.lost", { n: lost })));
  $("woundNote").textContent = [
    say("note.table"),
    wounds.unknown && say("note.unknown", { n: wounds.unknown }),
    wounds.friendly && say("note.friendly", { n: wounds.friendly }),
    wounds.self && say("note.self", { n: wounds.self }),
  ]
    .filter(Boolean)
    .join(" ");
  const list = $("moments"),
    lane = $("keyMoments");
  list.replaceChildren();
  lane.replaceChildren();
  for (const m of overview.moments) {
    const { kind, mark, color, head, text } = momentText(m),
      row = make("button", null, kind),
      pin = make("button", null, kind);
    row.append(make("i", mark, "badge"), make("b", head), make("time", clock(m.ms)), make("small", text));
    pin.append(make("i", mark, "badge"));
    pin.title = clock(m.ms) + "  " + head + ", " + text;
    pin.setAttribute("aria-label", pin.title);
    pin.style.left = (100 * m.ms) / match.duration + "%";
    for (const b of [row, pin]) {
      if (color) b.style.setProperty("--dot", color);
      b.onclick = () => showMoment(m);
    }
    list.append(row);
    lane.append(pin);
  }
  if (!overview.moments.length) list.textContent = say("moments.none");
  playerTable();
  ticketChart();
}
// The badge carries the wounded count, the objective letter or FOB.
function momentText(m) {
  if (m.kind === "fight") {
    const f = m.fight;
    return {
      kind: "fight",
      mark: f.count,
      head: say(f.burst ? "fight.burst" : "fight.title"),
      text: [
        say("fight.wounds", { n: f.count }) +
          " (" + match.sides.map((s) => s + " " + f.sides[s]).join(", ") + ")",
        say("fight.seconds", { n: Math.max(1, Math.round((f.end - f.start) / 1000)) }),
        f.lost && say("fight.lost", { n: f.lost }),
      ]
        .filter(Boolean)
        .join(", "),
    };
  }
  if (m.kind === "base") {
    const { radio, lost } = m.base;
    return {
      kind: "base",
      mark: "FOB",
      color: structureColor(radio) || "#c6d4da",
      head: say(lost ? "moment.baseLost" : "moment.baseRemoved", { side: radio.side || "" }).trim(),
      text:
        say("moment.stood", { n: Math.round((radio.end - radio.start) / 60000) }) +
        (lost ? "" : ". " + say("moment.noLoss")),
    };
  }
  return {
    kind: "zone",
    mark: m.zone.name.split("_UAID_")[0].split("-")[0].slice(0, 3),
    color: teamColor(m.owner),
    // The badge already shows the code in front of the name.
    head: zoneLabel(m.zone).split(" · ").at(-1),
    text: m.owner === 0 ? say("moment.neutral") : say("moment.zone", { team: teamLabel(m.owner) }),
  };
}
// Pins that would cover each other use a second row, then move aside.
function placeMoments() {
  const lane = $("keyMoments"),
    ends = [0, 0],
    rows = [[], []],
    pins = [...lane.children];
  for (const pin of pins) pin.classList.remove("second");
  const widths = pins.map((pin) => pin.offsetWidth);
  pins.forEach((pin, i) => {
    if (!widths[i]) return;
    const x = (parseFloat(pin.style.left) / 100) * lane.clientWidth,
      start = x - widths[i] / 2,
      free = ends.findIndex((end) => start >= end),
      row = free >= 0 ? free : +(ends[1] < ends[0]),
      shift = free >= 0 ? 0 : ends[row] - start;
    pin.classList.toggle("second", row === 1);
    rows[row].push({ pin, x: start + shift, from: start, w: widths[i] });
    ends[row] = start + shift + widths[i] + 1;
  });
  // Badges pushed past the right edge move back, and push the ones before them.
  for (const row of rows) {
    let limit = lane.clientWidth + 8;
    for (const item of row.reverse()) {
      item.x = Math.min(item.x, limit - item.w);
      limit = item.x - 1;
      item.pin.style.marginLeft = item.x - item.from + "px";
    }
  }
}
function showMoment(m) {
  selected = null;
  focusEvent = null;
  selectedContact = null;
  if (m.kind === "fight") {
    [panX, panY] = [m.fight.x, m.fight.y];
    // Keep the 150 m grouping radius in view.
    zoom = Math.max(match.fit, Math.min(match.fit * 96, Math.min(width, height) / 36000));
    playing = true;
    last = performance.now();
    return jump(m.ms - 3000);
  }
  if (m.kind === "base") {
    playing = false;
    return showBase(m.base.radio, m.ms - 2000);
  }
  const xy = zoneSpot(m.zone);
  playing = false;
  if (xy) {
    [panX, panY] = xy;
    zoom = match.fit * 4;
  } else fit();
  jump(m.ms);
}
function playerTable() {
  if (!overview) return;
  for (const b of document.querySelectorAll("#players [data-sort]"))
    b.closest("th").setAttribute(
      "aria-sort",
      b.dataset.sort === sortKey ? "descending" : "none",
    );
  const rows = [...overview.players].sort(
    (a, b) => (b[sortKey] ?? -1) - (a[sortKey] ?? -1) || (b.score ?? -1) - (a.score ?? -1),
  );
  const body = document.createDocumentFragment();
  for (const p of rows.slice(0, allPlayers ? rows.length : 10)) {
    const tr = document.createElement("tr"),
      th = document.createElement("th"),
      open = document.createElement("button");
    th.scope = "row";
    open.style.setProperty("--dot", colors[match.sides.indexOf(p.side) % 4]);
    open.textContent = personName(p.id);
    open.title = say("player.show", { side: p.side });
    open.onclick = () => openCard("player", p.id);
    th.append(open);
    tr.append(th);
    for (const key of ["kills", "deaths", "wounds", "revives", "score"]) {
      const td = document.createElement("td");
      td.textContent = p[key] == null ? "–" : Math.round(p[key]);
      if (p[key] == null) td.title = say("player.reconnected");
      tr.append(td);
    }
    body.append(tr);
  }
  $("players").tBodies[0].replaceChildren(body);
  $("morePlayers").hidden = rows.length <= 10;
  $("morePlayers").textContent = allPlayers ? say("players.top") : say("players.all", { n: rows.length });
}
for (const b of document.querySelectorAll("#players [data-sort]"))
  b.onclick = () => {
    sortKey = b.dataset.sort;
    playerTable();
  };
$("morePlayers").onclick = () => {
  allPlayers = !allPlayers;
  playerTable();
};
// Ticket values hold until the next update, so the series is drawn in steps.
function ticketChart() {
  const canvas = $("ticketChart");
  if (!overview || !match || $("overview").hidden || !canvas.clientWidth) return;
  const d = devicePixelRatio || 1,
    w = canvas.clientWidth,
    h = canvas.clientHeight,
    c = canvas.getContext("2d");
  const series = match.sides.map((s) => overview.tickets[s]);
  const max = Math.max(1, ...series.flatMap((v) => v.filter((_, i) => i % 2)));
  const step = [10, 25, 50, 100, 200, 500, 1000].find((n) => max / n <= 4) || 5000,
    top = Math.ceil(max / step) * step,
    left = 30,
    px = (t) => left + ((w - left - 4) * t) / match.duration,
    py = (n) => 6 + (h - 12) * (1 - n / top);
  canvas.scale = { left, span: w - left - 4 };
  canvas.width = w * d;
  canvas.height = h * d;
  c.scale(d, d);
  c.font = "10px Consolas, monospace";
  c.textAlign = "right";
  c.textBaseline = "middle";
  for (let n = 0; n <= top; n += step) {
    c.fillStyle = "#3a4246";
    c.fillRect(left, Math.round(py(n)), w - left - 4, 1);
    c.fillStyle = "#b4bdbf";
    c.fillText(n, left - 6, py(n));
  }
  c.lineWidth = 2;
  c.lineJoin = "round";
  series.forEach((v, i) => {
    if (!v.length) return;
    c.strokeStyle = colors[i % 4];
    c.beginPath();
    c.moveTo(px(v[0]), py(v[1]));
    for (let j = 2; j < v.length; j += 2) {
      c.lineTo(px(v[j]), py(v[j - 1]));
      c.lineTo(px(v[j]), py(v[j + 1]));
    }
    c.lineTo(px(match.duration), py(v.at(-1)));
    c.stroke();
  });
  const t = hoverTime ?? time;
  c.fillStyle = "#f1f3f2";
  c.fillRect(px(t) - 0.5, 2, 1, h - 4);
  $("ticketRead").replaceChildren(
    make("span", clock(t)),
    ...match.sides.map((s, i) => {
      const el = make("span", s + " " + (at(series[i], t) ?? "–"));
      el.style.color = colors[i % 4];
      return el;
    }),
  );
}
function chartTime(e) {
  const { left, span } = $("ticketChart").scale;
  return Math.max(0, Math.min(1, (e.offsetX - left) / span)) * match.duration;
}
$("ticketChart").onpointermove = (e) => {
  hoverTime = chartTime(e);
  ticketChart();
};
$("ticketChart").onpointerleave = () => {
  hoverTime = null;
  ticketChart();
};
$("ticketChart").onclick = (e) => {
  playing = false;
  hoverTime = null;
  jump(chartTime(e));
};
function overviewFrame() {
  if (!overview) return;
  ticketChart();
  const rows = $("moments").children,
    pins = $("keyMoments").children;
  const next = overview.moments.findLastIndex((m) => m.ms <= time);
  if (next === momentRow) return;
  for (const set of [rows, pins]) {
    set[momentRow]?.classList.remove("current");
    set[next]?.classList.add("current");
  }
  momentRow = next;
}

// The match card of one player or squad. summary.js counts, this part draws it twice:
// in the dialog and as a picture to share.
const DIN = 'Bahnschrift, "DIN Alternate", "Roboto Condensed", "Segoe UI", system-ui, sans-serif',
  INK = { ground: "#1b1f22", panel: "#23282b", raised: "#2e3538", line: "#3a4246", text: "#f1f3f2", soft: "#b4bdbf", take: "#f2b63c", fall: "#f0524f", help: "#6fd392" };
let cards, card, cardKind, cardSpots, cardTicks;
const sideColor = (side) => (match.sides.includes(side) ? colors[match.sides.indexOf(side) % 4] : INK.soft),
  minutes = (ms) => say("card.minutes", { n: Math.round(ms / 60000) }),
  meters = (m) => fmt(Math.round(m)) + " m";
function openCard(kind, id) {
  cards ??= cardsOf(match, overview);
  const next = cards[kind](id);
  if (!next) return notice("card.none");
  card = next;
  cardKind = kind;
  playing = false;
  paint();
  $("cardNote").textContent = "";
  if (!$("card").open) $("card").showModal();
  drawCard();
  $("card").scrollTop = 0;
}
$("closeCard").onclick = () => $("card").close();
$("card").onclick = (e) => {
  // Only the backdrop: the dialog itself has no uncovered area of its own.
  const box = $("card").getBoundingClientRect();
  if (e.target === $("card") && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)) $("card").close();
};
$("cardNames").onchange = () => $("names").click();
$("cardEvents").onclick = () => {
  $("card").close();
  byPlayer(card.id);
};
const cardName = () => (cardKind === "squad" ? squadLabel(card.id) : personName(card.id));
function cardRole() {
  if (cardKind === "squad")
    return [card.side, say("card.members", { n: card.members.length }), clock(card.from) + "–" + clock(card.to)].filter(Boolean).join(", ");
  return [card.side, ...card.kits.slice(0, 3).map((k) => kitName(k.name) + " " + minutes(k.ms))].filter(Boolean).join(", ");
}
function cardTotals() {
  const { totals: t } = card,
    number = (n) => (n == null ? "–" : fmt(Math.round(n)));
  return [
    ["wounds", number(t.wounds)],
    ["kills", number(t.kills)],
    ["deaths", number(t.deaths)],
    ["revives", number(t.revives)],
    ...(cardKind === "squad" ? [] : [["score", number(t.score)]]),
  ].map(([key, value]) => [value, say("col." + key), say("col." + key + "Title")])
    .concat(cardKind === "squad" ? [] : [[String(Math.round(card.alive / 60000)), say("card.alive"), say("card.aliveTitle")]]);
}
const weaponNote = (w) =>
  [say("card.killed", { n: w.killed }), w.range && say("card.farthest", { m: meters(w.range) })].filter(Boolean).join(", ");
// People near a wreck that blows up are credited to whoever destroyed it.
const weaponName = (name) => (!name ? say("card.noWeapon") : /knocked|destroyed/i.test(name) ? say("card.wreck") : role({ name }));
// Name, number and note of each weapon. The last row gathers what does not fit, so that the
// rows always add up.
function weaponRows(limit) {
  const all = card.weapons,
    shown = all.length > limit ? all.slice(0, limit - 1) : all,
    rest = all.slice(shown.length),
    sum = (key) => rest.reduce((n, w) => n + w[key], 0);
  return shown
    .map((w) => [weaponName(w.name), w.count, weaponNote(w)])
    .concat(rest.length ? [[say("card.otherWeapons"), sum("count"), say("card.killed", { n: sum("killed") })]] : []);
}
const cardKey = () => [
  ["life", say(cardKind === "squad" ? "card.stood" : "card.living")],
  ["seat", say("card.seated")],
  ["take", say("card.took")],
  ["fall", say("card.fell")],
  ["help", say("card.helped")],
];
// The match as one line: time alive, time in vehicles, what the player did above it and
// what happened to them below it.
function drawStrip(c, w) {
  const x = (t) => (t / match.duration) * w,
    color = sideColor(card.side),
    ticks = [];
  c.fillStyle = INK.line;
  c.fillRect(0, 43, w, 2);
  c.fillStyle = color;
  for (const [from, to] of card.lives) {
    c.globalAlpha = 0.45;
    c.fillRect(x(from), 36, Math.max(1, x(to) - x(from) - 1), 16);
  }
  c.globalAlpha = 1;
  for (const [from, to] of card.seated) c.fillRect(x(from), 36, Math.max(1, x(to) - x(from) - 1), 16);
  const mark = (item, ink, top, height) => {
    c.fillStyle = ink;
    c.fillRect(Math.min(w - 2, x(item.ms)), top, 2, height);
    ticks.push({ x: x(item.ms), item });
  };
  for (const r of card.revives) mark({ ...r, body: r.source }, INK.help, 24, 10);
  for (const t of card.takes) mark({ ms: t.ms, body: t.source }, INK.take, t.killed ? 6 : 16, t.killed ? 28 : 18);
  for (const t of card.taken) mark(t, INK.fall, 54, t.killed ? 26 : 14);
  c.fillStyle = INK.soft;
  c.font = "12px " + DIN;
  const parts = w > 600 ? 8 : 4;
  for (let i = 0; i <= parts; i++) {
    c.textAlign = i === 0 ? "left" : i === parts ? "right" : "center";
    c.fillText(clock((match.duration * i) / parts), (w * i) / parts, 98);
  }
  c.textAlign = "left";
  return ticks;
}
// Where it happened: enemies put down with a line from the shooter, and own falls.
function drawPlaces(c, size) {
  const points = [...card.takes.flatMap((t) => [t.at, t.from]), ...card.taken.map((t) => t.at)].filter(Boolean),
    spots = [];
  c.save();
  c.beginPath();
  c.rect(0, 0, size, size);
  c.clip();
  c.fillStyle = "#15191b";
  c.fillRect(0, 0, size, size);
  let box = extent ? [extent[0], extent[1], extent[0] + extent[2], extent[1] + extent[3]] : heat ? [heat.left, heat.top, heat.left + heat.side, heat.top + heat.side] : [-1e5, -1e5, 1e5, 1e5];
  if (points.length) box = [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))];
  const span = Math.max(40000, (box[2] - box[0]) * 1.2, (box[3] - box[1]) * 1.2),
    left = (box[0] + box[2] - span) / 2,
    top = (box[1] + box[3] - span) / 2,
    k = size / span,
    at2 = ([x, y]) => [(x - left) * k, (y - top) * k];
  if (terrain && extent && usable(terrain)) {
    c.globalAlpha = 0.6;
    c.drawImage(terrain, ...at2(extent), extent[2] * k, extent[3] * k);
    c.globalAlpha = 1;
  } else if (heat) c.drawImage(heat.canvas, ...at2([heat.left, heat.top]), heat.side * k, heat.side * k);
  const dot = (t, color, fall) => {
    if (!t.at) return;
    const [x, y] = at2(t.at);
    c.lineWidth = 1.5;
    if (t.from && !fall) {
      c.strokeStyle = color;
      c.globalAlpha = 0.6;
      c.beginPath();
      c.moveTo(...at2(t.from));
      c.lineTo(x, y);
      c.stroke();
      c.globalAlpha = 1;
    }
    c.strokeStyle = INK.ground;
    c.fillStyle = color;
    if (fall) {
      for (const [ink, wide] of [[INK.ground, 5], [color, 2.5]]) {
        c.strokeStyle = ink;
        c.lineWidth = wide;
        c.beginPath();
        c.moveTo(x - 4.5, y - 4.5);
        c.lineTo(x + 4.5, y + 4.5);
        c.moveTo(x + 4.5, y - 4.5);
        c.lineTo(x - 4.5, y + 4.5);
        c.stroke();
      }
    } else {
      c.beginPath();
      c.arc(x, y, 5, 0, 7);
      c.fill();
      c.stroke();
    }
    spots.push({ x, y, item: { ms: t.ms, body: fall ? t.body : t.source } });
  };
  for (const t of card.takes) dot(t, INK.take);
  for (const t of card.taken) dot(t, INK.fall, true);
  const step = [5000, 10000, 20000, 50000, 100000, 200000].filter((v) => v * k < size / 2.5).at(-1) || 5000;
  c.fillStyle = "#1b1f22cc";
  c.fillRect(8, size - 30, step * k + 12, 22);
  c.fillStyle = INK.text;
  c.fillRect(14, size - 13, step * k, 2);
  c.font = "12px " + DIN;
  c.fillText(step / 100 + " m", 14, size - 17);
  c.restore();
  return spots;
}
function builtRows() {
  const built = (marker) => card.built.find((b) => b.marker === marker)?.count || 0,
    others = card.built.reduce((n, b) => n + (["FOB", "HAB", "RP"].includes(b.marker) ? 0 : b.count), 0);
  return [["FOB", built("FOB")], ["HAB", built("HAB")], [say("card.rally"), built("RP")], [say("card.others"), others], [say("card.dug"), card.dug?.length || 0]]
    .filter(([, n]) => n)
    .map(([name, n]) => [name, fmt(n)]);
}
function sharp(canvas, w, h) {
  const d = devicePixelRatio || 1;
  canvas.width = w * d;
  canvas.height = h * d;
  const c = canvas.getContext("2d");
  c.scale(d, d);
  return c;
}
function drawCard() {
  $("cardNames").checked = $("names").checked;
  $("cardEvents").hidden = cardKind === "squad";
  $("card").style.setProperty("--dot", sideColor(card.side));
  $("cardName").textContent = cardName();
  $("cardRole").textContent = cardRole();
  $("cardTotals").replaceChildren(...cardTotals().map(([value, label, tip]) => {
    const box = make("div");
    box.title = tip;
    box.append(make("b", value), make("span", label));
    return box;
  }));
  $("cardKey").replaceChildren(...cardKey().map(([name, text]) => make("span", text, name)));
  const strip = $("cardStrip"),
    place = $("cardMap");
  cardTicks = drawStrip(sharp(strip, strip.clientWidth, 104), strip.clientWidth);
  cardSpots = drawPlaces(sharp(place, place.clientWidth, place.clientWidth), place.clientWidth);
  const lists = [],
    section = (title, rows, className) => {
      if (!rows.length) return;
      const box = make("section", null, className);
      box.append(make("h3", title), ...rows);
      lists.push(box);
    },
    row = (name, value, note, action) => {
      const el = make(action ? "button" : "div");
      el.append(make("span", name), make("b", value));
      if (note) el.append(make("small", note));
      if (action) el.onclick = action;
      return el;
    },
    person = ({ id, count }) => row(personName(id), fmt(count), null, () => openCard("player", id));
  if (cardKind === "squad") {
    section(say("card.people"), card.members.map((m) =>
      row(personName(m.id), fmt(m.wounds), [
        m.led > m.ms / 2 && say("unit.leader"),
        m.id === card.founder && say("card.founder"),
        say("tally.kills", { n: m.kills }), say("tally.deaths", { n: m.deaths }), say("tally.revives", { n: m.revives }), minutes(m.ms),
      ].filter(Boolean).join(", "), () => openCard("player", m.id))), "wide");
  }
  const arms = weaponRows(8),
    best = Math.max(1, ...arms.map(([, n]) => n));
  section(say("card.weapons"), arms.map(([name, n, note]) => {
    const el = row(name, fmt(n), note);
    el.style.setProperty("--part", (100 * n) / best + "%");
    el.className = "share";
    return el;
  }).concat(card.missing ? [make("p", say("card.missing", { n: card.missing }))] : []));
  section(say("card.victims"), card.victims.slice(0, 5).map(person));
  section(say("card.killers"), card.killers.slice(0, 5).map(person));
  section(say("card.vehicles"), card.rides.slice(0, 5).map((r) => row(role(r), minutes(r.ms))));
  if (cardKind === "player") {
    section(say("squads.title"), card.squads.filter((s) => match.squads[s.id]).map((s) =>
      row(squadLabel(s.id), clock(s.from) + "–" + clock(s.to), null, () => openCard("squad", s.id))));
  }
  section(say("card.built"), builtRows().map(([name, n]) => row(name, n)));
  if (!lists.length) lists.push(make("p", say("card.empty")));
  $("cardLists").replaceChildren(...lists);
}
// Three seconds before the moment, following the soldier it is about.
function showInstant({ ms, body }) {
  $("card").close();
  focusEvent = null;
  selectedContact = null;
  time = Math.max(0, ms - 3000);
  playing = true;
  last = performance.now();
  paint();
  if (tracks.has(body)) focusUnit(tracks.get(body));
}
const nearest = (list, reach) => list.filter((s) => s.away <= reach).sort((a, b) => a.away - b.away)[0];
$("cardStrip").onclick = (e) => {
  const hit = nearest(cardTicks.map((s) => ({ ...s, away: Math.abs(s.x - e.offsetX) })), 6);
  const ms = (e.offsetX / $("cardStrip").clientWidth) * match.duration;
  showInstant(hit?.item || { ms: ms + 3000, body: match.tracks.find((a) => cardKind === "player" && a.owner && cards.person(a.owner) === card.id && a.enter <= ms && ms <= a.end)?.id });
};
$("cardMap").onclick = (e) => {
  const hit = nearest(cardSpots.map((s) => ({ ...s, away: Math.hypot(s.x - e.offsetX, s.y - e.offsetY) })), 12);
  if (hit) showInstant(hit.item);
};

// Pictures. A page opened from disk may show the game's images but not save them. The
// picture is then painted again without them.
let plain = false;
const usable = (image) => !plain || image.own;
function download(blob, name) {
  const link = make("a"),
    url = URL.createObjectURL(blob);
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
async function savePicture(name, width, height, scale, draw) {
  for (plain of [false, true]) {
    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    const c = canvas.getContext("2d"),
      bare = plain;
    c.scale(scale, scale);
    try {
      draw(c);
      const ready = new Promise((done) => canvas.toBlob(done, "image/png"));
      plain = false;
      const blob = await ready;
      if (!blob) return "error.picture";
      download(blob, name + ".png");
      return $("names").checked ? (bare ? "saved.bareNames" : "saved.names") : bare ? "saved.bare" : "saved.done";
    } catch (e) {
      plain = false;
      if (bare || e.name !== "SecurityError") return "error.picture";
    }
  }
}
const fileStem = () => "open-replay-" + match.layer.replace(/[^\w-]+/g, "-").toLowerCase();
function signature(c, w, y) {
  c.font = "16px " + DIN;
  c.fillStyle = INK.soft;
  c.textAlign = "right";
  c.fillText("Open Replay, thenoban.github.io/open-replay", w, y);
  c.textAlign = "left";
}
$("saveMap").onclick = async () => {
  const w = width,
    h = height;
  notice(await savePicture(fileStem() + "-" + clock(time).replace(":", "-"), w, h + 76, Math.max(2, devicePixelRatio || 1), (c) => {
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
    c.translate(0, 44);
    c.beginPath();
    c.rect(0, 0, w, h);
    c.clip();
    const screen = ctx;
    ctx = c;
    try {
      paint();
    } finally {
      ctx = screen;
    }
    // Painting starts with a cleared canvas, so the ground goes underneath afterwards.
    c.globalCompositeOperation = "destination-over";
    c.fillStyle = "#15191b";
    c.fillRect(0, 0, w, h);
    c.restore();
    const long = $("scale").offsetWidth;
    c.fillStyle = INK.text;
    c.fillRect(14, h + 59, long, 2);
    c.font = "14px " + DIN;
    c.fillText($("scale").textContent, 14, h + 74 - 20);
    if (w > 480) signature(c, w - 14, h + 64);
  }));
};
// The shared picture names only the card's own player or members, nobody they met.
function cardPicture(c) {
  const W = 1200,
    clipText = (text, room) => {
      if (c.measureText(text).width <= room) return text;
      while (text && c.measureText(text + "…").width > room) text = text.slice(0, -1);
      return text + "…";
    };
  c.fillStyle = INK.ground;
  c.fillRect(0, 0, W, 720);
  c.fillStyle = sideColor(card.side);
  c.fillRect(0, 0, 10, 720);
  c.fillStyle = INK.text;
  c.font = "600 42px " + DIN;
  c.fillText(clipText(cardName(), 700), 44, 64);
  c.fillStyle = INK.soft;
  c.font = "20px " + DIN;
  c.fillText(clipText(cardRole(), 1110), 44, 96);
  c.textAlign = "right";
  c.fillText(clipText($("layer").textContent, 380), W - 44, 60);
  c.textAlign = "left";
  const totals = cardTotals(),
    wide = 1112 / totals.length;
  totals.forEach(([value, label], i) => {
    c.fillStyle = INK.text;
    c.font = "600 54px " + DIN;
    c.fillText(value, 44 + i * wide, 172);
    c.fillStyle = INK.soft;
    c.font = "18px " + DIN;
    c.fillText(clipText(label, wide - 12), 44 + i * wide, 198);
  });
  c.save();
  c.translate(44, 216);
  drawStrip(c, 1112);
  c.restore();
  c.save();
  c.translate(44, 340);
  drawPlaces(c, 320);
  c.restore();
  // Returns where the next list can start.
  const column = (x, title, rows, top = 358, step = 46) => {
    if (!rows.length) return top;
    c.fillStyle = INK.text;
    c.font = "600 20px " + DIN;
    c.fillText(title, x, top);
    rows.forEach(([name, value, note], i) => {
      const y = top + 32 + i * step;
      c.fillStyle = INK.text;
      c.font = "600 19px " + DIN;
      c.textAlign = "right";
      c.fillText(value, x + 360, y);
      const room = 344 - c.measureText(value).width;
      c.textAlign = "left";
      c.font = "19px " + DIN;
      c.fillText(clipText(name, room), x, y);
      c.fillStyle = INK.soft;
      c.font = "15px " + DIN;
      if (note) c.fillText(clipText(note, 360), x, y + 18);
    });
    return top + 32 + rows.length * step + 14;
  };
  const armed = (x) => {
    const end = column(x, say("card.weapons"), weaponRows(6).map(([name, n, note]) => [name, fmt(n), note]));
    if (!card.missing) return;
    c.fillStyle = INK.soft;
    c.font = "15px " + DIN;
    c.fillText(clipText(say("card.missing", { n: card.missing }), 360), x, card.weapons.length ? end - 16 : end);
  };
  if (cardKind === "squad") {
    column(400, say("card.people"), card.members.slice(0, 6).map((m) => [personName(m.id), fmt(m.wounds),
      [say("tally.kills", { n: m.kills }), say("tally.deaths", { n: m.deaths }), say("tally.revives", { n: m.revives })].join(", ")]));
    armed(796);
  } else {
    armed(400);
    const next = column(796, say("card.vehicles"), card.rides.slice(0, 4).map((r) => [role(r), minutes(r.ms)]), 358, 28);
    column(796, say("card.built"), builtRows(), next, 28);
  }
  let x = 44;
  c.font = "15px " + DIN;
  for (const [name, text] of cardKey().slice(2)) {
    const ink = INK[name];
    if (x + 11 + c.measureText(text).width > 850) break;
    c.fillStyle = ink;
    c.fillRect(x, 681, 3, 15);
    c.fillStyle = INK.soft;
    c.fillText(text, x + 11, 694);
    x += 11 + c.measureText(text).width + 24;
  }
  signature(c, W - 44, 694);
}
$("cardSave").onclick = async () => {
  $("cardNote").textContent = "";
  $("cardNote").textContent = say(await savePicture(fileStem() + (cardKind === "squad" ? "-squad" : "-player"), 1200, 720, 2, cardPicture));
};
addEventListener("resize", () => match && $("card").open && drawCard());

// Rebuild every text of an open match. Time, camera, selection and filters stay.
function relabel() {
  if (!match) return;
  const contact = selectedContact,
    advanced = $("advanced")?.open,
    panel = $("projectiles"),
    raw = panel && [panel.querySelector("input").checked, panel.querySelector("select").value],
    scroll = ["events", "zones"].map((id) => [id, $(id).scrollTop]);
  setupZones();
  $("advanced").open = !!advanced;
  if (raw) $("projectiles").restore(...raw);
  setupOverview();
  placeMoments();
  list();
  selectedContact = contact;
  detailKey = null;
  rosterTick = squadTick = -1;
  $("tracePath").trace = undefined;
  paint();
  if ($("card").open) drawCard();
  for (const [id, top] of scroll) $(id).scrollTop = top;
}
const savedLanguage = {
  // Storage can be blocked, for example in a private window.
  get() {
    try {
      return localStorage.getItem("open-replay-language");
    } catch {
      return null;
    }
  },
  set(code) {
    try {
      localStorage.setItem("open-replay-language", code);
    } catch {}
  },
};
function useLanguage(code) {
  setLanguage(code);
  translatePage();
  if (statusNow[1]) status(...statusNow);
  $("language").value = code;
  relabel();
}
for (const code of languages())
  $("language").add(new Option(globalThis.replayLanguages[code]._name, code));
$("language").onchange = (e) => {
  savedLanguage.set(e.target.value);
  // Drop ?lang= so that a reload keeps this choice.
  try {
    history.replaceState(null, "", location.pathname);
  } catch {}
  useLanguage(e.target.value);
};
$("legendPanel").open = matchMedia("(min-width: 1400px) and (min-height: 850px)").matches;
useLanguage(
  pickLanguage(new URLSearchParams(location.search).get("lang"), savedLanguage.get(), navigator.languages),
);
