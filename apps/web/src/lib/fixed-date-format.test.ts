import { describe, expect, it } from "vitest";
import { type FixedDatePattern, fixedDateFormat } from "./fixed-date-format";

// Literal strings rather than a comparison with `Intl`: the text must stay put
// when an engine's language data changes, which is what a comparison would hide.
describe("fixedDateFormat", () => {
  it.each<[FixedDatePattern, string]>([
    ["d MMM", "3 Sept"],
    ["d MMM y", "3 Sept 2026"],
    ["d MMM y, HH:mm", "3 Sept 2026, 00:05"],
    ["dd MMM y", "03 Sept 2026"],
    ["EEE d MMM", "Thu 3 Sept"],
    ["EEE, d MMM y", "Thu, 3 Sept 2026"],
    ["MMM y", "Sept 2026"],
  ])("writes %s as %s", (pattern, text) => {
    // 22:05 UTC on the 2nd is already the 3rd in Brussels.
    const date = new Date("2026-09-02T22:05:00Z");
    expect(fixedDateFormat(pattern, "Europe/Brussels").format(date)).toBe(text);
  });

  it("names every month", () => {
    const format = fixedDateFormat("d MMM", "UTC");
    const names = Array.from({ length: 12 }, (_, m) =>
      format.format(new Date(Date.UTC(2026, m, 1)))
    );
    expect(names.join(", ")).toBe(
      "1 Jan, 1 Feb, 1 Mar, 1 Apr, 1 May, 1 Jun, 1 Jul, 1 Aug, 1 Sept, 1 Oct, 1 Nov, 1 Dec"
    );
  });

  it("throws on an invalid date, which callers catch", () => {
    expect(() => fixedDateFormat("d MMM", "UTC").format(new Date("nope"))).toThrow(
      RangeError
    );
  });
});
