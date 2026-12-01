import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "../middleware.ts";
import { layoutsNeedingFont, listFonts, MAX_FONT_BYTES, removeFont, saveFont } from "../modules/stammdaten/index.ts";

/** Eigene Schriften für eigene Layouts (#1376) */
export const getFonts = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(() => listFonts());

/** Die Datei kommt als Base64, wie es der Browser liest; ohne Bestätigung der Lizenz kein Hochladen */
export const uploadFont = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ filename: z.string().max(255), base64: z.string().max(Math.ceil((MAX_FONT_BYTES * 4) / 3) + 16), licenseConfirmed: z.boolean() }))
  .handler(({ data, context }) =>
    saveFont(context.user.id, { filename: data.filename, data: new Uint8Array(Buffer.from(data.base64, "base64")), licenseConfirmed: data.licenseConfirmed }),
  );

/** Namen der eigenen Layouts, die die Familie ohne diese Datei nicht mehr fänden; vor dem Löschen, setzt jedes Layout einmal */
export const getFontUsage = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(({ data }) => layoutsNeedingFont(data));

export const deleteFont = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(async ({ data, context }) => {
    await removeFont(context.user.id, data);
    return { ok: true };
  });
