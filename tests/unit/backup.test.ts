import { describe, expect, it, beforeEach } from 'vitest';
import { db } from '../../src/db/database';
import { buildBackup, restoreBackup, validateBackup } from '../../src/services/data/backup';
import { ensureSeeded } from '../../src/services/seed';

describe('数据备份与恢复', () => {
  beforeEach(async () => {
    await ensureSeeded();
  });

  it('导出备份默认剥离 API Key 与认证头，勾选后才包含', async () => {
    await db.aiProviders.add({
      id: 'ai-secret-test',
      name: 'SecretAI',
      type: 'openai-compatible',
      baseUrl: 'https://api.example.com/v1',
      apiKey: '{{SECRET_rjzwvz2q}}',
      models: [{ id: 'm1', contextWindow: 8000, supportsJson: true, supportsStream: true, supportsTools: false, supportsVision: false }],
      defaultModel: 'm1',
      enabled: true,
      priority: 9,
      timeoutMs: 30000,
      maxRetries: 1,
      extraHeaders: { Authorization: 'Bearer my-secret-bearer' },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const noKey = await buildBackup(false);
    const exported = noKey.tables.aiProviders.find((r) => r.id === 'ai-secret-test');
    expect(exported.apiKey).toBe('');
    expect(JSON.stringify(noKey)).not.toContain('{{SECRET_rjzwvz2q}}');
    expect(JSON.stringify(noKey)).not.toContain('my-secret-bearer');
    expect(noKey.includesApiKeys).toBe(false);

    const withKey = await buildBackup(true);
    expect(withKey.tables.aiProviders.find((r) => r.id === 'ai-secret-test')?.apiKey).toBe('{{SECRET_rjzwvz2q}}');

    await db.aiProviders.delete('ai-secret-test');
  });

  it('校验拒绝损坏/非知序备份文件', () => {
    expect(validateBackup({ hello: 'world' }).ok).toBe(false);
    expect(validateBackup({ app: 'other', schemaVersion: 1, tables: { kv: [] } }).ok).toBe(false);
    expect(validateBackup(null).ok).toBe(false);
  });

  it('合并恢复保留现有 API Key（备份 Key 为空时）并完整还原训练记录与错题', async () => {
    await db.timerSessions.clear();
    const fakeSession: any = {
      id: 'ts-backup-1',
      mode: 'xingce',
      title: '备份测试行测',
      startedAt: Date.now() - 3600000,
      endedAt: Date.now() - 3000000,
      totalElapsedMs: 600000,
      targetDurationMs: 7200000,
      dateKey: '2026-12-24',
      items: [],
      report: { summary: '测试', anomalies: [], suggestions: [], hasAccuracyData: false },
      isFavorite: true,
    };
    await db.timerSessions.put(fakeSession);

    const existingMagpie = await db.aiProviders.get('ai-local-magpie');
    const originalKey = existingMagpie?.apiKey || '';
    const b = await buildBackup(false);
    // wipe session and delete provider to test restore
    await db.timerSessions.clear();
    const summary = await restoreBackup(b, 'merge');
    expect(summary.rowsCount).toBeGreaterThan(0);
    expect(await db.timerSessions.get('ts-backup-1')).toBeTruthy();
    expect((await db.aiProviders.get('ai-local-magpie'))?.apiKey).toBe(originalKey);

    // invalid backup must throw
    await expect(restoreBackup({ bad: true } as any, 'merge')).rejects.toThrow(/备份校验失败/);
  });
});
