// Opens every page of a built site in Chrome. Fails if a page has JavaScript errors or missing files.
// Usage: node check-site.mjs <site folder> <base path, such as /react-menu>

import { createServer } from "node:http";
import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { chromium } from "playwright-core";

const [folder, basePath] = process.argv.slice(2);

const contentTypes = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".mjs": "text/javascript",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
};

// Finds files like GitHub Pages does: /docs is docs.html and /docs/ is docs/index.html
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url, "http://localhost");
  try {
    if (!pathname.startsWith(`${basePath}/`))
      throw new Error("Outside the site");
    let file = decodeURIComponent(pathname.slice(basePath.length));
    if (file.endsWith("/")) file += "index.html";
    const content = await readFile(join(folder, file)).catch(() => {
      file += ".html";
      return readFile(join(folder, file));
    });
    response.setHeader(
      "Content-Type",
      contentTypes[extname(file)] ?? "application/octet-stream",
    );
    response.end(content);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "localhost", resolve));
const origin = `http://localhost:${server.address().port}`;

const browser = await chromium.launch({ channel: "chrome" });

async function checkPage(path) {
  const errors = new Set();
  const page = await browser.newPage();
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
    // Gives the page time to start. A site that never stops loading isn't an error.
    await page
      .waitForLoadState("networkidle", { timeout: 10_000 })
      .catch(() => {});
  } catch (error) {
    errors.add(String(error));
  }
  await page.close();
  return [...errors];
}

const files = await readdir(folder, { recursive: true });
const paths = files
  .filter((file) => file.endsWith(".html"))
  .map((file) =>
    file.replace(/(^|\/)index\.html$/, "$1").replace(/\.html$/, ""),
  )
  .map((file) => encodeURI(`${basePath}/${file}`))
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

if (!paths.length) console.log(`::error::No pages found in ${folder}`);
console.log(`${paths.length - failed} of ${paths.length} pages passed`);
process.exitCode = failed || !paths.length ? 1 : 0;
