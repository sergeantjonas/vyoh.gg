import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRouter } from '@tanstack/react-router';
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query';
import { domLayout, LazyMotion, MotionConfig } from 'motion/react';
import { lazy, StrictMode, Suspense } from 'react';
import { AppErrorFallback, ErrorBoundary } from '@/components/error-boundary';
import { Loader } from '@/components/loader';
import { RouteErrorFallback } from '@/components/route-error';
import { HttpError } from '@/lib/http-error';
import { reportError } from '@/lib/report-error';
import { toastError } from '@/lib/toast';
import { getNavigationType } from './lib/navigation-type';
import { emitRouteTransitionStart } from './lib/route-transition-bus';
import { mainScrollRef } from './lib/scroll-container';
import { routeTree } from './routeTree.gen';

const Toaster = lazy(() => import('sonner').then((m) => ({ default: m.Toaster })));

// Shown only when a loader is still running `defaultPendingMs` (1s) after a
// navigation starts, so it is the slow path, not the normal one. Deliberately
// minimal rather than a skeleton: this is the generic case, and a generic
// skeleton would violate the "skeletons mirror the layout they replace" rule
// for every route it landed on. Routes with a real skeleton pass their own
// `pendingComponent` instead.
function RoutePending() {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
      <Loader size={14} label="Loading" />
      <span>Loading…</span>
    </div>
  );
}

// A failure the api cannot have reported. An `HttpError` means it answered —
// a 5xx it already reported, a 4xx it meant — and an offline visitor fails
// every query at once with nothing of ours to fix.
const isBrowserOnlyFailure = (error: unknown) =>
  !(error instanceof HttpError) && globalThis.navigator?.onLine !== false;

