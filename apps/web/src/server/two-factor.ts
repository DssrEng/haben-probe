import { twoFactor } from "better-auth/plugins";

/**
 * Das vorhandene Plugin übernimmt TOTP, Verschlüsselung, Einmalcodes und Versuchssperren. Sein Standard erfasst nur
 * Passwort-Anmeldungen; denselben Abschluss-Hook auch nach der vollständig geprüften WebAuthn-Anmeldung ausführen.
 * https://better-auth.com/docs/plugins/2fa#sign-in-with-2fa
 */
export function authenticatorPlugin() {
  const plugin = twoFactor({ issuer: "Haben" });
  return {
    ...plugin,
    hooks: {
      after: plugin.hooks.after.map((hook) => ({
        ...hook,
        matcher: (ctx: Parameters<typeof hook.matcher>[0]) => hook.matcher(ctx) || ctx.path === "/passkey/verify-authentication",
      })),
    },
  };
}
