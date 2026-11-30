import { describe, expect, it } from "vitest";
import { afterRender, fehlerGilt, merkeBlatt, naechsterSchritt, previewFailure, renderDelay, rendersOnDemand } from "./vorschau-render.ts";

describe("Takt der echten Vorschau", () => {
  it("wartet mindestens eine halbe Sekunde", () => {
    expect(renderDelay(0)).toBe(500);
    expect(renderDelay(20)).toBe(500);
    expect(renderDelay(250)).toBe(500);
  });

  it("wartet bei langsamen Rechnern das Doppelte der letzten Renderzeit", () => {
    expect(renderDelay(600)).toBe(1200);
  });

  it("rendert erst über zwei Sekunden nur noch auf Knopfdruck", () => {
    expect(rendersOnDemand(2000)).toBe(false);
    expect(rendersOnDemand(2001)).toBe(true);
  });
});

describe("Hinweis auf einen veralteten Stand nach dem Rendern", () => {
  it("bleibt, wenn sich das Formular während eines langsamen Laufs geändert hat", () => {
    expect(afterRender("alt", "neu", 2500)).toBe("knopf");
  });

  it("verschwindet, wenn das Blatt zum Formular passt", () => {
    expect(afterRender("neu", "neu", 2500)).toBe("fertig");
  });

  it("setzt nach einem schnellen Lauf gleich neu, wenn das Formular weiter ist", () => {
    expect(afterRender("alt", "neu", 300)).toBe("neu");
  });
});

describe("Meldung, wenn das Blatt nicht gesetzt werden kann (#1147)", () => {
  it("nennt bei einem Netzfehler des Browsers einen deutschen Satz statt seines Textes", () => {
    // Chromium, Firefox, Safari
    for (const text of ["Failed to fetch", "NetworkError when attempting to fetch resource.", "Load failed"]) {
      expect(previewFailure(new TypeError(text))).toBe("Die Vorschau ließ sich nicht erzeugen. Haben ist gerade nicht erreichbar.");
    }
  });

  it("nennt bei einer Fehlerseite des Reverse Proxys (Haben startet neu) denselben Satz statt ihres Inhalts", () => {
    // TanStack Start wirft den Text einer Antwort ohne eigenes Format: nginx schickt HTML, Caddy (deploy/Caddyfile) einen
    // leeren 502 ohne Content-Type („Invariant failed“), Traefik den Statustext
    for (const text of [
      "<html>\r\n<head><title>502 Bad Gateway</title></head>\r\n<body>\r\n<center><h1>502 Bad Gateway</h1></center>\r\n</body>\r\n</html>",
      "Invariant failed",
      "Invariant failed: expected content-type header to be set",
      "Bad Gateway",
      "Service Unavailable",
      "Gateway Timeout",
    ]) {
      expect(previewFailure(new Error(text))).toBe("Die Vorschau ließ sich nicht erzeugen. Haben ist gerade nicht erreichbar.");
    }
  });

  it("erkennt auch Traefik, solange Haben startet und noch nicht gesund ist", () => {
    // Die Provider für Docker und Kubernetes lassen einen Container ohne Healthy oder einen Dienst ohne Endpunkte weg
    // (traefik v3.6, pkg/provider/docker/config.go, pkg/provider/kubernetes/ingress/kubernetes.go): Dann antwortet Go mit
    // http.NotFound, mit allowEmptyServices der Load Balancer (wrr.go) mit 503. http.Error hängt einen Zeilenumbruch an.
    for (const text of ["404 page not found\n", "no available server\n"]) {
      expect(previewFailure(new Error(text))).toBe("Die Vorschau ließ sich nicht erzeugen. Haben ist gerade nicht erreichbar.");
    }
  });

  it("hängt eine Meldung des Servers an den eigenen Satz", () => {
    expect(previewFailure(new Error("Das Layout „Eigenes“ braucht das Feld kunde.name."))).toBe(
      "Die Vorschau ließ sich nicht erzeugen. Das Layout „Eigenes“ braucht das Feld kunde.name.",
    );
    expect(previewFailure(new Error("Interner Fehler. Details stehen im Server-Log."))).toBe(
      "Die Vorschau ließ sich nicht erzeugen. Interner Fehler. Details stehen im Server-Log.",
    );
  });

  it("doppelt den Satz nicht, wenn der Server ihn schon nennt (renderPreview)", () => {
    expect(previewFailure(new Error("Die Vorschau ließ sich nicht erzeugen. Das PDF ist davon nicht betroffen."))).toBe(
      "Die Vorschau ließ sich nicht erzeugen. Das PDF ist davon nicht betroffen.",
    );
  });

  it("hält einen anderen TypeError nicht für einen Netzfehler", () => {
    expect(previewFailure(new TypeError("x is not a function"))).toBe("Die Vorschau ließ sich nicht erzeugen. x is not a function");
  });

  it("nennt ohne Meldung nur den eigenen Satz", () => {
    expect(previewFailure(new Error(""))).toBe("Die Vorschau ließ sich nicht erzeugen.");
    expect(previewFailure("kaputt")).toBe("Die Vorschau ließ sich nicht erzeugen.");
  });
});

