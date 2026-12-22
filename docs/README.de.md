# Open Replay

Sieh dir dein Squad-Match im Browser auf einer 2D-Karte noch einmal an. Open Replay liest die `.replay`-Datei, die das Spiel aufzeichnet, und zeigt, woher die Teams kamen, wo die Gefechte ausbrachen und wann das Match kippte.

**[Player öffnen](https://thenoban.github.io/open-replay/?lang=de)**

[English](../README.md) | [Türkçe](README.tr.md) | [Русский](README.ru.md)

![Der Player während eines Matches: Karte, Tickets, wichtige Momente und Zeitleiste](player.png)

## So geht es

1. Finde deine Aufnahme. Unter Windows speichert das Spiel Aufnahmen in `%LOCALAPPDATA%\SquadGame\Saved\Demos`.
2. Öffne die Seite und wähle die Datei aus oder lege sie auf der Seite ab. Das Einlesen dauert einige Sekunden.
3. Klicke auf einen wichtigen Moment oder wähle auf der Karte einen Soldaten, um ihm zu folgen.

Für die Nutzung ohne Internet lade [`OpenReplay.html`](../OpenReplay.html) herunter und öffne die Datei. Sie enthält den ganzen Player.

## Datenschutz

Die Datei wird in deinem Browser gelesen und nicht hochgeladen. Es gibt kein Konto und kein Tracking. Die Seite speichert nur die gewählte Sprache. Spielernamen bleiben verborgen, bis du sie unter Ebenen einschaltest.

## Grenzen

- Getestet mit Squad 10.6.0 und 10.7.1. Aufnahmen anderer Versionen öffnen sich mit einem Hinweis, einzelne Angaben können fehlen oder falsch sein.
- Getestet mit drei Aufnahmen: eine auf Tallil Outskirts, zwei auf einem Gorodok-Layer mit Mods. Andere Karten und Mods sind nicht getestet.
- Getestet in Chrome unter Windows. Dateien dürfen bis zu 512 MiB groß sein.
- Kartenbilder sind nicht enthalten, weil sie zum Spiel gehören. Für Tallil und Gorodok kannst du ein eigenes Kartenbild laden.
- Einige Werte sind Schätzungen und so gekennzeichnet. Nutze die Ergebnisse nicht als alleinigen Beweis für einen Bann.

Hinweise zu weiteren Sprachen und zur Entwicklung stehen in der [englischen Fassung](../README.md#add-a-language).

Lizenz: [MIT](../LICENSE). Dies ist ein unabhängiges Community-Projekt ohne Verbindung zu Offworld Industries.
