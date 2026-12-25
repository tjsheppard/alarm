// Lets busy-cli read the BUSY Bar's replies on Node 26: the bar pads its Content-Length with spaces, which is allowed, but the
// fetch of Node 26 then gives up (https://github.com/nodejs/undici/pull/6136). Node's older http module reads them well.
// Loaded by the app: scripts in package.json. Once Node has the fix, this file and the --import there can go.
import { request } from "node:http";

const nodeFetch = globalThis.fetch;

globalThis.fetch = (input, init = {}) => {
  const url = new URL(input);
  if (url.protocol !== "http:") return nodeFetch(input, init);
  const { method = "GET", headers, body, signal } = init;
  return new Promise((resolve, reject) => {
    const fail = (err) => reject(signal?.aborted ? signal.reason : err);
    const call = request(url, { method, headers, signal, insecureHTTPParser: true }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("error", fail);
      res.on("end", () => resolve(new Response(Buffer.concat(chunks), { status: res.statusCode, statusText: res.statusMessage })));
    });
    call.on("error", fail);
    call.end(body);
  });
};
