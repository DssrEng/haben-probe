import { useServerFn } from "@tanstack/react-start";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import {
  DEFAULT_DESIGN,
  eingebautesLayout,
  LETTERHEAD_FONTS,
  type LayoutDocumentType,
  layoutLogo,
  layoutOptionen,
  layoutVorgaben,
  type LayoutVorgaben,
  type LetterheadFont,
  type LetterheadDesign,
  type LetterheadDesignInput,
  type LogoPosition,
  type LogoSize,
} from "@haben/core";
import { belegFamilie, istBelegschrift, schriftDesEintrags, schriftGruppen } from "../lib/belegschrift.ts";
import { useAction } from "../lib/use-action.ts";
import { useLoadedState } from "../lib/use-loaded-state.ts";
import { saveLetterheadDesign } from "../server/functions/logo.ts";
import { AccentField } from "./AccentField.tsx";
import { Auswahl } from "./Auswahl.tsx";
import { Field } from "./Field.tsx";
import { layoutHint, LayoutHintText, layoutHintId, type LayoutHints } from "./LayoutHint.tsx";
import { LogoUpload } from "./LogoUpload.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { Segmented } from "./Segmented.tsx";
import { LayoutOptionFields } from "./LayoutOptionFields.tsx";

/** Ungespeicherte Änderungen an der Gestaltung: Die Vorschau zeigt sie sofort, gespeichert wird erst auf Zuruf */
export function useDesignDraft(initial: LetterheadDesign = DEFAULT_DESIGN) {
  const [saved, setSaved] = useLoadedState(initial);
  const [changes, setChanges] = useState<LetterheadDesignInput>({});
  const [probe, setProbe] = useState<LetterheadDesignInput | null>(null);
  const design = { ...saved, ...changes };
  return {
    design,
    changes,
    /** Was das Blatt zeigt: die Änderungen und darüber die Probe; gespeichert werden nur die Änderungen */
    vorschau: probe ? { ...changes, ...probe } : changes,
    geprobt: probe,
    probe: setProbe,
    dirty: (Object.keys(changes) as (keyof LetterheadDesignInput)[]).some((key) => changes[key] !== saved[key]),
    set: (input: LetterheadDesignInput) => setChanges((current) => ({ ...current, ...input })),
    discard: () => {
      setChanges({});
      setProbe(null);
    },
    /** Nach dem Speichern: Der Editor lädt nicht neu, damit getippte Eingaben im Formular bleiben. Was sich seit dem Klick geändert hat, bleibt ungespeichert stehen */
    commit: (sent: LetterheadDesignInput) => {
      setSaved((current) => ({ ...current, ...sent }));
      setChanges(
        (current) =>
          Object.fromEntries(Object.entries(current).filter(([key, value]) => value !== sent[key as keyof LetterheadDesignInput])) as LetterheadDesignInput,
      );
    },
  };
}

export type DesignDraft = ReturnType<typeof useDesignDraft>;

/**
 * Revision des Blatts: das Logo und die Gestaltung samt Probe. Nach dem Speichern sind die Änderungen leer wie vor der
 * ersten, das Blatt muss trotzdem neu gesetzt werden und darf kein gemerktes von vorher zeigen. Wird die geprobte Schrift
 * gewählt, bleibt der Stand derselbe, und das Blatt der Probe gilt weiter
 */
export const blattRevision = (logo: string | null, draft: DesignDraft): string => JSON.stringify([logo, { ...draft.design, ...draft.geprobt }]);

/** Über dem Blatt, solange es eine Schrift nur zur Probe zeigt: Das Feld nennt weiter die gewählte, am Handy ist es verdeckt */
export function SchriftProbe({ draft }: { draft: DesignDraft }) {
  const font = draft.geprobt?.font;
  if (!font || font === draft.design.font) return null;
  return (
    <p className="sheet-probe" role="status">
      Probe: {font === "layout" ? "Schrift des Layouts" : LETTERHEAD_FONTS[font].name}. Klick oder Enter übernimmt, Esc nimmt zurück.
    </p>
  );
}

const LOGO_SIZE_OPTIONS: { value: LogoSize; label: string; name: string }[] = [
  { value: "s", label: "S", name: "Klein" },
  { value: "m", label: "M", name: "Mittel" },
  { value: "l", label: "L", name: "Groß" },
];

const LOGO_POSITION_OPTIONS: { value: LogoPosition; label: string; name: string }[] = [
  { value: "links", label: "Links", name: "Links" },
  { value: "mitte", label: "Mitte", name: "Mitte" },
  { value: "rechts", label: "Rechts", name: "Rechts" },
];

const SWITCHES = [
  { key: "foldMarks", label: "Falz- und Lochmarken" },
  { key: "giroCode", label: "GiroCode" },
  { key: "customerNumber", label: "Kundennummer" },
  { key: "itemNumber", label: "Artikelnummer", positions: true },
  { key: "vatColumn", label: "Spalte USt je Position", positions: true },
] as const;