describe("Zurück zu einem schon gesetzten Stand (Probe der Schrift zurückgenommen)", () => {
  it("verwirft einen Lauf, der nach der Rückkehr fertig wird, wenn das Blatt des jetzigen Stands schon gemerkt ist", () => {
    expect(afterRender("probe-lora", "gewaehlt", 2500, true)).toBe("verwerfen");
    expect(afterRender("probe-lora", "gewaehlt", 300, true)).toBe("verwerfen");
  });

  it("zeigt ihn wie bisher, solange für den jetzigen Stand nichts gemerkt ist", () => {
    expect(afterRender("probe-lora", "gewaehlt", 2500, false)).toBe("knopf");
    expect(afterRender("gewaehlt", "gewaehlt", 2500, true)).toBe("fertig");
  });

  it("merkt die jüngsten Blätter und gibt verdrängte zurück", () => {
    const gemerkt = new Map<string, string>();
    for (const key of ["a", "b", "c"]) expect(merkeBlatt(gemerkt, key, `blatt-${key}`, 3)).toEqual([]);
    expect(merkeBlatt(gemerkt, "a", "blatt-a2", 3)).toEqual(["blatt-a"]);
    expect(merkeBlatt(gemerkt, "d", "blatt-d", 3)).toEqual(["blatt-b"]);
    expect([...gemerkt.keys()]).toEqual(["c", "a", "d"]);
  });
});

describe("Probe der Schrift zurückgenommen, mit Platz für alle Einträge der Liste", () => {
  it("verdrängt das Blatt der gewählten Schrift nicht, auch wenn jede andere geprobt wurde", () => {
    const gemerkt = new Map<string, string>();
    merkeBlatt(gemerkt, "gewaehlt", "blatt");
    for (let probe = 0; probe < 10; probe++) merkeBlatt(gemerkt, `probe-${probe}`, `blatt-${probe}`);
    expect(gemerkt.has("gewaehlt")).toBe(true);
  });

  it("zeigt den Fehler eines Laufs nur, wenn er noch dem jetzigen Stand gilt", () => {
    expect(fehlerGilt("probe-lora", "gewaehlt", true)).toBe(false);
    expect(fehlerGilt("gewaehlt", "gewaehlt", true)).toBe(true);
    expect(fehlerGilt("gewaehlt", "gewaehlt", false)).toBe(false);
  });
});

describe("Probe der Schrift auf einem langsamen Rechner", () => {
  it("setzt die geprobte Schrift auch nach einem Lauf über zwei Sekunden selbst, statt auf „Aktualisieren“ zu warten", () => {
    // Der Klick auf „Aktualisieren“ schlösse die Liste und nähme die Probe zurück
    expect(naechsterSchritt({ gemerkt: false, letzteMs: 2500, probe: true })).toBe("setzen");
    expect(afterRender("probe-lora", "probe-inter", 2500, false, true)).toBe("neu");
  });

  it("bleibt beim Tippen auf einem langsamen Rechner beim Knopf", () => {
    expect(naechsterSchritt({ gemerkt: false, letzteMs: 2500, probe: false })).toBe("knopf");
    expect(afterRender("alt", "neu", 2500, false, false)).toBe("knopf");
  });

  it("zeigt ein gemerktes Blatt sofort, mit und ohne Probe", () => {
    expect(naechsterSchritt({ gemerkt: true, letzteMs: 2500, probe: true })).toBe("gemerkt");
    expect(naechsterSchritt({ gemerkt: true, letzteMs: 100, probe: false })).toBe("gemerkt");
    expect(naechsterSchritt({ gemerkt: false, letzteMs: 100, probe: false })).toBe("setzen");
  });
});
