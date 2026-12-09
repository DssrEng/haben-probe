-- Regelbesteuerung ab (#2772): Der Tag, ab dem nach dem Kleinunternehmer die Regelbesteuerung gilt, deutet den Stand
-- rückwirkend um. Wie die Jahressperre in 0065 steht hier der Kern, der ohne Anwendungslogik feststeht; die App prüft
-- mehr (den Verlauf aus dem Protokoll, auch vor dem Tag) und nennt den frühesten möglichen Tag
-- (auswertungen/regelbesteuerung-ab.ts). Abgelehnt wird ein Tag in der Zukunft und jeder Tag, ab dem unter dem
-- bisherigen Stand schon etwas festgehalten ist: eine Buchung, eine festgeschriebene Rechnung (Rechnungs- oder
-- Leistungsdatum) oder eine gesendete Voranmeldung. Ab dem früheren von altem und neuem Tag, weil sich auch beim
-- Verschieben nach hinten oder beim Entfernen die Tage dazwischen ändern.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION haben_check_company_settings() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  this_year integer;
  heute date;
  von date;
BEGIN
  heute := (now() AT TIME ZONE 'Europe/Berlin')::date;
  IF NOT NEW.kleinunternehmer
     AND (NEW.regelbesteuerung_ab IS DISTINCT FROM OLD.regelbesteuerung_ab
          OR (OLD.kleinunternehmer AND NEW.regelbesteuerung_ab IS NOT NULL)) THEN
    PERFORM haben_lock_audit_chain();
    IF NEW.regelbesteuerung_ab > heute THEN
      RAISE EXCEPTION 'Regelbesteuerung ab: Der Tag % liegt in der Zukunft.', NEW.regelbesteuerung_ab
        USING ERRCODE = 'check_violation';
    END IF;
    von := LEAST(NEW.regelbesteuerung_ab, CASE WHEN OLD.kleinunternehmer THEN NULL ELSE OLD.regelbesteuerung_ab END);
    IF von IS NOT NULL AND (
      EXISTS (SELECT 1 FROM journal_entries WHERE date >= von)
      OR EXISTS (SELECT 1 FROM invoices WHERE status = 'final'
                 AND greatest(issue_date, coalesce(service_to, service_date, issue_date)) >= von)
      OR EXISTS (SELECT 1 FROM vat_returns WHERE status = 'sent'
                 AND (make_date(year, CASE WHEN month > 40 THEN (month - 40) * 3 ELSE month END, 1) + interval '1 month' - interval '1 day')::date >= von)
    ) THEN
      RAISE EXCEPTION 'Regelbesteuerung ab: Ab dem % ist unter dem bisherigen Stand schon gebucht, eine Rechnung festgeschrieben oder eine Voranmeldung gesendet.', von
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW.kontenrahmen IS NOT DISTINCT FROM OLD.kontenrahmen
     AND NEW.versteuerung IS NOT DISTINCT FROM OLD.versteuerung
     AND NOT (NEW.kleinunternehmer AND NOT OLD.kleinunternehmer) THEN
    RETURN NEW;
  END IF;
  PERFORM haben_lock_audit_chain();
  this_year := extract(year FROM heute)::integer;
  IF EXISTS (SELECT 1 FROM journal_entries WHERE date >= make_date(this_year, 1, 1)) THEN
    RAISE EXCEPTION 'Im Jahr % gibt es schon Buchungen. Kontenrahmen, Versteuerung und Kleinunternehmer lassen sich nur zum Jahreswechsel umstellen, bevor im neuen Jahr gebucht wird.', this_year
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
SELECT set_config('haben.actor', '', true);
