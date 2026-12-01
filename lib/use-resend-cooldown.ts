"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Countdown for "Resend email" buttons.
 * The end time is kept in localStorage so refreshing the page
 * does not reset the cooldown.
 *
 * Put this file in: src/lib/use-resend-cooldown.ts
 */
export function useResendCooldown(storageKey: string, seconds = 60) {
  const [remaining, setRemaining] = useState(0);

  const readRemaining = useCallback(() => {
    try {
      const end = Number(localStorage.getItem(storageKey) || 0);
      return Math.max(0, Math.ceil((end - Date.now()) / 1000));
    } catch {
      return 0;
    }
  }, [storageKey]);

  // Restore cooldown after a refresh.
  useEffect(() => {
    setRemaining(readRemaining());
  }, [readRemaining]);

  // Tick every second while counting down.
  useEffect(() => {
    if (remaining <= 0) return;
    const id = setInterval(() => setRemaining(readRemaining()), 1000);
    return () => clearInterval(id);
  }, [remaining, readRemaining]);

  const start = useCallback(
    (customSeconds?: number) => {
      const secs = customSeconds ?? seconds;
      try {
        localStorage.setItem(storageKey, String(Date.now() + secs * 1000));
      } catch {
        /* storage unavailable: countdown still runs in memory */
      }
      setRemaining(secs);
    },
    [storageKey, seconds]
  );

  return { remaining, start, canResend: remaining <= 0 };
}