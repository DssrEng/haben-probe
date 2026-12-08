---
title: "Entscheidung: Privatanteil mit zwei Nachkommastellen"
description: >-
  Entscheidung zu #2623: Der Privatanteil ist 0,01 bis 99,99 % mit höchstens zwei Nachkommastellen. Haben rundet einen
  eingetippten Satz nicht selbst, der Rückrechner findet den Satz aus den Beträgen, und mehr Stellen melden das Ergebnis.
---

# Entscheidung: Privatanteil mit zwei Nachkommastellen

**Status:** umgesetzt in [#2723](https://github.com/Speicherstadt/haben/pull/2723), Entscheidung der Maintainer vom 08.12.2026.
**Bezug:** [Rundung des Privatanteils](privatanteil-rundung.md), [Belege: Privatanteil](../belege.md#privatanteil), [Privatanteile in den Firmendaten](../einrichtung.md#privatanteile), [#2623](https://github.com/Speicherstadt/haben/issues/2623).

**Anlass:** Der Privatanteil eines Belegs ließ sich nur in ganzen Prozent erfassen. Wer beruflich und privat nach Köpfen oder nach Tagen teilt, kommt auf Brüche, etwa 81,63 % privat; mit 82 % verschiebt sich die Entnahme um Cents, und der Rückrechner fand den gespeicherten Satz nicht wieder. Für die private Nutzung verlangt UStAE 15.2c Abs. 2 nur eine sachgerechte Schätzung und nennt keine Regel für den Satz oder seine Rundung.

**Entscheidung:**

- Der Satz reicht von 0,01 bis 99,99 % und hat höchstens zwei Nachkommastellen; das ist eine Festlegung von Haben. Am Beleg und in den Firmendaten gilt derselbe Bereich, in den Firmendaten einschließlich 100 %.
- Haben rundet einen eingetippten Satz nicht selbst. Wer mehr Stellen eingibt, sieht am Feld das Ergebnis, etwa „Höchstens zwei Nachkommastellen. Betrieblich 18,37 %, privat 81,63 %.“, und die Eingabe bleibt stehen. Für den Weg über die API gilt dasselbe: Eine Vorgabe mit mehr als zwei Nachkommastellen lehnt die Prüfung ab — 81,639 wird nicht zu 81,64 —, statt sie still zu runden.
- Der Rückrechner (`privatanteilInProzent`) sucht erst ganze Prozent und danach Hundertstel: Er rechnet den Quotienten in Basispunkten, prüft ihn samt seinen Nachbarn ±3 gegen Netto und Steuer der Entnahme und gibt den Satz zurück, der nach B2 genau die gespeicherten Beträge ergibt. Die Rückrechnung ist damit die Umkehrung der Buchung und keine Schätzung: Wo kein Satz genau diese Beträge ergibt, bleibt es beim Betrag. Ergeben zwei Sätze dieselben Beträge — 1,00 € netto zu 0 % mit 0,82 € privat bei 82 % wie bei 81,63 % —, gewinnt die einfachere Stufe: erst ganze Prozent, dann Hundertstel, innerhalb einer Stufe zuerst der gerundete Wert und dann der kleinere Nachbar. Es gilt also 82 %, nicht 81,63 %.
- Gerundet wird weiter in einem Schritt: der Satz als Zahl, die Beträge nach B2 ([Rundung des Privatanteils](privatanteil-rundung.md)). An der Rundung der Beträge ändert diese Entscheidung nichts.

**Folgen:**

- Eine gespeicherte Entnahme, die zwei Nachkommastellen braucht, öffnet wieder mit ihrem Satz statt als Betrag; bloßes Speichern verschiebt weiter keinen Cent.
- Vorgaben in den Firmendaten dürfen Kommastellen haben, etwa 81,63 %. Die Auslesung spaltet sie mit derselben Regel ab. Die Spalte `private_share` am Beleg bleibt ganzzahlig, weil dort nur das bisherige Formular schreibt.
- Der Satz wird gespeichert statt beim Öffnen erraten: Die Entnahme-Zeile eines Belegs trägt ihn in `document_splits.private_rate` (Basispunkte, ohne Standardwert), die Vorlage eines Dauerbelegs in ihrer Entnahme-Zeile (`rate` in `amounts`, jsonb). Belege aus der Zeit davor rechnet der Rückrechner beim Öffnen zurück.
- Die Firmendaten ändern ihr Exportformat nicht (`SETTINGS_EXPORT_VERSION` bleibt 18): Ein ganzzahliger Satz bleibt, wie er ist.
- Ein Rückschritt auf ein älteres Image scheitert an einer Vorgabe wie 81,63 %, weil dessen Prüfung ganze Prozent verlangt.

**Was die Quellen nicht hergeben:** UStAE 15.2c Abs. 2 verlangt für die private Nutzung eine sachgerechte Schätzung, aber keine Regel für den Satz und keine Rundung. UStAE 15.17 Abs. 3 Satz 6 (zwei Nachkommastellen) gilt für die Vorsteueraufteilung nach § 15 Abs. 4 UStG bei teils steuerfreien Umsätzen und wird hier nicht herangezogen. Zwei Nachkommastellen und die Wahl des nächstliegenden Satzes in Hundertsteln sind deshalb eine Festlegung von Haben.

**Quellen:**

- [§ 15 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)
- [UStAE beim BMF](https://www.bundesfinanzministerium.de/Web/DE/Themen/Steuern/Steuerarten/Umsatzsteuer/Umsatzsteuer_Anwendungserlass/umsatzsteuer_anwendungserlass.html): 15.2c Abs. 2
- [#2623](https://github.com/Speicherstadt/haben/issues/2623), [#2723](https://github.com/Speicherstadt/haben/pull/2723)
