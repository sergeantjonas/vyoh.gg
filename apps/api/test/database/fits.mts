import type { Client } from "pg";

type Column = {
  table: string;
  name: string;
  type: string;
  required: boolean;
  hasDefault: boolean;
  isComputed: boolean;
  /** Of an enum. */
  values: string[];
};
type Unique = { table: string; columns: string[] };

export type Tables = { columns: Column[]; uniques: Unique[] };

/**
 * What would stop code that knows the tables of `before` from reading and
 * writing in those of `after`, as one sentence for each. It does not see a new
 * rule, such as a `unique` on a column that was there, or a change of meaning.
 */
export function misfits(before: Tables, after: Tables): string[] {
  return [...columnsInTheWay(before.columns, after.columns), ...lostKeys(before, after)];
}

function columnsInTheWay(before: Column[], after: Column[]): string[] {
  const tables = [...new Set(before.map((column) => column.table))];
  return tables.flatMap((table) => {
    const known = before.filter((column) => column.table === table);
    const there = after.filter((column) => column.table === table);
    if (there.length === 0) return [`the table ${table} is not there`];
    const added = there.filter(
      (now) =>
        now.required && !now.hasDefault && !known.some(({ name }) => name === now.name)
    );
    return [
      ...known.flatMap((column) =>
        changesInTheWay(
          column,
          there.find(({ name }) => name === column.name)
        )
      ),
      ...added.map(
        ({ name }) =>
          `${table}.${name} has to be filled in, and that code does not know it`
      ),
    ];
  });
}

function changesInTheWay(column: Column, now: Column | undefined): string[] {
  const at = `${column.table}.${column.name}`;
  if (now === undefined) return [`${at} is not there`];
  const lost = column.values.filter((value) => !now.values.includes(value));
  const found: [boolean, string][] = [
    [
      now.type !== column.type && !(roomIn(now.type) > roomIn(column.type)),
      `${at} is ${now.type}, and not ${column.type}`,
    ],
    [lost.length > 0, `${at} does not take ${lost.join(" or ")}`],
    [now.required && !column.required, `${at} may not be empty`],
    [now.isComputed && !column.isComputed, `${at} is computed, and cannot be written`],
    [column.required && column.hasDefault && !now.hasDefault, `${at} has no default`],
  ];
  return found.filter(([isSo]) => isSo).map(([, sentence]) => sentence);
}

/** Of a type for text. A comparison with any other type is false. */
function roomIn(type: string): number {
  if (type === "text" || type === "character varying") return Number.POSITIVE_INFINITY;
  return Number(/^character varying\((\d+)\)$/.exec(type)?.[1]);
}

/** An `upsert` names its columns, and Postgres refuses it without a key on those. */
function lostKeys(before: Tables, after: Tables): string[] {
  const isThere = ({ table, columns }: Unique) =>
    columns.every((name) =>
      after.columns.some((column) => column.table === table && column.name === name)
    );
  const isSame = (one: Unique, other: Unique) =>
    one.table === other.table && one.columns.join() === other.columns.join();
  return before.uniques
    .filter((key) => isThere(key) && !after.uniques.some((other) => isSame(key, other)))
    .map(({ table, columns }) => `${table} is no longer unique by ${columns.join(", ")}`);
}

/** The tables of a database, in the words of Postgres. */
export async function look(db: Client): Promise<Tables> {
  const columns = await db.query<Column>(`
    select relname as "table", attname as name,
           format_type(atttypid, atttypmod) as type, attnotnull as required,
           atthasdef or attidentity <> '' as "hasDefault",
           attgenerated <> '' or attidentity = 'a' as "isComputed",
           (select coalesce(json_agg(enumlabel), '[]') from pg_enum
             where enumtypid in (atttypid, (select typelem from pg_type where oid = atttypid))
           ) as values
      from pg_attribute
      join pg_class on pg_class.oid = attrelid
     where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v')
       and attnum > 0 and not attisdropped
     order by relname, attnum`);
  const uniques = await db.query<Unique>(`
    select relname as "table",
           (select json_agg(attname order by attname) from pg_attribute
             where attrelid = indrelid and attnum = any(indkey)) as columns
      from pg_index
      join pg_class on pg_class.oid = indrelid
     where relnamespace = 'public'::regnamespace
       and indisunique and indisvalid and indpred is null and indexprs is null`);
  return { columns: columns.rows, uniques: uniques.rows };
}
