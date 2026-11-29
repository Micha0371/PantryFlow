'use strict';
// KAN-129: the launcher icons and display name, checked twice.
// - iconConfigProblems: app.json and the brand images it points to (tests/launcher-icons.test.cjs).
// - iconResourceProblems: what `expo prebuild` generated from them, on a real prebuild in
//   `node scripts/release-config.cjs inspect`.
// Source of the images: brand package v2 (owner-approved 2026-11-29), see assets/brand/README.md.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const BRAND = {
  name: 'PantryFlow',                 // owner decision 2026-11-29 (was "Pantry Flow")
  background: '#5B8C6A',              // lib/theme.ts colors.primary
  icon: './assets/brand/icon.png',  // full bleed: also the future iOS icon
  legacy: './assets/brand/icon-android-legacy.png',  // Android 7 legacy icons: rounded (KAN-131 F1)
  foreground: './assets/brand/adaptive-foreground.png',
  monochrome: './assets/brand/adaptive-monochrome.png',
  play: './assets/brand/play-store-icon.png',
};
// Android shows at least the circle of 66 units around the centre of the 108-unit adaptive layer.
const SAFE_RADIUS_UNITS = 33;
const DENSITIES = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
const GENERATED = ['ic_launcher.webp', 'ic_launcher_round.webp', 'ic_launcher_foreground.webp', 'ic_launcher_monochrome.webp'];

// A small PNG decoder (8-bit RGB or RGBA, non-interlaced), enough for the brand images.
function readPng(file) {
  const data = fs.readFileSync(file);
  if (data.readUInt32BE(0) !== 0x89504e47) throw new Error(`${file} is not a PNG`);
  let pos = 8, width = 0, height = 0, channels = 0;
  const idat = [];
  while (pos < data.length) {
    const length = data.readUInt32BE(pos);
    const type = data.toString('ascii', pos + 4, pos + 8);
    const body = data.subarray(pos + 8, pos + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      const [depth, colour, , , interlace] = body.subarray(8, 13);
      if (depth !== 8 || ![2, 6].includes(colour) || interlace !== 0) throw new Error(`${file}: unsupported PNG format`);
      channels = colour === 6 ? 4 : 3;
    } else if (type === 'IDAT') idat.push(body);
    pos += 12 + length;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? pixels[y * stride + x - channels] : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? pixels[(y - 1) * stride + x - channels] : 0;
      let value = line[x];
      if (filter === 1) value += a;
      else if (filter === 2) value += b;
      else if (filter === 3) value += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        value += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      pixels[y * stride + x] = value & 255;
    }
  }
  const at = (x, y) => {
    const i = (y * width + x) * channels;
    return [pixels[i], pixels[i + 1], pixels[i + 2], channels === 4 ? pixels[i + 3] : 255];
  };
  return { width, height, at };
}

function scan(image, visit) {
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) visit(x, y, image.at(x, y));
}

// The furthest visible pixel from the centre, in 108-unit grid units.
function furthestVisible(image) {
  const unit = image.width / 108;
  let furthest = 0;
  scan(image, (x, y, [, , , alpha]) => {
    if (alpha > 8) furthest = Math.max(furthest, Math.hypot(x + 0.5 - image.width / 2, y + 0.5 - image.height / 2) / unit);
  });
  return furthest;
}

function opaque(image) {
  let all = true;
  scan(image, (x, y, [, , , alpha]) => { if (alpha < 255) all = false; });
  return all;
}

