import { describe, expect, it } from "vitest";
import { anfangsAbgewaehlt } from "./FastbillDatev.tsx";

describe("anfangsAbgewaehlt", () => {
  it("hakt das laufende Jahr anfangs nicht an, alle früheren schon (#2027)", () => {
    expect([...anfangsAbgewaehlt([2023, 2024, 2026], new Date(2026, 10, 30))]).toEqual([2026]);
    expect([...anfangsAbgewaehlt([2023, 2024], new Date(2026, 10, 30))]).toEqual([]);
  });
});
