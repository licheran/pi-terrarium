// The data the site reads. On the Pi this is a small JSON file served next to the page
// and rewritten every few seconds.

export interface Stats {
  updatedAt: number; // ms since epoch
  bootedAt: number; // ms since epoch
  cpuTempC: number;
  load: number; // 0 = idle, 1 = every core busy
}

export const STATS_URL = "data/stats.json";
export const STALE_AFTER_MS = 2 * 60_000;

const toTime = (v: unknown): number => (typeof v === "string" ? Date.parse(v) : NaN);

/** Returns null when the file isn't in the expected shape, so bad data is never drawn. */
export function parseStats(json: unknown): Stats | null {
  if (typeof json !== "object" || json === null) return null;
  const { cpuTempC, load, ...times } = json as Record<string, unknown>;
  const updatedAt = toTime(times.updatedAt);
  const bootedAt = toTime(times.bootedAt);
  if (typeof cpuTempC !== "number" || typeof load !== "number") return null;
  if (![cpuTempC, load, updatedAt, bootedAt].every(Number.isFinite)) return null;
  return { updatedAt, bootedAt, cpuTempC, load: Math.min(1, Math.max(0, load)) };
}

/** Null means the Pi's readings can't be read right now. */
export async function fetchStats(): Promise<Stats | null> {
  try {
    const res = await fetch(STATS_URL, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    return res.ok ? parseStats(await res.json()) : null;
  } catch {
    return null;
  }
}

/** What the sliders set. */
export interface Settings {
  temp: number; // °C
  load: number; // percent
  hour: number; // 0..24, the visitor's time of day
}

export const DEFAULTS: Omit<Settings, "hour"> = { temp: 48, load: 25 };

/** Stands in for the Pi's uptime when there are no real readings. */
const SAMPLE_UPTIME_MS = 9 * 86_400_000;

/** Applies the sliders. There's no slider for uptime, so that stays real when it's known. */
export function simulate(s: Omit<Settings, "hour">, now: number, real: Stats | null = null): Stats {
  const { updatedAt, bootedAt } = real ?? { updatedAt: now, bootedAt: now - SAMPLE_UPTIME_MS };
  return { updatedAt, bootedAt, cpuTempC: s.temp, load: s.load / 100 };
}
