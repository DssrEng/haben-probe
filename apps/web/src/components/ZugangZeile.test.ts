import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../server/functions/zugang.ts", () => ({ createPasswordLinkFn: vi.fn(), revokePasswordLinkFn: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({ useRouter: () => ({ invalidate: vi.fn() }) }));
const { PasswortLink, ZugangZeile } = await import("./ZugangZeile.tsx");

type Props = Parameters<typeof ZugangZeile>[0];
const kanzlei: Props["account"] = {
  id: "stb",
  name: "Kanzlei Muster",
  email: "kanzlei@example.de",
  role: "steuerberatung",
  lockedAt: null,
  passwordLoginDisabledAt: null,
  createdAt: new Date("2026-11-01T10:00:00Z"),
  lastLoginAt: null,
};
const render = (props: Partial<Props>) =>
  renderToStaticMarkup(
    createElement(ZugangZeile, {
      account: kanzlei,
      link: undefined,
      gueltigStunden: 72,
      busy: false,
      run: async () => true,
      act: () => {},
      onRemove: () => {},
      ...props,
    }),
  );
const knoepfe = (html: string) => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map(([, text]) => text);

/** Wert eines Attributs am ersten Knopf mit diesem Text */
const attr = (html: string, knopf: string, name: string) =>
  html.match(new RegExp(`<button([^>]*)>${knopf}</button>`))?.[1]?.match(new RegExp(`${name}="([^"]*)"`))?.[1];
/** Text des Elements mit dieser ID */
const textVon = (html: string, id: string) => html.match(new RegExp(`id="${id}"[^>]*>(.*?)</span>`))?.[1];

describe("Link für ein neues Passwort unter Zugänge (#2300)", () => {
  it("steht nur beim ungesperrten Zugang der Steuerberatung; Sperren und Freigeben nennen den Zugang", () => {
    expect(knoepfe(render({}))).toEqual(["Link für neues Passwort", "Sperren", "Entfernen"]);
    expect(render({})).toContain('aria-label="Link für neues Passwort für Kanzlei Muster"');
    expect(attr(render({}), "Sperren", "aria-label")).toBe("Zugang Kanzlei Muster sperren");
    const gesperrt = render({ account: { ...kanzlei, lockedAt: new Date() } });
    expect(knoepfe(gesperrt)).toEqual(["Freigeben", "Entfernen"]);
    expect(attr(gesperrt, "Freigeben", "aria-label")).toBe("Zugang Kanzlei Muster freigeben");
    expect(knoepfe(render({ account: { ...kanzlei, role: "inhaber" } }))).toEqual([]);
  });

  it("bei „nur Passkey“: erst Passwort zulassen, und ein Satz sagt beiden Knöpfen, wann welcher hilft", () => {
    const html = render({ account: { ...kanzlei, passwordLoginDisabledAt: new Date() } });
    expect(knoepfe(html)).toEqual(["Passwort zulassen", "Link für neues Passwort", "Sperren", "Entfernen"]);
    const id = attr(html, "Passwort zulassen", "aria-describedby")!;
    expect(textVon(html, id)).toContain("gibt das bisherige Passwort wieder frei; weiß die Steuerberatung es nicht mehr, schick ihr einen Link");
    expect(attr(html, "Link für neues Passwort", "aria-describedby")).toBe(id);
    expect(attr(render({}), "Link für neues Passwort", "aria-describedby")).toBeUndefined();
  });

  it("zeigt einen offenen Link als Zustand mit Frist und Zurückziehen; der Knopf sagt, dass ein neuer ihn ersetzt", () => {
    const html = render({ link: { expiresAt: new Date("2026-12-03T10:00:00Z") } });
    expect(html).toMatch(/class="status status-info status-inline">.*Link für neues Passwort offen/);
    const id = attr(html, "Link für neues Passwort", "aria-describedby")!;
    expect(textVon(html, id)).toBe("gültig bis 03.12.2026, 11:00; ein neuer Link ersetzt ihn.");
    expect(knoepfe(html)).toEqual(["Link für neues Passwort", "Sperren", "Entfernen", "Zurückziehen"]);
    expect(html).toContain('aria-label="Link für Kanzlei Muster zurückziehen"');
    expect(html).not.toContain("<input");
    // Der Inhaber hat keinen Link
    expect(render({ account: { ...kanzlei, role: "inhaber" }, link: { expiresAt: new Date() } })).not.toContain("Zurückziehen");
  });

  it("zeigt den eben erzeugten Link einmal zum Kopieren: Hinweis am Feld, erst Kopieren, dann Zurückziehen, Ansage vorbereitet", () => {
    const url = "http://localhost:3000/passwort-neu/abc";
    const html = renderToStaticMarkup(
      createElement(PasswortLink, {
        name: "Kanzlei Muster",
        expiresAt: new Date("2026-12-03T10:00:00Z"),
        url,
        gueltigStunden: 72,
        busy: false,
        feld: { current: null },
        beschreibungId: "beschreibung",
        onRevoke: () => {},
      }),
    );
    expect(html).toMatch(/<label[^>]*>Link für ein neues Passwort für Kanzlei Muster<\/label>/);
    expect(html).toContain(`readonly="" class="mono" value="${url}"`);
    const hinweis = html.match(/<input[^>]*aria-describedby="([^"]+)"/)?.[1];
    expect(html).toMatch(new RegExp(`id="${hinweis}"[^>]*><span id="beschreibung">Wird nur jetzt angezeigt, gültig bis 03.12.2026, 11:00\\.`));
    expect(textVon(html, "beschreibung")).toContain("er gilt einmal und 72 Stunden");
    expect(textVon(html, "beschreibung")).toContain("Ein neuer Link ersetzt ihn.");
    expect(knoepfe(html)).toEqual(["Link kopieren", "Zurückziehen"]);
    expect(html).toContain('<span role="status" class="visually-hidden"></span>');
  });
});
