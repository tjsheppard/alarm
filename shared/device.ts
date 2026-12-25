import type { BusyBar } from "@busy-app/busy-lib";

// The calls of the bar's HTTP API that Alarm makes, sent straight to it. BUSY's library knows the whole API, but the bar takes more
// than a second to read it when the app opens, and every call through it takes twice as long. Only its types are used.
type Params<K extends keyof BusyBar> = BusyBar[K] extends (params: infer P, ...rest: never[]) => unknown ? P : never;
/** One thing on a display. */
export type Element = Params<"DisplayDraw">["elements"][number];

const API = `http://${__BUSY_ADDR__}/api/`;

/** Sends one request; anything but a 2xx is an error with what the bar said. */
async function send(method: string, path: string, body?: string): Promise<Response> {
  const res = await fetch(API + path, body === undefined ? { method } : { method, headers: { "Content-Type": "application/json" }, body });
  if (!res.ok) throw new Error(`${method} ${path.split("?")[0]}: ${res.status} ${await res.text()}`);
  return res;
}

const text = (body?: object | string) => (typeof body === "object" ? JSON.stringify(body) : body);

export const get = async <T>(path: string): Promise<T> => (await send("GET", path)).json() as Promise<T>;
/** `body` may be JSON already. */
export const post = async (path: string, body?: object | string): Promise<void> => void (await send("POST", path, text(body)));
export const del = async (path: string, body?: object): Promise<void> => void (await send("DELETE", path, text(body)));
