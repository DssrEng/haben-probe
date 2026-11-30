import { type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { auswahlTaste, type Getippt, sprungStart, sprungZiel, tipptNoch, weiterTippen, type Zeile } from "../lib/optionsliste.ts";
import { FeldEnde, feldEndeStil } from "./FeldEnde.tsx";
import {
  alleEintraege,
  type OptionsEintrag,
  type OptionsGruppe,
  type OptionsInhalt,
  Optionsliste,
  mausBewegt,
  optionId,
  useOptionsliste,
  aktionenId,
  type OptionsAktion,
  zeilenMitAktionen,
} from "./Optionsliste.tsx";
import { OptionsBlatt, useBlatt } from "./OptionsBlatt.tsx";

export interface AuswahlOption {
  value: string;
  label: string;
  /** Ein Satz unter der Bezeichnung */
  beschreibung?: ReactNode;
  /** Gesperrt mit Grund; der Eintrag bleibt ausgegraut sichtbar */
  gesperrt?: ReactNode;
}

export interface AuswahlGruppe {
  titel: string;
  optionen: AuswahlOption[];
}

/**
 * Auswahl aus einer festen Liste statt `<select>`: ein Knopf, der die Liste aufklappt, nach dem WAI-ARIA-Muster
 * „Select-Only Combobox“ (https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-select-only/). Ohne Tippfeld;
 * Buchstaben springen zum passenden Eintrag. Kann, was `<select>` nicht kann: Gruppen mit Überschrift, ein Satz je
 * Eintrag, gesperrte Einträge mit Grund, eine eigene Darstellung je Eintrag und eine Fußzeile mit Aktionen.
 *
 * Steht in `Field` wie `<select>` und nimmt `{...control}` an; die Liste heißt dann wie der Feldname mit „Einträge“
 * dahinter (`Field` gibt dem `<label>` die id `<id>-label`), damit die Suche nach dem Feldnamen auch bei offener Liste
 * nur den Knopf findet. Ohne `Field` nennt `label` den Namen des Knopfs. `onProbe` bekommt den Eintrag unter Pfeiltasten
 * oder Maus und null, wenn wieder `value` gilt (gewählt, Esc, Liste zu).
 *
 * Am Handy (`useBlatt`) öffnet die Liste als Blatt von unten (`OptionsBlatt`); darin hat die Liste selbst den Fokus und
 * dieselben Tasten, beim Schließen kehrt er zum Knopf zurück.
 */
export function Auswahl({
  id,
  label,
  value,
  onChange,
  optionen,
  gruppen,
  inhalt,
  aktionen = [],
  bleibtOffen = false,
  onProbe,
  platzhalter = "Bitte wählen",
  disabled = false,
  required = false,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
  className,
  symbole = [],
}: {
  id?: string;
  /** Zugänglicher Name, wenn kein `<label>` aus `Field` zum Knopf gehört */
  label?: string;
  value: string | null;
  onChange: (value: string) => void;
  optionen?: AuswahlOption[];
  /** Statt `optionen`: Einträge unter Überschriften */
  gruppen?: AuswahlGruppe[];
  inhalt?: (eintrag: OptionsEintrag, zustand: OptionsInhalt) => ReactNode | undefined;
  /** Aktionen in der Fußzeile, nach den Einträgen per Pfeiltaste erreichbar; Enter, Leertaste oder Klick lösen sie aus, Tab und Alt+Pfeil hoch nie */
  aktionen?: OptionsAktion[];
  bleibtOffen?: boolean;
  onProbe?: (value: string | null) => void;
  /** Steht im Knopf, solange nichts gewählt ist */
  platzhalter?: string;
  disabled?: boolean;
  required?: boolean;
  "aria-describedby"?: string | undefined;
  "aria-invalid"?: boolean | undefined;
  className?: string;
  /** Symbolknöpfe im Feld vor dem Pfeil (`FeldSymbol`) */
  symbole?: ReactNode[];
}) {
  const listId = useId();
  const huelle = useRef<HTMLDivElement>(null);
  const { blatt, blattId, knopf, listeRef } = useAuswahlBlatt();
  const vomLabel = useLabelKlick(id);

  const listenGruppen = zuGruppen(gruppen ?? [{ titel: "", optionen: optionen ?? [] }], value);
  const eintraege = alleEintraege(listenGruppen);
  const zeilen = zeilenMitAktionen(eintraege, aktionen);
  const gewaehlt = eintraege.findIndex((eintrag) => eintrag.gewaehlt);
  // Wie bei <select> meldet nur ein anderer Wert eine Änderung; denselben noch einmal zu wählen, schließt nur
  const liste = useOptionsliste({
    zeilen,
    gewaehlt,
    bleibtOffen,
    onWaehle: (key) => key !== value && onChange(key),
    onProbe,
    onAktion: (key) => aktionen.find((aktion) => aktion.key === key)?.run(),
  });

  useAktivSichtbar(liste, listId);

  // Das Blatt steht im DOM in der Hülle; einen Tipp daneben fängt es selbst
  useKlickDaneben(huelle, liste.offen, () => liste.schritt({ typ: "abbrechen" }));

  const { tastatur, setTastatur, tasten, vonMaus } = useTastaturModus(useAuswahlTasten(liste, zeilen, gewaehlt));

  const anzeige = eintraege[gewaehlt]?.label ?? value;
  const feldname = useFeldname(id, label, liste.offen);
  const optionsliste = liste.offen && (
    <Optionsliste
      id={listId}
      label={`${feldname} Einträge`.trim()}
      gruppen={listenGruppen}
      aktiv={liste.aktiv}
      onWaehle={(zeile) => liste.schritt({ typ: "waehlen", zeile })}
      onUeberfahren={(zeile) => liste.schritt({ typ: "bewegen", zeile })}
      inhalt={inhalt}
      haken
      tastatur={tastatur}
      leer={<p className="combobox-note">Keine Einträge</p>}
      aktionen={aktionen}
      steuerung={blatt ? { ref: listeRef, onKeyDown: tasten } : undefined}
    />
  );
  return (
    <div ref={huelle} className={className ? `auswahl ${className}` : "auswahl"} style={feldEndeStil(symbole)} onMouseMove={vonMaus}>
      <button
        ref={knopf}
        type="button"
        id={id}
        role="combobox"
        aria-label={label}
        // Am Handy öffnet ein Blatt (Dialog), darin hat die Liste den Fokus
        aria-haspopup={blatt ? "dialog" : "listbox"}
        aria-expanded={liste.offen}
        aria-controls={ariaControls(liste.offen, blatt ? [blattId] : [eintraege.length > 0 && listId, aktionen.length > 0 && aktionenId(listId)])}
        aria-activedescendant={!blatt && liste.offen && liste.aktiv >= 0 ? optionId(listId, liste.aktiv) : undefined}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        aria-required={required || undefined}
        disabled={disabled}
        className="auswahl-knopf"
        onKeyDown={tasten}
        // Die Leertaste wählt schon beim Drücken; löste ein Browser beim Loslassen noch einen Klick aus, ginge die Liste
        // gleich wieder auf oder zu
        onKeyUp={(event) => {
          if (event.key === " ") event.preventDefault();
        }}
        onClick={(event) => {
          if (vomLabel.current) {
            vomLabel.current = false;
            event.currentTarget.focus();
            return;
          }
          // Safari fokussiert Knöpfe beim Klick nicht; ohne Fokus erreichten Tasten und Blur die offene Liste nicht
          event.currentTarget.focus();
          setTastatur(false);
          liste.schritt(liste.offen ? { typ: "abbrechen" } : { typ: "oeffnen", zeile: Math.max(gewaehlt, 0) });
        }}
        onBlur={(event) => {
          // In die Fußzeile und ins Blatt darf der Fokus wandern, ohne dass die Liste schließt
          if (blatt || huelle.current?.contains(event.relatedTarget as Node | null)) return;
          if (liste.offen) liste.schritt({ typ: "abbrechen" });
        }}
      >
        <span className={anzeige ? "auswahl-wert" : "auswahl-wert auswahl-platzhalter"}>{anzeige || platzhalter}</span>
      </button>
      <FeldEnde symbole={symbole} />
      <AuswahlBlatt
        an={blatt}
        id={blattId}
        titel={feldname}
        liste={listeRef}
        knopf={knopf}
        bleibtOffen={bleibtOffen}
        onSchliessen={() => liste.schritt({ typ: "abbrechen" })}
      >
        {optionsliste}
      </AuswahlBlatt>
    </div>
  );
}

/** Der aktive Eintrag rollt in die offene Liste, wenn Tasten oder Öffnen ihn wechseln */
function useAktivSichtbar(liste: { offen: boolean; aktiv: number }, listId: string) {
  useEffect(() => {
    if (liste.offen && liste.aktiv >= 0)
      document.getElementById(optionId(listId, liste.aktiv))?.closest(".combobox-option")?.scrollIntoView({ block: "nearest" });
  }, [liste.offen, liste.aktiv, listId]);
}

/** Wer zuletzt bewegt hat: Die Tastatur zeigt am aktiven Eintrag den Fokusring, die Maus nur die Tönung */
function useTastaturModus(onKeyDown: (event: KeyboardEvent<HTMLElement>) => void) {
  const [tastatur, setTastatur] = useState(false);
  const tasten = (event: KeyboardEvent<HTMLElement>) => {
    setTastatur(true);
    onKeyDown(event);
  };
  // Safari meldet mousemove auch, wenn die Liste unter dem ruhenden Zeiger rollt (mausBewegt)
  const vonMaus = (event: MouseEvent) => mausBewegt(event) && setTastatur(false);
  return { tastatur, setTastatur, tasten, vonMaus };
}

/** Was das Blatt am Handy braucht: ob es gilt, seine id, der Knopf für den Fokus danach und die Liste für den Fokus darin */
function useAuswahlBlatt() {
  return { blatt: useBlatt(), blattId: useId(), knopf: useRef<HTMLButtonElement>(null), listeRef: useRef<HTMLDivElement>(null) };
}

/**
 * Die offene Liste, am Handy (`an`) im Blatt; bleibt sie nach der Wahl offen, braucht das Blatt einen sichtbaren Ausgang
 * („Fertig“)
 */
function AuswahlBlatt({
  an,
  id,
  titel,
  liste,
  knopf,
  bleibtOffen,
  onSchliessen,
  children,
}: {
  an: boolean;
  id: string;
  titel: string;
  liste: RefObject<HTMLDivElement | null>;
  knopf: RefObject<HTMLButtonElement | null>;
  bleibtOffen: boolean;
  onSchliessen: () => void;
  children: ReactNode;
}) {
  if (!an || !children) return children;
  const fertig = (
    <button type="button" className="btn" onClick={onSchliessen}>
      Fertig
    </button>
  );
  return (
    <OptionsBlatt id={id} titel={titel} startFokus={liste} zurueck={knopf} onSchliessen={onSchliessen} fuss={bleibtOffen ? fertig : undefined}>
      {children}
    </OptionsBlatt>
  );
}

/**
 * Der Name der offenen Liste kommt aus dem Label von `Field` (`<id>-label`), gelesen nach dem Öffnen statt im Render. Ein
 * Verweis per aria-labelledby auf dasselbe Label fände getByLabel bei offener Liste zweimal
 */
function useFeldname(id: string | undefined, label: string | undefined, offen: boolean): string {
  const [ausLabel, setAusLabel] = useState("");
  useLayoutEffect(() => {
    if (offen && !label && id) setAusLabel(document.getElementById(`${id}-label`)?.textContent ?? "");
  }, [offen, label, id]);
  return label ?? (offen ? ausLabel : "");
}

/**
 * Ein Druck außerhalb schließt die offene Liste, auch ohne blur: iOS nimmt einem Knopf den Fokus nicht, wenn man auf etwas
 * tippt, das keinen Fokus nimmt (wie MonthPicker und MoreActionsMenu)
 */
function useKlickDaneben(huelle: RefObject<HTMLElement | null>, offen: boolean, schliessen: () => void) {
  const schliessenRef = useRef(schliessen);
  schliessenRef.current = schliessen;
  useEffect(() => {
    if (!offen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!huelle.current?.contains(event.target as Node)) schliessenRef.current();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [huelle, offen]);
}

/** `aria-controls` nur bei offener Liste, mit den ids, die es gibt */
const ariaControls = (offen: boolean, ids: (string | false)[]) => (offen ? ids.filter(Boolean).join(" ") || undefined : undefined);

/** Die Optionen als Gruppen der Optionsliste; der Schlüssel eines Eintrags ist sein Wert */
function zuGruppen(gruppen: AuswahlGruppe[], value: string | null): OptionsGruppe[] {
  return gruppen.map((gruppe, index) => ({
    key: `g${index}`,
    ...(gruppe.titel ? { titel: gruppe.titel } : {}),
    eintraege: gruppe.optionen.map((option) => ({
      key: option.value,
      label: option.label,
      beschreibung: option.beschreibung,
      gesperrt: option.gesperrt,
      gewaehlt: option.value === value,
    })),
  }));
}

/** Tasten auf dem Knopf (`auswahlTaste`) und der Sprung per Buchstabe zum passenden Eintrag */
function useAuswahlTasten(liste: ReturnType<typeof useOptionsliste>, zeilen: Zeile[], gewaehlt: number) {
  const optionen = zeilen.filter((zeile) => !zeile.aktion).length;
  const getippt = useRef<Getippt>({ text: "", zeit: 0 });

  function springe(zeichen: string) {
    getippt.current = weiterTippen(getippt.current, zeichen, Date.now());
    const ziel = sprungZiel(
      zeilen.flatMap((zeile) => (zeile.aktion ? [] : [zeile.label])),
      sprungStart({ offen: liste.offen, aktiv: liste.aktiv, gewaehlt, anzahl: optionen }),
      getippt.current.text,
    );
    if (ziel < 0) return;
    liste.schritt(liste.offen ? { typ: "bewegen", zeile: ziel } : { typ: "oeffnen", zeile: ziel });
  }

  return function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.nativeEvent.isComposing) return;
    const taste = auswahlTaste(
      event.key,
      { alt: event.altKey, ctrl: event.ctrlKey, meta: event.metaKey },
      { offen: liste.offen, aktiv: liste.aktiv, anzahl: optionen, aktionen: zeilen.length - optionen, gewaehlt, tippt: tipptNoch(getippt.current, Date.now()) },
    );
    if (!taste) return;
    if (taste.prevent) event.preventDefault();
    if (taste.stop) event.stopPropagation();
    // Eine andere Taste beendet die Eingabe; „/“ und danach Esc und „s“ suchen „s“, nicht „/s“
    if (taste.aktion !== "tippen") getippt.current = { text: "", zeit: 0 };
    switch (taste.aktion) {
      case "oeffnen":
      case "bewegen":
        return liste.schritt({ typ: taste.aktion, zeile: taste.zeile });
      case "waehlen":
        return liste.schritt({ typ: "waehlen", zeile: liste.aktiv, schliessen: taste.schliessen });
      case "abbrechen":
        return liste.schritt({ typ: "abbrechen" });
      case "tippen":
        return springe(taste.zeichen);
    }
  };
}

/**
 * Ein Klick auf das Label von Field wird als Klick auf den Knopf weitergereicht; er soll nur fokussieren wie bei
 * `<select>`. Markiert wird der Klick auf das Label, nicht der Druck auf den Knopf: So öffnet auch ein Klick ohne
 * Maustaste, etwa die Standardaktion eines Screenreaders, die Liste.
 */
function useLabelKlick(id: string | undefined) {
  const vomLabel = useRef(false);
  useEffect(() => {
    const feldLabel = id ? document.getElementById(`${id}-label`) : null;
    if (!feldLabel) return;
    const merken = () => {
      vomLabel.current = true;
    };
    feldLabel.addEventListener("click", merken);
    return () => feldLabel.removeEventListener("click", merken);
  }, [id]);
  return vomLabel;
}
