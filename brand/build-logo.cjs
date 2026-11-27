// Build the mikogym brand: the MikoTareas monkey head (reused raster, clipped) holding a dumbbell,
// in openGym's palette (brand lime #a3e635 on near-black #0c0e12, frontend/src/index.css:150).
// Outputs:
//   mikogym-icon   app icon: monkey on the lime "M", dark background
//   mikogym-mark   same as the icon, transparent background
//   mikogym-mascot full-body monkey with the dumbbell, no "M", transparent background
// Usage: node build-logo.cjs <mikotareas-root> [out-dir]
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

const miko = path.resolve(process.argv[2]);
const out = path.resolve(process.argv[3] || __dirname);
const { webkit } = createRequire(path.join(miko, 'package.json'))('@playwright/test');

const parts = fs.readFileSync(path.join(miko, 'brand/derived/mascot-monkey-parts.png')).toString('base64');

const C = {
  bg: '#0c0e12', // openGym theme-color / brand near-black
  lime: '#a3e635', // openGym brand accent
  fur: '#5a2908', // MikoTareas mascot
  skin: '#fcd6aa',
  bar: '#c9ccd1',
  plate: '#4aaea6', // MikoTareas bucket teal: ties the suite together
  plateDark: '#2f7f79',
};

// Head clip in mascot-monkey-parts.png coordinates: tuft, face and both ears; excludes broom, hands, bucket.
// The left ear's outer rim is redrawn in vector (it touches the broom handle in the source).
const HEAD_CLIP = 'M240 0 L600 0 L600 232 L560 250 L500 286 L470 318 L300 318 L250 300 L205 292 L186 262 L186 205 L215 170 Z';

const head = () => `
  <circle cx="380" cy="332" r="52" fill="${C.fur}"/>
  <g transform="translate(160 95)">
    <image href="data:image/png;base64,${parts}" width="650" height="583" clip-path="url(#head)"/>
  </g>`;

// Horizontal dumbbell centred on x=511; hands at handX.
const dumbbell = (y, handX) => `
  <g stroke="${C.fur}" stroke-width="12" stroke-linejoin="round">
    <rect x="270" y="${y - 15}" width="482" height="30" rx="15" fill="${C.bar}"/>
    <rect x="232" y="${y - 75}" width="62" height="150" rx="22" fill="${C.plate}"/>
    <rect x="186" y="${y - 50}" width="52" height="100" rx="18" fill="${C.plateDark}"/>
    <rect x="728" y="${y - 75}" width="62" height="150" rx="22" fill="${C.plate}"/>
    <rect x="784" y="${y - 50}" width="52" height="100" rx="18" fill="${C.plateDark}"/>
  </g>
  <g fill="${C.skin}" stroke="${C.fur}" stroke-width="12">
    ${handX.map((x) => `<ellipse cx="${x}" cy="${y}" rx="40" ry="44"/>`).join('')}
  </g>
  <path d="${handX.map((x) => `M${x - 18} ${y - 11} h36 M${x - 18} ${y + 9} h36`).join(' ')}"
        stroke="${C.fur}" stroke-width="7" stroke-linecap="round"/>`;

const defs = `<defs><clipPath id="head"><path d="${HEAD_CLIP}"/></clipPath></defs>`;

function onM({ background }) {
  return `${defs}
  ${background ? `<rect width="1024" height="1024" fill="${C.bg}"/>` : ''}
  <path d="M300 560 C 230 560, 190 500, 200 440 C 210 380, 280 370, 290 420 C 298 455, 262 470, 245 452"
        fill="none" stroke="${C.fur}" stroke-width="40" stroke-linecap="round"/>
  <path d="M420 380 C 380 400, 360 450, 370 520 L 505 640 L 650 520 C 660 450, 640 400, 600 380 Z" fill="${C.fur}"/>
  <path d="M296 830 L296 560 L505 745 L714 560 L714 830" fill="none" stroke="${C.lime}"
        stroke-linecap="round" stroke-linejoin="round" stroke-width="182"/>
  <path d="M430 440 C 400 470, 385 500, 380 530" fill="none" stroke="${C.fur}" stroke-width="46" stroke-linecap="round"/>
  <path d="M592 440 C 622 470, 637 500, 642 530" fill="none" stroke="${C.fur}" stroke-width="46" stroke-linecap="round"/>
  ${head()}
  ${dumbbell(547, [380, 642])}`;
}

// Full-body chibi monkey (body proportions from MikoTareas brand/mascot/body.svg, shifted to the head's offset).
function mascot() {
  return `${defs}
  <g transform="translate(0 110)">
    <g transform="translate(160 95)">
      <path d="M200 380 C 120 400, 60 360, 60 300 C 60 245, 130 235, 140 280 C 148 315, 108 325, 98 302"
            fill="none" stroke="${C.fur}" stroke-width="40" stroke-linecap="round"/>
      <path d="M324 520 L 314 578" stroke="${C.fur}" stroke-width="48" stroke-linecap="round"/>
      <path d="M396 520 L 406 578" stroke="${C.fur}" stroke-width="48" stroke-linecap="round"/>
      <path d="M312 288 C 276 296, 262 330, 266 372 C 268 416, 262 462, 272 498
               C 282 530, 320 544, 360 544 C 400 544, 438 530, 448 498
               C 458 462, 452 416, 454 372 C 456 330, 442 296, 406 288 Z" fill="${C.fur}"/>
      <ellipse cx="360" cy="452" rx="56" ry="66" fill="${C.skin}"/>
      <ellipse cx="302" cy="594" rx="44" ry="24" fill="${C.skin}" stroke="${C.fur}" stroke-width="12"/>
      <ellipse cx="418" cy="594" rx="44" ry="24" fill="${C.skin}" stroke="${C.fur}" stroke-width="12"/>
      <path d="M284 588 v10 M303 586 v12 M434 588 v10 M416 586 v12" stroke="${C.fur}" stroke-width="6" stroke-linecap="round"/>
      <path d="M290 330 C 255 350, 235 380, 225 412" fill="none" stroke="${C.fur}" stroke-width="44" stroke-linecap="round"/>
      <path d="M430 330 C 465 350, 485 380, 495 412" fill="none" stroke="${C.fur}" stroke-width="44" stroke-linecap="round"/>
    </g>
    ${head()}
    ${dumbbell(520, [385, 655])}
  </g>`;
}

const svg = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">${body}\n</svg>\n`;

const variants = {
  'mikogym-icon': svg(onM({ background: true })),
  'mikogym-mark': svg(onM({ background: false })),
  'mikogym-mascot': svg(mascot()),
};

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await webkit.launch();
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
  for (const [name, content] of Object.entries(variants)) {
    fs.writeFileSync(path.join(out, `${name}.svg`), content);
    await page.setContent(`<style>html,body{margin:0;background:transparent}</style>${content}`);
    await page.waitForTimeout(200);
    await page.locator('svg').screenshot({ path: path.join(out, `${name}-1024.png`), omitBackground: true });
  }
  // Preview sheet: every variant on openGym's dark and light backgrounds.
  const cells = Object.values(variants)
    .flatMap((c) => ['#0c0e12', '#f2f2f7'].map((bg) => `<div style="background:${bg}">${c}</div>`))
    .join('');
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.setContent(`<style>body{margin:0;display:grid;grid-template-columns:repeat(2,400px);grid-auto-rows:400px;width:800px}
    div svg{width:400px;height:400px}</style>${cells}`);
  await page.waitForTimeout(300);
  await page.locator('body').screenshot({ path: path.join(out, 'preview.png') });
  await browser.close();
  console.log('written to', out);
})();
