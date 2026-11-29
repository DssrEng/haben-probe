// Absätze und Listen aus parseTextBlocks (packages/core, #1977). abschnitte setzt die Auszeichnungen eines Texts (formatted
// der Vorlage); ein Text ohne Liste setzt genau wie abschnitte allein. Eine Liste ist ein Raster: das Zeichen rechtsbündig in
// der Breite des längsten (9. und 10. untereinander), daneben der Text mit hängendem Einzug. Abstände wie zwischen zwei
// Zeilen des Absatzes, so stehen Absatz und Liste im selben Zeilenraster.
#let textbloecke(bloecke, abschnitte) = {
  for (i, teil) in bloecke.enumerate() {
    if teil.kind == "list" {
      context block(above: par.leading, below: par.leading, grid(
        columns: (auto, 1fr),
        column-gutter: 0.5em,
        row-gutter: par.leading,
        align: (right, left),
        ..teil.items.map(punkt => (punkt.marker, abschnitte(punkt.runs))).flatten(),
      ))
    } else {
      abschnitte(teil.runs)
      // Typst verwirft den letzten Umbruch eines Absatzes; so bleibt eine Leerzeile vor der Liste stehen
      if i + 1 < bloecke.len() { linebreak() }
    }
  }
}
