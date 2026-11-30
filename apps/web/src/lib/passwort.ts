/** Mindestlänge eines lokalen Passworts: für better-auth (server/auth.ts), die Konto-Werkzeuge und die Formulare */
export const PASSWORT_MIN = 12;

/** „Nur mit Passkey anmelden“ (#2280) geht erst ab so vielen Passkeys, damit ein verlorenes Gerät nicht aussperrt */
export const PASSKEYS_NUR_PASSKEY = 2;

/** Höchstlänge eines lokalen Passworts, wie die Vorgabe von better-auth (`maxPasswordLength`), auch für den Link (#2300) */
export const PASSWORT_MAX = 128;

/** Eigener Pfad zum Einlösen eines Links für ein neues Passwort (#2300), neben Better Auth; Server: server/passwort-link.ts */
export const PASSWORT_LINK_PFAD = "/api/auth/password-link";
