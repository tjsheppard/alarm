import { device } from "@shared/device";
import { loadValues } from "@shared/settings";
import { sunEventBetween, type SunEvent } from "@shared/sun";
import { loadWeather, wifiOff, zonePlace, type Place, type Weather } from "@shared/weather";
import manifest from "./appmeta/manifest.json";
import { scenePhase, sceneSprites, startRun, SCENE_FRAME_MS, WEATHER_NAMES, type SceneRun } from "./weather-scenes";

const APP = manifest.id;
const STORE_KEY = "alarm";
const SOUND_KEY = "sound";
const VIEW_KEY = "view";
const CLOCK_KEY = "clock";
const BACKGROUND_KEY = "background";
const BRIGHTNESS_KEY = "brightness_before";

const MINUTE_MS = 60000;
// Longest wait between checks while armed: the clock can step when it syncs, so never sleep through more than this.
const MAX_WAIT_MS = 30000;
const RING_REPEAT_S = 5;
const RING_GIVE_UP_MS = 10 * MINUTE_MS;
const FX_FRAME_MS = 70;
const FX_FRAMES = 12;

// Warm and dim: easy on the eyes in a dark bedroom.
const AMBER = "#FF9A3CFF";
const AMBER_DIM = "#FF9A3CA0";
const WAKE = "#FFE9C0FF";
const WAKE_DIM = "#FFE9C0A0";
const GRAY_BRIGHT = "#FFFFFFFF";
const GRAY_DIM = "#FFFFFF90";

type Element = Parameters<typeof device.DisplayDraw>[0]["elements"][number];
type Mode = "welcome" | "clock" | "sound" | "set" | "armed" | "ringing";
/** Times as 19:30 or as 7:30 PM. */
type Clock = "24" | "12";
/** The clock question of the first start: an invitation to turn the wheel, the two styles, "Saved". */
type ClockPhase = "title" | "browse" | "saved";
/** The information on the armed screen: the time alone, with the alarm time, the temperature, or the next sunrise or sunset. The background is chosen apart from it. */
type View = "time" | "both" | "degrees" | "sun";
/** What the wheel does while an alarm is on; OK goes from one to the next. */
type Dial = "info" | "background" | "brightness";
/** The bar's own brightness, in percent or left to its light sensor. */
type Brightness = number | "auto";
/** How far the move from one view to another has got: `left` is 1 once the time is all the way left, `sunIn` 1 once the sun's sky has replaced the weather's. */
type Move = { left: number; sunIn: number; risen: number; sunLight: number };
/** A sunrise or sunset on its way across the sun's view: it nears its moment from `from` on, and has drifted out of sight at `gone`. */
type SunPath = { event: SunEvent; from: number; gone: number; last: boolean };
/** The Sounds screen: an invitation to turn the wheel, the sounds, "Saved", and the first time how to change things later, in two notes. */
type SoundPhase = "title" | "browse" | "saved" | "note" | "settings";

