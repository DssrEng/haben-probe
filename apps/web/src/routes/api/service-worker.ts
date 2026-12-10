import { createFileRoute } from "@tanstack/react-router";
import workerUrl from "../../share-worker.ts?worker&url";

/** Öffentlicher Einstieg für /sw.js: Vite bündelt den Worker samt derselben Upload-Logik wie die Seite */
export const Route = createFileRoute("/api/service-worker")({
  server: {
    handlers: {
      GET: () => new Response(`importScripts(${JSON.stringify(workerUrl)});`, { headers: { "content-type": "text/javascript; charset=utf-8" } }),
    },
  },
});
