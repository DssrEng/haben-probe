import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MODE, MODE_KEY, MODES, readMode, readTheme, THEME_KEY, THEME_SCRIPT, zeigeProbe } from "./theme.ts";

/** Führt das Inline-Skript mit nachgebautem window aus und liefert data-theme und data-mode */
function run(theme: string | null, mode: string | null = null, dark = false): { theme?: string; mode?: string } {
  const dataset: Record<string, string> = {};
  const window = {
    matchMedia: () => ({ matches: dark, addEventListener: () => {} }),
  } as Record<string, unknown>;
  const stored: Record<string, string | null> = { [THEME_KEY]: theme, [MODE_KEY]: mode };
  const localStorage = { getItem: (key: string) => stored[key] ?? null };
  new Function("window", "document", "localStorage", THEME_SCRIPT)(window, { documentElement: { dataset } }, localStorage);
  return { theme: dataset.theme, mode: dataset.mode };
}

describe("THEME_SCRIPT", () => {
  it("nimmt Farbe und Modus getrennt", () => {
    expect(run("ozean")).toEqual({ theme: "ozean", mode: "light" });
    expect(run("pflaume", "dunkel")).toEqual({ theme: "pflaume", mode: "dark" });
    expect(run("graphit", "hell", true)).toEqual({ theme: "graphit", mode: "light" });
  });

  it("fällt ohne oder mit unbekannter Wahl auf Wald zurück und folgt dann dem Gerät (System)", () => {
    expect(run(null)).toEqual({ theme: "wald", mode: "light" });
    expect(run(null, null, true)).toEqual({ theme: "wald", mode: "dark" });
    expect(run("<script>", "<script>", true)).toEqual({ theme: "wald", mode: "dark" });
  });

  it("lässt einen gespeicherten Modus bestehen, auch „Hell“ auf einem dunklen Gerät", () => {
    expect(run("wald", "hell", true)).toEqual({ theme: "wald", mode: "light" });
    expect(run("ozean", "dunkel", false)).toEqual({ theme: "ozean", mode: "dark" });
  });

  it("folgt bei System der Einstellung des Geräts", () => {
    expect(run("ozean", "system", false)).toEqual({ theme: "ozean", mode: "light" });
    expect(run("ozean", "system", true)).toEqual({ theme: "ozean", mode: "dark" });
  });

  it("übernimmt die früheren Themes Nacht, Tiefsee und Automatisch", () => {
    expect(run("nacht")).toEqual({ theme: "wald", mode: "dark" });
    expect(run("tiefsee")).toEqual({ theme: "ozean", mode: "dark" });
    expect(run("auto", null, true)).toEqual({ theme: "wald", mode: "dark" });
    expect(run("auto", null, false)).toEqual({ theme: "wald", mode: "light" });
  });

  it("lässt einen gespeicherten Modus vor dem früheren Theme gelten", () => {
    expect(run("nacht", "hell")).toEqual({ theme: "wald", mode: "light" });
  });
});

describe("Standard und gespeicherte Wahl", () => {
  afterEach(() => vi.unstubAllGlobals());

  function speicher(werte: Record<string, string>) {
    vi.stubGlobal("localStorage", { getItem: (key: string) => werte[key] ?? null });
  }

  it("nimmt ohne gespeicherten Modus „System“, und System steht in der Auswahl oben", () => {
    speicher({});
    expect(DEFAULT_MODE).toBe("system");
    expect(readMode()).toBe("system");
    expect(readTheme()).toBe("wald");
    expect(MODES.map((m) => m.id)).toEqual(["system", "hell", "dunkel"]);
  });

  it("behält den gespeicherten Modus bestehender Nutzer, auch „Hell“", () => {
    speicher({ [MODE_KEY]: "hell" });
    expect(readMode()).toBe("hell");
    speicher({ [THEME_KEY]: "nacht" });
    expect(readMode()).toBe("dunkel");
  });
});

describe("zeigeProbe", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("zeigt Farbe und Modus, ohne sie zu speichern, und mit null wieder die gespeicherte Wahl", () => {
    const dataset: Record<string, string> = {};
    const setItem = vi.fn();
    const apply = vi.fn(() => {
      dataset.theme = "wald";
      dataset.mode = "light";
    });
    vi.stubGlobal("document", { documentElement: { dataset } });
    vi.stubGlobal("localStorage", { getItem: () => null, setItem });
    vi.stubGlobal("window", { __habenTheme: apply, matchMedia: () => ({ matches: true }) });
    zeigeProbe({ theme: "pflaume", mode: "dunkel" });
    expect(dataset).toEqual({ theme: "pflaume", mode: "dark" });
    // „System“ zur Probe folgt dem Gerät, hier dunkel
    zeigeProbe({ theme: "ozean", mode: "system" });
    expect(dataset).toEqual({ theme: "ozean", mode: "dark" });
    zeigeProbe(null);
    expect(apply).toHaveBeenCalledOnce();
    expect(dataset).toEqual({ theme: "wald", mode: "light" });
    expect(setItem).not.toHaveBeenCalled();
  });
});

describe("blockierter Speicher (privater Modus)", () => {
  afterEach(() => vi.unstubAllGlobals());

  // Eine nicht gespeicherte Wahl lebt im Modul; jeder Fall beginnt mit einem frischen
  async function frisch() {
    vi.resetModules();
    return import("./theme.ts");
  }

  /** Speicher, der schreibt nicht (voll) oder gar nicht (gesperrt, Chrome „Alle Cookies blockieren“, Befund tdd-review) */
  function ohneSpeicher(lesenWirft: boolean) {
    const dataset: Record<string, string> = {};
    const wirft = () => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    };
    vi.stubGlobal("document", { documentElement: { dataset } });
    vi.stubGlobal("localStorage", { getItem: lesenWirft ? wirft : () => null, setItem: wirft });
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
    return dataset;
  }

  it("behält die Wahl bis zum Neuladen, auch nach dem Ende einer Probe (Befund Codex)", async () => {
    const theme = await frisch();
    const dataset = ohneSpeicher(false);
    theme.saveTheme("ozean");
    theme.saveMode("dunkel");
    expect(theme.readTheme()).toBe("ozean");
    expect(theme.readMode()).toBe("dunkel");
    theme.zeigeProbe({ theme: "pflaume", mode: "hell" });
    theme.zeigeProbe(null);
    expect(dataset).toEqual({ theme: "ozean", mode: "dark" });
  });

  it("behält die gewählte Farbe, wenn danach der Modus gewählt wird", async () => {
    const theme = await frisch();
    const dataset = ohneSpeicher(true);
    theme.saveTheme("pflaume");
    expect(dataset).toEqual({ theme: "pflaume", mode: "light" });
    theme.saveMode("dunkel");
    expect(dataset).toEqual({ theme: "pflaume", mode: "dark" });
  });

  it("zeigt im Feld die Wahl, die die Seite zeigt", async () => {
    const theme = await frisch();
    ohneSpeicher(true);
    theme.saveTheme("ozean");
    // Das Feld „Darstellung“ liest readTheme und readMode (useSyncExternalStore in ThemePicker.tsx)
    expect(theme.readTheme()).toBe("ozean");
    theme.saveMode("dunkel");
    expect(theme.readMode()).toBe("dunkel");
  });
});
