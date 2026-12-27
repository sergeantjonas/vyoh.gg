import { Injectable, Logger, type OnModuleDestroy } from "@nestjs/common";
import { Pool } from "pg";

// First it connects, when it has to, and then it asks. The platform counts two
// seconds without an answer as no answer.
const STEP_MS = 750;

/**
 * Asks over a connection of its own. In Prisma's pool the question would wait
 * behind slow queries, and a busy api would look like one without a database.
 */
@Injectable()
export class DatabaseCheck implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseCheck.name);
  private readonly pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: STEP_MS,
    query_timeout: STEP_MS,
    idleTimeoutMillis: 0,
  });
  private asking: Promise<boolean> | undefined;
  private didAnswer = true;

  constructor() {
    // A database that restarts ends this connection, and the next question makes
    // a new one. Without a listener the error would end the process.
    this.pool.on("error", () => {});
  }

  /** Whoever asks meanwhile gets the same answer, so nobody waits for two. */
  answers(): Promise<boolean> {
    this.asking ??= this.ask().finally(() => {
      this.asking = undefined;
    });
    return this.asking;
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  private async ask(): Promise<boolean> {
    try {
      await this.pool.query("select 1");
      if (!this.didAnswer) this.logger.log("the database answers again");
      this.didAnswer = true;
    } catch (err) {
      // Asked all the time, so only the first of a row is in the log.
      if (this.didAnswer) this.logger.error(`the database does not answer: ${err}`);
      this.didAnswer = false;
    }
    return this.didAnswer;
  }
}
