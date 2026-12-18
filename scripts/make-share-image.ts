// Renders public/og-image.png, the picture link previews show when someone shares
// spoolmark.com (Open Graph and Twitter card tags in index.html). It is the logo and
// the wordmark in the dark theme's accent on its background, so rerun this
// (npm run share-image) if the logo, the wordmark font or those colours change.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { LOGO_OFFSET, LOGO_PATH } from '../src/lib/brandLogo'

// The dark theme's --accent and --bg (src/App.css).
const ACCENT = '#d9703a'
const BACKGROUND = '#1b1916'
// The size Open Graph previews are drawn at (1.91:1).
const WIDTH = 1200
const HEIGHT = 630

const root = new URL('..', import.meta.url)
const font = readFileSync(
  fileURLToPath(new URL('node_modules/@fontsource-variable/sora/files/sora-latin-wght-normal.woff2', root)),
).toString('base64')

const html = `<!doctype html>
<html><head><style>
  @font-face {
    font-family: 'Sora Variable';
    font-weight: 100 800;
    src: url(data:font/woff2;base64,${font}) format('woff2');
  }
  html, body { margin: 0; width: ${WIDTH}px; height: ${HEIGHT}px; }
  body {
    display: flex; align-items: center; justify-content: center; gap: 36px;
    background: ${BACKGROUND};
    color: ${ACCENT};
  }
  svg { width: 168px; height: 168px; }
  .mark {
    font-family: 'Sora Variable';
    font-weight: 700;
    font-size: 100px;
    line-height: 1;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }
</style></head><body>
  <svg viewBox="0 0 271 271" fill="currentColor">
    <g transform="translate(${LOGO_OFFSET[0]},${LOGO_OFFSET[1]})"><path d="${LOGO_PATH}"/></g>
  </svg>
  <div class="mark">Spoolmark</div>
</body></html>`

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } })
await page.setContent(html)
await page.evaluate(() => document.fonts.ready)
const out = fileURLToPath(new URL('public/og-image.png', root))
await page.screenshot({ path: out })
await browser.close()
console.log(`Wrote ${out}`)
