import { type ReactNode, useMemo, useRef, useState } from "react";
import { trefferBereiche } from "../lib/combobox.ts";
import { KONTAKT_STUECK, kontaktListe } from "../lib/kontaktauswahl.ts";
import { Combobox } from "./Combobox.tsx";
import type { SavedContact } from "./ContactForm.tsx";
import type { FieldControlProps } from "./Field.tsx";
import { KontaktBearbeitenDialog } from "./KontaktBearbeitenDialog.tsx";
import { FeldSymbol } from "./FeldEnde.tsx";
import type { OptionsAktion } from "./Optionsliste.tsx";

export interface ContactChoice {
  id: string;
  name: string;
  ort: string;
  /** Kundennummer, bei Lieferanten die Lieferantennummer */
  nummer: string | null;
  isCustomer: boolean;
  isSupplier: boolean;
  ustId: string;
  /** Zuletzt in der Rolle verwendet (ISO-Zeitpunkt), für „Zuletzt verwendet“; null = nie */
  zuletzt: string | null;
}

/** Ein gerade im Dialog angelegter Kontakt als Eintrag der Auswahl; er steht erst nach dem Neuladen in der Liste, dann ganz oben unter „Zuletzt verwendet“ */
export const savedAsChoice = (saved: SavedContact): ContactChoice => ({
  id: saved.id,
  name: saved.name,
  ort: saved.ort ?? "",
  nummer: null,
  ustId: saved.ustId ?? "",
  isCustomer: saved.isCustomer ?? true,
  isSupplier: saved.isSupplier ?? false,
  zuletzt: new Date().toISOString(),
});

export type ContactRole = "kunde" | "lieferant";

/**
 * Einen im Dialog „Kontakt bearbeiten“ gespeicherten Kontakt in eine Liste übernehmen, die ein Formular selbst hält (die
 * Fremdrechnung lädt ihre Kunden einmal); die übrigen Einträge bleiben dieselben Objekte. Die Nummer ist die der Rolle.
 */
export function kontaktAktualisieren(liste: readonly ContactChoice[], saved: SavedContact, rolle: ContactRole): ContactChoice[] {
  return liste.map((c) =>
    c.id === saved.id
      ? {
          ...c,
          name: saved.name,
          ort: saved.ort ?? "",
          ustId: saved.ustId ?? "",
          nummer: (rolle === "kunde" ? saved.kundennummer : saved.lieferantennummer) || null,
          isCustomer: saved.isCustomer ?? c.isCustomer,
          isSupplier: saved.isSupplier ?? c.isSupplier,
        }
      : c,
  );
}

/** Was sich je Rolle unterscheidet: Platzhalter, Beschriftung der Aktion zum Anlegen und der Satz ohne Treffer */
const ROLE_TEXT: Record<ContactRole, { placeholder: string; createNamed: (name: string) => string; createEmpty: string; keineTreffer: string }> = {
  kunde: {
    placeholder: "Name, Kundennummer oder Ort",
    createNamed: (name) => `„${name}“ als neuen Kunden anlegen`,
    createEmpty: "Neuen Kunden anlegen",
    keineTreffer: "Kein Kunde passt.",
  },
  lieferant: {
    placeholder: "Name, Lieferantennummer, Ort oder USt-IdNr.",
    createNamed: (name) => `„${name}“ als neuen Lieferanten anlegen`,
    createEmpty: "Neuen Lieferanten anlegen",
    keineTreffer: "Kein Lieferant passt.",
  },
};

const inRole = (c: ContactChoice, rolle: ContactRole) => (rolle === "kunde" ? c.isCustomer : c.isSupplier);

const contactText = (c: ContactChoice) => `${c.name}${c.ort ? ` · ${c.ort}` : ""}`;

/**
 * Nach dem Dialog steht der Fokus wieder am Stift, der ihn geöffnet hat (der Dialog verschwindet aus dem Dokument); erst
 * nach dem Schließen. Der Knopf bleibt auch beim Neuladen nach dem Speichern derselbe; ist er weg, das Feld.
 */
