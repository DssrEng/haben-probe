import { useSyncExternalStore } from "react";

const nieAendern = () => () => {};

/**
 * Ob der Browser PDFs auf der Seite zeigt (HTML, „PDF viewing support“): false etwa in Chrome mit „PDFs herunterladen“, in
 * Firefox ohne pdf.js und in Headless-Browsern. Ältere Browser kennen die Angabe nicht und gelten als ja. Beim Rendern auf dem
 * Server und beim Hydrieren null: Erst der Browser weiß es.
 */
function usePdfAnzeige(): boolean | null {
  return useSyncExternalStore(
    nieAendern,
    () => navigator.pdfViewerEnabled !== false,
    () => null,
  );
}

/**
 * Gespeichertes PDF auf der Seite von Rechnung, Angebot und Beleg (#2113). Darunter „PDF öffnen“ in einem eigenen Tab, für
 * Browser, die eingebettet nur die erste Seite zeigen (Safari auf dem iPad); am Handy steht nur der Knopf. Ohne PDF-Anzeige
 * im Browser bliebe der Rahmen leer: dann eine Karte mit „PDF öffnen“ und „PDF herunterladen“ und kein Rahmen, der das PDF
 * lädt. Bis der Browser das sagt, steht ein leerer Rahmen in derselben Größe da, damit nichts springt.
 */
export function PdfVorschau({
  src,
  download,
  title,
  rahmen = "pdf-frame",
}: {
  src: string;
  download: string;
  title: string;
  /** Klasse des Rahmens; `doc-preview` für den Beleg, dessen Seite ihn an die Höhe des Fensters hängt */
  rahmen?: "pdf-frame" | "doc-preview";
}) {
  const anzeige = usePdfAnzeige();
  if (anzeige === false) {
    return (
      <section className="card pdf-ersatz" aria-label="PDF">
        <p className="muted" style={{ margin: 0 }}>
          Dein Browser zeigt PDFs nicht auf der Seite an. Öffne das PDF in einem eigenen Tab oder lade es herunter.
        </p>
        <div className="actions">
          <a className="btn" href={download}>
            PDF herunterladen
          </a>
          <a className="btn" href={src} target="_blank" rel="noreferrer">
            PDF öffnen
          </a>
        </div>
      </section>
    );
  }
  return (
    <section className="pdf-vorschau" aria-label="PDF">
      {anzeige === null ? <div className={rahmen} /> : <iframe className={rahmen} src={`${src}#view=Fit`} title={title} />}
      <a className="btn pdf-open" href={src} target="_blank" rel="noreferrer">
        PDF öffnen
      </a>
    </section>
  );
}
