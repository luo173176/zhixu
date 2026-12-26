import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

function srgbLum(hex: string): number {
  const h = hex.replace('#', '');
  const ch = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function contrast(a: string, b: string): number {
  const l1 = srgbLum(a);
  const l2 = srgbLum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe('Apple HIG 视觉可访问性守护（对比度与最小字号）', () => {
  it('浅色与深色语义令牌的所有文字/背景组合均达到 WCAG 4.5:1', () => {
    const L = {
      bg: '#F2F2F7', surface: '#FFFFFF', soft: '#F5F6FA', ink: '#14181F', sec: '#4A5260', muted: '#5B6472',
      accentText: '#154CB5', accentFill: '#1554C0', accentContrast: '#FFFFFF', accentSoft: '#E8EFFC',
      cin: '#B3261E', cinSoft: '#FCEAE8', gold: '#7A4D00', goldSoft: '#FFF3D6',
    };
    const D = {
      bg: '#0E1117', surface: '#1A1E27', soft: '#252B38', ink: '#F3F5F9', sec: '#C5CEDA', muted: '#9CA7B6',
      accentText: '#8DB4FF', accentFill: '#2A62D6', accentContrast: '#FFFFFF', accentSoft: '#1B2E52',
      cin: '#FF9B91', cinSoft: '#40201E', gold: '#FFD27A', goldSoft: '#3B2F16',
    };
    for (const p of [L, D]) {
      const pairs: Array<[string, string]> = [
        [p.ink, p.surface], [p.ink, p.bg], [p.ink, p.soft],
        [p.sec, p.surface], [p.sec, p.bg], [p.sec, p.soft],
        [p.muted, p.surface], [p.muted, p.bg], [p.muted, p.soft],
        [p.accentText, p.surface], [p.accentText, p.accentSoft], [p.accentText, p.soft],
        [p.accentContrast, p.accentFill],
        [p.cin, p.cinSoft], [p.cin, p.surface], [p.gold, p.goldSoft],
      ];
      for (const [fg, bg] of pairs) {
        expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('源码中不再出现低于 11pt 最小字号下限的 text-[10px] 或更小任意字号类', () => {
    function walk(dir: string, out: string[] = []): string[] {
      for (const f of fs.readdirSync(dir)) {
        const p = path.join(dir, f);
        if (fs.statSync(p).isDirectory()) walk(p, out);
        else if (p.endsWith('.tsx') || p.endsWith('.ts')) out.push(p);
      }
      return out;
    }
    for (const file of walk('src')) {
      const text = fs.readFileSync(file, 'utf8');
      expect(text).not.toContain('text-[10px]');
      expect(text).not.toContain('text-[9px]');
    }
  });

  it('全局 CSS 包含减弱动态效果、降低透明度与高对比度适配以及 44px 图标按钮类', () => {
    const css = fs.readFileSync('src/index.css', 'utf8');
    expect(css).toContain('prefers-reduced-motion');
    expect(css).toContain('prefers-reduced-transparency');
    expect(css).toContain('prefers-contrast: more');
    expect(css).toMatch(/\.icon-btn\s*\{[^}]*min-width:\s*44px/);
  });
});
