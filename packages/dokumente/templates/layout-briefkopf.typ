// Briefkopf (#113): Name und Anschrift des Absenders rechts oben, links oben das Logo, die Anschrift des Empfängers im
// Fensterfeld und rechts daneben die Kerndaten als Liste (Beschriftung grau, Wert linksbündig), dazu eine ruhige
// Tabelle mit feinen Linien und ein Fuß ohne Linie, grau. Vorgabe Inter. Das Raster aus Fensterfeld links und Angaben rechts
// folgt DIN 5008 Form B (Angaben ab 125 mm). Die Akzentfarbe steht nur beim Titel und an der Linie über dem Gesamtbetrag,
// sonst ist das Blatt schwarz auf grau.
#import "layout-basis.typ": *

#show: seite.with(groesse: 9pt, leading: 0.6em, fuss-linie: false)

// Rechte Hälfte: Absender oben, Kerndaten darunter, beide ab 125 mm. Der Feldvertrag liefert Name und Anschrift des
// Absenders nur in author und senderLine; Telefon und E-Mail stehen im Fuß
#let rechts-x = 125mm - links
#let angaben-breite = 210mm - rechts - 125mm
#let angaben = box(width: angaben-breite, context {
  let label(m) = text(fill: muted, m.label)
  // Ein Wert ohne Umbruchstelle (lange Nummer) bekommt Umbruchstellen, statt über den Satzspiegel zu laufen
  let wert(m) = umbrechbar(zusammen(m.value), angaben-breite)
  let spalte = calc.max(0pt, ..d.meta.map(m => measure(label(m)).width))
  let zellen = ()
  for m in d.meta {
    // Passt der Wert nicht neben die längste Beschriftung, steht er in einer eigenen Zeile darunter
    if spalte + 4mm + measure(wert(m)).width <= angaben-breite { zellen += (label(m), wert(m)) } else { zellen += (grid.cell(colspan: 2, label(m)), grid.cell(colspan: 2, wert(m))) }
  }
  grid(columns: (auto, 1fr), column-gutter: 4mm, row-gutter: 2.2mm, ..zellen)
})

// senderLine ist „Name · [Zusatz ·] Straße · PLZ Ort“ (anschrift.ts). Der Feldvertrag liefert die Anschrift nicht einzeln;
// enthält der Name selbst „ · “, würde das Teilen am ersten Trenner ihn doppeln. Darum wird der Name als Präfix abgeschnitten
#let anschrift-zeilen = {
  let praefix = d.author + " · "
  if d.senderLine.starts-with(praefix) { d.senderLine.slice(praefix.len()).split(" · ") } else { d.senderLine.split(" · ").slice(1) }
}
#logo()
#place(top + left, dx: rechts-x, box(width: angaben-breite, {
  semibold(d.author)
  linebreak()
  text(fill: muted, anschrift-zeilen.join(linebreak()))
}))
#anschrift()
#place(top + left, dx: rechts-x, dy: info-oben - oben, angaben)
// Die Liste enthält alle Angaben, auch die Referenzen und die Leitweg-ID; ist sie lang, rückt der Inhalt darunter nach unten
#bis-betreff(ueber: angaben)
#titel(groesse: 13pt, farbe: accent)
#einleitung()
#let kopfzelle(body) = text(fill: muted, body)
#let linien(x, y) = if y == 0 { (bottom: 0.6pt + ink) } else { (bottom: 0.5pt + rule) }
#positionen(kopf: kopfzelle, stroke: linien, inset: (x: 1.6mm, y: 2.6mm), leistung: semibold, pos-farbe: muted)
#summen()
// Zahlung und Hinweise in der rechten Hälfte; ein Zahlungsplan und die Unterschrift brauchen die ganze Breite
#pad(left: if d.at("plan", default: none) == none and d.at("signature", default: none) == none { rechts-x } else { 0mm }, abschluss(kopf: kopfzelle, stroke: linien))
