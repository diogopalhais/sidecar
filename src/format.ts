const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 0 });
const clock = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const full = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });

/** 42s, 12m, 1h 05m, 3d 4h */
export function duration(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

export const tokens = (n: number) => compact.format(n);
export const time = (ms: number) => clock.format(ms);
export const fullTime = (ms: number) => full.format(ms);

/** claude-opus-5-5 → Opus 5.5 */
export function model(id?: string) {
  if (!id) return undefined;
  const m = /claude-([a-z]+)-(\d+)-(\d+)/.exec(id);
  if (!m) return id;
  return `${m[1]![0]!.toUpperCase()}${m[1]!.slice(1)} ${m[2]}.${m[3]}`;
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
export const money = (n: number) => usd.format(n);
export const count = (n: number) => n.toLocaleString("en-US");
