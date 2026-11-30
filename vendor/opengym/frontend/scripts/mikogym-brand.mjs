// mikogym build patches (vendor/PATCHES.md P0 and P3, ADR 0002 / 0009): a Vite plugin that exists only in a
// build made with VITE_MIKOGYM=1, so an upstream build is byte-for-byte what it was. Returns a list so the
// caller can spread it into `plugins`.
import { copyFileSync, existsSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const NAME = 'mikogym'
const BACKGROUND = '#0c0e12'
const DESCRIPTION = 'Registro de entrenamiento familiar'
// Approved raster icons derived from brand/mikogym-icon-1024.png (brand/ is all rights reserved, ADR 0009).
const ICONS = [
  { file: 'icon-180.png', from: 'mikogym-icon-180.png', sizes: '180x180', purpose: 'any' },
  { file: 'icon-512.png', from: 'mikogym-icon-512.png', sizes: '512x512', purpose: 'any maskable' },
]

/** index.html with the mikogym name, boot-error strings and boot mark in place of openGym's. */
export function brandHtml(html) {
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${NAME}</title>`)
    .replace(/(<meta name="apple-mobile-web-app-title" content=")[^"]*(">)/, `$1${NAME}$2`)
    .replace(/(<meta name="description" content=")[^"]*(">)/, `$1${DESCRIPTION}$2`)
    .replace(/(<meta name="theme-color" content=")[^"]*(">)/, `$1${BACKGROUND}$2`)
    .replace(/openGym (could not start|is taking too long)/g, `${NAME} $1`)
    .replace(/<svg viewBox="80 140 352 250">[\s\S]*?<\/svg>/, '<img src="icon-180.png" width="112" height="112" alt="" style="border-radius:24px">')
}

export function manifestJson() {
  return JSON.stringify({
    name: NAME,
    short_name: NAME,
    description: DESCRIPTION,
    start_url: './',
    scope: './',
    display: 'standalone',
    orientation: 'portrait',
    background_color: BACKGROUND,
    theme_color: BACKGROUND,
    icons: ICONS.map(({ file, sizes, purpose }) => ({ src: file, sizes, type: 'image/png', purpose })),
  }, null, 2) + '\n'
}

export function mikogymBrand(env = process.env) {
  if (env.VITE_MIKOGYM !== '1') return []
  let outDir = null
  let brandDir = null
  return [{
    name: 'mikogym-brand',
    apply: 'build',
    configResolved(config) {
      // AGPL source offer (RNF-010): the footer links the source, so a build without its URL must not ship.
      if (!String(env.VITE_SOURCE_URL ?? '').trim()) {
        throw new Error('mikogym build refused: VITE_SOURCE_URL is empty (the footer must offer the AGPL source)')
      }
      outDir = resolve(config.root, config.build.outDir)
      brandDir = env.MIKOGYM_BRAND_DIR || resolve(config.root, '../../../brand')
    },
    transformIndexHtml: brandHtml,
    closeBundle() {
      if (!outDir || !existsSync(outDir)) return
      for (const { file, from } of ICONS) {
        const src = join(brandDir, from)
        if (!existsSync(src)) throw new Error(`mikogym brand icon missing: ${src}`)
        copyFileSync(src, join(outDir, file))
      }
      writeFileSync(join(outDir, 'manifest.json'), manifestJson())
    },
  }]
}
