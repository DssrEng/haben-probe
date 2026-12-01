// Stundennachweis zu einer Rechnung (#417): die abgerechneten Zeiteinträge je Arbeitstag. Anhang der Rechnung, kein
// Geschäftsbrief, darum ohne Anschriftfeld. Alle Texte kommen fertig formatiert als JSON über sys.inputs.data
// (timesheetPdfData in src/stundennachweis.ts); hier wird nichts berechnet.

#let d = json(bytes(sys.inputs.data))
// Pflichtangaben einer GmbH oder UG (§ 35a GmbHG) unter den Spalten des Fußes; ohne sie bleibt der Fuß wie bisher
#let legal = d.at("legal", default: none)

#let ink = rgb(d.palette.ink)
#let muted = rgb(d.palette.muted)
#let rule = rgb(d.palette.rule)
#let accent = rgb(d.accent)
#let font = d.at("font", default: (regular: "IBM Plex Sans", medium: "IBM Plex Sans Medm", semibold: "IBM Plex Sans SmBld"))
#let semibold(body) = text(font: font.semibold, weight: 600, body)

#set document(title: d.docTitle, author: d.author)
#set text(font: font.regular, size: 9pt, fill: ink, lang: d.lang, number-type: "lining", number-width: "tabular")
#set par(leading: 0.55em, spacing: 0.9em)

#let footer-col(lines) = {
  set text(size: 7pt, fill: muted)
  set par(leading: 0.45em)
  lines.join(linebreak())
}
#let legal-foot = if legal == none { none } else { pad(top: 2mm, footer-col((legal,))) }

#set page(
  paper: "a4",
  margin: (top: 20mm, bottom: 34mm, left: 25mm, right: 20mm),
  footer-descent: 10.2mm,
  footer: context {
    set block(spacing: 0pt)
    line(length: 100%, stroke: 0.4pt + rule)
    v(3mm)
    // Ohne Spalten nur bei Briefpapier mit ausgeblendetem Fuß (footerData in pdf.ts)
    if d.footer.len() > 0 {
      grid(
        columns: d.footer.map(_ => 1fr),
        column-gutter: 6mm,
        ..d.footer.map(footer-col),
      )
    }
    if legal-foot != none { legal-foot }
    let total = counter(page).final().first()
    if total > 1 {
      v(2.5mm)
      align(right, text(size: 7pt, fill: muted, d.labels.page.at(0) + " " + counter(page).display() + " " + d.labels.page.at(1) + " " + str(total)))
    }
  },
)

// Wie bei der Steuerbescheinigung: Bricht die Zeile mit den Pflichtangaben um, wächst der untere Rand um ihre Höhe
#show: doc => context {
  if legal-foot == none { return doc }
  set page(margin: (top: 20mm, bottom: 34mm + measure(block(width: 165mm, legal-foot)).height, left: 25mm, right: 20mm))
  doc
}

// Logo wie im Briefkopf-Profil: Seite und Größe (templateInputs in pdf.ts)
#let look = d.at("look", default: (logoHeight: 18, logoWidth: 60, logoLeft: false))
#let logo = d.at("logo", default: none)
#if logo != none {
  place(top + if look.logoLeft { left } else { right }, context {
    let hoch = image(logo, height: look.logoHeight * 1mm)
    if measure(hoch).width > look.logoWidth * 1mm { image(logo, width: look.logoWidth * 1mm) } else { hoch }
  })
}

// Der Titel beginnt unter dem Logo, auch wenn es links steht
#v(if logo == none { 18mm } else { calc.max(18, look.logoHeight + 6) * 1mm })
#semibold(text(size: 16pt, d.title))
#v(2mm)
#grid(
  columns: (auto, 1fr),
  column-gutter: 6mm,
  row-gutter: 2mm,
  ..d.meta.map(m => (text(fill: muted, m.label), m.value)).flatten()
)

#v(6mm)
#table(
  columns: d.columns.map(c => if c.wide { 1fr } else { auto }),
  align: (x, y) => if d.columns.at(x).right { right + top } else { left + top },
  stroke: (x, y) => if y == 0 { (bottom: 0.6pt + accent) } else { (bottom: 0.4pt + rule) },
  inset: (x: 1.4mm, y: 1.8mm),
  table.header(..d.columns.map(c => text(fill: muted, c.label))),
  ..d.rows.flatten(),
)

#v(2mm)
#align(right, grid(
  columns: (auto, auto),
  column-gutter: 8mm,
  row-gutter: 2mm,
  ..d.totals.map(t => (text(fill: muted, t.label), semibold(t.value))).flatten()
))
