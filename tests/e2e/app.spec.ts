import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

async function closeOnboardingIfPresent(page: Page) {
  const dialog = page.getByRole('dialog', { name: /开源与隐私说明/ });
  await dialog.waitFor({ state: 'visible', timeout: 6000 }).catch(() => {});
  if (await dialog.isVisible().catch(() => false)) {
    await dialog.getByRole('button', { name: /关闭，开始学习/ }).click();
    await expect(dialog).toBeHidden();
  }
}

test.describe('知序 UI 端到端验收测试（Playwright + Edge）', () => {
  test('首次启动开源弹窗、四栏导航、首页磁悬浮贴纸、排序/隐藏/深色模式与持久化', async ({ page }) => {
    const shots = path.resolve('screenshots');
    fs.mkdirSync(shots, { recursive: true });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: '知序' }).first()).toBeVisible();

    // 1. First-launch open source modal
    const modal = page.getByRole('dialog', { name: /开源与隐私说明/ });
    await expect(modal).toBeVisible();
    await expect(modal).toContainText('免费开源');
    await expect(modal).toContainText('MIT');
    await expect(modal).toContainText('github.com/luo173176/zhixu'); // real open-source repository URL
    await expect(modal.getByRole('button', { name: '查看项目仓库' })).toBeVisible();
    await expect(modal.getByRole('button', { name: '不再提醒' })).toBeVisible();
    await page.screenshot({ path: path.join(shots, '01-onboarding.png') });
    await modal.getByRole('button', { name: '不再提醒' }).click();
    await expect(modal).toBeHidden();

    // 2. Bottom 4-tab navigation
    for (const label of ['首页', '学习', '统计', '我的']) {
      await expect(page.getByTestId('bottom-nav').getByRole('button', { name: label, exact: true })).toBeVisible();
    }

    // 3. Six four-character module stickers present
    for (const id of ['timer', 'idiom', 'news', 'fable', 'logic', 'interview']) {
      await expect(page.getByTestId(`sticker-${id}`)).toBeVisible();
    }
    await page.screenshot({ path: path.join(shots, '02-home-light.png') });

    // 4. Edit mode: reorder & hide/restore persists
    await page.getByTestId('home-edit-toggle').click();
    const gridOrderBefore = await page.locator('.sticker-grid > .sticker').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    await page.getByLabel('下移训练计时').click();
    await page.getByLabel('隐藏面试表达').click();
    await expect(page.getByTestId('sticker-interview')).toHaveClass(/opacity-45/);
    await page.getByTestId('home-edit-toggle').click();
    await expect(page.getByTestId('sticker-interview')).toBeHidden();
    await page.reload();
    await expect(page.getByTestId('sticker-idiom')).toBeVisible();
    await expect(page.getByTestId('sticker-interview')).toBeHidden();
    const gridOrderAfterReload = await page.locator('.sticker-grid > .sticker').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    expect(gridOrderAfterReload[0]).toBe(gridOrderBefore[1]);
    // Restore hidden card
    await page.getByTestId('home-edit-toggle').click();
    await page.getByRole('button', { name: '+ 面试表达' }).click();
    await page.getByTestId('home-edit-toggle').click();
    await expect(page.getByTestId('sticker-interview')).toBeVisible();
  });

  test('首页快捷开始行测、计时工作台切换/暂停/结束报告、统计与首页共用数据、深色模式', async ({ page }) => {
    await page.goto('/');
    await closeOnboardingIfPresent(page);

    // Quick start xingce from sticker
    await page.getByTestId('quick-start-xingce').click();
    await expect(page.getByRole('heading', { name: '训练计时' })).toBeVisible();
    await expect(page.getByTestId('total-elapsed')).toBeVisible();

    // Default 5 major categories only
    await expect(page.locator('[data-testid^="xingce-cat-"]')).toHaveCount(5);
    await page.waitForTimeout(1300);
    await expect(page.getByTestId('total-elapsed')).not.toHaveText('00:00:00');
    await page.getByTestId('xingce-cat-zl').click();
    await expect(page.getByText('资料分析').first()).toBeVisible();
    await page.waitForTimeout(1200);
    await page.getByLabel('当前题型完成数量').fill('20');

    // Pause & resume
    await page.getByRole('button', { name: /暂停整场/ }).click();
    await expect(page.getByRole('button', { name: '继续' })).toBeVisible();
    await page.getByRole('button', { name: '继续' }).click();
    await page.waitForTimeout(800);

    // Finish & save report
    await page.screenshot({ path: path.resolve('screenshots/03-timer-workbench-5cat.png') });
    await page.getByRole('button', { name: /结束.*报告/ }).click();
    await expect(page.getByRole('dialog', { name: '训练计时报告' })).toBeVisible();
    await expect(page.getByRole('dialog')).toContainText('完成 20 题');
    await page.screenshot({ path: path.resolve('screenshots/03-timer-report.png') });
    await page.getByLabel('关闭弹窗').click();

    // Statistics page reads same timerSessions data
    await page.getByTestId('nav-stats').click();
    await expect(page.getByRole('heading', { name: '统计' })).toBeVisible();
    const statsText = await page.getByTestId('stats-total-train').innerText();
    expect(statsText).not.toBe('00分00秒');

    // Home shows non-zero timer count & dark mode
    await page.getByTestId('nav-home').click();
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.screenshot({ path: path.resolve('screenshots/05-home-dark.png') });
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
  });

  test('申论多次进入同一题保留多条作答片段，自由计时多任务与中断恢复', async ({ page }) => {
    await page.goto('/');
    await closeOnboardingIfPresent(page);

    // Enter timer via study tab
    await page.getByTestId('nav-study').click();
    await page.getByTestId('study-module-timer').click();
    await page.getByRole('button', { name: '申论训练', exact: true }).click();

    // Ensure clean state if previous test left an idle xingce session
    if (await page.getByRole('button', { name: /新建并进入申论训练工作台/ }).isVisible().catch(() => false)) {
      await page.getByRole('button', { name: /新建并进入申论训练工作台/ }).click();
    }
    await expect(page.getByTestId('shenlun-q-sl-q1')).toBeVisible();
    await page.getByTestId('total-elapsed').waitFor();

    // Start timer if idle
    const startBtn = page.getByRole('button', { name: '开始', exact: true });
    if (await startBtn.isVisible().catch(() => false)) await startBtn.click();
    await page.waitForTimeout(1100);
    await page.getByTestId('shenlun-q-sl-q2').click();
    await page.waitForTimeout(1100);
    await page.getByTestId('shenlun-q-sl-q1').click();
    await page.waitForTimeout(1200);

    // All 5 question rows + timer + current card visible in ONE screen without vertical page scroll
    await expect(page.getByTestId('shenlun-workbench').locator('[data-testid^="shenlun-q-"]')).toHaveCount(5);
    await expect(page.getByText(/进入作答记录（共 [2-9] 次/)).toBeVisible();
    const fit = await page.evaluate(() => ({ scrollH: document.documentElement.scrollHeight, innerH: window.innerHeight }));
    expect(fit.scrollH).toBeLessThanOrEqual(fit.innerH + 8);
    for (const qid of ['sl-q1', 'sl-q2', 'sl-q3', 'sl-q4', 'sl-q5']) {
      await expect(page.getByTestId(`shenlun-q-${qid}`)).toBeInViewport();
    }
    await page.screenshot({ path: path.resolve('screenshots/04-shenlun-visits.png') });

    await page.getByRole('button', { name: /结束.*报告/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: /每次进入与离开时间记录/ }).click();
    await expect(page.getByText(/第一题.*第 2 次/)).toBeVisible();
    await page.getByLabel('关闭弹窗').click();

    // Reload mid-session recovery test: start a fresh free timer, run 3s, reload
    await page.getByRole('button', { name: '自由计时', exact: true }).click();
    if (await page.getByRole('button', { name: '进入自由计时' }).isVisible().catch(() => false)) {
      await page.getByRole('button', { name: '进入自由计时' }).click();
    }
    const stBtn = page.getByRole('button', { name: '开始', exact: true });
    if (await stBtn.isVisible().catch(() => false)) await stBtn.click();
    await page.waitForTimeout(2600);
    await page.reload();
    await closeOnboardingIfPresent(page);
    await expect(page.getByTestId('sticker-timer')).toBeVisible();
    await page.getByTestId('sticker-timer').click();
    await expect(page.getByRole('heading', { name: '训练计时' })).toBeVisible();
    // Free session is recovered in background tab; tap cross-mode banner to open Free workbench
    await page.getByText(/点此切回工作台/).click();
    await expect(page.getByText(/已恢复上次意外中断前的可验证计时/)).toBeVisible();
  });

  test('六大模块页面独立打开、AI/搜索渠道管理与退役提示、数据导出导入', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('pageerror', (e) => consoleErrors.push(e.message));

    await page.goto('/');
    await closeOnboardingIfPresent(page);

    // Open each AI module via study page -> shows honest empty or content without crash
    for (const [name, testIdOrLabel] of [
      ['成语辨析', '成语辨析'],
      ['时政日报', '时政日报'],
      ['概念寓言', '概念寓言'],
      ['逻辑训练', '逻辑训练'],
      ['面试表达', '面试表达'],
    ] as const) {
      await page.getByTestId('nav-study').click();
      const modId = { 成语辨析: 'idiom', 时政日报: 'news', 概念寓言: 'fable', 逻辑训练: 'logic', 面试表达: 'interview' }[name]!;
      await page.getByTestId(`study-module-${modId}`).click();
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
      await expect(page.getByText(/尚未生成|核心区别|今日精选|寓言|完整推理|题意分析/).first()).toBeVisible();
    }

    // AI settings add & delete custom provider
    await page.getByTestId('nav-me').click();
    await page.getByRole('button', { name: /AI 渠道管理/ }).click();
    await page.getByRole('button', { name: '新增', exact: true }).click();
    const aiDialog = page.getByRole('dialog');
    await aiDialog.getByPlaceholder('例如：我的 DeepSeek').fill('E2E 临时测试渠道');
    await aiDialog.getByPlaceholder('https://api.example.com/v1').fill('http://127.0.0.1:9/v1');
    await aiDialog.getByRole('button', { name: '保存配置' }).click();
    await expect(page.getByText('E2E 临时测试渠道')).toBeVisible();
    page.once('dialog', (d) => d.accept());
    await page.getByLabel('删除E2E 临时测试渠道').click();
    await expect(page.getByText('E2E 临时测试渠道')).toBeHidden({ timeout: 5000 });

    // Search settings catalog & retired Bing API
    await page.getByTestId('nav-me').click();
    await page.getByRole('button', { name: /搜索渠道管理/ }).click();
    await page.getByRole('button', { name: '添加渠道' }).click();
    await expect(page.getByText('Bing Web Search API（微软官方搜索 API）')).toBeVisible();
    await expect(page.getByRole('button', { name: '已退役不可添加' })).toBeDisabled();
    await page.screenshot({ path: path.resolve('screenshots/06-search-catalog.png') });
    await page.getByLabel('关闭弹窗').click();

    // Data backup export produces a real download file & restore merge succeeds
    await page.getByTestId('nav-me').click();
    await page.getByRole('button', { name: /数据导出与备份恢复/ }).click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('backup-export-btn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^zhixu-backup-.*\.json$/);
    const dlPath = await download.path();
    const content = JSON.parse(fs.readFileSync(dlPath!, 'utf8'));
    expect(content.app).toBe('zhixu');
    expect(content.includesApiKeys).toBe(false);
    for (const p of content.tables.aiProviders) expect(p.apiKey).toBe('');

    await page.locator('textarea').fill(JSON.stringify(content));
    await page.getByTestId('backup-restore-btn').click();
    await expect(page.getByText(/恢复完成/)).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });

  test('检查新版本功能：模拟新版本检测/红点/日志/下载确认与限流错误提示', async ({ page }) => {
    // Intercept GitHub Releases API with a controlled response (mocked network, clearly labeled)
    let mode: 'newer' | 'rate-limit' = 'newer';
    await page.route('https://api.github.com/repos/luo173176/zhixu/releases**', async (route) => {
      if (mode === 'rate-limit') {
        await route.fulfill({ status: 403, headers: { 'x-ratelimit-remaining': '0', 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'API rate limit exceeded' }) });
      } else {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            tag_name: 'v99.0.0',
            name: '知序 v99.0.0 测试发布',
            body: '## 更新内容\n- 自动化测试新版本日志',
            html_url: 'https://github.com/luo173176/zhixu/releases/tag/v99.0.0',
            prerelease: false,
            published_at: '2026-12-24T08:00:00Z',
            assets: [{ name: 'zhixu-99.0.0.apk', browser_download_url: 'https://github.com/luo173176/zhixu/releases/download/v99.0.0/zhixu-99.0.0.apk' }],
          }),
        });
      }
    });

    await page.goto('/');
    await closeOnboardingIfPresent(page);
    await page.getByTestId('nav-me').click();
    await expect(page.getByTestId('update-checker-card')).toBeVisible();

    await page.getByTestId('check-update-btn').click();
    await expect(page.getByTestId('update-available-box')).toBeVisible();
    await expect(page.getByTestId('update-available-box')).toContainText('v99.0.0');

    await page.getByRole('button', { name: /查看更新日志/ }).click();
    await expect(page.getByText('自动化测试新版本日志')).toBeVisible();

    await page.getByTestId('download-apk-btn').click();
    await expect(page.getByRole('dialog', { name: '下载新版本 APK' })).toBeVisible();
    await expect(page.getByRole('dialog')).toContainText('zhixu-99.0.0.apk');
    await page.getByRole('dialog').getByRole('button', { name: '取消' }).click();

    // Navigate home & check red dot on 我的 tab, then go back and test rate-limit error state
    await page.getByTestId('nav-home').click();
    await expect(page.getByTestId('nav-update-dot')).toBeVisible();
    await page.getByTestId('nav-me').click();
    mode = 'rate-limit';
    await page.getByTestId('check-update-btn').click();
    await expect(page.getByTestId('update-error-box')).toBeVisible();
    await expect(page.getByTestId('update-error-box')).toContainText('频率已达上限');
    await expect(page.getByRole('button', { name: '直接打开发布页' })).toBeVisible();
  });

  test('Apple HIG 细节：悬浮玻璃 Tab Bar、aria-current、44px 图标按钮命中区与减弱动态效果模式', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await closeOnboardingIfPresent(page);

    const nav = page.getByTestId('bottom-nav');
    await expect(nav).toBeVisible();
    const box = await nav.boundingBox();
    expect(box).toBeTruthy();
    // Floating capsule does not touch side screen edges (12px margin)
    expect(box!.x).toBeGreaterThanOrEqual(10);
    expect(box!.y).toBeLessThan(915);

    await expect(page.getByTestId('nav-home')).toHaveAttribute('aria-current', 'page');

    // Theme toggle icon-only button on Home has >= 44x44 hit region
    const themeBox = await page.getByTestId('theme-toggle').boundingBox();
    expect(themeBox!.width).toBeGreaterThanOrEqual(44);
    expect(themeBox!.height).toBeGreaterThanOrEqual(44);

    await page.getByTestId('nav-study').click();
    await expect(page.getByTestId('nav-study')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('nav-home')).not.toHaveAttribute('aria-current', 'page');
  });
});
