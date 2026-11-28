// Elegant, Fuß rechts (#113) für Mahnungen: Brief links, rechts eine schmale Spalte mit allen Angaben. Oben die Angaben zum Beleg (jede
// Länge, auch alle Referenzen), unten der Absender mit Kontakt, Bank und Steuerdaten statt einer Fußzeile. Beschriftungen
// klein in der Akzentfarbe, Werte kräftig, linksbündig an einer feinen Linie. Vorgabe Literata. Anschriftfeld nach DIN 5008 Form B.
#import "layout-basis.typ": *

// Satzspiegel links 25 mm bis 150 mm, Linie bei 154 mm, Randspalte 158 bis 200 mm
#let spalte-x = 158mm
#let spalte-breite = 42mm
// Linie mittig zwischen Brief und Randspalte, je 4 mm Luft
#let linie-x = spalte-x - 4mm
#let rechts-rand = 210mm - (linie-x - 4mm)

#let angabe(label, wert) = {
  text(size: 7pt, fill: accent, label)
  linebreak()
  medium(text(size: 8pt, fill: ink, wert))
}
#let fuss-spalte = {
  set text(size: 7.5pt, fill: muted)
  set par(leading: 0.5em)
  let spalten = footer-sidebar-cols(spalte-breite)
  stack(spacing: 5mm, ..spalten, ..if legal != none { (text(size: 6.8pt, legal.split(" · ").map(z => einpassen(z, spalte-breite)).join(linebreak())),) })
}

#let meta-top = 98.46mm
#let randdaten = box(width: spalte-breite, stack(spacing: 2.2mm, ..d.meta.map(m => angabe(m.label, m.value))))
#let randfuss = box(width: spalte-breite, fuss-spalte)
#let passt-rechts() = sidebar-footer-fits(randfuss, randdaten, meta-top)

#set document(title: d.docTitle, author: d.author)
#set text(font: font.regular, size: 9.8pt, fill: ink, lang: "de", region: "de", number-type: "lining", number-width: "tabular")
#set par(leading: 0.62em, spacing: 1em)
#set page(
  paper: "a4",
  margin: (top: oben, bottom: 22mm, left: links, right: rechts-rand),
  foreground: entwurf-vermerk(d.at("draft", default: none)),
  background: context {
    let bild = d.at("background", default: none)
    if bild != none and (look.backgroundPages == "alle" or counter(page).get().first() == 1) {
      place(top + left, image(bild, width: 100%, height: 100%, fit: "cover"))
    }
    if look.foldMarks {
      place(top + left, dx: 4mm, dy: 105mm, line(length: 4mm, stroke: 0.4pt + rule))
      place(top + left, dx: 4mm, dy: 148.5mm, line(length: 6mm, stroke: 0.4pt + rule))
      place(top + left, dx: 4mm, dy: 210mm, line(length: 4mm, stroke: 0.4pt + rule))
    }
    // Feine Linie in der Akzentfarbe am inneren Rand der Spalte, auf jeder Seite
    let ende = if passt-rechts() { 16mm } else { sidebar-footer-margin() }
    place(top + left, dx: linie-x, dy: 98.46mm, line(angle: 90deg, length: calc.max(0mm, 297mm - 98.46mm - ende), stroke: 0.5pt + accent))
    // Absender, Kontakt, Bank und Steuerdaten unten in der Randspalte, auf jeder Seite
    if passt-rechts() { place(bottom + left, dx: spalte-x, dy: -16mm, randfuss) }
  },
  footer: seitenzahl(),
)
#show: body => sidebar-footer-page(passt-rechts, rechts-rand, body)

// Logo rechts bündig mit der Randspalte (bis 200 mm), links bündig mit dem Brief
#if d.at("logo", default: none) != none {
  place(top + if look.logoLeft { left } else { right }, dx: if look.logoLeft { 0mm } else { 200mm - (210mm - rechts-rand) }, context {
    let hoch = image(d.logo, height: look.logoHeight * 1mm)
    if measure(hoch).width > look.logoWidth * 1mm { image(d.logo, width: look.logoWidth * 1mm) } else { hoch }
  })
}
#place(top + left, dx: 0mm, dy: 45mm - oben, box(width: 80mm, height: 45mm, {
  set block(spacing: 0pt)
  box(height: 17.7mm, width: 80mm, align(bottom, pad(bottom: 2mm, text(size: 7pt, fill: muted, d.senderLine))))
  set par(leading: 0.5em)
  d.recipient.join(linebreak())
}))
// Alle Angaben zum Beleg in der Randspalte, auf Höhe des Betreffs
#place(top + left, dx: spalte-x - links, dy: meta-top - oben, randdaten)

#v(98.46mm - oben)
// Betreff mit Nummer, rechts das Datum (die ersten beiden Angaben des Infoblocks)
#grid(
  columns: (1fr, auto),
  align: (left + bottom, right + bottom),
  semibold(text(size: 11pt, d.title + if d.meta.len() > 0 { " " + d.meta.at(0).value })),
  if d.meta.len() > 1 { d.meta.at(1).value },
)
#if d.reference != none { v(0mm); text(fill: muted, d.reference) }
#v(8mm)
#mahnung-inhalt(kopf: body => semibold(text(size: 9.5pt, fill: ink, body)), stroke: (x, y) => if y == 0 { (bottom: 0.6pt + ink) } else { (bottom: 0.4pt + rule) })