type Settings = {
  /** The city chosen in the settings, or null on Auto: the one of the bar's time zone then. */
  place: Place | null;
  /** The unit of the temperature, or null with the weather turned off. */
  weather: "C" | "F" | null;
  snoozeMinutes: number;
  /** The sound fixed in the settings, or null when it is chosen on the Sounds screen. */
  sound: string | null;
  /** The clock style fixed in the settings, or null when it is the one chosen at the first start. */
  clock: Clock | null;
  progressBar: boolean;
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
const NOTE_MS = 5000;
const WELCOME_MS = 2500;
// An evening time, so the two clock styles look as different as they can.
const CLOCK_EXAMPLE = 19 * 60 + 30;
// The dial drawn on the titles of the clock question and the Sounds screen turns a step at a time, and rests after a minute with nobody there.
const DIAL_STEP_MS = 110;
const DIAL_STEPS = 12;
const DIAL_MAX_STEPS = 540;
const SCREEN_WIDTH = 72;
// The armed screen's views: the time alone in the middle, or slid left with something next to it, over a background that is
// black, the weather, or a sunrise or sunset with the weather in front of it.
const BESIDE_WIDTH = 37;
// How far the sun, the moon and lightning move right when the time is alone in the middle, into the room next to it.
const LOOSE_X = 21;
const CLEAR_OF_SUN_X = 9;
const SUN_X = 36;
const SUN_SIZE = 11;
const HORIZON_Y = 13;
// On black, the horizon is only drawn below the sun, and the sun stays in sight at the edge: nothing else tells the two apart.
const SHORT_HORIZON_X = 33;
const SHORT_HORIZON_WIDTH = 17;
const SLIDE_MS = 600;
const SWAP_MS = 800;
// What was next to the time drops away in the first part, then the next thing comes up, or the sun rises or sets.
const SUN_SLIDE_MS = 1700;
const SUN_DROP = 0.25;
const SUN_ENTER_MS = 1300;
const SLIDE_FRAME_MS = 40;
/** Layers of the front display, from the back to the front; the background's pictures take the numbers in between. */
const Z = { sky: 4, sun: 5, near: 6, horizon: 10, veil: 11, blackSun: 12, ground: 13, blackHorizon: 14, outline: 15, info: 16, dots: 17, track: 18, fill: 19, effect: 20 };
// From this strength of the background on, the information has its light color and its full outline.
const FULL_INK = 0.4;
const OUTLINE_ALPHA = 150;
const LEVEL_STEP = 10;
const BRIGHTNESS_STEPS = [5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
// The wheel goes back to the information when it has not turned for this long.
const ADJUST_MS = 5000;
// While the wheel changes the background or the brightness, everything stays in view: the information moves up by this many
// rows and a strip comes in below it.
const LIFT = 3;
const LIFT_FRAME_MS = 45;
const STRIP_Y = 11;
const WEATHER_REFRESH_MS = 30 * MINUTE_MS;
const WEATHER_RETRY_MS = 5 * MINUTE_MS;
// Without Wi-Fi asking costs nothing, and the weather should come soon after the bar is back on it.
const OFFLINE_RETRY_MS = MINUTE_MS;
// Older than this it says nothing about now: it goes until there is new weather.
const WEATHER_STALE_MS = 120 * MINUTE_MS;
// The dots that count the views: there while the wheel turns and a while after, then they fade.
const DOTS_MS = 5000;
const DOTS_FADE_STEPS = 10;
const DOTS_FADE_STEP_MS = 80;
// Clicks of the wheel closer together than this are one turn, so a spin changes the view once.
const TURN_GAP_MS = 300;
// How long the sun takes to drift out of sight after its moment, unless the alarm or the next sunrise or sunset comes first.
const SUN_DRIFT_MS = 60 * MINUTE_MS;
/**
 * Colors without their alpha; the sky's goes from the first value to the second as the sun drifts off: day breaks, night falls.
 * The middle of the sun, in rows: `enter` is where it comes from when the view opens, then `start`, `moment` and `end` through the wait.
 */
const SUN_LOOKS = {
  sunrise: {
    skyTop: "#FF5F8A", skyBottom: "#FFC04A", topAlpha: [72, 150], bottomAlpha: [208, 208],
    sun: "#FFF0A0", ink: "#FFF4D0", horizon: "#FFD070", enter: 18, start: 15, moment: 9, end: -6,
  },
  sunset: {
    skyTop: "#5A32C8", skyBottom: "#FF3A1C", topAlpha: [128, 80], bottomAlpha: [208, 56],
    sun: "#FF8A2A", ink: "#FFE0C0", horizon: "#FF5A30", enter: -6, start: 5, moment: 12, end: 18,
  },
};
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
const minutesAt = (ms: number) => {
  const d = new Date(ms + offsetMs);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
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
/** Width of a time in the extra_large font: digits are 7 px wide, a 1 only 4, the colon 2, with a pixel between them. */
const timeWidth = (time: string) => 6 + time.replace(":", "").split("").reduce((sum, digit) => sum + (digit === "1" ? 4 : 7), 0);
/** Width of the small AM or PM next to a time, its gap included. */
const halfWidth = () => (clock === "12" ? 6 : 0);

const report = (err: unknown) => console.error(`${APP}: ${err instanceof Error ? err.message : String(err)}`);

/** Reads the bar's UTC offset from its clock ("2026-11-22T14:30:45+01:00"), which follows summer time. Keeps the old one on failure. */
async function loadOffset(): Promise<void> {
  offsetTriedAt = Date.now();
  try {
    const { timestamp } = await device.TimeGet();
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
    // "app", the setting's default, is no sound's name.
    sound: typeof values?.sound === "string" && isKnownSound(values.sound) ? values.sound : null,
    // "app" here too: the style chosen at the first start.
    clock: values?.clock === "24" || values?.clock === "12" ? values.clock : null,
    progressBar: values?.progress_bar !== false,
  };
}

/** Minutes past midnight on the clock right now. */
function currentMinutes(): number {
  return minutesAt(Date.now());
}

/** The alarm time saved by the last arming, or the current time when there is none. */
function loadStoredAlarm(): number {
  const stored = localStorage.getItem(STORE_KEY);
  const match = stored === null ? null : /^(\d{1,2}):(\d{2})$/.exec(stored);
  if (match) {
    const minutes = Number(match[1]) * 60 + Number(match[2]);
    if (minutes < 24 * 60) return minutes;
  }
  return currentMinutes();
}

/** The sound chosen on the Sounds screen, or null when none has been chosen yet. */
function loadStoredSound(): string | null {
  const stored = localStorage.getItem(SOUND_KEY);
  return stored !== null && isKnownSound(stored) ? stored : null;
}

/** The clock style chosen at the first start, or null when it has not been asked yet. */
function loadStoredClock(): Clock | null {
  const stored = localStorage.getItem(CLOCK_KEY);
  return stored === "24" || stored === "12" ? stored : null;
}

/** The background's strength in percent, chosen with the wheel; black until then. */
function loadStoredLevel(): number {
  const level = Number(localStorage.getItem(BACKGROUND_KEY) ?? 0);
  return level >= 0 && level <= 100 ? Math.round(level / LEVEL_STEP) * LEVEL_STEP : 0;
}

const readBrightness = (value: unknown): Brightness => (value === "auto" || !(Number(value) >= 0) ? "auto" : Number(value));

/** Never removed while the app shows something: the bar puts up its own "Loading..." as soon as an app has nothing on a display. */
const KEEP_ALIVE = (["front", "back"] as const).map(
  (display) =>
    ({ id: `keep_${display}`, type: "rectangle", x: 0, y: 0, width: 1, height: 1, fill: "solid", fill_colors: ["#00000000"], border_width: 0, z_index: 0, display }) as Element,
);

/** Draws elements to the bar, sending only what changed since the last frame and keeping one request in flight. */
class Screen {
  private shown = new Map<string, string>();
  private wanted: Element[] | null = null;
  private busy = false;
  private wiped = false;
  private lost = false;

  /** Sends everything with the next frame: firmware 1.3 clears an app's screen by itself on a short Back. */
  resend(): void {
    this.wiped = true;
  }

  /** An empty list takes the app off the screen; anything else keeps an invisible dot on each display with it. */
  show(elements: Element[]): void {
    this.wanted = elements.length > 0 ? [...KEEP_ALIVE, ...elements] : elements;
    if (!this.busy) void this.flush();
  }

  private async flush(): Promise<void> {
    this.busy = true;
    try {
      while (this.wanted !== null) {
        const elements = this.wanted;
        this.wanted = null;
        let all = this.wiped;
        this.wiped = false;

        const next = new Map<string, string>();
        const changed: Element[] = [];
        for (const el of elements) {
          const key = JSON.stringify(el);
          next.set(el.id, key);
          if (this.shown.get(el.id) !== key) changed.push(el);
        }
        const removed: string[] = [];
        this.shown.forEach((_key, id) => {
          if (!next.has(id)) removed.push(id);
        });

        this.shown = next;
        if (this.lost) {
          await device.DisplayClear({ application_name: APP });
          this.lost = false;
          all = true;
        }
        if (removed.length > 0) {
          await device.DisplayClear({ application_name: APP, element_ids: removed }).catch(() => {
            // Refused when they are gone already: the rest may be too.
            all = true;
          });
        }
        const sent = all ? elements : changed;
        if (sent.length > 0) await device.DisplayDraw({ application_name: APP, priority: 50, elements: sent });
      }
    } catch (err) {
      // The bar may have missed part of the frame: start over with the next one.
      this.shown.clear();
      this.lost = true;
      report(err);
    } finally {
      this.busy = false;
    }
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
  let settings: Settings = { place: null, weather: null, snoozeMinutes: 9, sound: null, clock: null, progressBar: true };
  let alarmSound = DEFAULT_SOUND;

  let mode: Mode = "set";
  let alarmMinutes = 0;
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
  // The weather's scene moves for a while whenever the wheel is turned; null once it stands still.
  let sceneRun: SceneRun | null = null;
  let sceneTimer: ReturnType<typeof setTimeout> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let ringTimer: ReturnType<typeof setInterval> | null = null;
  let lastTurn = 0;
  let arming = false;
  let dial: Dial = "info";
  let adjustTimer: ReturnType<typeof setTimeout> | null = null;
  // How many rows the information has moved up by now.
  let lift = 0;
  let liftTimer: ReturnType<typeof setTimeout> | null = null;
  // What the strip shows; it stays while the strip goes out of sight.
  let strip: Dial = "background";
  // The background's strength, from 0 (black) to 100.
  let level = 0;
  let levelSaved = true;
  // The bar's brightness as far as it is known, what it still has to be set to, and what it was before the wheel changed it.
  let brightness: Brightness | null = null;
  let brightnessWanted: Brightness | null = null;
  let brightnessBusy = false;
  let brightnessBefore: Brightness | null = null;
  let view: View = "time";
  let slideFrom: View = "time";
  let slideStart = 0;
  let slideMs = SLIDE_MS;
  let slideTimer: ReturnType<typeof setTimeout> | null = null;
  // Steps of light left in the dots: all of them while they show, 0 when they are gone.
  let dotsLight = 0;
  let dotsTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let soundCursor = 0;
  let soundPhase: SoundPhase = "title";
  let clockPhase: ClockPhase = "title";
  // The first start asks for the clock style and the sound; with both to ask, the questions are numbered.
  let numbered = false;
  // Until a sound has been chosen, the app does not go on from the Sounds screen.
  let firstRun = false;
  let noteNext = false;
  let dialStep = 0;
  let dialTimer: ReturnType<typeof setInterval> | null = null;
  let previewing = false;
  let pulseBright = true;
  let pulseTimer: ReturnType<typeof setInterval> | null = null;
  let previewEnd: ReturnType<typeof setTimeout> | null = null;
  let autoplayTimer: ReturnType<typeof setTimeout> | null = null;
  let phaseTimer: ReturnType<typeof setTimeout> | null = null;

  /** Flash is only written once the wheel is done with the background. */
  const saveLevel = () => {
    if (!levelSaved) localStorage.setItem(BACKGROUND_KEY, String(level));
    levelSaved = true;
  };

  const stopTimers = () => {
    if (adjustTimer !== null) clearTimeout(adjustTimer);
    if (liftTimer !== null) clearTimeout(liftTimer);
    adjustTimer = null;
    liftTimer = null;
    lift = 0;
    dial = "info";
    saveLevel();
    if (timer !== null) clearTimeout(timer);
    if (ringTimer !== null) clearInterval(ringTimer);
    if (slideTimer !== null) clearTimeout(slideTimer);
    if (dotsTimer !== null) clearTimeout(dotsTimer);
    if (sceneTimer !== null) clearTimeout(sceneTimer);
    sceneTimer = null;
    sceneRun = null;
    timer = null;
    ringTimer = null;
    slideTimer = null;
    dotsTimer = null;
    dotsLight = 0;
  };

  const playSound = (id: string = alarmSound) => {
    void device.AudioPlay({ application_name: APP, path: `sounds/${id}.snd` }).catch(report);
  };

  const stopSound = () => {
    // Refused when nothing is playing (the sound may have ended already): nothing to report.
    void device.AudioStop().catch(() => undefined);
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
    const at = nextOccurrence(alarmMinutes, now);
    return [
      label("f_time", timeText(alarmMinutes), "extra_large", AMBER, 1, 8, "mid_left", "front"),
      ...halfElements("f_time", alarmMinutes, AMBER_DIM, 3 + timeWidth(timeText(alarmMinutes))),
      label("f_left", timeLeft(at, now), "small", AMBER_DIM, 71, 8, "mid_right", "front"),
      label("b_time", fullTimeText(alarmMinutes), "extra_large", GRAY_BRIGHT, 74, 30, "center", "back"),
      label("b_left", `in ${timeLeft(at, now)}`, "normal", GRAY_DIM, 74, 52, "center", "back"),
      label("b_hint", settings.sound === null ? "Press: start. Hold: sounds." : "Press: start.", "small", GRAY_DIM, 74, 70, "center", "back"),
    ];
  };

  /** A dial seen from above, its mark going round clockwise with a fainter one trailing: turn the wheel. */
  const dialElements = (): Element[] => {
    const dot = (id: string, step: number, color: string, z: number) => {
      const angle = (step / DIAL_STEPS) * 2 * Math.PI - Math.PI / 2;
      const x = Math.round(63 + 4 * Math.cos(angle));
      const y = Math.round(7 + 4 * Math.sin(angle));
      return { id, type: "rectangle", x, y, width: 2, height: 2, fill: "solid", fill_colors: [color], border_width: 0, z_index: z, display: "front" } as Element;
    };
    return [
      {
        id: "f_dial",
        type: "rectangle",
        x: 57,
        y: 1,
        width: 14,
        height: 14,
        radius: 7,
        fill: "solid",
        fill_colors: ["#FF9A3C28"],
        border_width: 1,
        border_color: AMBER_DIM,
        z_index: 1,
        display: "front",
      } as Element,
      dot("f_dial_trail", dialStep - 1, "#FF9A3C70", 2),
      dot("f_dial_mark", dialStep, WAKE, 3),
    ];
  };

  const welcomeElements = (): Element[] => [
    label("f_line1", "Welcome!", "small", AMBER, 1, 3, "mid_left", "front"),
    label("f_line2", "2 questions", "small", AMBER_DIM, 1, 11, "mid_left", "front"),
    label("b_line1", "Welcome to Alarm", "bold", GRAY_BRIGHT, 74, 34, "center", "back"),
    label("b_line2", "Two quick questions first.", "small", GRAY_DIM, 74, 54, "center", "back"),
  ];

  const clockStyleElements = (): Element[] => {
    if (clockPhase === "title") {
      return [
        label("f_line1", numbered ? "1. Choose your" : "Choose your", "small", AMBER, 1, 3, "mid_left", "front"),
        label("f_line2", "clock style", "small", AMBER, 1, 11, "mid_left", "front"),
        ...dialElements(),
        ...(numbered ? [label("b_step", "STEP 1 OF 2", "small", GRAY_DIM, 74, 14, "center", "back")] : []),
        label("b_line1", "Choose your clock style", "bold", GRAY_BRIGHT, 74, 34, "center", "back"),
        label("b_line2", "Turn the wheel to compare.", "small", GRAY_DIM, 74, 54, "center", "back"),
      ];
    }
    const saved = clockPhase === "saved";
    const time = timeText(CLOCK_EXAMPLE);
    return [
      label("f_time", time, "extra_large", AMBER, 1, 8, "mid_left", "front"),
      ...halfElements("f_time", CLOCK_EXAMPLE, AMBER, 3 + timeWidth(time)),
      label("f_style", saved ? "Saved" : clock === "12" ? "AM/PM" : "24-hour", "small", saved ? WAKE_DIM : AMBER_DIM, 71, 8, "mid_right", "front"),
      label("b_style_title", "CLOCK STYLE", "small", GRAY_DIM, 74, 12, "center", "back"),
      label("b_style_time", fullTimeText(CLOCK_EXAMPLE), "extra_large", GRAY_BRIGHT, 74, 38, "center", "back"),
      label("b_style_name", clock === "12" ? "AM/PM" : "24-hour", "small", GRAY_DIM, 74, 56, "center", "back"),
      label("b_style_hint", saved ? "Saved." : "OK or Start: choose.", "small", GRAY_DIM, 74, 70, "center", "back"),
    ];
  };

  const soundElements = (): Element[] => {
    // Opens on a title, not on a sound: a sound's name on the screen always means it is heard.
    if (soundPhase === "title") {
      return [
        label("f_line1", numbered ? "2. Choose your" : "Choose your", "small", AMBER, 1, 3, "mid_left", "front"),
        label("f_line2", "sound", "small", AMBER, 1, 11, "mid_left", "front"),
        ...dialElements(),
        ...(numbered ? [label("b_step", "STEP 2 OF 2", "small", GRAY_DIM, 74, 14, "center", "back")] : []),
        label("b_line1", "Choose your sound", "bold", GRAY_BRIGHT, 74, 34, "center", "back"),
        label("b_line2", "Turn the wheel to listen.", "small", GRAY_DIM, 74, 54, "center", "back"),
      ];
    }
    if (soundPhase === "note") {
      return [
        label("f_line1", "Hold OK to", "small", AMBER, 1, 3, "mid_left", "front"),
        label("f_line2", "change sound", "small", AMBER, 1, 11, "mid_left", "front"),
        label("b_line1", "To change your sound,", "small", GRAY_BRIGHT, 74, 34, "center", "back"),
        label("b_line2", "hold OK on the time screen.", "small", GRAY_BRIGHT, 74, 48, "center", "back"),
      ];
    }
    if (soundPhase === "settings") {
      // The bar's own menu calls an app's settings "Setup".
      return [
        label("f_line1", "Clock and sound", "small", AMBER, 1, 3, "mid_left", "front"),
        label("f_line2", "are in Setup", "small", AMBER, 1, 11, "mid_left", "front"),
        label("b_line1", "The app's Setup can change", "small", GRAY_BRIGHT, 74, 26, "center", "back"),
        label("b_line2", "your clock style and sound,", "small", GRAY_BRIGHT, 74, 40, "center", "back"),
        label("b_line3", "but can't play the sounds.", "small", GRAY_BRIGHT, 74, 54, "center", "back"),
      ];
    }
    const name = CUSTOM_SOUNDS[soundCursor];
    const saved = soundPhase === "saved";
    const position = saved ? "Saved" : `${soundCursor + 1}/${CUSTOM_SOUNDS.length}`;
    const title = name === alarmSound && !firstRun ? "YOUR ALARM SOUND" : "ALARM SOUND";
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

  /** A one pixel line along the bottom of the front display, filling from left to right as the alarm gets closer. */
  const progressBar = (now: number): Element[] => {
    if (!settings.progressBar) return [];
    return [
      box("f_track", 0, 15, SCREEN_WIDTH, 1, Z.track, ["#FF9A3C30"]),
      box("f_fill", 0, 15, litDots(now), 1, Z.fill, ["#FF9A3C48", "#FF9A3CFF"], 0, "gradient_h"),
    ];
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

  /** The part of its path the sun is on, before or after its moment: from which row to which, and between which times. */
  const sunLeg = (path: SunPath, now: number) => {
    const look = SUN_LOOKS[path.event.kind];
    const at = path.event.at;
    return now < at ? { a: look.start, b: look.moment, t0: path.from, t1: at } : { a: look.moment, b: look.end, t0: at, t1: path.gone };
  };

  /** Time until the sun moves by a row, while it is in view. */
  const untilSunMoves = (now: number): number => {
    if (sun === null || view !== "sun") return MAX_WAIT_MS;
    const { a, b, t0, t1 } = sunLeg(sun, now);
    if (now >= t1) return MAX_WAIT_MS;
    const perRow = (t1 - t0) / Math.abs(b - a);
    const rows = Math.max(0, now - t0) / perRow;
    return Math.max(20, Math.ceil(Math.min((Math.floor(rows + 0.5) + 0.5 - rows) * perRow, t1 - now)) + 1);
  };

  /** A dot for each view in the top left corner, the one of the current view lit. */
  const dotElements = (): Element[] => {
    if (dotsLight === 0) return [];
    const current = viewNow(view);
    return viewsNow().map((each, i) => {
      const alpha = ((each === current ? 255 : 96) * dotsLight) / DOTS_FADE_STEPS;
      return box(`f_dot${i}`, i * 2, 0, 1, 1, Z.dots, [`#FF9A3C${alphaHex(alpha)}`]);
    });
  };

  /** How strong the background is behind the information, from 0 to 1. Without weather there is only the sun's sky. */
  const depthAt = (sunIn: number): number => (level / 100) * (weather !== null ? 1 : sunIn);

  /**
   * Everything behind the information. The weather stays when the information changes; a sunrise or sunset replaces its sky, sun
   * and stars, while its clouds, rain and snow stay in front. A black veil sets how strong it all is. The sun belongs to the
   * information as well, so what the veil takes from it is put back in front of it: on black it is all there is.
   */
  const backdropElements = (now: number, move: Move, looseX: number): Element[] => {
    const elements: Element[] = [];
    const shine = level / 100;
    const withSun = sun !== null && move.sunIn > 0;
    if (level > 0 && weather !== null) {
      let far = 0;
      let near = 0;
      for (const sprite of sceneSprites(weather, scenePhase(sceneRun, now))) {
        if (sprite.far && move.sunIn === 1) continue;
        const slot = sprite.far ? far++ : near++;
        elements.push({
          id: `${sprite.far ? "f_far" : "f_near"}${slot}`,
          type: "image",
          path: `images/weather_${sprite.image}.png`,
          // A cloud or lightning leaves the rising or setting sun in sight.
          x: sprite.x + (sprite.loose ? looseX + (sprite.far ? 0 : Math.round(CLEAR_OF_SUN_X * move.sunIn)) : 0),
          y: sprite.y,
          opacity: sprite.opacity,
          z_index: sprite.far ? slot + 1 : Z.near + slot,
          display: "front",
        } as Element);
      }
    }
    if (sun !== null && withSun) {
      const { event } = sun;
      const look = SUN_LOOKS[event.kind];
      const { a, b, t0, t1 } = sunLeg(sun, now);
      const along = Math.min(1, Math.max(0, (now - t0) / Math.max(1, t1 - t0)));
      const spot = a + (b - a) * along;
      const middle = Math.round(look.enter + (spot - look.enter) * easeOut(move.risen));
      const drift = now < event.at ? 0 : along;
      const sky = (color: string, [first, second]: number[]) => mix("#000000", color, (first + (second - first) * drift) / 255) + alphaHex(255 * move.sunIn);
      const x = SUN_X + looseX;
      const top = (row: number) => row - (SUN_SIZE - 1) / 2;
      const radius = (SUN_SIZE + 1) / 2;
      if (level > 0) {
        elements.push(
          box("f_sky", 0, 0, SCREEN_WIDTH, HORIZON_Y, Z.sky, [sky(look.skyTop, look.topAlpha), sky(look.skyBottom, look.bottomAlpha)]),
          box("f_sun", x, top(middle), SUN_SIZE, SUN_SIZE, Z.sun, [look.sun + alphaHex(255 * move.sunLight)], radius),
          box("f_horizon", 0, HORIZON_Y, SCREEN_WIDTH, 1, Z.horizon, [look.horizon + alphaHex(255 * move.sunIn)]),
        );
      }
      if (level < 100) {
        const light = alphaHex(255 * move.sunLight * (1 - shine));
        const row = level === 0 && move.risen === 1 ? Math.min(16, Math.max(-2, middle)) : middle;
        elements.push(
          box("f_black_sun", x, top(row), SUN_SIZE, SUN_SIZE, Z.blackSun, [look.sun + light], radius),
          box("f_black_horizon", SHORT_HORIZON_X + looseX, HORIZON_Y, SHORT_HORIZON_WIDTH, 1, Z.blackHorizon, [look.horizon + light]),
        );
      }
      // Hides the part of the sun below the horizon.
      elements.push(box("f_ground", 0, HORIZON_Y + 1, SCREEN_WIDTH, 15 - HORIZON_Y, Z.ground, [`#000000${alphaHex(255 * move.sunIn)}`]));
    }
    if (level > 0 && level < 100 && (weather !== null || withSun)) elements.push(box("f_veil", 0, 0, SCREEN_WIDTH, 16, Z.veil, [`#000000${alphaHex(255 * (1 - shine))}`]));
    return elements;
  };

  /** Information over a background of this strength: with a thin dark outline, so it reads on every one of them. */
  const overBackground = (elements: Element[], depth: number): Element[] => {
    const alpha = Math.round(OUTLINE_ALPHA * Math.min(1, depth / FULL_INK));
    const all = elements.map((el) => ({ ...el, z_index: Z.info }) as Element);
    if (alpha === 0) return all;
    const dark = `#000000${alphaHex(alpha)}`;
    for (const el of elements) {
      if (el.type !== "text") continue;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy], i) => {
        all.push({ ...el, id: `${el.id}_o${i}`, color: dark, x: (el.x ?? 0) + dx, y: (el.y ?? 0) + dy, z_index: Z.outline } as Element);
      });
    }
    return all;
  };

  /** What stands next to the time in a view, moved right by `dx` and down by `dy`. */
  const besideElements = (which: View, dx: number, dy: number, timeColor: string, alarmColor: string, light: number): Element[] => {
    if (dx >= BESIDE_WIDTH || dy >= 16) return [];
    const right = SCREEN_WIDTH - 1 + dx;
    if (which === "both") {
      const minutes = minutesAt(target);
      const alarm = timeText(minutes);
      return [
        label("f_alarm", alarm, "extra_large", alarmColor, right + 1 - halfWidth() - timeWidth(alarm), 8 + dy, "mid_left", "front"),
        // Only the alarm has its AM or PM here: the time now needs none, and two would not fit.
        ...halfElements("f_alarm", minutes, alarmColor, right + 2 - halfWidth(), dy),
      ];
    }
    if (which === "degrees" && weather !== null) {
      return [
        label("f_degrees", String(weather.degrees), "bold", timeColor, right - 11, 8 + dy, "mid_right", "front"),
        // The degree sign is drawn: the fonts have none.
        { id: "f_degree", type: "rectangle", x: right - 10, y: 4 + dy, width: 3, height: 3, fill: "none", border_width: 1, border_color: timeColor, display: "front" } as Element,
        label("f_unit", weather.unit, "bold", timeColor, right, 8 + dy, "mid_right", "front"),
      ];
    }
    if (which === "sun" && sun !== null) {
      const ink = SUN_LOOKS[sun.event.kind].ink + alphaHex(255 * light);
      return [label("f_sun_time", timeText(minutesAt(sun.event.at)), "condensed", ink, right, 6 + dy, "mid_right", "front")];
    }
    return [];
  };

  /** The information over its background, wherever the move from one view to another has got to. */
  const clockElements = (now: number, bright: boolean): Element[] => {
    const to = viewNow(view);
    const from = slideTimer === null ? to : viewNow(slideFrom);
    const p = slideTimer === null ? 1 : Math.min(1, Math.max(0, (now - slideStart) / slideMs));
    const same = from === to;

    // Sideways, when the time moves between the middle and the left. Otherwise one thing drops and the next comes up.
    const sideways = from === "time" || to === "time";
    // The time takes as long to cross, however long the sun takes to rise.
    const across = Math.min(1, (p * slideMs) / SLIDE_MS);
    const leaving = !same && p < SUN_DROP;
    const q = leaving ? p / SUN_DROP : (p - SUN_DROP) / (1 - SUN_DROP);
    const move: Move = {
      left: !sideways ? 1 : to === "time" ? (same ? 0 : 1 - easeOut(across)) : easeOut(across),
      sunIn: to === "sun" ? (same ? 1 : p) : from === "sun" ? 1 - p : 0,
      risen: to !== "sun" ? 1 : same || sideways ? p : leaving ? 0 : q,
      sunLight: 1,
    };
    move.sunLight = to === "sun" ? Math.min(1, move.risen * 2) : move.sunIn;

    const depth = depthAt(move.sunIn);
    const ink = Math.min(1, depth / FULL_INK);
    const timeColor = mix(AMBER, WAKE, ink) + alphaHex(bright ? 255 : 160);
    const alarmColor = WAKE.slice(0, 7) + alphaHex((160 + 56 * ink) * (bright ? 1 : 0.6));
    const time = timeText(minutesAt(now));
    const timeX = Math.round(((SCREEN_WIDTH - timeWidth(time)) / 2) * (1 - move.left));
    const info = [label("f_time", time, "extra_large", timeColor, timeX, 8, "mid_left", "front")];
    const light = same ? move.sunLight : 1;
    if (sideways) info.push(...besideElements(to === "time" ? from : to, Math.round(BESIDE_WIDTH * (1 - move.left)), 0, timeColor, alarmColor, light));
    else if (same) info.push(...besideElements(to, 0, 0, timeColor, alarmColor, light));
    else info.push(...besideElements(leaving ? from : to, 0, Math.round(16 * (leaving ? q * q : 1 - easeOut(q))), timeColor, alarmColor, light));
    // The sun's page has the sun next to the time, wherever the time is on its way.
    const looseX = to === "sun" || from === "sun" ? 0 : Math.round(LOOSE_X * (1 - move.left));
    const lifted = info.map((el) => ({ ...el, y: (el.y ?? 0) - lift }) as Element);
    return [...backdropElements(now, move, looseX), ...overBackground(lifted, depth)];
  };

  const stripValue = (): string => {
    if (strip === "background") return level === 0 ? "Off" : `${level}%`;
    return brightness === null ? "" : brightness === "auto" ? "Auto" : `${brightness}%`;
  };

  /** The background's or the brightness's level, small along the bottom: a cloud or a light, a bar, and the value. */
  const stripElements = (): Element[] => {
    if (lift === 0) return [];
    const y = STRIP_Y + 2 * (LIFT - lift);
    const filled = strip === "background" ? level : typeof brightness === "number" ? brightness : 0;
    const width = 38;
    const elements = overBackground([label("f_strip_value", stripValue(), "small", WAKE, 71, y + 2, "mid_right", "front")], 1);
    elements.push(
      { id: "f_strip_icon", type: "image", path: `images/icon_${strip === "background" ? "cloud" : "light"}.png`, x: 0, y: y - 1, z_index: Z.info, display: "front" } as Element,
      box("f_strip_edge", 12, y + 1, width + 2, 4, Z.outline, [`#000000${alphaHex(OUTLINE_ALPHA)}`]),
      box("f_strip_track", 13, y + 2, width, 2, Z.info, ["#6B4A2AFF"]),
    );
    if (filled > 0) elements.push(box("f_strip_fill", 13, y + 2, Math.max(1, Math.round((width * filled) / 100)), 2, Z.dots, [AMBER]));
    return elements;
  };

  /** The back display while the wheel changes one of the two. */
  const adjustBack = (): Element[] => {
    const background = dial === "background";
    return [
      label("b_a_name", background ? "BACKGROUND" : "BRIGHTNESS", "small", GRAY_DIM, 74, 10, "center", "back"),
      label("b_a_value", stripValue(), "bold", GRAY_BRIGHT, 74, 30, "center", "back"),
      label("b_a_what", background ? `Turn to fade the ${weather === null ? "sky" : "weather"}.` : "Turn past 100% for Auto.", "small", GRAY_BRIGHT, 74, 50, "center", "back"),
      label("b_a_next", background ? "OK: brightness. Back: done." : "OK or Back: done.", "small", GRAY_DIM, 74, 70, "center", "back"),
    ];
  };

  /** There is something to put behind the information. */
  const hasBackground = () => weather !== null || sun !== null;

  const armedElements = (): Element[] => {
    const now = Date.now();
    // The strip is where the progress line is otherwise.
    const elements = [...clockElements(now, true), ...(lift === 0 ? progressBar(now) : stripElements()), ...dotElements()];
    if (dial !== "info") return [...elements, ...adjustBack()];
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
    elements.push(label("b_hint", hasBackground() ? "OK: background, brightness" : "OK: brightness", "small", GRAY_DIM, 74, 74, "center", "back"));
    return elements;
  };

  const ringingElements = (bright: boolean): Element[] => {
    const now = Date.now();
    return [
      ...clockElements(now, bright),
      label("b_time", fullTimeText(minutesAt(now)), "extra_large", bright ? GRAY_BRIGHT : GRAY_DIM, 74, 34, "center", "back"),
      label("b_hint", "OK: snooze. Start: stop.", "small", GRAY_DIM, 74, 62, "center", "back"),
    ];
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
          await device.DisplayBrightnessSet({ value: next as Parameters<typeof device.DisplayBrightnessSet>[0]["value"] });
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
    localStorage.removeItem(BRIGHTNESS_KEY);
  };

  /** One step brighter or darker. Auto comes after the brightest, so turning it down in the dark never ends in a bright room. */
  const turnBrightness = (delta: number) => {
    if (brightness === null) return;
    const now = brightness;
    let next: Brightness = now;
    if (now === "auto") next = delta > 0 ? "auto" : 100;
    else if (delta > 0) next = BRIGHTNESS_STEPS.find((step) => step > now) ?? "auto";
    else next = BRIGHTNESS_STEPS.filter((step) => step < now).pop() ?? now;
    if (next === now) return;
    if (brightnessBefore === null) {
      brightnessBefore = now;
      // Kept over an app that is ended before it can put it back.
      localStorage.setItem(BRIGHTNESS_KEY, String(now));
    }
    setBrightness(next);
  };

  const enterSet = () => {
    stopTimers();
    restoreBrightness();
    mode = "set";
    sun = null;
    screen.show(setElements());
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
      screen.show(soundElements());
    }, PULSE_MS);
    previewEnd = setTimeout(() => {
      previewEnd = null;
      // The sound has finished by itself: nothing left to stop.
      previewing = false;
      stopPreview();
      screen.show(soundElements());
    }, (SOUND_SECONDS[id] ?? 5) * 1000 + 200);
    screen.show(soundElements());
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
      screen.show(elements());
      if (dialStep >= DIAL_MAX_STEPS) stopPreview();
    }, DIAL_STEP_MS);
    screen.show(elements());
  };

  /** The clock question. Coming back to it from the sound opens on the style already chosen. */
  const enterClock = (phase: ClockPhase) => {
    clearPhaseTimer();
    stopPreview();
    mode = "clock";
    clockPhase = phase;
    if (phase === "title") startDial(clockStyleElements);
    else screen.show(clockStyleElements());
  };

  /** Says that there are two things to set up, before the first of them. */
  const enterWelcome = () => {
    mode = "welcome";
    phaseTimer = setTimeout(() => enterClock("title"), WELCOME_MS);
    screen.show(welcomeElements());
  };

  const afterClock = () => {
    clearPhaseTimer();
    if (firstRun) enterSound();
    else enterSet();
  };

  /** Keeps the clock style on the screen and says so for a moment. */
  const chooseClock = () => {
    localStorage.setItem(CLOCK_KEY, clock);
    clockPhase = "saved";
    phaseTimer = setTimeout(afterClock, SAVED_MS);
    screen.show(clockStyleElements());
  };

  /** Shows the sound under the cursor and plays it once the wheel has come to rest. */
  const browseSound = () => {
    stopPreview();
    soundPhase = "browse";
    autoplayTimer = setTimeout(startPreview, AUTOPLAY_MS);
    screen.show(soundElements());
  };

  /** Where the alarm sound is heard and chosen: the bar's own settings screen cannot play audio. */
  const enterSound = () => {
    stopTimers();
    mode = "sound";
    soundCursor = firstRun ? 0 : Math.max(0, soundIndex(alarmSound));
    // Silent until the wheel turns: a sound right after holding OK would come as a surprise. The first turn plays the current one.
    soundPhase = "title";
    startDial(soundElements);
  };

  const leaveSound = () => {
    stopPreview();
    clearPhaseTimer();
    enterSet();
  };

  /** From "Saved" to the two notes on changing things later, told once after the first choice, then to the time. */
  const afterSaved = () => {
    clearPhaseTimer();
    if (soundPhase === "note") {
      soundPhase = "settings";
      phaseTimer = setTimeout(leaveSound, NOTE_MS);
      screen.show(soundElements());
      return;
    }
    if (!noteNext) {
      leaveSound();
      return;
    }
    noteNext = false;
    soundPhase = "note";
    phaseTimer = setTimeout(afterSaved, NOTE_MS);
    screen.show(soundElements());
  };

  /** Keeps the sound under the cursor as the alarm and says so for a moment. */
  const chooseSound = () => {
    stopPreview();
    const id = CUSTOM_SOUNDS[soundCursor];
    if (id !== alarmSound || firstRun) {
      alarmSound = id;
      localStorage.setItem(SOUND_KEY, id);
    }
    noteNext = firstRun;
    firstRun = false;
    numbered = false;
    soundPhase = "saved";
    phaseTimer = setTimeout(afterSaved, SAVED_MS);
    screen.show(soundElements());
  };

  /** Reads the clock's offset again when it is due. Checks can be a fraction of a second apart, so a failed read waits before it is tried again. */
  const refreshOffset = () => {
    const now = Date.now();
    const slot = (ms: number) => Math.floor(ms / OFFSET_SLOT_MS);
    if (slot(now) !== slot(offsetLoadedAt) && Math.abs(now - offsetTriedAt) > MAX_WAIT_MS) void loadOffset().then(followClock);
  };

  /** An alarm is a time of day: when the clocks change, or the bar's time zone, its moment moves along. */
  const followClock = () => {
    if (mode === "set") screen.show(setElements());
    if (mode !== "armed" || targetOffset === offsetMs) return;
    if (targetOffset === null) {
      screen.show(armedElements());
      return;
    }
    const now = Date.now();
    const was = viewNow(view);
    target -= offsetMs - targetOffset;
    targetOffset = offsetMs;
    // An alarm in the hour that was skipped rings right away; one that is long past, as after a change of time zone, the next time.
    if (now - target > 2 * 60 * MINUTE_MS) target = nextOccurrence(minutesAt(target), now);
    sun = sunPath(sun === null || now >= sun.gone ? now : sun.from);
    settleView(was);
    if (timer !== null) clearTimeout(timer);
    scheduleCheck();
  };

  /** The time left changes on the minute even while nobody turns the wheel. */
  const scheduleSetRefresh = () => {
    timer = setTimeout(() => {
      timer = null;
      if (mode !== "set") return;
      refreshOffset();
      screen.show(setElements());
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
    const gone = Math.min(event.at + SUN_DRIFT_MS, target, next === null ? target : (event.at + next.at) / 2);
    return { event, from, gone, last: next === null };
  };

  /** Sets the weather's scene going, if it is in view: it moves for a while, then stands still until the wheel is turned again. */
  const startScene = () => {
    if (mode !== "armed" || arming || level === 0 || weather === null) return;
    sceneRun = startRun(sceneRun, Date.now());
    if (sceneTimer !== null) return;
    const step = () => {
      sceneTimer = null;
      if (scenePhase(sceneRun, Date.now()) === 0) sceneRun = null;
      else sceneTimer = setTimeout(step, SCENE_FRAME_MS);
      // A move between views draws the scene too, and more often.
      if (slideTimer === null) screen.show(armedElements());
    };
    sceneTimer = setTimeout(step, SCENE_FRAME_MS);
  };

  /** Moves the information up to make room for the strip, or back down once it is no longer needed. */
  const moveLift = () => {
    liftTimer = null;
    const wanted = dial === "info" ? 0 : LIFT;
    if (lift !== wanted) lift += lift < wanted ? 1 : -1;
    if (lift !== wanted) liftTimer = setTimeout(moveLift, LIFT_FRAME_MS);
    screen.show(armedElements());
  };

  /** Gives the wheel something else to do, or back to the information. */
  const setDial = (next: Dial) => {
    if (adjustTimer !== null) clearTimeout(adjustTimer);
    if (dotsTimer !== null) clearTimeout(dotsTimer);
    adjustTimer = null;
    dotsTimer = null;
    dotsLight = 0;
    if (dial === "background") saveLevel();
    dial = next;
    if (next !== "info") strip = next;
    if (next !== "info") adjustTimer = setTimeout(() => setDial("info"), ADJUST_MS);
    if (next === "background") startScene();
    if (next === "brightness" && brightnessBefore === null) {
      brightness = null;
      void device
        .DisplayBrightnessGet()
        .then(({ value }) => {
          brightness ??= readBrightness(value);
          if (mode === "armed" && dial === "brightness") screen.show(armedElements());
        })
        .catch(report);
    }
    if (liftTimer === null) moveLift();
    else screen.show(armedElements());
  };

  /** A turn of the wheel while it changes the background or the brightness. */
  const turnDial = (delta: number) => {
    if (dial === "background") {
      const next = Math.min(100, Math.max(0, level + (delta > 0 ? LEVEL_STEP : -LEVEL_STEP)));
      if (next !== level) levelSaved = false;
      level = next;
      startScene();
    } else {
      turnBrightness(delta);
    }
    if (adjustTimer !== null) clearTimeout(adjustTimer);
    adjustTimer = setTimeout(() => setDial("info"), ADJUST_MS);
    screen.show(armedElements());
  };

  /** Moves to the wanted view when it has just become possible, or away from it when it no longer is. `was` is what showed before. */
  const settleView = (was: View) => {
    if (mode !== "armed" || arming) return;
    if (viewNow(view) === was) screen.show(armedElements());
    else startSlide(was, SWAP_MS);
  };

  /** Finds out where the bar is and what the weather is there, when either is missing or getting old. */
  const refreshWeather = () => {
    const now = Date.now();
    const was = viewNow(view);
    if (weather !== null && Math.abs(now - weatherAt) > WEATHER_STALE_MS) {
      weather = null;
      settleView(was);
    }
    const wanted = place === null || (settings.weather !== null && (weather === null || Math.abs(now - weatherAt) > WEATHER_REFRESH_MS));
    if (!wanted || weatherBusy || Math.abs(now - weatherTriedAt) < (offline ? OFFLINE_RETRY_MS : WEATHER_RETRY_MS)) return;
    weatherBusy = true;
    weatherTriedAt = now;
    void (async () => {
      try {
        if (place === null) {
          place = settings.place ?? (await zonePlace());
          const before = viewNow(view);
          if (stopped) return;
          if (place === null) {
            trouble = settings.weather === null ? null : "No weather: no location set";
            return;
          }
          if (mode === "armed" && sun === null) {
            sun = sunPath(armedAt);
            settleView(before);
          }
        }
        if (settings.weather === null) return;
        const next = await loadWeather(place, settings.weather);
        if (stopped) return;
        const before = viewNow(view);
        const changed = weather === null || weather.kind !== next.kind || weather.night !== next.night;
        weather = next;
        weatherAt = Date.now();
        trouble = null;
        offline = false;
        settleView(before);
        if (changed) startScene();
      } catch (err) {
        offline = await wifiOff();
        trouble = offline ? "No weather: Wi-Fi is off" : "No weather right now";
        // Without Wi-Fi it fails every minute, and that is no surprise.
        if (!offline) report(err);
        if (!stopped && mode === "armed" && !arming && weather === null) screen.show(armedElements());
      } finally {
        weatherBusy = false;
      }
    })();
  };

  const scheduleCheck = () => {
    const now = Date.now();
    const toMinute = MINUTE_MS - (now % MINUTE_MS) + 20;
    timer = setTimeout(check, Math.min(toMinute, MAX_WAIT_MS, untilNextDot(now), untilSunMoves(now), Math.max(target - now, 20)));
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
    // Once the sun has drifted out of sight, the next sunrise or sunset takes its place, if one comes before the alarm.
    if (sun !== null && !sun.last && now >= sun.gone) {
      const next = sunPath(now);
      sun = next ?? { ...sun, last: true };
      if (next !== null && view === "sun") startSlide("sun", SUN_ENTER_MS);
    }
    screen.show(armedElements());
    scheduleCheck();
  };

  /** A band opens from the middle of the front display, then fades away over the armed screen. */
  const playArmEffect = () => {
    let frame = 0;
    const step = () => {
      timer = null;
      if (mode !== "armed") return;
      const elements = armedElements();
      if (frame < FX_FRAMES) {
        const p = frame / (FX_FRAMES - 1);
        const half = Math.max(1, Math.round((SCREEN_WIDTH / 2) * Math.min(1, p * 2)));
        elements.push(box("f_fx", SCREEN_WIDTH / 2 - half, 0, 2 * half, 16, Z.effect, [`#FF9A3C${alphaHex(140 * Math.min(1, (1 - p) * 2))}`]));
        frame += 1;
        screen.show(elements);
        timer = setTimeout(step, FX_FRAME_MS);
      } else {
        arming = false;
        screen.show(elements);
        startScene();
        scheduleCheck();
      }
    };
    step();
  };

  /** Lights the dots, and lets them fade once the wheel has rested for a while. */
  const showDots = () => {
    if (dotsTimer !== null) clearTimeout(dotsTimer);
    dotsLight = DOTS_FADE_STEPS;
    const fade = () => {
      dotsLight -= 1;
      dotsTimer = dotsLight > 0 ? setTimeout(fade, DOTS_FADE_STEP_MS) : null;
      screen.show(armedElements());
    };
    dotsTimer = setTimeout(fade, DOTS_MS);
  };

  /** Runs the move from one view to the current one. */
  const startSlide = (from: View, ms: number) => {
    if (slideTimer !== null) clearTimeout(slideTimer);
    slideFrom = from;
    slideStart = Date.now();
    slideMs = ms;
    const step = () => {
      const passed = Date.now() - slideStart;
      // A clock that stepped back would otherwise hold the slide.
      slideTimer = passed >= 0 && passed < slideMs ? setTimeout(step, SLIDE_FRAME_MS) : null;
      screen.show(armedElements());
    };
    step();
    startScene();
  };

  /** Moves to the next view, or back to the one before: the time alone, with the alarm time, with the temperature, with the sunrise or sunset if there is one. */
  const switchView = (delta: number) => {
    const views = viewsNow();
    const from = viewNow(view);
    view = views[(views.indexOf(from) + (delta > 0 ? 1 : -1) + views.length) % views.length];
    localStorage.setItem(VIEW_KEY, view);
    startSlide(from, view === "sun" ? SUN_SLIDE_MS : from === "time" || view === "time" ? SLIDE_MS : SWAP_MS);
    // The sun moves on its own time while it is in view.
    if (timer !== null) clearTimeout(timer);
    scheduleCheck();
  };

  /** Turns the alarm on for the time of day at `at`, or, as a snooze, for that moment whatever the clock does. */
  const arm = (from: number, at: number, snooze: boolean) => {
    stopTimers();
    mode = "armed";
    arming = !snooze;
    armedAt = from;
    target = at;
    targetOffset = snooze ? null : offsetMs;
    refreshWeather();
    // A snooze keeps the sun that has already risen or set, so its view stays.
    sun = sunPath(from) ?? (snooze ? sun : null);
    if (!snooze) {
      playArmEffect();
    } else {
      screen.show(armedElements());
      scheduleCheck();
    }
  };

  const ring = () => {
    stopTimers();
    mode = "ringing";
    const startedAt = Date.now();
    let seconds = 0;
    screen.show(ringingElements(true));
    playSound();
    ringTimer = setInterval(() => {
      seconds += 1;
      screen.show(ringingElements(seconds % 2 === 0));
      if (seconds % RING_REPEAT_S === 0) playSound();
      if (Date.now() - startedAt > RING_GIVE_UP_MS) {
        stopSound();
        enterSet();
      }
    }, 1000);
  };

  /* ---------- input ---------- */

  const onTurn = (delta: number) => {
    if (mode === "clock") {
      if (clockPhase === "saved") return;
      stopPreview();
      // The first turn shows the first style, every other one switches between the two.
      if (clockPhase === "browse") clock = clock === "24" ? "12" : "24";
      clockPhase = "browse";
      screen.show(clockStyleElements());
      return;
    }
    if (mode === "sound") {
      // The notes stay for their time, or until a button is pressed: a wheel still turning would skip them unread.
      if (soundPhase !== "title" && soundPhase !== "browse") return;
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
        turnDial(delta);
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
    screen.show(setElements());
  };

  const quit = () => {
    stopped = true;
    stopTimers();
    stopPreview();
    clearPhaseTimer();
    screen.show([]);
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
      // With a sound fixed in the settings there is nothing to choose here.
      if (settings.sound === null) enterSound();
      return;
    }
    if (event.action !== "short") return;
    if (event.key === "back") screen.resend();

    if (mode === "welcome") {
      if (event.key === "back") quit();
      else enterClock("title");
    } else if (mode === "clock") {
      if (event.key === "back") {
        quit();
      } else if (clockPhase === "title") {
        stopPreview();
        clockPhase = "browse";
        screen.show(clockStyleElements());
      } else if (clockPhase === "browse") {
        chooseClock();
      } else {
        afterClock();
      }
    } else if (mode === "sound") {
      // OK and Start do the same here: listen, choose, then move on. Without a sound chosen yet, Back returns to the clock question or leaves the app.
      if (event.key === "back") {
        if (!firstRun) leaveSound();
        else if (numbered) enterClock("browse");
        else quit();
      } else if (soundPhase === "title") {
        startPreview();
      } else if (soundPhase === "browse") {
        chooseSound();
      } else {
        afterSaved();
      }
    } else if (mode === "set") {
      if (event.key === "back" && alarmMinutes !== currentMinutes()) {
        // Back first returns the alarm time to the current time and forgets the saved one; Back again leaves.
        localStorage.removeItem(STORE_KEY);
        alarmMinutes = currentMinutes();
        screen.show(setElements());
      } else if (event.key === "back") {
        quit();
      } else {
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
        setDial(dial === "info" ? (hasBackground() ? "background" : "brightness") : dial === "background" ? "brightness" : "info");
      } else if (event.key === "back") {
        // Out of the background or the brightness first; only from the information does Back turn the alarm off.
        if (dial === "info") enterSet();
        else setDial("info");
      }
    } else {
      // Ringing: only OK snoozes, Start and Back both stop the alarm.
      stopSound();
      if (event.key === "ok") {
        const now = Date.now();
        arm(now, now + settings.snoozeMinutes * MINUTE_MS, true);
      } else {
        enterSet();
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
      alarmMinutes = loadStoredAlarm();
      const style = settings.clock ?? loadStoredClock();
      clock = style ?? "24";
      const chosen = settings.sound ?? loadStoredSound();
      firstRun = chosen === null;
      numbered = style === null && firstRun;
      alarmSound = chosen ?? DEFAULT_SOUND;
      const storedView = localStorage.getItem(VIEW_KEY);
      view = storedView === "both" || storedView === "degrees" || storedView === "sun" ? storedView : "time";
      level = loadStoredLevel();
      place = settings.place;
      refreshWeather();
      // Left over from an app that was ended with an alarm on.
      const before = localStorage.getItem(BRIGHTNESS_KEY);
      if (before !== null) {
        brightnessBefore = readBrightness(before);
        restoreBrightness();
      }
      ready = true;
      if (numbered) enterWelcome();
      else if (style === null) enterClock("title");
      else if (firstRun) enterSound();
      else enterSet();
    });
}

main();
