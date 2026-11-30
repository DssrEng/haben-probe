import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DocumentPreview } from "../server/modules/rechnungen/index.ts";
import { afterRender, fehlerGilt, merkeBlatt, naechsterSchritt, previewFailure, renderDelay } from "./vorschau-render.ts";

export type LoadedSheet = Omit<DocumentPreview, "svg" | "ms"> & { url: string };

/** Server-Funktion, die das Blatt aus dem Stand des Formulars setzt: renderDocumentPreview, renderDunningPreview */
export type SheetRenderer<I> = (options: { data: I }) => Promise<DocumentPreview>;

/**
 * Hält das gesetzte Blatt zum Formular aktuell, solange die Vorschau zu sehen ist. Was während eines Laufs veraltet, wird
 * verworfen; bis das neue Bild dekodiert ist, bleibt das alte stehen, damit nichts flackert. Die letzten Blätter bleiben
 * gemerkt: Kehrt das Formular zu einem ihrer Stände zurück (Esc nach einer Probe der Schrift), steht es sofort wieder da.
 */
export function useRenderedSheet<I>(renderer: SheetRenderer<I>, input: I, revision: string | null, probe = false) {
  const render = useServerFn(renderer);
  const [sheet, setSheet] = useState<LoadedSheet | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [outdated, setOutdated] = useState(false);
  const latest = useRef(0);
  const lastMs = useRef(0);
  const url = useRef<string | null>(null);
  const key = JSON.stringify([input, revision]);
  const current = useRef(input);
  current.current = input;
  const currentKey = useRef(key);
  currentKey.current = key;
  const probeRef = useRef(probe);
  probeRef.current = probe;
  const again = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const loadRef = useRef<() => Promise<void>>(async () => {});

  const gemerkt = useRef(new Map<string, LoadedSheet>());

  /** Zeigt ein Blatt; das bisher gezeigte gibt seine Adresse frei, wenn es nicht mehr gemerkt ist */
  const zeige = useCallback((blatt: LoadedSheet) => {
    const bisher = url.current;
    url.current = blatt.url;
    if (bisher && bisher !== blatt.url && ![...gemerkt.current.values()].some((b) => b.url === bisher)) URL.revokeObjectURL(bisher);
    setSheet(blatt);
    setFailure(null);
  }, []);

  const load = useCallback(async () => {
    const run = ++latest.current;
    const requested = currentKey.current;
    try {
      const { svg, ms, ...rest } = await render({ data: current.current });
      if (run !== latest.current) return;
      const next = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      const image = new Image();
      image.src = next;
      await image.decode().catch(() => undefined);
      if (run !== latest.current) return URL.revokeObjectURL(next);
      const blatt = { ...rest, url: next };
      for (const alt of merkeBlatt(gemerkt.current, requested, blatt)) if (alt.url !== url.current) URL.revokeObjectURL(alt.url);
      lastMs.current = ms;
      // Wer während eines Laufs weitertippt, sieht bei langsamen den Knopf, bei schnellen setzt Haben gleich neu
      const folge = afterRender(requested, currentKey.current, ms, gemerkt.current.has(currentKey.current), probeRef.current);
      if (folge === "verwerfen") return;
      zeige(blatt);
      setOutdated(folge === "knopf");
      clearTimeout(again.current);
      if (folge === "neu") again.current = setTimeout(() => void loadRef.current(), renderDelay(ms));
    } catch (error) {
      if (fehlerGilt(requested, currentKey.current, run === latest.current)) setFailure(previewFailure(error));
    }
  }, [render, zeige]);
  loadRef.current = load;

  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (shown.current === key) return;
    const first = shown.current === null;
    shown.current = key;
    if (first) {
      void load();
      return;
    }
    const blatt = gemerkt.current.get(key);
    const schritt = naechsterSchritt({ gemerkt: blatt !== undefined, letzteMs: lastMs.current, probe: probeRef.current });
    if (blatt && schritt === "gemerkt") {
      // Läufe für andere Stände (die zurückgenommene Probe) dürfen weder Blatt noch Fehler zeigen
      latest.current++;
      clearTimeout(again.current);
      zeige(blatt);
      setOutdated(false);
      return;
    }
    if (schritt === "knopf") {
      setOutdated(true);
      return;
    }
    const timer = setTimeout(() => void load(), renderDelay(lastMs.current));
    return () => clearTimeout(timer);
  }, [key, load, zeige]);

  useEffect(
    () => () => {
      latest.current++;
      clearTimeout(again.current);
      for (const blatt of gemerkt.current.values()) URL.revokeObjectURL(blatt.url);
      if (url.current) URL.revokeObjectURL(url.current);
    },
    [],
  );

  return { sheet, failure, outdated, refresh: load };
}
