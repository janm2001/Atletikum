import { expect, it } from "vitest";
import { startOfUtcWeek } from "@/utils/utcWeek";

it("groups Sunday and Monday by UTC even across local midnight and New Year", () => {
  expect(startOfUtcWeek(new Date("2026-01-05T00:30:00+01:00")).toISOString())
    .toBe("2025-12-29T00:00:00.000Z");
  expect(startOfUtcWeek(new Date("2026-01-05T01:00:00+01:00")).toISOString())
    .toBe("2026-01-05T00:00:00.000Z");
});
