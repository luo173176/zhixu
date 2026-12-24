import type { ModuleCapabilityDecl, ModuleId } from '../../types';

export const MODULE_CAPABILITIES: Record<ModuleId, ModuleCapabilityDecl> = {
  timer: {
    moduleId: 'timer',
    ai: false,
    search: 'no',
    forceOnline: false,
    searchKind: '不需要搜索',
    sourceVerify: false,
    multiSource: false,
    qualityRequirements: ['本地单调时钟计算', '暂停不累计', '中断仅恢复可验证时间', '与统计模块共用同一数据源'],
    allowCache: false,
    cacheTtlMs: 0,
  },
  idiom: {
    moduleId: 'idiom',
    ai: true,
    search: 'on-demand',
    forceOnline: false,
    searchKind: '网页搜索（按需核查释义与用法）',
    sourceVerify: false,
    multiSource: false,
    qualityRequirements: ['每组 2-4 个易混词', '核心区别明确', '四选一辨析题答案索引合法', '不编造词典出处', '联网核查时标记真实核查状态'],
    allowCache: true,
    cacheTtlMs: 24 * 3600 * 1000,
  },
  news: {
    moduleId: 'news',
    ai: true,
    search: 'yes',
    forceOnline: true,
    searchKind: '网页搜索 + 网页正文提取（双能力）',
    sourceVerify: true,
    multiSource: true,
    qualityRequirements: [
      '先真实联网检索再调用 AI',
      '优先权威政府与主流媒体域名',
      '核查链接与标题一致性及发布日期',
      '去重并记录交叉印证来源',
      '只接受指向检索资料的 sourceRefIds 引用',
      '严格区分客观事实与 AI 解读',
      '搜索全部失败时阻止生成伪时政内容',
    ],
    allowCache: true,
    cacheTtlMs: 24 * 3600 * 1000,
  },
  fable: {
    moduleId: 'fable',
    ai: true,
    search: 'on-demand',
    forceOnline: false,
    searchKind: '网页搜索（按需核查专业概念定义）',
    sourceVerify: false,
    multiSource: false,
    qualityRequirements: ['概念准确不歪曲', '原创短篇寓言不照搬版权作品', '故事元素与概念一一对应', '控制篇幅'],
    allowCache: true,
    cacheTtlMs: 24 * 3600 * 1000,
  },
  logic: {
    moduleId: 'logic',
    ai: true,
    search: 'on-demand',
    forceOnline: false,
    searchKind: '可选网页搜索（默认逻辑推演自检）',
    sourceVerify: false,
    multiSource: false,
    qualityRequirements: ['条件完整', '正确答案属于选项集合', '独立二次解题自检答案一致性', '矛盾或歧义未消除时显式标注', '错误选项逐一解析'],
    allowCache: true,
    cacheTtlMs: 24 * 3600 * 1000,
  },
  interview: {
    moduleId: 'interview',
    ai: true,
    search: 'on-demand',
    forceOnline: false,
    searchKind: '网页搜索（按需检索真实政策与案例）',
    sourceVerify: true,
    multiSource: false,
    qualityRequirements: ['文字教学为主', '不以机械模板为核心', '切入角度与展开示范具体自然', '引用政策链接必须来自真实检索结果'],
    allowCache: true,
    cacheTtlMs: 24 * 3600 * 1000,
  },
};

export const AUTHORITY_NEWS_DOMAINS = [
  'gov.cn',
  'news.cn',
  'xinhuanet.com',
  'people.com.cn',
  'cctv.com',
  'cctv.cn',
  'cnr.cn',
  'stats.gov.cn',
  'npc.gov.cn',
  'cppcc.gov.cn',
  'moe.gov.cn',
  'most.gov.cn',
  'miit.gov.cn',
  'mof.gov.cn',
  'pbc.gov.cn',
  'moa.gov.cn',
  'mofcom.gov.cn',
  'samr.gov.cn',
  'mee.gov.cn',
  'mohrss.gov.cn',
  'ndrc.gov.cn',
  'courts.gov.cn',
  'spp.gov.cn',
  'moj.gov.cn',
  'chinanews.com.cn',
  'chinanews.com',
  'gmw.cn',
  'ce.cn',
  'cnstock.com',
  'cs.com.cn',
  'stcn.com',
];

