import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const kontext = { user: { nurPasskey: false } };
vi.mock("@tanstack/react-router", () => ({ getRouteApi: () => ({ useRouteContext: () => kontext }) }));

const { PasswordCard } = await import("./PasswordCard.tsx");

const render = (nurPasskey: boolean) => {
  kontext.user.nurPasskey = nurPasskey;
  return renderToStaticMarkup(createElement(PasswordCard));
};

describe("Passwort ändern bei „Nur mit Passkey anmelden“ (#2302)", () => {
  it("sagt bei abgeschalteter Anmeldung mit Passwort, wann das neue Passwort gilt", () => {
    const html = render(true);
    expect(html).toContain("Die Anmeldung mit Passwort ist abgeschaltet.");
    expect(html).toContain("<strong>Passwort wieder zulassen</strong>");
    // Der Wechsel bleibt möglich
    expect(html).toMatch(/<button type="submit"[^>]*>Passwort ändern<\/button>/);
    expect(html).not.toMatch(/<button type="submit"[^>]*disabled/);
  });

  it("schweigt, solange die Anmeldung mit Passwort offen ist", () => {
    expect(render(false)).not.toContain("Die Anmeldung mit Passwort ist abgeschaltet.");
  });
});