function fokusZurueck(stift: HTMLButtonElement | null, feldId: string | undefined) {
  requestAnimationFrame(() => {
    const ziel = stift?.isConnected ? stift : feldId ? document.getElementById(feldId) : null;
    ziel?.focus();
  });
}

/** Der Name mit den Stellen, die zur Suche passen, als <mark> */
function markiert(name: string, suche: string): ReactNode {
  const bereiche = trefferBereiche(name, suche);
  if (bereiche.length === 0) return name;
  const teile: ReactNode[] = [];
  let ab = 0;
  for (const [anfang, ende] of bereiche) {
    teile.push(name.slice(ab, anfang), <mark key={anfang}>{name.slice(anfang, ende)}</mark>);
    ab = ende;
  }
  teile.push(name.slice(ab));
  return teile;
}

/**
 * Kontakt suchen und wählen: der Kunde im Rechnungs- und Angebotsentwurf, der Lieferant am Beleg und im Dauerbeleg,
 * suchbar nach Name, Nummer und Ort. Zur Auswahl stehen die Kontakte der Rolle (Kunde oder Lieferant); ein
 * schon gewählter Kontakt bleibt sichtbar. Wer die Eingabe stehen lässt, ohne zu wählen, behält den bisherigen
 * Kontakt; ein geleertes Feld nimmt ihn weg (onChoose mit leerer id).
 *
 * Das leere Feld zeigt „Zuletzt verwendet“ und darunter alle Kontakte der Rolle von A bis Z, nach einer Suche alle Treffer
 * mit dem Gesuchten im Namen hervorgehoben (`kontaktListe`); die Liste zeichnet stückweise. Neu anlegen steht als Aktion
 * in der Fußzeile, ohne onCreate fehlt sie. Mit gewähltem Kontakt steht im Feld ein Stift, der ihn im Dialog bearbeitet;
 * `symbole` kommen davor.
 */
