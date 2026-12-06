/*
 * Einstieg des Prozesses, der PDFs für die Belegvorschau liest (#2155), im Laufzeit-Image: scripts/container/laufzeit.ts
 * bündelt ihn, PDF_WORKER_PATH im Containerfile zeigt darauf. Außerhalb des Images startet der Baustein seinen eigenen.
 */
import "@speicherstadt/pdf/worker";
