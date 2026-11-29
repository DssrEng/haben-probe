import { type OutgoingTaxDetails, section4Note, TAX_TREATMENTS, type TaxTreatment } from "@haben/core";
import { type ComponentProps, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OutgoingTaxFields, treatmentGroups } from "./OutgoingTaxFields.tsx";

const details: OutgoingTaxDetails = { exemption: null, ancillary: null, foreignPlace: null, assetDisposal: false };

function render(overrides: Partial<ComponentProps<typeof OutgoingTaxFields>> = {}) {
  return renderToStaticMarkup(
    createElement(OutgoingTaxFields, {
      treatment: "kleinunternehmer",
      details: null,
      exemptionReason: "",
      kleinunternehmer: true,
      onTreatmentChange: () => {},
      onDetailsChange: () => {},
      onReasonChange: () => {},
      ...overrides,
    }),
  );
}

const options = (kleinunternehmer: boolean, treatment: TaxTreatment) => treatmentGroups(kleinunternehmer, treatment).flatMap((gruppe) => gruppe.optionen);
const waehlbar = (kleinunternehmer: boolean, treatment: TaxTreatment) =>
  options(kleinunternehmer, treatment).flatMap((option) => (option.gesperrt ? [] : [option.value]));
const gesperrt = (kleinunternehmer: boolean, treatment: TaxTreatment) =>
  options(kleinunternehmer, treatment).flatMap((option) => (option.gesperrt ? [option.value] : []));

