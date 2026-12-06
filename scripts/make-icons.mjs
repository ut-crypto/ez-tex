// アイコン画像（PNG / SVG）を作る：node scripts/make-icons.mjs
// KaTeX のフォントで √x を描き、Chromium でスクリーンショットを撮る。
import { createRequire as cr } from 'node:module';
const { chromium } = cr(import.meta.url)('playwright');
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const katexDir = path.dirname(require.resolve('katex/dist/katex.min.css'));
const katex = require('katex');
const css = readFileSync(path.join(katexDir, 'katex.min.css'), 'utf8').replaceAll('url(fonts/', `url(file://${katexDir}/fonts/`);
const formula = katex.renderToString('\\sqrt{x}', { output: 'html' });

function page(size, maskable) {
  const pad = maskable ? 0.2 : 0;
  const radius = maskable ? 0 : size * 0.22;
  return `<!doctype html><html><head><style>${css}
  html,body{margin:0;background:transparent}
  .i{width:${size}px;height:${size}px;border-radius:${radius}px;background:#1c1f23;display:grid;place-items:center;position:relative;overflow:hidden}
  .f{color:#fff;font-size:${size * (maskable ? 0.3 : 0.38)}px;transform:translateY(-${size * 0.02}px)}
  .u{position:absolute;left:${size * (0.24 + pad / 2)}px;right:${size * (0.24 + pad / 2)}px;bottom:${size * (0.2 + pad / 2)}px;height:${Math.max(2, size * 0.035)}px;border-radius:9px;background:#c8371d}
  </style></head><body><div class="i"><div class="f">${formula}</div><div class="u"></div></div></body></html>`;
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ deviceScaleFactor: 1 });
const p = await ctx.newPage();
for (const [name, size, mask] of [['icon-192.png', 192, false], ['icon-512.png', 512, false], ['icon-512-maskable.png', 512, true], ['apple-touch-icon.png', 180, true], ['favicon-64.png', 64, false]]) {
  await p.setViewportSize({ width: size, height: size });
  await p.setContent(page(size, mask), { waitUntil: 'load' });
  await p.evaluate(() => document.fonts.ready);
  await p.locator('.i').screenshot({ path: `public/${name}`, omitBackground: !mask });
  console.log('wrote', name);
}
await browser.close();
const png = readFileSync('public/favicon-64.png').toString('base64');
writeFileSync('public/icon.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><image href="data:image/png;base64,${png}" width="64" height="64"/></svg>\n`);
console.log('wrote icon.svg');
