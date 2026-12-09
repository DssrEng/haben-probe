-- Regelbesteuerung ab (#2772): Der Tag, ab dem nach dem Kleinunternehmer die Regelbesteuerung gilt, deutet den Stand
-- rückwirkend um. Wie die Jahressperre in 0065 sperrt die Datenbank, was sich ändert, auch an der App vorbei; die App
-- prüft dasselbe genau aus dem Verlauf und nennt den frühesten möglichen Tag (auswertungen/regelbesteuerung-ab.ts).
-- Abgelehnt wird ein Tag in der Zukunft und jeder, der Tage trifft, an denen unter dem bisherigen Stand schon etwas
-- festgehalten ist: eine Buchung, eine festgeschriebene Rechnung (Rechnungs- oder Leistungsdatum) oder eine gesendete
-- Voranmeldung.
--
-- Welche Tage sich ändern, folgt packages/core/src/kleinunternehmer-stand.ts (kleinunternehmerVerlauf):
-- - ab dem früheren von neuem und bisherigem Wechsel W; ohne angegebenen Tag ist W der Tag der Umstellung im Protokoll;
-- - davor nur, wenn bisher nie Kleinunternehmer: dann alles vor dem Tag.
-- Ein Tag, der nicht nach dem Beginn K des letzten Kleinunternehmer-Abschnitts liegt, beträfe einen früheren Wechsel und
-- wird abgelehnt (letztesEinschalten), wenn davor eine echte Regelbesteuerung gespeichert war; die unbestätigte
-- Erstanlage der Firmendaten zählt wie in kleinunternehmerStand nicht. Einen angegebenen Tag zu entfernen lehnt die
-- Datenbank ab wie die App (regelbesteuerungAbNach): Danach zählte der Tag der Umstellung als Wechsel.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
-- Ob zwischen lo (einschließlich) und hi (ausschließlich) etwas festgehalten ist; null heißt offen
CREATE OR REPLACE FUNCTION haben_regelbesteuerung_festgehalten(lo date, hi date) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM journal_entries
                 WHERE (lo IS NULL OR date >= lo) AND (hi IS NULL OR date < hi))
      OR EXISTS (SELECT 1 FROM invoices WHERE status = 'final'
                 AND (lo IS NULL OR greatest(issue_date, coalesce(service_to, service_date, issue_date)) >= lo)
                 AND (hi IS NULL OR least(issue_date, coalesce(service_from, service_date, issue_date)) < hi))
      OR EXISTS (SELECT 1 FROM vat_returns WHERE status = 'sent'
                 AND (lo IS NULL OR (make_date(year, CASE WHEN month > 40 THEN (month - 40) * 3 ELSE month END, 1)
                                     + interval '1 month' - interval '1 day')::date >= lo)
                 AND (hi IS NULL OR make_date(year, CASE WHEN month > 40 THEN (month - 40) * 3 - 2 ELSE month END, 1) < hi))
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION haben_check_company_settings() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  this_year integer;
  heute date;
  k_tag date;
  k_seq bigint;
  wechsel date;
  von date;
  regel_davor boolean;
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
    -- K: Beginn des letzten Kleinunternehmer-Abschnitts
    SELECT (a.at AT TIME ZONE 'Europe/Berlin')::date, a.seq INTO k_tag, k_seq FROM audit_log a
      WHERE a.table_name = 'company' AND a.new_value->>'kleinunternehmer' = 'true'
        AND coalesce(a.old_value->>'kleinunternehmer', 'false') = 'false'
      ORDER BY a.seq DESC LIMIT 1;
    IF NEW.regelbesteuerung_ab IS NULL THEN
      RAISE EXCEPTION 'Regelbesteuerung ab: Ein angegebener Tag (%) lässt sich nicht entfernen, nur verschieben.', OLD.regelbesteuerung_ab
        USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.kleinunternehmer THEN
      wechsel := NULL;
    ELSE
      -- W: der bisherige Wechsel, ohne angegebenen Tag der Tag der Umstellung
      wechsel := coalesce(OLD.regelbesteuerung_ab, (
        SELECT (a.at AT TIME ZONE 'Europe/Berlin')::date FROM audit_log a
          WHERE a.table_name = 'company' AND a.new_value->>'kleinunternehmer' = 'false'
            AND a.old_value->>'kleinunternehmer' = 'true'
          ORDER BY a.seq DESC LIMIT 1));
    END IF;
    von := LEAST(NEW.regelbesteuerung_ab, wechsel);
    -- Regelbesteuerung vor K nur aus Einträgen, die auch der Verlauf der App zählt (stammdaten/kleinunternehmer-verlauf.ts:
    -- kleinunternehmerStand): ohne die unbestätigte Erstanlage und ohne Verwaltungsupdates ohne bestätigte Firmendaten.
    -- Nur die Ausnahme dort (vor der Einrichtung gebucht) fehlt; dann ist die Datenbank milder als die App.
    regel_davor := k_tag IS NOT NULL AND EXISTS (
      SELECT 1 FROM audit_log a
        WHERE a.table_name = 'company' AND a.seq < k_seq AND a.new_value->>'kleinunternehmer' = 'false'
          AND NOT (a.action = 'INSERT' AND CASE WHEN a.new_value ? 'firmendaten_gespeichert_at'
                                                THEN a.new_value->'firmendaten_gespeichert_at' = 'null'::jsonb
                                                ELSE a.actor = 'system:setup' AND a.new_value->>'name' = '' END)
          AND (NOT a.new_value ? 'firmendaten_gespeichert_at'
               OR a.action = 'INSERT'
               OR a.old_value->>'kleinunternehmer' IS DISTINCT FROM 'false'
               OR coalesce(a.new_value->'regelbesteuerung_ab', 'null'::jsonb) IS DISTINCT FROM coalesce(a.old_value->'regelbesteuerung_ab', 'null'::jsonb)
               OR (a.new_value->'firmendaten_gespeichert_at' <> 'null'::jsonb
                   AND a.new_value->'firmendaten_gespeichert_at' IS DISTINCT FROM a.old_value->'firmendaten_gespeichert_at')));
    IF regel_davor AND NEW.regelbesteuerung_ab <= k_tag THEN
      RAISE EXCEPTION 'Regelbesteuerung ab: Der % liegt nicht nach dem letzten Wechsel zum Kleinunternehmer am %.', NEW.regelbesteuerung_ab, k_tag
        USING ERRCODE = 'check_violation';
    END IF;
    IF haben_regelbesteuerung_festgehalten(von, NULL) THEN
      RAISE EXCEPTION 'Regelbesteuerung ab: Ab dem % ist unter dem bisherigen Stand schon gebucht, eine Rechnung festgeschrieben oder eine Voranmeldung gesendet.', von
        USING ERRCODE = 'check_violation';
    END IF;
    IF k_tag IS NULL AND haben_regelbesteuerung_festgehalten(NULL, NEW.regelbesteuerung_ab) THEN
      RAISE EXCEPTION 'Regelbesteuerung ab: Vor dem % galt bisher die Regelbesteuerung, und darunter ist schon gebucht, eine Rechnung festgeschrieben oder eine Voranmeldung gesendet.', NEW.regelbesteuerung_ab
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
