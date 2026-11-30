import { renderDunningPreview } from "../server/functions/dunning.ts";
import { blattRevision, type DesignDraft, SchriftProbe } from "./DesignPanel.tsx";
import { RenderedSheet } from "./RenderedSheet.tsx";

/** Das gesetzte Blatt der Mahnung mit der ungespeicherten Gestaltung samt Probe */
export function Mahnungsblatt({
  input,
  logo,
  draft,
}: {
  input: Omit<Parameters<typeof renderDunningPreview>[0]["data"], "design">;
  logo: string | null;
  draft: DesignDraft;
}) {
  return (
    <RenderedSheet
      label="Vorschau der Mahnung"
      render={renderDunningPreview}
      revision={blattRevision(logo, draft)}
      input={{ ...input, design: draft.vorschau }}
      hinweis={<SchriftProbe draft={draft} />}
      probe={draft.geprobt !== null}
    />
  );
}
