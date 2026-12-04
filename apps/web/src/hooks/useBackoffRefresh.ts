import { useEffect, useRef, useState } from 'react';
import { settlePollDelay } from '../utils/settlePolling';

/**
 * While `active`, calls `refresh` now and then after growing gaps (settlePollDelay), then stops and
 * reports `gaveUp`. Starts again when `active` turns false and true again.
 */
export function useBackoffRefresh(active: boolean, refresh?: () => void): { gaveUp: boolean } {
  const [gaveUp, setGaveUp] = useState(false);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    setGaveUp(false);
    if (!active) return undefined;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      refreshRef.current?.();
      const delay = settlePollDelay(attempt);
      attempt += 1;
      if (delay == null) {
        setGaveUp(true);
        return;
      }
      timer = setTimeout(run, delay);
    };
    run();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [active]);

  return { gaveUp };
}
