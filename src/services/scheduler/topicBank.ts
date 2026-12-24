// Curriculum topic pools used ONLY to diversify AI prompts (never pre-baked content or fake real-time facts).

export const IDIOM_TOPICS: string[][] = [
  ['不以为然', '不以为意'],
  ['首当其冲', '当务之急'],
  ['差强人意', '不尽人意'],
  ['望其项背', '望尘莫及'],
  ['相得益彰', '相辅相成'],
  ['南辕北辙', '背道而驰'],
  ['缘木求鱼', '饮鸩止渴'],
  ['未雨绸缪', '曲突徙薪'],
  ['一蹴而就', '一劳永逸'],
  ['潜移默化', '耳濡目染'],
  ['鱼龙混杂', '泥沙俱下'],
  ['鱼目混珠', '滥竽充数'],
  ['良莠不齐', '参差不齐'],
  ['络绎不绝', '川流不息'],
  ['扬汤止沸', '釜底抽薪'],
  ['刻舟求剑', '守株待兔'],
  ['画蛇添足', '多此一举'],
  ['掩耳盗铃', '自欺欺人'],
  ['美轮美奂', '富丽堂皇'],
  ['侃侃而谈', '夸夸其谈'],
  ['无所不至', '无微不至'],
  ['匪夷所思', '不可思议'],
  ['如火如荼', '方兴未艾'],
  ['根深蒂固', '积重难返'],
  ['昙花一现', '过眼云烟'],
  ['穿针引线', '牵线搭桥'],
  ['推陈出新', '革故鼎新'],
  ['因地制宜', '因材施教'],
  ['举重若轻', '游刃有余'],
  ['前赴后继', '前仆后继'],
];

export interface FableTopicSeed {
  concept: string;
  field: string;
}

export const FABLE_TOPICS: FableTopicSeed[] = [
  { concept: '机会成本', field: '经济学' },
  { concept: '边际效用递减规律', field: '经济学' },
  { concept: '公地悲剧', field: '经济学与公共治理' },
  { concept: '外部性（正外部性与负外部性）', field: '经济学与公共政策' },
  { concept: '信息不对称与逆向选择', field: '经济学' },
  { concept: '沉没成本效应', field: '经济学与心理学' },
  { concept: '囚徒困境', field: '博弈论与社会学' },
  { concept: '路径依赖', field: '制度经济学与历史学' },
  { concept: '规模经济与规模报酬递减', field: '经济学' },
  { concept: '破窗效应', field: '管理学与社会学' },
  { concept: '帕金森定律', field: '管理学' },
  { concept: '彼得原理', field: '管理学' },
  { concept: '鲶鱼效应', field: '管理学' },
  { concept: '激励不相容（委托-代理问题）', field: '公共管理学' },
  { concept: '锚定效应', field: '心理学' },
  { concept: '损失厌恶', field: '行为经济学与心理学' },
  { concept: '羊群效应（从众心理）', field: '社会心理学' },
  { concept: '确认偏误', field: '心理学' },
  { concept: '框架效应', field: '行为决策与传播学' },
  { concept: '塔西佗陷阱', field: '政治学' },
  { concept: '政策执行中的“上有政策、下有对策”（目标替代）', field: '公共政策' },
  { concept: '街头官僚理论', field: '公共管理学' },
  { concept: '多元治理与协同治理', field: '公共管理学' },
  { concept: '社会契约论', field: '政治学与哲学' },
  { concept: '程序正义与实体正义', field: '法学' },
  { concept: '行政法比例原则', field: '法学' },
  { concept: '信赖利益保护原则', field: '行政法学' },
  { concept: '无罪推定原则', field: '法学' },
  { concept: '议程设置理论', field: '传播学' },
  { concept: '沉默的螺旋', field: '传播学' },
  { concept: '信息茧房与回音室效应', field: '传播学' },
  { concept: '符号互动论', field: '社会学' },
  { concept: '社会资本（结构资本、关系资本）', field: '社会学' },
  { concept: '奥卡姆剃刀原则', field: '哲学' },
  { concept: '系统论中的“涌现性”', field: '哲学与系统科学' },
  { concept: '比较优势理论', field: '经济学' },
];

export interface LogicTopicSeed {
  type: string;
  focus: string;
}

export const LOGIC_TOPICS: LogicTopicSeed[] = [
  { type: '条件推理（假言命题）', focus: '充分条件与必要条件的逆否等价、否前肯后错误' },
  { type: '翻译推理', focus: '“只有……才……”“除非……否则不……”的严格形式化' },
  { type: '真假话推理', focus: '利用矛盾关系、反对关系或假设法确定唯一真话者' },
  { type: '分析推理（排列组合）', focus: '3-5 个元素的座位/值班约束排除与最大信息法' },
  { type: '加强论证', focus: '搭桥、补充必要条件与加强论据力度比较' },
  { type: '削弱论证', focus: '因果倒置、另有他因、拆桥与样本代表性的力度比较' },
  { type: '前提假设型论证', focus: '否定代入法（取反验证）识别必要前提' },
  { type: '逻辑谬误识别', focus: '偷换概念、以偏概全、循环论证、不当类比或滑坡谬误' },
  { type: '三段论与直言命题', focus: '周延性、中项至少周延一次与包含“有些”的规则' },
  { type: '归纳推理', focus: '从实验或调查数据到结论的合理限度与样本偏差' },
  { type: '数量逻辑（容斥与约束）', focus: '两集合或三集合容斥与最少/最多边界推理' },
  { type: '综合逻辑分析', focus: '多人多任务匹配与条件连锁推导' },
];

