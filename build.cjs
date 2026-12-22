// Optional packaging tool. No installation or external resources.
const fs = require("node:fs"),
  path = require("node:path");
const read = (name) =>
  fs.readFileSync(path.join(__dirname, name), "utf8").replace(/^\uFEFF/, "");
// Everything index.html loads ends up in the single file, new languages included.
const html = read("index.html")
  .replace(/<link rel="stylesheet" href="([^"]+)" \/>/, (_, file) => "<style>" + read(file) + "</style>")
  .replace(/<script src="([^"]+)"><\/script>/g, (_, file) => {
    const js = read(file);
    if (/<\/script/i.test(js)) throw Error("inline closing tag in " + file);
    return "<script>" + js + "</script>";
  });
if (/<script src=|<link rel="stylesheet"/.test(html)) throw Error("Missing input");
fs.writeFileSync(
  path.join(__dirname, "OpenReplay.html"),
  "\uFEFF<!--\n" + read("LICENSE") + "\n-->\n" + html,
);
