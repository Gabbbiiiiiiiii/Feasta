"use client";

import {useCallback, useEffect, useRef, useState} from "react";

export function useDebouncedDropOffQuantity({
  delayMs = 450,
  onCommit,
  onError,
}: {
  delayMs?: number;
  onCommit: (key: string, quantity: number) => Promise<void> | void;
  onError?: (message: string) => void;
}) {
  const [optimistic, setOptimistic] = useState<Record<string, number>>({});
  const [savingKeys, setSavingKeys] = useState<Record<string, boolean>>({});
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const inFlightRef = useRef<Map<string, boolean>>(new Map());
  const queuedRef = useRef<Map<string, number>>(new Map());
  const commitRef = useRef(onCommit);
  const errorRef = useRef(onError);
  const mountedRef = useRef(true);

  useEffect(() => {
    commitRef.current = onCommit;
    errorRef.current = onError;
  }, [onCommit, onError]);

  useEffect(() => {
    mountedRef.current = true;
    const timers = timersRef.current;
    return () => {
      mountedRef.current = false;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const flush = useCallback(async (key: string, targetQuantity: number) => {
    if (inFlightRef.current.get(key)) {
      queuedRef.current.set(key, targetQuantity);
      return;
    }
    inFlightRef.current.set(key, true);
    if (mountedRef.current) {
      setSavingKeys((current) => ({...current, [key]: true}));
    }
    let next: number | undefined = targetQuantity;
    try {
      while (next !== undefined) {
        const value = next;
        queuedRef.current.delete(key);
        await commitRef.current(key, value);
        next = queuedRef.current.get(key);
      }
      if (mountedRef.current) {
        setOptimistic((current) => {
          if (!(key in current)) return current;
          const copy = {...current};
          delete copy[key];
          return copy;
        });
      }
    } catch (cause) {
      queuedRef.current.delete(key);
      if (mountedRef.current) {
        setOptimistic((current) => {
          if (!(key in current)) return current;
          const copy = {...current};
          delete copy[key];
          return copy;
        });
        errorRef.current?.(
          cause instanceof Error
            ? cause.message
            : "Could not save quantity change.",
        );
      }
    } finally {
      inFlightRef.current.delete(key);
      if (mountedRef.current) {
        setSavingKeys((current) => {
          if (!current[key]) return current;
          const copy = {...current};
          delete copy[key];
          return copy;
        });
      }
    }
  }, []);

  const setQuantity = useCallback(
    (key: string, nextQuantity: number) => {
      setOptimistic((current) => ({...current, [key]: nextQuantity}));
      const existingTimer = timersRef.current.get(key);
      if (existingTimer) clearTimeout(existingTimer);
      if (delayMs <= 0) {
        void flush(key, nextQuantity);
        return;
      }
      const timer = setTimeout(() => {
        timersRef.current.delete(key);
        void flush(key, nextQuantity);
      }, delayMs);
      timersRef.current.set(key, timer);
    },
    [delayMs, flush],
  );

  return {
    optimistic,
    savingKeys,
    setQuantity,
  };
}
