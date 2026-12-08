import { describe, expect, it } from "vitest";
import { neuerZeilenschluessel } from "./zeilenschluessel.ts";

describe("neuerZeilenschluessel", () => {
  it("gibt nie denselben Schlüssel zweimal, auch nicht über Formulare hinweg", () => {
    const schluessel = Array.from({ length: 1000 }, () => neuerZeilenschluessel());
    expect(new Set(schluessel).size).toBe(1000);
  });
});
