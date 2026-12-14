// Turns readings into what the scene shows, and into words.

import type { Stats } from "./readings";

// The sprite sheet shows one tree through a whole year in 43 frames. Temperature moves the
// tree along that year, from icicles to bare branches. Positions count on past the end of the
// sheet so that "hotter" is always "further": position 43 is frame 0 again.
export const FRAME_COUNT = 43;

export type Season = "winter" | "budding" | "blossom" | "fruit" | "autumn" | "scorched";

export interface TreeState {
  season: Season;
  from: number; // at a steady temperature the tree fades gently between these two positions,
  to: number; // which always belong to the same season
  still: number; // the position that shows this state best without animation
}

export interface World {
  tree: TreeState;
  cold: number; // 0..1
  heat: number; // 0..1
  wind: number; // 0..1
}

const STILL_BELOW = 0.1;

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

const state = (season: Season, from: number, to = from): TreeState => ({
  season, from, to, still: Math.floor((from + to) / 2),
});

/** A Pi 3B usually idles between 40 and 55 °C, and slows itself down at about 80 °C. */
export function treeFor(tempC: number): TreeState {
  if (tempC < 38) return state("winter", 36, 37);
  if (tempC < 44) return state("budding", 41);
  if (tempC < 52) return state("blossom", 46, 49);
  if (tempC < 60) return state("fruit", 57, 60);
  if (tempC < 80) return state("autumn", 67 + Math.floor((tempC - 60) / 2)); // a new shade every 2 °C
  return state("scorched", 77);
}

/** None at all below 10% load, then from a light breeze up to a full gale. */
export const windFor = (load: number): number => (load < STILL_BELOW ? 0 : 0.12 + (0.88 * (load - STILL_BELOW)) / (1 - STILL_BELOW));

/** Ignores small wobbles in the sensor, so the tree doesn't flip between two stages. */
export const steadyTemp = (previous: number | null, tempC: number): number =>
  previous !== null && Math.abs(tempC - previous) < 1.5 ? previous : tempC;

/** A bare, quiet tree, for when there are no readings. */
export const RESTING_WORLD: World = { tree: state("scorched", 39), cold: 0.4, heat: 0, wind: 0 };

export const toWorld = (stats: Stats): World => ({
  tree: treeFor(stats.cpuTempC),
  cold: clamp01((46 - stats.cpuTempC) / 10),
  heat: clamp01((stats.cpuTempC - 58) / 22),
  wind: windFor(stats.load),
});

const SUNRISE = 6;
const SUNSET = 19;

export const isNight = (hour: number): boolean => hour < SUNRISE || hour >= SUNSET;

/** How far the sun, or at night the moon, has crossed the sky: 0 is rising, 1 is setting. */
export function skyProgress(hour: number): number {
  if (!isNight(hour)) return (hour - SUNRISE) / (SUNSET - SUNRISE);
  return ((hour - SUNSET + 24) % 24) / (24 - SUNSET + SUNRISE);
}

export function describeTree(tempC: number): string {
  const { season } = treeFor(tempC);
  if (season === "autumn") return tempC < 70 ? "leaves turning gold" : "leaves turning red";
  return {
    winter: "icicles on the tree",
    budding: "first leaves",
    blossom: "tree in blossom",
    fruit: "tree in fruit",
    scorched: "leaves all gone",
  }[season];
}

export function describeWind(load: number): string {
  if (load < STILL_BELOW) return "still air";
  if (load < 0.4) return "breeze";
  if (load < 0.75) return "strong wind";
  return "gale";
}

export function formatDuration(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const unit = (n: number, name: string) => `${n} ${name}${n === 1 ? "" : "s"}`;
  if (minutes < 60) return unit(minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return unit(hours, "hour");
  return unit(Math.floor(hours / 24), "day");
}
