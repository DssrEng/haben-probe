import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

/**
 * Karte der Seiten außerhalb der App (Anmeldung, Ersteinrichtung, Einladung, Zustimmung eines KI-Assistenten, Fehlerseite
 * ohne Layout): Marke, Überschrift, Inhalt. Jede Karte ohne Formular braucht einen Weg weiter, meist einen Link in `.actions`.
 */
export function AuthKarte({ titel, children }: { titel: ReactNode; children: ReactNode }) {
  return (
    <main className="auth-page">
      <div className="card auth-card">
        <div className="brand">
          <span className="brand-mark">H</span>Haben
        </div>
        <h1>{titel}</h1>
        {children}
      </div>
    </main>
  );
}

/** Weg weiter von einer Karte ohne Formular, etwa nach einem ungültigen Link (Einladung, neues Passwort) */
export function ZurAnmeldung() {
  return (
    <div className="actions">
      <Link to="/login" className="btn btn-primary">
        Zur Anmeldung
      </Link>
    </div>
  );
}
