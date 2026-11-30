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

describe("Link für ein neues Passwort unter Zugänge (#2300)", () => {
  it("steht nur beim ungesperrten Zugang der Steuerberatung, vor den übrigen Knöpfen", () => {
    expect(knoepfe(render({}))).toEqual(["Link für neues Passwort", "Sperren", "Entfernen"]);
    expect(render({})).toContain('aria-label="Link für neues Passwort für Kanzlei Muster"');
    expect(knoepfe(render({ account: { ...kanzlei, lockedAt: new Date() } }))).toEqual(["Freigeben", "Entfernen"]);
    expect(knoepfe(render({ account: { ...kanzlei, role: "inhaber" } }))).toEqual([]);
  });

  it("zeigt einen offenen Link mit Frist und Zurückziehen, aber nicht den Link selbst", () => {
    const html = render({ link: { expiresAt: new Date("2026-12-03T10:00:00Z") } });
    expect(html).toContain("Link für neues Passwort offen, gültig bis 03.12.2026, 11:00");
    expect(knoepfe(html)).toEqual(["Link für neues Passwort", "Sperren", "Entfernen", "Zurückziehen"]);
    expect(html).toContain('aria-label="Link für Kanzlei Muster zurückziehen"');
    expect(html).not.toContain("<input");
    // Der Inhaber hat keinen Link
    expect(render({ account: { ...kanzlei, role: "inhaber" }, link: { expiresAt: new Date() } })).not.toContain("Zurückziehen");
  });

  it("zeigt den eben erzeugten Link einmal zum Kopieren", () => {
    const url = "http://localhost:3000/passwort-neu/abc";
    const html = renderToStaticMarkup(
      createElement(PasswortLink, {
        name: "Kanzlei Muster",
        expiresAt: new Date("2026-12-03T10:00:00Z"),
        url,
        gueltigStunden: 72,
        busy: false,
        onRevoke: () => {},
      }),
    );
    expect(html).toContain("Link für ein neues Passwort für Kanzlei Muster (wird nur jetzt angezeigt, gültig bis 03.12.2026, 11:00)");
    expect(html).toContain(`readonly="" class="mono" value="${url}"`);
    expect(html).toContain("Er gilt einmal und 72 Stunden");
    expect(knoepfe(html)).toEqual(["Zurückziehen", "Link kopieren"]);
  });
});
