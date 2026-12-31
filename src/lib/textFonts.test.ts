import assert from 'node:assert/strict'
import {
  GOOGLE_FONT_STYLES,
  loadGoogleFamilies,
  matchGoogleFamily,
  POPULAR_GOOGLE_FONTS,
  cleanFontFamily,
} from './textFonts'

const families = await loadGoogleFamilies()
assert.ok(families.length > 1800, 'the whole catalog is bundled, not a short list')
assert.equal(new Set(families).size, families.length)
for (const family of [...families, ...POPULAR_GOOGLE_FONTS]) {
  assert.equal(cleanFontFamily(family), family, `${family} can be loaded as listed`)
}
for (const family of [...POPULAR_GOOGLE_FONTS, ...Object.keys(GOOGLE_FONT_STYLES)]) {
  assert.ok(families.includes(family), `${family} is listed`)
}

assert.equal(matchGoogleFamily('bebas neue', families), 'Bebas Neue')
assert.equal(matchGoogleFamily('Bebas Neue', families), 'Bebas Neue')
assert.equal(matchGoogleFamily('Not A Listed Font', families), 'Not A Listed Font')

console.log('textFonts tests passed')