describe("Gemeinsame Steuerfelder der Ausgangsbelege", () => {
  it("erfasst den tatsächlichen Sondergebiets-Leistungsort gesondert von der Kundenanschrift", () => {
    const html = render({ treatment: "drittland", details: { ...details, foreignPlace: { country: "DE", postalCode: "27498", noForeignVat: true } } });
    expect(html).toContain("PLZ des tatsächlichen Leistungsorts (optional)");
    expect(html).toContain('value="27498"');
    expect(html).toContain("Helgoland: umsatzsteuerlich Drittland");
  });

  it("kennzeichnet die Bestätigung für einen tatsächlichen Sondergebiets-Leistungsort auch bei Regelbesteuerung als Pflichtfeld", () => {
    const html = render({
      treatment: "drittland",
      kleinunternehmer: false,
      details: { ...details, foreignPlace: { country: "ES", postalCode: "38002", noForeignVat: false } },
    });
    expect(html).toMatch(/<select\b[^>]*\brequired=""[^>]*><option value="" selected="">Behandlung noch nicht bestätigt/);
    expect(html).toContain('class="field-error"');
  });

  it("lässt Kleinunternehmer § 19, eigene Befreiungen und geklärte Auslandsfälle wählen; was die Einstellung ausschließt, fehlt", () => {
    expect(waehlbar(true, "kleinunternehmer").sort()).toEqual(["drittland", "eu_sonstige", "kleinunternehmer", "reverse_charge", "steuerfrei"]);
    expect(gesperrt(true, "kleinunternehmer")).toEqual([]);
    expect(treatmentGroups(true, "kleinunternehmer").map((gruppe) => gruppe.optionen.map((option) => option.value))).toEqual([
      ["steuerfrei", "kleinunternehmer"],
      ["reverse_charge", "eu_sonstige"],
      ["drittland"],
    ]);
  });

  it("zeigt jede Behandlung genau einmal, gruppiert nach Inland, EU und außerhalb der EU", () => {
    const gruppen = treatmentGroups(false, "kleinunternehmer");
    expect(gruppen.map((gruppe) => gruppe.titel)).toEqual(["Inland", "EU", "Außerhalb der EU"]);
    expect(
      options(false, "kleinunternehmer")
        .map((option) => option.value)
        .sort(),
    ).toEqual(Object.keys(TAX_TREATMENTS).sort());
    expect(gruppen[2]!.optionen.map((option) => option.value)).toEqual(["drittland", "ausfuhr"]);
  });

  it("nennt in der Auswahl den Klartext mit einem Satz, den Paragrafen im Hinweis darunter", () => {
    for (const option of options(false, "kleinunternehmer")) {
      expect(option.label).toBe(TAX_TREATMENTS[option.value as TaxTreatment].label);
      expect(option.beschreibung).toMatch(/^[A-ZÄÖÜ].*\.$/);
      expect(`${option.label} ${option.beschreibung}`).not.toContain("§");
    }
    expect(render({ kleinunternehmer: false, treatment: "ig_lieferung" })).toContain("§ 4 Nr. 1 Buchst. b, § 6a UStG");
    expect(render({ kleinunternehmer: false, treatment: "reverse_charge" })).toContain("sonstige Leistungen, § 3 Abs. 9 UStG");
    expect(render()).toContain("nach § 19 UStG");
  });

  it("zeigt im Knopf die gewählte Behandlung", () => {
    const html = render({ kleinunternehmer: false, treatment: "drittland" });
    expect(html).toMatch(/<button[^>]*role="combobox"[^>]*aria-haspopup="listbox"[^>]*aria-expanded="false"/);
    expect(html).toContain(`>${TAX_TREATMENTS.drittland.label}</span></button>`);
  });

  it("behält bei Kleinunternehmern unter „steuerfrei“ den Satz zur eigenen Befreiung, sonst nicht", () => {
    const satz = "Die Kleinunternehmerregelung lässt eine eigene Befreiung oder einen geklärten ausländischen Leistungsort zu.";
    expect(render({ treatment: "steuerfrei" })).toContain(satz);
    expect(render({ treatment: "regulaer", kleinunternehmer: true })).toContain(satz);
    expect(render({ treatment: "steuerfrei", kleinunternehmer: false })).not.toContain("Kleinunternehmerregelung");
  });

  it("hält eine unzulässige bisherige Behandlung sichtbar, gesperrt mit Grund, und gibt keine weitere frei", () => {
    const html = render({ treatment: "ig_lieferung" });
    expect(html).toContain(`>${TAX_TREATMENTS.ig_lieferung.label}</span></button>`);
    expect(gesperrt(true, "ig_lieferung")).toEqual(["ig_lieferung"]);
    expect(options(true, "ig_lieferung").find((option) => option.value === "ig_lieferung")?.gesperrt).toBe("Nicht mit der Kleinunternehmerregelung.");
    expect(options(true, "ig_lieferung").map((option) => option.value)).not.toContain("regulaer");
    expect(html).toContain("Als Kleinunternehmer bitte § 19");
    const alt = options(false, "kleinunternehmer").find((option) => option.value === "kleinunternehmer");
    expect(alt?.gesperrt).toBe("Nur mit der Kleinunternehmerregelung in den Einstellungen.");
  });

  it("bietet ohne Kleinunternehmerstatus die regulären Behandlungen und keine neue §-19-Auswahl an", () => {
    expect(waehlbar(false, "regulaer").sort()).toEqual([
      "ausfuhr",
      "bauleistung_13b",
      "drittland",
      "eu_sonstige",
      "ig_lieferung",
      "regulaer",
      "reverse_charge",
      "steuerfrei",
    ]);
    expect(options(false, "regulaer").map((option) => option.value)).not.toContain("kleinunternehmer");
  });

  it.each([{ number: "14", letter: "a" }, { number: "21" }])("zeigt die ausdrücklich gewählte Vorschrift %j als festen Belegtext", (exemption) => {
    const html = render({ treatment: "steuerfrei", details: { ...details, exemption }, exemptionReason: "Alter Text" });
    expect(html).toContain(`value="${section4Note(exemption)}"`);
    expect(html).toContain('readonly=""');
    expect(html).not.toContain('value="Alter Text"');
    expect(html).not.toContain("Vorschrift ungeklärt");
    expect(html).not.toContain('class="field-error"');
  });

  it("deutet selbst einen passenden alten Freitext nicht in eine Vorschrift um", () => {
    const oldText = "Steuerfrei nach § 4 Nr. 14 Buchst. a UStG";
    const html = render({ treatment: "steuerfrei", exemptionReason: oldText });
    expect(html).toContain(`value="${oldText}"`);
    expect(html).toContain('<option value="" selected="">Nicht zugeordnet (ungeklärt)</option>');
    expect(html).toContain("Gesamtumsatz: Vorschrift ungeklärt");
    expect(html).toContain("alter Freitext bleibt ungeklärt");
  });

  it("zeigt EU-Privatleistungen getrennt von Reverse Charge und verlangt eine ausdrückliche Bestätigung", () => {
    const html = render({ treatment: "eu_sonstige" });
    expect(html).toContain("auch an Privatkunden");
    expect(html).toContain("Kein B2B-Reverse-Charge");
    expect(html).toMatch(/<input[^>]*value=""[^>]*pattern="\[A-Z\]\{2\}"[^>]*required=""/);
    expect(html).toContain("Kundenanschrift allein genügt nicht");
    expect(html).toContain('class="field-error"');
  });

  it.each(["eu_sonstige", "reverse_charge", "drittland"] as const)("übernimmt bei %s den festgestellten Ort und die gesonderte Bestätigung", (treatment) => {
    const html = render({ treatment, details: { ...details, foreignPlace: { country: treatment === "drittland" ? "CH" : "AT", noForeignVat: true } } });
    expect(html).toContain('<option value="bestaetigt" selected="">');
    expect(html).not.toContain('class="field-error"');
  });

  it("hält einen erfassten EU-Ort ohne bestätigte ausländische Behandlung gesperrt", () => {
    const html = render({ treatment: "eu_sonstige", details: { ...details, foreignPlace: { country: "AT", noForeignVat: false } } });
    expect(html).toContain('value="AT"');
    expect(html).toContain('class="field-error"');
    expect(html).toContain("ohne auszuweisende ausländische Umsatzsteuer bestätigen");
  });

  it("zeigt ausdrücklich gespeicherte Angaben für Anlageverkauf und Hilfsumsatz", () => {
    const html = render({
      treatment: "steuerfrei",
      kleinunternehmer: false,
      details: { ...details, exemption: { number: "8", letter: "a" }, ancillary: false, assetDisposal: true },
    });
    expect(html).toContain("Bisherige Vorschrift: § 4 Nr. 8 Buchst. a UStG");
    expect(html).toContain('<option value="ja" selected="">Ja, Verkauf eines Wirtschaftsguts des Anlagevermögens</option>');
    expect(html).toContain('<option value="nein" selected="">Nein</option>');
  });

  it.each([
    ["regulaer", false],
    ["kleinunternehmer", true],
    ["ausfuhr", false],
  ] as const)(
    "%s: „Verkauf aus dem Anlagevermögen“ steht sichtbar bei den Steuerangaben, mit Hinweis auf Zeile 19 und die Anlage (#2022)",
    (treatment, kleinunternehmer) => {
      const html = render({ treatment, kleinunternehmer });
      const ausserhalb = html.replace(/<details\b.*?<\/details>/gs, "");
      expect(ausserhalb).toContain(">Verkauf aus dem Anlagevermögen</label>");
      expect(ausserhalb).toContain("Der Erlös zählt in der EÜR in Zeile 19 und nicht im Gesamtumsatz. Den Abgang trägst du zusätzlich an der Anlage ein.");
      // Ohne Befreiung nach § 4 bleibt nichts für den eingeklappten Bereich
      expect(html).not.toContain("<details");
    },
  );

  it("sperrt übernommene Steuerangaben einer Rechnungskorrektur vollständig", () => {
    const html = render({ treatment: "steuerfrei", exemptionReason: "Bisheriger Belegtext", disabled: true });
    const selects = html.match(/<select\b[^>]*>/g) ?? [];
    expect(selects.length).toBeGreaterThan(0);
    expect(selects.every((select) => select.includes('disabled=""'))).toBe(true);
    expect(html).toContain('readonly=""');
    expect(html).toContain('value="Bisheriger Belegtext"');
  });
});
