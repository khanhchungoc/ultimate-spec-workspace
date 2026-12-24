import type { Page } from '@playwright/test';

/** An HTML page with local files next to it and in another folder. */
export const ASSET_PAGE: Record<string, string> = {
  'pages/report.html':
    '<!doctype html><html><head><link rel="stylesheet" href="../assets/site.css"><script defer src="report.js"></script></head>' +
    '<body><h1>Report</h1><img src="../assets/logo.svg?v=1" alt="Logo"><p id="out">not run</p></body></html>',
  'pages/report.js': 'document.getElementById("out").textContent = "script ran";',
  'assets/site.css': '@import "colors.css"; body { background-image: url(img/dot.svg); }',
  'assets/colors.css': 'h1 { color: rgb(200, 0, 0); }',
  'assets/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60"/></svg>',
  'assets/img/dot.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4"/></svg>',
};

/** Runs inside a frame: what the page could load, or null when the frame does not show it (yet). */
function assetPageState() {
  const title = document.querySelector('h1');
  const logo = document.querySelector('img');
  if (!title || !logo) return null;
  return {
    title: getComputedStyle(title).color,
    logoWidth: logo.naturalWidth,
    background: getComputedStyle(document.body).backgroundImage.startsWith('url("data:image/svg+xml;'),
    script: document.getElementById('out')!.textContent,
  };
}

/** What each frame that shows the page could load. */
export async function assetPageStates(page: Page) {
  const states = await Promise.all(page.frames().slice(1).map((frame) => frame.evaluate(assetPageState).catch(() => null)));
  return states.filter((state) => state !== null);
}

export const ASSET_PAGE_LOADED = {
  title: 'rgb(200, 0, 0)',
  logoWidth: 120,
  background: true,
  script: 'script ran',
};
