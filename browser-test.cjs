const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url"),
  // Game pictures are optional files next to the page.
  assets = require("node:fs").existsSync(path.join(path.dirname(process.argv[2]), "assets"));
// The match card, opened from the first row of the scoreboard.
async function cardTest(page, errors) {
  assert(await page.locator("#card").isVisible());
  const saved = async (button) => {
    const [file] = await Promise.all([page.waitForEvent("download"), page.locator(button).click()]);
    const bytes = require("node:fs").readFileSync(await file.path());
    assert.equal(bytes.toString("latin1", 1, 4), "PNG");
    return { name: file.suggestedFilename(), width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), size: bytes.length };
  };
  const first = await page.evaluate(() => [...overview.players].sort((a, b) => (b[sortKey] ?? -1) - (a[sortKey] ?? -1) || (b.score ?? -1) - (a.score ?? -1))[0]);
  const numbers = (await page.locator("#cardTotals b").allTextContents()).map((v) => Number(v.replace(/\D/g, "")));
  assert.deepEqual(numbers.slice(0, 5), [first.wounds, first.kills, first.deaths, first.revives, Math.round(first.score)]);
  assert.equal(await page.evaluate(() => playing), false);
  // A picture from disk has no game images and says so, and its name holds no player.
  const one = await saved("#cardSave");
  assert.deepEqual([one.width, one.height], [2400, 1440]);
  assert(one.size > 30000 && /^open-replay-[\w-]+-player\.png$/.test(one.name), one.name);
  assert.match(await page.locator("#cardNote").textContent(), /indirildi/);
  assert.equal(await page.evaluate(() => plain), false);
  // With names on, the card shows them, and the picture names nobody but its own player.
  await page.locator("#cardNames").click();
  const named = await page.evaluate(() => {
    const drawn = [], real = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) { drawn.push(String(text)); return real.call(this, text, ...rest); };
    cardPicture(document.createElement("canvas").getContext("2d"));
    CanvasRenderingContext2D.prototype.fillText = real;
    const met = [...card.victims, ...card.killers].map((p) => match.players[p.id]?.alias).filter((n) => n?.length > 3);
    return { on: $("names").checked, title: $("cardName").textContent === match.players[card.id].alias,
      listed: met.some((n) => $("cardLists").textContent.includes(n)), leaked: met.filter((n) => drawn.some((t) => t.includes(n))).length, met: met.length };
  });
  assert.deepEqual([named.on, named.title, named.listed || !named.met, named.leaked], [true, true, true, 0]);
  await page.locator("#cardNames").click();
  assert.equal(await page.evaluate(() => $("names").checked || $("cardName").textContent === match.players[card.id].alias), false);
  // From the player to a squad, and from there to a member.
  const squad = await page.evaluate(() => overview.players.map((p) => cards.player(p.id)).sort((a, b) => b.taken.length - a.taken.length).find((c) => c.squads.length && c.takes.length));
  await page.evaluate((id) => openCard("player", id), squad.id);
  await page.locator("#cardLists button", { hasText: "–" }).first().click();
  assert.equal(await page.evaluate(() => cardKind), "squad");
  assert.equal(await page.locator("#cardLists .wide button").count(), await page.evaluate(() => card.members.length));
  assert((await saved("#cardSave")).name.endsWith("-squad.png"));
  await page.locator("#cardLists .wide button").first().click();
  assert.equal(await page.evaluate(() => cardKind), "player");
  // Every language fits, on the desktop and on two phones, and shows no key or broken value.
  await page.evaluate((id) => openCard("player", id), squad.id);
  for (const [w, h] of [[390, 760], [360, 760], [1280, 800]]) {
    await page.setViewportSize({ width: w, height: h });
    for (const kind of ["squad", "player"]) {
      await page.evaluate(([kind, id, group]) => openCard(kind, kind === "squad" ? group : id), [kind, squad.id, squad.squads[0].id]);
      for (const code of ["en", "de", "ru", "tr"]) {
        const seen = await page.evaluate((code) => {
          useLanguage(code);
          const box = $("card");
          return [box.scrollWidth <= box.clientWidth, document.documentElement.scrollWidth <= innerWidth,
            /\b(card|col|kit|tally|saved|unit)\.[a-z]|undefined|NaN|\{\w+\}/i.test(box.textContent)];
        }, code);
        assert.deepEqual(seen, [true, true, false], [w, kind, code].join(" "));
      }
    }
  }
  // The weapon rows and the remark below them add up to the number at the top, also in the picture.
  assert.deepEqual(await page.evaluate(() => overview.players.filter((p) => p.wounds != null).filter((p) => {
    openCard("player", p.id);
    return [6, 8].some((n) => weaponRows(n).length > n || weaponRows(n).reduce((sum, r) => sum + r[1], 0) + card.missing !== p.wounds);
  }).length), 0);
  await page.evaluate((id) => openCard("player", id), squad.id);
  // A mark on the line leads to its moment and its soldier.
  const spot = await page.evaluate(() => {
    const t = cardTicks.find((s) => s.item.body === card.takes[0].source && s.item.ms === card.takes[0].ms);
    return { x: t.x, ms: t.item.ms, body: t.item.body };
  });
  await page.locator("#cardStrip").click({ position: { x: spot.x, y: 20 } });
  const now = await page.evaluate(() => { playing = false; paint(); return { open: $("card").open, time, owner: selected?.owner, card: card.id }; });
  assert.equal(now.open, false);
  assert(Math.abs(now.time - (spot.ms - 3000)) < 60000 && now.time >= spot.ms - 3000 - 15000, JSON.stringify([spot, now]));
  assert.equal(await page.evaluate((id) => cards.person(id), now.owner), now.card);
  // The map as a picture, in both ways the page can be opened.
  await page.locator("#momentOpen").click();
  const map = await saved("#saveMap");
  assert(map.size > 30000 && /-\d\d-\d\d\.png$/.test(map.name), map.name);
  assert.equal(await page.evaluate(() => ctx === $("map").getContext("2d")), true);
  await page.waitForFunction(() => /indirildi/.test($("momentNote").textContent));
  await page.locator("#moment .close").click();
  // Escape closes the card, and playback keys do not reach the player behind it.
  await page.evaluate((id) => openCard("player", id), squad.id);
  await page.locator("#closeCard").focus();
  const still = await page.evaluate(() => time);
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.evaluate(() => time), still);
  await page.keyboard.press("Escape");
  assert(await page.locator("#card").isHidden());
  await page.evaluate((id) => openCard("player", id), first.id);
  assert.deepEqual(errors, []);
}
// A film of the match is played again by the browser, and the player stands where it stood.
async function momentTest(page) {
  await page.evaluate(() => {
    playing = false;
    jump(match.duration / 2);
    focusUnit([...personAt.values()].find((a) => a.side));
    const real = CanvasRenderingContext2D.prototype.fillText;
    window.drawnTexts = new Set();
    CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) { drawnTexts.add(String(text)); return real.call(this, text, ...rest); };
    window.realText = real;
  });
  const state = () => page.evaluate(() => JSON.stringify([time, panX, panY, zoom, match.fit, width, height, selected?.id, playing, plain, ctx === $("map").getContext("2d")]));
  const before = await state();
  await page.locator("#momentOpen").click();
  assert(await page.locator("#copyLink").isHidden(), "Only the sample has links");
  // A long stretch needs a higher speed.
  await page.locator("#clipLength").selectOption("300000");
  assert.equal(await page.locator("#clipSpeed").inputValue(), "8");
  // Cancelling stops the work and frees the controls.
  await page.locator("#clipSave").click();
  assert(await page.locator("#saveMap").isDisabled());
  await page.locator("#clipCancel").click();
  assert.deepEqual(await page.evaluate(() => [filming, $("clipSave").disabled, $("clipProgress").hidden, $("momentNote").textContent]), [null, false, true, ""]);
  await page.locator("#momentBack").click();
  await page.locator("#clipLength").selectOption("10000");
  const span = await page.evaluate(() => filmSpan());
  assert.equal(span[1] - span[0], 10000);
  const [made] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.locator("#clipSave").click()]);
  assert.match(made.suggestedFilename(), /^open-replay-[\w-]+-\d\d-\d\d\.mp4$/);
  assert.match(await page.locator("#momentNote").textContent(), assets ? /adları gizli.*yalnız sitede/ : /adları gizli/);
  assert.deepEqual(await page.evaluate(() => {
    CanvasRenderingContext2D.prototype.fillText = realText;
    return Object.values(match.players).map((p) => p.alias).filter((a) => a && drawnTexts.has(a));
  }), []);
  await page.locator("#moment .close").click();
  assert.equal(await state(), before);
  const other = await page.context().browser().newPage();
  const film = await other.evaluate(async (data) => {
    const v = document.createElement("video"), c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true }), seen = [];
    v.muted = true;
    v.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(data), (x) => x.charCodeAt(0))], { type: "video/mp4" }));
    await new Promise((done, fail) => { v.onloadeddata = done; v.onerror = () => fail(Error(v.error.message)); });
    [c.width, c.height] = [v.videoWidth, v.videoHeight];
    for (const t of [0.05, 0.6, 1.1]) {
      const shown = new Promise((done) => v.requestVideoFrameCallback(done));
      v.currentTime = t;
      await shown;
      g.drawImage(v, 0, 0);
      // The line above the map has the page's panel color, and the map itself changes.
      seen.push([g.getImageData(4, 4, 1, 1).data[0], g.getImageData(0, 60, c.width, 600).data.reduce((n, x) => (n * 31 + x) >>> 0, 7)]);
    }
    return { size: [c.width, c.height], long: v.duration, panel: seen.map((s) => Math.abs(s[0] - 35) < 6), different: new Set(seen.map((s) => s[1])).size };
  }, require("node:fs").readFileSync(await made.path()).toString("base64"));
  await other.close();
  assert.deepEqual([film.size, film.panel, film.different], [[1280, 720], [true, true, true], 3]);
  assert(Math.abs(film.long - 1.25) < 0.05, "Film length " + film.long);
  await page.locator("#fit").click();
}
// Save the match as a small file, open that file and find the same match in it.
async function shareTest(page, file) {
  const facts = () => page.evaluate(() => JSON.stringify([overview.final, overview.players.map((p) => [p.id, p.kills, p.wounds, p.deaths, p.score && Math.round(p.score)]),
    overview.moments.length, overview.fights.map((f) => [f.start, f.count]), match.events.length, match.layer]));
  const before = await facts();
  assert(await page.evaluate(() => Object.values(match.players).some((p) => p.alias) && !$("names").disabled));
  await page.locator("#shareOpen").click();
  assert.equal(await page.locator("#shareNames").isChecked(), false);
  // Closing the dialog stops the work.
  await page.locator("#shareSave").click();
  await page.locator("#share .close").click();
  assert.equal(await page.evaluate(() => sharing), null);
  await page.locator("#shareOpen").click();
  const [made] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.locator("#shareSave").click()]);
  assert.match(made.suggestedFilename(), /^open-replay-[\w-]+\.openreplay$/);
  assert.match(await page.locator("#shareNote").textContent(), /oyuncu adı yok/);
  assert(await page.locator("#shareProgress").isHidden());
  const folder = require("node:fs").mkdtempSync(path.join(require("node:os").tmpdir(), "open-replay-")),
    saved = path.join(folder, made.suggestedFilename());
  try {
    await made.saveAs(saved);
    await page.locator("#share .close").click();
    await file.setInputFiles(saved);
    await page.waitForFunction(() => source?.name.endsWith(".openreplay") && !$("viewer").hidden, null, { timeout: 30000 });
    assert.equal(await facts(), before);
    assert.deepEqual(await page.evaluate(() => [$("names").disabled, $("cardNames").disabled, Object.values(match.players).some((p) => p.alias)]), [true, true, false]);
  } finally {
    require("node:fs").rmSync(folder, { recursive: true });
  }
  await page.locator("#shareOpen").click();
  assert(await page.locator("#shareNames").isDisabled());
  await page.locator("#share .close").click();
  await page.evaluate(() => { playing = false; jump(match.duration / 2); });
}
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    // Without the pictures the player keeps its own shapes and says nothing about it.
    if (process.env.BARE) {
      const bare = await browser.newPage(), asked = [], wrong = [];
      bare.on("pageerror", (e) => wrong.push(e.message));
      await bare.route(/assets\//, (route) => (asked.push(route.request().url()), route.abort()));
      await bare.goto(pathToFileURL(path.resolve(process.argv[2])).href);
      await bare.locator("#file").setInputFiles(process.argv[3]);
      await bare.locator("#viewer").waitFor({ timeout: 40000 });
      await bare.waitForTimeout(500);
      assert(asked.some((u) => /maps/.test(u)) && asked.some((u) => /icons/.test(u)));
      assert.deepEqual(await bare.evaluate(() => [terrain, $("density").checked, $("notice").hidden, $("art").disabled]),
        [null, true, true, true]);
      assert.deepEqual(wrong, []);
      console.log("PASS");
      return;
    }
    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 },
      locale: "tr-TR",
    });
    const errors = [],
      remote = [];
    page.on("request", (req) => {
      if (/^https?:/.test(req.url())) remote.push(req.url());
    });
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") console.error(m.text());
    });
    const home = pathToFileURL(path.resolve(process.argv[2])).href;
    // Browser language first, then the link, then the saved choice. Unknown ones give English.
    const heading = () => page.locator("h1").textContent();
    await page.goto(home + "?lang=xx");
    assert.match(await heading(), /yeniden izle/);
    await page.goto(home + "?lang=de");
    assert.match(await heading(), /noch einmal/);
    // A choice in the menu beats the link, also after a reload.
    await page.locator("#language").selectOption("en");
    await page.reload();
    assert.match(await heading(), /Watch your Squad match/);
    await page.evaluate(() => localStorage.clear());
    await page.goto(home);
    assert.match(await heading(), /yeniden izle/);
    await page.locator("#language").selectOption("ru");
    assert.match(await heading(), /Пересмотрите/);
    assert.equal(await page.locator("html").getAttribute("lang"), "ru");
    await page.reload();
    assert.match(await heading(), /Пересмотрите/);
    await page.locator("#language").selectOption("tr");
    // Every language fits a phone, and blocked storage does not stop the page.
    const phone = await browser.newContext({ viewport: { width: 390, height: 760 }, locale: "pt-BR" });
    await phone.addInitScript(() =>
      Object.defineProperty(window, "localStorage", { get() { throw new DOMException("blocked", "SecurityError"); } }));
    const small = await phone.newPage();
    small.on("pageerror", (e) => errors.push("phone: " + e.message));
    await small.goto(home);
    assert.match(await small.locator("h1").textContent(), /Watch your Squad match/);
    for (const code of ["tr", "en", "de", "ru"]) {
      await small.locator("#language").selectOption(code);
      assert(await small.evaluate(() => document.documentElement.scrollWidth <= 390), code + " overflows");
      assert(!(await small.locator("body").innerText()).match(/\b(ui|home|guide|error)\.\w/), code + " shows a key");
    }
    await phone.close();
    await page.locator("#help").click();
    assert(await page.locator("#guide").isVisible());
    await page.locator("#closeHelp").click();
    await page.locator("#recordOpen").click();
    assert.match(await page.locator("#record").innerText(), /AllowPublicClientsToRecord=true/);
    await page.locator("#record .close").click();
    // The sample is a whole match without names, opened without any connection.
    if (assets) {
      await page.locator("#sample").click();
      await page.locator("#viewer").waitFor({ timeout: 20000 });
      assert.deepEqual(await page.evaluate(() => [$("names").disabled, Object.values(match.players).some((p) => p.alias), overview.players.length > 60, statusNow[0]]),
        [true, false, true, undefined]);
      // A link leads to the same place and soldier, and a changed or broken one opens the match from the start.
      await page.evaluate(() => {
        playing = false;
        jump(600000);
        focusUnit([...personAt.values()].find((a) => a.side));
      });
      await page.locator("#momentOpen").click();
      await page.locator("#copyLink").click();
      const link = await page.locator("#momentLink").inputValue();
      assert.match(link, /^https:\/\/thenoban\.github\.io\/open-replay\/#sample=\w+&t=600\.0&x=-?\d+&y=-?\d+&z=[\d.]+&u=\d+$/);
      const spot = await page.evaluate(() => [shown.panX, shown.panY, shown.zoom / shown.fit, shown.selected.id]);
      await page.locator("#moment .close").click();
      const arrive = async (hash, fresh) => {
        if (fresh) await page.goto("about:blank");
        await page.goto(home + hash);
        await page.waitForFunction(() => !$("viewer").hidden && !landing, null, { timeout: 20000 });
        return page.evaluate(() => { playing = false; return [time, panX, panY, zoom / match.fit, selected?.id]; });
      };
      const near = (now) => assert(now[0] >= 600000 && now[0] < 615000 && now[4] === spot[3] && Math.abs(now[3] - spot[2]) < 0.02, JSON.stringify([now, spot]));
      near(await arrive(new URL(link).hash, true));
      await page.evaluate(() => jump(0));
      near(await arrive(new URL(link).hash.replace("t=600.0", "t=601.0")));
      for (const hash of ["#sample", "#sample=old&t=600", new URL(link).hash.replace(/&.*/, "&t=x&x=1e99&y=&z=-5&u=__proto__")]) {
        const now = await arrive(hash, true);
        assert(now[0] < 15000 && now.slice(1, 4).every(Number.isFinite) && now[4] === undefined, hash + JSON.stringify(now));
      }
      await page.goto("about:blank");
      await page.goto(home);
    }
    await page.locator("#previewPlay").click();
    await page.waitForFunction(() => Number(document.querySelector("#previewSeek").value)>22.1);
    await page.locator("#previewPlay").click();
    const file = page.locator("#file");
    await file.setInputFiles({
      name: "bad.replay",
      mimeType: "application/octet-stream",
      buffer: Buffer.alloc(90),
    });
    await page.waitForFunction(
      () =>
        document.querySelector("#status").textContent.includes("v7 kapsayıcı"),
      null,
      { timeout: 5000 },
    );
    await page.locator("#language").selectOption("en");
    assert.match(await page.locator("#status").textContent(), /not a Squad replay/);
    await page.locator("#language").selectOption("tr");
    for (const f of process.argv.slice(3)) {
      await file.setInputFiles(f);
      await page.waitForFunction(
        () =>
          !document.querySelector("#viewer").hidden ||
          (!document.querySelector("#select").hidden &&
            document.querySelector("#status").textContent),
        null,
        { timeout: 30000 },
      );
      assert.equal(await page.locator("#status").textContent(), "");
      await page.locator("#play").click();
      await page.locator("#seek").evaluate((el) => {
        el.value = el.max * 0.51;
        el.dispatchEvent(new Event("input"));
      });
      // The game's own map becomes the ground by itself and covers everyone on it.
      if (assets && (await page.evaluate(() => !!extent))) {
        await page.waitForFunction(() => terrain?.naturalWidth === 4096, null, { timeout: 15000 });
        assert.deepEqual(await page.evaluate(() => [$("art").checked, $("density").checked]), [true, false]);
        const ground = await page.evaluate(() => {
          const [x, y, w, h] = extent;
          let inside = 0, all = 0;
          for (const { points: p } of match.tracks)
            for (let i = 0; i < p.length; i += 60, all++)
              if (p[i + 1] >= x && p[i + 1] <= x + w && p[i + 2] >= y && p[i + 2] <= y + h) inside++;
          return inside / all;
        });
        assert(ground > 0.999, "Outside the map: " + ground);
        // Every vehicle of the match has an icon, and every known role too.
        await page.waitForFunction(() => match.tracks.every((a) => !a.vehicle || picture(classIcon(a.name), "#fff")));
        assert(await page.evaluate(() => Object.keys(atlas.roles).every((k) => replayLanguages.en["kit." + k])));
      }
      assert(await page.locator("#overview").isVisible());
      const sum = await page.evaluate(() => ({
        last: match.sides.map((s) => String(overview.final.scores[s])),
        fights: overview.fights.length, moments: overview.moments.length,
        players: overview.players.length,
        aliases: Object.values(match.players).map((p) => p.alias).filter((n) => n?.length > 3),
      }));
      assert.deepEqual(await page.locator("#score b").allTextContents(), sum.last);
      assert.equal(await page.locator("#moments button").count(), sum.moments);
      assert.equal(await page.locator("#keyMoments button").count(), sum.moments);
      assert.deepEqual(await page.locator("#teams span").count(), sum.last.length);
      assert.equal(await page.locator("#players tbody tr").count(), 10);
      await page.locator("#unitsTab").click();
      await page.locator("#boardMode").click();
      const shown = await page.evaluate(() => {
        const text = document.querySelector("#viewer").textContent;
        return [...document.querySelectorAll("#viewer [title]")].reduce((all, el) => all + el.title, text);
      });
      assert.deepEqual(await page.evaluate(() => ["Front_Wheel", "Rear_wheel", "wheel_L2"].map((name) => partText({ kind: "wheel", name }))),
        ["Ön tekerlek", "Arka tekerlek", "Sol tekerlek 2"]);
      assert(!sum.aliases.some((n) => n.length > 5 && shown.includes(n)), "Names must stay hidden by default");
      await page.locator("#morePlayers").click();
      assert.equal(await page.locator("#players tbody tr").count(), sum.players);
      const board = await page.evaluate(() => ({ winner: overview.final.winner,
        kills: Object.values(overview.totals).reduce((n, t) => n + (t.kills || 0), 0) }));
      assert((await page.locator("#score").innerText()).includes(board.winner + " kazandı"));
      const kills = await page.locator("#players tbody tr td:nth-child(2)").allTextContents();
      assert.equal(kills.reduce((n, v) => n + (Number(v) || 0), 0), board.kills);
      await page.locator("#players [data-sort=deaths]").click();
      const order = (await page.locator("#players tbody tr td:nth-child(3)").allTextContents()).map((v) => v === "–" ? -1 : Number(v));
      assert.deepEqual(order, [...order].sort((a, b) => b - a));
      // Another language keeps the clock, the sorting, the filter and the selected event.
      const keep = () => page.evaluate(() => [time, sortKey, allPlayers, panX, zoom, filtered.length,
        selected?.id, filtered.indexOf(focusEvent), current, $("filter").value,
        document.querySelectorAll("#players tbody tr").length]);
      await page.locator("#eventTab").click();
      await page.locator("#filter").selectOption("down");
      await page.locator("#events button").nth(20).click();
      const before = await keep();
      for (const [code, word] of [["de", "Verwundet"], ["ru", "Ранение"], ["en", "Wounded"], ["tr", "Yaralanma"]]) {
        await page.locator("#language").selectOption(code);
        assert.deepEqual(await keep(), before, code);
        assert((await page.locator("#events .current").textContent()).includes(word));
        assert((await page.locator("#detail").innerText()).startsWith(word));
        assert(!(await page.locator("#viewer").evaluate((el) => el.textContent))
          .match(/\b(unit|event|hab|base|take|moment|contact|kit|tally)\.[a-z]|undefined|NaN|\{\w+\}/));
      }
      await page.locator("#filter").selectOption("");
      // The raw contact panel keeps its filter, its choice and its place.
      if (await page.evaluate(() => match.contacts.some((x) => x.shot && tracks.get(x.target)?.vehicle))) {
        await page.locator("#zoneTab").click();
        await page.locator("#advanced summary").click();
        await page.locator("#projectiles input").check();
        await page.locator("#projectiles select").selectOption({ index: 2 });
        const panel = () => page.evaluate(() => {
          const box = $("projectiles"), pick = box.querySelector("select");
          return [box.querySelector("input").checked, pick.value, pick.length,
            box.querySelector("button").closest("div").hidden, time, zoom, match.contacts.indexOf(selectedContact)];
        });
        const chosen = await panel();
        assert(chosen[1] !== "" && !chosen[3]);
        await page.locator("#language").selectOption("ru");
        assert.deepEqual(await panel(), chosen);
        assert.match(await page.locator("#projectiles").innerText(), /Разница/);
        await page.locator("#language").selectOption("tr");
        await page.locator("#advanced summary").click();
      }
      // Shortcuts work after the timeline and a menu were used with the mouse.
      const now = () => page.evaluate(() => [time, playing]);
      await page.evaluate(() => { playing = false; });
      await page.locator("#seek").click();
      const [clicked] = await now();
      await page.keyboard.press("ArrowRight");
      assert.equal((await now())[0], Math.min(clicked + 10000, await page.evaluate(() => match.duration)));
      await page.keyboard.press("Space");
      assert.equal((await now())[1], true);
      await page.keyboard.press("Space");
      assert.equal((await now())[1], false);
      assert.match(await page.locator("#seek").getAttribute("aria-valuetext"), /^\d+:\d\d$/);
      // One press after clicking the play button toggles once.
      await page.locator("#play").click();
      assert.equal((await now())[1], true);
      await page.keyboard.press("Space");
      assert.equal((await now())[1], false);
      // Messages follow the language, and loading text is gone once the match is open.
      await page.evaluate(() => notice("error.mapType"));
      await page.locator("#language").selectOption("de");
      assert.match(await page.locator("#notice").textContent(), /Wähle/);
      assert.equal(await page.locator("#status").textContent(), "");
      await page.locator("#language").selectOption("tr");
      // Space opens a tab reached with the keyboard, but still plays after a mouse click.
      await page.locator("#eventTab").click();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Space");
      assert(!(await page.locator("#people").isHidden()));
      assert.equal((await now())[1], false);
      await page.locator("#eventTab").click();
      await page.keyboard.press("Space");
      assert.equal((await now())[1], true);
      await page.keyboard.press("Space");
      await page.locator("#unitsTab").click();
      await page.locator("#boardMode").click();
      await page.locator("#morePlayers").click();
      await page.locator("#rosterMode").click();
      await page.locator("#overviewTab").click();
      await page.locator("#overview").evaluate((el) => { el.scrollTop = 0; });
      await page.keyboard.press("k");
      assert(await page.evaluate(() => !document.querySelector("#events").hidden && focusEvent && current >= 0));
      await page.locator("#overviewTab").click();
      await page.locator("#ticketChart").click();
      assert(await page.evaluate(() => Math.abs(time / match.duration - 0.45) < 0.05 && !playing));
      await page.locator("#fit").click();
      if (process.env.CAPTURE_SUMMARY && await page.evaluate(() => !!window.localMaps))
        await page.screenshot({path: process.env.CAPTURE_SUMMARY + (await page.evaluate(() => match.packets)) + ".png"});
      // Clicked and read in one step, because playback starts at once.
      assert(await page.evaluate(() => {
        document.querySelector("#keyMoments .fight").click();
        const f = overview.fights[0];
        return playing && time >= f.start - 3000 && time < f.start && panX === f.x && panY === f.y;
      }));
      await page.waitForFunction(() => time > overview.fights[0].start - 2500);
      await page.locator("#play").click();
      if (process.env.CAPTURE_SUMMARY && await page.evaluate(() => !!window.localMaps)) {
        await page.evaluate(() => jump(overview.fights[0].start + 15000));
        await page.screenshot({path: process.env.CAPTURE_SUMMARY + (await page.evaluate(() => match.packets)) + "-fight.png"});
      }
      const zoneAt = await page.evaluate(() => overview.moments.findIndex((m) => m.kind === "zone"));
      await page.locator("#moments button").nth(zoneAt).click();
      assert(await page.evaluate((i) => time === overview.moments[i].ms, zoneAt));
      const baseAt = await page.evaluate(() => overview.moments.findIndex((m) => m.kind === "base" && m.base.lost));
      await page.locator("#moments button").nth(baseAt).click();
      assert(await page.evaluate((i) => time === overview.moments[i].ms - 2000 && panX === overview.moments[i].base.radio.x, baseAt));
      if (process.env.CAPTURE_SUMMARY && await page.evaluate(() => !!window.localMaps))
        await page.screenshot({path: process.env.CAPTURE_SUMMARY + (await page.evaluate(() => match.packets)) + "-fob.png"});
      await page.locator("#unitsTab").click();
      await page.locator("#boardMode").click();
      await page.locator("#players tbody button").first().click();
      await cardTest(page, errors);
      await page.locator("#cardEvents").click();
      assert(await page.locator("#card").isHidden());
      assert(await page.locator("#resetPlayer").isVisible());
      await page.locator("#resetPlayer").click();
      await page.locator("#filter").selectOption("down");
      const wound = await page.evaluate(() => filtered.findIndex((e) => e[4]?.source && tracks.has(e[1])));
      assert(wound >= 0);
      await page.locator("#events button").nth(wound).click();
      assert((await page.locator("#detail").innerText()).includes("Olası kaynak"));
      const gun = await page.evaluate(() => filtered.findIndex((e) => e[4]?.seated && tracks.has(e[1])));
      assert(gun >= 0);
      await page.locator("#events button").nth(gun).click();
      assert((await page.locator("#detail").innerText()).includes("araç silahı koltuğu"));
      await page.locator("#events button").nth(wound).click();
      await page.locator("#source").click();
      assert(await page.evaluate((i) => selected.id === filtered[i][4].source, wound));
      for (const [type, text] of [["dead", "Öldüren"], ["up", "Canlandıran"]]) {
        await page.locator("#filter").selectOption(type);
        const k = await page.evaluate(() => filtered.findIndex((e) => e[4]?.source && tracks.has(e[1]) && tracks.has(e[4].source)));
        assert(k >= 0);
        await page.locator("#events button").nth(k).click();
        assert((await page.locator("#detail").innerText()).includes(text));
        assert((await page.locator("#tally").innerText()).startsWith("Skor: "));
      }
      if (process.env.CAPTURE_SUMMARY && await page.evaluate(() => !!window.localMaps))
        await page.screenshot({path: process.env.CAPTURE_SUMMARY + (await page.evaluate(() => match.packets)) + "-event.png"});
      await page.locator("#filter").selectOption("");
      await page.locator("#fit").click();
      await page.locator("#zoneTab").click();
      const zones = await page.evaluate(() => match.objectives.length);
      assert(zones > 0);
      assert.equal(await page.locator(".objective").count(), zones);
      assert.equal(await page.locator(".fob").count(), await page.evaluate(() => overview.bases.length));
      const withHab = await page.evaluate(() => baseRows.findIndex((x) => x.base.parts.some((o) => o.marker === "HAB")));
      await page.locator(".fob").nth(withHab).getByText("HAB açıldı").first().click();
      assert((await page.locator(".fob").nth(withHab).innerText()).includes("HAB açık"));
      assert((await page.locator(".fob").nth(withHab).innerText()).includes("Mühimmat"));
      const fallen = await page.evaluate(() => baseRows.findIndex((x) => x.base.lost));
      await page.locator(".fob").nth(fallen).getByText("Düşürüldü").last().click();
      const fell = await page.locator(".fob").nth(fallen).innerText();
      assert(/Söken|Vuran|Sökülürken|Patlama/.test(fell), fell);
      if (process.env.CAPTURE_SUMMARY && await page.evaluate(() => !!window.localMaps))
        await page.screenshot({path: process.env.CAPTURE_SUMMARY + (await page.evaluate(() => match.packets)) + "-fallen.png"});
      await page.locator(".fob").nth(withHab).getByText("HAB açıldı").first().click();
      if (process.env.CAPTURE_SUMMARY && await page.evaluate(() => !!window.localMaps))
        await page.screenshot({path: process.env.CAPTURE_SUMMARY + (await page.evaluate(() => match.packets)) + "-bases.png"});
      assert(await page.evaluate(() => {
        const v = match.tracks.find((a) => a.vehicle && a.claim?.[1] && a.points.length);
        time = Math.max(v.claim[0], v.points[0]);
        focusUnit(v);
        const text = document.querySelector("#role").textContent;
        selected = null;
        paint();
        return /Aracı alan: Manga \d+/.test(text);
      }));
      await page.locator("#fit").click();
      assert(
        await page.evaluate(
          () => zoneRows.length && zoneRows.every((z) => z.xy),
        ),
      );
      assert.deepEqual(await page.evaluate(() => [markTip({ x: 10, y: 20, aim: [100, 90, 0] }).map(Math.round), markTip({ x: 0, y: 0 })]), [[10, 120], null]);
      // Guns turn the short way, hold their last angle over a gap and carry what sits on them.
      assert.deepEqual(await page.evaluate(() => {
        const before = time, rows = gunRows, gun = { base: 180, aim: [0, 350, 0, 1000, 10, 0, 9000, 90, 0] }, top = { on: 7, base: 0, aim: [0, 5, 0] };
        gunRows = { byId: new Map([[7, gun]]) };
        const out = [500, 5000].map((t) => { time = t; return Math.round(gunAngle(gun, 90)); });
        out.push(Math.round(gunAngle(top, 90)));
        time = -1;
        out.push(gunAngle(gun, 90));
        time = before;
        gunRows = rows;
        return out;
      }), [630, 280, 105, null]);
      // The card names stance, weapon and load, and never shows rounds the recording does not have.
      const gear = await page.evaluate(() => {
        const before = time, out = { rounds: 0, zero: 0, prone: 0, load: 0 };
        for (const a of tracks.values()) {
          for (let i = 0; i < (a.hand?.length || 0); i += 2) {
            time = a.hand[i] + 500;
            const held = at(a.hand), w = match.weapons.find((w) => w.id === held), text = gearText(a);
            if (/yaklaşık/.test(text)) out[w.rounds.some((v, k) => k % 3 && v) ? "rounds" : "zero"]++;
          }
          const lie = a.stance?.indexOf(2, 1);
          if (lie % 2 === 1) { time = a.stance[lie - 1]; if (/Yatıyor/.test(gearText(a))) out.prone++; }
          if (a.cargoAmmo) { time = a.cargoAmmo[0]; if (/mühimmat/.test(gearText(a))) out.load++; }
        }
        time = before;
        return out;
      });
      assert(gear.rounds && gear.prone && gear.load && !gear.zero, JSON.stringify(gear));
      // Server rate, ping, lead in a zone and the radio, each against the recorded value.
      const extra = await page.evaluate(() => {
        const before = time, kept = selected, out = {};
        const shown = (t, a) => { time = t; selected = a || null; paint(); };
        const i = match.server.findIndex((v, k) => k % 2 && k > 1);
        shown(match.server[i - 1] + 1);
        out.server = $("server").textContent === "Sunucu " + Math.floor(match.server[i]) && $("server").classList.contains("slow") === match.server[i] < 40;
        for (const a of tracks.values()) {
          const ping = match.players[a.owner]?.ping, k = a.radio?.indexOf(1, 1);
          const j = ping ? ping.findIndex((t, n) => n % 2 === 0 && t > a.points[0] && t < a.end) : -1;
          if (!out.ping && a.side && j >= 0) {
            shown(ping[j], a);
            out.ping = $("health").textContent.endsWith("Ping " + (ping[j + 1] >= 1020 ? "1020+" : ping[j + 1]) + " ms");
          }
          if (!out.radio && k % 2 === 1) { shown(a.radio[k - 1], a); out.radio = $("gear").textContent.endsWith("Telsizi kullanıyor"); }
        }
        time = 5;
        out.lead = [[{ advantage: [0, 3] }, 0], [{ advantage: [0, 0] }, 1], [{}, 1]].map((x) => lead(...x)).join("|");
        shown(before, kept);
        return out;
      });
      assert.deepEqual(extra, { server: true, ping: true, radio: true, lead: ", 3 kişi üstünlük||" });
      const wanted = await page.evaluate(() => [...new Set([...Object.values(markIcons), ...match.marks.map((m) => markLook(m).icon)].filter(Boolean))]);
      for (const name of wanted) assert(require("node:fs").existsSync(path.join(__dirname, "assets/icons", name + ".webp")), "Missing icon " + name);
      // Each kind of mark follows its own switch, and the radio range has one too.
      const drawn = await page.evaluate(() => {
        const before = time, out = {}, pixels = () => {
          // The page may not read its canvas back from a file, so count what it draws.
          let n = 0;
          for (const f of ["fill", "stroke", "drawImage"]) ctx[f] = function (...a) { n++; return CanvasRenderingContext2D.prototype[f].apply(this, a); };
          paint();
          for (const f of ["fill", "stroke", "drawImage"]) delete ctx[f];
          return n;
        };
        const busy = [0.3, 0.5, 0.7].map((f) => f * match.duration)
          .sort((a, b) => match.marks.filter((m) => m.start <= b && b < m.end).length - match.marks.filter((m) => m.start <= a && a < m.end).length)[0];
        time = busy;
        playing = false;
        zoom = match.fit * 2;
        panX = panY = 0;
        const now = match.marks.filter((m) => m.start <= time && time < m.end);
        [panX, panY] = [now[0].x, now[0].y];
        paint();
        for (const id of ["marksLead", "marksTeam", "marksFoe", "reach"]) {
          const all = pixels();
          $(id).click();
          out[id] = all !== pixels() || (id === "reach" ? !overview.bases.some((b) => b.radio.start <= time && time < b.radio.end && Math.abs(X(b.radio.x) - width / 2) < width / 2 && Math.abs(Y(b.radio.y) - height / 2) < height / 2) : !now.some((m) => markLook(m).layer === id && Math.abs(X(m.x) - width / 2) < width / 2 - 30 && Math.abs(Y(m.y) - height / 2) < height / 2 - 30));
          $(id).click();
          out[id] &&= all === pixels();
        }
        time = before;
        $("fit").click();
        return out;
      });
      assert.deepEqual(drawn, { marksLead: true, marksTeam: true, marksFoe: true, reach: true });
      await page.locator("#advanced summary").click();
      await page.locator("#projectiles input").check();
      await page.locator("#projectiles select").selectOption({index: 1});
      const contact = await page.evaluate(() => match.contacts.find(x => tracks.get(x.target)?.vehicle && x.shot));
      assert((await page.locator("#projectiles").innerText()).includes(contact.ref));
      await page.locator("#projectiles button").first().click();
      assert.equal(await page.evaluate(() => time),contact.shot.ms);
      await page.locator("#projectiles button").last().click();
      assert.equal(await page.evaluate(() => time),contact.ms);
      if (process.env.CAPTURE_CONTACT && await page.evaluate(() => !!window.localMaps))
        await page.screenshot({path: process.env.CAPTURE_CONTACT + (await page.evaluate(() => match.packets)) + ".png"});
      await page.locator(".objective div button").first().click();
      assert(await page.evaluate(() => time === zoneRows[0].zone.owner[0]));
      if (await page.locator("#flights").count()) {
        await page.locator("#flights").selectOption({ index: 1 });
        assert(await page.locator("#flight").isVisible());
        await page.locator("#fullPath").check();
        await page.locator("#altitude").click();
        assert(
          await page.evaluate(
            () =>
              Math.abs(
                time - (selected.points[0] + selected.points.at(-6)) / 2,
              ) < 3000,
          ),
        );
        await page.locator("#fullPath").uncheck();
        assert(
          await page.evaluate(() => {
            const r = match.rides.find((r) => tracks.get(r.vehicle)?.air);
            time = r.start;
            focusUnit(tracks.get(r.soldier));
            return activeRide.get(r.player) === r && tracks.has(r.vehicle);
          }),
        );
        await page.evaluate(() => {
          const heli = match.tracks.find((a) => a.air);
          time = heli.points[6 * Math.floor(heli.points.length / 12)];
          focusUnit(heli);
        });
        if (process.env.SCREENSHOTS)
          await page.screenshot({ path: "../v4-flight.png" });
      }
      await page.locator("#fit").click();
      await page.evaluate(() => jump(match.duration * 0.51));
      if (process.env.SCREENSHOTS)
        await page.screenshot({
          path:
            "../v4-zones-" + (await page.evaluate(() => match.layout)) + ".png",
        });
      await page.locator("#eventTab").click();
      const rideCheck = await page.evaluate(() => {
        const now = time;
        const ride = match.rides.find(
          (r) =>
            tracks.has(r.vehicle) &&
            people.get(r.player)?.lives.length > 1 &&
            r.start > 5000,
        );
        if (!ride) return false;
        time = ride.start;
        focusUnit(tracks.get(ride.soldier));
        const ok =
          activeRide.get(ride.player)?.seat === ride.seat &&
          !visible.some((s) => s.a.id === ride.soldier) &&
          crew.get(ride.vehicle)?.includes(ride);
        time = ride.end;
        paint();
        const ended = activeRide.get(ride.player) !== ride;
        time = ride.start;
        paint();
        return ok && ended && activeRide.get(ride.player) === ride;
      });
      assert(rideCheck);
      await page
        .locator("#connections button")
        .filter({ hasText: "Araca geç" })
        .click();
      assert(await page.evaluate(() => selected.vehicle));
      await page.locator("#connections button").first().click();
      assert(await page.evaluate(() => !!selected.owner));
      await page.evaluate(() => {
        const owner = [...people.values()].find(
          (q) =>
            q.lives.filter((a) => at(a.bindings, a.enter) === q.id).length >= 2,
        );
        const lives = owner.lives.filter(
          (a) => at(a.bindings, a.enter) === owner.id,
        );
        focusEvent = null;
        time = lives[0].enter;
        focusUnit(lives[0]);
        jump(lives[1].enter);
        if (selected !== lives[1]) throw Error("Forward follow");
        jump(lives[0].enter);
        if (selected !== lives[0]) throw Error("Reverse follow");
      });
      // Grenades, drones and squads on the map and in the players tab.
      assert.equal(await page.evaluate(() => {
        const before = [time, panX, panY, zoom];
        const drawn = match.air.map((item) => {
          time = item.kind === "uav" ? item.arrived + 5000 : item.start + 1500;
          if (time >= item.end) return true;
          const at = item.kind === "uav" ? uavPlace(item, time) : { x: item.points[1], y: item.points[2] };
          if (item.kind === "uav" && Math.abs(Math.hypot(at.x - item.points[1], at.y - item.points[2]) - item.radius) > 1) return false;
          [panX, panY] = [at.x, at.y];
          let strokes = 0;
          const real = ctx.stroke;
          ctx.stroke = function () { strokes++; return real.call(this); };
          looseFrame();
          ctx.stroke = real;
          return strokes > 0;
        });
        [time, panX, panY, zoom] = before;
        paint();
        return drawn.every(Boolean) && drawn.length === match.air.length;
      }), true);
      await page.locator("#unitsTab").click();
      await page.locator("#squadsMode").click();
      const cards = await page.evaluate(() => [document.querySelectorAll("#squads .squad").length,
        Object.values(match.squads).filter((s) => s.start <= time && time < s.end).length]);
      // At the very end everything still open stays, and a paused list follows the language.
      assert(await page.evaluate(() => {
        const before = time, count = () => (squadTick = -1, paint(), document.querySelectorAll("#squads .squad").length);
        time = match.duration - 1;
        const last = count();
        time = match.duration;
        const end = count();
        time = before;
        paint();
        return last > 0 && last === end;
      }), "Squads at the end");
      await page.locator("#language").selectOption("en");
      assert.match(await page.locator("#squads .squad").first().innerText(), /Squad \d+[\s\S]*Leader|Commander/);
      // Names switched on, language changed, names switched off: none may stay anywhere.
      await page.evaluate(() => { $("names").checked = true; $("names").onchange(); });
      await page.locator("#language").selectOption("tr");
      assert.deepEqual(await page.evaluate(() => {
        const names = Object.values(match.players).map((p) => p.alias).filter((n) => n?.length > 5),
          held = () => names.filter((n) => $("viewer").textContent.includes(n)).length;
        const on = held();
        $("names").checked = false;
        $("names").onchange();
        return [on > 0, held()];
      }), [true, 0]);
      // The list is rebuilt while playing, but never under a pressed button.
      const button = page.locator("#squads .squad button").first();
      const spot = await button.boundingBox();
      await page.mouse.move(spot.x + 5, spot.y + 5);
      await page.evaluate(() => { $("speed").value = "8"; playing = true; });
      await page.mouse.down();
      await page.evaluate(() => (window.pressedOn = document.querySelector("#squads .squad button")));
      await page.waitForTimeout(200);
      assert(await page.evaluate(() => window.pressedOn.isConnected), "Rebuilt under the pointer");
      await page.mouse.up();
      // A leader without a soldier on the map opens the events instead.
      await page.evaluate(() => { tab("units"); peopleView("squads"); });
      await page.waitForFunction(() => !window.pressedOn.isConnected);
      // A release that never arrives must not stop the list for good.
      await page.evaluate(() => {
        document.querySelector("#squads").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, buttons: 1 }));
        window.pressedOn = document.querySelector("#squads .squad button");
      });
      await page.mouse.move(300, 300);
      await page.waitForFunction(() => !window.pressedOn.isConnected, null, { timeout: 5000 });
      await page.evaluate(() => { playing = false; $("speed").value = "1"; peopleView("squads"); tab("units"); });
      // Odd layer names and an aircraft without a radius must not stop the page.
      await page.evaluate(() => {
        const { layer, air } = match, view = [time, panX, panY, zoom];
        match.layer = "constructor_x";
        chooseMap();
        match.air = [{ id: 1, kind: "uav", start: 0, end: 1e9, points: [0, 0, 0, 0, 0, 0] }];
        setupZones();
        if ($("machines")) throw Error("Aircraft without a place");
        paint();
        Object.assign(match, { layer, air });
        chooseMap();
        setupZones();
        [time, panX, panY, zoom] = view;
        paint();
      });
      await page.waitForFunction((bare) => bare || terrain, !!process.env.BARE);
      await page.evaluate(() => paint());
      assert(cards[0] > 5 && cards[0] === cards[1], cards.join());
      assert.match(await page.locator("#squads .squad").first().innerText(), /Manga \d+[\s\S]*kişi[\s\S]*(Lider|Komutan): Oyuncu \d+/);
      if (process.env.CAPTURE_PARTS)
        await page.screenshot({ path: process.env.CAPTURE_PARTS + "squads-" + (await page.evaluate(() => match.packets)) + ".png" });
      await page.locator("#eventTab").click();
      // The switch of a destroyed engine stays on in the recording, the card must not say it runs.
      assert.deepEqual(await page.evaluate(() => {
        const bad = [], before = time;
        for (const a of match.tracks)
          for (const p of (a.parts || []).filter((x) => x.kind === "engine"))
            for (let i = 0; i < p.hp.length; i += 2) {
              if (p.hp[i + 1] > 0 || at(a.engine, p.hp[i]) == null) continue;
              time = p.hp[i];
              selected = a;
              paint();
              if ($("info").innerText.includes(say("unit.engineOn"))) bad.push(a.name);
            }
        selected = null;
        time = before;
        paint();
        return bad;
      }), []);
      // The card of a damaged vehicle lists its parts, and its history jumps to a blow.
      await page.evaluate(() => {
        const hurt = (p) => p.hp.some((v, i) => i % 2 && i > 1 && v < p.hp[i - 2]);
        const a = match.tracks.find((x) => x.vehicle && x.parts?.some(hurt));
        time = a.points[0];
        focusUnit(a);
      });
      const damage = page.locator("#connections select");
      assert.match(await damage.getAttribute("aria-label"), /^Hasar geçmişi \(\d+\)$/);
      const blow = await page.evaluate(() => selected.blows.findIndex((b) => b.parts.length));
      await damage.selectOption(String(blow));
      assert(await page.evaluate((i) => {
        const b = selected.blows[i], rows = [...$("parts").children];
        return time === b.end && !$("parts").hidden && rows.some((r) => r.className) &&
          rows.length === selected.parts.filter((p) => p.hp[0] <= time).length &&
          /Motor/.test($("health").textContent + $("parts").textContent);
      }, blow));
      if (process.env.CAPTURE_PARTS)
        await page.screenshot({ path: process.env.CAPTURE_PARTS + (await page.evaluate(() => match.packets)) + ".png" });
      await page.evaluate(() => focusUnit(match.tracks.find((a) => a.owner && people.get(a.owner)?.lives.length > 1)));
      await page
        .locator("#connections button")
        .filter({ hasText: "Oyuncunun olayları" })
        .click();
      assert(await page.locator("#resetPlayer").isVisible());
      await page.locator("#resetPlayer").click();
      await page.locator("#fit").click();
      await page.evaluate(() => jump(match.duration * 0.51));
      if (process.env.SCREENSHOTS)
        await page.screenshot({
          path: "../v4-" + (await page.evaluate(() => match.layout)) + ".png",
        });
      assert(
        await page.evaluate(() => {
          const now = time;
          const a = {
            points: [
              0, 0, 20, 0, 355, 0, 100, 50, 35, 0, 5, 0, 200, 60, 20, 0, 25, 0,
              2000, 600, 200, 0, 0, 0,
            ],
            end: 2100,
          };
          try {
            time = 50;
            const mid = pose(a);
            time = 100;
            const endpoint = pose(a);
            time = 1500;
            return (
              mid.x >= 0 &&
              mid.x <= 50 &&
              mid.yaw === 360 &&
              endpoint.x === 50 &&
              !pose(a)
            );
          } finally {
            time = now;
          }
        }),
      );
      await page.locator("#filter").selectOption("hit");
      const index = await page.evaluate(() =>
        filtered.findIndex(
          (e) => tracks.has(e[4]?.source) && tracks.has(e[1]) && e[4].bone,
        ),
      );
      if (index >= 0) {
        await page.locator("#events button").nth(index).click();
        assert(await page.locator("#source").isVisible());
        await page.locator("#source").click();
      }
      await page.locator("#fit").click();
      await page.locator("#unitsTab").click();
      await page.locator("#rosterMode").click();
      await page.locator("#roster button").first().click();
      assert(await page.locator("#info").isVisible());
      await page.locator("#layerToggle").click();
      await page.locator("#names").check();
      await page.locator("#names").uncheck();
      await page.locator("#layerToggle").click();
      await page.locator("#eventTab").click();
      await page.locator("#fit").click();
      console.log(
        await page.evaluate(() => [
          match.layer,
          match.samples,
          visible.length,
          match.events.length,
          document.querySelector("#teams").innerText,
        ]),
      );
      assert(await page.evaluate(() => visible.length > 10));
      await page.locator("#filter").selectOption("multi");
      await page.locator("#events button").first().click();
      assert((await page.locator("#tracePath div").count()) >= 2);
      await page.locator("#nextEvent").click();
      assert.equal(await page.evaluate(() => current),1);
      await page.locator("#prevEvent").click();
      assert.equal(await page.evaluate(() => current),0);
      await page.locator("#timebar").hover();
      assert(await page.locator("#tip").isVisible());
      await page.locator("#timebar").dispatchEvent("pointerleave");
      if (process.env.CAPTURE_TRACE && await page.evaluate(() => !!window.localMaps))
        await page.screenshot({path: process.env.CAPTURE_TRACE + (await page.evaluate(() => match.packets)) + ".png"});
      await page.locator("#filter").selectOption("trace");
      await page.locator("#events button").first().click();
      assert((await page.locator("#detail").innerText()).includes("Efekt teması"));
      await page.locator("#filter").selectOption("candidate");
      assert(await page.evaluate(() => filtered.length > 0 &&
        filtered.every(e => e[4].candidates === 1)));
      await page.locator("#events button").first().click();
      assert((await page.locator("#detail").innerText()).includes("Olası atış"));
      assert(await page.evaluate(() => {
        const d = focusEvent[4];
        return [d.hit,d.candidate.shot.origin].every(([x,y]) =>
          X(x) >= 0 && X(x) <= width && Y(y) >= 0 && Y(y) <= height);
      }));
      if (process.env.CAPTURE_FIRE && await page.evaluate(() => !!window.localMaps))
        await page.screenshot({path: process.env.CAPTURE_FIRE + (await page.evaluate(() => match.packets)) + ".png"});
      await page.locator("#layerToggle").click();
      await page.locator("#fire").uncheck();
      await page.locator("#fire").check();
      await page.locator("#layerToggle").click();
      await page.locator("#filter").selectOption("down");
      await page.locator("#events button").first().click();
      await page.locator("#fit").click();
      await page.locator("#next").click();
      await page.locator("#speed").selectOption("4");
      await page.locator("#play").click();
      const old = await page.evaluate(() => time);
      await page.waitForFunction((t) => time > t + 100, old);
      await momentTest(page);
      await shareTest(page, file);
      await page.setViewportSize({ width: 390, height: 760 });
      await page.locator("#layerToggle").click();
      assert(await page.locator("#mapFile").isVisible());
      await page.keyboard.press("Escape");
      assert(await page.locator("#layers").isHidden());
      assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= 390),
      );
      await page.setViewportSize({ width: 360, height: 760 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= 360), "Too wide at 360 px");
      for (const [w, h] of [[360, 640], [390, 760]]) {
        await page.setViewportSize({ width: w, height: h });
        assert(await page.evaluate(() => {
          focusUnit([...personAt.values()].find((a) => a.side));
          return $("fit").getBoundingClientRect().bottom <= $("follow").getBoundingClientRect().top && !$("info").hidden && !$("follow").hidden;
        }), "Map buttons do not fit next to a selected soldier at " + w);
      }
      // The play button stays in view on low screens, also below the card of a selected soldier.
      for (const [w, h] of [[360, 560], [360, 640], [390, 760]]) {
        await page.setViewportSize({ width: w, height: h });
        for (const unit of [false, true])
          assert(await page.evaluate((on) => {
            if (on) focusUnit([...personAt.values()].find((a) => a.side));
            else $("fit").click();
            return $("play").getBoundingClientRect().bottom <= innerHeight && map.clientHeight >= 110;
          }, unit), "Play button out of view at " + w + "x" + h);
        await page.locator("#momentOpen").click();
        assert(await page.evaluate(() => $("moment").scrollWidth <= $("moment").clientWidth && $("moment").getBoundingClientRect().right <= innerWidth));
        await page.locator("#moment .close").click();
      }
      await page.locator("#fit").click();
      for (const code of ["en", "de", "ru", "tr"]) {
        await page.locator("#language").selectOption(code);
        for (const [button, view] of [["zoneTab", "zones"], ["unitsTab", "board"], ["overviewTab", "overview"]]) {
          await page.locator("#" + button).click();
          if (view === "board") await page.locator("#boardMode").click();
          assert.deepEqual(await page.evaluate((id) => [document.documentElement.scrollWidth <= 390,
            $(id).scrollWidth <= $(id).clientWidth, $("tabs").scrollWidth <= $("tabs").clientWidth,
            $("controls").scrollWidth <= $("controls").clientWidth], view), [true, true, true, true], code + " " + view);
        }
      }
      if (process.env.CAPTURE_SUMMARY && await page.evaluate(() => !!window.localMaps))
        await page.screenshot({path: process.env.CAPTURE_SUMMARY + (await page.evaluate(() => match.packets)) + "-390.png"});
      await page.setViewportSize({ width: 1280, height: 800 });
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
    console.log("PASS");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
