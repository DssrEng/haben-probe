import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { BalanceChart, monthTicks } from "./BalanceChart.tsx";

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;

function monthPosition(markup: string, label: string): number {
  const match = markup.match(new RegExp(`<text x="([^"]+)"[^>]*>${label}</text>`));
  if (!match) throw new Error(`Beschriftung ${label} fehlt`);
  return Number(match[1]);
}

test("beschriftet Monate ab dem ersten Monatsersten im sichtbaren Zeitraum", () => {
  const from = "2026-11-28";
  const to = "2027-02-28";
  const markup = renderToStaticMarkup(createElement(BalanceChart, { title: "Test", from, to, start: 0, points: [] }));
  const last = day(to) - 1;
  const expectedDecember = 72 + ((day("2026-12-01") - day(from)) / (last - day(from))) * (720 - 72 - 12);
  const expectedJanuary = 72 + ((day("2027-01-01") - day(from)) / (last - day(from))) * (720 - 72 - 12);

  expect(monthPosition(markup, "Dez")).toBeCloseTo(expectedDecember);
  expect(monthPosition(markup, "Jan")).toBeCloseTo(expectedJanuary);
});

test.each([
  ["mitten im Monat", "2026-11-28", "2027-02-28", ["2026-12-01", "2027-01-01", "2027-02-01"]],
  ["am Monatsersten", "2026-11-01", "2027-02-01", ["2026-11-01", "2026-12-01", "2027-01-01"]],
  ["am 29.", "2026-01-29", "2026-04-01", ["2026-02-01", "2026-03-01"]],
  ["am 30.", "2026-01-30", "2026-04-01", ["2026-02-01", "2026-03-01"]],
  ["am 31.", "2026-01-31", "2026-04-01", ["2026-02-01", "2026-03-01"]],
  ["im Schaltjahr", "2024-01-31", "2024-04-01", ["2024-02-01", "2024-03-01"]],
  ["über den Jahreswechsel", "2026-12-31", "2027-03-01", ["2027-01-01", "2027-02-01"]],
  ["bis unmittelbar vor den Monatsersten", "2026-01-31", "2026-02-01", []],
  ["bis einschließlich eines Monatsersten", "2026-01-31", "2026-02-02", ["2026-02-01"]],
  ["für dreizehn Wochen", "2026-11-28", "2027-02-27", ["2026-12-01", "2027-01-01", "2027-02-01"]],
  ["für sechs Monate", "2026-11-28", "2027-05-28", ["2026-12-01", "2027-01-01", "2027-02-01", "2027-03-01", "2027-04-01", "2027-05-01"]],
  [
    "für zwölf Monate",
    "2026-11-28",
    "2027-11-28",
    [
      "2026-12-01",
      "2027-01-01",
      "2027-02-01",
      "2027-03-01",
      "2027-04-01",
      "2027-05-01",
      "2027-06-01",
      "2027-07-01",
      "2027-08-01",
      "2027-09-01",
      "2027-10-01",
      "2027-11-01",
    ],
  ],
])("ermittelt Monatsanfänge %s", (_name, from, to, expected) => {
  expect(monthTicks(from, to).map((tick) => tick.iso)).toEqual(expected);
});

test("ordnet den Monatsanfängen deutsche Monatsnamen zu", () => {
  expect(monthTicks("2026-11-28", "2027-02-02")).toEqual([
    { iso: "2026-12-01", label: "Dez" },
    { iso: "2027-01-01", label: "Jan" },
    { iso: "2027-02-01", label: "Feb" },
  ]);
});
