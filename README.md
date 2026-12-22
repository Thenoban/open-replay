# Open Replay

Watch your Squad match again on a 2D map, in the browser. Open Replay reads the `.replay` file that the game records and shows where everyone moved, where the fights broke out and when the match turned.

**[Open the player](https://thenoban.github.io/open-replay/)**

[Türkçe](docs/README.tr.md) | [Deutsch](docs/README.de.md) | [Русский](docs/README.ru.md)

![The player during a match: map, tickets, key moments and timeline](docs/player.png)

## How to use it

1. Find your recording. On Windows the game writes recordings to `%LOCALAPPDATA%\SquadGame\Saved\Demos`.
2. Open the page and choose the file, or drop it on the page. Reading takes a few seconds.
3. Click a key moment, or select a soldier on the map to follow them.

Without a connection, download [`OpenReplay.html`](OpenReplay.html) and open it. It is the whole player in one file. Put the `assets` folder next to it to see the game's maps and icons.

| Key | Action |
|---|---|
| Space | Play or pause |
| ← → | Back or forward 10 seconds |
| J K | Previous or next event |
| F | Fit the map |

## What you can see

- **Overview:** tickets over time, final score, the largest fights, objective changes and lost FOBs.
- **Events:** damage, wounds, deaths, revives and destroyed vehicles, with the source where the recording contains it.
- **Players:** who is on the map now, the squads with their leader, founder and lock, the commander, and the game's own scoreboard.
- **Vehicles:** health of the hull and of each part, and what every hit damaged.
- **Grenades, smoke, drones and UAVs:** the way they came and where they went off.
- **Objectives & FOBs:** ownership, ammo, build points, radio health, HAB state, and who built or dug down a FOB.
- **Layers:** labels, trails, shots, hits and a movement density layer. On the game's own maps you can load your own map image.

## Your file stays with you

The page reads the file in your browser and does not upload it. A content security policy blocks connections from the page. There is no account and no tracking. The only thing it stores is the language you chose.

Player names are hidden until you turn them on under Layers. Think of other people's privacy before you share a screenshot with names.

## Limits

- Tested with Squad 10.6.0 and 10.7.1. Recordings from other versions open with a warning, and some details may be missing or wrong.
- Tested with four recordings of full matches: vanilla Tallil Outskirts, vanilla Narva and two on a modded Gorodok layer. Other maps and mods may work but have not been tested.
- Tested in Chrome on Windows. Files can be up to 512 MiB.
- The maps and icons come from the game and are in the `assets` folder. Without that folder the player shows a movement density layer and its own symbols. Maps from mods have no background.
- Smoke from vehicle launchers and mortars is not shown, because the recording has no object for it. The size of a smoke circle is not a measurement.
- Some values are estimates and the player labels them that way. Do not use the results as the only evidence for a ban.

The method and the measurements behind each value are in the [technical notes](docs/teknik-notlar.tr.md) (Turkish).

## Add a language

1. Copy `lang/en.js` to a file with the language code, for example `lang/fr.js`.
2. Change the code in the first line, `_name` and `_locale`, then translate the texts. Keep the parts in braces such as `{n}`. Texts with `one` and `other` need every plural form of your language, for example `many` in French.
3. Add the script to `index.html` next to the other languages.
4. Run `node i18n-check.cjs`. It reports missing texts, placeholders and plural forms.

## Development

There are no dependencies and there is no build step for the site: open `index.html` or serve the folder. Node.js is needed for the checks.

```
node build.cjs                 # writes OpenReplay.html
node i18n-check.cjs            # texts in all languages
node check.cjs a.replay        # decoder and summary, recordings are optional
node browser-test.cjs OpenReplay.html a.replay   # needs Chrome and playwright-core
```

The browser test expects a recording of a full match. Recordings are not part of this repository.

## License

The code is under the [MIT](LICENSE) license. The images in `assets` are not: they belong to Offworld Industries and are only used here to show recordings of the game. This is an independent community project. It is not affiliated with or endorsed by Offworld Industries. Squad is their trademark.
