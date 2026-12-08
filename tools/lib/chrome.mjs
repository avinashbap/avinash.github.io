// Runs a locally installed Chrome, Edge or Chromium in headless mode to turn an
// HTML file into a PNG screenshot or a PDF. No browser download, no Puppeteer.
// Set CHROME_PATH to use a specific browser.

import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const CANDIDATES = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];

export function findChrome() {
  const found = CANDIDATES.find((p) => p && existsSync(p));
  if (!found) {
    throw new Error("No Chrome, Edge or Chromium found. Set CHROME_PATH to the browser's executable.");
  }
  return found;
}

function run(args) {
  // A throwaway profile keeps the user's own browser profile untouched.
  const profile = mkdtempSync(join(tmpdir(), "avinashba-chrome-"));
  try {
    return execFileSync(findChrome(), [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--hide-scrollbars",
      "--allow-file-access-from-files",
      // Give web fonts and the fitting script time to finish before capture.
      "--virtual-time-budget=4000",
      `--user-data-dir=${profile}`,
      ...args,
    ], { stdio: ["ignore", "pipe", "pipe"], timeout: 60_000, maxBuffer: 32 * 1024 * 1024 }).toString("utf8");
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}

export function screenshot(htmlFile, pngFile, { width, height }) {
  run([
    `--screenshot=${resolve(pngFile)}`,
    `--window-size=${width},${height}`,
    "--force-device-scale-factor=1",
    pathToFileURL(resolve(htmlFile)).href,
  ]);
}

export function printPdf(htmlFile, pdfFile) {
  run([
    `--print-to-pdf=${resolve(pdfFile)}`,
    "--no-pdf-header-footer",
    pathToFileURL(resolve(htmlFile)).href,
  ]);
}

// Returns the page HTML after scripts have run. Templates use this to report
// problems back, such as text that did not fit.
export function dumpDom(htmlFile, { width = 1200, height = 1200 } = {}) {
  return run([
    "--dump-dom",
    `--window-size=${width},${height}`,
    pathToFileURL(resolve(htmlFile)).href,
  ]);
}
