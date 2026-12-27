import { del, get, post, type Element } from "@shared/device";
import { loadValues } from "@shared/settings";
import { sunEventBetween, type SunEvent } from "@shared/sun";
import { loadWeather, sceneFile, wifiOff, zonePlace, SCENE_MS, WEATHER_NAMES, WEATHER_WORDS, type Place, type Weather } from "@shared/weather";
import manifest from "./appmeta/manifest.json";

const APP = manifest.id;
const STORE_KEY = "alarm";
const SOUND_KEY = "sound";
const VIEW_KEY = "view";
const BACKGROUND_KEY = "background";
const BRIGHTNESS_KEY = "brightness";
const BRIGHTNESS_BEFORE_KEY = "brightness_before";
const VOLUME_KEY = "volume";
const VOLUME_BEFORE_KEY = "volume_before";

const MINUTE_MS = 60000;
// Longest wait between checks while armed: the clock can step when it syncs, so never sleep through more than this.
const MAX_WAIT_MS = 30000;
const RING_REPEAT_S = 5;
const RING_GIVE_UP_MS = 10 * MINUTE_MS;
const FX_MS = 600;
// Shortest time between two steps of something moving. The bar needs a little longer for one.
const FRAME_MS = 25;
const GLIDE_MS = 450;
// Outlines, the scene and the back display wait this long after something has moved: turned again meanwhile, the bar has nothing else to do.
const SETTLE_MS = 60;
// The first step is already some way along, so that something moves as soon as the wheel is turned.
const HEAD_START_MS = 40;

// Warm and dim: easy on the eyes in a dark bedroom.
const AMBER = "#FF9A3CFF";
const AMBER_DIM = "#FF9A3CA0";
const WAKE = "#FFE9C0FF";
const WAKE_DIM = "#FFE9C0A0";
// The alarm time and the temperature next to the time.
const ALARM_INK = "#FFB48AFF";
const WEATHER_INK = "#B9C6D2FF";
// Room for a tiny AM or PM and the gap before it.
const HALF_WIDTH = 11;
const GRAY_BRIGHT = "#FFFFFFFF";
const GRAY_DIM = "#FFFFFF90";

/** "day" is what follows a stopped alarm: the time over the full weather, until the next alarm is to be set. */
type Mode = "sound" | "set" | "armed" | "ringing" | "day";
/** Times as 19:30 or as 7:30 PM. */
type Clock = "24" | "12";
/** The information on the armed screen: the time alone, with the alarm time, the temperature, or the next sunrise or sunset. The background is chosen apart from it. */
type View = "time" | "both" | "degrees" | "sun";
/** What the wheel does while an alarm is on: it turns through the information, through the quick settings, or changes the one in view. */
type Dial = "info" | "choose" | "change";
/** The quick settings, in the order of their dots. */
type Knob = "brightness" | "volume" | "sound" | "background";
/** What the light does while the alarm rings. With "off", it does not grow before or glow after it either. */
type AlarmLight = "off" | "on" | "flash" | "strobe";
/** The bar's own brightness, in percent or left to its light sensor. */
type Brightness = number | "auto";
/** The sunrise or sunset the information names, looked for from `from` on. At `gone` the next one takes its place, unless it is the last. */
type SunPath = { event: SunEvent; from: number; gone: number; last: boolean };
/** The Sounds screen: an invitation to turn the wheel, the sounds, "Saved". */
type SoundPhase = "title" | "browse" | "saved";

type Settings = {
  /** The city chosen in the settings, or null on Auto: the one of the bar's time zone then. */
  place: Place | null;
  /** The unit of the temperature, or null with the weather turned off. */
  weather: "C" | "F" | null;
  snoozeMinutes: number;
  clock: Clock;
  progressBar: boolean;
  /** Whether the light grows before the alarm. */
  wakeLight: boolean;
  alarmLight: AlarmLight;
};

