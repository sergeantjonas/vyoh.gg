// What a statement can hold besides statements: comments, and quoted text in
// which a semicolon or the word COMMIT means nothing.
const COMMENT = /--[^\n]*|\/\*[\s\S]*?\*\//.source;
const QUOTED =
  /(?<![\w$])[eE]'(?:[^'\\]|\\[\s\S]|'')*'|'(?:[^']|'')*'|"(?:[^"]|"")*"|(?<![\w$])(?<tag>\$(?:[A-Za-z_]\w*)?\$)[\s\S]*?\k<tag>/
    .source;
const NOT_CODE = new RegExp(`(?<comment>${COMMENT})|${QUOTED}`, 'g');

const ENDS_OR_STARTS_ONE =
  /^(?:BEGIN|START\s+TRANSACTION|COMMIT|END|ROLLBACK|ABORT|PREPARE\s+TRANSACTION)\b/i;

/**
 * Whether a migration is one transaction from its first statement to its last,
 * so that nothing of it stays when it fails. Prisma adds none of its own, and
 * a `BEGIN` inside a `DO` block is not one.
 */
export function hasOwnTransaction(sql: string): boolean {
  let hasNestedComment = false;
  const statements = sql
    .replace(NOT_CODE, (_match, ...rest) => {
      const { comment } = rest.at(-1) as { comment?: string };
      if (comment === undefined) return "''";
      // Postgres counts these, and the pattern above ends at the first one.
      hasNestedComment ||= comment.lastIndexOf('/*') > 0 && !comment.startsWith('--');
      return ' ';
    })
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean);
  return (
    !hasNestedComment &&
    statements.length > 2 &&
    /^BEGIN$/i.test(statements[0] ?? '') &&
    /^COMMIT$/i.test(statements.at(-1) ?? '') &&
    !statements.slice(1, -1).some((statement) => ENDS_OR_STARTS_ONE.test(statement))
  );
}

/** Whether the first line says why this one cannot run in a transaction. */
export function saysWhyNoTransaction(sql: string): boolean {
  return /^-- no transaction: \S/.test(sql);
}
