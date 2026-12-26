import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

/**
 * 知序「三简成序」应用图标生成脚本
 * 对照 Apple HIG app-icons：
 *  - Layer design：前景纯透明底实心矢量形状，背景全出血不透明；不烘入阴影、高光、发光。
 *  - Icon shape：方形位图不预画圆角，由系统裁切；内容居中处于安全区。
 *  - Design：无文字，少量实心叠放形状（三枚有序简册 + 一枚琥珀书签）。
 *  - Visual effects / Appearances：同一几何结构适配浅色、深色与单色外观。
 * Android 自适应图标换算：前景画布 108dp，可视安全圆直径 72dp（占画布 66.67%）。
 * 主图形在 1024 画布上宽约 640（62.5%），在前景画布按 scale=0.68 绘制后占 42.5%，即最终可视圆形的 63.7%，不裁切且大小饱满。
 */
const root = process.cwd();
const pubDir = path.join(root, 'public');
fs.mkdirSync(pubDir, { recursive: true });

const BG_LIGHT = '#1554C0';
const BG_DARK = '#0D2B66';
const SLAT_LIGHTS = ['#D9E7FF', '#ECF3FF', '#FFFFFF'];

function foregroundGroup(lights = SLAT_LIGHTS, accent = '#FFB020', scale = 1, dy = 20) {
  const cx = 512, cy = 512;
  const slats = [
    { x: 192, w: 176, top: 332 },
    { x: 424, w: 176, top: 272 },
    { x: 656, w: 176, top: 212 },
  ];
  const bottom = 788;
  const slatSvg = slats
    .map((s, i) => `<rect x="${s.x}" y="${s.top}" width="${s.w}" height="${bottom - s.top}" rx="38" fill="${lights[i] || lights[0]}"/>`)
    .join('');
  const bookmark = `<path d="M 468 180 Q 468 166 482 166 L 638 166 Q 652 166 652 180 L 652 636 L 560 562 L 468 636 Z" fill="${accent}"/>`;
  return `<g transform="translate(${cx},${cy + dy * scale}) scale(${scale}) translate(${-cx},${-cy})">${slatSvg}${bookmark}</g>`;
}

function squareLegacySvg(size, bg = BG_LIGHT) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024"><rect width="1024" height="1024" fill="${bg}"/>${foregroundGroup()}</svg>`;
}
function roundLegacySvg(size, bg = BG_LIGHT) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024"><circle cx="512" cy="512" r="512" fill="${bg}"/>${foregroundGroup()}</svg>`;
}
function adaptiveForegroundSvg(size) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">${foregroundGroup(SLAT_LIGHTS, '#FFB020', 0.68, 0)}</svg>`;
}

const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 1024 1024"><rect width="1024" height="1024" rx="220" fill="${BG_LIGHT}"/>${foregroundGroup()}</svg>`;
fs.writeFileSync(path.join(pubDir, 'icon.svg'), faviconSvg, 'utf8');
fs.writeFileSync(path.join(root, 'docs/icon.svg'), faviconSvg, 'utf8');

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage();
async function renderPng(size, innerSvg, outPath) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<!doctype html><html><body style="margin:0;padding:0;background:transparent;overflow:hidden">${innerSvg}</body></html>`);
  await page.screenshot({ path: outPath, omitBackground: true });
}

const resDir = path.join(root, 'android/app/src/main/res');
fs.writeFileSync(path.join(resDir, 'values/ic_launcher_background.xml'), `<resources>\n    <color name="ic_launcher_background">${BG_LIGHT}</color>\n</resources>\n`, 'utf8');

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
  await renderPng(t.size, squareLegacySvg(t.size), path.join(dir, 'ic_launcher.png'));
  await renderPng(t.size, roundLegacySvg(t.size), path.join(dir, 'ic_launcher_round.png'));
  // Adaptive foreground canvas size matches Android density buckets (108dp at each density)
  await renderPng(t.size * 2.25, adaptiveForegroundSvg(t.size * 2.25), path.join(dir, 'ic_launcher_foreground.png'));
}

// Clean comparison + appearance + simulated adaptive mask preview sheet
await page.setViewportSize({ width: 1220, height: 820 });
const oldSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="108" height="108" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#2F5D50"/><rect x="28" y="28" width="456" height="456" rx="92" fill="none" stroke="#E8F0EB" stroke-opacity="0.18" stroke-width="6"/><text x="256" y="346" text-anchor="middle" font-family="SimSun,serif" font-size="272" font-weight="700" fill="#F6F4EF">知</text><circle cx="398" cy="392" r="26" fill="#D9B56A"/></svg>`;
const cell = (label, inner, bg = '#FFFFFF', labelColor = '#334155') =>
  `<div style="display:flex;flex-direction:column;align-items:center;justify-content:space-between;gap:10px;background:${bg};padding:18px 16px;border-radius:20px;min-width:145px;"><div style="display:flex;align-items:center;justify-content:center;min-height:116px;">${inner}</div><div style="font:600 13px sans-serif;color:${labelColor};text-align:center;">${label}</div></div>`;

