'use strict';
// KAN-129: PantryFlow launcher icons through Expo prebuild (brand package v2, owner-approved 2026-11-29),
// and the display name "PantryFlow" (owner decision 2026-11-29).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const root = path.resolve(__dirname, '..');
const icons = require('../scripts/launcher-icons.cjs');
const appJson = () => JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));

// A minimal PNG encoder (RGBA, no filtering) for synthetic test images.
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (const byte of buf) {
    c = (crc ^ byte) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(width, height, pixel) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) raw.set(pixel(x, y), y * (width * 4 + 1) + 1 + x * 4);
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const transparent = [0, 0, 0, 0];
// A disc of the given colour and radius (in 108-unit grid units) on a transparent square.
const disc = (size, radiusUnits, colour) => png(size, size, (x, y) => {
  const unit = size / 108;
  return Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / unit <= radiusUnits ? colour : transparent;
});

// A rounded square over the whole canvas (corner radius 22 of 108 units), transparent outside it.
const roundedTile = size => png(size, size, (x, y) => {
  const u = size / 108, r = 22 * u, cx = Math.min(Math.max(x + 0.5, r), size - r), cy = Math.min(Math.max(y + 0.5, r), size - r);
  return Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r ? [91, 140, 106, 255] : transparent;
});

function brandFixture({ name = 'PantryFlow', background = '#5B8C6A', foreground, monochrome, icon, legacy, play } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-icons-'));
  fs.mkdirSync(path.join(dir, 'assets/brand'), { recursive: true });
  const write = (file, data) => fs.writeFileSync(path.join(dir, 'assets/brand', file), data);
  write('icon.png', icon ?? png(64, 64, () => [91, 140, 106, 255]));
  write('icon-android-legacy.png', legacy ?? roundedTile(108));
  write('adaptive-foreground.png', foreground ?? disc(108, 30, [246, 245, 241, 255]));
  write('adaptive-monochrome.png', monochrome ?? disc(108, 30, [255, 255, 255, 255]));
  write('play-store-icon.png', play ?? png(512, 512, () => [91, 140, 106, 255]));
  const config = { expo: { name, icon: './assets/brand/icon.png', android: { icon: './assets/brand/icon-android-legacy.png', adaptiveIcon: {
    foregroundImage: './assets/brand/adaptive-foreground.png', monochromeImage: './assets/brand/adaptive-monochrome.png',
    backgroundColor: background } } } };
  return { dir, config };
}

test('the committed app.json and brand images pass every icon check', () => {
  assert.deepEqual(icons.iconConfigProblems(appJson(), root), []);
});

test('the display name is PantryFlow, and the launcher background is the app\'s primary colour', () => {
  const config = appJson();
  assert.equal(config.expo.name, 'PantryFlow');
  assert.equal(config.expo.android.adaptiveIcon.backgroundColor, '#5B8C6A');
  const theme = fs.readFileSync(path.join(root, 'lib/theme.ts'), 'utf8');
  assert.match(theme, /primary: '#5B8C6A'/, 'the icon background follows colors.primary');
});

test('a correct fixture passes; each defect is reported', () => {
  const ok = brandFixture();
  assert.deepEqual(icons.iconConfigProblems(ok.config, ok.dir), []);
  const cases = [
    [brandFixture({ name: 'Pantry Flow' }), /name/],
    [brandFixture({ background: '#F6F5F1' }), /backgroundColor/],
    [brandFixture({ foreground: disc(108, 40, [246, 245, 241, 255]) }), /foreground.*safe/],
    [brandFixture({ monochrome: disc(108, 30, [91, 140, 106, 255]) }), /monochrome.*white/],
    [brandFixture({ monochrome: disc(108, 40, [255, 255, 255, 255]) }), /monochrome.*safe/],
    [brandFixture({ icon: disc(64, 50, [91, 140, 106, 255]) }), /icon.*opaque/],
    [brandFixture({ play: png(500, 500, () => [91, 140, 106, 255]) }), /play.*512/],
    // F1 (KAN-131, owner 2026-11-29): the Android legacy icon has rounded corners, and its round variant is a full circle.
    [brandFixture({ legacy: png(108, 108, () => [91, 140, 106, 255]) }), /legacy.*corners/],
    [brandFixture({ legacy: disc(108, 50, [91, 140, 106, 255]) }), /legacy.*circle/],
  ];
  for (const [fixture, expected] of cases) {
    const problems = icons.iconConfigProblems(fixture.config, fixture.dir);
    assert.ok(problems.some(problem => expected.test(problem)), `${expected}: ${JSON.stringify(problems)}`);
  }
  // Without android.icon, Expo falls back to the full-bleed icon for the legacy icons (F1 again).
  const noLegacyRef = brandFixture();
  delete noLegacyRef.config.expo.android.icon;
  assert.ok(icons.iconConfigProblems(noLegacyRef.config, noLegacyRef.dir).some(p => /android\.icon/.test(p)), 'android.icon must be set');
  const missing = brandFixture();
  fs.rmSync(path.join(missing.dir, 'assets/brand/adaptive-monochrome.png'));
  assert.ok(icons.iconConfigProblems(missing.config, missing.dir).some(p => /adaptive-monochrome\.png.*missing/.test(p)));
});

