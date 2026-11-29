---
title: "Entscheidung: Die Suche bleibt in PostgreSQL"
description: >-
  Entscheidung zu #1051: Die Schnellsuche bleibt in PostgreSQL statt in einem eigenen Suchdienst; Messwerte mit den
  Mengen aus #617, Regeln für schnelle Abfragen und wann neu bewertet wird.
---

# Entscheidung: Die Suche bleibt in PostgreSQL

**Status:** umgesetzt mit dem Pull Request zu [#1051](https://github.com/Speicherstadt/haben/issues/1051).
**Bezug:** [Schnellsuche](../architektur.md#schnellsuche), [Suchen](../suche.md), [#617](https://github.com/Speicherstadt/haben/issues/617) (Technik der Schnellsuche), [#1038](https://github.com/Speicherstadt/haben/pull/1038) (erste Messwerte), [#2075](https://github.com/Speicherstadt/haben/issues/2075) (Positionen und Texte), [#2160](https://github.com/Speicherstadt/haben/issues/2160) (Textebene der PDFs).

**Anlass:** Mit jedem neuen Bereich kam die Frage, ob ein eigener Suchdienst (Elasticsearch, Meilisearch, Typesense, Redis Search o. Ä.) besser wäre.

**Entscheidung:**

- **Kein eigener Suchdienst.** Die Schnellsuche fragt die Tabellen selbst ab: Trigramm-Indizes (`pg_trgm`) über `haben_unaccent` für Text, btree-Indizes für Betrag und Datum. Ein Suchdienst bräuchte eine Kopie der Finanz- und Personendaten außerhalb der gesperrten Datenbank. Diese Kopie kann vom Stand der Datenbank abweichen (GoBD), braucht eigene Rechte für die Steuerberatung, eigenes Backup und eigene Verschlüsselung, und auf einem kleinen Server stünde sie neben PostgreSQL im Wettbewerb um dieselben Kerne. Auch eine Erweiterung wie ParadeDB (`pg_search`) kommt nicht in Frage: Sie steckt nicht im offiziellen Image, Haben müsste je Version von PostgreSQL ein eigenes bauen (#617).
- **Ziel:** p95 unter 100 ms je Eingabe mit den Mengen aus #617 und #1038: 5.000 Kontakte, 10.000 Rechnungen mit je drei Positionen, 2.000 Angebote, 20.000 Belege mit Positionen, 100.000 Bankumsätze und 100.000 Buchungen. Gemessen wird allein und mit zwei Nutzern gleichzeitig.
- **Regeln für die Abfragen**, die das Ziel halten:
    - Jede Bedingung trifft einen Index, auch das Datum, wo die Tabelle groß werden kann.
    - Bedingungen über eine andere Tabelle (Ansprechpartner, Positionen, Buchungszeilen) stehen nicht im `OR`, sondern als eigene Abfrage von Ids (`inEinerVon` in `lib/search.ts`). Ein `OR` mit Unterabfrage lässt PostgreSQL jede Zeile der Tabelle lesen und mit `haben_unaccent` prüfen.
    - Trifft ein Teil sehr viele Zeilen, etwa ein Konto wie 1200 in fast jeder Buchung, holt er nur die neuesten so vielen, wie die Suche zeigt.

**Messung** (`apps/web/src/server/functions/search-messung.test.ts`, je Eingabe 40 Läufe, p95 in ms). „Vorher“ ist `main` ohne [#2203](https://github.com/Speicherstadt/haben/pull/2203) (Suche in Positionen und Texten) in einer VM mit 2 CPUs. „Nachher“ ist der Stand mit #2203 und den Optimierungen aus #1051, die Datenbank auf 2 CPUs begrenzt. Zwischen beiden Läufen wuchs die VM auf 6 CPUs; mit allen 6 CPUs lag der höchste Wert bei 76,1 ms.

| Eingabe | vorher allein | vorher zwei Nutzer | nachher allein | nachher zwei Nutzer |
| --- | ---: | ---: | ---: | ---: |
| „Bergblick 42“ (seltener Text) | 76 | 155 | 14 | 17 |
| „Gegenseite 42“ (häufiger Text) | 99 | 140 | 13 | 20 |
| „Objekt Nord“ (Text in Positionen) | 61 | 155 | 33 | 72 |
| „Treppenhaus streichen“ (langer Text in Positionen) | 71 | 145 | 41 | 57 |
| „4930“ (Ziffern, ein Konto in jeder Buchung) | 139 | 249 | 18 | 18 |
| „1.190,00“ (Betrag) | 60 | 99 | 7 | 10 |
| „14.11.2024“ (Datum) | 107 | 219 | 9 | 18 |
| „xyzxyz“ (kein Treffer) | 83 | 156 | 10 | 17 |
| „Objekt Nord“, Steuerberatung | 10 | 25 | 35 | 37 |

Vorher durchsuchte die Suche keine Positionen; „Objekt Nord“ fand dort also nichts, und die Steuerberatung fragte weniger ab. Die Zeit ging vor allem an drei Stellen verloren: Datum ohne Index bei Rechnungen und Belegen, das `OR` mit Unterabfrage bei Kontakten und Rechnungen, und das Sammeln aller Buchungen eines häufigen Kontos.

**Neu bewerten,** wenn eines davon eintritt:

- p95 über 100 ms mit den Mengen aus #617, nachdem Index und Abfrage geprüft sind;
- unscharfe Suche (Tippfehler, Synonyme) wird ausdrücklich gewünscht.

Langer Text wie die Textebene der PDFs (#2160) wird zuerst in PostgreSQL gelöst, mit `tsvector`; die Wahl gegenüber Trigrammen hält #2160 in einer eigenen Entscheidung fest.

Die Messung wiederholen: siehe [Tests](../entwicklung.md#tests), `HABEN_SUCHMESSUNG`.
