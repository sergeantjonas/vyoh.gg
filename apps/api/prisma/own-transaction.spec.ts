import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { hasOwnTransaction, saysWhyNoTransaction } from "./own-transaction.mts";

const MIGRATIONS = path.resolve(process.cwd(), "prisma/migrations");

/** These ran before the rule existed, and stay as they are. */
const LAST_BEFORE_THE_RULE = "20261005120000_steam_enrichment_about_html_fetched_at";
const BEFORE_THE_RULE = 72;

describe("a migration", () => {
  const without = readdirSync(MIGRATIONS)
    .filter((name) => existsSync(path.join(MIGRATIONS, name, "migration.sql")))
    .filter((name) => {
      const sql = readFileSync(path.join(MIGRATIONS, name, "migration.sql"), "utf8");
      return !hasOwnTransaction(sql) && !saysWhyNoTransaction(sql);
    });

  it("starts with BEGIN; and ends with COMMIT;, or says in its first line why not", () => {
    // `-- no transaction: <why>`, as for CREATE INDEX CONCURRENTLY.
    expect(without.filter((name) => name > LAST_BEFORE_THE_RULE)).toEqual([]);
  });

  it("has to do so too when it is dated before the rule", () => {
    expect(without.filter((name) => name <= LAST_BEFORE_THE_RULE)).toHaveLength(
      BEFORE_THE_RULE
    );
  });
});

describe("hasOwnTransaction", () => {
  it.each([
    ["the plain form", "BEGIN;\nALTER TABLE a ADD b int;\nCOMMIT;\n"],
    [
      "a comment around it",
      "-- Why; not\nBEGIN;\nSELECT 1;\n/* a; b */\nCOMMIT;\n-- done",
    ],
    ["a block with its own BEGIN", "BEGIN;\nDO $$ BEGIN PERFORM 1; END $$;\nCOMMIT;"],
    [
      "quoted text",
      `BEGIN;\nINSERT INTO a VALUES ('it''s; COMMIT;', E'\\'; END');\nCOMMIT;`,
    ],
  ])("accepts %s", (_what, sql) => {
    expect(hasOwnTransaction(sql)).toBe(true);
  });

  it.each([
    ["nothing around it", "ALTER TABLE a ADD b int;"],
    ["only a BEGIN inside a DO block", "DO $$\nBEGIN\n  PERFORM 1;\nEND $$;"],
    ["a DO block with both words", "DO $x$\nBEGIN;\nPERFORM 1;\nCOMMIT;\n$x$;"],
    ["a comment that says so", "-- BEGIN;\nSELECT 1;\n-- COMMIT;"],
    ["a statement before it", "SELECT 1;\nBEGIN;\nSELECT 2;\nCOMMIT;"],
    ["a statement after it", "BEGIN;\nSELECT 1;\nCOMMIT;\nSELECT 2;"],
    ["two of them", "BEGIN;\nSELECT 1;\nCOMMIT;\nBEGIN;\nSELECT 2;\nCOMMIT;"],
    ["one that is never completed", "BEGIN;\nSELECT 1;"],
    [
      "two of them behind a word that ends in e",
      "BEGIN;\nSELECT 'x' LIKE 'y' ESCAPE'\\'; COMMIT;\nSELECT 1;\nBEGIN;\nSELECT 'x';\nCOMMIT;",
    ],
    [
      "two of them behind a comment in a comment",
      "BEGIN;\n/* /* */ ' */\nCOMMIT;\nSELECT 1;\nBEGIN;\nSELECT 'x';\nCOMMIT;",
    ],
    ["one that is taken back", "BEGIN;\nSELECT 1;\nROLLBACK;\nSELECT 2;\nCOMMIT;"],
  ])("refuses %s", (_what, sql) => {
    expect(hasOwnTransaction(sql)).toBe(false);
  });
});

describe("saysWhyNoTransaction", () => {
  it("asks for the reason, in the first line", () => {
    const sql = "CREATE INDEX CONCURRENTLY a ON b (c);";
    expect(saysWhyNoTransaction(`-- no transaction: CONCURRENTLY\n${sql}`)).toBe(true);
    expect(saysWhyNoTransaction(`-- no transaction:\n${sql}`)).toBe(false);
    expect(saysWhyNoTransaction(`${sql}\n-- no transaction: CONCURRENTLY`)).toBe(false);
  });
});
