import "./style.css";
import { DEFAULTS, fetchStats, simulate, STALE_AFTER_MS } from "./readings";
import type { Settings, Stats } from "./readings";
import { Scene } from "./scene";
import { describeTree, describeWind, formatDuration, isNight, RESTING_WORLD, steadyTemp, toWorld } from "./world";

const POLL_MS = 5000;
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

// There's no Pi to read from with `npm run dev`, so it always shows simulated readings.
const hasPi = !import.meta.env.DEV;

// ?demo starts the live site with simulated readings too. Both accept settings in the address,
// such as ?demo&temp=75&load=90&hour=22.
const params = new URLSearchParams(location.search);

const canvas = $<HTMLCanvasElement>("scene");
const scene = new Scene(canvas, RESTING_WORLD);

/** Day and night follow the visitor's clock, so the page gives nothing away about where the Pi is. */
function clockHour(): number {
  const now = new Date();
  return now.getHours() + now.getMinutes() / 60;
}

function setText(id: string, text: string): void {
  const el = $(id);
  if (el.textContent !== text) el.textContent = text;
}

let latest: Stats | null = null; // the Pi's last readings
let steady: number | null = null; // its temperature, without the sensor's small wobbles
let settings: Settings | null = null; // what the visitor chose, or null to follow the Pi

/** Shows the visitor's settings if there are any, otherwise the Pi's readings. */
function render(instant: boolean): void {
  const hour = settings?.hour ?? clockHour();
  const stats = settings ? simulate(settings, Date.now(), latest) : latest;
  document.documentElement.dataset.time = isNight(hour) ? "night" : "day";

  if (!stats) {
    setText("status", "The Pi's readings aren't available right now, so the tree is resting.");
    for (const id of ["temp", "load", "uptime"]) {
      setText(id, "–");
      setText(`${id}-means`, "");
    }
    canvas.setAttribute("aria-label", "A terrarium with a bare, resting tree.");
    showSettings({ ...DEFAULTS, hour });
    scene.update(RESTING_WORLD, hour, instant);
    return;
  }

  const age = Date.now() - stats.updatedAt;
  const temp = settings ? settings.temp : (steady ?? stats.cpuTempC);
  const tree = describeTree(temp);
  const wind = describeWind(stats.load);

  if (settings) setText("status", "Showing simulated readings.");
  else if (age > STALE_AFTER_MS) setText("status", `Last reading from the Pi: ${formatDuration(age)} ago.`);
  else setText("status", "Live from the Pi.");

  setText("temp", `${Math.round(stats.cpuTempC)} °C`);
  setText("temp-means", tree);
  setText("load", `${Math.round(stats.load * 100)}%`);
  setText("load-means", wind);
  setText("uptime", formatDuration(stats.updatedAt - stats.bootedAt));
  setText("uptime-means", "since it last restarted");
  canvas.setAttribute("aria-label", `A terrarium with a single tree. Tree: ${tree}. Wind: ${wind}.`);
  showSettings({ temp: stats.cpuTempC, load: stats.load * 100, hour });
  scene.update(toWorld({ ...stats, cpuTempC: temp }), hour, instant);
}

const sliders = [...$("simulator").querySelectorAll("input")];
const resetButtons = document.querySelectorAll<HTMLButtonElement>(".reset");

const labels: Record<keyof Settings, (value: number) => string> = {
  temp: (v) => `${Math.round(v)} °C`,
  load: (v) => `${Math.round(v)}%`,
  hour: (v) => `${Math.floor(v)}:${String(Math.floor((v % 1) * 60)).padStart(2, "0")}`,
};

/** Keeps the sliders in step with what's on screen, so changing one starts from there. */
function showSettings(shown: Settings): void {
  for (const slider of sliders) {
    const name = slider.name as keyof Settings;
    slider.value = String(shown[name]);
    (slider.nextElementSibling as HTMLOutputElement).value = labels[name](shown[name]);
  }
}

/** What the reset buttons go back to: the Pi, or during development the starting values. */
const startingSettings = (): Settings | null => (hasPi ? null : { ...DEFAULTS, hour: clockHour() });

function simulateFrom(next: Settings | null, changed: boolean): void {
  settings = next;
  for (const button of resetButtons) button.hidden = !changed;
  render(true);
}

for (const slider of sliders) {
  slider.addEventListener("input", () => {
    const read = Object.fromEntries(sliders.map((s) => [s.name, s.valueAsNumber])) as unknown as Settings;
    simulateFrom(read, true);
  });
}

for (const button of resetButtons) {
  const label = hasPi ? "Back to the Pi's own readings" : "Reset the simulated readings";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.addEventListener("click", () => {
    // The button is about to disappear, so move keyboard focus somewhere nearby.
    (button.closest("dialog") ? sliders[0]! : $("open-about")).focus();
    simulateFrom(startingSettings(), false);
  });
}

async function poll(): Promise<void> {
  if (!document.hidden) {
    latest = await fetchStats();
    if (latest) steady = steadyTemp(steady, latest.cpuTempC);
    render(false);
  }
  setTimeout(poll, POLL_MS);
}

// Animation starts paused for visitors whose system asks for less motion. The button overrides
// that, and the choice is remembered.
const MOTION_KEY = "animation";
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const motionButton = $<HTMLButtonElement>("motion");

function savedMotion(): string | null {
  try {
    return localStorage.getItem(MOTION_KEY);
  } catch {
    return null; // storage can be blocked
  }
}

function setPlaying(playing: boolean): void {
  scene.setPlaying(playing);
  motionButton.textContent = playing ? "Pause animation" : "Play animation";
}

motionButton.addEventListener("click", () => {
  setPlaying(!scene.playing);
  try {
    localStorage.setItem(MOTION_KEY, scene.playing ? "on" : "off");
  } catch {
    // The choice just won't be remembered.
  }
});
reducedMotion.addEventListener("change", () => {
  if (!savedMotion()) setPlaying(!reducedMotion.matches);
});
setPlaying(savedMotion() ? savedMotion() === "on" : !reducedMotion.matches);

const about = $<HTMLDialogElement>("about");
$("open-about").addEventListener("click", () => (about.open ? about.close() : about.show()));
addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !about.open) return;
  about.close();
  $("open-about").focus();
});

/** Reads a setting from the address, kept within its slider's range. */
function fromAddress(name: keyof Settings, fallback: number): number {
  const value = Number(params.get(name) || NaN);
  const { min, max } = sliders.find((slider) => slider.name === name)!;
  return Number.isFinite(value) ? Math.min(Number(max), Math.max(Number(min), value)) : fallback;
}

const customised = sliders.some((slider) => params.has(slider.name));
if (params.has("demo") || !hasPi) {
  simulateFrom(
    {
      temp: fromAddress("temp", DEFAULTS.temp),
      load: fromAddress("load", DEFAULTS.load),
      hour: fromAddress("hour", clockHour()),
    },
    hasPi || customised,
  );
}
if (hasPi) void poll();

// The deploy workflow sets this to its run number, so it goes up with every deployment.
const version: string | undefined = import.meta.env.VITE_VERSION;
if (version) {
  setText("version", `Version ${version}`);
  $("version").hidden = false;
}
