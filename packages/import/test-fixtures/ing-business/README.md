# CSV-Exporte aus ING Business

Aus Issue #2442: zwei Exporte der „Umsatzübersicht“ von ING Business, einmal „für DATEV“ (`datev.csv`) und einmal
„für sevDesk/Lexware“ (`lexware.csv`). Kopfzeilen, Spaltenfolge, Trennzeichen, Anführungszeichen, Datums- und
Zahlenformat, Beträge und Verwendungszwecke sind unverändert, so wie sie im Issue hochgeladen wurden (UTF-8, LF,
ohne BOM). Ob ING beim Download eine andere Kodierung oder CRLF schreibt, lässt sich aus dem Upload nicht ablesen.

Ersetzt: die Namen von Kontoinhaber und Kundin durch erfundene, die IBANs in `datev.csv` durch Test-IBANs mit
gültiger Prüfziffer (`DE41500105170123456789` für das eigene Konto, `DE90500105170987654321` für die Gegenseite).
Die Namen „Max Mustermann“ und „Flyeralarm GmbH“ stehen so im Upload.

- `datev.csv`: eine Abbuchung, −67,16 €, Verwendungszweck nach fester Länge auf die Felder 1 bis 5 verteilt; ohne Trenner
  zusammengesetzt ergibt er den Zweck derselben Buchung in `lexware.csv`
- `lexware.csv`: dieselbe Abbuchung und ein Eingang über 249,00 €; die Gegenseite steht beim Eingang unter
  „Auftraggeber/Zahlungsempfänger“, bei der Abbuchung unter „Empfänger/Zahlungspflichtiger“