// What `expo prebuild` generates from that configuration (checked on a real prebuild by
// `node scripts/release-config.cjs inspect`).
function generatedFixture({ drop = [], xml, colour = '#5B8C6A', manifestIcon = true, appName = 'PantryFlow' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-res-'));
  const res = path.join(dir, 'app/src/main/res');
  for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
    fs.mkdirSync(path.join(res, `mipmap-${density}`), { recursive: true });
    for (const file of ['ic_launcher.webp', 'ic_launcher_round.webp', 'ic_launcher_foreground.webp', 'ic_launcher_monochrome.webp']) {
      if (!drop.includes(`${density}/${file}`)) fs.writeFileSync(path.join(res, `mipmap-${density}`, file), 'x');
    }
  }
  fs.mkdirSync(path.join(res, 'mipmap-anydpi-v26'), { recursive: true });
  const adaptive = xml ?? `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/iconBackground"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>
</adaptive-icon>`;
  for (const file of ['ic_launcher.xml', 'ic_launcher_round.xml']) fs.writeFileSync(path.join(res, 'mipmap-anydpi-v26', file), adaptive);
  fs.mkdirSync(path.join(res, 'values'), { recursive: true });
  fs.writeFileSync(path.join(res, 'values/colors.xml'), `<resources><color name="iconBackground">${colour}</color></resources>`);
  fs.writeFileSync(path.join(res, 'values/strings.xml'), `<resources><string name="app_name">${appName}</string></resources>`);
  const attrs = manifestIcon ? 'android:icon="@mipmap/ic_launcher" android:roundIcon="@mipmap/ic_launcher_round"' : 'android:icon="@mipmap/ic_launcher"';
  fs.writeFileSync(path.join(dir, 'app/src/main/AndroidManifest.xml'),
    `<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:label="@string/app_name" ${attrs}/></manifest>`);
  return dir;
}

test('generated resources: a complete prebuild output passes; each gap is reported', () => {
  assert.deepEqual(icons.iconResourceProblems(generatedFixture()), []);
  const cases = [
    [generatedFixture({ drop: ['xxhdpi/ic_launcher_monochrome.webp'] }), /mipmap-xxhdpi.*ic_launcher_monochrome/],
    [generatedFixture({ drop: ['mdpi/ic_launcher_round.webp'] }), /mipmap-mdpi.*ic_launcher_round/],
    [generatedFixture({ xml: '<adaptive-icon><background android:drawable="@color/iconBackground"/><foreground android:drawable="@mipmap/ic_launcher_foreground"/></adaptive-icon>' }), /monochrome/],
    [generatedFixture({ colour: '#FFFFFF' }), /iconBackground/],
    [generatedFixture({ manifestIcon: false }), /roundIcon/],
    [generatedFixture({ appName: 'Pantry Flow' }), /app_name/],
  ];
  for (const [dir, expected] of cases) {
    const problems = icons.iconResourceProblems(dir);
    assert.ok(problems.some(problem => expected.test(problem)), `${expected}: ${JSON.stringify(problems)}`);
  }
});

test('both build workspaces copy the brand assets, so prebuild finds the icons', () => {
  const { APP_FOLDERS } = require('../scripts/release-config.cjs');
  assert.ok(APP_FOLDERS.includes('assets'), 'the release workspace copies assets/');
  const e2e = fs.readFileSync(path.join(root, 'scripts/build-e2e.cjs'), 'utf8');
  assert.match(e2e, /for \(const name of APP_FOLDERS\)/, 'the e2e workspace copies the same folders');
});
