/// <reference lib="webworker" />
import { grosseDateienAuslagern } from "./lib/teil-upload-transfer.ts";

const worker = self as unknown as ServiceWorkerGlobalScope;

// Keine Offline-Ablage von Buchhaltungsdaten; nur Installation und das Teilen-Ziel brauchen den Worker
worker.addEventListener("install", () => void worker.skipWaiting());
worker.addEventListener("activate", (event) => event.waitUntil(worker.clients.claim()));
worker.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "POST" || url.origin !== worker.location.origin || url.pathname !== "/api/belege/teilen") return;
  // Keine Formulare fremder Seiten übernehmen; der Server prüft die Herkunft ebenfalls
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return;
  if (!site && request.headers.has("origin") && request.headers.get("origin") !== url.origin) return;
  event.respondWith(
    (async () => {
      const form = await request.formData();
      await grosseDateienAuslagern(form);
      const headers = new Headers(request.headers);
      // fetch setzt die Boundary des neuen Formulars selbst
      headers.delete("content-type");
      headers.delete("content-length");
      return fetch(new Request(request, { headers, body: form }));
    })().catch((error: unknown) => {
      if (error instanceof Error && "status" in error && error.status === 401) return Response.redirect(new URL("/login", url), 303);
      return new Response(error instanceof Error ? error.message : "Hochladen fehlgeschlagen.", { status: 400 });
    }),
  );
});
