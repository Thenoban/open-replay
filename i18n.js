// Texts live in lang/*.js. This file picks a language and fills the page.
let language = "en";
const languages = () => Object.keys(globalThis.replayLanguages);
// The first supported wish wins: link, saved choice, browser list, English.
function pickLanguage(query, saved, list) {
  for (const wish of [query, saved, ...(list || [])]) {
    const code = String(wish || "").toLowerCase().split("-")[0];
    if (languages().includes(code)) return code;
  }
  return "en";
}
const locale = () => globalThis.replayLanguages[language]._locale;
const fmt = (n, digits) =>
  Number(n).toLocaleString(
    locale(),
    digits == null ? undefined : { minimumFractionDigits: digits, maximumFractionDigits: digits },
  );
const pct = (share) =>
  new Intl.NumberFormat(locale(), { style: "percent", maximumFractionDigits: 0 }).format(share);
// {n} is a formatted count and picks the plural form. Other values, such as ids, stay as given.
function say(key, values = {}) {
  const texts = globalThis.replayLanguages[language];
  let text = texts[key] ?? (key.startsWith("error.") ? texts["error.damaged"] : key);
  if (typeof text === "object")
    text = text[new Intl.PluralRules(locale()).select(values.n)] ?? text.other;
  return text.replace(/\{(\w+)\}/g, (_, name) => (name === "n" ? fmt(values.n) : values[name]));
}
function setLanguage(code) {
  language = code;
}
function translatePage() {
  document.documentElement.lang = language;
  document.title = say("ui.title");
  document.body.dataset.drop = say("ui.drop");
  for (const [attribute, target] of [
    ["i18n", null],
    ["i18n-title", "title"],
    ["i18n-label", "aria-label"],
    ["i18n-placeholder", "placeholder"],
    ["i18n-group", "label"],
  ])
    for (const el of document.querySelectorAll("[data-" + attribute + "]")) {
      const text = say(el.getAttribute("data-" + attribute));
      if (target) el.setAttribute(target, text);
      else el.textContent = text;
    }
}
if (typeof module !== "undefined")
  module.exports = { say, fmt, pct, pickLanguage, setLanguage };
