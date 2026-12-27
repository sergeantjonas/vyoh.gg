import { Injectable, Logger } from "@nestjs/common";
import { DiscoveryService } from "@nestjs/core";
import * as Sentry from "@sentry/nestjs";

/**
 * For a service with work of its own at every start, such as catching up on what
 * a cron missed. Use this and not `OnModuleInit` or `OnApplicationBootstrap`:
 * Nest waits for those before it listens, and calls them in a check as well.
 */
export interface OnListening {
  onListening(): void | Promise<void>;
}

/**
 * Whether work may start by itself in this process. Not in a check of a new
 * version, where the live one runs beside it on the same database, and not with
 * made-up secrets, which Riot and Steam would refuse.
 */
export function mayStartWork(env: NodeJS.ProcessEnv = process.env): boolean {
  const isSet = (value = "") => value !== "" && value !== "false";
  return !isSet(env.DEPLOY_CHECK) && !isSet(env.EXAMPLE_SECRETS);
}

@Injectable()
export class BackgroundWork {
  private readonly logger = new Logger(BackgroundWork.name);

  constructor(private readonly discovery: DiscoveryService) {}

  /** Called once, by `main.ts`, when the api listens. The crons start with Nest. */
  start(): void {
    if (!mayStartWork()) {
      this.logger.log("no work starts by itself in this process");
      return;
    }
    for (const { instance, name } of this.discovery.getProviders()) {
      if (hasWork(instance)) void this.run(instance, String(name));
    }
  }

  // The api serves without this work, so a failure is reported and ends nothing.
  private async run(service: OnListening, name: string): Promise<void> {
    try {
      await service.onListening();
    } catch (err) {
      this.logger.error(
        `${name} failed at start`,
        err instanceof Error ? err.stack : err
      );
      Sentry.captureException(err, { tags: { atStart: name } });
    }
  }
}

function hasWork(instance: unknown): instance is OnListening {
  return typeof (instance as OnListening | null)?.onListening === "function";
}
