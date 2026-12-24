import { db } from '../../db/database';
import { ensureSeeded } from '../seed';

export interface BackupPayload {
  app: 'zhixu';
  schemaVersion: 1;
  exportedAt: string;
  includesApiKeys: boolean;
  tables: Record<string, any[]>;
}

const EXPORT_TABLES = [
  'kv',
  'aiProviders',
  'searchProviders',
  'dailyContents',
  'favorites',
  'wrongQuestions',
  'studyRecords',
  'timerSessions',
  'timerTemplates',
  'tasks',
] as const;

export function sanitizeProviderSecrets<T extends Record<string, any>>(row: T): T {
  const copy: Record<string, any> = { ...row };
  copy.apiKey = '';
  const scrubHeadersObj = (h: Record<string, any>) => {
    const out: Record<string, any> = {};
    for (const k of Object.keys(h)) if (!/auth|key|token|cookie|secret/i.test(k)) out[k] = h[k];
    return out;
  };
  if (copy.extraHeaders && typeof copy.extraHeaders === 'object') {
    copy.extraHeaders = scrubHeadersObj(copy.extraHeaders);
  }
  if (copy.options?.headersJson && typeof copy.options.headersJson === 'string') {
    try {
      const parsed = JSON.parse(copy.options.headersJson);
      const clean = parsed && typeof parsed === 'object' ? scrubHeadersObj(parsed) : {};
      copy.options = { ...copy.options, headersJson: Object.keys(clean).length ? JSON.stringify(clean) : '' };
    } catch {
      copy.options = { ...copy.options, headersJson: '' };
    }
  }
  return copy as T;
}

export async function buildBackup(includeApiKeys = false): Promise<BackupPayload> {
  const tables: Record<string, any[]> = {};
  for (const name of EXPORT_TABLES) {
    const rows = await (db as any)[name].toArray();
    if ((name === 'aiProviders' || name === 'searchProviders') && !includeApiKeys) {
      tables[name] = rows.map((r: any) => sanitizeProviderSecrets(r));
    } else tables[name] = rows;
  }
  return {
    app: 'zhixu',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    includesApiKeys: includeApiKeys,
    tables,
  };
}

export function validateBackup(obj: any): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!obj || typeof obj !== 'object') errors.push('备份文件不是 JSON 对象');
  if (obj?.app !== 'zhixu') errors.push('备份来源标识 app 不是 zhixu');
  if (obj?.schemaVersion !== 1) errors.push(`不支持的备份版本 schemaVersion=${obj?.schemaVersion}`);
  if (!obj?.tables || typeof obj.tables !== 'object') errors.push('备份缺少 tables 数据表字段');
  else {
    for (const name of Object.keys(obj.tables)) {
      if (!EXPORT_TABLES.includes(name as any)) errors.push(`未知数据表：${name}`);
      else if (!Array.isArray(obj.tables[name])) errors.push(`数据表 ${name} 应为数组`);
    }
    if (!obj.tables.kv && !obj.tables.timerSessions && !obj.tables.dailyContents) {
      errors.push('备份中没有可恢复的有效业务数据');
    }
  }
  return { ok: errors.length === 0, errors };
}

export async function restoreBackup(
  payload: BackupPayload,
  mode: 'merge' | 'replace' = 'merge',
): Promise<{ restoredTables: number; rowsCount: number; warnings: string[] }> {
  const v = validateBackup(payload);
  if (!v.ok) throw new Error(`备份校验失败：${v.errors.join('；')}`);
  await ensureSeeded();
  const warnings: string[] = [];
  if (payload.includesApiKeys === false) {
    warnings.push('备份文件不包含 API Key：同 id 渠道保留本机已有 Key，备份新增的渠道需自行补填 Key。');
  }
  // Snapshot existing keys BEFORE any replace-clear so no-key backups never wipe local keys
  const existingKeyMap = new Map<string, string>();
  for (const t of ['aiProviders', 'searchProviders']) {
    const curRows = await (db as any)[t].toArray();
    for (const r of curRows) if (r.apiKey) existingKeyMap.set(`${t}:${r.id}`, r.apiKey);
  }
  let rowsCount = 0;
  let restoredTables = 0;
  const tableNames = Object.keys(payload.tables) as Array<keyof typeof payload.tables>;
  await db.transaction('rw', tableNames.map((t) => (db as any)[t]), async () => {
    for (const t of tableNames) {
      const rows = payload.tables[t] || [];
      if (mode === 'replace') await (db as any)[t].clear();
      if (!rows.length) {
        restoredTables++;
        continue;
      }
      if (t === 'aiProviders' || t === 'searchProviders') {
        const cleanRows: any[] = [];
        for (const r of rows) {
          if (!r.apiKey && existingKeyMap.get(`${t}:${r.id}`)) {
            cleanRows.push({ ...r, apiKey: existingKeyMap.get(`${t}:${r.id}`) });
          } else cleanRows.push(r);
        }
        await (db as any)[t].bulkPut(cleanRows);
      } else {
        await (db as any)[t].bulkPut(rows);
      }
      rowsCount += rows.length;
      restoredTables++;
    }
  });
  return { restoredTables, rowsCount, warnings };
}