export function isAuthorityNewsDomain(domain: string): boolean {
  const d = (domain || '').toLowerCase().replace(/^www\./, '');
  return AUTHORITY_NEWS_DOMAINS.some((ad) => d === ad || d.endsWith('.' + ad));
}

export function authorityScore(domain: string): number {
  const d = (domain || '').toLowerCase().replace(/^www\./, '');
  const isDom = (k: string) => d === k || d.endsWith('.' + k);
  if (d === 'gov.cn' || d.endsWith('.gov.cn')) return 100;
  if (isDom('news.cn') || isDom('xinhuanet.com')) return 95;
  if (isDom('people.com.cn')) return 92;
  if (isDom('cctv.com') || isDom('cctv.cn') || isDom('cnr.cn')) return 88;
  if (isDom('npc.gov.cn') || isDom('cppcc.gov.cn')) return 98;
  if (isDom('chinanews.com') || isDom('chinanews.com.cn') || isDom('gmw.cn')) return 80;
  if (isDom('ce.cn') || isDom('cnstock.com') || isDom('cs.com.cn') || isDom('stcn.com')) return 76;
  return 50;
}

const KNOWN_SOURCE_NAMES: Array<[string, string]> = [
  ['www.gov.cn', '中国政府网'],
  ['news.cn', '新华网'],
  ['xinhuanet.com', '新华网'],
  ['people.com.cn', '人民网'],
  ['cctv.com', '央视网'],
  ['cctv.cn', '央视网'],
  ['cnr.cn', '央广网'],
  ['stats.gov.cn', '国家统计局'],
  ['npc.gov.cn', '中国人大网'],
  ['cppcc.gov.cn', '中国政协网'],
  ['moj.gov.cn', '司法部官网'],
  ['mee.gov.cn', '生态环境部官网'],
  ['moe.gov.cn', '教育部官网'],
  ['most.gov.cn', '科技部官网'],
  ['mof.gov.cn', '财政部官网'],
  ['ndrc.gov.cn', '国家发展改革委官网'],
  ['pbc.gov.cn', '中国人民银行官网'],
  ['miit.gov.cn', '工业和信息化部官网'],
  ['mwr.gov.cn', '水利部官网'],
  ['fmprc.gov.cn', '外交部官网'],
  ['scio.gov.cn', '国新网'],
  ['chinanews.com', '中国新闻网'],
  ['gmw.cn', '光明网'],
  ['ce.cn', '中国经济网'],
  ['cnstock.com', '上海证券报'],
  ['cs.com.cn', '中国证券报'],
  ['stcn.com', '证券时报'],
];

export function sourceNameForDomain(domain: string): string {
  const d = (domain || '').toLowerCase();
  const bare = d.replace(/^www\./, '');
  if (bare === 'gov.cn') return '中国政府网';
  for (const [k, v] of KNOWN_SOURCE_NAMES) {
    if (k === 'www.gov.cn') continue;
    if (bare === k || bare.endsWith('.' + k)) return v;
  }
  if (d.endsWith('.gov.cn')) return `${domain}（政府网站）`;
  return domain || '权威来源';
}

/** Extract publication date embedded in common news URL paths (YYYYMMDD, YYYY/MM/DD, tYYYYMMDD_). */
export function extractDateFromArticleUrl(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    const path = u.pathname;
    const m1 = path.match(/(20\d{2})(0[1-9]|1[0-2])([0-3]\d)/);
    if (m1) {
      const y = Number(m1[1]), d = Number(m1[3]);
      if (d >= 1 && d <= 31) return `${y}-${m1[2]}-${m1[3]}`;
    }
    const m2 = path.match(/(20\d{2})\/(\d{1,2})\/(\d{1,2})/);
    if (m2) {
      const y = Number(m2[1]), mo = Number(m2[2]), d = Number(m2[3]);
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    // People's Daily paper URL pattern: /202606/02/content_...
    const m3 = path.match(/(20\d{2})(0[1-9]|1[0-2])\/([0-3]\d)\//);
    if (m3) {
      const y = Number(m3[1]), d = Number(m3[3]);
      if (d >= 1 && d <= 31) return `${y}-${m3[2]}-${m3[3]}`;
    }
    return null;
  } catch {
    return null;
  }
}

export function localDateKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
