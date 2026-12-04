import {
  MAIL_DEFAULT_CHOICE_NAME,
  MAIL_LANGUAGES,
  MAIL_TEMPLATE_KINDS,
  MAX_NAMED_MAIL_TEMPLATES,
  mailTemplateFallback,
  mailTemplateKey,
  resolveMailTemplate,
  type MailLanguage,
  type MailNamedTemplate,
  type MailTemplateKind,
  type MailTemplates,
} from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { useAction } from "../lib/use-action.ts";
import { saveMailTemplatesFn, type getMailSettings } from "../server/functions/mail.ts";
import { Field } from "./Field.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { Optionsfelder } from "./Optionsfelder.tsx";

type Data = Awaited<ReturnType<typeof getMailSettings>>;

/**
 * Vorlagen für Rechnungen, Angebote und Mahnungen in eigener Karte (#2501): je Art und Sprache die Vorgabe und weitere
 * Vorlagen mit eigenem Namen, etwa je Leistung mit eigenen Hinweisen. Beim Versand wählt man unter ihnen. Speichert für
 * sich, ohne den Zugang.
 */
export function MailTemplatesCard({ data }: { data: Data }) {
  const router = useRouter();
  const save = useServerFn(saveMailTemplatesFn);
  const s = data.settings;
  const [templates, setTemplates] = useState<MailTemplates>(s?.templates ?? {});
  const [named, setNamed] = useState<MailNamedTemplate[]>(s?.namedTemplates ?? []);
  const [language, setLanguage] = useState<MailLanguage>("de");
  const [kind, setKind] = useState<MailTemplateKind>("rechnung");
  /** gewählte Vorlage: null die Vorgabe, sonst die Kennung einer benannten */
  const [selected, setSelected] = useState<string | null>(null);
  const action = useAction();

  const kinds = (Object.keys(MAIL_TEMPLATE_KINDS) as MailTemplateKind[]).filter((k) =>
    (MAIL_TEMPLATE_KINDS[k].languages as readonly MailLanguage[]).includes(language),
  );
  const current = kinds.includes(kind) ? kind : "rechnung";
  const ownNamed = named.filter((t) => t.kind === current && t.language === language).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const active = ownNamed.find((t) => t.id === selected) ?? null;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void action.run(async () => {
      await save({ data: { templates, namedTemplates: named } });
      action.setNotice({ tone: "ok", text: "Vorlagen gespeichert." });
      await router.invalidate();
    });
  }

  function addNamed() {
    const id = crypto.randomUUID();
    setNamed((list) => [...list, { id, name: `Vorlage ${ownNamed.length + 1}`, kind: current, language, subject: "", body: "" }]);
    setSelected(id);
  }

  const setActive = (patch: Partial<MailNamedTemplate>) => setNamed((list) => list.map((t) => (t.id === active?.id ? { ...t, ...patch } : t)));

  return (
    <form className="card" onSubmit={onSubmit} aria-labelledby="mail-templates-heading">
      <h2 id="mail-templates-heading">E-Mail-Vorlagen</h2>
      {!s ? (
        <p className="small muted" style={{ margin: 0 }}>
          Richte zuerst den E-Mail-Versand ein; dann lassen sich hier Betreff und Text der E-Mails zu Rechnungen, Angeboten und Mahnungen festlegen.
        </p>
      ) : (
        <>
          <p className="small muted" style={{ margin: 0 }}>
            Je Art und Sprache; es gilt die Sprache des Belegs. Die Vorlage „{MAIL_DEFAULT_CHOICE_NAME}“ ist der Vorschlag beim Versand; leer gilt die
            allgemeine Vorlage (etwa Rechnung für eine Abschlagsrechnung), sonst der Standardtext. Weitere Vorlagen mit eigenem Namen, etwa je Leistung, wählst
            du beim Versand aus; eine zu „Rechnung (allgemein)“ gilt auch für die übrigen Rechnungen. Platzhalter: {"{art}"} (Rechnung, Abschlagsrechnung,
            Stornorechnung …), {"{nummer}"}, {"{datum}"}, {"{betrag}"}, {"{faellig}"}, {"{zahlbar}"} („, zahlbar bis zum …“, nur bei Rechnungen), {"{kunde}"},{" "}
            {"{firma}"}; bei Angeboten {"{gueltig}"}; bei Mahnungen {"{stufe}"} und {"{frist}"}, {"{betrag}"} ist dort der offene Gesamtbetrag. Mahnungen gibt
            es nur auf Deutsch.
          </p>
          <Optionsfelder
            label="Sprache der Vorlage"
            options={(Object.keys(MAIL_LANGUAGES) as MailLanguage[]).map((l) => ({ value: l, label: MAIL_LANGUAGES[l] }))}
            value={language}
            onChange={(l) => {
              setLanguage(l);
              setSelected(null);
            }}
          />
          <div className="form-row cols-2">
            <Field label="Vorlage für">
              {(control) => (
                <select
                  {...control}
                  value={current}
                  onChange={(e) => {
                    setKind(e.target.value as MailTemplateKind);
                    setSelected(null);
                  }}
                >
                  {kinds.map((k) => (
                    <option key={k} value={k}>
                      {MAIL_TEMPLATE_KINDS[k].label}
                      {named.some((t) => t.kind === k && t.language === language) ? " · mehrere Vorlagen" : ""}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Vorlage">
              {(control) => (
                <select {...control} value={active?.id ?? ""} onChange={(e) => setSelected(e.target.value || null)}>
                  <option value="">{MAIL_DEFAULT_CHOICE_NAME}</option>
                  {ownNamed.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name || "Ohne Namen"}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          {active ? (
            <NamedFields template={active} standard={resolveMailTemplate(templates, current, language)} onChange={setActive} />
          ) : (
            <DefaultFields templates={templates} kind={current} language={language} onChange={setTemplates} />
          )}
          <div className="actions" style={{ flexWrap: "wrap" }}>
            {active && (
              <button
                type="button"
                className="btn btn-danger"
                disabled={action.busy}
                onClick={() => {
                  setNamed((list) => list.filter((t) => t.id !== active.id));
                  setSelected(null);
                }}
              >
                Vorlage entfernen
              </button>
            )}
            <button type="button" className="btn" disabled={action.busy || named.length >= MAX_NAMED_MAIL_TEMPLATES} onClick={addNamed}>
              Weitere Vorlage
            </button>
            <button type="submit" className="btn btn-primary" disabled={action.busy}>
              Speichern
            </button>
          </div>
          <NoticeBanner notice={action.notice} />
        </>
      )}
    </form>
  );
}

/** Die Vorgabe der Art: leer heißt, die allgemeine Vorlage bzw. der Standardtext gilt */
function DefaultFields({
  templates,
  kind,
  language,
  onChange,
}: {
  templates: MailTemplates;
  kind: MailTemplateKind;
  language: MailLanguage;
  onChange: (templates: MailTemplates) => void;
}) {
  const key = mailTemplateKey(kind, language);
  const value = templates[key] ?? { subject: "", body: "" };
  const set = (field: "subject" | "body", text: string) => onChange({ ...templates, [key]: { ...value, [field]: text } });
  const fallback = (field: "subject" | "body") => mailTemplateFallback(templates, kind, language, field);
  const hint = (field: "subject" | "body") => {
    const source = fallback(field).source;
    return source === "standard" ? "Leer: Standardtext" : `Leer: Vorlage ${MAIL_TEMPLATE_KINDS[source.kind].label.replace(" (allgemein)", "")}`;
  };
  return (
    <>
      <Field label="Betreff" hint={hint("subject")}>
        {(control) => <input {...control} value={value.subject} onChange={(e) => set("subject", e.target.value)} placeholder={fallback("subject").text} />}
      </Field>
      <Field label="Text" hint={hint("body")}>
        {(control) => <textarea {...control} value={value.body} onChange={(e) => set("body", e.target.value)} rows={6} placeholder={fallback("body").text} />}
      </Field>
    </>
  );
}

/** Eine benannte Vorlage: leerer Betreff oder Text nimmt den der Vorgabe */
function NamedFields({
  template,
  standard,
  onChange,
}: {
  template: MailNamedTemplate;
  standard: { subject: string; body: string };
  onChange: (patch: Partial<MailNamedTemplate>) => void;
}) {
  return (
    <>
      <Field label="Name" hint="Erscheint beim Versand in der Auswahl, etwa „Wartung“ oder „Webdesign“">
        {(control) => <input {...control} value={template.name} onChange={(e) => onChange({ name: e.target.value })} maxLength={60} required />}
      </Field>
      <Field label="Betreff" hint={`Leer: Betreff der Vorlage „${MAIL_DEFAULT_CHOICE_NAME}“`}>
        {(control) => <input {...control} value={template.subject} onChange={(e) => onChange({ subject: e.target.value })} placeholder={standard.subject} />}
      </Field>
      <Field label="Text" hint={`Leer: Text der Vorlage „${MAIL_DEFAULT_CHOICE_NAME}“`}>
        {(control) => <textarea {...control} value={template.body} onChange={(e) => onChange({ body: e.target.value })} rows={6} placeholder={standard.body} />}
      </Field>
    </>
  );
}