/** Ziffern und Eurozeichen, wie sie auf dem Beleg stehen; nur zum Ansehen, kein Teil des Namens */
const SCHRIFTPROBE = "Rechnung · 1.234,56 €";

/** Eintrag der Liste „Schrift“: der Name in seiner Schrift, darunter die Probe; „Wie im Layout“ ohne festes Layout ohne beides */
function SchriftEintrag({ label, font }: { label: string; font: LetterheadFont | undefined }) {
  if (!font) return undefined;
  return (
    <span className="belegschrift" style={{ fontFamily: belegFamilie(font) }}>
      <span>{label}</span>
      <span className="belegschrift-probe" aria-hidden="true">
        {SCHRIFTPROBE}
      </span>
    </span>
  );
}

/** Der Knopf zeigt den gewählten Namen in seiner Schrift; als Variable, damit die Liste darunter sie nicht erbt */
const schriftStil = (font: LetterheadFont | undefined) => (font ? ({ "--belegschrift": belegFamilie(font) } as CSSProperties) : undefined);

/** Logo und Schalter; gleich im Panel der Vorschau und in den Einstellungen */
export function DesignOptionFields({
  design,
  onChange,
  vatRates = 0,
  positions = true,
  logoUpload,
  hints,
  vorgaben,
  logoStellen,
  onProbe,
}: {
  design: LetterheadDesign;
  onChange: (input: LetterheadDesignInput) => void;
  /** Probe aus der Liste „Schrift“ (Maus oder Pfeiltasten), null = wieder das Gewählte; nur wo ein Blatt daneben steht */
  onProbe?: ((input: LetterheadDesignInput | null) => void) | undefined;
  /** Steuersätze des geöffneten Belegs; in den Einstellungen gibt es keinen */
  vatRates?: number;
  /** Ohne Positionen (Mahnung) fehlen die Schalter, die nur auf Positionen wirken */
  positions?: boolean;
  /** Das Hochladen; deaktiviert es selbst, wenn layoutHint(hints, "logo") aus ist, der Hinweis steht hier */
  logoUpload: ReactNode;
  /** Nur in den Einstellungen: Einstellungen, die ein zugeordnetes eigenes Layout nicht verwendet */
  hints?: LayoutHints | undefined;
  /** Vorgaben des eingebauten Layouts, wo eines feststeht (Vorschau); nennt die Schrift bei „Wie im Layout“ */
  vorgaben?: LayoutVorgaben | undefined;
  /** Stellen, die das eingebaute Layout erlaubt; die anderen sind aus */
  logoStellen?: readonly LogoPosition[] | undefined;
}) {
  const hint = (option: string) => layoutHint(hints, option);
  // Hängt die Liste mit einer Probe aus, ohne zuzuklappen (Layout gewechselt, Spalte geschlossen), gilt wieder das Gewählte
  const probeRef = useRef(onProbe);
  probeRef.current = onProbe;
  useEffect(() => () => probeRef.current?.(null), []);
  const stellenAus = LOGO_POSITION_OPTIONS.map((option) => option.value).filter(
    (stelle) => (stelle === "mitte" && hint("logoMitte")?.aus) || (logoStellen && !logoStellen.includes(stelle)),
  );
  return (
    <>
      <section>
        <h3>Schrift</h3>
        <Field label="Schrift" hideLabel hint={hint("font")?.text}>
          {(control) => (
            <div className="belegschrift-feld" style={schriftStil(schriftDesEintrags(design.font, vorgaben?.font))}>
              <Auswahl
                {...control}
                value={design.font}
                disabled={hint("font")?.aus}
                gruppen={schriftGruppen(vorgaben?.font)}
                inhalt={(eintrag) => SchriftEintrag({ label: eintrag.label, font: schriftDesEintrags(eintrag.key, vorgaben?.font) })}
                // Offen zum Vergleichen nur neben dem Blatt; in den Einstellungen steht keine Vorschau daneben
                bleibtOffen={onProbe !== undefined}
                onProbe={onProbe && ((value) => onProbe(value !== null && istBelegschrift(value) ? { font: value } : null))}
                onChange={(value) => istBelegschrift(value) && onChange({ font: value })}
              />
            </div>
          )}
        </Field>
      </section>
      <section>
        <h3>Logo</h3>
        {logoUpload}
        <LayoutHintText option="logo" hint={hint("logo")} />
        <div className="design-logo-row">
          <fieldset className="field">
            <legend>Größe</legend>
            <Segmented
              label="Größe des Logos"
              options={LOGO_SIZE_OPTIONS}
              value={design.logoSize}
              onChange={(logoSize) => onChange({ logoSize })}
              disabled={hint("logoSize")?.aus}
              describedBy={layoutHintId("logoSize", hint("logoSize"))}
            />
          </fieldset>
          <fieldset className="field">
            <legend>Stelle</legend>
            <Segmented
              label="Stelle des Logos"
              options={LOGO_POSITION_OPTIONS}
              value={design.logoPosition}
              onChange={(logoPosition) => onChange({ logoPosition })}
              disabled={hint("logoPosition")?.aus}
              disabledValues={stellenAus}
              describedBy={
                [layoutHintId("logoPosition", hint("logoPosition")), layoutHintId("logoMitte", hint("logoMitte"))].filter(Boolean).join(" ") || undefined
              }
            />
          </fieldset>
        </div>
        <LayoutHintText option="logoSize" hint={hint("logoSize")} />
        <LayoutHintText option="logoPosition" hint={hint("logoPosition")} />
        <LayoutHintText option="logoMitte" hint={hint("logoMitte")} />
      </section>
      <section>
        <h3>Auf dem Blatt</h3>
        <div>
          {SWITCHES.filter((entry) => positions || !("positions" in entry)).map(({ key, label }) => {
            const entry = hint(key);
            const box = (
              <label key={key} className="checkbox">
                <input
                  type="checkbox"
                  checked={design[key]}
                  disabled={entry?.aus}
                  aria-describedby={layoutHintId(key, entry)}
                  onChange={(event) => onChange({ [key]: event.target.checked })}
                />
                {label}
              </label>
            );
            // Hinweis außerhalb des Labels, sonst zählte er zum Namen (DESIGN.md)
            return entry ? (
              <div key={key} className="checkbox-hinted">
                {box}
                <LayoutHintText option={key} hint={entry} />
              </div>
            ) : (
              box
            );
          })}
        </div>
        {!design.vatColumn && vatRates > 1 && (
          <div className="banner banner-info" role="status">
            Dieser Beleg hat mehrere Steuersätze, deshalb bleibt die Spalte USt stehen.
          </div>
        )}
        <p className="small muted">
          {positions && "Bei mehreren Steuersätzen bleibt die Spalte USt stehen. "}Pflichtangaben und Summen lassen sich hier nicht ausblenden.
        </p>
      </section>
    </>
  );
}

