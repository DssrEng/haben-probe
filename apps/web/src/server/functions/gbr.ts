import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "../middleware.ts";
import { UserError } from "../errors.ts";
import { gbrReportCsv } from "../modules/archiv/index.ts";
import { euerYear, gbrReport } from "../modules/jahreserklaerung/index.ts";
import { gbrPartnerSchema, gbrSharesSchema, loadCompany, saveGbrPartner, saveGbrShares } from "../modules/stammdaten/index.ts";
import { yearSchema } from "./schemas.ts";

export const saveGbrPartnerFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(gbrPartnerSchema)
  .handler(({ context, data }) => saveGbrPartner(context.user.id, data));

export const saveGbrSharesFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ year: yearSchema, shares: gbrSharesSchema }))
  .handler(({ context, data }) => saveGbrShares(context.user.id, data.year, data.shares));

export const getGbrReportCsv = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(yearSchema)
  .handler(async ({ data: year }) => {
    if ((await loadCompany()).rechtsform !== "gbr") throw new UserError("Diesen Bericht gibt es nur für die GbR.");
    const report = await gbrReport(year, (await euerYear(year)).gewinn);
    if (report.gewichtSumme === 0) throw new UserError("Erfasse zuerst den Verteilungsschlüssel für das Jahr.");
    return { filename: `Feststellung-${year}.csv`, base64: Buffer.from(gbrReportCsv(report)).toString("base64") };
  });
