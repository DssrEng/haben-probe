/**
 * Breite der Scrollleiste der Seite, bevor ein Blatt die Seite sperrt (styles.css: `html:has(…[open])` nimmt die Leiste
 * weg, `--page-scrollbar` hält ihre Breite als Rand). Ist schon ein Blatt offen, ist die Leiste weg und die gemerkte Breite
 * gilt weiter, etwa für die Auswahl im Blatt einer Position.
 */
export function scrollleisteMerken(): void {
  if (document.querySelector(":is(.option-sheet, .position-blatt)[open]")) return;
  const html = document.documentElement;
  html.style.setProperty("--page-scrollbar", `${window.innerWidth - html.clientWidth}px`);
}