/** Spalte neben dem Blatt: Gestaltung ändern und im Blatt sehen, ohne das Formular zu verlassen */
export function DesignPanel({
  draft,
  vatRates,
  positions = true,
  logo,
  onLogoChanged,
  layoutType,
}: {
  draft: DesignDraft;
  vatRates: number;
  /** Belegart der Vorschau; ihr Layout bestimmt Optionen, Vorgaben und erlaubte Stellen des Logos */
  layoutType: LayoutDocumentType;
  /** Ohne Positionen (Mahnung) fehlen Artikelnummer und Spalte USt */
  positions?: boolean;
  logo: string | null;
  onLogoChanged: (sha256: string | null) => void;
}) {
  const save = useServerFn(saveLetterheadDesign);
  const { busy, notice, run } = useAction();

  const onSave = () =>
    run(async () => {
      const sent = draft.changes;
      await save({ data: sent });
      draft.commit(sent);
    }, "Gespeichert. Gilt für alles, was ab jetzt erzeugt wird.");

  const ref = draft.design.layouts[layoutType];
  const layout = ref.kind === "eingebaut" ? eingebautesLayout(ref.id) : undefined;
  const optionen = layout ? layoutOptionen(layout, draft.design.layoutOptions[layout.id]) : {};
  const vorgaben = layout ? layoutVorgaben(layout, optionen) : undefined;

  return (
    <aside className="design-panel" aria-label="Gestaltung">
      <div className="design-panel-body">
        <section className="layout-options">
          <h3>Layout: {layout ? layout.name : "eigenes"}</h3>
          <p className="small muted">Ändern unter Einstellungen › Beleggestaltung</p>
          {layout && <LayoutOptionFields layoutId={layout.id} design={draft.design} onChange={(layoutOptions) => draft.set({ layoutOptions })} />}
        </section>
        <AccentField accent={draft.design.accent} fromLayout={draft.design.accentFromLayout} layoutAccent={vorgaben?.accent} onChange={draft.set} />
        <DesignOptionFields
          vorgaben={vorgaben}
          logoStellen={layout ? layoutLogo(layout, optionen) : undefined}
          design={draft.design}
          onChange={draft.set}
          onProbe={draft.probe}
          vatRates={vatRates}
          positions={positions}
          logoUpload={<LogoUpload sha256={logo} onChanged={onLogoChanged} />}
        />
      </div>
      <div className="design-panel-foot">
        <p className="small muted">
          Gilt für alles, was ab jetzt erzeugt wird, auch für offene Entwürfe; ohne Speichern ist es nur eine Vorschau. Festgeschriebene PDFs bleiben
          unverändert.
          {draft.dirty && " Beim Schließen der Vorschau gehen ungespeicherte Änderungen verloren."}
        </p>
        <NoticeBanner notice={notice} />
        <div className="actions">
          <button type="button" className="btn" disabled={busy || !draft.dirty} onClick={draft.discard}>
            Verwerfen
          </button>
          <button type="button" className="btn btn-primary" disabled={busy || !draft.dirty} onClick={() => void onSave()}>
            Gestaltung speichern
          </button>
        </div>
      </div>
    </aside>
  );
}
