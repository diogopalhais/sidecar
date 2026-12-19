import { useEffect, useState } from "react";
import type { Snapshot } from "../core/types.ts";

export type Connection = "connecting" | "open" | "lost";

/** Live snapshots from the watcher, plus a clock that ticks each second for timers. */
export function useSnapshot() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [connection, setConnection] = useState<Connection>("connecting");
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (new URLSearchParams(location.search).has("demo")) {
      void import("./demo.ts").then(({ demoSnapshot }) => {
        setSnapshot(demoSnapshot());
        setConnection("open");
      });
      return;
    }
    const source = new EventSource("/api/stream");
    source.onopen = () => setConnection("open");
    source.onerror = () => setConnection("lost"); // EventSource retries by itself
    source.onmessage = (event) => {
      setSnapshot(JSON.parse(event.data));
      setConnection("open");
    };
    return () => source.close();
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  return { snapshot, connection, now };
}
