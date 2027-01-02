// Opens every page of a built site in Chrome. Fails if a page has JavaScript errors or missing files.
// Usage: node check-site.mjs <site folder> <base path, such as /react-menu>

import { createServer } from "node:http";
import { readdir, readFile, stat } from "node:fs/promises";
import { extname, join, relative } from "node:path";
import { chromium } from "playwright-core";

const [folder, basePath] = process.argv.slice(2);

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
};

const isFile = (file) =>
  stat(join(folder, file)).then(
    (stats) => stats.isFile(),
    () => false,
  );

// Answers like GitHub Pages does: /docs is docs.html, or redirects to /docs/ if that has an index.html
async function respond(request, response) {
  const { pathname, search } = new URL(request.url, "http://localhost");
  if (!`${pathname}/`.startsWith(`${basePath}/`))
    return response.writeHead(404).end();

  const path = decodeURIComponent(pathname.slice(basePath.length));
  const names = path.endsWith("/")
    ? [`${path}index.html`]
    : [path, `${path}.html`];
  for (const name of names) {
    if (!(await isFile(name))) continue;
    response.setHeader(
      "Content-Type",
      contentTypes[extname(name)] ?? "application/octet-stream",
    );
    return response.end(await readFile(join(folder, name)));
  }
  if (!path.endsWith("/") && (await isFile(`${path}/index.html`)))
    return response.writeHead(301, { Location: `${pathname}/${search}` }).end();
  response.writeHead(404).end();
}

const server = createServer((request, response) =>
  respond(request, response).catch(() => response.writeHead(400).end()),
);
await new Promise((resolve) => server.listen(0, "localhost", resolve));
const origin = `http://localhost:${server.address().port}`;

const browser = await chromium.launch({ channel: "chrome" });

// Keeps other sites out of the check, so that a problem there can't fail it. Their files don't load,
// and calls to their APIs never get an answer, because pages often log an error if a call fails.
const isOtherSite = (url) =>
  url.protocol.startsWith("http") && url.origin !== origin;
const blockedScripts = new Set();
async function keepOut(route) {
  const type = route.request().resourceType();
  if (type === "script") blockedScripts.add(route.request().url());
  if (!["fetch", "xhr", "eventsource"].includes(type)) await route.abort();
}

async function checkPage(path) {
  const errors = new Set();
  // Each page gets its own session, so a service worker of one page can't answer for another
  const page = await browser.newPage();
  // For the whole session, because the page alone doesn't include what its service worker requests
  await page.context().route(isOtherSite, keepOut);
  let loads = 0;
  page.on("load", () => loads++);
  page.on("crash", () => errors.add("The page crashed"));
  page.on("pageerror", (error) => errors.add(String(error)));
  page.on("console", (message) => {
    // Files that fail to load are checked below, but only the site's own
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource")
    )
      errors.add(message.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400 && response.url().startsWith(origin))
      errors.add(
        `${response.status()} for ${response.url().slice(origin.length)}`,
      );
  });

  try {
    await page.goto(origin + path);
    // Waits for the page's requests. A page that is still waiting for something isn't an error.
    await page
      .waitForLoadState("networkidle", { timeout: 5_000 })
      .catch((error) => {
        if (error.name !== "TimeoutError") throw error;
      });
    // Gives the page time to start, which can take longer than its requests
    await page.waitForTimeout(2_000);
    if (loads > 3) errors.add("The page keeps reloading");
    // Any answer will do. A frozen page gives none.
    await page
      .locator("html")
      .waitFor({ state: "attached", timeout: 5_000 })
      .catch(() => errors.add("The page doesn't respond"));
  } catch (error) {
    errors.add(String(error));
  }
  await page.close();
  return [...errors];
}

const entries = await readdir(folder, { recursive: true, withFileTypes: true });
const paths = entries
  .filter((entry) => entry.isFile() && entry.name.endsWith(".html"))
  .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
  .map((file) =>
    file.replace(/(^|\/)index\.html$/, "$1").replace(/\.html$/, ""),
  )
  .map(
    (file) =>
      `${basePath}/${file.split("/").map(encodeURIComponent).join("/")}`,
  )
  .sort();

let failed = 0;
const queue = [...paths];
async function checkNext() {
  for (let path; (path = queue.shift());) {
    const errors = await checkPage(path);
    if (errors.length) failed++;
    else console.log(`OK ${path}`);
    // The first line only, so that text from the page can't add workflow commands
    for (const error of errors)
      console.log(`::error::${path}: ${error.split(/[\r\n]/)[0]}`);
  }
}
await Promise.all([checkNext(), checkNext(), checkNext(), checkNext()]);

await browser.close();
server.close();

for (const url of blockedScripts)
  console.log(
    `::warning::Not loaded, so code that needs it wasn't checked: ${url}`,
  );
if (!paths.length) console.log(`::error::No pages found in ${folder}`);
console.log(`${paths.length - failed} of ${paths.length} pages passed`);
process.exitCode = failed || !paths.length ? 1 : 0;