export function ContactCombobox({
  contacts,
  contactId,
  rolle,
  disabled = false,
  required = false,
  placeholder,
  onChoose,
  onCreate,
  freitext,
  symbole = [],
  onKontaktGespeichert,
  ...control
}: FieldControlProps & {
  contacts: ContactChoice[];
  contactId: string;
  rolle: ContactRole;
  disabled?: boolean;
  required?: boolean;
  /** Statt des Platzhalters der Rolle, etwa „Für alle Kunden“ bei einer Auswahl, die leer bleiben darf */
  placeholder?: string;
  onChoose: (contactId: string) => void;
  /** Dialog für den neuen Kontakt, mit dem getippten Namen */
  onCreate?: (name: string) => void;
  freitext?: { value: string; onInput: (text: string) => void };
  /** Weitere Symbolknöpfe im Feld (`FeldSymbol`), vor dem Stift */
  symbole?: ReactNode[];
  /** Ein Kontakt wurde über den Stift geändert; für Formulare, die ihre Kontakte selbst halten (`kontaktAktualisieren`) */
  onKontaktGespeichert?: (saved: SavedContact) => void;
}) {
  const text = ROLE_TEXT[rolle];
  /** Was gerade getippt ist; null = es steht der gewählte Kontakt im Feld */
  const [query, setQuery] = useState<string | null>(null);
  /** Kontakt im Dialog „Kontakt bearbeiten“; null = zu */
  const [bearbeiten, setBearbeiten] = useState<string | null>(null);
  /** Der Stift, der den Dialog geöffnet hat; danach steht der Fokus wieder dort (der Dialog verschwindet aus dem Dokument) */
  const stiftKnopf = useRef<HTMLButtonElement | null>(null);
  /** Der Kontakt für den Dialog lädt noch */
  const [laedt, setLaedt] = useState(false);
  const choosable = useMemo(() => contacts.filter((c) => inRole(c, rolle) || c.id === contactId), [contacts, rolle, contactId]);
  const chosen = contacts.find((c) => c.id === contactId);
  const typed = (freitext ? freitext.value : query)?.trim() ?? "";
  /** Bei Lieferanten hilft die USt-IdNr. bei der Wahl: Sie steht in der zweiten Zeile und ist durchsuchbar */
  const ustIdOf = (c: ContactChoice) => (rolle === "lieferant" ? c.ustId : "");

  function choose(next: string) {
    setQuery(null);
    // Ein noch ladender Dialog gehörte zum bisherigen Kontakt
    setBearbeiten(null);
    // Derselbe Kontakt noch einmal: nichts ändern, sonst setzte das Format, Sprache und Skonto zurück
    if (next !== contactId) onChoose(next);
  }

  const suche = freitext ? freitext.value : (query ?? "");
  // Einmal je Eingabe sortiert und gesucht, nicht bei jeder Pfeiltaste: Die Liste kann Tausende Kontakte haben
  const liste = useMemo(
    () => kontaktListe(choosable, suche, (c) => [c.name, c.nummer, c.ort, rolle === "lieferant" ? c.ustId : ""], rolle),
    [choosable, suche, rolle],
  );
  const aktionen: OptionsAktion[] = onCreate
    ? [
        {
          key: "anlegen",
          icon: "plus",
          label: typed ? text.createNamed(typed) : text.createEmpty,
          run: () => {
            setQuery(null);
            onCreate(typed);
          },
        },
      ]
    : [];
  // Der Stift braucht einen gewählten Kontakt; solange getippt wird, gilt der noch nicht (DESIGN.md, Symbole im Feld)
  const stift = chosen && !disabled && (freitext || query === null) && (
    <FeldSymbol
      key="bearbeiten"
      label={`${chosen.name} bearbeiten`}
      icon="pencil"
      busy={laedt}
      onClick={(event) => {
        stiftKnopf.current = event.currentTarget;
        setBearbeiten(chosen.id);
      }}
    />
  );

  return (
    <>
      <Combobox
        {...control}
        commitOnTab
        freeText={Boolean(freitext)}
        value={freitext ? freitext.value : (query ?? (chosen ? contactText(chosen) : ""))}
        onInput={(eingabe) => {
          // Wer tippt, will den Kontakt nicht mehr bearbeiten: ein noch ladender Dialog öffnet nicht mehr
          setBearbeiten(null);
          if (freitext) freitext.onInput(eingabe);
          else setQuery(eingabe);
        }}
        search={() => liste}
        describe={(c) => ({
          key: c.id,
          label: c.name,
          meta: [c.nummer, c.ort, ustIdOf(c)].filter(Boolean).join(" · "),
          selected: c.id === contactId,
        })}
        inhalt={(eintrag) =>
          suche.trim() === "" ? undefined : (
            <>
              <span>{markiert(eintrag.label, suche)}</span>
              {eintrag.meta && <span className="combobox-meta">{eintrag.meta}</span>}
            </>
          )
        }
        onPick={(c) => choose(c.id)}
        aktionen={aktionen}
        // Ohne Kontakte und ohne Suche passt „Kein Kunde passt.“ nicht; dann steht nur das Anlegen da
        keineTreffer={suche.trim() !== "" || aktionen.length === 0 ? text.keineTreffer : null}
        stueck={KONTAKT_STUECK}
        placeholder={placeholder ?? text.placeholder}
        disabled={disabled}
        required={required}
        symbole={stift ? [...symbole, stift] : symbole}
        onBlur={() => {
          if (freitext || query === null) return;
          if (typed === "") choose("");
          else setQuery(null);
        }}
      />
      <KontaktBearbeitenDialog
        contactId={bearbeiten}
        onLaedt={setLaedt}
        onGespeichert={onKontaktGespeichert}
        onClose={() => {
          setBearbeiten(null);
          fokusZurueck(stiftKnopf.current, control.id);
        }}
      />
    </>
  );
}
