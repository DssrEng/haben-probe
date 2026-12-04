import { afterEach, describe, expect, it, vi } from "vitest";
import { angemeldeteKuerzel, BELEG_BUCHEN_GRUPPE, BELEG_WECHSEL_GRUPPE, SUCHE_GRUPPE } from "./tastenkuerzel.ts";

/*
 * Der Hook ohne Browser: React führt hier jeden Effekt sofort aus, `window` sammelt die Listener. Welche Taste in welcher
 * Lage trifft, prüft tastenkuerzel.test.ts an `treffer`; hier geht es um Anhängen, Anmelden, `aktiv`, `capture` und `false`.
 */
const react = vi.hoisted(() => ({ aufraeumen: [] as (() => void)[] }));
const seite = vi.hoisted(() => ({ dialog: false }));
vi.mock("react", () => ({
  useRef: <T>(wert: T) => ({ current: wert }),
  useEffect: (effekt: () => undefined | (() => void)) => {
    const ende = effekt();
    if (ende) react.aufraeumen.push(ende);
  },
}));
vi.mock("../components/ConfirmDialog.tsx", () => ({ INPUT_SELECTOR: "input", isDialogOpen: () => seite.dialog }));

class FakeElement {
  constructor(private readonly passt: string[] = []) {}
  closest(selector: string) {
    return this.passt.some((teil) => selector.includes(teil)) ? this : null;
  }
}
const listener: { fn: (event: KeyboardEvent) => void; capture: boolean }[] = [];
vi.stubGlobal("Element", FakeElement);
vi.stubGlobal("window", {
  addEventListener: (_art: string, fn: (event: KeyboardEvent) => void, capture: boolean) => listener.push({ fn, capture }),
  removeEventListener: (_art: string, fn: (event: KeyboardEvent) => void) => {
    listener.splice(
      listener.findIndex((eintrag) => eintrag.fn === fn),
      1,
    );
  },
});

const { useTastenkuerzel } = await import("./use-tastenkuerzel.ts");

function druecke(key: string, mehr: { ctrlKey?: boolean; target?: FakeElement; defaultPrevented?: boolean } = {}) {
  const event = {
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target: new FakeElement(),
    defaultPrevented: false,
    ...mehr,
    preventDefault() {
      event.defaultPrevented = true;
    },
  };
  for (const { fn } of [...listener]) fn(event as unknown as KeyboardEvent);
  return event;
}
const titel = () => angemeldeteKuerzel.lesen().map((abschnitt) => abschnitt.titel);

afterEach(() => {
  for (const ende of react.aufraeumen.splice(0)) ende();
  seite.dialog = false;
});

describe("useTastenkuerzel (#2453)", () => {
  it("ruft die Aktion der Taste auf, verhindert die übliche Wirkung und meldet die Gruppe an", () => {
    const naechster = vi.fn();
    const voriger = vi.fn();
    useTastenkuerzel(BELEG_WECHSEL_GRUPPE, { naechster, voriger, liste: vi.fn() });
    expect(titel()).toEqual(["Beleg prüfen"]);
    expect(druecke("j").defaultPrevented).toBe(true);
    expect(naechster).toHaveBeenCalledTimes(1);
    expect(voriger).not.toHaveBeenCalled();
    // Keine Taste der Gruppe: nichts geschieht
    expect(druecke("x").defaultPrevented).toBe(false);
    // Im Eingabefeld tippt J
    druecke("j", { target: new FakeElement(["input"]) });
    expect(naechster).toHaveBeenCalledTimes(1);
  });

  it("lässt der Taste ihre Wirkung, wenn die Aktion false zurückgibt", () => {
    useTastenkuerzel(BELEG_WECHSEL_GRUPPE, { naechster: () => false, voriger: vi.fn(), liste: vi.fn() });
    expect(druecke("j").defaultPrevented).toBe(false);
  });

  it("bucht mit Strg+Enter aus dem Feld, auch wenn eine offene Auswahl Enter übernommen hat, nicht über einem Dialog", () => {
    const buchen = vi.fn();
    useTastenkuerzel(BELEG_BUCHEN_GRUPPE, { buchen });
    druecke("Enter", { ctrlKey: true, target: new FakeElement(["input"]) });
    druecke("Enter", { ctrlKey: true, target: new FakeElement(["input"]), defaultPrevented: true });
    expect(buchen).toHaveBeenCalledTimes(2);
    seite.dialog = true;
    druecke("Enter", { ctrlKey: true });
    expect(buchen).toHaveBeenCalledTimes(2);
  });

  it("hängt nichts an und meldet nichts an, solange aktiv false ist (gesperrter Beleg)", () => {
    const buchen = vi.fn();
    useTastenkuerzel(BELEG_BUCHEN_GRUPPE, { buchen }, { aktiv: false });
    expect(listener).toHaveLength(0);
    expect(titel()).toEqual([]);
    druecke("Enter", { ctrlKey: true });
    expect(buchen).not.toHaveBeenCalled();
  });

  it("hängt mit capture vor den Bauteilen der Seite an, und räumt beim Verlassen Listener und Anmeldung ab", () => {
    useTastenkuerzel(SUCHE_GRUPPE, { oeffnen: vi.fn() }, { capture: true });
    expect(listener.map((eintrag) => eintrag.capture)).toEqual([true]);
    expect(titel()).toEqual(["Global"]);
    for (const ende of react.aufraeumen.splice(0)) ende();
    expect(listener).toHaveLength(0);
    expect(titel()).toEqual([]);
  });
});
