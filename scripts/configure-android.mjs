// Applies our name, icon, splash and version to the freshly generated android/ folder.
import { readFileSync, writeFileSync, rmSync, readdirSync, existsSync } from 'node:fs';

const [build = '1'] = process.argv.slice(2);
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const app = 'android/app';
const res = `${app}/src/main/res`;

function patch(file, from, to) {
  const text = readFileSync(file, 'utf8');
  if (!from.test(text)) throw new Error(`${file}: ${from} not found`);
  writeFileSync(file, text.replace(from, to));
}

patch(`${app}/build.gradle`, /versionCode 1\b/, `versionCode ${Number(build)}`);
patch(`${app}/build.gradle`, /versionName "1\.0"/, `versionName "${version}.${Number(build)}"`);
patch(`${app}/src/main/AndroidManifest.xml`, /android:launchMode="singleTask"/,
  'android:launchMode="singleTask"\n            android:screenOrientation="portrait"');

// Dark system bars to match the game.
patch(`${res}/values/styles.xml`, /<item name="android:background">@null<\/item>/,
  '<item name="android:background">@null</item>\n        <item name="android:windowBackground">@drawable/splash</item>');

for (const dir of readdirSync(res)) {
  if (dir.startsWith('drawable') && existsSync(`${res}/${dir}/splash.png`)) rmSync(`${res}/${dir}/splash.png`);
  if (/^mipmap-.*dpi$/.test(dir)) rmSync(`${res}/${dir}`, { recursive: true });
}

const ns = 'xmlns:android="http://schemas.android.com/apk/res/android"';
writeFileSync(`${res}/drawable/splash.xml`,
  `<shape ${ns} android:shape="rectangle"><solid android:color="#101A2E"/></shape>\n`);
const bar = (x, y, h, color) =>
  `  <path android:fillColor="${color}" android:pathData="M${x},${y}h9v${h}h-9z"/>\n`;
writeFileSync(`${res}/drawable/sur_icon.xml`,
  `<vector ${ns} android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">\n` +
  bar(31, 44, 18, '#EF476F') + bar(43, 32, 30, '#FFD166') + bar(55, 50, 12, '#06D6A0') + bar(67, 38, 24, '#4CC9F0') +
  '  <path android:fillColor="#FFFFFF" android:pathData="M30,68h47v4h-47z"/>\n</vector>\n');
writeFileSync(`${res}/drawable/sur_icon_bg.xml`,
  `<shape ${ns} android:shape="rectangle"><solid android:color="#101A2E"/></shape>\n`);
for (const name of ['ic_launcher', 'ic_launcher_round']) {
  writeFileSync(`${res}/mipmap-anydpi-v26/${name}.xml`,
    `<adaptive-icon ${ns}>\n  <background android:drawable="@drawable/sur_icon_bg"/>\n  <foreground android:drawable="@drawable/sur_icon"/>\n</adaptive-icon>\n`);
}
