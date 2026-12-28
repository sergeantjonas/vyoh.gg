import type { ErrorEvent } from "@sentry/nestjs";

// Prisma prints the whole call that it refuses, `{ where: { id: "…" } }`, between
// the name of the call and what is wrong with it. That is its form in production.
// Elsewhere it quotes the source around the call, and there no DSN is set.
const PRINTED_CALL = /(invocation:\s*)\{\n[\s\S]*\n\}/g;

/**
 * Take the values of a query out of the message of a `PrismaClientValidationError`.
 * `databaseQueryData` does not reach them: to Sentry this is the text of an error
 * like any other. What stays is the name of the call and Prisma's own reason,
 * which names the argument and the two types.
 */
export function dropQueryValues(event: ErrorEvent): ErrorEvent {
  for (const error of event.exception?.values ?? []) {
    if (error.value) error.value = error.value.replace(PRINTED_CALL, "$1{…}");
  }
  return event;
}
