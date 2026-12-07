-- Umsätze von Hand (#1867). Ein Eintrag bleibt, wie er ist; nur die Fundstelle auf dem Kontoauszug lässt sich nachtragen
-- (GoBD, BMF 28.11.2019, Rz. 72 ff.), jede Änderung steht im Audit-Log. Der Trigger prüft ein zweites Mal, was der Server
-- vorher prüft: Der Umsatz kommt aus einem Import „hand“ auf einem Bankkonto, eine Gegenzeile hebt genau ihren Eintrag auf.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
CREATE TRIGGER bank_manual_entries_audit AFTER INSERT OR UPDATE ON bank_manual_entries
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER bank_manual_entries_no_truncate BEFORE TRUNCATE ON bank_manual_entries
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
--> statement-breakpoint
CREATE FUNCTION haben_check_bank_manual_entry_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.id IS DISTINCT FROM OLD.id OR NEW.transaction_id IS DISTINCT FROM OLD.transaction_id
     OR NEW.reverses_id IS DISTINCT FROM OLD.reverses_id OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Ein Umsatz von Hand bleibt unverändert; nur die Fundstelle lässt sich ändern' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER bank_manual_entries_locked BEFORE UPDATE OR DELETE ON bank_manual_entries
  FOR EACH ROW EXECUTE FUNCTION haben_check_bank_manual_entry_change();
--> statement-breakpoint
CREATE FUNCTION haben_check_new_bank_manual_entry() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  neu bank_transactions%ROWTYPE;
  alt bank_transactions%ROWTYPE;
  original bank_manual_entries%ROWTYPE;
BEGIN
  SELECT t.* INTO neu FROM bank_transactions t
    JOIN bank_imports i ON i.id = t.import_id
    JOIN bank_accounts a ON a.id = t.bank_account_id
   WHERE t.id = NEW.transaction_id AND i.format = 'hand' AND a.purpose <> 'zahlungsdienstleister';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ein Umsatz von Hand braucht einen Import „hand“ auf einem Bankkonto' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.reverses_id IS NOT NULL THEN
    SELECT * INTO original FROM bank_manual_entries WHERE id = NEW.reverses_id;
    SELECT * INTO alt FROM bank_transactions WHERE id = original.transaction_id;
    IF original.reverses_id IS NOT NULL OR alt.bank_account_id <> neu.bank_account_id OR alt.amount + neu.amount <> 0
       OR alt.booking_date <> neu.booking_date OR alt.currency <> neu.currency THEN
      RAISE EXCEPTION 'Die Gegenzeile eines Stornos hebt genau einen eingetragenen Umsatz am selben Tag auf' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER bank_manual_entries_check BEFORE INSERT ON bank_manual_entries
  FOR EACH ROW EXECUTE FUNCTION haben_check_new_bank_manual_entry();
--> statement-breakpoint
-- Die Verrechnung eines Stornos mit seinem Original bleibt: Aufgehoben wären beide Umsätze wieder offen, der Fehler wieder da.
CREATE FUNCTION haben_check_bank_storno_neutralization() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.reverses_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM bank_manual_entries g JOIN bank_manual_entries o ON o.id = g.reverses_id
     WHERE (g.transaction_id, o.transaction_id) IN ((NEW.transaction_id, NEW.counter_transaction_id), (NEW.counter_transaction_id, NEW.transaction_id))
  ) THEN
    RAISE EXCEPTION 'Ein Storno lässt sich nicht aufheben; trag den Umsatz neu ein' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER bank_neutralizations_storno BEFORE INSERT ON bank_neutralizations
  FOR EACH ROW EXECUTE FUNCTION haben_check_bank_storno_neutralization();
