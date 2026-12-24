import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pubDir = path.join(root, 'public');
fs.mkdirSync(pubDir, { recursive: true });

const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="112" fill="#2F5D50"/>
  <rect x="28" y="28" width="456" height="456" rx="92" fill="none" stroke="#E8F0EB" stroke-opacity="0.18" stroke-width="6"/>
  <text x="256" y="346" text-anchor="middle" font-family="'Songti SC','STSong','Noto Serif SC',SimSun,serif" font-size="272" font-weight="700" fill="#F6F4EF">知</text>
  <circle cx="398" cy="392" r="26" fill="#D9B56A"/>
</svg>`;
fs.writeFileSync(path.join(pubDir, 'icon.svg'), iconSvg, 'utf8');

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage();

async function renderPng(size, innerSvg, outPath) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;padding:0;background:transparent;overflow:hidden">${innerSvg}</body></html>`);
  await page.screenshot({ path: outPath, omitBackground: true });
}

const resDir = path.join(root, 'android/app/src/main/res');
const targets = [
  { dir: 'mipmap-mdpi', size: 48 },
  { dir: 'mipmap-hdpi', size: 72 },
  { dir: 'mipmap-xhdpi', size: 96 },
  { dir: 'mipmap-xxhdpi', size: 144 },
  { dir: 'mipmap-xxxhdpi', size: 192 },
];

for (const t of targets) {
  const dir = path.join(resDir, t.dir);
  fs.mkdirSync(dir, { recursive: true });
  await renderPng(t.size, iconSvg.replace('width="512" height="512"', `width="${t.size}" height="${t.size}"`), path.join(dir, 'ic_launcher.png'));
  await renderPng(t.size, iconSvg.replace('width="512" height="512"', `width="${t.size}" height="${t.size}"`), path.join(dir, 'ic_launcher_round.png'));
  // Adaptive foreground icon: transparent canvas with centered smaller mark so adaptive mask crops nicely
  const fgSize = Math.round(t.size * 2.25);
  const inner = `<svg xmlns="http://www.w3.org/2000/svg" width="${fgSize}" height="${fgSize}" viewBox="0 0 512 512"><g transform="translate(108,108) scale(0.58)"><rect width="512" height="512" rx="112" fill="#2F5D50"/><text x="256" y="346" text-anchor="middle" font-family="'Songti SC','STSong',SimSun,serif" font-size="272" font-weight="700" fill="#F6F4EF">知</text></g></svg>`;
  await renderPng(fgSize, inner, path.join(dir, 'ic_launcher_foreground.png'));
}

await browser.close();
console.log('Generated Zhixu branded icons for Android mipmaps and web icon.svg');
