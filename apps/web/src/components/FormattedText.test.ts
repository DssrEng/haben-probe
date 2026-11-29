import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FormattedText } from "./FormattedText.tsx";

describe("Formatierter Belegtext", () => {
  it("stellt dieselben drei Auszeichnungen wie das PDF dar", () => {
    const html = renderToStaticMarkup(createElement(FormattedText, { text: "*Fett* _Kursiv_ __Unterstrichen__" }));
    expect(html).toContain("<strong>Fett</strong>");
    expect(html).toContain("<em>Kursiv</em>");
    expect(html).toContain("<u>Unterstrichen</u>");
  });

  it("zeigt Aufzählung und nummerierte Liste mit denselben Zeichen wie das PDF (#1977)", () => {
    const html = renderToStaticMarkup(createElement(FormattedText, { text: "Enthalten:\n- *Sichtprüfung*\n* Prüfbuch\n9. Druck\n10. Plakette\nEnde" }));
    expect(html).toMatch(/^<span class="formatted-text">Enthalten:<\/span><ul class="formatted-list">/);
    expect(html).toContain('<li><span class="formatted-list-marker" aria-hidden="true">•</span><span class="formatted-text"><strong>Sichtprüfung</strong></span></li>');
    expect(html).toContain('<ol class="formatted-list">');
    expect(html).toContain('<li><span class="formatted-list-marker">9.</span>');
    expect(html).toContain('<li><span class="formatted-list-marker">10.</span><span class="formatted-text">Plakette</span></li></ol>');
    expect(html).toMatch(/<\/ol><span class="formatted-text">Ende<\/span>$/);
  });

  it("lässt Text ohne Liste wie bisher", () => {
    const html = renderToStaticMarkup(createElement(FormattedText, { text: "Zeile\n\n*Absatz*" }));
    expect(html).toBe('<span class="formatted-text">Zeile\n\n<strong>Absatz</strong></span>');
  });

  it("führt HTML und Ereignishandler in Eingaben nicht aus", () => {
    const html = renderToStaticMarkup(createElement(FormattedText, { text: '*<img src=x onerror="alert(1)">*' }));
    expect(html).toContain("&lt;img");
    expect(html).not.toContain("<img");
    expect(html).toContain("<strong>");
  });
});
