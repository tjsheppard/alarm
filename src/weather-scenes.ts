// The weather's pictures (made by tools/weather-art.py) and how they move behind the information.
import type { Weather, WeatherKind } from "@shared/weather";

/**
 * One layer. With `tiles`, each the size of the display, it goes round a whole number of times in a loop; any other rests at
 * `x`, `y` and wanders `drift` pixels to either side. `far` is what a sunrise or sunset takes the place of: the sun, the stars.
 * `loose` moves with the gap the information leaves.
 */
type Layer = {
  image: string;
  tiles?: string[];
  down?: number;
  along?: number;
  sway?: number;
  x?: number;
  y?: number;
  drift?: number;
  light?: "pulse" | "strike";
  far?: boolean;
  loose?: boolean;
};
type Scene = { base: string; layers: Layer[] };
/** A picture where it belongs at one moment. */
export type Sprite = { image: string; x: number; y: number; opacity: number; far: boolean; loose: boolean };

// A scene moves when it comes into view, then slows down and stands still: nothing should move beside someone asleep.
// A loop is this many seconds at full speed. Everything ends a loop where it began, so a scene can start again without a jump.
const LOOP_S = 7;
const SLOW_S = 4;
export const SCENE_FRAME_MS = 80;
/** One run of a scene: from which moment of the loop, since when, and how long at full speed before it slows down. */
export type SceneRun = { from: number; startedAt: number; seconds: number };

const WIDTH = 72;
const HEIGHT = 16;
const fall = (image: string, down: number, sway = 0): Layer => ({ image, tiles: ["_a", "_b"], down, sway });
const pass = (image: string, along: number, drift = 0): Layer => ({ image, tiles: [""], along, drift });
const SUN: Layer[] = [{ image: "glow", x: 29, light: "pulse", far: true, loose: true }, { image: "sun", x: 34, far: true, loose: true }];
const MOON: Layer[] = [{ image: "twinkle", light: "pulse", far: true }, { image: "moon", x: 34, far: true, loose: true }];

const SCENES: Record<WeatherKind, Scene> = {
  clear: { base: "day", layers: SUN },
  partly: { base: "day", layers: [...SUN, { image: "cloud_day", x: 38, y: 6, drift: -5, loose: true }] },
  cloudy: {
    base: "cloudy",
    layers: [{ image: "cloud_dark", x: 33, y: 0, drift: 4 }, { image: "cloud_dark", x: 3, y: 8, drift: 3 }, { image: "cloud_light", x: 46, y: 6, drift: -5 }],
  },
  haze: { base: "haze", layers: [{ image: "haze_sun", x: 34, far: true, loose: true }, pass("haze_drift", 0, 9)] },
  fog: { base: "fog", layers: [pass("fog_far", 0, -8), pass("fog_near", 0, 12)] },
  windy: { base: "windy", layers: [pass("wind_slow", 2), pass("wind_fast", 5)] },
  drizzle: { base: "drizzle", layers: [fall("drops_fine", 2)] },
  rain: { base: "rain", layers: [fall("drops", 6)] },
  heavy_rain: { base: "heavy_rain", layers: [fall("drops_heavy", 10)] },
  storm: { base: "storm", layers: [fall("drops", 7), { image: "bolt", x: 37, y: 0, light: "strike", loose: true }] },
  snow: { base: "snow", layers: [fall("flakes", 1, 1.4)] },
  heavy_snow: { base: "heavy_snow", layers: [fall("flakes", 2, 1.4), fall("flakes_big", 3, 2)] },
  sleet: { base: "sleet", layers: [fall("drops", 5), fall("flakes_few", 2, 1.2)] },
};
/** By night only these look different; the others are dark already. */
const NIGHT_SCENES: Partial<Record<WeatherKind, Scene>> = {
  clear: { base: "night", layers: MOON },
  partly: { base: "night", layers: [...MOON, { image: "cloud_night", x: 38, y: 6, drift: -5, loose: true }] },
  drizzle: { base: "drizzle_night", layers: [fall("drops_night", 2)] },
};

export const WEATHER_NAMES: Record<WeatherKind, string> = {
  clear: "Clear",
  partly: "Partly cloudy",
  cloudy: "Cloudy",
  haze: "Haze",
  fog: "Fog",
  windy: "Windy",
  drizzle: "Drizzle",
  rain: "Rain",
  heavy_rain: "Heavy rain",
  storm: "Thunderstorm",
  snow: "Snow",
  heavy_snow: "Heavy snow",
  sleet: "Freezing rain",
};

/** When lightning shows, in seconds of the loop. The last strike stays while the scene stands still. */
const STRIKES = [[0, 0.25], [0.8, 0.9], [1.05, 1.3], [3.3, 3.38], [3.5, 3.8], [6.2, LOOP_S]];

/** Where in its loop a scene is: 0 while it stands still. */
export function scenePhase(run: SceneRun | null, now: number): number {
  if (run === null) return 0;
  const passed = (now - run.startedAt) / 1000;
  if (passed < 0 || passed >= run.seconds + SLOW_S) return 0;
  const slow = Math.max(0, passed - run.seconds);
  return (run.from + passed - (slow * slow) / (2 * SLOW_S)) % LOOP_S;
}

/** Sets a scene going from wherever it is by now, to stand still at the end of this loop or, when that is near, of the next. */
export function startRun(run: SceneRun | null, now: number): SceneRun {
  const from = scenePhase(run, now);
  const left = LOOP_S - from < 4.5 ? 2 * LOOP_S - from : LOOP_S - from;
  // Slowing down covers half of what full speed would.
  return { from, startedAt: now, seconds: left - SLOW_S / 2 };
}

/** The scene at a moment of its loop, from the back to the front. */
export function sceneSprites(weather: Weather, phase: number): Sprite[] {
  const scene = (weather.night ? NIGHT_SCENES[weather.kind] : undefined) ?? SCENES[weather.kind];
  const part = phase / LOOP_S;
  const swing = (size: number, times: number) => Math.round(size * Math.sin(2 * Math.PI * times * part));
  const sprites: Sprite[] = [{ image: scene.base, x: 0, y: 0, opacity: 100, far: true, loose: false }];
  for (const { image, tiles, down = 0, along = 0, sway = 0, x = 0, y = 0, drift = 0, light, far = false, loose = false } of scene.layers) {
    if (tiles !== undefined) {
      // The two tiles on the display right now, one coming in as the other goes out.
      const size = down > 0 ? HEIGHT : WIDTH;
      const moved = Math.round((down + along) * size * tiles.length * part) + swing(drift, 1);
      const first = Math.floor(-moved / size);
      for (const n of [first, first + 1]) {
        const tile = tiles[((n % tiles.length) + tiles.length) % tiles.length];
        const at = n * size + moved;
        sprites.push({ image: image + tile, x: down > 0 ? swing(sway, 2) : at, y: down > 0 ? at : 0, opacity: 100, far, loose });
      }
      continue;
    }
    let opacity = 100;
    if (light === "pulse") opacity = 100 - 5 * Math.round(7 * (1 - Math.cos(6 * Math.PI * part)));
    if (light === "strike") opacity = STRIKES.some(([from, to]) => phase >= from && phase < to) ? 100 : 0;
    sprites.push({ image, x: x + swing(drift, 1), y, opacity, far, loose });
  }
  return sprites;
}
