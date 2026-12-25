// Where the bar is and what the weather is there, from Open-Meteo (https://open-meteo.com): free for apps without ads or
// subscriptions, no key, CC BY 4.0, so its name is shown next to the weather.
import { device } from "./device";

export type Place = { name: string; lat: number; lon: number };
export type WeatherKind =
  | "clear" | "partly" | "cloudy" | "haze" | "fog" | "windy" | "drizzle" | "rain"
  | "heavy_rain" | "storm" | "snow" | "heavy_snow" | "sleet";
export type Weather = { kind: WeatherKind; night: boolean; degrees: number; unit: "C" | "F" };

const PLACE_KEY = "place";
/** Cities of the bar's time zone list that the place search does not know, or takes for another. "Universal" is no city. */
const ZONE_PLACES: Record<string, [number, number] | null> = {
  Universal: null,
  Midway: [28.21, -177.37],
  Gambier: [-23.12, -134.97],
  "Inland Empire": [33.95, -117.4],
  "St Johns": [47.56, -52.71],
  Godthab: [64.18, -51.72],
  "Cape Verde": [14.93, -23.51],
  Katmandu: [27.72, 85.32],
};

// Gusts from here on, in km/h, make a dry day windy; seeing less far than this, in meters, makes it hazy.
const WINDY_GUSTS = 50;
const HAZE_VISIBILITY = 5000;

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url.split("?")[0]} answered ${res.status}`);
  return res.json();
}

/** The city of the bar's time zone, for a location left on Auto: looked up once, then kept. Null when it has none. */
export async function zonePlace(): Promise<Place | null> {
  const { name } = await device.TimeTimezoneGet();
  if (!name) return null;
  const known = ZONE_PLACES[name];
  if (known === null) return null;
  if (known !== undefined) return { name, lat: known[0], lon: known[1] };

  const stored = localStorage.getItem(PLACE_KEY);
  if (stored !== null) {
    try {
      const place = JSON.parse(stored) as Place;
      if (place.name === name && typeof place.lat === "number" && typeof place.lon === "number") return place;
    } catch {
      // Not readable: looked up again.
    }
  }
  const answer = (await getJson(`https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(name)}`)) as {
    results?: Array<{ latitude: number; longitude: number }>;
  };
  const found = answer.results?.[0];
  if (found === undefined) return null;
  const place = { name, lat: found.latitude, lon: found.longitude };
  localStorage.setItem(PLACE_KEY, JSON.stringify(place));
  return place;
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