function iconConfigProblems(config, root) {
  const expo = config.expo || {};
  const adaptive = expo.android?.adaptiveIcon || {};
  const problems = [];
  if (expo.name !== BRAND.name) problems.push(`name is ${JSON.stringify(expo.name)}, expected ${JSON.stringify(BRAND.name)}`);
  if (adaptive.backgroundColor !== BRAND.background) problems.push(`android.adaptiveIcon.backgroundColor is ${adaptive.backgroundColor}, expected ${BRAND.background}`);
  const refs = [['icon', expo.icon, BRAND.icon], ['android.icon', expo.android?.icon, BRAND.legacy], ['android.adaptiveIcon.foregroundImage', adaptive.foregroundImage, BRAND.foreground],
    ['android.adaptiveIcon.monochromeImage', adaptive.monochromeImage, BRAND.monochrome]];
  for (const [key, value, expected] of refs) if (value !== expected) problems.push(`${key} is ${value}, expected ${expected}`);
  const load = rel => {
    const file = path.join(root, rel);
    if (!fs.existsSync(file)) { problems.push(`${rel} is missing`); return null; }
    return readPng(file);
  };
  const icon = load(BRAND.icon);
  if (icon && !opaque(icon)) problems.push('icon: the legacy icon must be fully opaque');
  if (icon && icon.width !== icon.height) problems.push('icon: must be square');
  // Expo makes the Android legacy square and round icons from android.icon. Rounded corners on the
  // square; the round one is cut as the inscribed circle, which must be fully covered.
  const legacy = load(BRAND.legacy);
  if (legacy) {
    const last = legacy.width - 1;
    const corners = [[0, 0], [last, 0], [0, last], [last, last]].map(([x, y]) => legacy.at(x, y)[3]);
    if (legacy.width !== legacy.height) problems.push('android legacy icon: must be square');
    if (corners.some(alpha => alpha > 0)) problems.push('android legacy icon: corners must be transparent (rounded corners)');
    let gaps = 0;
    const radius = legacy.width / 2 - 1;
    scan(legacy, (x, y, [, , , alpha]) => {
      if (Math.hypot(x + 0.5 - legacy.width / 2, y + 0.5 - legacy.height / 2) <= radius && alpha < 255) gaps++;
    });
    if (gaps) problems.push(`android legacy icon: ${gaps} pixels inside the inscribed circle are not opaque, so the round icon would have gaps`);
  }
  const foreground = load(BRAND.foreground);
  if (foreground) {
    const r = furthestVisible(foreground);
    if (foreground.width !== foreground.height) problems.push('adaptive foreground: must be square');
    if (r > SAFE_RADIUS_UNITS) problems.push(`adaptive foreground: visible pixels reach ${r.toFixed(1)} units, outside the ${SAFE_RADIUS_UNITS}-unit safe zone`);
  }
  const monochrome = load(BRAND.monochrome);
  if (monochrome) {
    let coloured = 0;
    scan(monochrome, (x, y, [red, green, blue, alpha]) => { if (alpha > 8 && Math.min(red, green, blue) < 245) coloured++; });
    if (coloured) problems.push(`adaptive monochrome: ${coloured} visible pixels are not white (Android tints a white mask)`);
    const r = furthestVisible(monochrome);
    if (r > SAFE_RADIUS_UNITS) problems.push(`adaptive monochrome: visible pixels reach ${r.toFixed(1)} units, outside the ${SAFE_RADIUS_UNITS}-unit safe zone`);
  }
  const play = load(BRAND.play);
  if (play && (play.width !== 512 || play.height !== 512)) problems.push(`play store icon: ${play.width}x${play.height}, expected 512x512`);
  if (play && !opaque(play)) problems.push('play store icon: must be fully opaque');
  return problems;
}

// androidDir: the generated `android` folder of a prebuild.
function iconResourceProblems(androidDir) {
  const res = path.join(androidDir, 'app/src/main/res');
  const problems = [];
  for (const density of DENSITIES) {
    for (const file of GENERATED) {
      if (!fs.existsSync(path.join(res, `mipmap-${density}`, file))) problems.push(`mipmap-${density}/${file} was not generated`);
    }
  }
  for (const file of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
    const xmlPath = path.join(res, 'mipmap-anydpi-v26', file);
    if (!fs.existsSync(xmlPath)) { problems.push(`mipmap-anydpi-v26/${file} was not generated`); continue; }
    const xml = fs.readFileSync(xmlPath, 'utf8');
    if (!/<background android:drawable="@color\/iconBackground"\s*\/>/.test(xml)) problems.push(`mipmap-anydpi-v26/${file}: background is not @color/iconBackground`);
    if (!/<foreground android:drawable="@mipmap\/ic_launcher_foreground"\s*\/>/.test(xml)) problems.push(`mipmap-anydpi-v26/${file}: no foreground layer`);
    if (!/<monochrome android:drawable="@mipmap\/ic_launcher_monochrome"\s*\/>/.test(xml)) problems.push(`mipmap-anydpi-v26/${file}: no monochrome layer (themed icon)`);
  }
  const colors = path.join(res, 'values/colors.xml');
  const colour = fs.existsSync(colors) && fs.readFileSync(colors, 'utf8').match(/<color name="iconBackground">([^<]*)<\/color>/);
  if (!colour || colour[1].toUpperCase() !== BRAND.background) problems.push(`values/colors.xml: iconBackground is ${colour ? colour[1] : 'missing'}, expected ${BRAND.background}`);
  const strings = path.join(res, 'values/strings.xml');
  const appName = fs.existsSync(strings) && fs.readFileSync(strings, 'utf8').match(/<string name="app_name">([^<]*)<\/string>/);
  if (!appName || appName[1] !== BRAND.name) problems.push(`values/strings.xml: app_name is ${appName ? appName[1] : 'missing'}, expected ${BRAND.name}`);
  const manifestPath = path.join(androidDir, 'app/src/main/AndroidManifest.xml');
  const manifest = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath, 'utf8') : '';
  const application = manifest.match(/<application\b[^>]*>/)?.[0] || '';
  if (!/android:icon="@mipmap\/ic_launcher"/.test(application)) problems.push('manifest: application android:icon is not @mipmap/ic_launcher');
  if (!/android:roundIcon="@mipmap\/ic_launcher_round"/.test(application)) problems.push('manifest: application android:roundIcon is not @mipmap/ic_launcher_round');
  return problems;
}

module.exports = { BRAND, SAFE_RADIUS_UNITS, readPng, iconConfigProblems, iconResourceProblems };
