import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { ddragonVersionQueryOptions, useDDragonVersion } from "./use-ddragon-version";

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const state = () => client.getQueryState(ddragonVersionQueryOptions().queryKey);
  return { client, wrapper, state };
}

describe("useDDragonVersion", () => {
  it("replaces the fallback with the version the api names", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ version: "99.1.1" }))
    );
    const { wrapper } = setup();
    const { result } = renderHook(() => useDDragonVersion(), { wrapper });

    expect(result.current).toMatch(/^\d+\.\d+\.\d+$/);
    expect(result.current).not.toBe("99.1.1");
    await waitFor(() => expect(result.current).toBe("99.1.1"));
  });

  it("stays on the fallback when the api has no version", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ version: null })));
    const { wrapper, state } = setup();
    const { result } = renderHook(() => useDDragonVersion(), { wrapper });

    await waitFor(() => expect(state()?.status).toBe("error"));
    expect(result.current).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("uses a primed version on the first render without fetching", () => {
    const { client, wrapper } = setup();
    client.setQueryData(ddragonVersionQueryOptions().queryKey, "99.1.1");
    const { result } = renderHook(() => useDDragonVersion(), { wrapper });

    expect(result.current).toBe("99.1.1");
    expect(fetch).not.toHaveBeenCalled();
  });
});
