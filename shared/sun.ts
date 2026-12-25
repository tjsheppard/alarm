export type SunEvent = { kind: "sunrise" | "sunset"; at: number };

const RAD = Math.PI / 180;
const DAY_MS = 86400000;
// Zenith of the sun's centre at sunrise and sunset: the horizon plus refraction and the sun's radius.
const ZENITH = 90.833;

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Sunrise or sunset on the UTC day starting at `dayStartMs`, as a timestamp. Null when the sun never rises or sets that day. */
function sunTime(dayStartMs: number, lat: number, lon: number, rising: boolean): number | null {
  const d = new Date(dayStartMs);
  const dayOfYear = Math.round((dayStartMs - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY_MS) + 1;
  const lonHour = lon / 15;
  const t = dayOfYear + ((rising ? 6 : 18) - lonHour) / 24;

  const m = 0.9856 * t - 3.289;
  const l = mod(m + 1.916 * Math.sin(m * RAD) + 0.02 * Math.sin(2 * m * RAD) + 282.634, 360);

  let ra = mod(Math.atan(0.91764 * Math.tan(l * RAD)) / RAD, 360);
  ra += Math.floor(l / 90) * 90 - Math.floor(ra / 90) * 90;
  ra /= 15;

  const sinDec = 0.39782 * Math.sin(l * RAD);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH = (Math.cos(ZENITH * RAD) - sinDec * Math.sin(lat * RAD)) / (cosDec * Math.cos(lat * RAD));
  if (cosH > 1 || cosH < -1) return null;

  const h = (rising ? 360 - Math.acos(cosH) / RAD : Math.acos(cosH) / RAD) / 15;
  const localMean = h + ra - 0.06571 * t - 6.622;
  return dayStartMs + mod(localMean - lonHour, 24) * 3600000;
}

/** The first sunrise or sunset after `from` and no later than `until`, or null when the sun does not cross the horizon in between. */
export function sunEventBetween(from: number, until: number, lat: number, lon: number): SunEvent | null {
  const firstDay = Math.floor(from / DAY_MS) * DAY_MS - DAY_MS;
  let best: SunEvent | null = null;

  for (let i = 0; i < 4; i++) {
    for (const kind of ["sunrise", "sunset"] as const) {
      const at = sunTime(firstDay + i * DAY_MS, lat, lon, kind === "sunrise");
      if (at !== null && at > from && at <= until && (best === null || at < best.at)) best = { kind, at };
    }
  }
  return best;
}
