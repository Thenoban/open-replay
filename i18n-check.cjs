// Every language must offer the same texts, and every text the code asks for must exist.
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const read = (name) => fs.readFileSync(path.join(__dirname, name), "utf8");
for (const file of fs.readdirSync(path.join(__dirname, "lang"))) require("./lang/" + file);
const { say, pct, fmt, pickLanguage, setLanguage } = require("./i18n.js"),
  all = globalThis.replayLanguages,
  codes = Object.keys(all);
for (const file of fs.readdirSync(path.join(__dirname, "lang"))) {
  assert(codes.includes(file.replace(".js", "")), file + " does not register its own language code");
  assert(read("index.html").includes(`src="lang/${file}"`), file + " is not loaded in index.html");
}

const forms = (v) => (typeof v === "string" ? [v] : Object.values(v)),
  slots = (v) => [...new Set(forms(v).join(" ").match(/\{\w+\}/g) || [])].sort();
const base = Object.keys(all.en).sort();
for (const code of codes) {
  assert.deepEqual(Object.keys(all[code]).sort(), base, code + " has other keys than en");
  const need = new Intl.PluralRules(all[code]._locale).resolvedOptions().pluralCategories;
  for (const key of base) {
    const v = all[code][key];
    assert.deepEqual(slots(v), slots(all.en[key]), code + " " + key + " placeholders");
    assert(forms(v).every((s) => typeof s === "string" && s.trim()), code + " " + key + " is empty");
    if (typeof v === "object")
      for (const c of need) assert(v[c], code + " " + key + " lacks the plural form " + c);
  }
}

// Texts used by the page and the player.
const html = read("index.html"), js = read("player.js") + read("moment.js"), decoder = read("decoder.js") + read("pack.js"), used = new Set();
for (const [, key] of html.matchAll(/data-i18n(?:-\w+)?="([^"]+)"/g)) used.add(key);
// Any quoted "family.name" in the player is a text, however it reaches say().
const groups = new Set(base.map((k) => k.split(".")[0]));
for (const [, key] of (js + read("i18n.js")).matchAll(/"(\w+\.\w+)"/g)) if (groups.has(key.split(".")[0])) used.add(key);
for (const [, key] of decoder.matchAll(/"(error\.\w+)"/g)) used.add(key);
for (const key of used) assert(all.en[key], "Missing text: " + key);
const families = [...js.matchAll(/\bsay\(\s*"([\w.]+\.)"\s*\+/g)].map((m) => m[1]);
for (const f of families) assert(base.some((k) => k.startsWith(f)), "Empty family: " + f);
for (const key of base)
  assert(key[0] === "_" || used.has(key) || families.some((f) => key.startsWith(f)), "Unused text: " + key);
// Only comments and the language files may hold translated words.
for (const [name, text] of [["player.js", js], ["decoder.js", decoder], ["index.html", html]])
  assert(!/[çğışöüÇĞİŞÖÜа-яА-Яäß]/.test(text), name + " still holds translated text");

assert.equal(pickLanguage("de", "tr", ["en-US"]), "de");
assert.equal(pickLanguage(null, "ru", ["de-DE"]), "ru");
assert.equal(pickLanguage(null, null, ["pt-BR", "de-AT"]), "de");
assert.equal(pickLanguage("xx", "constructor", ["pt-BR"]), "en");
assert.equal(pickLanguage(null, null, undefined), "en");

const events = (n) => say("tally.kills", { n });
setLanguage("ru");
assert.equal(new Set([1, 2, 5].map((n) => events(n).replace(/\d+/, ""))).size, 3);
assert.equal(events(21).replace("21", "1"), events(1));
assert.equal(events(11).replace("11", "5"), events(5));
setLanguage("tr");
assert.equal(pct(0.5), "%50");
assert.equal(fmt(12297), "12.297");
setLanguage("en");
assert.equal(events(1), "1 kill");
assert.equal(events(0), "0 kills");
assert.equal(pct(0.5), "50%");
assert.equal(say("error.nonsense"), say("error.damaged"));
console.log("PASS i18n " + codes.join(" ") + " · " + base.length);
