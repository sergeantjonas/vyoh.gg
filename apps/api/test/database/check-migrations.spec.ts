import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, test } from "vitest";
import { checkMigrations } from "./check-migrations.mts";

const SCHEMA = `
datasource db {
  provider = "postgresql"
}
enum Kind {
  SHORT
  LONG
}
model Note {
  id    Int      @id
  title String   @unique
  label String?  @db.VarChar(20)
  kind  Kind     @default(SHORT)
  at    DateTime @default(now())
}
`;
const FIRST = {
  "20270101000000_first": `BEGIN;
CREATE TYPE "Kind" AS ENUM ('SHORT', 'LONG');
CREATE TABLE "Note" (
  "id" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "label" VARCHAR(20),
  "kind" "Kind" NOT NULL DEFAULT 'SHORT',
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Note_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Note_title_key" ON "Note"("title");
COMMIT;`,
};
const NAME = "20270102000000_change";

const folders: string[] = [];
afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true });
});

function folderWith(migrations: Record<string, string>, schema = SCHEMA): string {
  const folder = mkdtempSync(path.join(tmpdir(), "vyoh-check-"));
  folders.push(folder);
  writeFileSync(path.join(folder, "schema.prisma"), schema);
  mkdirSync(path.join(folder, "migrations"));
  for (const [name, sql] of Object.entries(migrations)) {
    mkdirSync(path.join(folder, "migrations", name));
    writeFileSync(path.join(folder, "migrations", name, "migration.sql"), sql);
  }
  return folder;
}

const after = (sql: string, schema = SCHEMA) =>
  checkMigrations(
    folderWith(FIRST, schema),
    folderWith({ ...FIRST, [NAME]: `BEGIN;\n${sql}\nCOMMIT;` })
  );

describe.concurrent("the version before a change", () => {
  test.for([
    [
      "a column that is gone",
      'ALTER TABLE "Note" DROP COLUMN "label";',
      "Note.label is not there",
    ],
    [
      "a new column that has to be filled in",
      'ALTER TABLE "Note" ADD COLUMN "size" INTEGER NOT NULL;',
      "Note.size has to be filled in, and that code does not know it",
    ],
    ["a table that is gone", 'DROP TABLE "Note";', "the table Note is not there"],
    [
      "a column with another name",
      'ALTER TABLE "Note" RENAME COLUMN "label" TO "tag";',
      "Note.label is not there",
    ],
    [
      "a column that may no longer be empty",
      'ALTER TABLE "Note" ALTER COLUMN "label" SET NOT NULL;',
      "Note.label may not be empty",
    ],
    [
      "another type",
      'ALTER TABLE "Note" ALTER COLUMN "id" TYPE BIGINT;',
      "Note.id is bigint, and not integer",
    ],
    [
      "a default that is gone",
      'ALTER TABLE "Note" ALTER COLUMN "at" DROP DEFAULT;',
      "Note.at has no default",
    ],
    [
      "a value that is gone",
      `ALTER TABLE "Note" ALTER COLUMN "kind" DROP DEFAULT;
ALTER TYPE "Kind" RENAME VALUE 'LONG' TO 'WIDE';
ALTER TABLE "Note" ALTER COLUMN "kind" SET DEFAULT 'SHORT';`,
      "Note.kind does not take LONG",
    ],
    [
      "a key that an upsert needs",
      'DROP INDEX "Note_title_key";',
      "Note is no longer unique by title",
    ],
  ])("cannot live with %s", async ([_what, sql, sentence], { expect }) => {
    expect(await after(sql as string)).toEqual([`after ${NAME}, ${sentence}`]);
  });

  test("can live with what it does not notice", async ({ expect }) => {
    const found = await after(`
CREATE TABLE "Other" ("id" INTEGER NOT NULL);
ALTER TABLE "Note" ADD COLUMN "size" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "note" TEXT;
ALTER TABLE "Note" ALTER COLUMN "label" TYPE VARCHAR(50);
ALTER TYPE "Kind" ADD VALUE 'WIDE';
CREATE INDEX "Note_at_idx" ON "Note"("at");`);
    expect(found).toEqual([]);
  });

  test("can live without a column that its schema had dropped already", async ({
    expect,
  }) => {
    const schema = SCHEMA.replace(/ {2}label.*\n/, "");
    expect(await after('ALTER TABLE "Note" DROP COLUMN "label";', schema)).toEqual([]);
  });

  test("sees a column that is dropped and then made again", async ({ expect }) => {
    const found = await checkMigrations(
      folderWith(FIRST),
      folderWith({
        ...FIRST,
        [NAME]: 'BEGIN;\nALTER TABLE "Note" DROP COLUMN "label";\nCOMMIT;',
        "20270103000000_back":
          'BEGIN;\nALTER TABLE "Note" ADD COLUMN "label" VARCHAR(20);\nCOMMIT;',
      })
    );
    expect(found).toEqual([`after ${NAME}, Note.label is not there`]);
  });

  test("keeps its migrations as they are", async ({ expect }) => {
    const changed = { "20270101000000_first": "BEGIN;\nSELECT 1;\nCOMMIT;" };
    const sentence =
      "20270101000000_first is on main already, and was changed or removed";
    expect(await checkMigrations(folderWith(FIRST), folderWith(changed))).toEqual([
      sentence,
    ]);
    expect(await checkMigrations(folderWith(FIRST), folderWith({}))).toEqual([sentence]);
  });
});
