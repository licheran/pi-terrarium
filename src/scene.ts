// Draws the terrarium in two steps. The world inside is painted on a tiny 80 x 80 canvas, so
// everything shares the tree sprite's pixel size, then enlarged into a smooth glass dome.

import { FRAME_COUNT, isNight, skyProgress } from "./world";
import type { Season, World } from "./world";

// The artwork can't be shared in the repo, so it may be missing. The scene then has no tree.
const [treeSheetUrl] = Object.values(
  import.meta.glob<string>("./assets/season-trees.png", { eager: true, query: "?url", import: "default" }),
);

const SIZE = 800; // the dome is drawn in this space, then scaled to fit the page
const GRID = 80; // pixels across the world inside
const CELL = SIZE / GRID;
const GROUND = 62;

const SPRITE = { size: 64, trunkX: 25, height: 42, stump: 13 }; // the stump never bends
const TREE = { x: 40, y: 64 }; // where the trunk meets the ground
const FRAME_SECONDS = 0.16; // per sprite frame
const SWING_SECONDS = 10; // to fade through a season's frames and back

type RGB = readonly [number, number, number];

interface Palette {
  skyTop: RGB;
  skyLow: RGB;
  cloud: RGB;
  farHill: RGB;
  nearHill: RGB;
  grass: RGB;
  soil: RGB;
  pebble: RGB;
  glass: string;
}

const DAY: Palette = {
  skyTop: [126, 190, 208],
  skyLow: [233, 236, 209],
  cloud: [250, 252, 248],
  farHill: [164, 203, 184],
  nearHill: [121, 176, 141],
  grass: [86, 148, 78],
  soil: [88, 62, 48],
  pebble: [140, 122, 104],
  glass: "255,255,255",
};

const NIGHT: Palette = {
  skyTop: [18, 34, 68],
  skyLow: [58, 96, 118],
  cloud: [88, 116, 140],
  farHill: [44, 84, 98],
  nearHill: [34, 72, 76],
  grass: [42, 92, 66],
  soil: [50, 37, 32],
  pebble: [92, 84, 80],
  glass: "200,230,240",
};

const FROST: RGB = [222, 236, 240];
const DRY: RGB = [186, 148, 74];
const GLOW: RGB = [238, 146, 84];

/** What the wind carries, by season. */
const LITTER: Record<Season, string[]> = {
  winter: ["#ffffff", "#dcecf5"],
  budding: ["#8fd46a", "#4f9a3c"],
  blossom: ["#f29ad8", "#ffc4ec"],
  fruit: ["#2f7d25", "#4f9a3c"],
  autumn: ["#ffb01f", "#f2600c", "#a32408"],
  scorched: ["#6b3a1c", "#8a5a34"],
};

const css = ([r, g, b]: RGB, alpha = 1): string => `rgba(${r | 0},${g | 0},${b | 0},${alpha})`;
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** A fixed pseudo-random number from 0 to 1 for each n, so scattered things stay put. */
const scatter = (n: number): number => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};

export class Scene {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly world = document.createElement("canvas");
  private readonly px: CanvasRenderingContext2D;
  private readonly sheet = new Image();
  private readonly treeLayer = document.createElement("canvas");
  private readonly tree: CanvasRenderingContext2D;

  playing = false;

  private target: World;
  private now: Pick<World, "cold" | "heat" | "wind">;
  private hour = 12;
  private night = false;
  private shown = false;

  private position: number; // in the tree's year, see world.ts
  private swingAngle: number | null = null; // null unless fading back and forth
  private frameTime = 0;
  private gust = 0; // the wind at this moment, which rises and falls around now.wind
  // These advance faster in stronger wind, so nothing jumps when the wind changes.
  private sway = 0;
  private blown = 0;
  private clouds = 0;
  private time = 0;
  private last = 0;

