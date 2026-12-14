import "./style.css";
import { DEMO_DEFAULTS, fetchStats, simulate, STALE_AFTER_MS } from "./readings";
import type { DemoSettings, Stats } from "./readings";
import { Scene } from "./scene";
import { describeTree, describeWind, formatDuration, isNight, RESTING_WORLD, steadyTemp, toWorld } from "./world";

const POLL_MS = 5000;
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

// `npm run dev` always uses simulated readings. On the live site, add ?demo to the address.
// Settings can be given too, such as ?demo&temp=75&load=90&hour=22.
const params = new URLSearchParams(location.search);
const isDemo = import.meta.env.DEV || params.has("demo");
const startedAt = Date.now();

function numberParam(name: string, fallback: number): number {
  const raw = params.get(name);
  const value = raw ? Number(raw) : NaN;
  return Number.isFinite(value) ? value : fallback;
}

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

let shownTemp: number | null = null;

function render(stats: Stats | null, hour = clockHour()): void {
  document.documentElement.dataset.time = isNight(hour) ? "night" : "day";

  if (!stats) {
    setText("status", "The Pi's readings aren't available right now, so the tree is resting.");
    for (const id of ["temp", "load", "uptime"]) {
      setText(id, "–");
      setText(`${id}-means`, "");
    }
    canvas.setAttribute("aria-label", "A terrarium with a bare, resting tree.");
    scene.update(RESTING_WORLD, hour, false);
    return;
  }

  const age = Date.now() - stats.updatedAt;
  shownTemp = isDemo ? stats.cpuTempC : steadyTemp(shownTemp, stats.cpuTempC);
  const tree = describeTree(shownTemp);
  const wind = describeWind(stats.load);

  if (isDemo) setText("status", "Showing simulated readings.");
  else if (age > STALE_AFTER_MS) setText("status", `Last reading from the Pi: ${formatDuration(age)} ago.`);
  else setText("status", "Live from the Pi.");

  setText("temp", `${Math.round(stats.cpuTempC)} °C`);
  setText("temp-means", tree);
  setText("load", `${Math.round(stats.load * 100)}%`);
  setText("load-means", wind);
  setText("uptime", formatDuration(stats.updatedAt - stats.bootedAt));
  setText("uptime-means", "since it last restarted");
  canvas.setAttribute("aria-label", `A terrarium with a single tree. Tree: ${tree}. Wind: ${wind}.`);
  scene.update(toWorld({ ...stats, cpuTempC: shownTemp }), hour, isDemo);
}

function startDemo(): void {
  const settings: DemoSettings = { ...DEMO_DEFAULTS, hour: clockHour() };
  const labels: Record<keyof DemoSettings, (value: number) => string> = {
    temp: (v) => `${v} °C`,
    load: (v) => `${v}%`,
    hour: (v) => `${Math.floor(v)}:${String((v % 1) * 60).padStart(2, "0")}`,
  };
  const show = () => render(simulate(settings, startedAt), settings.hour);

  for (const input of $("demo").querySelectorAll("input")) {
    const name = input.name as keyof DemoSettings;
    const read = () => {
      settings[name] = input.valueAsNumber; // the slider has already applied its limits
      (input.nextElementSibling as HTMLOutputElement).value = labels[name](settings[name]);
    };
    input.value = String(numberParam(name, settings[name]));
    read();
    input.addEventListener("input", () => {
      read();
      show();
    });
  }
  $("demo").hidden = false;
  show();
}

async function poll(): Promise<void> {
  if (!document.hidden) render(await fetchStats());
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

if (isDemo) startDemo();
else void poll();
