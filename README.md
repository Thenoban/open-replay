# Open Replay

Watch your Squad match again on a 2D map, in the browser. Open Replay reads the `.replay` file that the game records and shows where everyone moved, where the fights broke out and when the match turned.

**[Open the player](https://thenoban.github.io/open-replay/)**

[Türkçe](docs/README.tr.md) | [Deutsch](docs/README.de.md) | [Русский](docs/README.ru.md)

![The player during a match: map, tickets, key moments and timeline](docs/player.png)

## How to use it

1. Find your recording. On Windows recordings are in `%LOCALAPPDATA%\SquadGame\Saved\Demos`. No recording? See [below](#get-a-recording), or press **Watch a sample match**.
2. Open the page and choose the file, or drop it on the page. Reading takes a few seconds.
3. Click a key moment, or select a soldier on the map to follow them.
4. Open a player's or a squad's **match card** from the scoreboard, the squad list or the selected soldier, and save it as a picture.
5. Press **Share match** to save the whole match as a small file for others.
6. Press the camera button on the map to save **the current moment** as a picture or as a video of up to one minute. In the sample match you can also copy a link to that moment.

Without a connection, download [`OpenReplay.html`](OpenReplay.html) and open it. It is the whole player in one file. Put the `assets` folder next to it to see the game's maps and icons.

| Key | Action |
|---|---|
| Space | Play or pause |
| ← → | Back or forward 10 seconds |
| J K | Previous or next event |
| F | Fit the map |

## Get a recording

- **As a player:** turn on `Enable auto record multiplayer games` in the game's Replay settings. The server must allow it too, and this is off by default.
- **As a server admin:** set `RecordDemos=true` in `SquadGame/ServerConfig/Server.cfg` to record every match, or `AllowPublicClientsToRecord=true` to let players record. Restart the server. An admin with the access level `Demos` can also use `AdminDemoRec` and `AdminDemoStop`. The recordings are in `SquadGame/Saved/Demos`.

These steps come from the game's settings files and from guides of server hosts, not all of them were tried in the game. One guide says that an admin with auto record turned on must be on the server while `RecordDemos` records.

One recording is enough for everyone in the match, because you can share it as a small file.

## What you can see

- **Overview:** tickets over time, final score, the largest fights, objective changes and lost FOBs.
- **Events:** damage, wounds, deaths, revives and destroyed vehicles, with the source where the recording contains it.
- **Players:** who is on the map now, the squads with their leader, founder and lock, the commander, and the game's own scoreboard.
- **Match card:** the whole match of one player or one squad on one page: downs by weapon, who they met, time in vehicles, what they built, and a line from the first to the last minute. Click a mark to watch that moment.
- **Pictures and videos:** save the map or a match card as a PNG, or a stretch of the match as an MP4 (1280×720, no sound, about 9 MB at most). The video follows the soldier you follow. It is made in your browser, so it needs one that can encode H.264.
- **Small match files:** save a match as an `.openreplay` file. A recording of 343 MB became 5.7 MB. Score, events and match cards stay the same, movements may be off by about 35 cm.
- **Vehicles:** health of the hull and of each part, and what every hit damaged.
- **Grenades, smoke, drones and UAVs:** the way they came and where they went off.
- **Objectives & FOBs:** ownership, ammo, build points, radio health, HAB state, and who built or dug down a FOB.
- **Layers:** labels, trails, shots, hits and a movement density layer. On the game's own maps you can load your own map image.

## Your file stays with you

The page reads the file in your browser and does not upload it. A content security policy blocks connections from the page. There is no account and no tracking. The only thing it stores is the language you chose.

A small match file contains no player names unless you add them when you save it. Player names are hidden until you turn them on under Layers. The picture of a match card names only that player or the members of that squad, never the people they met. Think of other people's privacy before you share a picture with names.

## Limits

- Tested with Squad 10.6.0 and 10.7.1. Recordings from other versions open with a warning, and some details may be missing or wrong.
- Tested with six recordings of full matches: vanilla Tallil Outskirts, Narva, Yehorivka and Al Basrah, and two on a modded Gorodok layer. Other maps and mods may work but have not been tested.
- Full matches were tested with server recordings only. In a player's own recording, soldiers far away from that player may be missing.
- Tested in Chrome on Windows. Files can be up to 1 GiB.
- The maps and icons come from the game and are in the `assets` folder. A page opened from your disk cannot save them, so its pictures and videos come without the game's map and icons. Without that folder the player shows a movement density layer and its own symbols. Maps from mods have no background.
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
