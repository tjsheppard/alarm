// Where the bar is and what the weather is there, from Open-Meteo (https://open-meteo.com): free for apps without ads or
// subscriptions, no key, CC BY 4.0, so its name is shown next to the weather.
import { cityPosition } from "./cities";
import { get } from "./device";

export type Place = { name: string; lat: number; lon: number };
export type WeatherKind =
  | "clear" | "partly" | "cloudy" | "haze" | "fog" | "windy" | "drizzle" | "rain"
  | "heavy_rain" | "storm" | "snow" | "heavy_snow" | "sleet";
export type Weather = { kind: WeatherKind; night: boolean; degrees: number; unit: "C" | "F" };

// Gusts from here on, in km/h, make a dry day windy; seeing less far than this, in meters, makes it hazy.
const WINDY_GUSTS = 50;
const HAZE_VISIBILITY = 5000;

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url.split("?")[0]} answered ${res.status}`);
  return res.json();
}

/** The city of the bar's time zone, for a location left on Auto. Null when the zone is no city. */
export async function zonePlace(): Promise<Place | null> {
  const { name } = await get<{ name?: string }>("time/timezone");
  const position = cityPosition(name ?? "");
  return name && position !== null ? { name, ...position } : null;
}

/** The bar's Wi-Fi is not connected. False as well when the bar does not say. */
export async function wifiOff(): Promise<boolean> {
  try {
    const { state } = await get<{ state?: string }>("wifi/status");
    return state !== undefined && state !== "connected";
  } catch {
    return false;
  }
}

/** Open-Meteo's weather codes (WMO 4677), with haze and wind worked out from how far one can see and the gusts. */
function kindOf(code: number, gusts: number, visibility: number): WeatherKind {
  if (code >= 95) return "storm";
  if (code === 75 || code === 86) return "heavy_snow";
  if ((code >= 71 && code <= 77) || code === 85) return "snow";
  if (code === 66 || code === 67) return "sleet";
  if (code === 65 || code === 82) return "heavy_rain";
  if (code >= 61) return "rain";
  if (code >= 51) return "drizzle";
  if (code >= 45) return "fog";
  if (gusts >= WINDY_GUSTS) return "windy";
  if (visibility < HAZE_VISIBILITY) return "haze";
  return code <= 1 ? "clear" : code === 2 ? "partly" : "cloudy";
}

/** The weather right now. The position is sent rounded to about a kilometer. */
export async function loadWeather(place: Place, unit: "C" | "F"): Promise<Weather> {
  const answer = (await getJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.lat.toFixed(2)}&longitude=${place.lon.toFixed(2)}` +
      `&current=temperature_2m,weather_code,is_day,wind_gusts_10m,visibility${unit === "F" ? "&temperature_unit=fahrenheit" : ""}`,
  )) as { current?: Record<string, unknown> };
  const now = answer.current;
  if (typeof now?.temperature_2m !== "number" || typeof now.weather_code !== "number") throw new Error("the weather came without a temperature");
  return {
    kind: kindOf(now.weather_code, Number(now.wind_gusts_10m ?? 0), Number(now.visibility ?? Infinity)),
    night: now.is_day === 0,
    // Never -0.
    degrees: Math.round(now.temperature_2m) || 0,
    unit,
  };
}

/** The same in one short word, where there is no room for more. */
export const WEATHER_WORDS: Record<WeatherKind, string> = {
  clear: "CLEAR", partly: "CLOUDY", cloudy: "CLOUDY", haze: "HAZE", fog: "FOG", windy: "WINDY", drizzle: "DRIZZLE", rain: "RAIN",
  heavy_rain: "RAIN", storm: "STORM", snow: "SNOW", heavy_snow: "SNOW", sleet: "SLEET",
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

// The scenes that look different by night, and those with something next to the time: their animations come in more than one version.
const NIGHT: WeatherKind[] = ["clear", "partly", "drizzle"];
const BESIDE: WeatherKind[] = ["clear", "partly", "haze", "storm"];
/** How long an animation of tools/weather-art.py moves before it stands still. */
export const SCENE_MS = 9200;

/** The animation of the weather, with the time in the middle or on the left, or only what goes in front of a sunrise or sunset. Null when there is none. */
export function sceneFile({ kind, night }: Weather, where: "mid" | "left" | "front"): string | null {
  if (where === "front" && kind === "clear") return null;
  const end = where === "front" ? "_front" : where === "mid" && BESIDE.includes(kind) ? "_mid" : "";
  return `animations/${kind}${night && NIGHT.includes(kind) ? "_night" : ""}${end}.anim`;
}
