import { definePlugin } from "nitro";
import { schliesseBelegseiten } from "../modules/belege/index.ts";

// Wie die Verbindungen zu PostgreSQL (datenbank.ts) hielte der Prozess der Belegvorschau (#2155) den Server nach
// SIGTERM am Leben, bis podman stop nach 10 s SIGKILL schickt.
export default definePlugin((nitroApp) => {
  nitroApp.hooks.hook("close", () => schliesseBelegseiten());
});
