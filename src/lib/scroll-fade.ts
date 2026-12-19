// Fades a scroll box's top or bottom edge only while there is more content
// past it, so a cut-off list says "there is more" and a full one stays crisp.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";

export function useScrollFade<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [edges, setEdges] = useState({ top: false, bottom: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const top = el.scrollTop > 1;
    const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    // Only a real change renders again; a new object each time would never stop.
    setEdges((e) => (e.top === top && e.bottom === bottom ? e : { top, bottom }));
  }, []);
  useEffect(measure);

  const fade = `linear-gradient(to bottom, ${edges.top ? "transparent" : "black"}, black 24px, black calc(100% - 24px), ${edges.bottom ? "transparent" : "black"})`;
  const style: CSSProperties = { maskImage: fade, WebkitMaskImage: fade };
  return { ref, onScroll: measure, style };
}
