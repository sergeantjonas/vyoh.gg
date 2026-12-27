import { describe, expect, it } from "vitest";
import css from "./motion.css?raw";

// Every rule for `selector`, with the preludes of the blocks around it.
function rulesFor(selector: string): { around: string[]; body: string }[] {
  const found: { around: string[]; body: string }[] = [];
  const open: string[] = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === "{") {
      open.push(text.slice(start, i).trim());
    } else if (char === "}") {
      const prelude = open.pop();
      if (prelude === selector)
        found.push({ around: [...open], body: text.slice(start, i) });
    } else if (char !== ";" || open.at(-1) === selector) {
      continue;
    }
    start = i + 1;
  }
  return found;
}

describe("motion.css", () => {
  // The class does nothing by itself: without this rule, what carries it stays
  // hidden for visitors with reduced motion, and outside the media query nobody
  // would see an entrance.
  it("forces the end state of a Motion entrance under reduced motion only", () => {
    const rules = rulesFor(".motion-entrance");
    expect(rules).toHaveLength(1);
    expect(rules[0]?.around).toEqual(["@media (prefers-reduced-motion: reduce)"]);
    const declarations = rules[0]?.body.split(";").map((line) => line.trim());
    expect(declarations?.filter(Boolean)).toEqual([
      "opacity: 1 !important",
      "transform: none !important",
      "filter: none !important",
      "clip-path: none !important",
    ]);
  });
});
