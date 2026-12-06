---
title: "Releases: wie Haben veröffentlicht wird"
description: >-
  Trunk-based Development bei Haben: alles auf main, Versionen als Tags, Release Candidates zum Testen,
  Fixes für die stabile Version ohne langlebige Branches. Welche Version man installiert und warum.
---

# Releases

Haben wird auf einem einzigen Branch entwickelt, `main`. Eine Version ist ein Tag auf einem Stand von
`main`, kein eigener Branch.

## Wann gibt es eine neue Version?

Feste Termine haben wir nicht. Wir veröffentlichen, wenn wir es für einen guten Zeitpunkt halten: wenn
genug Neues zusammengekommen ist, eine Funktion fertig ist, auf die jemand wartet, oder ein Fix raus muss.
Freigeben tut es der Maintainer.

## Welche Version installieren?

| Image-Tag | Was drin ist | Für wen |
| --- | --- | --- |
| `:latest`, `:0.17`, `:0.17.1` | Die fertige Version, getestet als Release Candidate | Alle mit echten Daten |
| `:next`, `:0.18.0-rc.1` | Der Release Candidate der nächsten Version | Testinstanzen mit Backup |
| `:edge` | Ein Stand von `main`, nur von Hand gebaut | Entwicklung |

`:0.17` bekommt nur Fixes, keine neuen Funktionen. Wer Updates selbst steuern will, nimmt diesen Tag
statt `:latest`.

## Das Prinzip

```mermaid
gitGraph
  commit id: "Feature A"
  commit id: "v0.17.0-rc.1" tag: "v0.17.0-rc.1"
  commit id: "v0.17.0" tag: "v0.17.0"
  branch release/0.17
  checkout main
  commit id: "Feature B"
  commit id: "Fix"
  checkout release/0.17
  commit id: "Fix (kopiert)" tag: "v0.17.1"
  checkout main
  commit id: "Feature C"
  commit id: "v0.18.0-rc.1" tag: "v0.18.0-rc.1"
  commit id: "v0.18.0" tag: "v0.18.0"
```

1. **Entwickeln:** Jeder Pull Request geht nach `main`, klein, mit Tests und grüner CI.
2. **Testen:** Der Maintainer taggt einen Release Candidate (`v0.18.0-rc.1`). Er läuft auf Testinstanzen,
   bis er stabil ist. Gefundene Fehler werden auf `main` behoben und kommen als nächster RC.
3. **Veröffentlichen:** Aus dem letzten RC wird die fertige Version (`v0.18.0`, `:latest`).
4. **Notfall:** Ein Fehler in der fertigen Version wird zuerst auf `main` behoben. Ist `main` seitdem
   nur um Fixes gewachsen, kommt einfach `v0.17.1` von dort. Sind schon neue Funktionen auf `main`, zweigt
   ein kurzer Branch `release/0.17` am Tag `v0.17.0` ab, bekommt nur den Fix und wird `v0.17.1`. Nach
   der nächsten fertigen Version wird er nicht mehr gebraucht.

Ob eine Version erst als RC kommt, hängt davon ab, was sie ändert: Migrationen, Festschreibung,
Audit-Log, Siegel und ELSTER immer, eine reine Fix-Version nicht.

## Warum keine langlebigen Branches

Viele Projekte haben einen `develop`-Branch und je Version einen Branch, der über Monate gepflegt wird
(Git Flow). Haben macht das bewusst nicht:

- **Keine Merge-Konflikte zwischen Branches.** Was nicht lange getrennt lebt, muss nicht mühsam
  zusammengeführt werden. Ein Fix landet einmal auf `main` und wird höchstens einmal kopiert.
- **Nichts geht verloren.** Jeder Fix steht zuerst auf `main`, also ist er in jeder späteren Version.
  Bei langlebigen Branches vergisst man leicht, einen Fix zurückzuführen.
- **Getestet wird, was ausgeliefert wird.** Der RC ist derselbe Stand, der danach fertig wird, nicht
  ein Merge aus zwei Branches.
- **Weniger Arbeit.** Es gibt nur eine Version, die gepflegt wird: die neueste fertige. Wer eine ältere
  hat, aktualisiert auf sie.
- **Daten bleiben sicher.** Eine Migration gibt es genau einmal und in einer Reihenfolge. Zwei Branches mit
  eigenen Migrationen könnten eine Datenbank in einen Zustand bringen, den keine Version kennt. Deshalb
  kommt auf `release/*` nie eine Migration; braucht ein Fix eine, kommt die nächste Version als RC.

## Fixes

| Lage | Was passiert | Ergebnis |
| --- | --- | --- |
| RC läuft, Fehler gefunden | Fix auf `main`, nächster RC | `v0.18.0-rc.2` |
| Fertige Version, auf `main` seitdem nur Fixes | Fix auf `main`, Patch von `main` | `v0.17.1` |
| Fertige Version, auf `main` schon neue Funktionen | Fix auf `main`, kopiert nach `release/0.17`, Patch von dort | `v0.17.1` |
| Fix braucht eine Migration | Fix auf `main`, nächste Version als RC | `v0.18.0-rc.1` |

Fixes bekommt nur die neueste fertige Version. Wie ein Release technisch abläuft, steht unter
[Veröffentlichen](entwicklung.md#veröffentlichen).

## Die erste stabile Version

Bis jetzt ist Haben bei 0.x: Jede Version kann noch Umbauten mitbringen. Die erste stabile Version 1.0
kommt noch vor dem Jahreswechsel, spätestens, sobald die Jahreswerte für 2027 drin sind (Lohnsteuer,
Sozialversicherung, ERiC). Ab dann gilt [Semantic Versioning](https://semver.org/lang/de/): Ein Patch
(1.0.1) bringt nur Fixes, ein Minor (1.1.0) neue Funktionen ohne Bruch, ein Major (2.0.0) einen Bruch mit
bestehenden Installationen, mit Anleitung.