export interface InterviewTopicSeed {
  topicTitle: string;
  interviewType: string;
  question: string;
  searchHint: string;
}

export const INTERVIEW_TOPICS: InterviewTopicSeed[] = [
  {
    topicTitle: '老旧小区加装电梯的协商治理',
    interviewType: '综合分析（社会现象）',
    question: '老旧小区加装电梯本是惠民工程，但一些楼栋因低层住户采光受损、补偿协商难而陷入僵局，甚至引发邻里矛盾。对此你怎么看？',
    searchHint: '国务院办公厅 城镇老旧小区改造 加装电梯 指导意见',
  },
  {
    topicTitle: '调查研究防止“走过场”“盆景化”',
    interviewType: '综合分析（政策理解）',
    question: '个别地方调研存在“走马观花”“看盆景多、看角落少”的现象。请结合实际谈谈如何提高调查研究的质量。',
    searchHint: '关于在全党大兴调查研究的工作方案 中办',
  },
  {
    topicTitle: '基层数字政务中的“指尖上的形式主义”',
    interviewType: '综合分析（政策理解）',
    question: '一些地方政务 App、工作群过多过滥，基层干部重复填报数据，加重负担。你认为应如何破解“指尖上的形式主义”？',
    searchHint: '整治形式主义为基层减负 政务移动互联网应用程序规范化管理办法',
  },
  {
    topicTitle: '组织一场面向新业态从业者的政策宣讲',
    interviewType: '组织管理',
    question: '单位计划面向外卖骑手、网约车司机等新就业群体开展社保与权益保障政策宣讲活动，领导交给你负责，你如何组织？',
    searchHint: '新就业形态劳动者 权益保障 人力资源社会保障部 政策',
  },
  {
    topicTitle: '窗口服务中的群众误解与沟通',
    interviewType: '人际关系',
    question: '你在政务服务窗口办理业务时，一位群众因材料不齐未能当场办结，情绪激动地指责你“故意刁难”。你怎么办？',
    searchHint: '政务服务 一次性告知 好差评制度 优化营商环境',
  },
  {
    topicTitle: '突发暴雨中的群众转移与舆情回应',
    interviewType: '应急应变',
    question: '强降雨导致辖区一处低洼路段积水严重、部分群众被困，同时网上出现“无人救援”的不实视频。作为现场负责人，你如何处理？',
    searchHint: '防汛抗旱 应急管理部 城市内涝 应急救援 规定',
  },
  {
    topicTitle: '劝导村民拆除违规占用耕地的设施',
    interviewType: '情景模拟',
    question: '某村民在自家承包耕地上搭建大棚用于非农经营，村干部多次劝说无果。领导让你去沟通，请现场模拟你会怎么对他说。',
    searchHint: '耕地保护 非农化 自然资源部 农村乱占耕地建房',
  },
  {
    topicTitle: '报考动机与基层岗位认知',
    interviewType: '自我认知与岗位匹配',
    question: '有人说基层公务员工作琐碎、晋升空间有限、加班加点是常态。你为什么还要报考基层岗位？请谈谈你的认识。',
    searchHint: '',
  },
  {
    topicTitle: '县域文旅“出圈”后的冷思考',
    interviewType: '综合分析（社会现象）',
    question: '近年来一些县域城市因特色美食或民俗文化在网络走红，游客激增的同时也暴露出承载力不足、同质化竞争等问题。请谈谈你的看法。',
    searchHint: '文化和旅游部 县域旅游 乡村旅游 高质量发展 政策',
  },
  {
    topicTitle: '组织农村留守儿童暑期关爱活动',
    interviewType: '组织管理',
    question: '暑期将至，乡镇计划为留守儿童组织一期安全自护与阅读陪伴活动，由你牵头策划。你重点做好哪些工作？',
    searchHint: '民政部 农村留守儿童 关爱保护 政策',
  },
  {
    topicTitle: '跨部门数据共享中的推诿与协作',
    interviewType: '人际关系',
    question: '你负责推进一项跨部门业务协同项目，兄弟科室以“系统权限不在我处、工作量太大”为由迟迟不配合。你怎么办？',
    searchHint: '政务数据共享条例 跨部门 数据孤岛 政策',
  },
  {
    topicTitle: '网络直播带货助农中的质量纠纷',
    interviewType: '应急应变',
    question: '你们镇组织的助农直播带货活动结束后，有消费者集中反映部分农产品腐烂变质、货不对板，并在社交平台投诉。你怎么处理？',
    searchHint: '市场监管总局 网络直播营销 农产品质量安全 规定',
  },
  {
    topicTitle: '发展银发经济中的“真需求”与“伪概念”',
    interviewType: '综合分析（社会现象）',
    question: '随着人口老龄化加深，银发经济备受关注，但市场上也存在借养老之名营销劣质产品、虚假宣传的现象。对此你怎么看？',
    searchHint: '国务院办公厅 银发经济 增进老年人福祉 意见',
  },
  {
    topicTitle: '推进政务服务“高效办成一件事”',
    interviewType: '自我认知与岗位匹配',
    question: '结合“高效办成一件事”改革，谈谈你认为一名合格的窗口公务员应具备哪些素质和能力。',
    searchHint: '国务院 高效办成一件事 政务服务 指导意见',
  },
];

export function pickTopicIndex(seedStr: string, length: number): number {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0) % Math.max(1, length);
}
