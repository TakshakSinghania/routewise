import { useCallback, useEffect, useRef, useState } from 'react';

export const SPEEDS = [0.25, 0.5, 1, 2, 4];
const BASE_SECONDS = 6; // a whole replay at 1x, however many nodes it settles
const MIN_RATE = 40; // nodes per second at 1x, so tiny searches do not crawl

// Time cursor over a replay of `total` steps, advanced by requestAnimationFrame while playing.
export function usePlayback(total) {
  const [t, setT] = useState(total);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    if (!playing) return undefined;
    let raf;
    let last = performance.now();
    const rate = Math.max(total / BASE_SECONDS, MIN_RATE) * speed;
    const tick = (now) => {
      const next = Math.min(total, tRef.current + ((now - last) / 1000) * rate);
      last = now;
      setT(next);
      if (next >= total) setPlaying(false);
      else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, total]);

  const play = useCallback(() => {
    if (tRef.current >= total) setT(0);
    setPlaying(true);
  }, [total]);
  const pause = useCallback(() => setPlaying(false), []);
  const reset = useCallback(() => { setPlaying(false); setT(0); }, []);
  const step = useCallback((delta) => { setPlaying(false); setT((v) => Math.max(0, Math.min(total, Math.floor(v) + delta))); }, [total]);
  const seek = useCallback((value) => { setPlaying(false); setT(value); }, []);
  const restart = useCallback((autoplay) => { setT(autoplay ? 0 : total); setPlaying(autoplay); }, [total]);

  return { t, playing, speed, setSpeed, play, pause, reset, step, seek, restart };
}
