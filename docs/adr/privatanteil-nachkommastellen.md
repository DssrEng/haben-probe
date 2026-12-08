---
title: "Entscheidung: Privatanteil mit zwei Nachkommastellen"
description: >-
  Entscheidung zu #2623: Der Privatanteil ist 0,01 bis 99,99 % mit höchstens zwei Nachkommastellen. Haben rundet einen
  eingetippten Satz nicht selbst, mehr Stellen melden das Ergebnis, und gespeichert bleibt der Betrag, nicht der Satz.
---

# Entscheidung: Privatanteil mit zwei Nachkommastellen

**Status:** umgesetzt in [#2723](https://github.com/Speicherstadt/haben/pull/2723), Entscheidung der Maintainer vom 08.12.2026.
**Bezug:** [Rundung des Privatanteils](privatanteil-rundung.md), [Position gehört zu einer Position](positionen-parent-id.md), [Belege: Privatanteil](../belege.md#privatanteil), [Privatanteile in den Firmendaten](../einrichtung.md#privatanteile), [#2623](https://github.com/Speicherstadt/haben/issues/2623).

**Anlass:** Der Privatanteil eines Belegs ließ sich nur in ganzen Prozent erfassen. Wer beruflich und privat nach Köpfen oder nach Tagen teilt, kommt auf Brüche, etwa 81,63 % privat. Mit 82 % verschiebt sich die Entnahme um Cents. Für die private Nutzung verlangt UStAE 15.2c Abs. 2 nur eine sachgerechte Schätzung und nennt keine Regel für den Satz oder seine Rundung.

**Entscheidung:**

- Der Satz reicht von 0,01 bis 99,99 % und hat höchstens zwei Nachkommastellen; das ist eine Festlegung von Haben. Am Beleg und in den Firmendaten gilt derselbe Bereich, in den Firmendaten einschließlich 100 %.
- Haben rundet einen eingetippten Satz nicht selbst. Wer mehr Stellen eingibt, sieht am Feld das Ergebnis, etwa „Höchstens zwei Nachkommastellen. Betrieblich 18,37 %, privat 81,63 %.“, und die Eingabe bleibt stehen. Für den Weg über die API gilt dasselbe: Eine Vorgabe mit mehr als zwei Nachkommastellen lehnt die Prüfung ab — 81,639 wird nicht zu 81,64 —, statt sie still zu runden.
- Gespeichert bleibt der Betrag der Entnahme, nicht der Satz ([Position gehört zu einer Position](positionen-parent-id.md)). Der Rückrechner (`privatanteilInProzent`) findet beim Öffnen weiter nur ganze Prozent, die nach B2 genau die gespeicherten Beträge ergeben. Einen Satz mit Nachkommastellen sucht Haben nicht aus den Beträgen.
- Gerundet wird weiter in einem Schritt: der Satz als Zahl, die Beträge nach B2 ([Rundung des Privatanteils](privatanteil-rundung.md)). An der Rundung der Beträge ändert diese Entscheidung nichts.

**Folgen:**

- Eine Entnahme zu 81,63 % öffnet nach dem Speichern als Betrag, außer ein ganzer Prozentsatz ergibt dieselben Beträge (bei 1,00 € sind das 82 %). Das Prozentfeld zeigt den Satz, den der Betrag ergibt, mit dem Hinweis „Gilt als Betrag“. Bei 34,99 € sind das 81,62 %, weil 28,56 € gerundet sind. Bloßes Speichern verschiebt keinen Cent.
- Das ist ein Übergang: Mit der Fläche an der Entnahme ([#2721](https://github.com/Speicherstadt/haben/issues/2721)) ist gespeichert, woraus der Satz entsteht.
- Vorgaben in den Firmendaten dürfen Kommastellen haben, etwa 81,63 %. Die Auslesung spaltet sie mit derselben Regel ab. Die Spalte `private_share` am Beleg bleibt ganzzahlig, weil dort nur das bisherige Formular schreibt.
- Die Firmendaten ändern ihr Exportformat nicht (`SETTINGS_EXPORT_VERSION` bleibt 18): Ein ganzzahliger Satz bleibt, wie er ist.
- Ein Rückschritt auf ein älteres Image scheitert an einer Vorgabe wie 81,63 %, weil dessen Prüfung ganze Prozent verlangt.

**Was die Quellen nicht hergeben:** UStAE 15.2c Abs. 2 verlangt für die private Nutzung eine sachgerechte Schätzung, aber keine Regel für den Satz und keine Rundung. UStAE 15.17 Abs. 3 Satz 6 (zwei Nachkommastellen) gilt für die Vorsteueraufteilung nach § 15 Abs. 4 UStG bei teils steuerfreien Umsätzen und wird hier nicht herangezogen. Zwei Nachkommastellen sind deshalb eine Festlegung von Haben.

**Quellen:**

- [§ 15 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)
- [UStAE beim BMF](https://www.bundesfinanzministerium.de/Web/DE/Themen/Steuern/Steuerarten/Umsatzsteuer/Umsatzsteuer_Anwendungserlass/umsatzsteuer_anwendungserlass.html): 15.2c Abs. 2
- [#2623](https://github.com/Speicherstadt/haben/issues/2623), [#2723](https://github.com/Speicherstadt/haben/pull/2723)