/** Sounds packaged in src/sounds (raw 44.1 kHz mono PCM as .snd). */
const CUSTOM_SOUNDS = [
  "Argon", "Awaken", "Bounce", "Carbon", "Drip", "Gallop", "Helium", "Krypton", "Neon",
  "Nudge", "Orbit", "Osmium", "Oxygen", "Platinum", "Rise", "Sway", "Timer", "Wag",
];
// Lengths in seconds where they are not the 5 s cap, so the preview knows when a sound has ended.
const SOUND_SECONDS: Record<string, number> = { Carbon: 3.4, Helium: 2.1, Timer: 3.7 };
const PULSE_MS = 400;
// A sound plays by itself once the wheel has rested on it this long, so a quick spin stays silent.
const AUTOPLAY_MS = 500;
const SAVED_MS = 1200;
// The dial drawn on the title of the Sounds screen turns a step at a time, and rests after a minute with nobody there.
const DIAL_STEP_MS = 110;
const DIAL_STEPS = 12;
const DIAL_MAX_STEPS = 540;
// Where the words next to the dial of the start screen begin.
const SET_WORDS_X = 37;
const SCREEN_WIDTH = 72;
// What is at the left or right edge stays this far away from it. On the right, the fonts leave as much by themselves.
const MARGIN = 1;
// The armed screen's information: the time alone in the middle, or on the left with something next to it. Behind it is black, the
// weather, or, while the sun rises or sets, its sky with the weather in front of it.
const SUN_SIZE = 11;
// The sun stands next to the time: on the right of it, or in the gap when the time is on the left.
const SUN_X = { mid: 58, left: 35 };
const HORIZON_Y = 13;
// The sky glows from this long before a sunrise or sunset until this long after it.
const GLOW_MS = 30 * MINUTE_MS;
// How far things come from, or go to, next to the time.
const BESIDE_WIDTH = 38;
const SCREEN_HEIGHT = 16;
/** Layers of the front display, from the back to the front. */
const Z = { weather: 1, sky: 2, sun: 3, front: 4, horizon: 5, ground: 6, outline: 7, info: 8, strip: 9, track: 10, fill: 11, value: 12, effect: 13 };
// From this much of the background's light on, the information has its full outline.
const FULL_OUTLINE = 0.4;
const OUTLINE_ALPHA = 150;
// The sky of a sunrise or sunset has the colors of the words on it, so there the outline is almost black.
const SKY_OUTLINE_ALPHA = 235;
const OUTLINE = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const LEVEL_STEP = 10;
/** How much of its light the background has at a strength in percent. The eye sees shares, not amounts: less goes with each step down, so each looks like one. */
const lightOf = (level: number) => Math.pow(level / 100, 1.3);
// The alarm can be made quiet but not silent.
const VOLUME_STEP = 10;
const BRIGHTNESS_STEPS = [5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
// The wheel goes back to the information when it has not turned for this long.
const ADJUST_MS = 5000;
// Longer where a sound plays first.
const LISTEN_MS = 8000;
// While the wheel is on the quick settings, everything stays in view: the information moves up by this many rows and a strip comes in
// below it.
const LIFT = 3;
const STRIP_Y = 10;
const STRIP_HEIGHT = SCREEN_HEIGHT - STRIP_Y;
// Auto is a place of its own below the lowest brightness: in the dark, the way there is through less light and not through more.
const AUTO_WIDTH = 20;
// The wave between a quick setting's name and value: it moves while the alarm sound plays, and is a flat line otherwise.
const WAVE_WIDTH = 9;
const WEATHER_REFRESH_MS = 30 * MINUTE_MS;
const WEATHER_RETRY_MS = 5 * MINUTE_MS;
// Without Wi-Fi asking costs nothing, and the weather should come soon after the bar is back on it.
const OFFLINE_RETRY_MS = MINUTE_MS;
// Older than this it says nothing about now: it goes until there is new weather.
const WEATHER_STALE_MS = 120 * MINUTE_MS;
// The dots that count the views: there while the wheel turns and a while after, then they fade.
const DOTS_MS = 5000;
const DOTS_FADE_STEPS = 4;
const DOTS_FADE_STEP_MS = 120;
// Clicks of the wheel closer together than this are one turn, so a spin changes the view once.
const TURN_GAP_MS = 120;
/**
 * Colors without their alpha; the sky's goes from the first value to the second after the moment: day breaks, night falls.
 * The middle of the sun, in rows, as the glow begins, at the moment itself, and as it ends.
 */
const SUN_LOOKS = {
  sunrise: { skyTop: "#FF5F8A", skyBottom: "#FFA83A", topAlpha: [72, 150], bottomAlpha: [176, 176], sun: "#FFF0A0", ink: "#FFE070", horizon: "#FFD070", start: 19, moment: 11, end: -6 },
  sunset: { skyTop: "#5A32C8", skyBottom: "#FF3A1C", topAlpha: [128, 80], bottomAlpha: [160, 56], sun: "#FF8A2A", ink: "#FF7A4A", horizon: "#FF5A30", start: -6, moment: 11, end: 19 },
};
/**
 * The light around Start. An app can only have it blink three times, half a second on and half a second off, but each request starts
 * that over: asked again before the half second is up, it stays on. If the app ends meanwhile, the bar puts it out by itself.
 */
const LIGHT_HOLD_MS = 250;
const LIGHT_FADE_STEP_MS = 100;
const LIGHT_QUICK_STEP_MS = 50;
// The most it changes with one request, so it comes on and goes out quickly but never at once.
const LIGHT_STEP = 0.15;
// The bar refuses it while something more important is on the screen.
const LIGHT_RETRY_MS = 5000;
// Turned on with Start, it goes out by itself after this long; the fade at the end is part of that.
const NIGHT_LIGHT_MS = 10 * MINUTE_MS;
const NIGHT_FADE_MS = 30000;
// The bar's three blinks take this long: asked again right after them, it flashes once a second.
const FLASH_MS = 3000;
// Short flashes, about 2 a second. Never more than 3, also when a request is late: faster ones can cause seizures.
const STROBE_ON_MS = 100;
const STROBE_OFF_MS = 350;
// It grows for this long before the alarm, or for the whole wait when that is shorter.
const DAWN_MS = 10 * MINUTE_MS;
// It stays on for this long after the alarm was stopped, and fades over the last of it.
const MORNING_LIGHT_MS = 10 * MINUTE_MS;
const MORNING_FADE_MS = MINUTE_MS;
// Fainter than this, the three colors of the light can no longer be mixed: it is off.
const LIGHT_FAINTEST = 0.012;
const DEFAULT_SOUND = "Awaken";
const soundIndex = (id: string) => CUSTOM_SOUNDS.indexOf(id);
const isKnownSound = (id: string) => soundIndex(id) >= 0;

const DAY_MS = 86400000;
// The offset is read again as each of these begins, so on the hour as well: that is when clocks change.
const OFFSET_SLOT_MS = 10 * MINUTE_MS;

// The bar's JavaScript clock runs in UTC: the time zone's offset comes from the bar's API and is added by hand.
let offsetMs = 0;
let offsetLoadedAt = 0;
let offsetTriedAt = 0;
let clock: Clock = "24";

const pad = (n: number) => String(n).padStart(2, "0");
/** Always 24-hour: this is also how the alarm time is stored. */
const minutesToHM = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
/** Minutes past midnight on the bar's clock at `ms`. */
const minutesAt = (ms: number) => Math.floor(((ms + offsetMs) % DAY_MS) / MINUTE_MS);
/** A time of day in the chosen clock style, without its AM or PM. */
const timeText = (m: number) => (clock === "12" ? `${((Math.floor(m / 60) + 11) % 12) + 1}:${pad(m % 60)}` : minutesToHM(m));
const halfOfDay = (m: number) => (m < 12 * 60 ? "AM" : "PM");
/** The same with its AM or PM, where there is room for it. */
const fullTimeText = (m: number) => (clock === "12" ? `${timeText(m)} ${halfOfDay(m)}` : timeText(m));
/** Quick at first, settling gently at the end; from 0 to 1. */
const easeOut = (p: number) => 1 - (1 - p) * (1 - p);
/** Two hex digits for the end of a color, from 0 to 255. */
const alphaHex = (alpha: number) => Math.round(alpha).toString(16).padStart(2, "0");
/** A color between two, without alpha: `a` at 0, `b` at 1. */
const mix = (a: string, b: string, t: number) =>
  `#${[1, 3, 5].map((i) => alphaHex(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t)).join("")}`;
/** Width of capitals, digits and % in the tiny font, with the pixel after them: 4 px each, a few of them 5 or 6. */
const tinyWidth = (text: string) => text.split("").reduce((sum, letter) => sum + ("MVWY".includes(letter) ? 6 : "KNOQUZ%".includes(letter) ? 5 : 4), 0);
/** Width of a time in the extra_large font: digits are 7 px wide, a 1 only 4, the colon 2, with a pixel between them. */
const timeWidth = (time: string) => 6 + time.replace(":", "").split("").reduce((sum, digit) => sum + (digit === "1" ? 4 : 7), 0);

const report = (err: unknown) => console.error(`${APP}: ${err instanceof Error ? err.message : String(err)}`);

/** Reads the bar's UTC offset from its clock ("2026-11-22T14:30:45+01:00"), which follows summer time. Keeps the old one on failure. */
async function loadOffset(): Promise<void> {
  offsetTriedAt = Date.now();
  try {
    const { timestamp } = await get<{ timestamp: string }>("time");
    const m = /([+-])(\d\d):?(\d\d)$/.exec(String(timestamp));
    if (m) {
      const minutes = Number(m[2]) * 60 + Number(m[3]);
      offsetMs = (m[1] === "-" ? -minutes : minutes) * MINUTE_MS;
      offsetLoadedAt = Date.now();
    }
  } catch (err) {
    report(err);
  }
}

/** The next moment the bar's clock shows `minutes` past midnight, strictly after `from`. */
function nextOccurrence(minutes: number, from: number): number {
  const localMidnight = Math.floor((from + offsetMs) / DAY_MS) * DAY_MS;
  const at = localMidnight + minutes * MINUTE_MS - offsetMs;
  return at > from ? at : at + DAY_MS;
}

function readSettings(values: Record<string, unknown> | null): Settings {
  const loc = values?.location as { name?: unknown; lat?: unknown; lon?: unknown } | undefined;
  const snooze = Number(values?.snooze_minutes);
  return {
    // The bar's own page names a city with its region and country; the city is enough here.
    place: typeof loc?.lat === "number" && typeof loc.lon === "number" ? { name: String(loc.name ?? "").split(",")[0], lat: loc.lat, lon: loc.lon } : null,
    weather: values?.weather === "off" ? null : values?.weather === "fahrenheit" ? "F" : "C",
    snoozeMinutes: snooze >= 1 && snooze <= 30 ? Math.round(snooze) : 9,
    clock: values?.clock === "12" ? "12" : "24",
    progressBar: values?.progress_bar !== false,
    wakeLight: values?.wake_light !== false,
    alarmLight: values?.alarm_light === "off" || values?.alarm_light === "on" || values?.alarm_light === "strobe" ? values.alarm_light : "flash",
  };
}

/** Minutes past midnight on the clock right now. */
function currentMinutes(): number {
  return minutesAt(Date.now());
}

/** The alarm time saved by the last arming, or null when there is none. */
function loadStoredAlarm(): number | null {
  const stored = localStorage.getItem(STORE_KEY);
  const match = stored === null ? null : /^(\d{1,2}):(\d{2})$/.exec(stored);
  if (match) {
    const minutes = Number(match[1]) * 60 + Number(match[2]);
    if (minutes < 24 * 60) return minutes;
  }
  return null;
}

/** The sound chosen in the app, or null when none has been chosen yet. */
function loadStoredSound(): string | null {
  const stored = localStorage.getItem(SOUND_KEY);
  return stored !== null && isKnownSound(stored) ? stored : null;
}

/** The alarm's own volume in percent, or null while it still is the bar's. */
function loadStoredVolume(): number | null {
  const stored = Number(localStorage.getItem(VOLUME_KEY) ?? 0);
  return stored >= VOLUME_STEP && stored <= 100 ? stored : null;
}

/** The background's strength in percent, chosen with the wheel; black until then. */
function loadStoredLevel(): number {
  const level = Number(localStorage.getItem(BACKGROUND_KEY) ?? 0);
  return level >= 0 && level <= 100 ? Math.round(level / LEVEL_STEP) * LEVEL_STEP : 0;
}

const readBrightness = (value: unknown): Brightness => (value === "auto" || !(Number(value) >= 0) ? "auto" : Number(value));

const DISPLAYS = ["front", "back"] as const;
/** Never removed while the app shows something: the bar puts up its own "Loading..." as soon as an app has nothing on a display. */
const KEEP_ALIVE = DISPLAYS.map(
  (display) =>
    ({ id: `keep_${display}`, type: "rectangle", x: 0, y: 0, width: 1, height: 1, fill: "solid", fill_colors: ["#00000000"], border_width: 0, z_index: 0, display }) as Element,
);
/**
 * What comes before and after an element's place, written out as JSON. Writing takes a real bar long, so it is done once for each
 * element and kept with it, where a copy does not take it along. A map would be slow: the bar's engine searches those from the start.
 */
const halvesOf = (element: Element): [string, string] => {
  const known = (element as { halves?: [string, string] }).halves;
  if (known) return known;
  const text = JSON.stringify(element);
  const from = text.indexOf('"x":');
  const made: [string, string] = [text.slice(0, from), text.slice(text.indexOf(",", text.indexOf('"y":', from)))];
  Object.defineProperty(element, "halves", { value: made });
  return made;
};
/** An element as JSON. */
const written = (element: Element): string => {
  const [before, after] = halvesOf(element);
  return `${before}"x":${element.x ?? 0},"y":${element.y ?? 0}${after}`;
};
/** The same element at another place. */
const moved = (element: Element, x: number, y: number): Element => {
  const there = { ...element, x, y } as Element;
  Object.defineProperty(there, "halves", { value: halvesOf(element) });
  return there;
};
/** The same as `written`, but out of sight. */
const unseen = (element: Element): string => {
  const { color, fill_colors, opacity } = element as { color?: string; fill_colors?: string[]; opacity?: number };
  let text = written(element);
  for (const each of [color, ...(fill_colors ?? [])]) if (each) text = text.split(`"${each}"`).join(`"${each.slice(0, 7)}00"`);
  return element.type === "animation" ? text.split(`"opacity":${opacity}`).join('"opacity":0') : text;
};
/** An element on a display, as it was sent, and in which picture it was last part of. */
type Shown = { element: Element | null; text: string; picture: number };
/** Something moving on the front display for `ms`, on its way to the picture that `make` makes. */
type Glide = {
  ms: number;
  /** When its first step was sent; null until then. */
  since: number | null;
  make: () => Element[];
  /** What moves, as JSON, `p` of the way, from 0 to 1. */
  step: (p: number) => string;
  ids: string[];
  /** The same as elements, when they take the place of what the picture has; null when they come on top of the picture. */
  at: ((p: number) => Element[]) | null;
  /** Elements to take away and to add once it moves. */
  gone: string[];
  added: (() => Element[]) | null;
  /** What moved and stays, as the picture has it. */
  arrived: Element[] | null;
};

/**
 * Draws to the bar, sending only what changed since the last picture and keeping one request on its way. It is given what makes a
 * picture, not the picture: when the wheel turns faster than the bar draws, only the latest one is made at all. The front display
 * goes first, and the back one waits while there is something newer for the front.
 *
 * The bar cannot move an element by itself. While something glides, only the elements that move are sent, over and over: that is
 * quick enough to look smooth, as long as they are few. Everything else that changed waits until they are there.
 *
 * The bar puts a new element on top of all others for a moment, whatever its layer, and may show that. So what belongs behind the
 * information is first added out of sight.
 */
class Screen {
  private shown = { front: new Map<string, Shown>(), back: new Map<string, Shown>() };
  private make: (() => Element[]) | null = null;
  private picture = 0;
  private busy = false;
  // Displays that have to be sent whole.
  private wiped = { front: false, back: false };
  private lost = false;
  private glide: Glide | null = null;
  private wake: (() => void) | null = null;

  /** Moves something. With null, or once another screen is shown, it stops. */
  move(glide: Glide | null): void {
    this.glide = glide;
    if (glide !== null) this.show(glide.make);
  }

  private progress(glide: Glide): number {
    const passed = glide.since === null ? 0 : Date.now() - glide.since;
    // A clock that stepped back would otherwise hold it.
    return passed < 0 ? 1 : passed / glide.ms;
  }

  /** What moves to its place in the picture, where it is by now, or null when nothing does. */
  moving(): Element[] | null {
    if (this.glide === null || this.glide.at === null) return null;
    const p = this.progress(this.glide);
    return p < 1 ? this.glide.at(p) : null;
  }

  /** Sends everything with the next picture, for when the bar has cleared the screen. */
  resend(): void {
    this.wiped = { front: true, back: true };
  }

  /** No elements take the app off the screen; anything else keeps an invisible dot on each display with it. */
  show(make: () => Element[]): void {
    this.make = make;
    if (this.glide !== null && this.glide.make !== make) this.glide = null;
    this.wake?.();
    if (!this.busy) void this.flush();
  }

  private async flush(): Promise<void> {
    this.busy = true;
    try {
      while (this.make !== null) {
        if (this.glide !== null && this.glide.at !== null && !this.lost && !this.wiped.front) {
          await this.run(this.glide);
          continue;
        }
        const make = this.make;
        const elements = make();
        this.make = null;
        if (elements.length > 0) elements.push(...KEEP_ALIVE);
        this.picture += 1;
        if (this.lost) {
          await del("display/draw", { application_name: APP });
          this.lost = false;
          this.resend();
        }
        await this.draw("front", elements);
        if (this.glide !== null) await this.run(this.glide);
        else if (this.make === null) await this.draw("back", elements);
      }
    } catch (err) {
      // The bar may have missed part of the picture: start over with the next one.
      this.shown.front.clear();
      this.shown.back.clear();
      this.lost = true;
      this.glide = null;
      report(err);
    } finally {
      this.busy = false;
    }
  }

  /** Sends one step after another until everything is there, or something else is to be shown. The picture itself is still to be drawn then. */
  private async run(glide: Glide): Promise<void> {
    const shown = this.shown.front;
    glide.since = Date.now() - HEAD_START_MS;
    // What moves goes first, and what has to go right after it.
    const gone = glide.gone.filter((id) => shown.delete(id));
    const sent = this.post([glide.step(HEAD_START_MS / glide.ms)]);
    // Not waited for: the bar gets to it between two steps.
    const cleared = gone.length === 0 ? null : del("display/draw", { application_name: APP, element_ids: gone }).catch(() => this.resend());
    await sent;
    for (let step = 1; this.glide === glide; step += 1) {
      const began = Date.now();
      const p = this.progress(glide);
      if (p >= 1) break;
      await this.post([...(step === 2 && glide.added !== null ? this.changes("front", glide.added()) : []), glide.step(p)]);
      const rest = FRAME_MS - (Date.now() - began);
      if (rest > 0) await new Promise<void>((done) => setTimeout(done, rest));
    }
    await cleared;
    // Where they were last is not written down unless they have arrived: the picture sends them again.
    glide.ids.forEach((id) => shown.set(id, { element: null, text: "", picture: this.picture }));
    if (this.glide === glide) {
      await this.post([glide.step(1)]);
      if (glide.arrived !== null) this.changes("front", glide.arrived);
      const until = Date.now() + SETTLE_MS;
      if (glide.at !== null) await this.rest(glide, until);
    }
    if (this.glide === glide) {
      this.glide = null;
      this.make = glide.make;
    }
  }

  /** Waits for as long as nothing else is to be shown. */
  private async rest(glide: Glide, until: number): Promise<void> {
    for (let left = SETTLE_MS; this.glide === glide && left > 0 && left <= SETTLE_MS; left = until - Date.now()) {
      await new Promise<void>((done) => {
        const timer = setTimeout(done, left);
        this.wake = () => {
          clearTimeout(timer);
          done();
        };
      });
      this.wake = null;
    }
  }

  /** The elements that are not on the display as they are here. Marks all of them as part of the picture. */
  private changes(display: "front" | "back", elements: Element[]): string[] {
    const shown = this.shown[display];
    const changed: string[] = [];
    for (const element of elements) {
      if (element.display !== display) continue;
      const before = shown.get(element.id);
      // The same object is the same element: only new ones have to be written out to compare them.
      if (before?.element === element) {
        before.picture = this.picture;
        continue;
      }
      const text = written(element);
      if (before?.text !== text) changed.push(text);
      shown.set(element.id, { element, text, picture: this.picture });
    }
    return changed;
  }

  private async draw(display: "front" | "back", elements: Element[]): Promise<void> {
    const shown = this.shown[display];
    const all = () => Array.from(shown.values(), ({ text }) => text);
    if (display === "front" && shown.size > 0 && !this.wiped.front) {
      await this.post(elements.filter((each) => each.display === display && !shown.has(each.id) && (each.z_index ?? 0) > 0 && (each.z_index ?? 0) < Z.info).map(unseen));
    }
    let changed = this.changes(display, elements);
    const removed: string[] = [];
    shown.forEach((each, id) => {
      if (each.picture !== this.picture) removed.push(id);
    });
    // A scene makes way for the next one right after that has come into sight: the two together are brighter than either.
    const old = removed.flatMap((id) => shown.get(id)?.element ?? []).filter(({ type }) => type === "animation");
    changed.splice(changed.findIndex((text) => text.includes('"type":"animation"')) + 1, 0, ...old.map(unseen));
    removed.forEach((id) => shown.delete(id));

    if (this.wiped[display]) changed = all();
    this.wiped[display] = false;
    await this.post(changed);
    // What is new comes first, so a scene that starts again never leaves a black gap.
    if (removed.length === 0) return;
    try {
      await del("display/draw", { application_name: APP, element_ids: removed });
    } catch {
      // Refused when they are gone already: the rest may be too.
      await this.post(all());
    }
  }

  private async post(elements: string[]): Promise<void> {
    if (elements.length > 0) await post("display/draw", `{"application_name":"${APP}","priority":50,"elements":[${elements.join(",")}]}`);
  }
}

function label(
  id: string,
  value: string,
  font: string,
  color: string,
  x: number,
  y: number,
  align: string,
  display: "front" | "back",
): Element {
  return { id, type: "text", text: value, font, color, x, y, align, display } as Element;
}

/** A filled shape on the front display; two colors run from the top down, or from left to right. */
function box(id: string, x: number, y: number, width: number, height: number, z: number, colors: string[], radius = 0, gradient = "gradient_v"): Element {
  return {
    id, type: "rectangle", x, y, width, height, radius, fill: colors.length > 1 ? gradient : "solid", fill_colors: colors, border_width: 0, z_index: z, display: "front",
  } as Element;
}

function main(): void {
  const screen = new Screen();
  let settings: Settings = { place: null, weather: null, snoozeMinutes: 9, clock: "24", progressBar: true, wakeLight: true, alarmLight: "flash" };
  let alarmSound = DEFAULT_SOUND;

  let mode: Mode = "set";
  let alarmMinutes = 0;
  // With no alarm time saved or dialled in, the start screen shows the current time and keeps up with it.
  let followsClock = false;
  let armedAt = 0;
  let ready = false;
  let target = 0;
  // The UTC offset the alarm's moment was worked out with; null for a snooze, which is a length of time and not a time of day.
  let targetOffset: number | null = null;
  let sun: SunPath | null = null;
  let place: Place | null = null;
  let weather: Weather | null = null;
  let weatherAt = 0;
  let weatherTriedAt = 0;
  let weatherBusy = false;
  // Why there is no weather, in words for the back display; null while there is, or before it is known.
  let trouble: string | null = null;
  let offline = false;
  // The bar moves the weather's scene by itself for a while. When that began, and which of two elements it is: the bar plays an animation again only for a new one.
  let sceneAt = 0;
  let sceneAgain = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let ringTimer: ReturnType<typeof setInterval> | null = null;
  let lastTurn = 0;
  let arming = false;
  let dial: Dial = "info";
  let knob: Knob = "brightness";
  let adjustTimer: ReturnType<typeof setTimeout> | null = null;
  // The background's strength, from 0 (black) to 100.
  let level = 0;
  let levelSaved = true;
  // The bar's brightness as far as it is known, what it still has to be set to, and what it was before the wheel changed it.
  let brightness: Brightness | null = null;
  let brightnessWanted: Brightness | null = null;
  let brightnessBusy = false;
  let brightnessBefore: Brightness | null = null;
  // The brightness chosen for while an alarm is on, or null while it still is the bar's.
  let brightnessOwn: Brightness | null = null;
  let brightnessSaved = true;
  // The alarm's own volume, the one the bar is set to as far as it is known, and what that was before the alarm changed it.
  let volume: number | null = null;
  let volumeNow: number | null = null;
  let volumeBefore: number | null = null;
  let volumeSaved = true;
  let soundSaved = true;
  // Requests about sound go one after another, so a sound never starts before its volume is set or after it was stopped.
  let audio: Promise<void> = Promise.resolve();
  let view: View = "time";
  let viewSaved = true;
  // The sunrise or sunset that lights the sky right now, and the minute it was looked for.
  let glow: SunEvent | null = null;
  let glowMinute = 0;
  // Steps of light left in the dots: all of them while they show, 0 when they are gone.
  let dotsLight = 0;
  let dotsTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  // Firmware 1.3 takes an app's picture away by itself on a short Back.
  let backClears = true;
  let soundCursor = 0;
  let soundPhase: SoundPhase = "title";
  let dialStep = 0;
  let dialTimer: ReturnType<typeof setInterval> | null = null;
  let previewing = false;
  let pulseBright = true;
  let pulseTimer: ReturnType<typeof setInterval> | null = null;
  let previewEnd: ReturnType<typeof setTimeout> | null = null;
  let autoplayTimer: ReturnType<typeof setTimeout> | null = null;
  let phaseTimer: ReturnType<typeof setTimeout> | null = null;
  // Whether the wheel has turned since the start screen came up: until then it asks for that.
  let turned = false;
  // How bright the light is, from 0 to 1, and when Start last turned it on.
  let lit = 0;
  let nightAt: number | null = null;
  // Start has put the light out while it was growing towards the alarm.
  let dawnOff = false;
  let strobeOn = false;
  // When the alarm was stopped, while the light is still on for that.
  let morningAt: number | null = null;
  let lightTimer: ReturnType<typeof setTimeout> | null = null;
  let lightBusy: Promise<void> | null = null;
  let lightFailed = false;
  // Something was pressed while a request was on its way: the next one does not wait.
  let lightSoon = false;

  /** Writing takes the bar a while, so it waits until the wheel has come to rest. */
  const saveChoices = () => {
    if (!levelSaved) localStorage.setItem(BACKGROUND_KEY, String(level));
    if (!brightnessSaved && brightnessOwn !== null) localStorage.setItem(BRIGHTNESS_KEY, String(brightnessOwn));
    if (!viewSaved) localStorage.setItem(VIEW_KEY, view);
    if (!volumeSaved && volume !== null) localStorage.setItem(VOLUME_KEY, String(volume));
    if (!soundSaved) localStorage.setItem(SOUND_KEY, alarmSound);
    levelSaved = true;
    brightnessSaved = true;
    viewSaved = true;
    volumeSaved = true;
    soundSaved = true;
  };

  // Making elements is what takes the app the longest: what still looks the same as last time is not made again.
  const kept = new Map<string, { key: string; elements: Element[] }>();
  /** The elements of one part of a screen, or of one view of it, made only when `key`, everything they depend on, is another than last time. */
  const once = (part: string, key: string, make: () => Element[]): Element[] => {
    const last = kept.get(part);
    if (last?.key === key) return last.elements;
    const elements = make();
    kept.set(part, { key, elements });
    return elements;
  };

  const stopTimers = () => {
    if (adjustTimer !== null) clearTimeout(adjustTimer);
    adjustTimer = null;
    dial = "info";
    knob = "brightness";
    saveChoices();
    stopPreview();
    if (timer !== null) clearTimeout(timer);
    if (ringTimer !== null) clearInterval(ringTimer);
    if (dotsTimer !== null) clearTimeout(dotsTimer);
    screen.move(null);
    timer = null;
    ringTimer = null;
    dotsTimer = null;
    dotsLight = 0;
  };

  const inTurn = (work: () => Promise<void>) => {
    audio = audio.then(work).catch(report);
  };

  /** Sets the bar to the alarm's own volume, and remembers what it was. */
  const useVolume = async (): Promise<void> => {
    if (volume === null) return;
    if (volumeBefore === null) {
      volumeNow = (await get<{ volume: number }>("audio/volume")).volume;
      if (volumeNow === volume) return;
      volumeBefore = volumeNow;
      // Kept over an app that is ended before it can put it back.
      localStorage.setItem(VOLUME_BEFORE_KEY, String(volumeBefore));
    }
    if (volumeNow === volume) return;
    // Silent: the bar would play a sound of its own at each change.
    await post(`audio/volume?volume=${volume}&silent=1`);
    volumeNow = volume;
  };

  /** The volume is the whole bar's: it goes back to what it was once the alarm is quiet. */
  const restoreVolume = () =>
    inTurn(async () => {
      if (volumeBefore === null) return;
      await post(`audio/volume?volume=${volumeBefore}&silent=1`);
      volumeNow = volumeBefore;
      volumeBefore = null;
      localStorage.removeItem(VOLUME_BEFORE_KEY);
    });

  const playSound = (id: string = alarmSound) =>
    inTurn(async () => {
      // An alarm at the wrong volume is better than none.
      await useVolume().catch(report);
      await post("audio/play", { application_name: APP, path: `sounds/${id}.snd` });
    });

  // Refused when nothing is playing (the sound may have ended already): nothing to report.
  const stopSound = () => inTurn(() => del("audio/play").catch(() => undefined));

  /* ---------- light ---------- */

  /** How bright the alarm has the light, from 0 to 1: growing before it, all the way while it rings and for a while after. */
  const dawnNow = (now: number): number => {
    if (settings.alarmLight === "off") return 0;
    if (mode === "ringing") return 1;
    if (mode === "day") {
      const passed = morningAt === null ? -1 : now - morningAt;
      return passed < 0 ? 0 : Math.min(1, Math.max(0, (MORNING_LIGHT_MS - passed) / MORNING_FADE_MS));
    }
    if (mode !== "armed" || !settings.wakeLight || dawnOff) return 0;
    return Math.min(1, Math.max(0, 1 - (target - now) / Math.max(1, Math.min(DAWN_MS, target - armedAt))));
  };

  /** The light Start has turned on, from 0 to 1. */
  const nightNow = (now: number): number => {
    const passed = nightAt === null || mode !== "armed" ? -1 : now - nightAt;
    return passed < 0 ? 0 : Math.min(1, Math.max(0, (NIGHT_LIGHT_MS - passed) / NIGHT_FADE_MS));
  };

  const lightWanted = () => Math.max(dawnNow(Date.now()), nightNow(Date.now()));

  /** The light's next color, and how long until the one after it. */
  const nextLight = (now: number): [string, number] => {
    if (mode === "ringing" && settings.alarmLight === "flash") {
      lit = 1;
      return [AMBER, FLASH_MS];
    }
    if (mode === "ringing" && settings.alarmLight === "strobe") {
      lit = 1;
      strobeOn = !strobeOn;
      return strobeOn ? [AMBER, STROBE_ON_MS] : ["#000000", STROBE_OFF_MS];
    }
    const night = nightNow(now);
    const wanted = Math.max(dawnNow(now), night);
    lit += Math.min(LIGHT_STEP, Math.max(-LIGHT_STEP, wanted - lit));
    // Squared, since the eye sees shares and not amounts.
    const light = lit * lit < LIGHT_FAINTEST ? 0 : lit * lit;
    return [mix("#000000", AMBER, light), lit !== wanted ? LIGHT_QUICK_STEP_MS : night === wanted && night < 1 ? LIGHT_FADE_STEP_MS : LIGHT_HOLD_MS];
  };

  const sendLight = (color: string) =>
    post("display/draw", `{"application_name":"${APP}","priority":50,"led_notification_color":"${color.slice(0, 7)}FF","elements":[${written(KEEP_ALIVE[0])}]}`);

  /** One request for the light, and the next one after it for as long as there is any. */
  const stepLight = async (): Promise<void> => {
    const now = Date.now();
    let [color, wait] = nextLight(now);
    try {
      await sendLight(color);
      lightFailed = false;
    } catch (err) {
      if (!lightFailed) report(err);
      lightFailed = true;
      wait = LIGHT_RETRY_MS;
      lit = 0;
    }
    lightBusy = null;
    if (stopped || (lit === 0 && lightWanted() === 0)) return;
    lightTimer = setTimeout(runLight, lightSoon && !lightFailed ? 0 : Math.max(10, wait - (Date.now() - now)));
    lightSoon = false;
  };

  const runLight = () => {
    lightTimer = null;
    lightBusy = stepLight();
  };

  /** Has the light follow what is wanted of it by now. `soon` does not wait for its next request, for when a button was pressed. */
  const updateLight = (soon: boolean) => {
    if (lightBusy !== null) {
      lightSoon ||= soon;
      return;
    }
    if ((lightTimer !== null && !soon) || (lit === 0 && lightWanted() === 0)) return;
    if (lightTimer !== null) clearTimeout(lightTimer);
    runLight();
  };

  /** Start turns the light on, or off when it is. While it still grows faintly towards the alarm, it counts as off. */
  const switchLight = () => {
    const now = Date.now();
    const on = lightWanted() >= 0.5;
    // Off is off until the alarm rings, but a light put out in the night still grows in the morning.
    dawnOff = on && dawnNow(now) > 0;
    nightAt = on ? null : now;
    updateLight(true);
  };

  /** Puts the light out at once, before the app ends. */
  const endLight = async (): Promise<void> => {
    if (lightTimer !== null) clearTimeout(lightTimer);
    lightTimer = null;
    if (lightBusy === null && lit === 0) return;
    await lightBusy;
    await sendLight("#000000").catch(report);
  };

  /* ---------- screens ---------- */

  /** Rows of the back display: a label on the left, a value on the right. */
  const backRows = (rows: Array<{ id: string; name: string; value: string; strong?: boolean }>): Element[] => {
    const gap = 14;
    const top = 29 - ((rows.length - 1) * gap) / 2;
    const elements: Element[] = [];
    rows.forEach((row, i) => {
      const y = Math.round(top + i * gap);
      elements.push(
        label(`b_${row.id}_l`, row.name, "small", GRAY_DIM, 6, y, "mid_left", "back"),
        label(`b_${row.id}`, row.value, row.strong ? "bold" : "normal", row.strong ? GRAY_BRIGHT : GRAY_DIM, 142, y, "mid_right", "back"),
      );
    });
    return elements;
  };

  /** Time left until `at`, rounded up to the minute: "4h29m" or "29m". */
  const timeLeft = (at: number, now: number): string => {
    const minutes = Math.max(1, Math.ceil((at - now) / MINUTE_MS));
    const h = Math.floor(minutes / 60);
    return h > 0 ? `${h}h${pad(minutes % 60)}m` : `${minutes}m`;
  };

  /** AM or PM as two small letters, one above the other, to the right of a large time. Nothing on a 24-hour clock. */
  const halfElements = (id: string, minutes: number, color: string, x: number, dy = 0): Element[] => {
    if (clock !== "12") return [];
    const [first, second] = halfOfDay(minutes).split("");
    return [
      label(`${id}_half1`, first, "tiny", color, x, 2 + dy, "top_left", "front"),
      label(`${id}_half2`, second, "tiny", color, x, 8 + dy, "top_left", "front"),
    ];
  };

  const setElements = (): Element[] => {
    const now = Date.now();
    if (followsClock) alarmMinutes = minutesAt(now);
    const left = timeLeft(nextOccurrence(alarmMinutes, now), now);
    // The dial turns several times a second: only what changes is made again.
    const still = once("set", `${alarmMinutes} ${left} ${turned}`, () => {
      const time = timeText(alarmMinutes);
      // AM and PM begin 3 pixels in and are 5 wide.
      const end = timeWidth(time) + (clock === "12" ? 8 : 1);
      // Late in the morning or evening, AM and PM leave no room for the second word.
      const asks = end < SET_WORDS_X ? ["SET", "ALARM"] : ["SET"];
      return [
        label("f_time", time, "extra_large", AMBER, 1, 8, "mid_left", "front"),
        ...halfElements("f_time", alarmMinutes, AMBER_DIM, 3 + timeWidth(time)),
        ...(turned
          ? [label("f_left_name", "RINGS IN", "tiny", AMBER_DIM, SCREEN_WIDTH, 1, "top_right", "front"), label("f_left", left, "small", AMBER, 71, 11, "mid_right", "front")]
          : asks.map((word, i) => label(`f_ask${i}`, word, "tiny", AMBER_DIM, 59, asks.length > 1 ? 2 + i * 6 : 5, "top_right", "front"))),
        ...(turned ? [] : [label("b_ask", "Turn the wheel to set it.", "small", GRAY_BRIGHT, 74, 10, "center", "back")]),
        label("b_time", fullTimeText(alarmMinutes), "extra_large", GRAY_BRIGHT, 74, 30, "center", "back"),
        label("b_left", `in ${left}`, "normal", GRAY_DIM, 74, 52, "center", "back"),
        label("b_hint", "Press: start. Hold: sounds.", "small", GRAY_DIM, 74, 70, "center", "back"),
      ];
    });
    return turned ? still : [...still, ...dialElements(60, 2, 12)];
  };

  /** A dial seen from above, its mark going round clockwise with a fainter one trailing: turn the wheel. */
  const dialElements = (left: number, top: number, size: number): Element[] => {
    const dot = (id: string, step: number, color: string, z: number) => {
      const angle = (step / DIAL_STEPS) * 2 * Math.PI - Math.PI / 2;
      const x = Math.round(left + size / 2 - 1 + (size / 2 - 3) * Math.cos(angle));
      const y = Math.round(top + size / 2 - 1 + (size / 2 - 3) * Math.sin(angle));
      return { id, type: "rectangle", x, y, width: 2, height: 2, fill: "solid", fill_colors: [color], border_width: 0, z_index: z, display: "front" } as Element;
    };
    return [
      ...once("dial", `${left} ${top} ${size}`, () => [
        {
          id: "f_dial", type: "rectangle", x: left, y: top, width: size, height: size, radius: size / 2, fill: "solid", fill_colors: ["#FF9A3C28"],
          border_width: 1, border_color: AMBER_DIM, z_index: 1, display: "front",
        } as Element,
      ]),
      dot("f_dial_trail", dialStep - 1, "#FF9A3C70", 2),
      dot("f_dial_mark", dialStep, WAKE, 3),
    ];
  };

  const soundElements = (): Element[] => {
    // Opens on a title, not on a sound: a sound's name on the screen always means it is heard.
    if (soundPhase === "title") {
      return [
        label("f_line1", "Choose your", "small", AMBER, 1, 3, "mid_left", "front"),
        label("f_line2", "sound", "small", AMBER, 1, 11, "mid_left", "front"),
        ...dialElements(57, 1, 14),
        label("b_line1", "Choose your sound", "bold", GRAY_BRIGHT, 74, 34, "center", "back"),
        label("b_line2", "Turn the wheel to listen.", "small", GRAY_DIM, 74, 54, "center", "back"),
      ];
    }
    const name = CUSTOM_SOUNDS[soundCursor];
    const saved = soundPhase === "saved";
    const position = saved ? "Saved" : `${soundCursor + 1}/${CUSTOM_SOUNDS.length}`;
    const title = name === alarmSound ? "YOUR ALARM SOUND" : "ALARM SOUND";
    // While it plays, the name pulses so it is clear the sound belongs to it.
    const bright = !previewing || pulseBright;
    return [
      label("f_sound", name, "bold", bright ? AMBER : AMBER_DIM, 1, 8, "mid_left", "front"),
      label("f_sound_pos", position, "small", saved ? WAKE_DIM : AMBER_DIM, 71, 8, "mid_right", "front"),
      label("b_sound_title", title, "small", GRAY_DIM, 74, 12, "center", "back"),
      label("b_sound_name", name, "extra_large", bright ? GRAY_BRIGHT : GRAY_DIM, 74, 38, "center", "back"),
      label("b_sound_pos", position, "small", GRAY_DIM, 74, 56, "center", "back"),
      label("b_sound_hint", saved ? "Saved." : "OK or Start: choose.", "small", GRAY_DIM, 74, 70, "center", "back"),
    ];
  };

  /** Dots of the progress line that are lit: each one takes an equal share of the wait, the last lights just before the alarm. */
  const litDots = (now: number): number => {
    const done = (now - armedAt) / Math.max(1, target - armedAt);
    return Math.min(SCREEN_WIDTH, Math.max(1, Math.floor(done * SCREEN_WIDTH) + 1));
  };

  /** Time until the progress line's next dot lights. */
  const untilNextDot = (now: number): number => {
    const dots = litDots(now);
    if (!settings.progressBar || dots >= SCREEN_WIDTH) return MAX_WAIT_MS;
    return Math.max(20, Math.ceil(armedAt + (dots / SCREEN_WIDTH) * (target - armedAt) - now));
  };

  /** A one pixel line along the bottom of the front display, growing from left to right as the alarm gets closer. */
  const progressBar = (now: number): Element[] => {
    if (!settings.progressBar) return [];
    const dots = litDots(now);
    // Always brightest at its end, also when that is all there is of it.
    return [box("f_fill", 0, 15, dots, 1, Z.fill, dots === 1 ? [AMBER] : ["#FF9A3C48", AMBER], 0, "gradient_h")];
  };

  /** The views there are to turn to, in order: the temperature only when it is known, the sun's only when it rises or sets before the alarm. */
  const viewsNow = (): View[] => {
    const views: View[] = ["time", "both"];
    if (weather !== null) views.push("degrees");
    if (sun !== null) views.push("sun");
    return views;
  };

  /** A view that is not there right now shows the alarm time instead. */
  const viewNow = (wanted: View): View => (viewsNow().includes(wanted) ? wanted : "both");

  /** The view on the screen: the chosen one, but the weather while the alarm rings and after it. */
  const pageNow = (): View => {
    if (mode === "day") return weather !== null ? "degrees" : "time";
    return mode === "ringing" && weather !== null ? "degrees" : viewNow(view);
  };

  /** The strength of the background: the chosen one, but all of it by day. */
  const levelNow = (): number => (mode === "day" ? 100 : level);

  /** The color of the time, without its alpha: from amber on black to cream over the full background, a little with every step. */
  const inkNow = (): string => mix(AMBER, WAKE, depthNow(Date.now())).slice(0, 7);

  /** A dot for each thing the wheel turns to, the current one lit, in the color of the time. */
  const dotRow = (id: string, x: number, y: number, count: number, current: number, light: number): Element[] =>
    Array.from({ length: count }, (_, i) => box(`${id}${i}`, x + i * 2, y, 1, 1, Z.value, [inkNow() + alphaHex((i === current ? 255 : 96) * light)]));

  /** The information's dots are in the top left corner, the ones of the quick settings in the top right. */
  const dotElements = (): Element[] => {
    if (dial === "info") return dotsLight === 0 ? [] : dotRow("f_dot", MARGIN, 0, viewsNow().length, viewsNow().indexOf(viewNow(view)), dotsLight / DOTS_FADE_STEPS);
    const knobs = knobsNow();
    return dial === "choose" ? dotRow("f_knob", SCREEN_WIDTH - MARGIN + 1 - 2 * knobs.length, 0, knobs.length, knobs.indexOf(knob), 1) : [];
  };

  const dotsNow = () => once("dots", `${inkNow()} ${dial} ${knob} ${knobsNow().length} ${dotsLight} ${viewNow(view)} ${viewsNow().length}`, dotElements);

  /** How far the sunrise or sunset is that is going on right now: from -1 as its glow begins, 0 at its moment, to 1 as it ends. Null when there is none, or no background. */
  const glowing = (now: number): number | null => {
    const at = glow === null || levelNow() === 0 ? null : (now - glow.at) / GLOW_MS;
    return at !== null && at > -1 && at < 1 ? at : null;
  };

  /** The weather, as strong as the wheel has set it. A sunrise or sunset has its own sky, and only the clouds, rain and snow in front of it. */
  const weatherElements = (page: View, front: boolean): Element[] => {
    const level = levelNow();
    if (weather === null || level === 0) return [];
    const path = sceneFile(weather, front ? "front" : page === "time" ? "mid" : "left");
    if (path === null) return [];
    return once("weather", `${path} ${level} ${sceneAgain}`, () => [
      {
        id: sceneAgain ? "f_weather2" : "f_weather1", type: "animation", path, x: 0, y: 0, opacity: Math.max(1, Math.round(100 * lightOf(level))),
        z_index: front ? Z.front : Z.weather, display: "front",
      } as Element,
    ]);
  };

  /** The sky while the sun rises or sets, `at` from -1 to 1. It comes up out of the dark and goes back to it. */
  const skyElements = (at: number): Element[] => {
    if (glow === null) return [];
    const { kind } = glow;
    const level = levelNow();
    // In steps: the eye sees no smaller ones.
    const step = Math.round(at * 20) / 20;
    return once("sky", `${kind} ${step} ${level}`, () => {
      const look = SUN_LOOKS[kind];
      const light = Math.min(1, (1 - Math.abs(step)) * 2) * lightOf(level);
      const sky = (color: string, [first, second]: number[]) => color + alphaHex((first + (second - first) * Math.max(0, step)) * light);
      return [
        box("f_ground", 0, HORIZON_Y + 1, SCREEN_WIDTH, 15 - HORIZON_Y, Z.ground, ["#000000FF"]),
        box("f_sky", 0, 0, SCREEN_WIDTH, HORIZON_Y, Z.sky, [sky(look.skyTop, look.topAlpha), sky(look.skyBottom, look.bottomAlpha)]),
        box("f_horizon", 0, HORIZON_Y, SCREEN_WIDTH, 1, Z.horizon, [look.horizon + alphaHex(255 * light)]),
      ];
    });
  };

  /** The sun itself, which moves along when the time does. */
  const sunElement = (at: number, page: View): Element[] => {
    if (glow === null) return [];
    const { start, moment, end, sun: color } = SUN_LOOKS[glow.kind];
    const row = Math.round(at < 0 ? moment + (start - moment) * -at : moment + (end - moment) * at);
    return [box("f_sun", page === "time" ? SUN_X.mid : SUN_X.left, row - (SUN_SIZE - 1) / 2, SUN_SIZE, SUN_SIZE, Z.sun, [color + alphaHex((255 * levelNow()) / 100)], (SUN_SIZE + 1) / 2)];
  };

  /** Information over a background of this strength: with a thin dark outline, so it reads on every one of them. */
  const overBackground = (elements: Element[], depth: number, sky: boolean): Element[] => {
    const alpha = Math.round((sky ? SKY_OUTLINE_ALPHA : OUTLINE_ALPHA) * Math.min(1, lightOf(100 * depth) / FULL_OUTLINE));
    if (alpha === 0) return elements;
    const all = [...elements];
    const dark = `#000000${alphaHex(alpha)}`;
    for (const el of elements) {
      if (el.type !== "text") continue;
      OUTLINE.forEach(([dx, dy], i) => {
        all.push({ ...el, id: `${el.id}_o${i}`, color: dark, x: (el.x ?? 0) + dx, y: (el.y ?? 0) + dy, z_index: Z.outline } as Element);
      });
    }
    return all;
  };

  /** What stands next to the time in a view: a small name with the value below it, in a color of its own, so the time stays the first thing one sees. */
  const besideElements = (page: View): Element[] => {
    const right = SCREEN_WIDTH;
    // Above the strip there is only room for the value.
    const named = dial === "info";
    const y = named ? 10 : 8;
    const name = (id: string, text: string, color: string) => (named ? [label(`f_${id}_name`, text, "tiny", color, right, 0, "top_right", "front")] : []);
    if (page === "both") {
      const minutes = minutesAt(target);
      // Only the alarm has its AM or PM here: the time now needs none.
      const half = clock === "12" ? [label("f_alarm_half", halfOfDay(minutes), "tiny", ALARM_INK, right, y + 1, "mid_right", "front")] : [];
      return [label("f_alarm", timeText(minutes), "condensed", ALARM_INK, right - (clock === "12" ? HALF_WIDTH : 0), y, "mid_right", "front"), ...half, ...name("alarm", "ALARM", ALARM_INK)];
    }
    if (page === "degrees" && weather !== null) {
      return [
        label("f_degrees", String(weather.degrees), "condensed", WEATHER_INK, right - 10, y, "mid_right", "front"),
        // The degree sign is drawn: the fonts have none.
        { id: "f_degree", type: "rectangle", x: right - 10, y: y - 4, width: 3, height: 3, fill: "none", border_width: 1, border_color: WEATHER_INK, display: "front" } as Element,
        label("f_unit", weather.unit, "condensed", WEATHER_INK, right, y, "mid_right", "front"),
        ...name("weather", WEATHER_WORDS[weather.kind], WEATHER_INK),
      ];
    }
    if (page === "sun" && sun !== null) {
      const ink = `${SUN_LOOKS[sun.event.kind].ink}FF`;
      return [label("f_sun_time", timeText(minutesAt(sun.event.at)), "condensed", ink, right, y, "mid_right", "front"), ...name("sun", sun.event.kind.toUpperCase(), ink)];
    }
    return [];
  };

  const timePart = (page: View) => (page === "time" ? "time" : "time left");

  /** Everything that moves when the wheel or OK goes from one thing to the next, each in its place: the information, the sun behind it, the strip. */
  const pieces = (now: number, bright: boolean): Element[] => {
    const page = pageNow();
    const at = glowing(now);
    const time = timeText(minutesAt(now));
    const lift = dial === "info" ? 0 : LIFT;
    const placed = (elements: Element[]) => elements.map((el) => ({ ...el, y: (el.y ?? 0) - lift, z_index: Z.info }) as Element);
    // Apart from each other: only the time changes every minute.
    const info = [
      ...once(timePart(page), `${time} ${depthNow(now)} ${bright} ${lift}`, () => {
        const color = inkNow() + alphaHex(bright ? 255 : 160);
        return placed([label("f_time", time, "extra_large", color, page === "time" ? Math.round((SCREEN_WIDTH - timeWidth(time)) / 2) : MARGIN, 8, "mid_left", "front")]);
      }),
      ...once(`beside ${page}`, `${target} ${offsetMs} ${lift} ${weather?.kind} ${weather?.degrees} ${sun?.event.at}`, () => placed(besideElements(page))),
    ];
    return [...(at === null ? [] : sunElement(at, page)), ...info, ...(dial === "info" ? [] : stripElements())];
  };

  /** How strong the background is behind the information, from 0 to 1. */
  const depthNow = (now: number): number => (weather !== null || glowing(now) !== null ? levelNow() / 100 : 0);

  /** The information over its background. */
  const clockElements = (now: number, bright: boolean): Element[] => {
    const at = glowing(now);
    const moving = screen.moving();
    // A scene takes the bar a moment to open, so while something moves the old one stays.
    const scene = moving === null ? weatherElements(pageNow(), at !== null) : (kept.get("weather")?.elements ?? []);
    const sky = at === null ? [] : skyElements(at);
    if (moving !== null) return [...scene, ...sky, ...moving];
    const page = pageNow();
    const still = pieces(now, bright).filter(({ z_index }) => z_index !== Z.info);
    const outlined = [timePart(page), `beside ${page}`].flatMap((part) => {
      const { key, elements } = kept.get(part) ?? { key: "", elements: [] };
      return once(`outline ${part}`, `${key} ${depthNow(now)} ${at !== null}`, () => overBackground(elements, depthNow(now), at !== null));
    });
    return [...scene, ...sky, ...still, ...outlined];
  };

  /** How loud the alarm will be. */
  const loudness = () => volume ?? volumeNow;

  const knobValue = (): string => {
    if (knob === "background") return level === 0 ? "OFF" : `${level}%`;
    if (knob === "sound") return alarmSound.toUpperCase();
    if (knob === "volume") return loudness() === null ? "" : loudness() === 0 ? "OFF" : `${loudness()}%`;
    return brightness === null ? "" : brightness === "auto" ? "AUTO" : `${brightness}%`;
  };

  /** One of the quick settings, small along the bottom: its name and value, and while the wheel changes it a bar behind them. */
  const stripElements = (): Element[] =>
    once("strip", `${dial} ${knob} ${knobValue()} ${previewing}`, () => {
      const middle = STRIP_Y + STRIP_HEIGHT / 2;
      const text = (id: string, value: string, color: string, x: number, align: string) =>
        ({ ...label(`f_${knob}_${id}`, value, "tiny", color, x, middle, align, "front"), z_index: Z.value }) as Element;
      const elements = [box("f_strip", 0, STRIP_Y, SCREEN_WIDTH, STRIP_HEIGHT, Z.strip, ["#000000C0"])];
      if (dial === "choose") {
        elements.push(text("name", knob.toUpperCase(), WAKE, 1, "mid_left"));
        if (knobValue() !== "") elements.push(text("value", knobValue(), AMBER, SCREEN_WIDTH, "mid_right"));
        return elements;
      }
      const auto = knob === "brightness" && brightness === "auto";
      const from = knob === "brightness" ? AUTO_WIDTH + 1 : 0;
      const room = SCREEN_WIDTH - from;
      const filled = knob === "background" ? level : knob === "volume" ? (loudness() ?? 0) : knob === "sound" ? 100 : typeof brightness === "number" ? brightness : 0;
      elements.push(box("f_bar", from, STRIP_Y, room, STRIP_HEIGHT, Z.track, ["#FF9A3C30"]), text("name", knob.toUpperCase(), auto ? WAKE_DIM : WAKE, from + 1, "mid_left"));
      if (filled > 0) elements.push(box("f_bar_fill", from, STRIP_Y, Math.max(1, Math.round((room * filled) / 100)), STRIP_HEIGHT, Z.fill, ["#B0601CFF"]));
      if (knob !== "brightness") elements.push(text("value", knobValue(), WAKE, SCREEN_WIDTH, "mid_right"));
      else elements.push(box("f_auto", 0, STRIP_Y, AUTO_WIDTH, STRIP_HEIGHT, Z.fill, [auto ? AMBER : "#FF9A3C30"]), text("auto", "AUTO", auto ? "#000000FF" : AMBER_DIM, 1, "mid_left"));
      if (knob === "sound" || knob === "volume") {
        // In the middle between the last pixel of the name and the first of the value.
        const x = Math.round((tinyWidth(knob.toUpperCase()) + SCREEN_WIDTH - tinyWidth(knobValue()) - WAVE_WIDTH) / 2);
        // The bar itself moves the wave, for as long as the sound is heard.
        if (previewing) elements.push({ id: "f_wave", type: "animation", path: "animations/wave.anim", x, y: STRIP_Y, opacity: 100, z_index: Z.value, display: "front" } as Element);
        else elements.push(box("f_flat", x, STRIP_Y + 2, WAVE_WIDTH, 1, Z.value, [WAKE]));
      }
      return elements;
    });

  /** The back display while the wheel is on the quick settings. */
  const knobBack = (): Element[] => {
    const change = dial === "change";
    const name = { brightness: "Brightness", volume: "Alarm volume", sound: "Alarm sound", background: "Background" }[knob];
    const place = `${soundIndex(alarmSound) + 1}/${CUSTOM_SOUNDS.length}`;
    const how = { brightness: brightness === "auto" ? "The bar adjusts by itself." : "Below 5% comes Auto.", volume: "Turn, then listen.", sound: `${place}. Turn, then listen.`, background: "Turn to fade it in or out." };
    return [
      label("b_a_name", name.toUpperCase(), "small", GRAY_DIM, 74, 10, "center", "back"),
      label("b_a_value", knobValue() || "...", "bold", GRAY_BRIGHT, 74, 30, "center", "back"),
      label("b_a_what", change ? how[knob] : "Turn: next setting.", "small", GRAY_BRIGHT, 74, 50, "center", "back"),
      label("b_a_next", change ? "OK or Back: done." : "OK: change it. Back: done.", "small", GRAY_DIM, 74, 70, "center", "back"),
    ];
  };

  /** The quick settings there are to turn to: the background only while something is behind the information, the weather or a sunrise or sunset. */
  const knobsNow = (): Knob[] => {
    const knobs: Knob[] = ["brightness", "volume", "sound"];
    const sky = glow !== null && Math.abs(Date.now() - glow.at) < GLOW_MS;
    // It does not go away under the wheel, should the weather do so just then.
    if (weather !== null || sky || (dial !== "info" && knob === "background")) knobs.push("background");
    return knobs;
  };

  const armedElements = (): Element[] => {
    const now = Date.now();
    const elements = clockElements(now, true);
    // The strip is where the progress line is otherwise.
    if (dial === "info") elements.push(...once("progress", String(litDots(now)), () => progressBar(now)));
    elements.push(...dotsNow());
    if (dial !== "info") return [...elements, ...once("back", `${dial} ${knob} ${knobValue()}`, knobBack)];
    const key = `${viewNow(view)} ${minutesAt(now)} ${timeLeft(target, now)} ${target} ${offsetMs} ${sun?.event.at} ${weather?.kind} ${weather?.degrees} ${level > 0} ${trouble}`;
    return [...elements, ...once(`back ${viewNow(view)}`, key, () => armedBack(now))];
  };

  const armedBack = (now: number): Element[] => {
    const elements: Element[] = [];
    const degrees = viewNow(view) === "degrees";
    if (degrees && weather !== null) {
      elements.push(
        label("b_w_place", place?.name ?? "", "global", GRAY_DIM, 74, 9, "center", "back"),
        label("b_w_now", `${weather.degrees}${weather.unit}, ${WEATHER_NAMES[weather.kind].toLowerCase()}`, "bold", GRAY_BRIGHT, 74, 26, "center", "back"),
        label("b_w_alarm", `Alarm ${fullTimeText(minutesAt(target))}, in ${timeLeft(target, now)}`, "small", GRAY_BRIGHT, 74, 44, "center", "back"),
      );
    } else {
      const rows = [
        { id: "now", name: "NOW", value: fullTimeText(minutesAt(now)) },
        { id: "alarm", name: "ALARM", value: fullTimeText(minutesAt(target)), strong: true },
        { id: "left", name: "LEFT", value: timeLeft(target, now) },
      ];
      if (sun !== null) rows.push({ id: "sun", name: sun.event.kind === "sunrise" ? "SUNRISE" : "SUNSET", value: fullTimeText(minutesAt(sun.event.at)) });
      elements.push(...backRows(rows));
    }
    // Open-Meteo asks for its name next to its data, and the scene behind the information is that too.
    if (weather !== null && (degrees || level > 0)) elements.push(label("b_credit", "Weather: Open-Meteo.com", "small", GRAY_DIM, 74, 62, "center", "back"));
    else if (weather === null && trouble !== null) elements.push(label("b_credit", trouble, "small", GRAY_DIM, 74, 62, "center", "back"));
    elements.push(label("b_hint", "OK: settings. Start: light.", "small", GRAY_DIM, 74, 74, "center", "back"));
    return elements;
  };

  const ringingElements = (bright: boolean): Element[] => {
    const now = Date.now();
    return [
      ...clockElements(now, bright),
      label("b_time", fullTimeText(minutesAt(now)), "extra_large", bright ? GRAY_BRIGHT : GRAY_DIM, 74, 34, "center", "back"),
      label("b_hint", "OK: snooze. Start: stop.", "small", GRAY_DIM, 74, 62, "center", "back"),
      ...(weather !== null ? [label("b_credit", "Weather: Open-Meteo.com", "small", GRAY_DIM, 74, 74, "center", "back")] : []),
    ];
  };

  /** The rest of the day after an alarm: the time and the temperature over the weather. */
  const dayElements = (): Element[] => {
    const now = Date.now();
    const time = fullTimeText(minutesAt(now));
    const hint = dawnNow(now) > 0 ? "Start: light off. Back: set alarm." : "Start: set alarm.";
    const back = once("back day", `${time} ${weather?.kind} ${weather?.degrees} ${trouble} ${hint}`, () => [
      label("b_time", time, "extra_large", GRAY_BRIGHT, 74, 22, "center", "back"),
      ...(weather !== null
        ? [
            label("b_w_now", `${weather.degrees}${weather.unit}, ${WEATHER_NAMES[weather.kind].toLowerCase()}`, "normal", GRAY_BRIGHT, 74, 42, "center", "back"),
            label("b_credit", "Weather: Open-Meteo.com", "small", GRAY_DIM, 74, 58, "center", "back"),
          ]
        : trouble !== null
          ? [label("b_credit", trouble, "small", GRAY_DIM, 74, 58, "center", "back")]
          : []),
      label("b_hint", hint, "small", GRAY_DIM, 74, 72, "center", "back"),
    ]);
    return [...clockElements(now, true), ...back];
  };

  /* ---------- state changes ---------- */

  /** Sets the bar's brightness, one request at a time: of a quick turn only the latest value is sent. */
  const setBrightness = (value: Brightness) => {
    brightness = value;
    brightnessWanted = value;
    if (brightnessBusy) return;
    brightnessBusy = true;
    void (async () => {
      try {
        while (brightnessWanted !== null) {
          const next = brightnessWanted;
          brightnessWanted = null;
          await post(`display/brightness?value=${next}`);
        }
      } catch (err) {
        report(err);
      } finally {
        brightnessBusy = false;
      }
    })();
  };

  /** The brightness is the whole bar's: it goes back to what it was once the alarm is off. */
  const restoreBrightness = () => {
    if (brightnessBefore === null) return;
    setBrightness(brightnessBefore);
    brightnessBefore = null;
    localStorage.removeItem(BRIGHTNESS_BEFORE_KEY);
  };

  /** Sets the bar to the brightness chosen for the alarm, and remembers what it was. */
  const useBrightness = async (): Promise<void> => {
    if (brightnessOwn === null || brightnessBefore !== null) return;
    // While it is still being put back, the bar would answer with the old one.
    const now = brightnessBusy && brightness !== null ? brightness : readBrightness((await get<{ value: unknown }>("display/brightness")).value);
    if (stopped || (mode !== "armed" && mode !== "ringing") || brightnessBefore !== null) return;
    brightness = now;
    if (now === brightnessOwn) return;
    brightnessBefore = now;
    // Kept over an app that is ended before it can put it back.
    localStorage.setItem(BRIGHTNESS_BEFORE_KEY, String(now));
    setBrightness(brightnessOwn);
  };

  /** One step brighter or darker, with Auto below the darkest. */
  const turnBrightness = (delta: number) => {
    if (brightness === null) return;
    const now = brightness;
    let next: Brightness = now;
    if (now === "auto") next = delta > 0 ? BRIGHTNESS_STEPS[0] : "auto";
    else if (delta > 0) next = BRIGHTNESS_STEPS.find((step) => step > now) ?? now;
    else next = BRIGHTNESS_STEPS.filter((step) => step < now).pop() ?? "auto";
    if (next === now) return;
    if (brightnessBefore === null) {
      brightnessBefore = now;
      // Kept over an app that is ended before it can put it back.
      localStorage.setItem(BRIGHTNESS_BEFORE_KEY, String(now));
    }
    brightnessOwn = next;
    brightnessSaved = false;
    setBrightness(next);
  };

  const enterSet = () => {
    stopTimers();
    restoreBrightness();
    restoreVolume();
    mode = "set";
    sun = null;
    updateLight(true);
    askForTurn();
    scheduleSetRefresh();
  };

  /** Ends whatever the Sounds screen has going: the turning dial, a sound, or one about to play. */
  const stopPreview = () => {
    if (dialTimer !== null) clearInterval(dialTimer);
    dialTimer = null;
    if (pulseTimer !== null) clearInterval(pulseTimer);
    if (previewEnd !== null) clearTimeout(previewEnd);
    if (autoplayTimer !== null) clearTimeout(autoplayTimer);
    pulseTimer = null;
    previewEnd = null;
    autoplayTimer = null;
    if (previewing) stopSound();
    previewing = false;
    pulseBright = true;
  };

  const startPreview = () => {
    stopPreview();
    const id = CUSTOM_SOUNDS[soundCursor];
    soundPhase = "browse";
    previewing = true;
    pulseBright = false;
    playSound(id);
    pulseTimer = setInterval(() => {
      pulseBright = !pulseBright;
      screen.show(soundElements);
    }, PULSE_MS);
    previewEnd = setTimeout(() => {
      previewEnd = null;
      // The sound has finished by itself: nothing left to stop.
      previewing = false;
      stopPreview();
      screen.show(soundElements);
    }, (SOUND_SECONDS[id] ?? 5) * 1000 + 200);
    screen.show(soundElements);
  };

  const clearPhaseTimer = () => {
    if (phaseTimer !== null) clearTimeout(phaseTimer);
    phaseTimer = null;
  };

  /** Turns the dial of a title until something stops it. */
  const startDial = (elements: () => Element[]) => {
    dialStep = 0;
    dialTimer = setInterval(() => {
      dialStep += 1;
      screen.show(elements);
      if (dialStep >= DIAL_MAX_STEPS) stopPreview();
    }, DIAL_STEP_MS);
    screen.show(elements);
  };

  /** The start screen as it opens: next to the time, a turning dial says how to set it. */
  const askForTurn = () => {
    stopPreview();
    turned = false;
    startDial(setElements);
  };

  /** Shows the sound under the cursor and plays it once the wheel has come to rest. */
  const browseSound = () => {
    stopPreview();
    soundPhase = "browse";
    autoplayTimer = setTimeout(startPreview, AUTOPLAY_MS);
    screen.show(soundElements);
  };

  /** Where the alarm sound is heard and chosen: the bar's own settings screen cannot play audio. */
  const enterSound = () => {
    stopTimers();
    mode = "sound";
    soundCursor = Math.max(0, soundIndex(alarmSound));
    // Silent until the wheel turns: a sound right after holding OK would come as a surprise. The first turn plays the current one.
    soundPhase = "title";
    startDial(soundElements);
  };

  const leaveSound = () => {
    stopPreview();
    clearPhaseTimer();
    enterSet();
  };

  /** Keeps the sound under the cursor as the alarm and says so for a moment. */
  const chooseSound = () => {
    stopPreview();
    const id = CUSTOM_SOUNDS[soundCursor];
    if (id !== alarmSound) {
      alarmSound = id;
      localStorage.setItem(SOUND_KEY, id);
    }
    soundPhase = "saved";
    phaseTimer = setTimeout(leaveSound, SAVED_MS);
    screen.show(soundElements);
  };

  /** Reads the clock's offset again when it is due. Checks can be a fraction of a second apart, so a failed read waits before it is tried again. */
  const refreshOffset = () => {
    const now = Date.now();
    const slot = (ms: number) => Math.floor(ms / OFFSET_SLOT_MS);
    if (slot(now) !== slot(offsetLoadedAt) && Math.abs(now - offsetTriedAt) > MAX_WAIT_MS) void loadOffset().then(followClock);
  };

  /** An alarm is a time of day: when the clocks change, or the bar's time zone, its moment moves along. */
  const followClock = () => {
    if (mode === "set") screen.show(setElements);
    if (mode === "day") screen.show(dayElements);
    if (mode !== "armed" || targetOffset === offsetMs) return;
    if (targetOffset === null) {
      screen.show(armedElements);
      return;
    }
    const now = Date.now();
    target -= offsetMs - targetOffset;
    targetOffset = offsetMs;
    // An alarm in the hour that was skipped rings right away; one that is long past, as after a change of time zone, the next time.
    if (now - target > 2 * 60 * MINUTE_MS) target = nextOccurrence(minutesAt(target), now);
    sun = sunPath(sun === null || now >= sun.gone ? now : sun.from);
    showArmed();
    if (timer !== null) clearTimeout(timer);
    scheduleCheck();
  };

  /** The time left changes on the minute even while nobody turns the wheel. */
  const scheduleSetRefresh = () => {
    timer = setTimeout(() => {
      timer = null;
      if (mode !== "set") return;
      refreshOffset();
      screen.show(setElements);
      scheduleSetRefresh();
    }, MINUTE_MS - (Date.now() % MINUTE_MS) + 20);
  };

  /** The first sunrise or sunset between `from` and the alarm; needs to know where the bar is. */
  const findSun = (from: number): SunEvent | null =>
    place !== null ? sunEventBetween(from, target, place.lat, place.lon) : null;

  /** The path of the first sunrise or sunset between `from` and the alarm, or null when there is none. */
  const sunPath = (from: number): SunPath | null => {
    const event = findSun(from);
    if (event === null) return null;
    const next = findSun(event.at);
    const gone = Math.min(event.at + GLOW_MS, target, next === null ? target : (event.at + next.at) / 2);
    return { event, from, gone, last: next === null };
  };

  /** Has the weather's scene move again, unless it still does: the wheel was turned to it. */
  const playScene = () => {
    if (Math.abs(Date.now() - sceneAt) < SCENE_MS) return;
    sceneAt = Date.now();
    sceneAgain = !sceneAgain;
  };

  /**
   * Goes from one thing on the armed screen to the next: what is on both moves to its new place, what is new comes in from `enter`
   * away, and what is gone leaves by `leave`. Turned again halfway, it goes on from where things are.
   */
  const glideTo = (change: () => void, enter: [number, number], leave: [number, number]) => {
    const now = Date.now();
    const was = dial;
    const before = new Map((screen.moving() ?? pieces(now, true)).map((el) => [el.id, el] as [string, Element]));
    change();
    // When the quick settings come up from below, the small names above the values make room upwards.
    const opposite = ({ z_index }: Element) => z_index === Z.info && was !== dial;
    const things: Array<{ element: Element; x: number; y: number; dx: number; dy: number; out: boolean; text: [string, string] }> = [];
    const add = (element: Element, dx: number, dy: number, out: boolean) => {
      // What stays where it is needs no steps.
      if (dx === 0 && dy === 0) return;
      things.push({ element, x: element.x ?? 0, y: element.y ?? 0, dx, dy, out, text: halvesOf(element) });
    };
    pieces(now, true).forEach((element) => {
      const old = before.get(element.id);
      before.delete(element.id);
      if (old) add(element, (old.x ?? 0) - (element.x ?? 0), (old.y ?? 0) - (element.y ?? 0), false);
      else add(element, enter[0], opposite(element) ? -enter[1] : enter[1], false);
    });
    before.forEach((element) => add(element, leave[0], opposite(element) ? -leave[1] : leave[1], true));
    // The bar moves them one by one, so what is in front goes first and nothing runs over it.
    things.sort((a, b) => Number(b.out) - Number(a.out) || (enter[1] < 0 ? b.y - a.y : a.y - b.y));
    const places = (p: number) => {
      const done = easeOut(p);
      return things.map(({ x, y, dx, dy, out }) => [x + Math.round(dx * (out ? done : 1 - done)), y + Math.round(dy * (out ? done : 1 - done))]);
    };
    const ids = things.map(({ element }) => element.id);
    if (ids.length === 0) {
      screen.show(armedElements);
      return;
    }
    screen.move({
      ms: GLIDE_MS,
      since: null,
      make: armedElements,
      step: (p) => places(p).map(([x, y], i) => `${things[i].text[0]}"x":${x},"y":${y}${things[i].text[1]}`).join(),
      ids,
      at: (p) => {
        const now = places(p);
        return [...pieces(Date.now(), true).filter(({ id }) => !ids.includes(id)), ...things.map(({ element }, i) => moved(element, now[i][0], now[i][1]))];
      },
      // Things on the move go without their outline: the fewer there are, the smoother it is.
      gone: ["f_wave", ...ids.flatMap((id) => OUTLINE.map((_, i) => `${id}_o${i}`))],
      added: dotsNow,
      arrived: things.filter(({ out }) => !out).map(({ element }) => element),
    });
  };

  /** Back to the information once the wheel has rested on the quick settings for a while. */
  const waitForTurn = () => {
    if (adjustTimer !== null) clearTimeout(adjustTimer);
    adjustTimer = dial === "info" ? null : setTimeout(() => setDial("info"), dial === "change" && (knob === "volume" || knob === "sound") ? LISTEN_MS : ADJUST_MS);
  };

  /** Gives the wheel something else to do: the information, the choice of what to set, or the setting itself. */
  const setDial = (next: Dial) => {
    if (dotsTimer !== null) clearTimeout(dotsTimer);
    dotsTimer = null;
    dotsLight = 0;
    saveChoices();
    stopPreview();
    restoreVolume();
    const was = dial;
    if (was !== next && (was === "info" || next === "info")) {
      // The strip comes up from below, and goes back there.
      glideTo(() => {
        dial = next;
        if (was === "info") knob = "brightness";
      }, [0, STRIP_HEIGHT], [0, STRIP_HEIGHT]);
    } else {
      dial = next;
      screen.move(null);
      screen.show(armedElements);
    }
    waitForTurn();
    if (next === "change" && knob === "background") playScene();
    if (was === "info" && volume === null) {
      void get<{ volume: number }>("audio/volume")
        .then((answer) => {
          volumeNow = answer.volume;
          if (mode === "armed" && dial !== "info") screen.show(armedElements);
        })
        .catch(report);
    }
    if (was === "info" && brightnessBefore === null) {
      brightness = null;
      void get<{ value: unknown }>("display/brightness")
        .then(({ value }) => {
          brightness ??= readBrightness(value);
          if (mode === "armed" && dial !== "info") screen.show(armedElements);
        })
        .catch(report);
    }
  };

  /** Plays the alarm once the wheel has come to rest, as loud as it will be. */
  const hearAlarm = () => {
    stopPreview();
    autoplayTimer = setTimeout(() => {
      autoplayTimer = null;
      previewing = true;
      playSound();
      showArmed();
      previewEnd = setTimeout(() => {
        previewEnd = null;
        previewing = false;
        showArmed();
      }, (SOUND_SECONDS[alarmSound] ?? 5) * 1000 + 200);
    }, AUTOPLAY_MS);
  };

  /** A turn of the wheel on the quick settings: to the next or the one before, or up and down in the one it changes. */
  const turnDial = (delta: number, spin: boolean) => {
    waitForTurn();
    if (dial === "choose") {
      const knobs = knobsNow();
      const side = delta > 0 ? SCREEN_WIDTH : -SCREEN_WIDTH;
      if (!spin && knobs.length > 1) glideTo(() => void (knob = knobs[(knobs.indexOf(knob) + (delta > 0 ? 1 : -1) + knobs.length) % knobs.length]), [side, 0], [-side, 0]);
      return;
    }
    if (knob === "background") {
      const next = Math.min(100, Math.max(0, level + (delta > 0 ? LEVEL_STEP : -LEVEL_STEP)));
      if (next !== level) levelSaved = false;
      level = next;
    } else if (knob === "volume") {
      const now = loudness();
      if (now === null) return;
      volume = delta > 0 ? Math.min(100, (Math.floor(now / VOLUME_STEP) + 1) * VOLUME_STEP) : Math.max(VOLUME_STEP, (Math.ceil(now / VOLUME_STEP) - 1) * VOLUME_STEP);
      volumeSaved = false;
      hearAlarm();
    } else if (knob === "sound") {
      alarmSound = CUSTOM_SOUNDS[(soundIndex(alarmSound) + (delta > 0 ? 1 : -1) + CUSTOM_SOUNDS.length) % CUSTOM_SOUNDS.length];
      soundSaved = false;
      hearAlarm();
    } else {
      turnBrightness(delta);
    }
    screen.show(armedElements);
  };

  /** Draws the armed screen, or the one after the alarm, when something it shows has changed. */
  const showArmed = () => {
    if (mode === "armed") screen.show(armedElements);
    if (mode === "day") screen.show(dayElements);
  };

  /** Looks for a sunrise or sunset that is going on right now, whatever the alarm: once a minute, since it takes the bar a moment. */
  const findGlow = () => {
    const now = Date.now();
    const minute = Math.floor(now / MINUTE_MS);
    if (place === null || minute === glowMinute) return;
    glowMinute = minute;
    glow = sunEventBetween(now - GLOW_MS, now + GLOW_MS, place.lat, place.lon);
  };

  /** Finds out where the bar is and what the weather is there, when either is missing or getting old. */
  const refreshWeather = () => {
    const now = Date.now();
    if (weather !== null && Math.abs(now - weatherAt) > WEATHER_STALE_MS) {
      weather = null;
      showArmed();
    }
    const wanted = place === null || (settings.weather !== null && (weather === null || Math.abs(now - weatherAt) > WEATHER_REFRESH_MS));
    if (!wanted || weatherBusy || Math.abs(now - weatherTriedAt) < (offline ? OFFLINE_RETRY_MS : WEATHER_RETRY_MS)) return;
    weatherBusy = true;
    weatherTriedAt = now;
    void (async () => {
      try {
        if (place === null) {
          place = settings.place ?? (await zonePlace());
          if (stopped) return;
          if (place === null) {
            trouble = settings.weather === null ? null : "No weather: no location set";
            return;
          }
          findGlow();
          if (mode === "armed" && sun === null) sun = sunPath(armedAt);
          showArmed();
        }
        if (settings.weather === null) return;
        const next = await loadWeather(place, settings.weather);
        if (stopped) return;
        const changed = weather === null || weather.kind !== next.kind || weather.night !== next.night;
        weather = next;
        weatherAt = Date.now();
        trouble = null;
        offline = false;
        if (changed) playScene();
        showArmed();
      } catch (err) {
        offline = await wifiOff();
        trouble = offline ? "No weather: Wi-Fi is off" : "No weather right now";
        // Without Wi-Fi it fails every minute, and that is no surprise.
        if (!offline) report(err);
        if (!stopped && weather === null) showArmed();
      } finally {
        weatherBusy = false;
      }
    })();
  };

  const scheduleCheck = () => {
    const now = Date.now();
    const toMinute = MINUTE_MS - (now % MINUTE_MS) + 20;
    timer = setTimeout(check, Math.min(toMinute, MAX_WAIT_MS, untilNextDot(now), Math.max(target - now, 20)));
  };

  const check = () => {
    timer = null;
    if (mode !== "armed") return;
    if (Date.now() >= target) {
      ring();
      return;
    }
    const now = Date.now();
    refreshOffset();
    refreshWeather();
    findGlow();
    updateLight(false);
    // Once the sun has drifted out of sight, the next sunrise or sunset takes its place, if one comes before the alarm.
    if (sun !== null && !sun.last && now >= sun.gone) {
      const next = sunPath(now);
      sun = next ?? { ...sun, last: true };
    }
    screen.show(armedElements);
    scheduleCheck();
  };

  /** A band opens from the middle of the front display, then fades away over the armed screen. */
  const playArmEffect = () => {
    sceneAt = Date.now();
    screen.move({
      ms: FX_MS,
      since: null,
      make: armedElements,
      step: (p) => {
        const half = Math.max(1, Math.round((SCREEN_WIDTH / 2) * Math.min(1, p * 2)));
        return JSON.stringify(box("f_fx", SCREEN_WIDTH / 2 - half, 0, 2 * half, SCREEN_HEIGHT, Z.effect, [`#FF9A3C${alphaHex(140 * Math.min(1, (1 - p) * 2))}`]));
      },
      ids: ["f_fx"],
      at: null,
      gone: [],
      added: null,
      arrived: null,
    });
    timer = setTimeout(() => {
      timer = null;
      arming = false;
      showArmed();
      scheduleCheck();
      void useBrightness().catch(report);
    }, FX_MS);
  };

  /** Lights the dots, and lets them fade once the wheel has rested for a while. */
  const showDots = () => {
    if (dotsTimer !== null) clearTimeout(dotsTimer);
    dotsLight = DOTS_FADE_STEPS;
    const fade = () => {
      dotsLight -= 1;
      dotsTimer = dotsLight > 0 ? setTimeout(fade, DOTS_FADE_STEP_MS) : null;
      if (dotsTimer === null) saveChoices();
      screen.show(armedElements);
    };
    dotsTimer = setTimeout(fade, DOTS_MS);
  };

  /** Moves to the next view, or back to the one before: the time alone, with the alarm time, with the temperature, with the sunrise or sunset if there is one. */
  const switchView = (delta: number) => {
    const views = viewsNow();
    const from = viewNow(view);
    const to = views[(views.indexOf(from) + (delta > 0 ? 1 : -1) + views.length) % views.length];
    // Sideways when the time moves between the middle and the left, otherwise the one rolls away and the next comes after it.
    const sideways = from === "time" || to === "time";
    const down = delta > 0 ? SCREEN_HEIGHT : -SCREEN_HEIGHT;
    glideTo(() => void (view = to), sideways ? [BESIDE_WIDTH, 0] : [0, down], sideways ? [BESIDE_WIDTH, 0] : [0, -down]);
    viewSaved = false;
    playScene();
  };

  /** Turns the alarm on for the time of day at `at`, or, as a snooze, for that moment whatever the clock does. */
  const arm = (from: number, at: number, snooze: boolean) => {
    stopTimers();
    restoreVolume();
    mode = "armed";
    arming = !snooze;
    armedAt = from;
    target = at;
    nightAt = null;
    dawnOff = false;
    updateLight(true);
    targetOffset = snooze ? null : offsetMs;
    refreshWeather();
    findGlow();
    // A snooze keeps the sun that has already risen or set, so its view stays.
    sun = sunPath(from) ?? (snooze ? sun : null);
    if (!snooze) {
      playArmEffect();
    } else {
      playScene();
      screen.show(armedElements);
      scheduleCheck();
    }
  };

  const ring = () => {
    stopTimers();
    mode = "ringing";
    strobeOn = false;
    updateLight(true);
    const startedAt = Date.now();
    let seconds = 0;
    playScene();
    screen.show(() => ringingElements(true));
    playSound();
    ringTimer = setInterval(() => {
      seconds += 1;
      const bright = seconds % 2 === 0;
      screen.show(() => ringingElements(bright));
      if (seconds % RING_REPEAT_S === 0) playSound();
      if (Date.now() - startedAt > RING_GIVE_UP_MS) {
        stopSound();
        // Nobody is there: no light either.
        enterDay(false);
      }
    }, 1000);
  };

  /** Once a minute on the screen after the alarm. */
  const scheduleDayRefresh = () => {
    timer = setTimeout(() => {
      timer = null;
      if (mode !== "day") return;
      refreshOffset();
      refreshWeather();
      findGlow();
      screen.show(dayElements);
      scheduleDayRefresh();
    }, MINUTE_MS - (Date.now() % MINUTE_MS) + 20);
  };

  /** After the alarm was stopped: the light stays on for a while, and the time and the weather until the next alarm is to be set. */
  const enterDay = (light: boolean) => {
    stopTimers();
    restoreBrightness();
    restoreVolume();
    mode = "day";
    sun = null;
    morningAt = light ? Date.now() : null;
    updateLight(true);
    refreshWeather();
    findGlow();
    playScene();
    screen.show(dayElements);
    scheduleDayRefresh();
  };

  /* ---------- input ---------- */

  const onTurn = (delta: number) => {
    if (mode === "sound") {
      if (soundPhase === "saved") return;
      if (soundPhase === "browse") soundCursor = (soundCursor + (delta > 0 ? 1 : -1) + CUSTOM_SOUNDS.length) % CUSTOM_SOUNDS.length;
      browseSound();
      return;
    }
    const now = Date.now();
    const gap = now - lastTurn;
    lastTurn = now;
    if (mode === "armed") {
      if (arming) return;
      if (dial !== "info") {
        turnDial(delta, gap >= 0 && gap <= TURN_GAP_MS);
        return;
      }
      showDots();
      if (gap < 0 || gap > TURN_GAP_MS) switchView(delta);
      return;
    }
    if (mode !== "set") return;
    // A quick spin moves in bigger steps, snapped to the step so 07:00 stays reachable.
    const step = gap < 90 ? 15 : gap < 220 ? 5 : 1;
    const next = step === 1 ? alarmMinutes + delta : (delta > 0 ? Math.floor(alarmMinutes / step) + 1 : Math.ceil(alarmMinutes / step) - 1) * step;
    alarmMinutes = ((next % 1440) + 1440) % 1440;
    followsClock = false;
    // The dial has done its work.
    if (!turned) stopPreview();
    turned = true;
    screen.show(setElements);
  };

  const quit = () => {
    stopped = true;
    stopTimers();
    stopPreview();
    clearPhaseTimer();
    // The light's requests have something on the display with them, so they come before it is cleared.
    void endLight().then(() => screen.show(() => []));
    // Not detached from inside the handler itself: with nothing else left, the unbind stops the app while it is still running.
    setTimeout(unbind, 0);
  };

  const unbind = listen("input", (event) => {
    if (stopped || !ready) return;

    if (event.key === "encoder") {
      onTurn(event.delta);
      return;
    }
    if (event.action === "long" && event.key === "ok" && mode === "set") {
      enterSound();
      return;
    }
    if (event.action !== "short") return;
    if (event.key === "back" && backClears) screen.resend();

    if (mode === "sound") {
      // OK and Start do the same here: listen, choose, then move on.
      if (event.key === "back") {
        leaveSound();
      } else if (soundPhase === "title") {
        startPreview();
      } else if (soundPhase === "browse") {
        chooseSound();
      } else {
        leaveSound();
      }
    } else if (mode === "set") {
      if (event.key === "back" && !followsClock && alarmMinutes !== currentMinutes()) {
        // Back first returns the alarm time to the current time and forgets the saved one; Back again leaves.
        localStorage.removeItem(STORE_KEY);
        followsClock = true;
        askForTurn();
      } else if (event.key === "back") {
        quit();
      } else {
        followsClock = false;
        localStorage.setItem(STORE_KEY, minutesToHM(alarmMinutes));
        const minutes = alarmMinutes;
        // The offset is read again first, so the alarm lands on the right hour across a summer time change.
        ready = false;
        void loadOffset().then(() => {
          ready = true;
          if (stopped) return;
          const now = Date.now();
          arm(now, nextOccurrence(minutes, now), false);
        });
      }
    } else if (mode === "armed") {
      if (arming) {
        if (event.key === "back") enterSet();
      } else if (event.key === "ok") {
        setDial(dial === "choose" ? "change" : "choose");
      } else if (event.key === "start") {
        switchLight();
      } else if (event.key === "back") {
        // Out of the quick settings first; only from the information does Back turn the alarm off.
        if (dial === "info") enterSet();
        else setDial("info");
      }
    } else if (mode === "day") {
      // Start and OK put the light out first, while it is on.
      if (event.key !== "back" && dawnNow(Date.now()) > 0) {
        morningAt = null;
        updateLight(true);
        screen.show(dayElements);
      } else {
        enterSet();
      }
    } else {
      // Ringing: only OK snoozes, Start and Back both stop the alarm.
      stopSound();
      if (event.key === "ok") {
        const now = Date.now();
        arm(now, now + settings.snoozeMinutes * MINUTE_MS, true);
      } else {
        enterDay(true);
      }
    }
  });

  // The screen is drawn once the time zone and settings are known, so the first frame already shows the right time.
  void Promise.all([loadOffset(), loadValues()])
    .then(([, values]) => {
      settings = readSettings(values);
    })
    .catch(report)
    .then(() => {
      if (stopped) return;
      const storedAlarm = loadStoredAlarm();
      followsClock = storedAlarm === null;
      if (storedAlarm !== null) alarmMinutes = storedAlarm;
      clock = settings.clock;
      alarmSound = loadStoredSound() ?? DEFAULT_SOUND;
      volume = loadStoredVolume();
      const storedView = localStorage.getItem(VIEW_KEY);
      view = storedView === "both" || storedView === "degrees" || storedView === "sun" ? storedView : "time";
      level = loadStoredLevel();
      const storedBrightness = localStorage.getItem(BRIGHTNESS_KEY);
      brightnessOwn = storedBrightness === null ? null : readBrightness(storedBrightness);
      place = settings.place;
      refreshWeather();
      // Left over from an app that was ended with an alarm on.
      const before = localStorage.getItem(BRIGHTNESS_BEFORE_KEY);
      if (before !== null) {
        brightnessBefore = readBrightness(before);
        restoreBrightness();
      }
      const volumeWas = localStorage.getItem(VOLUME_BEFORE_KEY);
      if (volumeWas !== null) {
        volumeBefore = Number(volumeWas);
        restoreVolume();
      }
      ready = true;
      enterSet();
      // Only then, so the app opens as quickly as it can.
      void get<{ api_semver: string }>("version")
        .then(({ api_semver }) => {
          const [major, minor] = api_semver.split(".").map(Number);
          backClears = major < 27 || (major === 27 && minor < 15);
        })
        .catch(report);
    });
}

main();