const flatIcon = (s, bg = BG_LIGHT) => `<svg width="${s}" height="${s}" viewBox="0 0 1024 1024"><rect width="1024" height="1024" fill="${bg}"/>${foregroundGroup()}</svg>`;
// Simulated Android adaptive icon on 108dp canvas (1080px SVG) with circle / squircle mask
const adaptiveSim = (px, shape = 'circle') => {
  const r = shape === 'circle' ? 540 : 220;
  return `<svg width="${px}" height="${px}" viewBox="0 0 1080 1080">
    <defs><clipPath id="m-${shape}-${px}"><rect x="0" y="0" width="1080" height="1080" rx="${r}"/></clipPath></defs>
    <g clip-path="url(#m-${shape}-${px})"><rect width="1080" height="1080" fill="${BG_LIGHT}"/><g transform="translate(0,0) scale(1.0546875)">${foregroundGroup(SLAT_LIGHTS, '#FFB020', 0.68, 0)}</g></g>
  </svg>`;
};

await page.setContent(`<!doctype html><html><body style="margin:0;background:#F2F4F8;font-family:-apple-system,'PingFang SC',sans-serif;padding:28px;color:#14181F;">
  <h2 style="margin:0 0 20px;font-weight:700;font-size:22px;">知序 v1.2.0 应用图标「三简成序」· 对比与外观预览</h2>
  <div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:20px;">
    ${cell('旧图标（宋体字+细框+小圆点）', oldSvg)}
    ${cell('新图标 108px', flatIcon(108))}
    ${cell('新图标 72px', flatIcon(72))}
    ${cell('新图标 48px', flatIcon(48))}
    ${cell('新图标 32px', flatIcon(32))}
    ${cell('安卓自适应 · 圆形遮罩（模拟）', adaptiveSim(108, 'circle'))}
    ${cell('安卓自适应 · 圆角方遮罩（模拟）', adaptiveSim(108, 'squircle'))}
  </div>
  <div style="display:flex;gap:16px;flex-wrap:wrap;">
    ${cell('默认浅色壁纸上的效果', flatIcon(104), '#FFFFFF')}
    ${cell('深色外观（同结构深蓝底）', `<svg width="104" height="104" viewBox="0 0 1024 1024"><rect width="1024" height="1024" fill="${BG_DARK}"/>${foregroundGroup()}</svg>`, '#1A1E27', '#F3F5F9')}
    ${cell('深色壁纸衬托效果', flatIcon(104), '#0E1117', '#F3F5F9')}
    ${cell('单色 Tinted 外观（纯剪影层次）', `<svg width="104" height="104" viewBox="0 0 1024 1024"><rect width="1024" height="1024" rx="200" fill="#E4E7EE"/>${foregroundGroup(['#46536B','#5B6983','#2F3B52'], '#2F3B52')}</svg>`, '#F5F6FA')}
    ${cell('网页 favicon（圆角 SVG）', `<img src="data:image/svg+xml;utf8,${encodeURIComponent(faviconSvg)}" style="width:104px;height:104px"/>`)}
  </div>
</body></html>`);
await page.screenshot({ path: path.join(root, 'docs/icon-preview-v1.2.0.png') });

await browser.close();
console.log('Regenerated icons with exact adaptive safe-zone math.');
