// Befunde der Selbstprüfung zu #2102: leeres Paar neben einem Bereich, Fußzeile wie literalSpans, Pflichtangabe in Backticks
import { describe, expect, it } from "vitest";
import { customFooter, footerIssues } from "./footer-template.ts";
import { toggleTextStyle } from "./text-format-edit.ts";

const values = {
  firma: "Studio Nord",
  adresszusatz: "",
  strasse: "",
  plz: "",
  ort: "",
  email: "post@example.org",
  telefon: "",
  bank: "",
  kontoinhaber: "",
  iban: "",
  bic: "",
  steuernummer: "12/345/67890",
  ustid: "",
};
const alignment = { alignValues: true };

describe("Selbstprüfung zu #2102", () => {
  it("setzt das leere Paar auch, wenn der Text einen Bereich in Backticks enthält", () => {
    expect(toggleTextStyle("a und ", 6, 6, "bold")?.text).toBe("a und **");
    expect(toggleTextStyle("`a` und ", 8, 8, "bold")?.text).toBe("`a` und **");
    expect(toggleTextStyle("`a`\n- ", 6, 6, "bold")?.text).toBe("`a`\n- **");
  });

  it("liest einen Bereich hinter Pfad und \\| in der Fußzeile wie literalSpans, ein geschützter Strich trennt nie", () => {
    expect(customFooter(["a/b\\|`x\\|y`"], values, alignment)).toEqual([["a/b|x\\|y"]]);
  });

  it("Pflichtangabe in Backticks steht auf dem Beleg (Gegenprobe, schon grün)", () => {
    expect(footerIssues(["`{steuernummer}`"])).toEqual([]);
    expect(customFooter(["St.-Nr.: | `{steuernummer}`"], values, alignment)).toEqual([["St.-Nr.: 12/345/67890"]]);
  });
});
