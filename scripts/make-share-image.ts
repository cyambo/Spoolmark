// Renders the share images: public/og-image.png, the picture link previews show when
// someone shares spoolmark.com (Open Graph and Twitter card tags in index.html), and
// .github/social-preview.png, the one GitHub shows for links to the repo. GitHub does
// not read it from the repo: upload it by hand under Settings > General > Social
// preview. Both are the logo and the wordmark in the dark theme's accent on its
// background, so rerun this (npm run share-image) if the logo, the wordmark font or
// those colours change.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { LOGO_OFFSET, LOGO_PATH } from '../src/lib/brandLogo'

// The dark theme's --accent and --bg (src/App.css).
const ACCENT = '#d9703a'
const BACKGROUND = '#1b1916'
// Open Graph previews are drawn at 1200x630 (1.91:1); GitHub asks for 1280x640 (2:1).
// The logo and wordmark keep the same size in both, so the two read as one design.
const IMAGES = [
  { path: 'public/og-image.png', width: 1200, height: 630 },
  { path: '.github/social-preview.png', width: 1280, height: 640 },
]

const root = new URL('..', import.meta.url)
const font = readFileSync(
  fileURLToPath(new URL('node_modules/@fontsource-variable/sora/files/sora-latin-wght-normal.woff2', root)),
).toString('base64')

const html = (width: number, height: number) => `<!doctype html>
<html><head><style>
  @font-face {
    font-family: 'Sora Variable';
    font-weight: 100 800;
    src: url(data:font/woff2;base64,${font}) format('woff2');
  }
  html, body { margin: 0; width: ${width}px; height: ${height}px; }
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
for (const image of IMAGES) {
  const page = await browser.newPage({ viewport: { width: image.width, height: image.height } })
  await page.setContent(html(image.width, image.height))
  await page.evaluate(() => document.fonts.ready)
  const out = fileURLToPath(new URL(image.path, root))
  await page.screenshot({ path: out })
  await page.close()
  console.log(`Wrote ${out}`)
}
await browser.close()
