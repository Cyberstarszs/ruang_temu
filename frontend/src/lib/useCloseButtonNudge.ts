'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Highlights a modal's Close (`×`) or `Batal` button with a brief border ring
 * when the user clicks the locked backdrop outside an important form/action popup.
 */
export function useCloseButtonNudge(durationMs = 1100) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearNudge = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setActiveKey(null);
  }, []);

  const triggerNudge = useCallback(
    (key = 'default') => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      setActiveKey(null);
      requestAnimationFrame(() => {
        setActiveKey(key);
        timerRef.current = setTimeout(() => {
          setActiveKey(null);
          timerRef.current = null;
        }, durationMs);
      });
    },
    [durationMs]
  );

  const isNudged = useCallback(
    (key = 'default') => activeKey === key,
    [activeKey]
  );

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  return { activeKey, isNudged, triggerNudge, clearNudge };
}
