import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

function extractHttpStatus(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const rec = error as { status?: unknown; statusCode?: unknown; code?: unknown };
  if (typeof rec.status === "number") return rec.status;
  if (typeof rec.statusCode === "number") return rec.statusCode;
  const code = typeof rec.code === "string" ? rec.code : "";
  // Errores PostgREST/PostgreSQL determinísticos (permisos, validación, RLS, unicidad) no deben reintentarse
  if (
    code === "42501" ||
    code === "23505" ||
    code === "23503" ||
    code === "22P02" ||
    code.startsWith("PGRST")
  ) {
    return 400;
  }
  return null;
}

export function shouldRetryQueryError(failureCount: number, error: unknown): boolean {
  const status = extractHttpStatus(error);
  if (status !== null && status >= 400 && status < 500) {
    return false;
  }
  return failureCount < 2;
}

export const getRouter = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: shouldRetryQueryError,
        retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 4000),
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: false,
      },
      mutations: {
        retry: 0,
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
  });

  return router;
};
