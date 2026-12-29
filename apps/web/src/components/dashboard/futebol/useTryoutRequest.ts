"use client";

import { useEffect, useMemo, useReducer, useState } from "react";

type Result<T> =
  | { status: "ready"; data: T; error?: never }
  | { status: "error"; error: unknown; data?: never };

// A identidade da consulta muda na própria renderização, antes da limpeza do efeito anterior.
export function useTryoutRequest<T>(fetchData: ((signal: AbortSignal) => Promise<T>) | null) {
  const [revision, reload] = useReducer((value: number) => value + 1, 0);
  const request = useMemo(() => ({ fetchData, revision }), [fetchData, revision]);
  const [completed, setCompleted] = useState<{ request: typeof request; result: Result<T> } | null>(null);

  useEffect(() => {
    if (!request.fetchData) return;
    const controller = new AbortController();
    const { signal } = controller;
    void request.fetchData(signal).then(
      (data) => {
        if (!signal.aborted) setCompleted({ request, result: { status: "ready", data } });
      },
      (error: unknown) => {
        if (!signal.aborted) setCompleted({ request, result: { status: "error", error } });
      },
    );
    return () => controller.abort();
  }, [request]);

  const result = completed?.request === request ? completed.result : null;
  return {
    data: result?.data,
    loading: !!fetchData && !result,
    failed: result?.status === "error",
    error: result?.error,
    reload,
  };
}
