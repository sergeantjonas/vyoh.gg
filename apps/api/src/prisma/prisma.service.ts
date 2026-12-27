import { Injectable, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({
      adapter: new PrismaPg({
        connectionString: process.env.DATABASE_URL,
        // One pool serves every controller *and* every cron poller, so a
        // handful of slow queries can starve the sync tick as easily as a page
        // load. Seven, and one more for `/health`, because the platform's
        // Postgres has 17 for everyone, and a check of a new version runs beside
        // the live one. Under load they were as fast as twenty: the api's own
        // thread is what runs out first (measured 2026-12-27,
        // docs/working-notes/ops/start-and-stop.md).
        max: 7,
        // Nothing here caps how long a query may run: Postgres defaults
        // `statement_timeout` to 0, meaning never. A query that hangs holds its
        // connection until it finishes, and the pool is the shared resource, so
        // one pathological query becomes everyone's problem. Ten seconds is far
        // above any query this app issues — the heaviest analytics window is
        // measured in tens of milliseconds — and well below the point at which
        // a caller has given up anyway.
        statement_timeout: 10_000,
      }),
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
