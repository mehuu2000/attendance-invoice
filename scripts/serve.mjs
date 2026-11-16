import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const root = new URL("../dist/", import.meta.url);
const configuration = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url)));
const headers = Object.fromEntries(configuration.headers[0].headers.map(({ key, value }) => [key, value]));
const types = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml" };
const port = Number(process.env.PORT || 4173);

createServer(async (request, response) => {
  const pathname = new URL(request.url, "http://localhost").pathname;
  const name = pathname === "/" ? "index.html" : pathname.slice(1);
  if (!["GET", "HEAD"].includes(request.method) || !/^[a-z0-9.-]+$/i.test(name)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const file = await readFile(new URL(name, root));
    const type = types[name.split(".").at(-1)] || "text/plain";
    response.writeHead(200, { ...headers, "Content-Type": type + "; charset=utf-8" });
    response.end(request.method === "HEAD" ? undefined : file);
  } catch {
    response.writeHead(404).end();
  }
}).listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${port}`));
