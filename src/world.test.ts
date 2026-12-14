import { describe, expect, it } from "vitest";
import { DEFAULTS, parseStats, simulate } from "./readings";
import { describeTree, describeWind, formatDuration, isNight, skyProgress, steadyTemp, toWorld, treeFor, windFor } from "./world";

const HOUR = 3_600_000;
const valid = { updatedAt: "2026-01-02T00:00:00Z", bootedAt: "2026-01-01T00:00:00Z", cpuTempC: 48.2, load: 0.2 };

describe("parseStats", () => {
  it("reads a valid file", () => {
    const stats = parseStats(valid);
    expect(stats?.cpuTempC).toBe(48.2);
    expect(stats!.updatedAt - stats!.bootedAt).toBe(24 * HOUR);
  });

  it("limits load to 0..1", () => {
    expect(parseStats({ ...valid, load: 3.5 })?.load).toBe(1);
  });

  it.each([null, "text", {}, { ...valid, cpuTempC: "48" }, { ...valid, bootedAt: "soon" }])("rejects %j", (bad) => {
    expect(parseStats(bad)).toBeNull();
  });
});

describe("temperature and the tree", () => {
  it.each([
    [30, "winter"],
    [40, "budding"],
    [48, "blossom"],
    [55, "fruit"],
    [65, "autumn"],
    [80, "scorched"],
  ])("%i °C is %s", (temp, season) => {
    expect(treeFor(temp).season).toBe(season);
  });

  it("only ever moves forward through the year as it gets hotter", () => {
    let previous = treeFor(20);
    for (let temp = 20.5; temp <= 90; temp += 0.5) {
      const tree = treeFor(temp);
      expect(tree.from).toBeGreaterThanOrEqual(previous.from);
      expect(tree.still).toBeGreaterThanOrEqual(tree.from);
      expect(tree.still).toBeLessThanOrEqual(tree.to);
      previous = tree;
    }
  });

  it("stays within one season's frames while the temperature is steady", () => {
    for (let temp = 20; temp < 90; temp += 0.5) {
      const { season, from } = treeFor(temp);
      const next = treeFor(temp + 0.5);
      if (next.season !== season) expect(next.from).toBeGreaterThan(treeFor(temp).to);
      else if (season === "autumn") expect(treeFor(temp).to).toBe(from);
    }
  });

  it("ignores sensor wobble but follows real changes", () => {
    expect(steadyTemp(null, 51.8)).toBe(51.8);
    expect(steadyTemp(51.8, 52.3)).toBe(51.8);
    expect(steadyTemp(51.8, 54)).toBe(54);
  });

  it("is described in words", () => {
    expect(describeTree(61)).toBe("leaves turning gold");
    expect(describeTree(75)).toBe("leaves turning red");
  });
});

describe("time of day", () => {
  it("has the sun up from 6 to 19", () => {
    expect([5.9, 6, 18.9, 19].map(isNight)).toEqual([true, false, false, true]);
  });

  it("moves the sun and the moon across the sky", () => {
    expect([6, 12.5, 19, 0.5].map(skyProgress)).toEqual([0, 0.5, 0, 0.5]);
    for (let hour = 0; hour < 24; hour += 0.25) {
      expect(skyProgress(hour)).toBeGreaterThanOrEqual(0);
      expect(skyProgress(hour)).toBeLessThan(1);
    }
  });
});

describe("load and the wind", () => {
  it("goes from still air to a gale", () => {
    expect([0, 0.2, 0.5, 1].map(describeWind)).toEqual(["still air", "breeze", "strong wind", "gale"]);
  });

  it("has no wind at all when the Pi is nearly idle", () => {
    expect(toWorld(simulate({ ...DEFAULTS, load: 9 }, 0)).wind).toBe(0);
    expect(windFor(0.1)).toBeGreaterThan(0);
    expect(windFor(1)).toBe(1);
  });
});

it("keeps the real uptime when simulating", () => {
  const real = parseStats(valid)!;
  const simulated = simulate({ temp: 70, load: 50 }, Date.UTC(2026, 5, 1), real);
  expect(simulated).toEqual({ ...real, cpuTempC: 70, load: 0.5 });
});

it("formats durations", () => {
  expect(formatDuration(60_000)).toBe("1 minute");
  expect(formatDuration(5 * HOUR)).toBe("5 hours");
  expect(formatDuration(72 * HOUR)).toBe("3 days");
});