  private scale = 1;
  private offset = { x: 0, y: 0 };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    world: World,
  ) {
    this.ctx = canvas.getContext("2d")!;
    this.world.width = this.world.height = GRID;
    this.px = this.world.getContext("2d")!;
    this.treeLayer.width = this.treeLayer.height = GRID;
    this.tree = this.treeLayer.getContext("2d")!;
    this.target = world;
    this.now = { ...world };
    this.position = world.tree.still;
    this.sheet.addEventListener("load", () => this.draw());
    if (treeSheetUrl) this.sheet.src = treeSheetUrl;
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  /** Moves gradually to the new readings, or jumps to them if instant. The first ones always jump. */
  update(world: World, hour: number, instant: boolean): void {
    if (world.tree.from !== this.target.tree.from) this.swingAngle = null;
    this.target = world;
    this.hour = hour;
    this.night = isNight(hour);
    if (instant || !this.shown) {
      this.shown = true;
      this.now = { ...world };
      const { from, to, still } = world.tree;
      if (this.position < from || this.position > to) this.position = still;
    }
    if (!this.playing) this.draw();
  }

  setPlaying(playing: boolean): void {
    if (playing === this.playing) return;
    this.playing = playing;
    if (playing) requestAnimationFrame(this.frame);
  }

  private readonly frame = (ms: number): void => {
    if (!this.playing) return;
    const dt = Math.min(0.05, Math.max(0, (ms - this.last) / 1000));
    this.last = ms;
    this.time += dt;

    const ease = 1 - Math.exp(-dt * 2.5);
    for (const key of ["cold", "heat", "wind"] as const) {
      this.now[key] += (this.target[key] - this.now[key]) * ease;
    }
    const swell = 0.8 + 0.2 * Math.sin(this.time * 0.9) + 0.15 * Math.sin(this.time * 2.3 + 1);
    this.gust = this.now.wind * swell;
    this.sway += dt * (1 + this.gust * 6);
    this.blown += dt * this.gust * 65;
    this.clouds += dt * this.gust * 14;

    this.moveTree(dt);
    this.draw();
    requestAnimationFrame(this.frame);
  };

  /** Walks to the current season one frame at a time, then stays within it. */
  private moveTree(dt: number): void {
    const { from, to } = this.target.tree;

    if (this.position >= from && this.position <= to) {
      if (from === to) return;
      // Start from wherever the tree is now, so it doesn't jump.
      this.swingAngle ??= Math.acos(1 - (2 * (this.position - from)) / (to - from));
      this.swingAngle += (dt * Math.PI * 2) / SWING_SECONDS;
      this.position = from + ((1 - Math.cos(this.swingAngle)) / 2) * (to - from);
      return;
    }

    this.swingAngle = null;
    this.frameTime += dt;
    if (this.frameTime < FRAME_SECONDS) return;
    this.frameTime = 0;
    this.position = this.position < from ? Math.floor(this.position) + 1 : Math.ceil(this.position) - 1;
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const ratio = Math.min(2, devicePixelRatio);
    this.canvas.width = w * ratio;
    this.canvas.height = h * ratio;
    this.scale = Math.min(w, h) / SIZE;
    this.offset = { x: (w - SIZE * this.scale) / 2, y: (h - SIZE * this.scale) / 2 };
    this.draw();
  }

  private draw(): void {
    const { ctx } = this;
    if (!this.playing) {
      // Paused: show the latest readings straight away, since nothing will ease towards them.
      this.now = { ...this.target };
      this.gust = this.target.wind;
      this.position = this.target.tree.still;
    }
    const colors = this.night ? NIGHT : DAY;
    this.drawWorld(colors);

    const ratio = Math.min(2, devicePixelRatio);
    const zoom = this.scale * ratio;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(zoom, 0, 0, zoom, this.offset.x * ratio, this.offset.y * ratio);

    this.ellipse(400, 742, 300, 14, this.night ? "rgba(0,0,0,.35)" : "rgba(22,48,42,.18)");
    ctx.save();
    this.glassPath();
    ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.world, 0, 0, GRID * CELL, GRID * CELL);
    ctx.restore();
    this.drawGlass(colors);
  }

  // The world inside, in grid pixels.

  private dot(x: number, y: number, w: number, h: number, color: string): void {
    this.px.fillStyle = color;
    this.px.fillRect(Math.round(x), Math.round(y), w, h);
  }

  private disc(cx: number, cy: number, r: number, color: string): void {
    for (let y = -r; y <= r; y++) {
      const half = Math.round(Math.sqrt(r * r - y * y + r * 0.6));
      this.dot(cx - half, cy + y, half * 2 + 1, 1, color);
    }
  }

  private drawWorld(c: Palette): void {
    this.drawSky(c);
    this.drawGround(c);
    this.drawShadow();
    this.drawTree();
    this.drawGrass(c);
    this.drawFalling();
    this.drawWind();
    if (this.night) this.drawFireflies();
  }

  private drawSky(c: Palette): void {
    const { cold, heat } = this.now;
    const top = mix(c.skyTop, GLOW, heat * 0.25);
    const low = mix(mix(c.skyLow, FROST, cold * 0.3), GLOW, heat * 0.6);
    for (let y = 0; y < GRID; y += 4) this.dot(0, y, GRID, 4, css(mix(top, low, Math.min(1, y / 52))));

    if (this.night) this.drawStars();
    const progress = skyProgress(this.hour);
    const x = 17 + progress * 46;
    const y = 33 - Math.sin(progress * Math.PI) * 20 + Math.sin(this.time * 0.5) * 0.8;
    if (this.night) this.drawMoon(x, y);
    else this.drawSun(x, y);

    const cloud = css(c.cloud, this.night ? 0.5 : 0.85);
    for (let i = 0; i < 5; i++) {
      const width = 8 + Math.round(scatter(i + 5) * 7);
      const left = ((i * 23 + this.clouds * (0.6 + scatter(i + 8) * 0.6)) % 100) - 18;
      const top = 11 + ((i * 7) % 20);
      this.dot(left, top, width, 2, cloud);
      this.dot(Math.round(left) + 2, Math.round(top) - 1, width - 5, 1, cloud);
      this.dot(Math.round(left) + 3, Math.round(top) + 2, width - 7, 1, cloud);
    }

    const tint = (color: RGB) => css(mix(mix(color, FROST, cold * 0.5), DRY, heat * 0.45));
    for (let x = 0; x < GRID; x++) {
      this.dot(x, 48 - 4 * Math.sin(x * 0.11 + 0.4), 1, GRID, tint(c.farHill));
      this.dot(x, 55 - 3 * Math.sin(x * 0.14 + 2.6), 1, GRID, tint(c.nearHill));
    }
  }

  /** Rays turn slowly around a glow that swells and fades. */
  private drawSun(x: number, y: number): void {
    const pulse = Math.sin(this.time * 1.4);
    this.disc(x, y, 5, `rgba(255,247,214,${0.35 + pulse * 0.1})`);
    for (let i = 0; i < 8; i++) {
      const angle = this.time * 0.25 + (i * Math.PI) / 4;
      const length = 2 + Math.round(1 + Math.sin(this.time * 1.4 + i * Math.PI));
      for (let r = 7; r < 7 + length; r++) {
        this.dot(x + Math.cos(angle) * r, y + Math.sin(angle) * r, 1, 1, "rgba(255,244,196,.75)");
      }
    }
    this.disc(x, y, 3, "#fff3c4");
  }

  private drawMoon(x: number, y: number): void {
    const pulse = Math.sin(this.time * 0.9);
    this.disc(x, y, 6, `rgba(225,235,255,${0.1 + pulse * 0.05})`);
    this.disc(x, y, 4, `rgba(225,235,255,${0.16 + pulse * 0.06})`);
    this.disc(x, y, 3, "#f3eed6");
    this.dot(Math.round(x) - 1, Math.round(y) - 1, 1, 1, "#d8d1b4");
    this.dot(Math.round(x) + 1, Math.round(y) + 1, 2, 1, "#d8d1b4");
  }

  private drawStars(): void {
    for (let i = 0; i < 34; i++) {
      const twinkle = 0.5 + 0.45 * Math.sin(this.time * (0.8 + scatter(i) * 1.6) + i);
      this.dot(scatter(i + 50) * GRID, 5 + scatter(i + 90) * 36, 1, 1, `rgba(255,255,255,${twinkle})`);
    }
    // A shooting star crosses every 9 seconds.
    const turn = Math.floor(this.time / 9);
    const flight = (this.time % 9) / 0.7;
    if (flight < 1) {
      for (let i = 0; i < 6; i++) {
        const along = flight * 26 - i;
        this.dot(16 + scatter(turn) * 26 + along, 9 + scatter(turn + 9) * 8 + along * 0.4, 1, 1, `rgba(255,255,255,${0.9 - i * 0.15})`);
      }
    }
  }

  private grassColor(c: Palette): RGB {
    return mix(mix(c.grass, FROST, this.now.cold * 0.75), DRY, this.now.heat * 0.7);
  }

  private drawGround(c: Palette): void {
    const grass = this.grassColor(c);
    this.dot(0, GROUND, GRID, 5, css(grass));
    this.dot(0, GROUND + 4, GRID, 1, css(mix(grass, c.soil, 0.4)));
    this.dot(0, GROUND + 5, GRID, GRID, css(c.soil));
    for (let i = 0; i < 46; i++) {
      this.dot(scatter(i) * GRID, GROUND + 6 + scatter(i + 200) * 6, 1 + Math.round(scatter(i + 300)), 1, css(c.pebble));
    }
  }

  /** How far the wind is pushing the treetop sideways right now. No wind, no movement. */
  private lean(): number {
    return this.gust * (2 + Math.sin(this.sway) * 5.5);
  }

  /** A soft patch on the grass that follows the treetop, with edges that stir in the wind. */
  private drawShadow(): void {
    if (!treeSheetUrl) return;
    const { season } = this.target.tree;
    const leafy = season === "blossom" || season === "fruit" || season === "autumn";
    const color = `rgba(16,30,34,${leafy ? 0.26 : 0.15})`;
    const shift = this.lean() * 0.5;
    [11, 15, 12].forEach((half, row) => {
      const stir = Math.sin(this.sway * 1.7 + row * 2) * this.gust * 1.5;
      const left = Math.round(TREE.x - half + shift - stir);
      const right = Math.round(TREE.x + half + shift + stir);
      this.dot(left, TREE.y - 1 + row, right - left + 1, 1, color);
    });
  }

  /** Draws the sprite one row at a time, pushing higher rows further over to bend the tree. */
  private drawTree(): void {
    if (!this.sheet.complete || this.sheet.naturalWidth === 0) return;
    const { size, trunkX, height, stump } = SPRITE;
    const { tree, gust } = this;
    const frame = Math.floor(this.position);
    const fade = this.position - frame; // how far it has faded into the next frame
    const lean = this.lean();
    tree.clearRect(0, 0, GRID, GRID);
    tree.globalCompositeOperation = "lighter"; // adds the two frames up to one solid tree
    for (let up = 0; up < height; up++) {
      const reach = Math.max(0, (up - stump) / (height - stump)) ** 1.2;
      const ripple = Math.sin(this.sway * 1.7 - up * 0.4) * gust * 1.2 * Math.min(1, reach * 4);
      const x = TREE.x - trunkX + Math.round(reach * lean + ripple);
      for (const [at, alpha] of [[frame, 1 - fade], [frame + 1, fade]] as const) {
        if (alpha === 0) continue;
        tree.globalAlpha = alpha;
        tree.drawImage(this.sheet, (at % FRAME_COUNT) * size, size - 1 - up, size, 1, x, TREE.y - 1 - up, size, 1);
      }
    }
    tree.globalAlpha = 1;
    tree.globalCompositeOperation = "source-over";
    if (this.night) {
      // The sprite only comes in daytime colours, so darken the tree's own pixels.
      tree.globalCompositeOperation = "source-atop";
      tree.fillStyle = "rgba(14,28,62,.42)";
      tree.fillRect(0, 0, GRID, GRID);
      tree.globalCompositeOperation = "source-over";
    }
    this.px.drawImage(this.treeLayer, 0, 0);
  }

  private drawGrass(c: Palette): void {
    const base = this.grassColor(c);
    const light = css(mix(base, [255, 255, 220], 0.16));
    for (let i = 0; i < 44; i++) {
      const x = 10 + scatter(i + 400) * 60;
      if (Math.abs(x - TREE.x) < 7) continue; // keep the trunk clear
      const y = GROUND + Math.floor(scatter(i + 500) * 4);
      const bend = Math.round(this.gust * (1.7 + Math.sin(this.sway * 1.3 - x * 0.25) * 1.4));
      this.dot(x, y - 1, 1, 2, light);
      this.dot(Math.round(x) + bend, y - 2, 1, 1, light);
    }
  }

  /** Snow in winter, otherwise leaves or petals dropping from the tree. Wind carries them sideways. */
  private drawFalling(): void {
    const { season } = this.target.tree;
    const snow = season === "winter";
    const litter = LITTER[season];
    const count = snow ? 26 : season === "autumn" ? 12 : 6;
    for (let i = 0; i < count; i++) {
      const fall = this.time * (0.1 + scatter(i + 80) * 0.08) + scatter(i + 110);
      const done = fall % 1;
      const turn = i + Math.floor(fall) * 31; // each fall starts somewhere new
      const top = snow ? 4 : 26 + scatter(turn + 7) * 12;
      const left = snow ? scatter(turn) * 90 - 10 : 21 + scatter(turn) * 38;
      const flutter = Math.sin(this.time * 2.2 + i * 1.7) * 1.6;
      const x = left + flutter + done * this.now.wind * 34;
      this.dot(x, top + done * (GROUND + 2 - top), 1, 1, litter[i % litter.length]!);
    }
  }

  private drawWind(): void {
    const { wind } = this.now;

    // Each gust runs along a wave, curls over once, and runs on. Its tail fades out behind it.
    const gusts = wind < 0.1 ? 0 : 1 + Math.round(wind * 6);
    const tail = 10 + Math.round(wind * 16);
    for (let i = 0; i < gusts; i++) {
      const run = this.blown * (0.7 + scatter(i + 20) * 0.4) + i * 47;
      const span = 130;
      const turn = i + Math.floor(run / span) * 13;
      const head = run % span;
      const start = 14 + scatter(turn + 30) * 40;
      const curlAt = 34 + scatter(turn + 40) * 30;
      const radius = 2 + scatter(turn + 50) * 1.5;
      const loop = Math.PI * 2 * radius;
      for (let t = 0; t < tail; t++) {
        const s = head - t;
        if (s < 0) break;
        const turned = Math.min(1, Math.max(0, (s - curlAt) / loop)) * Math.PI * 2;
        const ahead = s < curlAt ? s : Math.max(curlAt, s - loop);
        const x = ahead - 12 + Math.sin(turned) * radius;
        const y = start + Math.sin(ahead * 0.13 + i) * 2 - (1 - Math.cos(turned)) * radius;
        this.dot(x, y, 1, 1, `rgba(255,255,255,${(0.45 + wind * 0.35) * (1 - t / tail)})`);
      }
    }

    // Loose leaves, petals or snow swept along by it.
    const litter = LITTER[this.target.tree.season];
    const pieces = Math.round(Math.max(0, wind - 0.08) * 30);
    for (let i = 0; i < pieces; i++) {
      const x = ((i * 29 + this.blown * (0.45 + scatter(i + 60) * 0.5)) % 96) - 8;
      const y = 24 + scatter(i + 70) * 36 + Math.sin(this.sway * 0.8 + i * 1.9) * (1 + wind * 3);
      this.dot(x, y, 1, 1, litter[i % litter.length]!);
    }
  }

  private drawFireflies(): void {
    for (let i = 0; i < 8; i++) {
      const x = 40 + Math.sin(this.time * 0.21 + i * 2.4) * (10 + i * 2);
      const y = 50 + Math.sin(this.time * 0.33 + i * 1.7) * 8;
      const glow = Math.max(0, Math.sin(this.time * 1.1 + i * 1.9));
      this.dot(x, y, 1, 1, `rgba(250,255,170,${glow})`);
    }
  }

  // The glass around it, in the 800 x 800 space.

  private ellipse(x: number, y: number, rx: number, ry: number, fill: string): void {
    this.ctx.fillStyle = fill;
    this.ctx.beginPath();
    this.ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    this.ctx.fill();
  }

  private glassPath(): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.moveTo(400, 735);
    ctx.lineTo(150, 735);
    ctx.quadraticCurveTo(110, 735, 110, 695);
    ctx.lineTo(110, 330);
    ctx.bezierCurveTo(110, 150, 240, 60, 400, 60);
    ctx.bezierCurveTo(560, 60, 690, 150, 690, 330);
    ctx.lineTo(690, 695);
    ctx.quadraticCurveTo(690, 735, 650, 735);
    ctx.closePath();
  }

  private drawGlass(c: Palette): void {
    const { ctx } = this;
    this.glassPath();
    ctx.strokeStyle = `rgba(${c.glass},.8)`;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.lineCap = "round";
    ctx.strokeStyle = `rgba(${c.glass},.42)`;
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(138, 570);
    ctx.lineTo(138, 340);
    ctx.bezierCurveTo(140, 250, 180, 175, 245, 128);
    ctx.stroke();
    this.ellipse(400, 43, 19, 17, `rgba(${c.glass},.85)`);
  }
}
