// Open Replay • offline Squad replay adapter. All times in ms, positions in cm.
function decodeReplay(buffer, progress = () => {}) {
  const bytes = new Uint8Array(buffer),
    view = new DataView(buffer),
    ascii = new TextDecoder(),
    wide = new TextDecoder("utf-16le");
  // A recording from a version nobody has checked may fail because its format changed.
  let untested = false;
  function check(ok, msg = "error.damaged") {
    if (!ok) throw Error(untested && !/Large|Limit/.test(msg) ? "error.version" : msg);
  }
  const u = (i) => view.getUint32(i, true);
  check(
    bytes.length >= 64 && u(0) === 0x1ca2e27f && u(4) === 7,
    "error.container",
  );
  const duration = u(32);
  let start = 36;
  while (
    start < Math.min(65536, bytes.length - 20) &&
    (u(start + 8) !== 0x2cf5a13d || ![0, 0xffffffff].includes(u(start)))
  )
    start++;
  check(
    start < Math.min(65536, bytes.length - 20) &&
      u(start + 12) === 19 &&
      u(start + 16) === 3,
  );
  const headerEnd = start + 8 + u(start + 4);
  check(headerEnd <= 65536 && headerEnd <= bytes.length);
  const hdr = new TextDecoder("latin1").decode(bytes.subarray(0, headerEnd));
  const release = hdr.match(/\/\/Squad\/v(\d+\.\d+\.\d+)(?:_(Hotfix\d+))?/),
    layer = hdr.match(/\/[\w./-]+\/Maps\/[\w./-]+/);
  check(release, "error.version");
  const version = release.slice(1).filter(Boolean).join(" ");
  untested = !["10.6.0", "10.7.1"].includes(release[1]);
  check(
    layer && layer.index + layer[0].length + 9 <= headerEnd,
    "error.mapInfo",
  );
  const layout = u(layer.index + layer[0].length + 5);
  check(layout === 0 || layout === 2, "error.levelLayout");
  // Bit positions are 32-bit numbers, so they count from the block and not from the file:
  // counted from the file they would overflow at 512 MiB.
  let p = 0,
    block = bytes,
    blockStart = 0,
    limit = 0,
    ms = 0,
    packets = 0,
    samples = 0;
  const names = new Map(),
    paths = new Map(),
    schemas = new Map(),
    channels = new Map(),
    actors = new Map(),
    parts = new Map(),
    teams = new Map(),
    tickets = [],
    events = [],
    downed = [],
    totals = new Map(),
    outcome = {},
    cacheSizes = new Map();
  const stateTeams = new Map(),
    votes = new Map(),
    endMarker = new DataView(new ArrayBuffer(4));
  function packed() {
    let z = 0;
    for (let i = 0; i < 35; i += 7) {
      check(p < limit);
      const b = bytes[p++];
      z += (b >> 1) * 2 ** i;
      if (!(b & 1)) return z;
    }
    check(false);
  }
  function string() {
    let n = view.getInt32(p, true);
    p += 4;
    const stop = p + (n < 0 ? -2 * n : n);
    check(stop <= limit && stop - p < 1048576);
    const v = (n < 0 ? wide : ascii).decode(bytes.subarray(p, stop));
    p = stop;
    return v.replace(/\0$/, "");
  }
  function guid(depth = 0) {
    check(depth < 64);
    const id = packed();
    if (!id) return;
    const f = bytes[p++];
    if (f & 1) {
      guid(depth + 1);
      names.set(id, string().replace(/^Default__/, ""));
      if (f & 4) p += 4;
    }
  }
  class Bits {
    constructor(data, pos, end) {
      this.data = data;
      this.pos = pos;
      this.end = end;
    }
    read(n) {
      check(n <= 32 && this.pos + n <= this.end);
      let z = 0,
        k = 0;
      while (n) {
        const r = this.pos & 7,
          m = Math.min(n, 8 - r);
        z |= ((this.data[this.pos >>> 3] >>> r) & ((1 << m) - 1)) << k;
        k += m;
        this.pos += m;
        n -= m;
      }
      return z >>> 0;
    }
    pk() {
      let v = 0;
      for (let i = 0; i < 35; i += 7) {
        const b = this.read(8);
        v += (b >> 1) * 2 ** i;
        if (!(b & 1)) return v;
      }
      check(false);
    }
    skip(n) {
      this.pos += n;
      check(this.pos <= this.end);
    }
  }
  // Thrown items, drones and command aircraft. Extra detail: one that cannot be read is
  // counted and left out, the match still opens.
  const looseKind = (name) =>
    /^BP_Proj_/.test(name) ? "thrown" : /^BP_FlyingDrone_/.test(name) ? "drone" : /^BP_CommandActor_UAV_/.test(name) ? "uav" : null;
  let looseErrors = 0;
  function loose(a, key, b, size) {
    const item = (a.loose ??= { id: a.id, name: a.name, kind: looseKind(a.name), start: ms, points: [] }),
      number = () => real(b);
    if (key === "ReplicatedMovement")
      try {
        // Drones send hundredths of a centimetre, the other two whole centimetres.
        move(item, b, item.kind === "drone" ? 1 : 100);
      } catch {
        looseErrors++;
      }
    if (item.kind === "drone" && key === "Dead" && size === 1 && b.read(1)) item.dead ??= ms;
    if (item.kind === "thrown" && (key === "G" || key === "B") && size === 32) (item.tint ??= {})[key] = number();
    if (item.kind === "uav") {
      if (key === "Distance" && size === 32) {
        const radius = number();
        if (radius >= 1000 && radius <= 1000000) item.radius = radius;
      }
      if (key === "Current Rotation" && size === 64) {
        const low = b.read(32),
          view = new DataView(new ArrayBuffer(8));
        view.setUint32(0, low, true);
        view.setUint32(4, b.read(32), true);
        const angle = view.getFloat64(0, true);
        if (Number.isFinite(angle)) (item.turn ??= []).push(ms, angle);
      }
      if (key === "Scaled In" && size === 1 && b.read(1)) item.arrived ??= ms;
    }
  }
  function move(a, b, scale = 1) {
    const flag = b.read(4),
      n = b.read(6);
    check(n > 0 && n <= 31 && b.read(1) === 1, "error.position");
    const sign = 2 ** (n - 1),
      coord = () => (((b.read(n) ^ sign) - sign) / 100) * scale;
    const x = coord(),
      y = coord(),
      z = coord();
    const angle = () => (b.read(1) ? (b.read(8) * 360) / 256 : 0);
    const pitch = angle(),
      yaw = angle(), roll = angle();
    if (a.vehicle) (a.roll ??= []).push(roll);
    for (let j = 0; j < (flag & 2 ? 2 : 1); j++) {
      const w = b.read(6);
      check(w > 0 && w <= 31);
      b.skip(1 + 3 * w);
    }
    check(b.pos + 1 === b.end, "error.movement");
    if (a.kind) check(a.points.length < 600000);
    else check(++samples <= 5000000, "error.tooLarge");
    a.points.push(ms, x, y, z, yaw, pitch);
  }
  // Optional HitInfo fields have multiple serialized tails. Never reuse a previous bone.
  let skippedHitInfo = 0;
  function contact(b) {
    const flags = b.read(8);
    b.skip(32);
    function vector() {
      const n = b.read(6);
      if (!n || n > 31 || !b.read(1)) throw Error("vector");
      const sign = 2 ** (n - 1),
        component = () => (b.read(n) ^ sign) - sign;
      return [component(), component(), component()];
    }
    const pos = vector();
    b.skip(48);
    const hit = flags & 4 ? pos : vector();
    if (!(flags & 8)) b.skip(48);
    const origin = vector();
    vector();
    let bone;
    if (b.end - b.pos >= 129) {
      b.skip(97);
      const n = b.read(32);
      if (n > 1 && n <= 80 && [32, 40].includes(b.end - b.pos - 8 * n)) {
        let text = "";
        for (let i = 0; i < n; i++) text += String.fromCharCode(b.read(8));
        if (/^Bip01[\w_]*\0$/.test(text)) bone = text.slice(0, -1);
      }
    }
    return { hit, origin, bone };
  }
  function real(b) {
    endMarker.setUint32(0, b.read(32), true);
    return endMarker.getFloat32(0, true);
  }
  function history(a, k, v) {
    (a[k] ??= []).push(ms, v);
  }
  // Same, but only when the value differs from the last one.
  function change(a, k, v) {
    if (a[k]?.at(-1) !== v) history(a, k, v);
  }
  const degrees = (n) => (n * 360) / 65536;
  // Rounds left in every magazine a weapon has. The first one is in the weapon. An update
  // names only the magazines that changed.
  function magazines(a, b) {
    const total = b.pk(),
      left = (a.magazines ??= []);
    check(total <= 200);
    left.length = Math.min(left.length, total);
    for (let i = b.pk(); i; i = b.pk()) {
      check(i <= total);
      for (let h = b.pk(); h; h = b.pk()) {
        const size = b.pk(),
          end = b.pos + size;
        check(end <= b.end);
        if (schemas.get(a.name).get(h) === "RemainingRounds" && size === 32) left[i - 1] = b.read(32);
        b.pos = end;
      }
    }
    const loaded = left[0] ?? 0,
      spare = left.slice(1).reduce((n, x) => n + (x || 0), 0),
      list = (a.rounds ??= []);
    if (list.at(-2) !== loaded || list.at(-1) !== spare) list.push(ms, loaded, spare);
  }
  // The game writes some moments in seconds of its own clock.
  let clock = null;
  const moment = (seconds) => (clock && seconds > 0 ? Math.round(ms + (seconds - clock[1]) * 1000 - (ms - clock[0])) : 0);
  const serverRate = [];
  function extras(a, key, b, size) {
    const start = b.pos;
    if (a.side) {
      if (key === "RemoteViewPitch16" && size === 16) {
        const angle = degrees(b.read(16)),
          value = Math.round((angle > 180 ? angle - 360 : angle) * 10) / 10,
          list = (a.look ??= []);
        if (!list.length || Math.abs(list.at(-1) - value) >= 1) list.push(ms, value);
      } else if ((key === "bIsCrouched" || key === "bIsProne") && size === 1) {
        a[key] = b.read(1);
        change(a, "stance", a.bIsProne ? 2 : a.bIsCrouched ? 1 : 0);
      } else if (key === "LeaningDirection" && size === 8) change(a, "lean", b.read(8));
      else if (key === "bIsPlayingVoipHandAnim" && size === 1) change(a, "radio", b.read(1));
    } else if (key === "CompressedPing" && size === 8) change(a, "ping", b.read(8) * 4);
    else if (key === "NumFullyBuiltDeployables" && size === 32) change(a, "built", b.read(32));
    else if (key === "ServerTickRate" && size === 32) {
      const rate = real(b);
      if (Number.isFinite(rate)) serverRate.push(ms, rate);
    } else if (key === "Magazines") magazines(a, b);
    else if (key === "ItemCount" && size === 32) change(a, "count", b.read(32));
    else if (key === "bReloading" && size === 1) change(a, "reload", b.read(1));
    else if (key === "bAimingDownSights" && size === 1) change(a, "sights", b.read(1));
    else if (key === "ReplicatedWorldTimeSecondsDouble" && size === 64) {
      const raw = new DataView(new ArrayBuffer(8));
      raw.setUint32(0, b.read(32), true);
      raw.setUint32(4, b.read(32), true);
      clock = [ms, raw.getFloat64(0, true)];
    } else if (spawnPoint.test(a.name)) {
      if (key === "WaveSpawnStartTime" && size === 32) a.wave ??= moment(real(b)) || undefined;
      if (key === "ActivatedTimeStamp" && size === 32) a.ready = moment(real(b));
      if (key === "bSieged" && size === 1) change(a, "sieges", (a.sieged = b.read(1)));
      if (key === "bSpawningEnabled" && size === 1) a.disabled = !b.read(1);
    }
    b.pos = start;
  }
  const spawnPoint = /^BP_(ForwardBaseSpawn|SquadRallyPoint)_C$/;
  // Small parts of an actor: the weapon in hand, the aim of a gun and the load of a vehicle.
  const partFields = [
    [/TurretMovement$/, "SQTurretMovementComponent"],
    [/^Inventory$/, "SQPawnInventoryComponent"],
    [/^SQVehicleResourceWeaponInventory$/, "SQVehicleResourceWeaponInventoryComponent"],
  ];
  const partSchema = new Map(),
    partErrors = { invalid: 0 };
  function smallParts(a, stream) {
    const b = new Bits(stream.data, stream.pos, stream.end);
    while (b.pos + 2 <= b.end) {
      const rep = b.read(1);
      let sub = 0;
      if (!b.read(1)) {
        sub = b.pk();
        if (!sub) return;
        if (!b.read(1)) {
          if (b.read(1)) return;
          b.pk();
          if (!b.read(1)) b.pk();
        }
      }
      const length = b.pk(),
        stop = b.pos + length;
      check(stop <= b.end);
      if (sub && rep && length) {
        let type = partSchema.get(sub);
        if (type === undefined && names.has(sub)) {
          type = partFields.find(([pattern]) => pattern.test(names.get(sub)))?.[1] ?? null;
          partSchema.set(sub, type);
        }
        const schema = type && schemas.get(type);
        if (schema) smallPart(a, schema, new Bits(b.data, b.pos + 1, stop));
      }
      b.pos = stop;
    }
  }
  function smallPart(a, schema, q) {
    const stop = q.end;
    while (q.pos < stop) {
      const h = q.pk();
      if (!h) break;
      const size = q.pk(),
        end = q.pos + size,
        key = schema.get(h);
      check(end <= stop);
      if (key === "RotationReplicatedMovement") {
        const angle = () => (q.read(1) ? degrees(q.read(16)) : 0);
        const pitch = angle(),
          yaw = angle(),
          list = (a.aim ??= []),
          near = (x, y) => Math.abs(((x - y + 540) % 360) - 180) < 0.2;
        if (!list.length || !near(list.at(-2), yaw) || !near(list.at(-1), pitch)) {
          // A gun that stood still turns from now on, not since the last message.
          if (a.aimed > list.at(-3) + 250) list.push(a.aimed, list.at(-2), list.at(-1));
          list.push(ms, yaw, pitch);
        }
        a.aimed = ms;
      } else if (key === "PendingWeapon" && a.side) change(a, "hand", q.pk());
      else if (key === "CurrentConstructionAmount" && size === 32) change(a, "cargoBuild", q.read(32));
      else if (key === "CurrentAmmoAmount" && size === 32) change(a, "cargoAmmo", q.read(32));
      else if (key === "TotalSharedResourceAmount" && size === 32) a.cargoLimit = q.read(32);
      q.pos = end;
    }
  }
  // An Unreal string that fills the whole field, without control and direction marks.
  function text(b, size) {
    if (size < 32 || size > 4128) return;
    const n = b.read(32) | 0,
      len = n < 0 ? -n * 2 : n;
    if (!len || len * 8 !== size - 32) return;
    const raw = new Uint8Array(len);
    for (let j = 0; j < len; j++) raw[j] = b.read(8);
    return (n < 0 ? wide : ascii).decode(raw).replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, "").slice(0, 64);
  }
  function properties(a, b) {
    if (b.end - b.pos < 2 || b.read(2) !== 3) return;
    const len = b.pk(),
      stop = b.pos + len;
    check(stop <= b.end);
    if (!len) return;
    b.end = stop;
    b.skip(1);
    const schema = schemas.get(a.name);
    if (!schema) return;
    if (!a.side && !a.vehicle && schema.vehicle) a.vehicle = true;
    let wound,
      stamp = false,
      info,
      center;
    while (b.pos < stop) {
      const h = b.pk();
      if (!h) break;
      check(
        events.length <= 50000 && tickets.length <= 200000,
        "error.eventLimit",
      );
      const size = b.pk(),
        end = b.pos + size;
      check(end <= stop);
      b.end = end;
      const key = schema.get(h);
      if (key === "ReplicatedMovement" && (a.side || a.vehicle)) move(a, b);
      else if (looseKind(a.name)) {
        const from = b.pos;
        loose(a, key, b, size);
        b.pos = from;
      }
      extras(a, key, b, size);
      if (a.placement) structure(a.placement, key, b, size);
      if (key === "ClaimedBySquad") history(a, "claim", b.pk());
      if (key === "bIsEngineActive" && size === 1) history(a, "engine", b.read(1));
      if (a.name === "SQSquadState" && key === 253 && size === 32)
        squadNumbers.set(a.id, b.read(32));
      if (key === "ParentSeatComponent") history(a, "mount", b.pk());
      if (key === "Owner" || key === "Instigator")
        history(a, key === "Owner" ? "holder" : "user", b.pk());
      if (key === "TeamState" && a.name === "SQPlayerState")
        stateTeams.set(a.id, b.pk());
      if (key === "PlayerState" && a.side) {
        const id = b.pk(),
          team = stateTeams.get(id);
        if (id) a.player = id;
        history(a, "bindings", id);
        if (team) {
          const k = a.side + ":" + team;
          votes.set(k, (votes.get(k) || 0) + 1);
        }
      }
      if (key === "Tickets" && a.name === "SQTeamState" && size === 32)
        tickets.push([ms, a.id, b.read(32)]);
      if (a.name === "SQSquadState" && key === "TeamId" && size <= 32)
        teamIds.set(a.id, b.read(size));
      if (a.name === "SQSquadState") {
        a.since ??= ms;
        if (key === "SquadCreatorName") a.founder = text(b, size);
        if (key === "bIsLocked" && size === 1) history(a, "locked", b.read(1));
        if (key === "bIsCommandSquad" && size === 1) history(a, "command", b.read(1));
      }
      if (a.name === "SQCommanderState" && key === "CurrentCommander") history(a, "commander", b.pk());
      if (a.name === "SQSquadState" && key === "LeaderState")
        history(a, "leader", b.pk());
      if (a.name === "SQPlayerState") {
        if (key === "CurrentPawn") history(a, "pawn", b.pk());
        if (key === "CurrentSeat") history(a, "seat", b.pk());
        if (
          key === "CurrentRoleId" &&
          size >= 33 &&
          size < 2048 &&
          !b.read(1)
        ) {
          const n = b.read(32) | 0,
            len = n < 0 ? -2 * n : n;
          if (len > 0 && b.pos + 8 * len <= end) {
            const bytes = new Uint8Array(len);
            for (let j = 0; j < len; j++) bytes[j] = b.read(8);
            const kit = (n < 0 ? wide : ascii)
              .decode(bytes)
              .replace(/[\x00-\x1f]/g, "");
            if (kit) history(a, "kit", kit);
          }
        }
        if (key === "SquadState") history(a, "squad", b.pk());
        if (key === "Score" && size === 32) {
          const n = real(b);
          if (Number.isFinite(n)) history(a, "score", n);
        }
        if (key === "PlayerNamePrivate") a.alias = text(b, size) ?? a.alias;
      }
      if (a.name === "SQTeamState" && teamCounters[key] && size === 32) {
        if (!totals.has(a.id)) totals.set(a.id, {});
        totals.get(a.id)[teamCounters[key]] = /^Num/.test(key) ? b.read(32) | 0 : real(b);
      }
      if (/GameState/.test(a.name)) {
        if (key === "WinningTeam") {
          outcome.team = b.pk();
          if (outcome.team) outcome.ms = ms;
        }
        if (key === "WinningTeamTickets" && size === 32) {
          outcome.tickets = b.read(32) | 0;
          outcome.ms = ms;
        }
      }
      if ((a.side || a.vehicle) && key === "Health" && size === 32) {
        const hp = real(b);
        if (Number.isFinite(hp)) history(a, "hp", hp);
      }
      if (a.side) {
        if (key === "ActualDamage" && size === 32) a.damage = real(b);
        if (key === "ServerTimestamp" && size === 32) stamp = true;
        if (key === "PawnInstigator") a.instigator = b.pk();
        if (key === "DamageCauser") a.causer = b.pk();
        if (key === "HitInfo") {
          try {
            info = contact(b);
          } catch {
            skippedHitInfo++;
          }
        }
        if (key === "DamageEventClassID" && size <= 32)
          a.damageKind = b.read(size);
        if (
          key === "Origin" &&
          h === 72 &&
          a.damageKind === 1000 &&
          size === 192
        ) {
          const raw = new DataView(new ArrayBuffer(24));
          for (let j = 0; j < 6; j++) raw.setUint32(j * 4, b.read(32), true);
          const xyz = [0, 8, 16].map((k) => raw.getFloat64(k, true));
          if (xyz.every(Number.isFinite)) center = xyz;
        }
        if (size === 1 && key === "bIsWounded") {
          const down = b.read(1);
          history(a, "wounds", down);
          if (down) {
            events.push((wound = [ms, a.id, "down"]));
            downed.push({ event: wound });
          }
        }
        if (size === 1 && key === "bKilled" && b.read(1) && !a.dead) {
          a.dead = ms;
          events.push([ms, a.id, "dead"]);
        }
      }
      if (a.vehicle && size === 1 && key === "bHasBeenDestroyed" && b.read(1))
        events.push([ms, a.id, "lost"]);
      b.end = stop;
      b.pos = end;
    }
    if (stamp && a.damage > 0 && Number.isFinite(a.damage)) {
      const hit = {
        ...info,
        center,
        // Falls and similar damage name the victim's own body as the causer.
        source: a.causer === a.id ? a.id : a.instigator || 0,
        weapon: a.causer || 0,
        causer: actors.get(a.causer)?.name,
      };
      events.push([ms, a.id, "hit", a.damage, hit]);
      // Only damage inside this same actor update may explain the wound flag.
      if (wound) {
        wound.push(undefined, {
          source: hit.source,
          causer: hit.causer,
          bone: hit.bone,
          area: !!center,
        });
        downed.at(-1).hit = hit;
      }
      if (!hit.source && hit.weapon) unsourced.push([ms, hit, wound?.[4]]);
    }
  }
  // The game's own scoreboard. A 32 bit mask names the changed counters, low bit
  // first. Bits 5 and 12 have no confirmed meaning, so they stay unnamed. Higher
  // bits carry squad and tag texts that are not read here.
  const teamCounters = {
      NumKills: "kills",
      NumVehicleKills: "vehicles",
      NumDeaths: "deaths",
      NumWoundeds: "wounds",
      NumTeamkills: "teamkills",
      HealPoints: "heal",
      RevivedPoints: "revives",
      TeamWorkScore: "teamwork",
      ObjectiveScore: "objective",
    },
    counters = [
      null,
      "kills",
      "vehicles",
      "deaths",
      "wounds",
      null,
      "teamkills",
      "heal",
      "revives",
      "teamwork",
      "objective",
      "combat",
    ],
    scoreErrors = { invalid: 0, rows: 0 };
  function tally(a, q) {
    q.skip(1);
    const mask = q.read(32),
      row = { ...a.tally?.at(-1) };
    let named = false;
    for (let i = 0; i < 12; i++) {
      if (!((mask >>> i) & 1)) continue;
      const n = i < 7 ? q.read(32) | 0 : real(q);
      check(Number.isFinite(n));
      if (!counters[i]) continue;
      row[counters[i]] = n;
      named = true;
    }
    scoreErrors.rows++;
    if (named) history(a, "tally", row);
  }
  // Marks that squad and fireteam leaders set on the map. The game keeps one list for both
  // teams. A mark never changes, it is added and later removed by its number in the list.
  const marks = [],
    openMarks = new Map(),
    markErrors = { invalid: 0 };
  function vectorField(q) {
    const w = q.read(6);
    check(w > 0 && w <= 31);
    q.read(1);
    const sign = 2 ** (w - 1);
    return [0, 1, 2].map(() => (q.read(w) ^ sign) - sign);
  }
  function markList(b, stop) {
    const cache = schemas.get("SQMapMarkerManagerComponent_ClassNetCache"),
      schema = schemas.get("SQMapMarkerManagerComponent"),
      max = Math.max(cacheSizes.get("SQMapMarkerManagerComponent_ClassNetCache") || 0, 2);
    if (!cache || !schema) return;
    while (b.pos < stop) {
      let field = 0;
      for (let m = 1; field + m < max; m *= 2) if (b.read(1)) field |= m;
      const size = b.pk(),
        end = b.pos + size;
      check(end <= stop);
      if (cache.get(field + 1) === "MarkerArray") {
        const q = new Bits(b.data, b.pos, end),
          gone = [],
          fresh = [];
        q.skip(65); // delta flag and two list versions
        const removed = q.read(32),
          added = q.read(32);
        check(removed <= 2000 && added <= 2000 && marks.length + added <= 100000);
        for (let i = 0; i < removed; i++) gone.push(q.read(32));
        for (let i = 0; i < added; i++) {
          const mark = { key: q.read(32), start: ms };
          for (let h; (h = q.pk()); ) {
            const n = q.pk(),
              next = q.pos + n,
              label = schema.get(h);
            check(next <= end);
            const f = new Bits(q.data, q.pos, next);
            if (label === "SquadId" && n === 32) mark.number = f.read(32) | 0;
            if (label === "TeamId" && n <= 8) mark.team = f.read(n);
            if (label === "FireTeamId" && n === 32) mark.fireteam = f.read(32) | 0;
            if (label === "LocationVector") [mark.x, mark.y, mark.z] = vectorField(f);
            if (label === "DistanceRotationVector") {
              const v = vectorField(f);
              if (v.some(Boolean)) mark.aim = v;
            }
            if (label === "MapMarkerDataAsset") mark.asset = f.pk();
            q.pos = next;
          }
          fresh.push(mark);
        }
        check(q.pos === end);
        for (const key of gone) {
          const mark = openMarks.get(key);
          if (mark) mark.end = ms;
          openMarks.delete(key);
        }
        for (const mark of fresh) {
          const old = openMarks.get(mark.key);
          if (old) old.end = ms;
          openMarks.set(mark.key, mark);
          if (mark.team) marks.push(mark);
        }
      }
      b.pos = end;
    }
  }
  function markBlocks(stream) {
    const b = new Bits(stream.data, stream.pos, stream.end);
    while (b.pos + 2 <= b.end) {
      const rep = b.read(1);
      let sub = 0;
      if (!b.read(1)) {
        sub = b.pk();
        if (!sub) return;
        if (!b.read(1)) {
          if (b.read(1)) return;
          b.pk();
          if (!b.read(1)) b.pk();
        }
      }
      const length = b.pk(),
        stop = b.pos + length;
      check(stop <= b.end);
      if (!rep && length && names.get(sub) === "MapMarkerManagerComponent") markList(b, stop);
      b.pos = stop;
    }
  }
  function scoreboard(a, bunch) {
    const q = new Bits(bunch.data, bunch.pos, bunch.end);
    if (q.end - q.pos < 2) return;
    const rep = q.read(1);
    if (!q.read(1)) return;
    try {
      const length = q.pk(),
        stop = q.pos + length;
      check(stop <= q.end);
      if (rep && length) {
        q.skip(1);
        while (q.pos < stop && q.pk()) q.skip(q.pk());
      }
      const cache = a.name + "_ClassNetCache",
        schema = schemas.get(cache),
        max = Math.max(cacheSizes.get(cache) || 0, 2);
      while (schema && q.pos < stop) {
        let field = 0;
        for (let m = 1; field + m < max; m *= 2) if (q.read(1)) field |= m;
        const size = q.pk(),
          end = q.pos + size;
        check(end <= stop);
        if (schema.get(field + 1) === "PlayerStateData")
          tally(a, new Bits(q.data, q.pos, end));
        q.pos = end;
      }
    } catch {
      scoreErrors.invalid++;
    }
  }
  // Radios, HABs, ammo crates, emplacements and rally points keep their own state.
  const squadNumbers = new Map(),
    structureNumbers = {
      Health: "health",
      Ammo: "ammo",
      ConstructionPoints: "points",
      ActivatedTime: "timer",
    },
    structureFlags = {
      BuildState: "build",
      bIsBleeding: "bleeding",
      bSieged: "sieged",
      bIsSpawningEnabled: "spawning",
    };
  function structure(o, key, b, size) {
    const start = b.pos;
    let name = structureNumbers[key];
    if (name && size === 32) {
      const n = real(b);
      if (Number.isFinite(n)) history(o, name, n);
    }
    name = structureFlags[key];
    if (name && size <= 8) history(o, name, b.read(size));
    if (key === "OwningFob") o.fob = b.pk() || o.fob;
    if (key === "MySpawnPoint") {
      const id = b.pk();
      // A HAB that is rebuilt gets a new spawn point.
      if (id) {
        o.spawn ??= ms;
        (o.spawnIds ??= new Set()).add(id);
      }
    }
    if (key === "PlacedBy") o.controller = b.pk();
    if (key === "Instigator") o.placer ||= b.pk();
    if (key === "SquadState") o.squad = b.pk();
    b.pos = start;
  }
  // Keep uint64 IDs lossless across JSON and worker boundaries.
  function reference(q) {
    const lo = q.read(32), hi = q.read(32);
    return ((BigInt(hi) << 32n) + BigInt(lo)).toString();
  }
  function impactFields(q) {
    const flags = q.read(8);
    check(flags & 1);
    q.skip(32);
    function point() {
      const n = q.read(6);
      check(n > 0 && n <= 31 && q.read(1));
      const sign = 2 ** (n - 1);
      return [0,1,2].map(() => (q.read(n) ^ sign) - sign);
    }
    function normal() {
      const v = [0,1,2].map(() => (q.read(16) - 32768) / 32767);
      check(Math.abs(Math.hypot(...v) - 1) < 0.001);
      return v;
    }
    const location = point(), axis = normal();
    const rawHit = flags & 4 ? location : point();
    const surfaceNormal = flags & 8 ? axis : normal();
    const traceStart = point(), traceEnd = point();
    if (!(flags & 16)) q.skip(32);
    const material = q.pk(), target = q.pk(), item = q.read(32);
    return { flags, rawHit, surfaceNormal, traceStart, traceEnd, material, target,
      item: item === 0xffffffff ? null : item, tailBits: q.end - q.pos };
  }
  function readImpact(q, a) {
    const row = { ms, state: a.id };
    q.skip(1);
    while (q.pos < q.end) {
      const h = q.pk();
      if (!h) break;
      const n = q.pk(), end = q.pos + n;
      check(end <= q.end);
      if (h === 1) {
        check(n === 64 && !row.ref);
        row.ref = reference(q);
      }
      if (h === 3) {
        try {
          Object.assign(row, impactFields(new Bits(q.data, q.pos, end)));
        } catch {
          fireErrors.partialImpact++;
        }
      }
      q.pos = end;
    }
    check(row.ref && q.pos === q.end);
    contacts.push(row);
  }
  function effectPoint(q, maxWidth = 21) {
    const w = q.read(6);
    check(w && w <= maxWidth && q.read(1));
    const sign = 2 ** (w - 1);
    return [0,1,2].map(() => (q.read(w) ^ sign) - sign);
  }
  function parseEffect(q) {
    const position = effectPoint(q);
    const normal = [0,1,2].map(() => (q.read(16) - 32768) / 32767);
    check(Math.abs(Math.hypot(...normal) - 1) < 0.001);
    const start = effectPoint(q), end = effectPoint(q);
    const material = q.pk(), target = q.pk(), component = q.pk();
    let bone;
    if (q.read(1)) check(q.read(8) === 0);
    else {
      const n = q.read(32);
      check(n > 0 && n <= 96 && q.end - q.pos === n * 8 + 32);
      bone = "";
      for (let j = 1; j < n; j++) {
        const c = q.read(8);
        check(c >= 32 && c < 127);
        bone += String.fromCharCode(c);
      }
      check(!q.read(8));
      q.skip(32);
    }
    check(q.pos === q.end);
    const dist = p => Math.hypot(...p.map((v,i) => v - start[i]));
    check(dist(position) <= dist(end) + 4);
    return {position, normal, start, end, material, target, component, bone};
  }
  function effectContact(q) {
    const base = q.pos;
    const extra = q.read(2) & 2;
    if (extra) {
      // Secondary point and normal use 1/10 scale. Preserve primary-only fallback.
      try {
        const part = new Bits(q.data,base+3,q.end);
        const vector = () => effectPoint(part,23).map(x => x / 10);
        const secondary = vector(), secondaryNormal = vector();
        check(!secondary.some(Boolean) || Math.abs(Math.hypot(...secondaryNormal)-1)<=0.100001);
        let name = "";
        if (part.read(1)) check(part.read(8) === 0);
        else {
          const n = part.read(32);
          check(n > 1 && n <= 96);
          for (let i=1;i<n;i++) {
            const code = part.read(8);
            check(code >= 32 && code < 127);
            name += String.fromCharCode(code);
          }
          check(!part.read(8) && !part.read(32));
        }
        check([60,61,63].includes(part.read(6)));
        const primary = parseEffect(part);
        return {...primary, secondary, secondaryNormal, secondaryBone:name};
      } catch { /* A valid primary can still be decoded independently. */ }
    }


    let result;
    for (let i = extra ? 38 : 9; i < (extra ? Math.min(q.end - base - 180, 512) : 10); i++) {
      q.pos = base + i - 9;
      const header = q.read(9);
      if (extra && ![0x1e8, 0x1e0, 0x1f8].includes(header)) continue;
      let parsed;
      try { parsed = parseEffect(q); } catch { continue; }
      if (result) return null;
      result = parsed;
    }
    return result || null;
  }
  let nestedTotal = 0;
  function effectList(q) {
    const count = q.pk(), list = [];
    check(count > 0 && count < 128);
    for (let i = 1; i <= count; i++) {
      check(q.pk() === i && q.pk() === 2);
      const n = q.pk(), end = q.pos + n;
      check(n >= 9 && end <= q.end && ++nestedTotal <= 500000);
      list.push(effectContact(new Bits(q.data, q.pos, end)));
      q.pos = end;
      check(q.pk() === 0);
    }
    check(q.pk() === 0 && q.pos === q.end);
    return list;
  }

  const contacts = [];

  const shots = [], fireErrors = { invalid: 0, partialImpact: 0, unknownBatch: 0 };
  const fireNames = new Set([
    "MulticastFireProjectile",
    "MulticastFireProjectileWithId",
    "MulticastFireMultipleProjectileEffects",
  ]);
  function fire(a, b) {
    const schema = schemas.get(a.name + "_ClassNetCache");
    if (!schema || b.end - b.pos < 14) return;
    const q = new Bits(b.data, b.pos, b.end);
    if (q.read(2) !== 2) return;
    check(contacts.length < 100000);
    try {
      const length = q.pk();
      if (length < 12 || q.pos + length > q.end) return;
      q.end = q.pos + length;
      const rpc = schema.get(q.read(4) + 1);
      const impact = a.name === "SQPlayerState" && rpc === "MulticastOnImpact";
      if (!impact && !fireNames.has(rpc)) return;
      const size = q.pk();
      check(size === q.end - q.pos);
      if (impact) {
        readImpact(q, a);
        return;
      }
      const batch = rpc === "MulticastFireMultipleProjectileEffects";
      const shot = { ms, weapon: a.id, name: a.name, rpc, batch };
      q.skip(1);
      while (q.pos < q.end) {
        const h = q.pk();
        if (!h) break;
        const n = q.pk(), end = q.pos + n;
        check(end <= q.end);
        if (batch && h === 1) {
          try {
            shot.effects = effectList(new Bits(q.data, q.pos, end));
          } catch {
            fireErrors.unknownBatch++;
          }
        }
        if (batch && h === 6 && n >= 10) {
          const w = q.read(6);
          if (w && w <= 30 && n === 7 + 3 * w && q.read(1)) {
            const sign = 2 ** (w - 1);
            shot.origin = [0,1,2].map(() => ((q.read(w) ^ sign) - sign) / 10);
          }
        }
        if (!batch && h === 1 && n === 192) {
          const raw = new DataView(new ArrayBuffer(24));
          for (let i = 0; i < 6; i++) raw.setUint32(i * 4, q.read(32), true);
          shot.origin = [0,8,16].map(i => raw.getFloat64(i,true));
        }
        if (h === (batch ? 7 : 2) && n === 48) {
          const dir = [0,1,2].map(() => (q.read(16) - 32768) / 32767);
          if (Math.abs(Math.hypot(...dir) - 1) < 0.0005) shot.direction = dir;
        }
        if (!batch && h === 3 && n === 64) {
          shot.ref = reference(q);
        }
        q.pos = end;
      }
      check(q.pos === q.end);
      if (shot.origin && !shot.origin.every(x => Math.abs(x) < 1000000))
        delete shot.origin;
      shots.push(shot);
    } catch {
      fireErrors.invalid++;
    }
    check(shots.length <= 500000, "error.shotLimit");
  }

  const objects = [],
    seats = new Map(),
    rides = [],
    unsourced = [],
    seatErrors = { invalid: 0, partial: 0, overlap: 0 };
  const teamIds = new Map(),
    objectiveErrors = { invalid: 0 },
    objectives = new Map(),
    flightIds = new Set();
  function flight(a, q) {
    const xyz = [];
    for (let i = 0; i < 3; i++) {
      const width = q.read(6);
      check(
        width > 0 && width <= 31 && q.read(1) === 1,
        "error.flightVector",
      );
      const sign = 2 ** (width - 1);
      for (let j = 0; j < 3; j++)
        xyz.push(((q.read(width) ^ sign) - sign) / 100);
    }
    const angle = () => (q.read(1) ? (q.read(16) * 360) / 65536 : 0);
    const pitch = angle(),
      yaw = angle(),
      roll = angle(),
      stamp = real(q);
    check(
      Number.isFinite(stamp) && q.pos === q.end,
      "error.flightMessage",
    );
    check(++samples <= 5000000);
    a.air = true;
    a.vehicle = true;
    a.points.push(ms, xyz[0], xyz[1], xyz[2], yaw, pitch);
    (a.flight ??= []).push(stamp, roll, ...xyz.slice(3, 6));
  }
  const zoneSchemas = {
    SQCaptureZone: "SQCaptureZoneComponent",
    SQCaptureZoneInvasion: "SQCaptureZoneInvasionComponent",
  };
  function extraComponent(a, b, key, stop, air, zoneSchema) {
    const q = new Bits(b.data, b.pos + 1, stop);
    const schema = schemas.get(
      air ? "SQHelicopterMovementComponent" : zoneSchema,
    );
    if (!schema) return;
    while (q.pos < stop) {
      const h = q.pk();
      if (!h) break;
      const n = q.pk(),
        end = q.pos + n;
      check(end <= stop);
      const label = schema.get(h);
      q.end = end;
      if (air) {
        if (label === "ReplicatedMovement") flight(a, q);
      } else if (
        label === "OwningTeam" ||
        label === "CapturingTeam" ||
        label === "CapturePercent" ||
        label === "PlayerAdvantage" ||
        label === "CapturePercentDelta"
      ) {
        if (!objectives.has(key))
          objectives.set(key, { id: key, name: a.name, actor: a.id });
        const zone = objectives.get(key);
        check(zone.actor === a.id);
        if (label === "CapturePercent" && n === 32) {
          const pct = real(q);
          if (Number.isFinite(pct)) history(zone, "progress", pct);
        } else if (n === 32) {
          const value = real(q);
          if (Number.isFinite(value)) change(zone, label === "PlayerAdvantage" ? "advantage" : "pace", value);
        } else if (n === 8)
          history(
            zone,
            label === "OwningTeam" ? "owner" : "capturing",
            q.read(8),
          );
      }
      q.end = stop;
      q.pos = end;
    }
  }
  // Vehicle parts keep their own health. A part is named after its place, its class only
  // follows from that name, so the field number is looked up in every class it can have.
  const partKinds = [
      [/^EngineComponent/, "engine", ["SQVehicleEngine", "SQRotorComponent"]],
      [/wheel_[LR]\d+$|^(Front|Rear)_wheel/i, "wheel", ["SQVehicleWheel"]],
      [/^Track(Left|Right)Component/, "track", ["SQVehicleTrack"]],
      [/^Ammo(Rack)?Component/, "ammo", ["SQVehicleAmmoBox"]],
      [/^(Main|Tail)RotorComponent/, "rotor", ["SQRotorBladesComponent"]],
    ],
    partIds = new Map();
  function vehiclePart(a, sub, b, stop) {
    const name = names.get(sub),
      kind = partKinds.find(([pattern]) => pattern.test(name));
    if (!kind) return;
    const fields = new Set();
    for (const type of kind[2])
      for (const [field, label] of schemas.get(type) || []) if (label === "Health") fields.add(field);
    if (fields.size !== 1) return;
    const q = new Bits(b.data, b.pos + 1, stop);
    while (q.pos < stop) {
      const h = q.pk();
      if (!h) break;
      const n = q.pk(),
        end = q.pos + n;
      check(end <= stop);
      if (fields.has(h) && n === 32) {
        const hp = real(q);
        if (Number.isFinite(hp)) {
          if (!partIds.has(sub)) {
            partIds.set(sub, { id: sub, name, kind: kind[1] });
            (a.parts ??= []).push(partIds.get(sub));
          }
          history(partIds.get(sub), "hp", hp);
        }
      }
      q.pos = end;
    }
  }
  function vehicleBlocks(a, stream) {
    const b = new Bits(stream.data, stream.pos, stream.end);
    while (b.pos + 2 <= b.end) {
      const rep = b.read(1),
        root = b.read(1);
      let seat, sub;
      if (!root) {
        const key = b.pk();
        sub = key;
        if (!key) return;
        if (!b.read(1)) {
          if (b.read(1)) return;
          const type = b.pk();
          if (!b.read(1)) b.pk();
          if (names.get(type) === "SQHelicopterMovementComponent")
            flightIds.add(key);
          if (names.get(type) === "SQVehicleSeatComponent" && !seats.has(key))
            seats.set(key, { key, vehicle: a.id });
        }
        seat = seats.get(key);
      }
      const length = b.pk(),
        stop = b.pos + length;
      check(stop <= b.end);
      if (sub && rep && length) {
        const label = names.get(sub);
        if (!a.static) vehiclePart(a, sub, b, stop);
        if (a.static && Object.hasOwn(zoneSchemas, label))
          extraComponent(a, b, sub, stop, false, zoneSchemas[label]);
        if (
          flightIds.has(sub) ||
          (label === "MovementComponent" && /^(BP_MI8_|BP_Z8G_)/.test(a.name))
        )
          extraComponent(a, b, sub, stop, true);
      }
      if (seat && rep && length) {
        const bits = new Bits(b.data, b.pos + 1, stop),
          schema = schemas.get("SQVehicleSeatComponent");
        let player, soldier;
        while (bits.pos < stop) {
          const h = bits.pk();
          if (!h) break;
          const n = bits.pk(),
            end = bits.pos + n;
          check(end <= stop);
          const label = schema?.get(h);
          if (label === "SeatedPlayer" || label === "SeatedSoldier") {
            const id = bits.pk();
            check(bits.pos === end);
            if (label === "SeatedPlayer") player = id;
            else soldier = id;
          }
          bits.pos = end;
        }
        if (player !== undefined || soldier !== undefined) {
          if (
            seat.vehicle !== a.id ||
            player === undefined ||
            soldier === undefined ||
            !!player !== !!soldier
          )
            seatErrors.partial++;
          else if (
            !seat.current ||
            seat.current.player !== player ||
            seat.current.soldier !== soldier
          ) {
            if (seat.current) {
              seat.current.end = ms;
              seat.current.closed = "empty";
              if (player) {
                seatErrors.overlap++;
                seat.current.closed = "change";
              }
              seat.current = null;
            }
            if (player) {
              check(rides.length < 100000);
              seat.current = {
                start: ms,
                vehicle: a.id,
                seat: seat.key,
                player,
                soldier,
              };
              rides.push(seat.current);
            }
          }
        }
      }
      b.pos = stop;
    }
  }
  const buildables = new Map();
  function buildable(name) {
    const schema = schemas.get(name);
    if (!schema) return false;
    if (buildables.get(name)?.size !== schema.size)
      buildables.set(name, { size: schema.size, yes: [...schema.values()].some((v) => v === "OwningFob" || v === "bPlaced") });
    return buildables.get(name).yes;
  }
  function packet(length) {
    packets++;
    const last = bytes[p + length - 1];
    check(last && length <= 65536);
    const from = p - blockStart;
    let b = new Bits(block, from * 8, (from + length - 1) * 8 + 31 - Math.clz32(last));
    const control = b.read(1);
    let open = control && b.read(1),
      close = control && b.read(1);
    if (close) b.skip(4);
    b.skip(1);
    const reliable = b.read(1),
      ch = b.pk(),
      flags = b.read(3),
      partial = flags & 4 ? b.read(3) : 0;
    if (open || reliable) b.skip(9);
    const count = b.read(14);
    check(b.pos + count === b.end);
    if (flags & 4) {
      if (partial & 1) parts.set(ch, { open, size: 0, blocks: [] });
      const frag = parts.get(ch);
      check(frag && frag.size + count <= 8388608 && frag.blocks.length < 8192);
      frag.blocks.push(b);
      frag.size += count;
      if (!(partial & 4)) return;
      const merged = new Uint8Array(Math.ceil(frag.size / 8));
      let pos = 0;
      for (const part of frag.blocks)
        while (part.pos < part.end) {
          let w = Math.min(8 - (pos & 7), part.end - part.pos);
          merged[pos >>> 3] |= part.read(w) << (pos & 7);
          pos += w;
        }
      b = new Bits(merged, 0, pos);
      open = frag.open;
      parts.delete(ch);
    }
    if (close || open) {
      const old = channels.get(ch);
      if (old) {
        old.end = ms;
        if (old.placement) old.placement.end = ms;
      }
      channels.delete(ch);
    }
    if (close || flags & 3) return;
    if (open) {
      const id = b.pk();
      if (id & 1) {
        const name = names.get(id);
        if (name) channels.set(ch, { id, name, static: true });
        return;
      }
      const name = names.get(b.pk()) || "?",
        side = name.match(/^BP_(?:CSLFX_(RU|USA)_|Soldier_([A-Za-z0-9]+)_)/);
      let a = actors.get(id);
      if (!a) {
        a = {
          id,
          name,
          side: side?.[1] || side?.[2] || "",
          vehicle: false,
          points: [],
          start: ms,
          end: duration,
        };
        actors.set(id, a);
        check(actors.size <= 100000);
      }
      a.end = duration;
      channels.set(ch, a);
      b.pk();
      const marker = /^BP_FOBRadio_/i.test(name)
        ? "FOB"
        : name === "BP_SquadRallyPoint_C"
          ? "RP"
          : name.startsWith("BP_Ammocrate_")
            ? "AM"
            : name.includes("_Hab_")
              ? "HAB"
              : // The field that marks a structure can arrive later, so the rest is sorted out at the end.
                !side && !looseKind(name) && !schemas.get(name)?.vehicle
                ? "YP"
                : null;
      if (marker && b.end - b.pos >= 9) {
        const spawn = new Bits(b.data, b.pos, b.end);
        if (spawn.read(2) === 3) {
          const w = spawn.read(6),
            scaled = spawn.read(1);
          if (scaled && w > 0 && w <= 30 && spawn.end - spawn.pos >= 3 * w) {
            const sign = 2 ** (w - 1),
              c = () => ((spawn.read(w) ^ sign) - sign) / 10;
            a.placement = {
              id,
              name,
              marker,
              start: ms,
              end: duration,
              x: c(),
              y: c(),
              z: c(),
            };
            objects.push(a.placement);
          }
        }
      }
      if (b.end - b.pos >= 9) {
        const peek = new Bits(b.data, b.pos, b.end);
        if (peek.read(2) === 3) {
          const w = peek.read(6),
            scaled = peek.read(1);
          if (scaled && w > 0 && w <= 30 && peek.end - peek.pos >= 3 * w) {
            const sign = 2 ** (w - 1);
            a.spot = [0, 0, 0].map(() => ((peek.read(w) ^ sign) - sign) / 10);
          }
        }
      }
      for (let i = 0; i < 4; i++)
        if (b.read(1)) {
          if (i === 1) {
            for (let j = 0; j < 3; j++)
              if (b.read(1)) {
                const angle = degrees(b.read(16));
                if (j === 1) a.spawnYaw = angle;
              }
          } else if (b.read(1)) {
            const w = b.read(6);
            b.skip(1 + 3 * w);
          } else b.skip(192); // three doubles
        }
    }
    const a = channels.get(ch);
    if (a && (a.static || schemas.get(a.name)?.vehicle)) {
      try {
        vehicleBlocks(a, b);
      } catch {
        if (a.static) objectiveErrors.invalid++;
        else if (/^(BP_MI8_|BP_Z8G_)/.test(a.name))
          check(false, "error.helicopter");
        else seatErrors.invalid++;
      }
    }
    if (a?.name === "SQPlayerState") scoreboard(a, b);
    if (a && /GameState/.test(a.name))
      try {
        markBlocks(b);
      } catch {
        markErrors.invalid++;
      }
    if (a && !a.static) {
      // The recording camera starts with a player number of its own and holds nothing.
      if (a.name !== "BP_DemoSpectator_C")
        try {
          smallParts(a, b);
        } catch {
          partErrors.invalid++;
        }
      fire(a, b);
      properties(a, b);
      if (spawnPoint.test(a.name)) {
        // Closed while enemies are near, and until the moment it opens again.
        const open = !a.sieged && !a.disabled && !(a.ready > ms);
        change(a, "open", +open);
      }
    }
  }
  let last = 0;
  for (let i = start; i < bytes.length; ) {
    check(i + 8 <= bytes.length);
    const kind = u(i),
      size = u(i + 4);
    limit = i + 8 + size;
    check(limit <= bytes.length);
    if (kind === 1) {
      check(
        size >= 16 &&
          u(i + 8) === last &&
          u(i + 12) >= last &&
          u(i + 16) === size - 16 &&
          u(i + 20) === size - 16,
      );
      last = u(i + 12);
      check(size <= 268435456);
      block = bytes.subarray(i, limit);
      blockStart = i;
      p = i + 24;
      while (p < limit) {
        // Match the offline reader's ties-to-even conversion at half milliseconds.
        const stamp = view.getFloat32(p + 4, true) * 1000;
        ms = Math.round(stamp);
        if (ms - stamp === 0.5 && ms % 2 === 1) ms--;
        p += 8;
        check(Number.isFinite(ms) && ms >= 0 && ms <= duration + 1000);
        for (let j = packed(); j; j--) {
          const id = packed();
          if (packed()) {
            const name = string().split(".").pop();
            paths.set(id, name);
            cacheSizes.set(name, packed());
            if (!schemas.has(name)) schemas.set(name, new Map());
          }
          if (bytes[p++]) {
            const key = packed() + 1;
            p += 4;
            let v;
            if (bytes[p++]) v = packed();
            else {
              v = string();
              p += 4;
            }
            const schema = schemas.get(paths.get(id));
            check(schema);
            schema.set(key, v);
            if (v === "VehicleSeats") schema.vehicle = true;
          }
        }
        for (let j = packed(); j; j--) {
          const stop = p + 4 + u(p);
          check(stop <= limit);
          p += 4;
          guid();
          check(p <= stop);
          p = stop;
        }
        for (let j = packed(); j; j--) {
          string();
          if (!layout) {
            string();
            p += 80;
          }
        }
        if (layout) {
          check(u(p + 4) === 0);
          p += 8 + u(p);
        } else
          while (true) {
            const n = packed();
            if (!n) break;
            packed();
            p += Math.ceil(n / 8);
          }
        while (true) {
          if (layout) packed();
          check(p + 4 <= limit);
          const length = u(p);
          p += 4;
          if (!length) break;
          check(p + length <= limit);
          packet(length);
          p += length;
        }
      }
      progress(limit / bytes.length);
    }
    i = limit;
  }
  check(
    last === duration && parts.size === 0 && samples > 0,
    "error.stream",
  );
  for (const ride of rides) {
    const vehicle = actors.get(ride.vehicle);
    if (ride.end == null) {
      ride.end = vehicle.end;
      ride.closed = vehicle.end === duration ? "recording" : "channel";
    }
    ride.role = vehicle.name;
  }
  // Where each gun points. On a vehicle the angle is relative to its hull, a gun on the
  // ground has its own base angle. Door guns and sights are left out, their base is unknown.
  function gunList() {
    const list = [];
    for (const a of actors.values()) {
      if (!a.aim || a.side || /door_?gun|periscope|scope_C|cmdrscope|cupola|loader|commander/i.test(a.name)) continue;
      let vehicle = 0;
      for (let i = 1; a.mount && i < a.mount.length; i += 2) {
        const id = seats.get(a.mount[i])?.vehicle;
        if (id && id !== a.id && actors.get(id)?.vehicle && !actors.get(id).air) vehicle = id;
      }
      const gun = { id: a.id, name: a.name, start: a.start, end: a.end, aim: new Float32Array(a.aim) };
      if (vehicle) {
        gun.vehicle = vehicle;
        // These two sit backwards on their vehicle.
        gun.base = /M1064A3_MortarTurret|Turret_Kornet/.test(a.name) ? 180 : 0;
      } else if (a.spot) Object.assign(gun, { base: a.spawnYaw || 0, x: a.spot[0], y: a.spot[1], z: a.spot[2] });
      else continue;
      list.push(gun);
    }
    for (const gun of list)
      if (/_RWS_/.test(gun.name)) {
        const main = list.find((g) => g.vehicle && g.vehicle === gun.vehicle && !/_RWS_/.test(g.name));
        if (main) gun.on = main.id;
      }
    return list;
  }
  // The recording omits the shooter for most mounted guns. The gun names its turret,
  // the turret its seat and the seat its occupant, so nothing is guessed from
  // distance or time. A vehicle listed as the causer itself is not a gun.
  const seatRides = new Map();
  for (const ride of rides) {
    if (!seatRides.has(ride.seat)) seatRides.set(ride.seat, []);
    seatRides.get(ride.seat).push(ride);
  }
  function latest(list = [], t) {
    let value = 0;
    for (let i = 0; i < list.length && list[i] <= t; i += 2) value = list[i + 1];
    return value;
  }
  function gunner(weapon, t) {
    const gun = actors.get(weapon);
    if (!gun || gun.vehicle || gun.side) return 0;
    const seat =
      latest(gun.mount, t) ||
      latest(actors.get(latest(gun.user, t))?.mount, t) ||
      latest(actors.get(latest(gun.holder, t))?.mount, t);
    const inside = (seatRides.get(seat) || []).filter((r) => r.start <= t && t < r.end);
    return inside.length === 1 ? inside[0].soldier : 0;
  }
  for (const [t, hit, wound] of unsourced) {
    const id = gunner(hit.weapon, t);
    if (!id) continue;
    hit.source = id;
    hit.seated = true;
    if (wound) Object.assign(wound, { source: id, seated: true });
  }
  const board = scoreSteps();
  // A player who reconnects gets a new state that starts with the old counters.
  function scoreSteps() {
    const states = [...actors.values()].filter((a) => a.tally),
      steps = [];
    for (const a of states) {
      const first = a.tally[1],
        keys = Object.keys(first);
      if (keys.filter((k) => first[k] > 0).length >= 3)
        a.restored = states.find((b) => {
          // The old connection must be closed before the new counters appear.
          if (a === b || b.end > a.tally[0]) return false;
          const old = b.tally.at(-1);
          return keys.every((k) => (old[k] || 0) === first[k]);
        })?.id;
      let before = a.restored ? first : {};
      for (let i = 0; i < a.tally.length; i += 2) {
        const row = a.tally[i + 1];
        for (const key of ["kills", "wounds", "teamkills", "revives"])
          for (let n = (row[key] || 0) - (before[key] || 0); n > 0; n--)
            steps.push({ ms: a.tally[i], player: a.id, key });
        before = row;
      }
    }
    return steps.sort((a, b) => a.ms - b.ms);
  }
  // Score updates follow their event within about a second.
  const lives = new Map(),
    sidesOf = new Map();
  for (const a of actors.values()) {
    if (!a.side || !a.player) continue;
    if (!lives.has(a.player)) lives.set(a.player, []);
    lives.get(a.player).push(a);
    if (!sidesOf.has(a.player)) sidesOf.set(a.player, new Set());
    sidesOf.get(a.player).add(a.side);
  }
  function near(key, t) {
    return board.filter(
      (s) => s.key === key && !s.used && s.ms >= t - 150 && s.ms <= t + 1100,
    );
  }
  function bodyOf(player, t) {
    let found;
    for (const a of lives.get(player) || [])
      if (a.bindings[0] <= t && (!found || a.bindings[0] >= found.bindings[0])) found = a;
    return found?.id || 0;
  }
  // Give a step to a record only when nobody else fits and no other record needs it.
  function settle(key, records, allowed) {
    for (const r of records) {
      r.steps = near(key, r.ms).filter((s) => allowed(r, s.player));
      const ids = new Set(r.steps.map((s) => s.player));
      r.only = ids.size === 1 ? r.steps[0].player : 0;
      r.fits = ids.size;
    }
    return records.filter((r) => {
      if (!r.only) return false;
      const rivals = records.filter((o) => o.steps.some((s) => r.steps.includes(s)));
      return rivals.length <= r.steps.length;
    });
  }
  const opponent = (r, player) => {
    const own = sidesOf.get(player);
    return own?.size === 1 && !own.has(actors.get(r.victim).side);
  };
  {
    const open = [];
    for (const { event, hit } of downed) {
      const [t, victim, , , d] = event,
        source = actors.get(d?.source);
      if (!d?.source) open.push({ ms: t, victim, event, hit });
      else if (source?.player && source.side !== actors.get(victim).side) {
        const own = near("wounds", t).find((s) => s.player === source.player);
        if (own) own.used = true;
      }
    }
    // A soldier killed outright also raises the wound counter.
    const outright = [...actors.values()]
      .filter((a) => a.dead && !a.wounds?.some((v, i) => i % 2 && v))
      .map((a) => ({ ms: a.dead, victim: a.id }));
    for (const r of settle("wounds", [...open, ...outright], opponent)) {
      const source = r.event && bodyOf(r.only, r.ms);
      if (!source) continue;
      if (r.event[4]) Object.assign(r.event[4], { source, tallied: true });
      else r.event.push(undefined, { source, tallied: true });
      if (r.hit) Object.assign(r.hit, { source, tallied: true });
    }
    const deaths = events
      .filter((e) => e[2] === "dead")
      .map((event) => ({ ms: event[0], victim: event[1], event }));
    for (const r of settle("kills", deaths, opponent)) {
      const source = bodyOf(r.only, r.ms);
      if (source) r.event.push(undefined, { source, tallied: true });
    }
    // A cleared wound flag without a death in the same moment is a revive.
    const revived = [];
    for (const a of actors.values())
      for (let i = 2; i < (a.wounds?.length || 0); i += 2) {
        const t = a.wounds[i];
        if (a.wounds[i + 1] || !a.wounds[i - 1] || Math.abs(a.dead - t) < 50) continue;
        revived.push({ ms: t, victim: a.id, event: [t, a.id, "up"] });
      }
    events.push(...revived.map((r) => r.event));
    // Giving up credits nobody at that moment. The last wounder of the same down is
    // the killer the server log names, unless a revive came in between.
    for (const { ms: t, victim, event } of deaths) {
      if (event[4]) continue;
      const last = events
        .filter((e) => e[1] === victim && e[0] <= t && (e[2] === "down" || e[2] === "up"))
        .sort((a, b) => a[0] - b[0])
        .at(-1);
      const source = last?.[2] === "down" && last[4]?.source;
      if (source && actors.get(source)?.player !== actors.get(victim).player)
        event.push(undefined, { source, wounder: true });
    }
    const helper = (r, player) =>
      player !== actors.get(r.victim).player &&
      sidesOf.get(player)?.has(actors.get(r.victim).side);
    for (const r of settle("revives", revived, helper)) {
      const source = bodyOf(r.only, r.ms);
      if (source) r.event.push(undefined, { source, tallied: true });
      r.steps.find((s) => !s.used).used = true;
    }
    // Several revives at once leave several counters. A reviver kneels within 5 m, so a
    // single one that close is named, as long as the player has a counter for each.
    const spot = (id, t) => {
      const p = actors.get(id)?.points || [];
      let i = -1;
      for (let j = 0; j < p.length && p[j] <= t; j += 6) i = j;
      return i < 0 ? [NaN, NaN, NaN] : p.slice(i + 1, i + 4);
    };
    const picks = [];
    for (const r of revived) {
      if (r.event[4]) continue;
      const own = spot(r.victim, r.ms),
        close = [...new Set(r.steps.filter((s) => !s.used).map((s) => s.player))]
          .map((player) => ({ r, player, source: bodyOf(player, r.ms) }))
          .filter(({ source }) => Math.hypot(...spot(source, r.ms).map((v, i) => v - own[i])) <= 500);
      if (close.length === 1) picks.push(close[0]);
    }
    for (const { r, player, source } of picks) {
      const rivals = picks.filter((o) => o.player === player && Math.abs(o.r.ms - r.ms) < 1250),
        steps = new Set(rivals.flatMap((o) => o.r.steps.filter((s) => s.player === player && !s.used)));
      if (steps.size >= rivals.length) r.event.push(undefined, { source, tallied: true, nearest: true });
    }
  }
  // PlacedBy names a controller. Its player state is the one that controller owns.
  const controllers = new Map();
  for (const a of actors.values())
    if (a.name === "SQPlayerState")
      for (let i = 0; i < (a.holder?.length || 0); i += 2)
        if (a.holder[i + 1]) {
          const id = a.holder[i + 1];
          controllers.set(id, controllers.has(id) && controllers.get(id) !== a.id ? 0 : a.id);
        }
  for (let i = objects.length - 1; i >= 0; i--)
    if (objects[i].marker === "YP" && !buildable(objects[i].name)) objects.splice(i, 1);
  for (const o of objects) {
    const by = controllers.get(o.controller) || actors.get(o.placer)?.player;
    if (by) o.by = by;
    // The soldier who placed it has one exact side, a player may have changed teams.
    const own = sidesOf.get(by),
      side = actors.get(o.placer)?.side || (own?.size === 1 && [...own][0]);
    if (side) o.side = side;
    delete o.controller;
    delete o.placer;
  }
  // A structure always belongs to the side of its radio, also when its builder is unknown.
  const radioSides = new Map(objects.map((o) => [o.id, o.side]));
  for (const o of objects) if (!o.side && radioSides.get(o.fob)) o.side = radioSides.get(o.fob);
  // Full health is what a part reports when its vehicle appears. A part that is first heard
  // of after damage takes it from the same part of the same vehicle type, or stays unknown.
  const fullHealth = new Map();
  for (const a of actors.values())
    for (const part of a.parts || []) {
      const key = a.name + part.name;
      if (part.hp[1] > 0 && part.hp[0] - a.points[0] < 1500)
        fullHealth.set(key, Math.max(fullHealth.get(key) || 0, part.hp[1]));
    }
  for (const a of actors.values())
    for (const part of a.parts || []) {
      const full = fullHealth.get(a.name + part.name);
      if (full && part.hp.every((v, i) => !(i % 2) || v <= full + 0.5)) part.full = full;
    }
  // The founder is stored as a name. Only an exact, single match becomes a player.
  const squads = {},
    named = new Map();
  for (const a of actors.values())
    if (a.name === "SQPlayerState" && a.alias) named.set(a.alias, [...(named.get(a.alias) || []), a.id]);
  for (const a of actors.values()) {
    if (a.name !== "SQSquadState" || a.since == null) continue;
    const found = (named.get(a.founder) || []).filter((id) => actors.get(id).start <= a.since + 1000 && actors.get(id).end >= a.since);
    squads[a.id] = { start: a.since, end: a.end, founder: found.length === 1 ? found[0] : undefined, locked: a.locked, command: a.command, built: a.built };
  }
  const commanders = [...actors.values()].filter((a) => a.commander).map((a) => a.commander);
  const air = [];
  for (const a of actors.values()) {
    const item = a.loose;
    if (!item?.points.length) continue;
    // Its owner is the soldier who threw it, flew it or called it.
    const users = [...(a.user || []), ...(a.holder || [])].filter((v, i) => i % 2 && actors.get(v)?.side);
    if (users.length) item.by = users[0];
    item.end = a.end;
    // Hand grenades go off four seconds after the throw. A wounded soldier's record of the
    // same blast gives the exact moment.
    item.smoke = /smoke|_M18_|_L83/i.test(item.name);
    if (item.kind === "thrown" && !item.smoke && /Frag|Grenade|RGD5|RGO|L109/.test(item.name)) {
      const p = item.points;
      const seen = events.find(
        ([t, , kind, , d]) =>
          kind === "hit" && d.center && d.source === item.by && t > item.start + 2500 && t < item.start + 6000 &&
          [...p.keys()].some((i) => i % 6 === 0 && Math.hypot(p[i + 1] - d.center[0], p[i + 2] - d.center[1], p[i + 3] - d.center[2]) < 200),
      );
      item.blast = seen ? seen[0] : item.start + (/VOG/.test(item.name) ? 3120 : 4050);
      item.seen = !!seen;
    }
    item.points = new Float32Array(item.points);
    air.push(item);
  }
  const tracks = [];
  for (const a of actors.values())
    if (a.points.length) {
      if (a.roll) a.roll = new Float32Array(a.roll);
      if (a.flight) a.flight = new Float32Array(a.flight);
      a.points = new Float32Array(a.points);
      if (a.look) a.look = new Float32Array(a.look);
      for (const key of ["bIsCrouched", "bIsProne", "aimed", "spot", "spawnYaw"]) delete a[key];
      tracks.push(a);
    }
  const spawns = [...actors.values()]
    .filter((a) => spawnPoint.test(a.name))
    .map((a) => {
      const object = objects.find((o) => o.id === a.id || o.spawnIds?.has(a.id)),
        kind = a.name === "BP_SquadRallyPoint_C" ? "RP" : "HAB",
        row = { id: a.id, object: object?.id, kind, start: a.start, end: a.end, wave: a.wave, open: a.open, sieged: a.sieges };
      if (object) (object.opens ??= []).push(row);
      return row;
    });
  for (const o of objects) {
    delete o.spawnIds;
    o.opens?.sort((a, b) => a.start - b.start);
  }
  const sides = [...new Set(tracks.map((a) => a.side).filter(Boolean))];
  for (const side of sides) {
    const row = [...votes]
      .filter(([k]) => k.startsWith(side + ":"))
      .sort((a, b) => b[1] - a[1])[0];
    if (row) teams.set(side, Number(row[0].split(":")[1]));
  }
  // A spatial match is a candidate only. Batch effects can repeat projectile RPCs.
  shots.sort((a, b) => a.ms - b.ms);
  // Ground vehicle FHitResult is actor-relative. Use a recorded pose, never a future frame.
  function vehicleImpact(a, row) {
    if (!a?.vehicle || a.air || !a.roll || !row.rawHit || row.ms > a.end) return;
    if (Math.hypot(...row.rawHit) > 2500) return;
    const v=a.points;
    let lo=0,hi=v.length/6;
    while(lo<hi){
      const m=(lo+hi)>>1;
      if(v[m*6]<=row.ms)lo=m+1;
      else hi=m;
    }
    if (!lo || a.roll.length !== v.length/6) return;
    const i=(lo-1)*6, rad=Math.PI/180;
    const h=v[i+4]*rad,p=v[i+5]*rad,b=a.roll[lo-1]*rad;
    let [x,y,z]=row.rawHit;
    const {sin,cos}=Math;
    [y,z]=[y*cos(b)+z*sin(b),z*cos(b)-y*sin(b)];
    [x,z]=[x*cos(p)-z*sin(p),x*sin(p)+z*cos(p)];
    [x,y]=[x*cos(h)-y*sin(h),x*sin(h)+y*cos(h)];
    row.vehiclePose = { age:row.ms-v[i], xyz:[v[i+1]+x,v[i+2]+y,v[i+3]+z] };
  }

  const projectiles = new Map(), seenRefs = new Set();
  for (const s of shots) {
    if (s.ref) projectiles.set(s.ref, projectiles.has(s.ref) ? null : s);
  }
  const duplicates = new Set();
  for (const row of contacts) {
    if (seenRefs.has(row.ref)) duplicates.add(row.ref);
    seenRefs.add(row.ref);
  }
  for (const row of contacts) {
    const s = projectiles.get(row.ref);
    if (s && !duplicates.has(row.ref) && s.ms <= row.ms) row.shot = s;
    vehicleImpact(actors.get(row.target), row);
    if (row.material) row.surface = names.get(row.material);
    if (row.target) row.targetName = actors.get(row.target)?.name || names.get(row.target);
  }
  contacts.sort((a,b) => a.ms - b.ms);

  // A repeated trace can be compared without treating an effect as a projectile ID.
  const traces = new Map();
  let incompleteEffects = 0;
  for (const s of shots) {
    if (!s.effects) continue;
    for (const [index, x] of s.effects.entries()) {
      if (!x) { incompleteEffects++; continue; }
      if (x.material) x.surface = names.get(x.material);
      if (!x.target) continue;
      const k = [s.weapon, x.target, ...x.position, ...x.start].join();
      if (!traces.has(k)) traces.set(k, []);
      traces.get(k).push({s, index});
    }
  }
  for (const [t, id, type, , d] of events) {
    if (type !== "hit" || !d.hit || !d.origin || !d.weapon) continue;
    const k = [d.weapon, id, ...d.hit, ...d.origin].join();
    const matches = traces.get(k);
    if (!matches || matches.length > 256) continue;
    for (const {s, index} of matches) {
      const x = s.effects[index];
      if (Math.abs(t - s.ms) > 500 || (d.bone && x.bone !== d.bone)) continue;
      d.traceCount = (d.traceCount || 0) + 1;
      if (d.traceCount === 1) d.trace = {effect: s, index};
      else delete d.trace;
    }
  }

  const weapons = new Map();
  for (const s of shots) {
    if (s.batch || !s.origin || !s.direction) continue;
    if (!weapons.has(s.weapon)) weapons.set(s.weapon, []);
    weapons.get(s.weapon).push(s);
  }
  for (const [t, , kind, , d] of events) {
    if (kind !== "hit" || !d.hit || d.center || !d.weapon) continue;
    const group = weapons.get(d.weapon);
    if (!group) continue;
    let lo = 0, hi = group.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (group[mid].ms < t - 1000) lo = mid + 1;
      else hi = mid;
    }
    for (let j = lo; j < group.length && group[j].ms <= t; j++) {
      if (j - lo >= 256) {
        d.overflow = true;
        delete d.candidate;
        break;
      }
      const shot = group[j];
      const delta = d.hit.map((v, i) => v - shot.origin[i]);
      const distance = Math.hypot(...delta);
      if (distance < 100) continue;
      const offset = Math.hypot(...delta.map((v,i) => v - distance * shot.direction[i]));
      if (offset >= 100) continue;
      d.candidates = (d.candidates || 0) + 1;
      if (d.candidates === 1) d.candidate = { shot, distance, offset };
      else delete d.candidate;
    }
  }

  return {
    duration,
    layout,
    version,
    tested: !untested,
    layer: layer[0].split("/").pop(),
    packets,
    samples,
    tracks,
    tickets,
    events,
    sides,
    teams: Object.fromEntries(teams),
    teamIds: Object.fromEntries(teamIds),
    squadNumbers: Object.fromEntries(squadNumbers),
    objectiveErrors,
    markErrors,
    marks: marks.flatMap((mark) => {
      const { key, asset, number, team, fireteam, end = duration, ...rest } = mark,
        kind = names.get(asset)?.replace(/^BP_MapMarker_/, "");
      if (!kind || mark.x === undefined) return [];
      const squad = [...squadNumbers].find(([id, n]) => {
        const a = actors.get(id);
        return n === number && teamIds.get(id) === team && a && (a.since ?? a.start) <= mark.start + 2000 && a.end >= mark.start - 2000;
      })?.[0];
      return [{ kind, ...rest, end, team, number, squad, fireteam: fireteam >= 0 ? fireteam : null }];
    }),
    partErrors,
    server: new Float32Array(serverRate),
    guns: gunList(),
    weapons: [...actors.values()]
      .filter((a) => a.rounds || a.count)
      .map(({ id, name, start, end, holder = [], rounds, count, reload, sights }) => ({ id, name, start, end, holder, rounds, count, reload, sights })),
    spawns,
    objectives: [...objectives.values()].filter((z) => z.owner || z.capturing || z.progress),
    // Zones somebody stood in although nothing was captured. Their owner is not in the recording.
    idleZones: [...objectives.values()].filter((z) => !z.owner && !z.capturing && !z.progress),
    shots, contacts, incompleteEffects, fireErrors,
    skippedHitInfo,
    scoreErrors,
    totals: Object.fromEntries(totals),
    outcome: outcome.ms == null ? null : outcome,
    objects,
    air,
    looseErrors,
    squads,
    commanders,
    rides,
    seatErrors,
    leaders: Object.fromEntries(
      [...actors.values()].filter((a) => a.leader).map((a) => [a.id, a.leader]),
    ),
    players: Object.fromEntries(
      [...actors.values()]
        .filter((a) => a.name === "SQPlayerState")
        .map((a) => [
          a.id,
          {
            alias: a.alias,
            end: a.end,
            squad: a.squad,
            pawn: a.pawn,
            seat: a.seat,
            kit: a.kit,
            tally: a.tally,
            score: a.score,
            ping: a.ping && new Float32Array(a.ping),
            restored: a.restored,
          },
        ]),
    ),
  };
}
if (typeof module !== "undefined") module.exports = decodeReplay;
