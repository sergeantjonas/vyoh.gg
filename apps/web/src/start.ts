import * as Sentry from '@sentry/node';
import { isNotFound, isRedirect } from '@tanstack/react-router';
import { createCsrfMiddleware, createMiddleware, createStart } from '@tanstack/react-start';

/**
 * Reports a page that failed on the server. Start answers such a request itself,
 * with a 500 and a line in the log, so the error never reaches the catch in
 * `server/node-adapter.ts`. A redirect and a "not found" are thrown as well, and
 * are answers.
 */
const reportFailures = () =>
  createMiddleware().server(async ({ next, pathname, request }) => {
    try {
      return await next();
    } catch (error) {
      if (!(error instanceof Response || isRedirect(error) || isNotFound(error))) {
        Sentry.captureException(error, { tags: { route: `${request.method} ${pathname}` } });
      }
      throw error;
    }
  });

// Start's own check that a server function is called from the site itself, which it
// leaves out once there is a list of our own. There is no such function today.
const refuseOtherSites = () =>
  createCsrfMiddleware({ filter: ({ handlerType }) => handlerType === 'serverFn' });

// The browser loads this file too. Without the condition, its first script gets
// 0.3 kB larger, for code that never runs there.
export const startInstance = import.meta.env.SSR
  ? createStart(() => ({ requestMiddleware: [reportFailures(), refuseOtherSites()] }))
  : undefined;
