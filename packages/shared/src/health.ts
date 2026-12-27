/** Which build a process runs. `GET /health` of the api and of the page server says so. */
export interface Deployment {
  /** `unknown` outside an image. */
  commit: string;
  /** Rises with every deploy of the platform. `null` where nothing gave it a number. */
  deployNumber: number | null;
}

/** Body of `GET /health`. Anything but `ok` comes with a 503. */
export interface HealthResponse extends Deployment {
  status: "ok" | "the database does not answer";
}

export function readDeployment(env: Record<string, string | undefined>): Deployment {
  const deployNumber = Number(env.DEPLOY_NUMBER);
  return {
    commit: env.COMMIT || env.BUILD_COMMIT || "unknown",
    deployNumber:
      Number.isInteger(deployNumber) && deployNumber > 0 ? deployNumber : null,
  };
}