const errorMessage = (error: unknown, fallback: string) => {
  if (error instanceof HttpError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
};

/**
 * Builds the QueryClient + router pair for one consumer.
 *
 * This is a factory rather than a pair of module-level singletons because the
 * server render must not share a cache between requests: a module singleton in
 * a long-lived Node process would serve one visitor's account data to the next.
 * The browser still calls it exactly once, so SPA behaviour is unchanged.
 *
 * The name and `() => router` shape are what TanStack Start's entry contract
 * expects, so the entry cutover doesn't have to reshape this again.
 */
export function getRouter() {
  // Declared above `createRouter` on purpose: the router options object is an
  // argument expression, so it is evaluated before the call. A `queryClient`
  // declared further down would still be in its temporal dead zone here and
  // throw `ReferenceError`.
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          if (error instanceof HttpError && error.status >= 400 && error.status < 500) {
            return false;
          }
          return failureCount < 3;
        },
      },
    },
    queryCache: new QueryCache({
      // A refresh of data already on screen toasts and is deliberately not
      // reported: it fails mostly on a briefly-flaky upstream, and when the
      // cause is a real 5xx the api reports it with far better context — so
      // reporting here would duplicate that signal, and this is the largest
      // quota risk in the app.
      //
      // A first load with no data does not toast, since the surface renders its
      // own error state. Some of those reach no boundary at all — a prime routed
      // through `primeQuietly` (its `allSettled` stops the loader rejecting) or
      // a `useQuery` no loader primes — so the ones the api cannot have seen are
      // reported here: an api that could not be reached, a body that would not
      // parse, a throw in the query function. An edge 429 counts too once its
      // retries run out, since nginx's own answers carry no CORS header and
      // reach the browser as a network error.
      //
      // A blocking prime's failure also reaches its errorComponent, which
      // reports the same error object at route tier. This handler runs first,
      // and the browser SDK's default dedupe drops the later repeat, so such a
      // failure is usually filed under `query` rather than `route`.
      onError: (error, query) => {
        if (query.state.data !== undefined) {
          void toastError(errorMessage(error, 'Background refresh failed'));
          return;
        }
        if (isBrowserOnlyFailure(error)) reportError(error, 'query');
      },
    }),
    mutationCache: new MutationCache({
      // Reported, and this is not the same decision as the query handler above.
      // A mutation is an owner-initiated write that did not happen: low volume
      // by construction, and silence here means the owner believes they changed
      // something they did not.
      onError: (error) => {
        reportError(error, 'mutation');
        void toastError(errorMessage(error, 'Something went wrong'));
      },
    }),
  });

  const router = createRouter({
    routeTree,
    // Route loaders read the Query cache through this context. Its shape is
    // declared by `createRootRouteWithContext` in routes/__root.tsx, which is
    // what makes this property required rather than silently widened to `{}`.
    context: { queryClient },
    // Everything that used to sit between `createRoot` and `<RouterProvider>`
    // in main.tsx. It lives here rather than in __root.tsx's component because
    // `Wrap` renders ABOVE the route matches: the error boundary can therefore
    // still catch a crash in the router itself, which is the tier-1 job it was
    // given, and the QueryClient it provides is lexically the same instance the
    // loaders read out of router context.
    // biome-ignore lint/correctness/noComponentHookFactories: made once with its router, whose QueryClient it needs
    Wrap: ({ children }) => (
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          {/* Everything but drag and pan, which nothing here uses: an `m.*`
              with either does nothing and reports nothing until this is
              `domMax`. In the first script on purpose. Nearly every page opens
              with a hidden entrance, and loaded later it kept the headline away
              for longer (perf-baseline.md § Motion cost). */}
          <LazyMotion features={domLayout}>
            {/* reducedMotion="user" drops transform + layout animations under
                the OS preference while leaving opacity/color animations intact
                — the "replace, don't disable" principle as a single switch.
                Surface-level calls (splash drift, card tilt, count-up) and the
                stylesheet (orb mark) still apply on top for finer-grained
                replacements. */}
            <MotionConfig reducedMotion="user">
              <ErrorBoundary tier="app-root" fallback={<AppErrorFallback fullScreen />}>
                {children}
              </ErrorBoundary>
            </MotionConfig>
          </LazyMotion>
          <Suspense fallback={null}>
            <Toaster theme="dark" richColors position="bottom-right" />
          </Suspense>
        </QueryClientProvider>
      </StrictMode>
    ),
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
    // Every route gets the route-tier fallback, rather than each route file
    // opting in. Router escalates a rejected loader to the nearest
    // `errorComponent`, so without a default the nearest one is the root's, and
    // one failing endpoint takes nav, backdrop and palette down with the
    // content it broke. Routes that want something more specific still override
    // it; `__root.tsx` does, because a root failure has no shell left to keep.
    defaultErrorComponent: RouteErrorFallback,
    defaultPendingComponent: RoutePending,
    defaultViewTransition: {
      types: ({ fromLocation, toLocation }) => {
        const types = getNavigationType(fromLocation, toLocation);
        // Gate `view-transition-name: section-content` on whether the shell
        // itself needs to animate. The body attribute is read by a CSS rule in
        // styles/view-transitions.css; mutating it here happens before the
        // browser captures the OLD snapshot, so naming is in effect for both
        // halves of the morph pair (slide / fade) or absent entirely for
        // intra-section (per-element morphs run alone — no parent group
        // size-morph competing for the eye).
        const isSlide =
          Array.isArray(types) && (types.includes('slide-left') || types.includes('slide-right'));
        const needsShellAnim =
          isSlide ||
          (Array.isArray(types) &&
            (types.includes('cross-section') || types.includes('account-swap')));
        document.body.dataset.vtShell = needsShellAnim ? 'on' : 'off';
        // For slide types, reset `<main>` scrollTop BEFORE the OLD snapshot is
        // captured. If we don't, the new route's useScrollResetOnNav effect
        // fires AFTER OLD but BEFORE NEW snapshot — flipping the
        // section-shell's compact header off in between — and the section-
        // content's viewport-top differs across the two snapshots. The
        // default group rect-morph then interpolates that delta, sliding the
        // content diagonally instead of purely horizontally.
        if (isSlide && mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
        // Tell subscribers (e.g. the Steam profile-background video) that a
        // VT is about to start — fires only when this nav will actually
        // animate, so listeners can pause expensive continuous work during
        // the snapshot+slide window without churning on skipped navs.
        if (Array.isArray(types)) emitRouteTransitionStart();
        return types;
      },
    },
  });

  // Carries the Query cache across the SSR boundary. Without it a loader that
  // awaits data warms only the *server's* cache: the server render has the
  // data, the freshly-built client cache does not, so the first client render
  // falls back to the pending branch and React reports a hydration mismatch
  // against markup that was correct. The integration dehydrates resolved
  // queries into the SSR stream and hydrates them before the client renders,
  // which is what makes `useQuery` return primed data synchronously on both
  // sides. It also streams queries that settle *after* the shell flushes, so a
  // non-blocking loader still lands its data without a client-side refetch.
  //
  // `wrapQueryClient: false` because `Wrap` above already provides the same
  // instance. Left at the default, this wraps a SECOND QueryClientProvider
  // around it — same client, so no cache split, but a redundant provider that
  // makes `router.test.ts`'s identity assertion read the wrong one.
  setupRouterSsrQueryIntegration({ router, queryClient, wrapQueryClient: false });

  return router;
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
