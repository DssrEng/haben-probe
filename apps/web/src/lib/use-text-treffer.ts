import { useEffect, useState } from "react";
import { istVolltextSuche } from "./volltext.ts";

const KEINE: ReadonlySet<string> = new Set();

/**
 * Ids der Einträge, die nur der Server über Positionen oder Texte findet (#2075), für Listen, die sonst im Browser
 * suchen. Fragt nach einer kurzen Pause und nur bei Texteingaben ab drei Zeichen; bis zur Antwort, und wenn die Anfrage
 * scheitert, bleibt es bei den Treffern im Browser. `laden` muss stabil sein (eine Funktion außerhalb der Komponente).
 */
export function useTextTreffer(query: string, laden: (suche: string) => Promise<string[]>): ReadonlySet<string> {
  const suche = query.trim();
  const aktiv = istVolltextSuche(suche);
  const [treffer, setTreffer] = useState<{ suche: string; ids: ReadonlySet<string> } | null>(null);
  useEffect(() => {
    if (!aktiv) return;
    let gilt = true;
    const timer = setTimeout(() => {
      laden(suche)
        .then((ids) => {
          if (gilt) setTreffer({ suche, ids: new Set(ids) });
        })
        .catch(() => {
          // Die Liste zeigt weiter, was im Browser passt
        });
    }, 300);
    return () => {
      gilt = false;
      clearTimeout(timer);
    };
  }, [suche, aktiv, laden]);
  return aktiv && treffer?.suche === suche ? treffer.ids : KEINE;
}
