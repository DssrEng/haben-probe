import { afterEach, describe, expect, it, vi } from "vitest";
import { today } from "./today.ts";

describe("today", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("hält in E2E-Folgejobs den Tag des gesicherten Abzugs fest", () => {
    vi.stubEnv("E2E_TODAY", "2026-12-08");
    expect(today(new Date("2026-12-09T00:05:00+01:00"))).toBe("2026-12-08");
  });

  it("ignoriert ein ungültiges E2E-Datum", () => {
    vi.stubEnv("E2E_TODAY", "nicht-ein-datum");
    expect(today(new Date("2026-12-09T00:05:00+01:00"))).toBe("2026-12-09");
  });

  it("ignoriert ein E2E-Datum, das kein Kalenderdatum ist", () => {
    vi.stubEnv("E2E_TODAY", "2026-02-30");
    expect(today(new Date("2026-12-09T00:05:00+01:00"))).toBe("2026-12-09");
  });

  it("akzeptiert einen gültigen Schalttag als E2E-Datum", () => {
    vi.stubEnv("E2E_TODAY", "2024-02-29");
    expect(today(new Date("2026-12-09T00:05:00+01:00"))).toBe("2024-02-29");
  });
});
