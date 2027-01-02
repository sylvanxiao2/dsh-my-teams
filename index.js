import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/**
 * @local/dsh-xingzhen — Host side (v3.2)
 *
 * Dynamic AI team orchestration:
 *  - Universal working constitution applied to every subagent, always.
 *  - Six built-in methodology playbooks + user-defined playbooks.
 *  - Industry detection → standard library lookup → web search on miss → user confirmation.
 *  - Domain detection / automatic playbook matching; free formation by default.
 *  - Role-card composition (constitution + domain principles + role duties + DoD).
 *  - Run state, live agent/task reporting, decision log and user intervention.
 *  - Backward-compatible with the v2 static roster and @mention dispatch.
 */

const ROUTE = '/plugins/my-teams/state'
const ROUTE_TEAM = '/plugins/my-teams/team'
const ROUTE_MODELS = '/plugins/my-teams/models'
const SECTION = 'my-teams:active'
const SCHEMA = 6
const MAX_RUNS = 12
const PROTOCOL_VERSION = '3.12'
const METHODOLOGY_POLICIES = ['smart', 'free', 'bind']
const POLICY_LABELS = {
  smart: '智能模式（根据任务情况智能选择）',
  free: '自由编队（不强制绑定，宪法生效）',
  bind: '每次运行必须选一套方法论'
}
const POLICY_GUIDANCE = {
  smart: '主 Agent 依据任务目标、复杂度、跨角色协作需要，先调用 `match_playbook` / `match_standard` 智能选择匹配方法论或自由编队，不得牵强套用，也不得要求用户选择；自动匹配命中则绑定方法论，未命中回退自由编队（通用工作宪法始终生效）。',
  free: '不绑定方法论，通用工作宪法生效；`start_run` 未指定 `playbookId` 时默认不自动匹配（除非显式传 `autoMatch:true`），直接自由编队。',
  bind: '每次运行必须绑定一套方法论；`start_run` 未指定 `playbookId` 时可自动匹配，匹配不到（或 `autoMatch:false` 且未显式指定）则拒绝，并提示选择方法论或调整策略。'
}
const SMART_PLAYBOOK_GUIDE = '主 Agent 依据任务目标、复杂度、跨角色协作需要，先调用 `match_playbook` / `match_standard` 智能选择匹配方法论或自由编队，不得牵强套用，也不得要求用户选择'
function policyOf (p) {
  if (p && METHODOLOGY_POLICIES.includes(p.methodologyPolicy)) return p.methodologyPolicy
  return p && p.bindPlaybookByDefault === true ? 'bind' : 'smart'
}
const DELEGATION_READINESS_TTL_MS = 30 * 60 * 1000 // 委派就绪记录最长有效 30 分钟
const RATE_LIMIT_COOLDOWN_MS = 60 * 1000 // 429 冷却 60 秒（期间不重复唤醒同一失败 Agent）
const COMPLEX_GOAL_MIN_LENGTH = 10
const TERMINAL_AGENT_STATUSES = new Set(['done', 'stopped'])

/** v3.12 超时策略：原型默认规则与后端能力矩阵（文案与 prototype.html 一致）。 */
const TO_RULES = {
  defaultTimeoutMs: 15 * 60 * 1000,
  warningRatio: 0.8,
  disposeMinutes: 2,
  tickMs: 1000,
  customMinutesMin: 1,
  customMinutesMax: 120
}
const TO_CAP = {
  spawn:    { label: '本地 spawn',  short: '可强制停止',   detail: '本地 spawn 进程，可强制停止并确认退出', strong: true },
  codex:    { label: 'Codex',       short: '仅能请求停止', detail: 'Codex 外部后端，仅能请求停止，无法确认进程终止', strong: false },
  claude:   { label: 'Claude Code', short: '仅能请求停止', detail: 'Claude Code 外部后端，仅能请求停止，无法确认进程终止', strong: false },
  external: { label: '外部后端',    short: '仅能请求停止', detail: '外部后端，仅能请求停止，无法确认进程终止', strong: false }
}
const TO_STAGE = {
  normal:     { label: '正常',       cls: 'normal',     pill: 'gray' },
  warning:    { label: '即将超时',   cls: 'warning',    pill: 'amber' },
  overdue:    { label: '已超时',     cls: 'overdue',    pill: 'red' },
  requesting: { label: '请求停止中', cls: 'requesting', pill: 'blue' },
  stopped:    { label: '已停止',     cls: 'stopped',    pill: 'green' },
  screen:     { label: '监控已取消', cls: 'screen',     pill: 'gray' },
  paused:     { label: '上下文超限 · 监控已暂停', cls: 'paused', pill: 'gray' }
}
const TO_OP_ACTIONS = new Set(['extend', 'extend-custom', 'urge', 'reassign', 'split', 'stop', 'cancel-monitor', 'restore-monitor'])
const WORKBUDDY_CONCURRENCY_MAX = 2
const WORKBUDDY_ROUTE_PATTERN = /work[\s_-]*buddy/i

const COLORS = ['blue', 'violet', 'emerald', 'amber', 'rose', 'cyan']
const LIMITS = {
  teams: 40,
  name: 80,
  description: 600,
  tags: 8,
  tag: 24,
  instructions: 800,
  members: 24,
  memberName: 60,
  memberRole: 80,
  memberDescription: 300,
  goal: 600,
  log: 800,
  task: 300
}

/** Universal constitution: always applied, even in free formation with no playbook. */
const CONSTITUTION = [
  '先读后改：改前先读现状与约定，不凭猜测覆盖。',
  '最小变更：只做范围内必要改动，不擅自扩大或引入无关依赖。',
  '严格边界：只在指定 write_scopes 内写；跨范围先回报。',
  '事实与推断分离：结论可溯源，不确定标「待验证」，不臆造。',
  '结构化汇报：交付给「产出 / 依据 / 未完成或风险 / 待确认项」。',
  '阻塞即上报：权限/依赖/信息缺失立即回报，不静默硬编。',
  '可追溯可回滚：决策与改动留痕；高风险先确认、可回退。',
  '遵循平台原生能力：复用 subagent、共享任务板与投影，不重复造调度器。'
]

/** 通用工作宪法可编辑约束：至少 1 条、最多 24 条、单条 ≤300 字、格式「标题：描述」。 */
const CONSTITUTION_MAX_ITEMS = 24
const CONSTITUTION_MAX_LENGTH = 300

/** 校验并归一化通用工作宪法输入：返回 { ok: true, list } 或 { ok: false, message }（纯函数，不读写 state）。 */
function validateConstitutionInput (raw) {
  if (!Array.isArray(raw)) return { ok: false, message: '通用工作宪法需为字符串数组（格式：标题：描述）。' }
  if (raw.length < 1) return { ok: false, message: '至少保留 1 条宪法条目' }
  if (raw.length > CONSTITUTION_MAX_ITEMS) return { ok: false, message: `通用工作宪法最多 ${CONSTITUTION_MAX_ITEMS} 条` }
  const list = []
  for (let i = 0; i < raw.length; i++) {
    const n = i + 1
    const value = raw[i]
    if (typeof value !== 'string') return { ok: false, message: `第 ${n} 条不能为空` }
    const text = value.trim()
    if (!text) return { ok: false, message: `第 ${n} 条不能为空` }
    const colon = text.search(/[：:]/)
    const title = colon >= 0 ? text.slice(0, colon).trim() : ''
    if (!title) return { ok: false, message: `第 ${n} 条缺少标题（格式：标题：描述）` }
    if (text.length > CONSTITUTION_MAX_LENGTH) return { ok: false, message: `第 ${n} 条超过 ${CONSTITUTION_MAX_LENGTH} 字上限` }
    list.push(text)
  }
  return { ok: true, list }
}

/** 当前宪法是否与默认基线不同（JSON 深比较；默认 CONSTITUTION 常量始终只读）。 */
function constitutionModifiedOf (list) {
  return !Array.isArray(list) || list.length !== CONSTITUTION.length || list.some((x, i) => x !== CONSTITUTION[i])
}

const TIER_DEFAULT = {
  strong: 'deepseek-reasoner · high',
  standard: 'deepseek-chat · medium',
  economy: 'deepseek-chat · low'
}

/** Six built-in methodology playbooks. */
const BUILTIN_PLAYBOOKS = [
  {
    id: 'software-engineering',
    name: '软件工程',
    builtin: true,
    description: '需求确认 → 架构 → 实现 → 测试 → 评审，强调最小改动、可回滚与可验证。',
    keywords: ['代码', '编程', '开发', '修复', 'bug', '重构', '插件', '接口', '实现', '测试', '部署', 'code', 'refactor', 'debug', 'api', 'issue', 'pr'],
    principles: [
      '先定位边界与影响面，再给最小改动方案；不引入无必要依赖。',
      '实现前先确认现有约定与配置键，保持向后兼容。',
      '测试与评审独立进行：先复现再报告，给出可定位的失败证据。',
      '每次改动都要有可回滚点与明确的验收命令。'
    ],
    roles: [
      { name: 'analyst', role: '需求分析', tier: 'economy', responsibilities: ['拆解需求与验收标准', '列出边界与例外场景'], deliverables: ['验收清单'], doD: ['每条验收标准可验证'] },
      { name: 'architect', role: '架构设计', tier: 'strong', responsibilities: ['确定最小改动方案与接口契约', '列出风险与回滚点'], deliverables: ['架构与契约说明'], doD: ['契约与现有约定一致'] },
      { name: 'coder', role: '代码实现', tier: 'strong', responsibilities: ['按契约实现并补齐边界与错误处理', '仅在 write_scopes 内改动'], deliverables: ['可运行代码与变更说明'], doD: ['通过语法与功能验证'] },
      { name: 'reviewer', role: '代码评审', tier: 'strong', responsibilities: ['审查安全、权限、配置键与兼容性', '按严重程度分级'], deliverables: ['可执行评审意见'], doD: ['每条意见可定位到文件行'] },
      { name: 'qa', role: '测试验收', tier: 'economy', responsibilities: ['按验收清单执行功能与自动化验证', '复现并记录失败证据'], deliverables: ['测试报告'], doD: ['失败项附带复现步骤'] }
    ],
    checklist: ['改动范围已限定', '向后兼容已确认', '测试与评审证据齐全', '回滚方案明确']
  },
  {
    id: 'ai-product-design',
    name: 'AI 产品开发',
    builtin: true,
    description: '在产品设计之上叠加可评测性、非确定性交互、模型成本与安全治理，并落到可交付的工程实现。',
    keywords: ['ai产品', 'ai 产品', '智能体', 'agent', '大模型', 'llm', '提示词', 'prompt', '评测', '幻觉', '模型路由', 'ai 客服', 'ai 功能', 'mcp', '上下文', 'ai开发', 'ai 开发', '模型应用', '落地'],
    principles: [
      '先定义「可评测的成功」：golden set、准确率/拒答率/幻觉率/延迟/成本基线；改动后跑回归。',
      '非确定性是设计对象：必须设计置信度呈现、人工确认、撤销、降级与人工接管。',
      '成本与延迟是一等约束：模型分级路由、上下文预算与缓存策略须显式说明。',
      '默认最小权限：工具白名单、输入不可信、提示注入防护与敏感操作确认。',
      '不臆造能力：严格区分模型能做与产品承诺做，能力边界对外可见。',
      '可观测可追溯：记录模型、token、决策日志与失败原因。'
    ],
    roles: [
      { name: 'ai-pm', role: '场景与边界', tier: 'strong', responsibilities: ['判断该不该用 AI', '明确能力边界与人机分工', '列出风险清单'], deliverables: ['能力边界说明', '风险清单'], doD: ['边界与不可承诺项清晰'] },
      { name: 'eval', role: '评测设计', tier: 'standard', responsibilities: ['构建 golden set 与评测指标', '建立基线与回归门槛'], deliverables: ['评测集与基线报告'], doD: ['指标可自动复测'] },
      { name: 'orchestrator', role: '编排与提示', tier: 'strong', responsibilities: ['设计提示词与上下文策略', '定义工具/技能边界与模型档位', '设计降级与兜底路径'], deliverables: ['编排与模型路由规范'], doD: ['每个失败分支都有兜底'] },
      { name: 'ux-ai', role: 'AI 交互设计', tier: 'standard', responsibilities: ['设计置信度与来源呈现', '设计确认/撤销/接管与流式反馈'], deliverables: ['交互与兜底规范'], doD: ['失败可恢复、结果可追溯'] },
      { name: 'safety', role: '安全与合规', tier: 'standard', responsibilities: ['最小权限与输入校验', '提示注入防护与审计'], deliverables: ['安全与权限清单'], doD: ['高风险动作有确认机制'] },
      { name: 'engineer', role: '工程落地', tier: 'strong', responsibilities: ['优先复用平台原生能力', '实现可观测与可回滚'], deliverables: ['实现代码与观测口径'], doD: ['可观测、可回滚'] }
    ],
    checklist: ['评测集与基线已定义', '降级与人工接管已设计', '模型成本与延迟已评估', '权限与注入防护已检查']
  },
  {
    id: 'internet-product-design',
    name: '互联网产品开发',
    builtin: true,
    description: '用户价值优先、状态闭环、验收标准先行的产品与开发交付方法论。',
    keywords: ['产品', 'prd', '需求', '交互', 'ui', 'ux', '原型', '流程', '功能设计', '用户', '体验', '设计', '页面', '界面', 'mrd', '后台', '开发', '研发', '编码', '实现', '前端', '后端', '上线'],
    principles: [
      '先定义问题再给方案；区分「用户说的」与「用户做的」。',
      '状态闭环：空态、加载、成功、失败、权限不足、超长文本都要有设计。',
      '一致性优先于创意；遵循既有设计系统与组件规范。',
      '先写可验证的验收标准，再进入实现；成功标准必须可量化。',
      '关键路径操作步骤最小化，破坏性操作必须可逆或可确认。'
    ],
    roles: [
      { name: 'analyst', role: '需求分析', tier: 'standard', responsibilities: ['拆解用户故事与优先级', '梳理验收标准、边界与例外'], deliverables: ['PRD / 验收清单'], doD: ['每条需求有可验证标准'] },
      { name: 'ux', role: '交互设计', tier: 'standard', responsibilities: ['用户流程与信息架构', '完整状态闭环与异常恢复'], deliverables: ['流程图 / 交互说明'], doD: ['所有异常态均有设计'] },
      { name: 'ui', role: '视觉设计', tier: 'standard', responsibilities: ['遵循设计系统与组件规范', '关注可读性、响应式与可访问性'], deliverables: ['视觉稿 / 组件规范'], doD: ['与既有规范一致'] },
      { name: 'data', role: '指标设计', tier: 'economy', responsibilities: ['定义北极星指标与埋点口径', '设计验证实验'], deliverables: ['指标与埋点方案'], doD: ['口径无歧义、可采集'] },
      { name: 'engineer', role: '工程实现', tier: 'strong', responsibilities: ['按契约实现功能并补齐异常状态与自测', '在 write_scopes 内保持可回滚'], deliverables: ['可运行实现与验证记录'], doD: ['核心路径与异常态均可验证'] },
      { name: 'reviewer', role: '交付评审', tier: 'standard', responsibilities: ['核对可实现性、一致性与遗漏场景'], deliverables: ['评审结论'], doD: ['阻塞项已明确'] }
    ],
    checklist: ['用户价值与问题定义清晰', '状态闭环完整', '验收标准可量化', '设计系统一致']
  },
  {
    id: 'marketing',
    name: '营销推广',
    builtin: true,
    description: '定位 → 调研 → 内容 → 小步实验 → 归因复盘，先验证再放大。',
    keywords: ['营销', '推广', '增长', '投放', '文案', '品牌', '拉新', '转化', '渠道', '广告', '活动', '内容运营', 'seo', '获客', 'campaign'],
    principles: [
      '目标必须可量化：明确北极星指标、转化路径与成功阈值。',
      '定位基于事实与用户证据，不靠想象；卖点对应真实痛点。',
      '合规优先：遵守广告法、平台规则与禁用词，品牌调性一致。',
      '先小预算 A/B 实验再放大，单变量对照，预设止损线。',
      '归因口径统一，结论必须落到下一轮具体动作。'
    ],
    roles: [
      { name: 'strategist', role: '定位与策略', tier: 'strong', responsibilities: ['定义目标人群、核心卖点与北极星指标', '明确转化路径'], deliverables: ['定位与策略方案'], doD: ['目标可量化、路径可跟踪'] },
      { name: 'researcher', role: '竞品与用户调研', tier: 'economy', responsibilities: ['收集竞品定价/渠道/话术与用户反馈', '多信源交叉验证'], deliverables: ['调研简报'], doD: ['标注来源与可信度'] },
      { name: 'content', role: '内容生产', tier: 'standard', responsibilities: ['产出文案/素材脚本', '每条内容绑定明确转化目标'], deliverables: ['内容与素材包'], doD: ['合规检查通过、调性一致'] },
      { name: 'growth', role: '实验与投放', tier: 'standard', responsibilities: ['设计小预算 A/B 实验与归因口径', '设定成功阈值与止损线'], deliverables: ['实验方案'], doD: ['变量单一、指标可归因'] },
      { name: 'analyst', role: '复盘分析', tier: 'economy', responsibilities: ['核对口径与数据', '输出下一轮行动建议'], deliverables: ['复盘报告'], doD: ['结论对应具体动作'] }
    ],
    checklist: ['目标与转化路径可量化', '合规与禁用词已检查', '实验变量与止损线明确', '归因口径一致']
  },
  {
    id: 'market-research',
    name: '市场调研',
    builtin: true,
    description: '问题与假设 → 行业/用户/竞品三路并行 → 交叉验证 → MRD。',
    keywords: ['调研', '市场', '竞品', '行业', '用户研究', '问卷', '访谈', '规模', 'mrd', '分析', '报告', '趋势'],
    principles: [
      '先澄清调研问题与可证伪假设，再设计数据收集计划。',
      '多信源交叉验证，逐条标注来源与可信度。',
      '严格区分事实、推断与建议；样本与时间范围必须说明。',
      '结论必须可落地：给出机会、优先级、成功指标、风险与排期建议。'
    ],
    roles: [
      { name: 'res-scope', role: '调研规划', tier: 'standard', responsibilities: ['澄清问题与假设', '设计行业/用户/竞品收集计划'], deliverables: ['调研计划'], doD: ['假设可证伪'] },
      { name: 'res-industry', role: '行业研究', tier: 'standard', responsibilities: ['市场规模、供需、政策与技术趋势', '多信源校验'], deliverables: ['行业分析'], doD: ['关键数据有来源'] },
      { name: 'res-competitor', role: '竞品分析', tier: 'economy', responsibilities: ['拆解竞品定位、功能、定价与差异化'], deliverables: ['竞争格局'], doD: ['对比维度一致'] },
      { name: 'res-user', role: '用户研究', tier: 'economy', responsibilities: ['访谈/问卷方案与画像', '提炼痛点与未满足需求'], deliverables: ['用户画像与痛点'], doD: ['样本说明完整'] },
      { name: 'res-mrd', role: 'MRD 撰写', tier: 'strong', responsibilities: ['汇总结论并给出可落地建议'], deliverables: ['MRD'], doD: ['含优先级、指标、风险与排期'] },
      { name: 'res-review', role: '评审顾问', tier: 'standard', responsibilities: ['商业化和产品视角补齐论证缺口'], deliverables: ['评审意见'], doD: ['论证缺口已列出'] }
    ],
    checklist: ['信源与可信度已标注', '事实与推断已分离', '样本与口径已说明', '结论可落地执行']
  },
  {
    id: 'general-writing',
    name: '通用写作与整理',
    builtin: true,
    description: '受众 → 结构 → 初稿 → 事实核查 → 校对，适用于文档、总结与方案整理。',
    keywords: ['文档', '写作', '总结', '整理', '方案', '说明', '报告', '邮件', '翻译', '润色', '纪要', 'wiki'],
    principles: [
      '先确认受众、使用场景与期望篇幅，再定结构。',
      '结论先行，层次清晰；标题与目录能独立表达逻辑。',
      '事实、数据与引用逐条核对；未确认处明确标注。',
      '术语与命名全文一致，交付前做一次可读性校对。'
    ],
    roles: [
      { name: 'outline', role: '结构与提纲', tier: 'economy', responsibilities: ['明确受众与目标', '拟定结构与关键信息'], deliverables: ['提纲'], doD: ['结构覆盖全部目标'] },
      { name: 'drafter', role: '初稿撰写', tier: 'standard', responsibilities: ['按提纲展开完整内容', '保持术语一致'], deliverables: ['初稿'], doD: ['无遗漏章节'] },
      { name: 'fact-check', role: '事实核查', tier: 'economy', responsibilities: ['核对数据、引用与命名'], deliverables: ['核查清单'], doD: ['存疑项已标注'] },
      { name: 'editor', role: '校对定稿', tier: 'standard', responsibilities: ['润色可读性与一致性'], deliverables: ['定稿'], doD: ['可直接交付目标受众'] }
    ],
    checklist: ['受众与目标明确', '事实引用已核查', '术语一致', '格式可直接使用']
  }
]

/** Industry catalog: used to infer which domain's standards apply to the user's goal. */
/** Cross-industry generic words that should not outweigh a specific domain keyword. */
const GENERIC_INDUSTRY_WORDS = new Set([
  'ai', 'llm', 'agent', 'app', 'o2o', 'api', 'saas', 'mes',
  '产品', '平台', '系统', '内容', '网站', '代码', '开发', '编程',
  '接口', '架构', '研发', '程序', '测试', '部署', '插件'
])

function keywordHit (text, kw) {
  if (!kw) return false
  if (/^[a-z0-9]+$/i.test(kw)) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(text)
  }
  return text.includes(kw)
}

function normalizeStandardId (raw) {
  return clip(raw, 80).trim().replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
}

const INDUSTRIES = [
  { id: 'ai', name: '人工智能与大模型', keywords: ['ai', '人工智能', '大模型', 'llm', '智能体', 'agent', '提示词', '生成式', '机器学习', '模型评测', 'rag'], query: '人工智能 大模型 国家标准 行业标准 治理 合规 最新' },
  { id: 'finance', name: '金融与支付', keywords: ['金融', '支付', '银行', '保险', '证券', '基金', '理财', '信贷', '收单', '银行卡', '交易清算', '风控'], query: '金融 支付 国家标准 行业标准 监管合规 数据安全 最新' },
  { id: 'healthcare', name: '医疗与健康', keywords: ['医疗', '医院', '病历', '诊疗', '药品', '临床', '患者', '健康', '健康档案', '健康数据', '医疗器械', '医美'], query: '医疗健康 健康数据 医疗器械 国家标准 行业标准 合规 最新' },
  { id: 'ecommerce', name: '电商与零售', keywords: ['电商', '购物', '零售', '订单', '商品', '店铺', '物流', '履约', '供应链', '促销'], query: '电子商务 零售 国家标准 行业标准 消费者权益 合规 最新' },
  { id: 'education', name: '教育与培训', keywords: ['教育', '教学', '课程', '学生', '考试', '培训', '校园', '在线学习'], query: '教育 在线培训 国家标准 行业标准 未成年人保护 合规 最新' },
  { id: 'automotive', name: '汽车与出行', keywords: ['汽车', '车机', '自动驾驶', '智能驾驶', '车联网', '出行', '网约车', '车载'], query: '汽车 智能网联 自动驾驶 国家标准 行业标准 最新' },
  { id: 'government', name: '政务与公共服务', keywords: ['政务', '政府', '公文', '审批', '公共服务', '智慧城市', '电子政务'], query: '电子政务 公共服务 国家标准 行业标准 无障碍 最新' },
  { id: 'legal', name: '法务与数据合规', keywords: ['法务', '合同', '合规', '隐私', '个人信息', '数据保护', '法律', '著作权', '跨境数据'], query: '个人信息保护 数据安全 合规 国家标准 行业标准 最新' },
  { id: 'manufacturing', name: '工业与制造', keywords: ['制造', '工厂', '工业', '设备', '产线', 'mes', '质量体系', '生产管理'], query: '工业制造 质量管理 国家标准 行业标准 最新' },
  { id: 'software', name: '软件与信息技术', keywords: ['软件', '插件', '代码', '开发', '编程', '系统', 'api', 'saas', '平台', '接口', '架构', '研发', '程序', '测试', '部署'], query: '软件工程 信息技术 国家标准 行业标准 文档 安全 最新' },
  { id: 'internet', name: '互联网与内容服务', keywords: ['互联网', 'app', '小程序', '社交', '内容', '社区', '用户增长', '直播', 'o2o', '网站', '产品'], query: '互联网信息服务 移动应用 国家标准 行业标准 合规 最新' },
  { id: 'general', name: '通用与跨行业', keywords: [], query: '通用 国家标准 行业标准 数据安全 合规 最新' }
]

/**
 * Built-in confirmed standards library (working index; clauses must be verified against
 * the official published version before any compliance claim).
 */
const BUILTIN_STANDARDS = [
  {
    id: 'gb-t-35273', code: 'GB/T 35273—2020', name: '信息安全技术 个人信息安全规范',
    industry: '法务与数据合规', industries: ['internet', 'ai', 'ecommerce', 'finance', 'legal', 'software'],
    keywords: ['个人信息', '隐私', '授权同意', '最小必要', '数据主体', '数据安全'],
    source: '国家市场监督管理总局 / 国家标准化管理委员会', url: 'https://openstd.samr.gov.cn/',
    scope: '处理个人信息的产品与服务，覆盖收集、存储、使用、共享与删除全生命周期。',
    principles: ['收集个人信息须明示目的、方式与范围并取得授权同意，遵循最小必要。', '敏感个人信息单独同意并加强保护；提供查询、更正、删除与撤回同意通道。'],
    checklist: ['隐私政策与授权时机一致', '权限申请与功能目的对应', '个人信息留存与删除策略明确'],
    builtin: true, status: 'confirmed', confirmedByUser: false
  },
  {
    id: 'iso-iec-42001', code: 'ISO/IEC 42001:2023', name: '人工智能管理体系（AIMS）',
    industry: '人工智能与大模型', industries: ['ai'],
    keywords: ['ai', '人工智能', '大模型', '智能体', '模型治理', '风险管理', '评测'],
    source: 'ISO/IEC', url: 'https://www.iso.org/standard/81230.html',
    scope: '组织级 AI 生命周期治理，覆盖风险评估、数据治理、透明性与持续监控。',
    principles: ['建立 AI 风险清单与影响评估，明确责任人与人工监督节点。', '对模型能力边界、评测基线与变更回归保留可追溯记录。'],
    checklist: ['AI 风险与责任矩阵已定义', '评测基线与上线门槛明确', '人工接管与事件响应流程可追溯'],
    builtin: true, status: 'confirmed', confirmedByUser: false
  },
  {
    id: 'iso-iec-27001', code: 'ISO/IEC 27001:2022', name: '信息安全管理体系（ISMS）',
    industry: '软件与信息技术', industries: ['software', 'internet', 'finance', 'healthcare', 'general'],
    keywords: ['信息安全', '安全', '权限', '审计', '访问控制', '风险管理'],
    source: 'ISO/IEC', url: 'https://www.iso.org/standard/27001',
    scope: '信息系统与数据的保密性、完整性、可用性保护及安全治理。',
    principles: ['基于风险评估选择控制措施，落实最小权限与职责分离。', '保留审计日志与事件响应记录，定期复核有效性。'],
    checklist: ['访问控制与最小权限已落实', '审计日志与告警可追溯', '变更与事件响应流程已定义'],
    builtin: true, status: 'confirmed', confirmedByUser: false
  },
  {
    id: 'wcag-22', code: 'WCAG 2.2', name: 'Web 内容无障碍指南',
    industry: '互联网与内容服务', industries: ['internet', 'software', 'government', 'education'],
    keywords: ['无障碍', '可访问性', 'a11y', '界面', 'ui', '键盘导航', '对比度'],
    source: 'W3C WAI', url: 'https://www.w3.org/TR/WCAG22/',
    scope: 'Web 与交互界面的可感知、可操作、可理解与健壮性要求。',
    principles: ['所有关键功能支持键盘操作与清晰焦点态，文本与控件对比度达标。', '为图片、表单错误与动态状态提供可替代文本与可读提示。'],
    checklist: ['键盘完整可达', '对比度与字号达标', '错误提示与标签语义清晰'],
    builtin: true, status: 'confirmed', confirmedByUser: false
  },
  {
    id: 'gb-t-8567', code: 'GB/T 8567—2006', name: '计算机软件文档编制规范',
    industry: '软件与信息技术', industries: ['software'],
    keywords: ['文档', '需求规格', '设计文档', '测试报告', '软件交付', '开发'],
    source: '国家市场监督管理总局 / 国家标准化管理委员会', url: 'https://openstd.samr.gov.cn/',
    scope: '软件生命周期各阶段文档的种类、内容与编制要求。',
    principles: ['需求、设计、测试与验收文档与代码版本保持一致。', '文档粒度与项目规模匹配，避免空泛或滞后。'],
    checklist: ['需求与验收标准可追溯', '接口与契约文档与实现一致', '交付物清单完整'],
    builtin: true, status: 'confirmed', confirmedByUser: false
  },
  {
    id: 'pci-dss-v4', code: 'PCI DSS v4.0', name: '支付卡行业数据安全标准',
    industry: '金融与支付', industries: ['finance', 'ecommerce'],
    keywords: ['支付', '支付卡', '银行卡', '卡号', '收单', '信用卡'],
    source: 'PCI SSC', url: 'https://www.pcisecuritystandards.org/',
    scope: '涉及支付卡持卡人数据与支付传输、存储的系统。',
    principles: ['不存储敏感认证数据，传输与存储加密，网络分段隔离。', '定期漏洞扫描、访问控制与日志审计。'],
    checklist: ['卡数据不落明文日志', '传输与存储加密已确认', '支付链路权限与审计齐全'],
    builtin: true, status: 'confirmed', confirmedByUser: false
  },
  {
    id: 'iso-13485', code: 'ISO 13485:2016', name: '医疗器械 质量管理体系 用于法规的要求',
    industry: '医疗与健康', industries: ['healthcare'],
    keywords: ['医疗器械', '质量体系', '临床', '注册', '生产质量管理'],
    source: 'ISO', url: 'https://www.iso.org/standard/59752.html',
    scope: '医疗器械设计开发、生产、安装与服务全过程质量管理。',
    principles: ['设计输入输出与验证确认形成闭环，风险管理与变更控制留痕。', '全过程可追溯，满足适用法规注册与不良事件报告要求。'],
    checklist: ['设计验证与确认记录完整', '风险与变更控制可追溯', '法规适用清单已核对'],
    builtin: true, status: 'confirmed', confirmedByUser: false
  },
  {
    id: 'gdpr', code: 'EU GDPR (2016/679)', name: '欧盟通用数据保护条例',
    industry: '法务与数据合规', industries: ['internet', 'ai', 'ecommerce', 'legal', 'general'],
    keywords: ['欧盟', 'gdpr', '跨境', '数据保护', '个人隐私', '被遗忘权'],
    source: 'European Union', url: 'https://eur-lex.europa.eu/eli/reg/2016/679/oj',
    scope: '面向欧盟居民的个人数据处理与跨境传输活动。',
    principles: ['明确处理合法性基础与数据主体权利响应流程。', '跨境传输与处理协议需有合法机制并记录影响评估。'],
    checklist: ['合法性基础与同意记录明确', '数据主体权利响应路径可用', '跨境传输机制已评估'],
    builtin: true, status: 'confirmed', confirmedByUser: false
  }
]

function clip (value, max) {
  return String(value ?? '').trim().slice(0, max)
}

/** v3.11 多会话归属：所有 sessionId 入口与比较共用同一规范化（去首尾空白、截断 120）。
 * 旧 state 的 run 可能不带 sessionId；只有无 sourceSessionId 的遗留 run 才允许跨会话回落，
 * 来源会话明确时绝不能借当前全局 currentRunId 读取他人的 roster。
 */
function normalizeSessionId (value) {
  return clip(value, 120)
}

/** readiness / 会话目标校验：遗留 run 的 sessionId 为 null/'' 时对所有会话兼容。 */
function runBelongsToSession (run, sessionId) {
  const sid = normalizeSessionId(sessionId)
  if (!sid) return true
  const rsid = normalizeSessionId(run && run.sessionId)
  return !rsid || rsid === sid
}

function stamp () {
  return new Date().toISOString()
}

function nextStamp (previous) {
  const now = Date.now()
  const prev = previous ? Date.parse(previous) : 0
  return new Date(Number.isFinite(prev) && now <= prev ? prev + 1 : now).toISOString()
}

function dataFile () {
  return join(homedir(), '.dsh', 'my-teams.json')
}

function seed () {
  return {
    version: SCHEMA,
    mode: 'single',
    activeTeamIds: [],
    teams: [
      {
        id: 'dev',
        name: 'AI 产品开发团队',
        description: '负责需求分析、架构设计、代码实现与代码评审。',
        tags: ['产品', '研发'],
        color: 'blue',
        instructions: '',
        members: [
          { name: 'dev-analyst', role: '需求分析师', description: '拆解需求、梳理验收标准。' },
          { name: 'dev-architect', role: '架构师', description: '设计系统架构与技术选型。' },
          { name: 'dev-coder', role: '开发工程师', description: '实现功能并补充单元测试。' },
          { name: 'dev-reviewer', role: '代码评审', description: '审查代码质量与安全。' }
        ]
      },
      {
        id: 'ops',
        name: 'AI 产品运营团队',
        description: '负责用户增长、内容运营、数据分析与反馈闭环。',
        tags: ['运营', '增长'],
        color: 'violet',
        instructions: '',
        members: [
          { name: 'ops-growth', role: '增长运营', description: '设计增长实验与拉新策略。' },
          { name: 'ops-content', role: '内容运营', description: '策划并生产运营内容。' },
          { name: 'ops-data', role: '数据分析', description: '搭建指标体系与归因分析。' }
        ]
      },
      {
        id: 'sre',
        name: 'AI 产品运维团队',
        description: '负责部署发布、监控告警、稳定性与故障响应。',
        tags: ['运维', '稳定性'],
        color: 'emerald',
        instructions: '',
        members: [
          { name: 'sre-release', role: '发布工程师', description: '管理发布流水线与回滚。' },
          { name: 'sre-monitor', role: '监控告警', description: '配置监控与告警规则。' },
          { name: 'sre-oncall', role: '故障响应', description: '值班处置与故障复盘。' }
        ]
      },
      {
        id: 'research',
        name: '市场调研团队',
        description: '对目标市场做深度调研（行业、用户、竞品），并产出可落地执行的 MRD。',
        tags: ['调研', '市场'],
        color: 'amber',
        instructions: '',
        members: [
          { name: 'res-scope', role: '调研规划负责人', description: '澄清调研问题与假设，设计行业/用户/竞品的数据收集计划。' },
          { name: 'res-industry', role: '行业研究员', description: '市场规模、供需、政策与技术趋势调研，多信源交叉验证并标注数据可信度。' },
          { name: 'res-competitor', role: '竞品分析师', description: '拆解竞品定位、功能、定价与差异化，输出竞争格局结论。' },
          { name: 'res-user', role: '用户研究员', description: '设计访谈/问卷方案，构建用户画像，提炼痛点与未满足需求。' },
          { name: 'res-mrd', role: 'MRD 撰写人', description: '汇总调研结论，产出可落地执行的 MRD：市场机会、目标用户、需求优先级、成功指标、风险与排期建议。' },
          { name: 'res-review', role: '评审顾问', description: '用产品/商业化视角评审 MRD，补齐论证缺口并确认可执行性。' }
        ]
      }
    ],
    policy: {
      maxAgents: 8,
      maxConcurrent: 4,
      budgetK: 100,
      methodologyPolicy: 'smart',
      bindPlaybookByDefault: false,
      modelTiers: { ...TIER_DEFAULT }
    },
    constitution: [...CONSTITUTION],
    customPlaybooks: [],
    customStandards: [],
    pendingStandards: [],
    runs: [],
    timeout: normalizeTimeout(null),
    updatedAt: stamp()
  }
}

function normalizePlaybook (raw, builtin = false) {
  if (!raw || typeof raw !== 'object') return null
  const id = clip(raw.id, 80).replace(/[^a-zA-Z0-9_-]/g, '-')
  const name = clip(raw.name, 80)
  if (!id || !name) return null
  const roles = Array.isArray(raw.roles) ? raw.roles.slice(0, 16).map((r) => ({
    name: clip(r?.name, 60),
    role: clip(r?.role, 80),
    tier: ['strong', 'standard', 'economy'].includes(r?.tier) ? r.tier : 'standard',
    responsibilities: (Array.isArray(r?.responsibilities) ? r.responsibilities : []).map((x) => clip(x, 300)).filter(Boolean),
    deliverables: (Array.isArray(r?.deliverables) ? r.deliverables : []).map((x) => clip(x, 200)).filter(Boolean),
    doD: (Array.isArray(r?.doD) ? r.doD : []).map((x) => clip(x, 200)).filter(Boolean)
  })).filter((r) => r.name) : []
  return {
    id,
    name,
    builtin,
    description: clip(raw.description, 400),
    keywords: (Array.isArray(raw.keywords) ? raw.keywords : []).map((x) => clip(x, 40).toLowerCase()).filter(Boolean).slice(0, 40),
    principles: (Array.isArray(raw.principles) ? raw.principles : []).map((x) => clip(x, 300)).filter(Boolean).slice(0, 16),
    roles,
    checklist: (Array.isArray(raw.checklist) ? raw.checklist : []).map((x) => clip(x, 200)).filter(Boolean).slice(0, 16)
  }
}

/* ---------- v3.13 全局视图：工作区归属（纯增量字段，不改变会话隔离语义） ---------- */
const DEFAULT_WORKSPACE_ID = 'default'
const DEFAULT_WORKSPACE_NAME = '默认工作区'
const GLOBAL_VIEW_RUN_LOG_LIMIT = 20 // globalView.runs[].logs 每个运行保留的最近日志条数
const GLOBAL_VIEW_LOG_LIMIT = 80 // globalView.logs 跨运行汇总的最近日志条数

/** 工作区 ID/名称归一化：缺失或空白回退默认值（绝不臆造具体工作区名）。 */
function normalizeWorkspaceId (raw) {
  return clip(raw, 120) || DEFAULT_WORKSPACE_ID
}

function normalizeWorkspaceName (raw) {
  return clip(raw, 120) || DEFAULT_WORKSPACE_NAME
}

/**
 * 采集 start_run 的工作区信息：显式 body.workspaceId/workspaceName > body.workspaceHint >
 * 宿主上下文（exec.agent.session，只读尝试）> 默认值；只有名称没有 ID 时按名称生成稳定 ID，
 * 避免不同工作区因共用 default 被合并。
 */
function resolveRunWorkspace (body, supplied) {
  const b = body && typeof body === 'object' ? body : {}
  const s = supplied && typeof supplied === 'object' ? supplied : {}
  const hint = clip(b.workspaceHint, 120)
  const name = clip(b.workspaceName, 120) || hint || clip(s.workspaceName, 120) || DEFAULT_WORKSPACE_NAME
  const explicitId = clip(b.workspaceId, 120) || clip(s.workspaceId, 120)
  const id = explicitId || (name !== DEFAULT_WORKSPACE_NAME ? `ws-${clip(slug(name), 80)}` : DEFAULT_WORKSPACE_ID)
  return { workspaceId: id, workspaceName: name }
}

/** 只读尝试从宿主 exec.agent.session 采集工作区字段；任何异常/缺失均返回空串，由调用方回退默认值。 */
function collectWorkspaceFromExec (exec) {
  const out = { workspaceId: '', workspaceName: '' }
  try {
    const agent = exec && typeof exec === 'object' ? exec.agent : null
    const session = agent && typeof agent === 'object' ? (agent.session || null) : null
    const ws = session && typeof session === 'object' && session.workspace && typeof session.workspace === 'object' ? session.workspace : null
    if (session && typeof session === 'object') {
      out.workspaceId = clip(session.workspaceId ?? session.workspace_id ?? (ws && (ws.id ?? ws.workspaceId)) ?? '', 120)
      out.workspaceName = clip(session.workspaceName ?? session.workspaceTitle ?? session.workspace_name ?? (ws && (ws.name ?? ws.title)) ?? '', 120)
    }
    if (!out.workspaceId && agent && typeof agent === 'object') out.workspaceId = clip(agent.workspaceId ?? '', 120)
    if (!out.workspaceName && agent && typeof agent === 'object') out.workspaceName = clip(agent.workspaceName ?? agent.workspaceTitle ?? '', 120)
  } catch { /* 拿不到上下文就回退默认值 */ }
  return out
}

function normalizeRun (raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = clip(raw.id, 80)
  if (!id) return null
  return {
    id,
    sessionId: normalizeSessionId(raw.sessionId) || null,
    workspaceId: normalizeWorkspaceId(raw.workspaceId),
    workspaceName: normalizeWorkspaceName(raw.workspaceName),
    goal: clip(raw.goal, LIMITS.goal),
    playbookId: raw.playbookId ? clip(raw.playbookId, 80) : null,
    playbookName: raw.playbookName ? clip(raw.playbookName, 80) : null,
    industry: raw.industry ? clip(raw.industry, 80) : null,
    standardIds: (Array.isArray(raw.standardIds) ? raw.standardIds : []).map((x) => clip(x, 80)).filter(Boolean).slice(0, 12),
    standardNames: (Array.isArray(raw.standardNames) ? raw.standardNames : []).map((x) => clip(x, 160)).filter(Boolean).slice(0, 12),
    standardStatus: ['library', 'pending_confirmation', 'none'].includes(raw.standardStatus) ? raw.standardStatus : 'none',
    confidence: typeof raw.confidence === 'number' ? raw.confidence : null,
    playbookSource: ['user', 'matched'].includes(raw.playbookSource) ? raw.playbookSource : null,
    methodologyPolicy: METHODOLOGY_POLICIES.includes(raw.methodologyPolicy) ? raw.methodologyPolicy : null,
    status: ['running', 'done', 'stopped'].includes(raw.status) ? raw.status : 'running',
    decision: clip(raw.decision, 500),
    agents: Array.isArray(raw.agents) ? raw.agents.slice(0, 40) : [],
    tasks: Array.isArray(raw.tasks) ? raw.tasks.slice(0, 120) : [],
    logs: Array.isArray(raw.logs) ? raw.logs.slice(-100) : [],
    pendingInterventions: (Array.isArray(raw.pendingInterventions) ? raw.pendingInterventions : []).slice(-20).map((x) => ({
      id: clip(x?.id, 80),
      text: clip(x?.text, LIMITS.log),
      createdAt: x?.createdAt || stamp(),
      source: ['user', 'lead', 'system'].includes(x?.source) ? x.source : 'user',
      kind: clip(x?.kind, 40) || 'user-message'
    })).filter((x) => x.id && x.text),
    createdAt: raw.createdAt || stamp(),
    updatedAt: raw.updatedAt || stamp()
  }
}

function normalizeTimeoutConfig (raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const timeoutMinutes = clampInt(r.timeoutMinutes, 1, 120, 15)
  const warningRatio = typeof r.warningRatio === 'number' && Number.isFinite(r.warningRatio) && r.warningRatio >= 0.1 && r.warningRatio <= 0.99
    ? r.warningRatio : TO_RULES.warningRatio
  const disposeMinutes = clampInt(r.disposeMinutes, 1, 60, TO_RULES.disposeMinutes)
  return {
    timeoutMinutes,
    warningRatio,
    disposeMinutes,
    customMinutesMin: TO_RULES.customMinutesMin,
    customMinutesMax: TO_RULES.customMinutesMax,
    tickMs: TO_RULES.tickMs
  }
}

function normalizeTimeoutMember (raw, config, catchUp = true) {
  if (!raw || typeof raw !== 'object') return null
  const name = clip(raw.name, LIMITS.memberName)
  if (!name) return null
  const now = Date.now()
  const timeoutMs = Number.isFinite(raw.timeoutMs) && raw.timeoutMs > 0 ? raw.timeoutMs : config.timeoutMinutes * 60 * 1000
  const hasStartedAt = Number.isFinite(raw.startedAt)
  const startedAt = hasStartedAt ? raw.startedAt : now
  const backend = timeoutBackendOf(raw.backend || raw.model)
  const requestStatus = ['none', 'requesting', 'confirmed'].includes(raw.requestStatus) ? raw.requestStatus : 'none'
  const monitorCanceled = raw.monitorCanceled === true || raw.cancelled === true
  // 重启/重载按 startedAt 追平停机时长；已取消监控/停止请求/宿主确认/结束态不递减。
  // 旧 state 无 startedAt 时无法推算经过时间，保守沿用磁盘 remainingMs。
  const monitorPaused = raw.monitorPaused === true || raw.contextExhausted === true
  const frozen = monitorCanceled || requestStatus !== 'none' || raw.ended === true || monitorPaused
  const savedRemainingMs = Number.isFinite(raw.remainingMs) ? raw.remainingMs : null
  const remainingMs = (frozen || !catchUp || !hasStartedAt) && savedRemainingMs != null
    ? savedRemainingMs
    : timeoutMs - Math.max(0, now - startedAt)
  const m = {
    name,
    role: clip(raw.role, LIMITS.memberRole),
    backend,
    backendLabel: TO_CAP[backend].label,
    timeoutMs,
    startedAt,
    remainingMs,
    usedPct: 0,
    stage: 'normal',
    overdueSince: Number.isFinite(raw.overdueSince) ? raw.overdueSince : null,
    deadlineAt: Number.isFinite(raw.deadlineAt) ? raw.deadlineAt : null,
    overdueNotified: raw.overdueNotified === true,
    escalated: raw.escalated === true,
    notifySent: raw.notifySent === true,
    disposedByLead: raw.disposedByLead === true,
    userPriority: raw.userPriority === true,
    requestStatus,
    monitorCanceled,
    ended: raw.ended === true,
    monitorPaused,
    contextExhausted: monitorPaused,
    pauseReason: monitorPaused ? (clip(raw.pauseReason, 40) || 'context_exhausted') : '',
    deferredInterventions: (Array.isArray(raw.deferredInterventions) ? raw.deferredInterventions : []).slice(-20).map((x) => ({
      key: clip(x && x.key, 40),
      text: clip(x && x.text, LIMITS.log),
      source: x && x.source === 'lead' ? 'lead' : x && x.source === 'user' ? 'user' : 'system',
      kind: clip(x && x.kind, 40)
    })).filter((x) => x.key && x.text),
    manualNote: clip(raw.manualNote, LIMITS.log)
  }
  m.stage = timeoutStageOf(m, config)
  m.usedPct = timeoutUsedPctOf(m)
  return m
}

/** 旧 state 缺 timeout 字段时回退默认值，不升级 schema、不崩溃。 */
function normalizeTimeoutRun (raw, config, catchUp = true) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const members = {}
  const src = r.members && typeof r.members === 'object' ? r.members : {}
  for (const key of Object.keys(src).slice(0, 40)) {
    const m = normalizeTimeoutMember(src[key], config, catchUp)
    if (m) members[m.name] = m
  }
  const run = { members, queue: [], summary: { total: 0, monitored: 0, pending: 0 } }
  timeoutRefreshRun(run, config)
  return run
}

function normalizeTimeout (raw, runningIds = null) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const config = normalizeTimeoutConfig(r.config)
  const byRun = {}
  const src = r.byRun && typeof r.byRun === 'object' ? r.byRun : {}
  for (const key of Object.keys(src).slice(0, MAX_RUNS)) {
    // 仅对仍在运行的 run 追平；已结束 run 与 timeoutTickAt 保持一致，冻结旧值。
    byRun[key] = normalizeTimeoutRun(src[key], config, runningIds ? runningIds.has(key) : true)
  }
  // 兼容形如 state.timeout.members[name] 的扁平结构（旧/手工状态）。
  // 仅扁平旧结构镜像顶层字段；结构化 byRun 下顶层保持空，避免按插入顺序暴露最早 run。
  let flat = { members: {}, queue: [], summary: { total: 0, monitored: 0, pending: 0 } }
  if (!Object.keys(byRun).length && r.members && typeof r.members === 'object') {
    flat = normalizeTimeoutRun({ members: r.members, queue: r.queue }, config)
    byRun['__default__'] = flat
  }
  return {
    config,
    byRun,
    members: flat.members,
    queue: flat.queue,
    summary: flat.summary,
    serverAt: Date.now()
  }
}

function normalize (raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.teams)) return null
  const ids = new Set()
  const memberNames = new Set()
  const seenNames = new Set()
  const teams = []

  for (let i = 0; i < Math.min(raw.teams.length, LIMITS.teams); i++) {
    const t = raw.teams[i]
    if (!t || typeof t !== 'object') continue
    let id = clip(t.id, 100)
    if (!id) id = `team-${i + 1}`
    let n = 2
    while (ids.has(id)) id = `${clip(t.id, 100) || `team-${i + 1}`}-${n++}`
    ids.add(id)

    let name = clip(t.name, LIMITS.name) || `未命名团队 ${i + 1}`
    const base = name
    n = 2
    while (seenNames.has(name.toLowerCase())) {
      const suffix = ` (${n++})`
      name = clip(base, LIMITS.name - suffix.length) + suffix
    }
    seenNames.add(name.toLowerCase())

    const tags = []
    if (Array.isArray(t.tags)) {
      for (const tag of t.tags) {
        const clean = clip(tag, LIMITS.tag)
        if (clean && !tags.some((x) => x.toLowerCase() === clean.toLowerCase())) tags.push(clean)
        if (tags.length >= LIMITS.tags) break
      }
    } else if (typeof t.tags === 'string' && t.tags.trim()) {
      for (const tag of t.tags.split(/[,，]/)) {
        const clean = clip(tag, LIMITS.tag)
        if (clean && !tags.some((x) => x.toLowerCase() === clean.toLowerCase())) tags.push(clean)
        if (tags.length >= LIMITS.tags) break
      }
    }

    const members = []
    if (Array.isArray(t.members)) {
      for (const m of t.members) {
        if (!m || typeof m !== 'object') continue
        const memberName = clip(m.name, LIMITS.memberName)
        if (!memberName || memberNames.has(memberName.toLowerCase())) continue
        memberNames.add(memberName.toLowerCase())
        members.push({
          name: memberName,
          role: clip(m.role, LIMITS.memberRole),
          description: clip(m.description, LIMITS.memberDescription)
        })
        if (members.length >= LIMITS.members) break
      }
    }

    teams.push({
      ...t,
      id,
      name,
      description: clip(t.description, LIMITS.description),
      tags,
      color: COLORS.includes(t.color) ? t.color : COLORS[i % COLORS.length],
      instructions: clip(t.instructions, LIMITS.instructions),
      members
    })
  }

  const legacyId = raw.activeTeamId != null && raw.activeTeamId !== '' ? [String(raw.activeTeamId)] : []
  let activeTeamIds = Array.isArray(raw.activeTeamIds)
    ? raw.activeTeamIds.map((x) => String(x ?? '').trim())
    : legacyId
  activeTeamIds = [...new Set(activeTeamIds)].filter((id) => ids.has(id))

  const mode = raw.mode === 'multi' || (raw.mode !== 'single' && activeTeamIds.length > 1)
    ? 'multi'
    : 'single'
  if (mode === 'single') activeTeamIds = activeTeamIds.slice(0, 1)

  const p = raw.policy && typeof raw.policy === 'object' ? raw.policy : {}
  const tiers = p.modelTiers && typeof p.modelTiers === 'object' ? p.modelTiers : {}
  const methodologyPolicy = policyOf(p)
  const policy = {
    maxAgents: clampInt(p.maxAgents, 1, 32, 8),
    maxConcurrent: clampInt(p.maxConcurrent, 1, 8, 4),
    budgetK: clampInt(p.budgetK, 5, 1000, 100),
    methodologyPolicy,
    bindPlaybookByDefault: methodologyPolicy === 'bind',
    modelTiers: {
      strong: clip(tiers.strong, 120) || TIER_DEFAULT.strong,
      standard: clip(tiers.standard, 120) || TIER_DEFAULT.standard,
      economy: clip(tiers.economy, 120) || TIER_DEFAULT.economy
    }
  }

  const customPlaybooks = (Array.isArray(raw.customPlaybooks) ? raw.customPlaybooks : [])
    .map((x) => normalizePlaybook(x, false))
    .filter(Boolean)
    .slice(0, 20)

  const customStandards = (Array.isArray(raw.customStandards) ? raw.customStandards : [])
    .map((x) => normalizeStandard(x, false))
    .filter((x) => x && !BUILTIN_STANDARDS.some((b) => b.id === x.id))
    .slice(0, 40)
  const pendingStandards = (Array.isArray(raw.pendingStandards) ? raw.pendingStandards : [])
    .map((x) => normalizeStandard(x, false))
    .filter(Boolean)
    .slice(0, 20)

  const runs = (Array.isArray(raw.runs) ? raw.runs : []).map(normalizeRun).filter(Boolean).slice(0, MAX_RUNS)
  const runningIds = new Set(runs.filter((r) => r && r.status === 'running').map((r) => r.id))
  return {
    version: SCHEMA,
    mode,
    activeTeamIds,
    teams,
    policy,
    constitution: (Array.isArray(raw.constitution) && raw.constitution.length
      ? raw.constitution.map((x) => clip(x, 300)).filter(Boolean)
      : [...CONSTITUTION]).slice(0, 24),
    customPlaybooks,
    customStandards,
    pendingStandards,
    runs,
    timeout: normalizeTimeout(raw.timeout, runningIds),
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : stamp()
  }
}

function clampInt (value, min, max, fallback) {
  const n = Number(value)
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback
}

/** 严格整数校验：仅接受范围内的整数或纯数字字符串，非法返回 null（不静默回退）。 */
function strictInt (value, min, max) {
  if (typeof value === 'number') return Number.isInteger(value) && value >= min && value <= max ? value : null
  if (typeof value === 'string' && /^\s*\d+\s*$/.test(value)) {
    const n = Number(value)
    return n >= min && n <= max ? n : null
  }
  return null
}

function load () {
  try {
    const file = dataFile()
    if (!existsSync(file)) return seed()
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    const next = normalize(raw)
    if (!next) return seed()
    if (raw.version !== SCHEMA || !Array.isArray(raw.customStandards) || !Array.isArray(raw.pendingStandards)
      || typeof raw.updatedAt !== 'string' || !raw.updatedAt) {
      try { save(next) } catch { /* keep normalized next */ }
    }
    return next
  } catch {
    return seed()
  }
}

function save (next) {
  const file = dataFile()
  mkdirSync(dirname(file), { recursive: true })
  const lock = `${file}.lock`
  let fd = -1
  for (let i = 0; i < 6; i++) {
    try { fd = openSync(lock, 'wx'); break }
    catch {
      try { if (Date.now() - statSync(lock).mtimeMs > 10000) unlinkSync(lock); continue }
      catch { /* lock vanished */ }
      const until = Date.now() + 15
      while (Date.now() < until) { /* brief wait for the other writer */ }
    }
  }
  if (fd < 0) throw new Error('data file lock busy')
  const tmp = `${file}.tmp-${process.pid}-${++saveSeq}`
  try {
    const payload = JSON.stringify(next, null, 2)
    writeFileSync(tmp, payload, 'utf8')
    try { renameSync(tmp, file) }
    catch { writeFileSync(file, payload, 'utf8') }
  } finally {
    try { closeSync(fd) } catch { /* non-fatal */ }
    try { if (existsSync(tmp)) unlinkSync(tmp) } catch { /* non-fatal */ }
    try { unlinkSync(lock) } catch { /* non-fatal */ }
  }
}

let saveSeq = 0
let lastSaveError = null
let state = load()

function commit (raw) {
  const next = normalize(raw)
  if (!next) return null
  next.updatedAt = nextStamp(state.updatedAt)
  try { save(next); lastSaveError = null }
  catch (e) { lastSaveError = String(e?.message || e); console.error('[my-teams] save failed:', e) }
  state = next
  return next
}

function allPlaybooks (current = state) {
  return [...BUILTIN_PLAYBOOKS, ...current.customPlaybooks]
}

function normalizeStandard (raw, builtin = false) {
  if (!raw || typeof raw !== 'object') return null
  const id = normalizeStandardId(raw.id)
  const name = clip(raw.name, 160)
  if (!id || !name) return null
  const industry = clip(raw.industry, 80)
  const industries = (Array.isArray(raw.industries) ? raw.industries : []).map((x) => clip(x, 40)).filter(Boolean)
  const matched = INDUSTRIES.find((x) => x.name === industry)
  if (matched) industries.push(matched.id)
  return {
    id,
    code: clip(raw.code, 80),
    name,
    industry,
    industries: [...new Set(industries)].slice(0, 12),
    keywords: (Array.isArray(raw.keywords) ? raw.keywords : []).map((x) => clip(x, 40).toLowerCase()).filter(Boolean).slice(0, 40),
    source: clip(raw.source, 160),
    url: clip(raw.url, 300),
    scope: clip(raw.scope, 500),
    principles: (Array.isArray(raw.principles) ? raw.principles : []).map((x) => clip(x, 300)).filter(Boolean).slice(0, 12),
    checklist: (Array.isArray(raw.checklist) ? raw.checklist : []).map((x) => clip(x, 200)).filter(Boolean).slice(0, 12),
    builtin,
    status: raw.status === 'draft' ? 'draft' : 'confirmed',
    confirmedByUser: builtin ? false : raw.confirmedByUser === true,
    origin: builtin ? 'builtin' : (raw.confirmedByUser === true ? 'user' : 'draft'),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : stamp()
  }
}

function allStandards (current = state) {
  return [...BUILTIN_STANDARDS.map((s) => ({ ...s, origin: 'builtin' })), ...current.customStandards]
}

/** Infer the industry from the user's goal using keyword scoring. */
function detectIndustry (goal, workspaceHint = '') {
  const text = `${goal || ''} ${workspaceHint || ''}`.toLowerCase()
  const scores = INDUSTRIES.filter((ind) => ind.id !== 'general').map((ind) => {
    let score = 0
    const hits = []
    for (const kw of ind.keywords) {
      if (keywordHit(text, kw)) {
        // 行业专属词优先；app / 产品 / 平台 / 开发 等泛词仅作兜底弱信号，避免误判医疗 App 之类的复合目标。
        if (GENERIC_INDUSTRY_WORDS.has(kw)) continue
        score += kw.length >= 3 ? 3 : 2
        hits.push(kw)
      }
    }
    return { industry: ind, score, hits }
  }).sort((a, b) => b.score - a.score)
  let best = scores[0] && scores[0].score > 0 ? scores[0] : null
  if (!best) {
    const generic = INDUSTRIES.filter((ind) => ind.id !== 'general').map((ind) => {
      const hits = ind.keywords.filter((kw) => GENERIC_INDUSTRY_WORDS.has(kw) && keywordHit(text, kw))
      return { industry: ind, score: hits.length, hits }
    }).sort((a, b) => b.score - a.score)
    best = generic[0] && generic[0].score > 0 ? generic[0] : null
  }
  const second = scores[1]
  const margin = best ? best.score - (second ? second.score : 0) : 0
  const tied = !!(best && second && best.score > 0 && best.score === second.score)
  const confidence = !best ? 0
    : (tied || best.score <= 1 ? 0.35 : Math.min(0.98, 0.5 + best.score * 0.05 + Math.min(0.15, margin * 0.03)))
  return {
    industry: best ? { id: best.industry.id, name: best.industry.name, query: best.industry.query, hits: best.hits } : null,
    confidence: Number(confidence.toFixed(2)),
    candidates: scores.filter((s) => s.score >= 1).slice(0, 4).map((s) => ({ id: s.industry.id, name: s.industry.name, score: s.score }))
  }
}

/**
 * Industry → standard library lookup. On a miss, return search queries so the main
 * Agent can use web_search/web_fetch and submit a draft for user confirmation.
 */
function matchStandards (goal, workspaceHint = '', industryId = '') {
  const detected = detectIndustry(goal, workspaceHint)
  const chosen = industryId ? INDUSTRIES.find((x) => x.id === industryId) : null
  const industry = chosen ? { id: chosen.id, name: chosen.name, query: chosen.query, hits: detected.industry?.hits || [] } : detected.industry
  const text = `${goal || ''} ${workspaceHint || ''}`.toLowerCase()
  const library = allStandards().map((s) => {
    const industryMatch = industry ? (s.industries.includes(industry.id) || s.industry === industry.name) : false
    const kwHits = s.keywords.filter((kw) => kw.length >= (/[\u4e00-\u9fa5]/.test(kw) ? 2 : 3) && keywordHit(text, kw)).length
    return { s, industryMatch, kwHits, general: s.industries.includes('general') }
  }).filter((x) => industry
    ? (industry.id === 'general' || x.industryMatch || x.kwHits > 0)
    : x.kwHits > 0
  ).sort((a, b) =>
    (Number(b.industryMatch) - Number(a.industryMatch)) ||
    (b.kwHits - a.kwHits) ||
    (Number(a.general) - Number(b.general))
  ).map((x) => x.s)
  const shortGoal = clip(goal, 60)
  const searchQueries = industry
    ? [industry.query, `${industry.name} 强制性国家标准 行业标准 官方发布`, shortGoal ? `${shortGoal} 适用标准 合规要求` : `${industry.name} 合规标准 清单`]
    : [shortGoal ? `${shortGoal} 国家标准 行业标准 合规要求` : '国家标准 行业标准 检索']
  return {
    status: library.length ? 'hit' : 'miss',
    industry,
    confidence: detected.confidence,
    candidates: detected.candidates,
    standards: library.slice(0, 8),
    pending: state.pendingStandards,
    searchQueries,
    note: library.length
      ? '标准库已命中；具体条款以官方发布版本为准。'
      : '标准库暂无对应标准：请主 Agent 用 web_search / web_fetch 检索权威来源，整理草案后经用户明确确认再入库。'
  }
}

function findPlaybook (id, current = state) {
  return allPlaybooks(current).find((p) => p.id === id) || null
}

/** Domain detection: keyword scoring over goal + optional workspace hint. */
function matchPlaybook (goal, workspaceHint = '') {
  const text = `${goal || ''} ${workspaceHint || ''}`.toLowerCase()
  const scores = allPlaybooks().map((p) => {
    let score = 0
    const hits = []
    for (const kw of p.keywords) {
      if (kw && text.includes(kw)) {
        score += kw.length >= 3 ? 2 : 1
        hits.push(kw)
      }
    }
    return { playbook: p, score, hits }
  }).sort((a, b) => b.score - a.score)

  const best = scores[0]
  const margin = best && scores[1] ? best.score - scores[1].score : (best ? best.score : 0)
  const confidence = best && best.score >= 2 ? Math.min(0.98, 0.55 + best.score * 0.05 + Math.min(0.15, margin * 0.03)) : 0
  if (!best || best.score < 2) {
    return { playbook: null, confidence: 0, candidates: scores.slice(0, 3).map((s) => ({ id: s.playbook.id, name: s.playbook.name, score: s.score })), constitution: state.constitution }
  }
  return { playbook: best.playbook, confidence: Number(confidence.toFixed(2)), candidates: scores.slice(0, 3).map((s) => ({ id: s.playbook.id, name: s.playbook.name, score: s.score, hits: s.hits })), constitution: state.constitution }
}

/** Compose a role card: constitution + domain principles + confirmed standards + role duties + DoD. */
function roleCard (playbook, roleName, current = state, standards = []) {
  const role = playbook?.roles?.find((r) => r.name === roleName) || null
  const lines = [
    `## 角色卡：${role ? role.role : roleName}${playbook ? ` · ${playbook.name}` : ' · 自由编队'}`,
    '',
    '### 通用工作宪法（所有子 Agent 必须遵守）'
  ]
  for (const c of current.constitution) lines.push(`- ${c}`)
  if (playbook) {
    lines.push('', `### 领域方法论：${playbook.name}`)
    for (const p of playbook.principles) lines.push(`- ${p}`)
  }
  if (standards.length) {
    lines.push('', '### 适用行业标准（须以官方发布版本核对具体条款）')
    for (const s of standards) {
      lines.push(`- ${s.code ? s.code + ' ' : ''}${s.name}${s.source ? `（来源：${s.source}${s.url ? `，${s.url}` : ''}）` : ''}`)
      for (const p of s.principles || []) lines.push(`  - ${p}`)
    }
  }
  if (role) {
    lines.push('', '### 本角色职责')
    for (const r of role.responsibilities) lines.push(`- ${r}`)
    if (role.deliverables.length) lines.push('', '### 交付物', role.deliverables.map((x) => `- ${x}`).join('\n'))
    if (role.doD.length) lines.push('', '### 完成定义（DoD）', role.doD.map((x) => `- ${x}`).join('\n'))
    lines.push('', `### 建议模型档位：${role.tier}（${current.policy.modelTiers[role.tier] || TIER_DEFAULT[role.tier]}）`)
  }
  return lines.join('\n')
}

function activeTeams (current = state) {
  const ids = new Set(current.activeTeamIds)
  return current.teams.filter((t) => ids.has(t.id))
}

// ─────────────────────────────────────────────────────────────────────────────
// 运行时委派门禁（主 Agent 只调度，不亲自执行具体工作）
// ─────────────────────────────────────────────────────────────────────────────

/** star_report 允许的状态动作：复用 applyTeamAction 的全部校验与持久化，仅开放协议所需动作。 */
const STAR_REPORT_ACTIONS = new Set([
  'list', 'preview', 'v3',
  'match_playbook', 'match_standard', 'role_card',
  'propose_standard', 'confirm_standard',
  'start_run', 'report_agent', 'report_task', 'sync_tasks', 'log_decision', 'finish_run',
  'pending_interventions', 'ack_intervention', 'timeout_action'
])

/** 委派 / 调度 / 团队 / 消息 / 等待 / 只读检查类工具：主 Agent 可直接调用。 */
const ALLOWED_TOOLS = new Set([
  'star_report',
  'send_message', 'wait_agent', 'list_agents', 'list_subagent_models', 'skill', 'present',
  'ops_inspect_local_file', 'ops_glob', 'ops_grep', 'ops_status', 'read_image',
  'ops_discover_tools', 'job_output', 'job_list',
  'terminal_read', 'terminal_list', 'user_terminal_read', 'user_terminal_list',
  'windows_mcp_doctor', // 只读诊断（dsh-windows-mcp 源码注释：Bounded and read-only），不安装/不修复
  'get_goal', 'create_goal', 'update_goal',
  'codex_review_status', 'codex_review_pr_status',
  'schedule_list', 'schedule_view'
])
const SUBAGENT_TOOL_PATTERN = /^subagent(?:_|$)/ // subagent / subagent_fork / subagent_codex / …
const ALLOWED_TOOL_PATTERNS = [
  SUBAGENT_TOOL_PATTERN,
  /^team_task_/,
  /^timeline_/,
  /^session_/, // session_search / session_event_* / session_trace
  /^list_[a-z0-9_]+$/,
  /^get_[a-z0-9_]+$/,
  /^[a-z0-9_]+_(?:list|get|status|read|view)$/,
  /^schedule_(?:list|view)$/,
  /^codex_review_(?:status|pr_status)$/
]

/** 具体执行类工具：主 Agent 调用会被拒绝（子 Agent 不受限）。 */
const DENIED_TOOLS = new Set([
  // 文件写入 / 编辑
  'write', 'edit', 'apply_patch', 'multi_edit', 'write_file', 'edit_file', 'create_file', 'delete_file', 'move_file', 'copy_file', 'patch',
  'ops_edit_file', 'ops_write_file', 'ops_apply_patch', 'ops_delete_file', 'ops_move_file', 'ops_copy_file', 'ops_create_file',
  // shell / 命令执行
  'ops_bash', 'bash', 'shell', 'exec', 'run_command', 'execute_command', 'powershell', 'cmd',
  // 终端 / 桌面控制
  'terminal_open', 'terminal_send', 'terminal_close', 'terminal_signal',
  'cua_run_code',
  // 联网抓取 / 搜索
  'web_fetch', 'web_search', 'fetch',
  // 代码执行 / 代码审查执行类
  'run_code', 'execute_code', 'code_interpreter',
  'codex_review_start', 'codex_review_merge', 'codex_review_skip', 'codex_review_cancel', 'codex_review_pr_start', 'codex_review_pr_cancel',
  // 定时任务等副作用工具
  'schedule_create', 'schedule_edit', 'schedule_delete',
  // 插件管理 / worktree 切换 / 后台任务终止（具体执行或副作用）
  'plugin_manager', 'enter_worktree', 'exit_worktree', 'job_kill'
])
const DENIED_TOOL_PATTERNS = [
  /^(?:terminal|user_terminal)_/,
  /^cua_/,
  /^codex_review_/,
  /^browser_/,
  /^web_/,
  /^(?:http|https|curl|fetch)(?:_|$)/,
  /^(?:write|edit|create|delete|remove|move|copy)_/,
  /^ops_(?:write|edit|apply_patch|delete|move|copy|create|rename)(?:_|$)/,
  /^(?:ops_bash|bash|shell|exec|powershell|cmd)(?:_|$)/,
  /^(?:run|execute)_(?:code|command|script|shell|terminal|program)(?:_|$)/,
  /^(?:python|node|repl)(?:_|$)/,
  /^schedule_(?:create|edit|delete|pause|resume)$/
]

const DELEGATION_DENY_GUIDANCE = '星阵要求主 Agent 只做调度、拆解、委派和验收，不得亲自执行具体工作。请先调用 star_report 的 start_run 启动本次运行，再先 list_agents 查空闲可续接成员、优先 send_message 续接匹配成员，仅在无匹配或成员处于 429 冷却/上下文超限时才用 subagent / subagent_fork 新建本次子 Agent，并把「具体任务 / 验收标准」写进委派；状态上报请使用 star_report 工具（它是主 Agent 唯一允许的星阵状态上报通道）。'
const DELEGATION_READY_GUIDANCE = '请先调用 star_report 的 {"action":"start_run","goal":"..."} 启动本次运行（确认成功后），再先 list_agents 查空闲可续接成员、先复用后新建（优先 send_message 续接匹配成员，仅在无匹配或成员处于 429 冷却/上下文超限时才在同一条助手消息中并行调用 subagent / subagent_fork 新建本次子 Agent）；历史可续接成员不算本次团队。'
const REUSABLE_MEMBER_GUIDANCE = '先 list_agents 查空闲可续接成员 → 优先 send_message 续接匹配成员 → 无匹配或成员处于 429 冷却/上下文超限才 subagent 新建'
const RATE_LIMIT_TOOL_PATTERN = /^(?:subagent(?:_|$)|spawn(?:_|$)|send(?:_|$)|send_message$)/i
const RATE_LIMIT_COOLDOWN_GUIDANCE = '请降低并发，等待冷却结束后再顺序重试，或改派其他 Agent / 路由（进程级、跨会话共享冷却）；不要重复唤醒同一个已触发 429 的 Agent。'
// v3.11 高效调度常量（不新增 policy 字段，费用由现有 maxConcurrent 推导）
const WORKBUDDY_CONCURRENCY_CAP = 2
const WORKBUDDY_PROVIDERS = ['workbuddy', 'workbuddy-global']
const CONTEXT_EXHAUSTED_TTL_MS = 30 * 60 * 1000
const QUOTA_NOTICE_TTL_MS = 10 * 60 * 1000
const MODEL_FINISH_EVENT = 'agent/request-finish'
const MODEL_FAILURE_CODE_CONTEXT = /CONTEXT_WINDOW_EXCEEDED|CONTEXT_LENGTH_EXCEEDED|CONTEXT_OVERFLOW/
const MODEL_FAILURE_CODE_QUOTA = /ACCOUNT_QUOTA|QUOTA_EXCEEDED|USAGE_LIMIT|BILLING_QUOTA|QUOTA/
const MODEL_FAILURE_CODE_RATE_LIMIT = /RATE_LIMIT|TOO_MANY_REQUESTS|HTTP_429|^429$/

/**
 * 工具分类：'allow'（主 Agent 可调用）/ 'deny'（主 Agent 禁用）/ 'unknown'（默认放行）。
 * 先判定显式白名单与黑名单，再判定模式；无法确定的工具默认放行，避免破坏简单问答与只读检查。
 */
function classifyTool (name) {
  const n = String(name ?? '').trim()
  if (!n) return 'unknown'
  if (ALLOWED_TOOLS.has(n)) return 'allow'
  if (DENIED_TOOLS.has(n)) return 'deny'
  for (const re of DENIED_TOOL_PATTERNS) if (re.test(n)) return 'deny'
  for (const re of ALLOWED_TOOL_PATTERNS) if (re.test(n)) return 'allow'
  return 'unknown'
}

/**
 * 通过 Host 的 subagents 服务判断调用方是否根 Agent：
 * subagents.rootOf(agent) === agent 即根 Agent；子 Agent 返回其根。
 * 服务缺失、agent 缺失或 rootOf 抛错时返回 false（无法判断则放行，宁可漏拦不误伤）。
 */
function isRootAgentCall (ctx, agent) {
  if (!agent || typeof agent !== 'object') return false
  let subagents = null
  try { subagents = ctx?.get?.('subagents') } catch { subagents = null }
  if (!subagents || typeof subagents.rootOf !== 'function') return false
  try {
    const root = subagents.rootOf(agent)
    if (!root) return false
    if (root === agent) return true
    if (typeof agent.id === 'string' && typeof root.id === 'string' && agent.id === root.id) return true
    return false
  } catch {
    return false
  }
}

/**
 * 委派就绪状态（v3.9）：按 root + session 追踪；若 exec/agent 上下文能取到 turnId，
 * 则同时要求 start_run 与 subagent* 处于同一个 turn（取不到 turnId 时退化为 session 级 best-effort）。
 * 仅保存在插件进程内存中；finish_run、TTL 过期或运行不再 running 时即失效。
 */
const delegationReadiness = new Map() // key(rootKey::sessionId) -> { key, rootKey, sessionId, turnId, runId, startedAt, children: [] }
const rootObjectKeys = new WeakMap()
let rootObjectSeq = 0

function rootObjectKey (ctx, agent) {
  let root = agent
  try {
    const subagents = ctx?.get?.('subagents')
    if (subagents && typeof subagents.rootOf === 'function') root = subagents.rootOf(agent) || agent
  } catch { root = agent }
  if (root && typeof root === 'object') {
    let id = typeof root.id === 'string' && root.id ? root.id : rootObjectKeys.get(root)
    if (!id) {
      id = `root-object-${++rootObjectSeq}`
      rootObjectKeys.set(root, id)
    }
    return id
  }
  return 'root'
}

function execDelegationScope (ctx, exec) {
  const agent = exec && typeof exec === 'object' ? exec.agent : undefined
  const rootKey = rootObjectKey(ctx, agent)
  let rawSessionId = ''
  try { rawSessionId = agent?.session?.id ?? agent?.sessionId ?? exec?.sessionId ?? '' } catch { rawSessionId = '' }
  let rootAgent = agent
  try {
    const subagents = ctx?.get?.('subagents')
    if (subagents && typeof subagents.rootOf === 'function') rootAgent = subagents.rootOf(agent) || agent
  } catch { rootAgent = agent }
  if (!rawSessionId) {
    try {
      rawSessionId = rootAgent?.session?.id ?? rootAgent?.sessionId ?? exec?.agent?.session?.id ?? '' } catch { rawSessionId = '' }
  }
  let sessionId = normalizeSessionId(rawSessionId)
  if (!sessionId) sessionId = normalizeSessionId(rootKey) || rootKey
  if (!sessionId && agent && typeof agent === 'object' && agent.id) sessionId = normalizeSessionId(agent.id) || sessionId
  let turnId = ''
  const candidates = [
    exec?.turnId,
    exec?.turn?.id,
    typeof exec?.turn === 'string' || typeof exec?.turn === 'number' ? exec.turn : undefined,
    exec?.step?.turn,
    exec?.turnNumber,
    agent?.turnId,
    agent?.session?.turnId,
    agent?.session?.currentTurnId
  ]
  for (const c of candidates) {
    if ((typeof c === 'string' && c.trim()) || typeof c === 'number') { turnId = String(c).trim(); break }
  }
  return { key: `${rootKey}::${sessionId}`, rootKey, sessionId, turnId: turnId || null }
}

function pruneDelegationReadiness (now = Date.now()) {
  for (const [key, rec] of delegationReadiness) {
    const run = Array.isArray(state?.runs) ? state.runs.find((r) => r && r.id === rec.runId) : null
    if (!rec || !run || run.status !== 'running' ||
      (normalizeSessionId(run.sessionId) && normalizeSessionId(run.sessionId) !== normalizeSessionId(rec.sessionId)) ||
      (now - rec.startedAt) > DELEGATION_READINESS_TTL_MS) {
      delegationReadiness.delete(key)
    }
  }
}

/** readiness 不能只靠 root+session 字面匹配；必须确认 runId 指向的运行仍属于该会话。 */
function readinessRunForSession (rec, scope) {
  if (!rec || !rec.runId || !scope) return null
  const run = Array.isArray(state?.runs) ? state.runs.find((r) => r && r.id === rec.runId) : null
  if (!run || run.status !== 'running') return null
  if (normalizeSessionId(rec.sessionId) !== normalizeSessionId(scope.sessionId)) return null
  // 新 run 必须显式属于本 session；只有历史持久化的无 sessionId run 才兼容空值。
  // 注意不能反向用 runBelongsToSession(run, '')（空 session 恒 true）放行。
  const runSession = normalizeSessionId(run.sessionId)
  if (runSession && runSession !== normalizeSessionId(scope.sessionId)) return null
  if (!runSession && rec.sessionId && rec.legacyUnscoped !== true) return null
  return run
}

function readinessForExec (ctx, exec) {
  const scope = execDelegationScope(ctx, exec)
  pruneDelegationReadiness()
  const rec = delegationReadiness.get(scope.key) || null
  if (!rec) return { scope, rec: null, turnMismatch: false }
  if (rec.rootKey !== scope.rootKey) return { scope, rec: null, turnMismatch: false }
  if (normalizeSessionId(rec.sessionId) !== normalizeSessionId(scope.sessionId)) return { scope, rec: null, turnMismatch: false }
  if (!readinessRunForSession(rec, scope)) return { scope, rec: null, turnMismatch: false }
  if (rec.turnId && scope.turnId && rec.turnId !== scope.turnId) {
    return { scope, rec: null, turnMismatch: true }
  }
  return { scope, rec, turnMismatch: false }
}

function recordDelegationStart (ctx, exec, runId) {
  if (!runId) return null
  pruneDelegationReadiness()
  const scope = execDelegationScope(ctx, exec)
  const run = Array.isArray(state?.runs) ? state.runs.find((r) => r && r.id === runId) : null
  if (!run || run.status !== 'running' || normalizeSessionId(run.sessionId) !== normalizeSessionId(scope.sessionId)) return null
  const callId = typeof exec?.callId === 'string' ? exec.callId : ''
  const callRec = callId ? delegationScheduling.callTurns.get(callId) : null
  const trackedTurn = scope.turnId || (callRec && callRec.sessionId === scope.sessionId ? callRec.turn : '') || delegationScheduling.activeTurnBySession.get(scope.sessionId) || null
  const rec = {
    key: scope.key,
    rootKey: scope.rootKey,
    sessionId: scope.sessionId,
    legacyUnscoped: !normalizeSessionId(run.sessionId),
    turnId: trackedTurn ? String(trackedTurn) : scope.turnId,
    runId,
    startedAt: Date.now(),
    children: []
  }
  // start_run 只能把当前会话/当前 turn 的 readiness 指向该会话自己的运行。
  if (run.sessionId && normalizeSessionId(run.sessionId) !== normalizeSessionId(scope.sessionId)) return null
  delegationReadiness.set(scope.key, rec)
  if (trackedTurn) markTurnReadyForExec(ctx, exec, runId)
  return rec
}

function clearDelegationReadinessForRun (runId) {
  if (!runId) return
  for (const [key, rec] of delegationReadiness) {
    if (rec.runId === runId) delegationReadiness.delete(key)
  }
}

function delegationReadinessSnapshot () {
  pruneDelegationReadiness()
  return [...delegationReadiness.values()].map((rec) => ({
    rootKey: rec.rootKey,
    sessionId: rec.sessionId,
    turnId: rec.turnId,
    runId: rec.runId,
    startedAt: rec.startedAt,
    children: rec.children.map((c) => ({ ...c }))
  }))
}

/**
 * 任务板自动镜像（v3.11）：以宿主共享任务板（ctx.agentTeams.listTasks）为唯一事实来源，
 * 把 TeamTaskView 归一化为面板任务条目写回 run.tasks；仅在内容变化时 commit。
 */
const TEAM_TASK_TOOL_PATTERN = /^team_task_/
const TASK_COMPARE_FIELDS = ['id', 'title', 'status', 'owner', 'model', 'dep', 'scope']

/** 宿主任务状态（pending|in_progress|completed|deleted）与面板状态（pending|waiting|running|done）互转。 */
function mapTeamTaskStatus (raw) {
  const s = String(raw ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_')
  if (s === 'in_progress' || s === 'running') return 'running'
  if (s === 'completed' || s === 'done') return 'done'
  if (s === 'deleted') return 'deleted'
  if (s === 'waiting') return 'waiting'
  return 'pending'
}

function taskJoinList (value) {
  if (Array.isArray(value)) {
    return value
      .map((x) => (x && typeof x === 'object' ? (x.id ?? x.name ?? '') : x))
      .filter((x) => x !== '' && x != null)
      .join(',')
  }
  if (typeof value === 'string') return value
  return ''
}

function taskOwnerOf (raw) {
  for (const c of [raw.owner, raw.ownerName, raw.ownerId]) {
    if (typeof c === 'string' && c.trim()) return c.trim()
    if (c && typeof c === 'object') {
      const n = c.name ?? c.id
      if (typeof n === 'string' && n.trim()) return n.trim()
    }
  }
  return ''
}

/** 纯函数：把宿主任务板（TeamTaskView[]）映射为面板任务条目；deleted 跳过，上限 80，保留既有 model。 */
function boardToPanelTasks (board, prevById, agents) {
  const prevGet = (id) => {
    if (!prevById) return null
    if (typeof prevById.get === 'function') return prevById.get(id) || null
    return prevById[id] || null
  }
  const modelByOwner = new Map()
  if (Array.isArray(agents)) {
    for (const a of agents) {
      if (a && typeof a.name === 'string' && typeof a.model === 'string' && a.model && !modelByOwner.has(a.name)) {
        modelByOwner.set(a.name, a.model)
      }
    }
  }
  const out = []
  const seen = new Set()
  if (!Array.isArray(board)) return out
  for (const raw of board) {
    if (!raw || typeof raw !== 'object') continue
    const id = clip(raw.id, 60)
    if (!id || seen.has(id)) continue
    const status = mapTeamTaskStatus(raw.status)
    if (status === 'deleted') continue
    seen.add(id)
    const prev = prevGet(id)
    const owner = clip(taskOwnerOf(raw), LIMITS.memberName)
    const model = clip(raw.model || prev?.model || (owner ? modelByOwner.get(owner) : '') || '', 120)
    out.push({
      id,
      title: clip(raw.subject || raw.title, LIMITS.task),
      status,
      owner,
      model,
      dep: clip(taskJoinList(raw.blockedBy ?? raw.blocked_by ?? raw.dep), 120),
      scope: clip(taskJoinList(raw.writeScopes ?? raw.write_scopes ?? raw.scope), 160)
    })
    if (out.length >= 80) break
  }
  return out
}

/** 比较两份任务列表的展示字段是否等价（避免 GET /state 轮询时无谓写盘）。 */
function tasksEqual (a, b) {
  const listA = Array.isArray(a) ? a : []
  const listB = Array.isArray(b) ? b : []
  if (listA.length !== listB.length) return false
  for (let i = 0; i < listA.length; i++) {
    const x = listA[i] && typeof listA[i] === 'object' ? listA[i] : {}
    const y = listB[i] && typeof listB[i] === 'object' ? listB[i] : {}
    for (const f of TASK_COMPARE_FIELDS) {
      if (String(x[f] ?? '') !== String(y[f] ?? '')) return false
    }
  }
  return true
}

/** 从宿主任务板镜像单个运行的 tasks；仅当内容变化时 commit，返回是否写入。 */
function mirrorRunTasksFromBoard (ctx, root, run) {
  if (!ctx || typeof ctx.get !== 'function' || !root || !run || !run.id) return false
  let svc = null
  try { svc = ctx.get('agentTeams') } catch { svc = null }
  if (!svc || typeof svc.listTasks !== 'function') return false
  let board
  try {
    if (typeof svc.isEnabled === 'function' && !svc.isEnabled(root)) return false
    board = svc.listTasks(root)
  } catch { return false }
  if (!Array.isArray(board)) return false
  const target = Array.isArray(state.runs) ? state.runs.find((r) => r.id === run.id) : null
  if (!target) return false
  const prevById = new Map((Array.isArray(target.tasks) ? target.tasks : []).map((t) => [t && t.id, t]))
  const tasks = boardToPanelTasks(board, prevById, target.agents)
  // 保守防误清空（R1）：宿主任务板为空（或全部为 deleted）时不覆盖已有任务——
  // 手工 sync_tasks / report_task 只写插件 state 不写宿主任务板，空任务板不代表任务被删光。
  if (tasks.length === 0 && Array.isArray(target.tasks) && target.tasks.length > 0) return false
  if (tasksEqual(target.tasks, tasks)) return false
  target.tasks = tasks
  target.updatedAt = stamp()
  const next = commit({ ...state, runs: state.runs.map((r) => r.id === target.id ? target : r) })
  return !!next
}

/** tools/result 回调：team_task_* 工具成功后，把对应根 Agent 的任务板镜像到其绑定的运行。 */
function mirrorTasksOnToolResult (ctx, exec, result) {
  if (!ctx || !exec || typeof exec !== 'object') return false
  const tool = String(exec.name ?? '').trim()
  if (!TEAM_TASK_TOOL_PATTERN.test(tool)) return false
  if (!result || typeof result !== 'object' || result.isError === true) return false
  const agent = exec.agent
  if (!agent || typeof agent !== 'object') return false
  let root = agent
  try {
    const subagents = ctx.get('subagents')
    if (subagents && typeof subagents.rootOf === 'function') root = subagents.rootOf(agent) || agent
  } catch { root = agent }
  const rootKey = rootObjectKey(ctx, root)
  try { pruneDelegationReadiness() } catch { /* non-fatal */ }
  let target = null
  for (const rec of delegationReadiness.values()) {
    if (!rec || rec.rootKey !== rootKey) continue
    const run = Array.isArray(state.runs) ? state.runs.find((r) => r.id === rec.runId && r.status === 'running') : null
    if (!run) continue
    if (!target || (rec.startedAt || 0) > (target.startedAt || 0)) target = { run, startedAt: rec.startedAt || 0 }
  }
  if (target) return mirrorRunTasksFromBoard(ctx, root, target.run)
  const cur = currentRun()
  if (!cur) return false
  for (const rec of delegationReadiness.values()) {
    if (rec && rec.runId === cur.id && rec.rootKey !== rootKey) return false
  }
  return mirrorRunTasksFromBoard(ctx, root, cur)
}

function iterateAgentList (list) {
  if (!list) return []
  if (Array.isArray(list)) return list
  if (typeof list.values === 'function') { try { return [...list.values()] } catch { /* fallthrough */ } }
  if (typeof list[Symbol.iterator] === 'function') { try { return [...list] } catch { /* fallthrough */ } }
  if (typeof list === 'object') { try { return Object.values(list) } catch { return [] } }
  return []
}

/** GET /state 前的轻量校正：按 delegationReadiness 的 rootKey↔runId 绑定，从存活根 Agent 的实时任务板拉取。 */
function pullLiveBoardTasks (ctx = pluginCtx) {
  if (!ctx || typeof ctx.get !== 'function') return 0
  try { pruneDelegationReadiness() } catch { return 0 }
  let svc = null
  try { svc = ctx.get('agentTeams') } catch { svc = null }
  if (!svc || typeof svc.listTasks !== 'function') return 0
  const roots = new Map()
  try {
    const subagents = ctx.get('subagents')
    const agentsSvc = ctx.get('agents')
    const list = agentsSvc && typeof agentsSvc.list === 'function' ? agentsSvc.list() : null
    for (const agent of iterateAgentList(list)) {
      if (!agent || typeof agent !== 'object') continue
      let root = agent
      try {
        if (subagents && typeof subagents.rootOf === 'function') root = subagents.rootOf(agent) || agent
      } catch { root = agent }
      const key = rootObjectKey(ctx, root)
      if (key && !roots.has(key)) roots.set(key, root)
    }
  } catch { /* agents service unavailable */ }
  let changed = 0
  for (const rec of [...delegationReadiness.values()]) {
    try {
      if (!rec) continue
      const run = Array.isArray(state.runs) ? state.runs.find((r) => r.id === rec.runId && r.status === 'running') : null
      if (!run) continue
      // 任务板镜像同样必须验证 readiness 的来源会话与 run.sessionId，不能把其他会话的 live board 写入本 run。
      if (!runBelongsToSession(run, rec.sessionId)) continue
      if (normalizeSessionId(run.sessionId) && normalizeSessionId(run.sessionId) !== normalizeSessionId(rec.sessionId)) continue
      const root = roots.get(rec.rootKey)
      if (!root) continue
      if (typeof svc.isEnabled === 'function' && !svc.isEnabled(root)) continue
      if (mirrorRunTasksFromBoard(ctx, root, run)) changed += 1
    } catch { /* skip this record */ }
  }
  return changed
}

/**
 * 429 感知调度状态（v3.9）：观察 subagent / spawn / send 类工具的最终结果，
 * 失败且命中 429/限流时记录冷却（按 Agent 名），并在冷却期内拦截对同一失败 Agent 的重复唤醒。
 * 本对象是插件进程级唯一实例：并发计数、pendingSlots 预约、429/路由冷却、上下文超限均跨会话共享，
 * 不按 sessionId 拆分额度；不同会话的 run/roster/readiness 仍按 sessionId 严格归属。
 */
const delegationScheduling = {
  cooldowns: new Map(), // agentKey -> { agent, tool, at, retryAt, hits }
  events: [],
  totalRateLimits: 0,
  lastRateLimitAt: 0,
  // v3.11 事件驱动调度状态
  active: new Map(), // childId -> { key, childId, runId, provider, model, routeKey, workbuddy, name, startedAt }
  pendingSlots: new Map(), // callId -> { callId, sessionId, startedAt, expiresAt } 尚未收到 subagent/start 的并发预约
  activeEventsSeen: false,
  directory: new Map(), // childId -> { childId, name, provider, model, routeKey, boundAt }
  pendingSpawns: new Map(), // callId -> { callId, parentSessionId, name, provider, model, at }
  callTurns: new Map(), // callId -> { sessionId, turn, name, at }
  turns: new Map(), // sessionId::turn -> { sessionId, turn, ready, runId, startedAt }
  activeTurnBySession: new Map(), // sessionId -> turn
  eventStreamSessions: new Set(),
  lastRoute: null, // { provider, model, raw, workbuddy }
  routeCooldowns: new Map(), // routeKey -> { routeKey, provider, model, agent, at, expiresAt, hits }
  contextExhausted: new Map(), // memberKey -> { key, agent, childId, provider, model, routeKey, code, at, expiresAt, ttlMs, runId }
  quotaNotices: [],
  lastFailure: null
}

/** 把 provider/model 或 "provider/model" 字符串归一化为路由对象；无法识别时返回 null。 */
function normalizeModelRoute (input) {
  if (!input) return null
  if (typeof input === 'string') {
    const raw = input.trim()
    if (!raw) return null
    const slash = raw.indexOf('/')
    const provider = slash > 0 ? raw.slice(0, slash).trim() : ''
    const model = slash > 0 ? raw.slice(slash + 1).trim() : raw
    return { provider, model, raw, workbuddy: WORKBUDDY_PROVIDERS.includes(provider) || WORKBUDDY_PROVIDERS.includes(model) || /workbuddy/i.test(raw) }
  }
  if (typeof input === 'object') {
    const provider = String(input.provider ?? input.providerId ?? '').trim()
    const model = String(input.model ?? input.modelId ?? '').trim()
    if (!provider && !model) return null
    const raw = provider && model ? `${provider}/${model}` : (provider || model)
    return { provider, model, raw, workbuddy: WORKBUDDY_PROVIDERS.includes(provider) || WORKBUDDY_PROVIDERS.includes(model) || /workbuddy/i.test(provider + '/' + model) }
  }
  return null
}

function routeKeyOf (route) {
  return `${route?.provider || '?'}::${route?.model || '?'}`
}

function toolExecArgs (exec) {
  if (!exec || typeof exec !== 'object') return {}
  if (exec.arguments && typeof exec.arguments === 'object') return exec.arguments
  if (exec.args && typeof exec.args === 'object') return exec.args
  return {}
}

function routeFromToolExec (exec) {
  const args = toolExecArgs(exec)
  const explicit = normalizeModelRoute({ provider: args.provider ?? args.providerId, model: args.model ?? args.modelId })
    || normalizeModelRoute(args.route)
    || normalizeModelRoute({ provider: exec?.provider, model: exec?.model })
    || normalizeModelRoute(exec?.route)
  return explicit
}

function routeFromFinishPayload (payload) {
  const config = payload?.config && typeof payload.config === 'object' ? payload.config : {}
  const route = payload?.route && typeof payload.route === 'object' ? payload.route : {}
  const provider = config.provider ?? payload?.provider ?? route.provider ?? payload?.options?.provider ?? payload?.agent?.options?.provider ?? payload?.agent?.provider
  const model = config.model ?? payload?.model ?? route.model ?? payload?.options?.model ?? payload?.agent?.options?.model ?? payload?.agent?.model
  const direct = normalizeModelRoute({ provider, model })
  if (direct) return direct
  for (const s of [config.route, payload?.route, payload?.agent?.route, payload?.agent?.model, payload?.modelName]) {
    if (typeof s === 'string' && s.trim()) {
      const r = normalizeModelRoute(s)
      if (r) return r
    }
  }
  return null
}

function turnKeyOf (sessionId, turn) {
  return `${sessionId || ''}::${turn || ''}`
}

function findTurnRecord (sessionId, turn) {
  if (!sessionId || !turn) return null
  const k = turnKeyOf(sessionId, turn)
  const rec = delegationScheduling.turns.get(k) || null
  if (rec && rec.sessionId === sessionId && rec.turn === turn) return rec
  for (const r of delegationScheduling.turns.values()) {
    if (r && r.sessionId === sessionId && r.turn === turn) return r
  }
  return null
}

function trimMap (map, max) {
  if (!map || map.size <= max) return
  const now = Date.now()
  const isProtected = (rec) => {
    if (!rec || typeof rec !== 'object') return false
    // 活跃 child / 未过期预约或冷却优先保留；只有明确过期（或无时间字段）的记录才按 FIFO 淘汰。
    if (Number.isFinite(rec.expiresAt)) return rec.expiresAt > now
    if (Number.isFinite(rec.retryAt)) return rec.retryAt > now
    if (rec.expiresAt === undefined && rec.retryAt === undefined) return true
    return false
  }
  const keys = [...map.keys()]
  const victims = keys.filter((k) => !isProtected(map.get(k))).concat(keys.filter((k) => isProtected(map.get(k))))
  for (let i = 0; i < keys.length - max; i++) map.delete(victims[i])
}

function pushSchedulingEvent (ev) {
  delegationScheduling.events.push(ev)
  if (delegationScheduling.events.length > 50) delegationScheduling.events.shift()
}

function tryParseJsonText (value) {
  if (typeof value !== 'string') return value
  try { return JSON.parse(value) } catch { return undefined }
}

/**
 * DSH session/event：turn/start、tool/call、turn/end 关联 turn 与 callId。
 * 兼容 (session, event)、({session,event})、单独 event（携带 sessionId）三种签名；任何异常均 fail-open。
 */
function handleSessionEvent (ctx, session, event) {
  try {
    if (event === undefined && session && typeof session === 'object') {
      if (session.event && typeof session.event === 'object') {
        event = session.event
        session = session.session && typeof session.session === 'object' ? session.session : null
      } else if (typeof session.type === 'string' || typeof session.kind === 'string') {
        event = session
        session = session.session && typeof session.session === 'object' ? session.session : null
      }
    }
    if (!event || typeof event !== 'object') return false
    const type = String(event.type ?? event.kind ?? '').trim()
    if (!type) return false
    const data = event.data && typeof event.data === 'object' ? event.data : event
    const sessionId = normalizeSessionId(event.sessionId ?? data.sessionId ?? session?.id ?? session?.sessionId)
    if (!sessionId) return false
    let turnRaw = event.turn ?? event.turnId ?? data.turn ?? data.turnId
    if (turnRaw && typeof turnRaw === 'object') turnRaw = turnRaw.id ?? turnRaw.turnId ?? turnRaw.number
    const turn = turnRaw === undefined || turnRaw === null ? '' : String(turnRaw).trim()
    delegationScheduling.eventStreamSessions.add(sessionId)
    if (delegationScheduling.eventStreamSessions.size > 200) {
      const first = delegationScheduling.eventStreamSessions.values().next().value
      delegationScheduling.eventStreamSessions.delete(first)
    }
    if (type === 'turn/start') {
      if (!turn) return false
      const k = turnKeyOf(sessionId, turn)
      if (!delegationScheduling.turns.has(k)) {
        delegationScheduling.turns.set(k, { sessionId, turn, ready: false, runId: '', startedAt: Date.now() })
      }
      delegationScheduling.activeTurnBySession.set(sessionId, turn)
      trimMap(delegationScheduling.turns, 200)
      return true
    }
    if (type === 'turn/end') {
      if (turn) {
        delegationScheduling.turns.delete(turnKeyOf(sessionId, turn))
        for (const [k, rec] of [...delegationScheduling.turns]) {
          if (rec && rec.sessionId === sessionId && rec.turn === turn) delegationScheduling.turns.delete(k)
        }
        for (const [k, rec] of [...delegationScheduling.callTurns]) {
          if (rec && rec.sessionId === sessionId && rec.turn === turn) delegationScheduling.callTurns.delete(k)
        }
        if (delegationScheduling.activeTurnBySession.get(sessionId) === turn) delegationScheduling.activeTurnBySession.delete(sessionId)
      } else {
        const t = delegationScheduling.activeTurnBySession.get(sessionId)
        if (t) {
          delegationScheduling.turns.delete(turnKeyOf(sessionId, t))
          for (const [k, rec] of [...delegationScheduling.callTurns]) {
            if (rec && rec.sessionId === sessionId && rec.turn === t) delegationScheduling.callTurns.delete(k)
          }
          delegationScheduling.activeTurnBySession.delete(sessionId)
        }
      }
      return true
    }
    if (type === 'tool/call') {
      const callId = String(data.callId ?? data.call_id ?? data.id ?? '').trim()
      const name = String(data.name ?? data.tool ?? data.toolName ?? data.function?.name ?? '').trim()
      if (!callId || !name) return false
      const rawArgs = data.arguments ?? data.args ?? data.input ?? data.params
      const args = (rawArgs && typeof rawArgs === 'object') ? rawArgs : (tryParseJsonText(rawArgs) && typeof tryParseJsonText(rawArgs) === 'object' ? tryParseJsonText(rawArgs) : {})
      const effectiveTurn = turn || delegationScheduling.activeTurnBySession.get(sessionId) || ''
      const rec = { callId, sessionId, turn: effectiveTurn, name, at: Date.now() }
      if (SUBAGENT_TOOL_PATTERN.test(name)) {
        const memberName = String(args?.name ?? args?.agentName ?? args?.description ?? '').trim()
        const route = normalizeModelRoute({ provider: args?.provider ?? args?.providerId, model: args?.model ?? args?.modelId }) || normalizeModelRoute(args?.route)
        delegationScheduling.pendingSpawns.set(callId, {
          callId,
          parentSessionId: sessionId,
          name: memberName,
          provider: route?.provider || '',
          model: route?.model || '',
          route: route?.raw || '',
          at: Date.now()
        })
        if (route) delegationScheduling.lastRoute = route
        trimMap(delegationScheduling.pendingSpawns, 200)
      }
      delegationScheduling.callTurns.set(callId, rec)
      trimMap(delegationScheduling.callTurns, 400)
      return true
    }
    return false
  } catch { return false }
}

/** 订阅 subagent/start：登记活动子 Agent、childId↔成员名/路由 目录，并消费待配对 spawn。 */
function handleSubagentStart (ctx, info) {
  try {
    const data = info && typeof info === 'object' ? info : {}
    const childId = String(data.id ?? data.childId ?? data.childKey ?? data.key ?? data.agentId ?? '').trim()
    const runTag = String(data.runId ?? data.rootRunId ?? '').trim()
    if (!childId && !runTag) return false
    const parentSessionId = normalizeSessionId(data.parentSessionId ?? data.parentSession ?? '')
    let provider = String(data.provider ?? data.providerId ?? data.route?.provider ?? data.model?.provider ?? '').trim()
    let model = String(data.model ?? data.modelId ?? data.route?.model ?? data.model?.id ?? '').trim()
    if (typeof data.model === 'object' && data.model !== null) model = String(data.model.id ?? data.model.model ?? data.model.modelId ?? '').trim()
    if (typeof data.route === 'string') {
      const r = normalizeModelRoute(data.route)
      if (r) { provider = provider || r.provider; model = model || r.model }
    }
    let memberName = String(data.name ?? data.agentName ?? '').trim()
    let matched = null
    const entries = [...delegationScheduling.pendingSpawns.values()]
      .filter((p) => p && parentSessionId && p.parentSessionId === parentSessionId)
      .sort((a, b) => (b.at || 0) - (a.at || 0))
    if (entries.length) {
      matched = memberName ? entries.find((p) => p.name === memberName) || null : entries[0] || null
      if (matched) {
        delegationScheduling.pendingSpawns.delete(matched.callId)
        if (!memberName && matched.name) memberName = matched.name
        if (!provider && matched.provider) provider = matched.provider
        if (!model && matched.model) model = matched.model
      }
    }
    const route = normalizeModelRoute({ provider, model }) || null
    const key = childId || runTag
    if (childId && memberName) timeoutChildNameByChildId.set(childId, memberName)
    const consumed = consumeSubagentSlot(matched?.callId || childId, runTag, Date.now(), parentSessionId)
    const rec = {
      key,
      childId,
      runId: runTag,
      parentSessionId,
      name: memberName,
      provider: route?.provider || '',
      model: route?.model || '',
      routeKey: route ? routeKeyOf(route) : '',
      workbuddy: route ? route.workbuddy : false,
      startedAt: Date.now(),
      lastSeenAt: Date.now(),
      expiresAt: Date.now() + SUBAGENT_ACTIVE_TTL_MS,
      reserved: consumed
    }
    pruneScheduleState()
    delegationScheduling.active.set(key, rec)
    delegationScheduling.activeEventsSeen = true
    if (childId) {
      delegationScheduling.directory.set(childId, {
        childId,
        name: memberName,
        provider: route?.provider || '',
        model: route?.model || '',
        routeKey: route ? routeKeyOf(route) : '',
        boundAt: Date.now()
      })
      trimMap(delegationScheduling.directory, 200)
    }
    if (route) delegationScheduling.lastRoute = route
    trimMap(delegationScheduling.active, 64)
    return true
  } catch { return false }
}

/** 订阅 subagent/end：按 childId（或 runId）移除活动子 Agent。 */
function handleSubagentEnd (ctx, info) {
  try {
    const data = info && typeof info === 'object' ? info : {}
    const childId = String(data.id ?? data.childId ?? data.childKey ?? data.key ?? data.agentId ?? '').trim()
    const runTag = String(data.runId ?? data.rootRunId ?? '').trim()
    try { timeoutHandleSubagentEnd(childId, runTag) } catch { /* fail-open */ }
    if (!childId && !runTag) return false
    let removed = false
    for (const [k, rec] of [...delegationScheduling.active]) {
      if (!rec) continue
      if ((childId && (k === childId || rec.childId === childId)) || (runTag && (k === runTag || rec.runId === runTag))) {
        delegationScheduling.active.delete(k)
        removed = true
      }
    }
    for (const [k, rec] of [...delegationScheduling.pendingSlots]) {
      if (!rec) continue
      if (childId && (k === childId || rec.callId === childId)) {
        delegationScheduling.pendingSlots.delete(k)
      }
    }
    return removed
  } catch { return false }
}

/** 并发门禁需要同时计入运行中的 child 与尚未收到 subagent/start 的预约；
 * 预约由同一 callId 的预执行钩子创建，并从待配对 spawn 中独立跟踪，避免一批并行调用同时看到 0 active。
 * 找不到 child/event 时预约只保留有界 TTL，过期自动回收，不永久污染后续会话。
 */
/** active 只有在无任何存活信号、且超过 stale 阈值时才回收；live 宿主子 Agent 若可用则优先保留。 */
const SUBAGENT_ACTIVE_TTL_MS = 30 * 60 * 1000
const SUBAGENT_PENDING_TTL_MS = 2 * 60 * 1000
const SUBAGENT_STALE_GRACE_MS = 60 * 1000

function pruneSubagentPending (now = Date.now()) {
  for (const [id, p] of [...delegationScheduling.pendingSlots]) {
    if (!p || (p.expiresAt || 0) <= now) delegationScheduling.pendingSlots.delete(id)
  }
}

function isSubagentStillLive (rec, ctx = pluginCtx) {
  if (!rec) return false
  try {
    // 宿主 SubagentRuntime 无 list 方法；AgentRegistry 提供 list()。
    const svc = ctx && typeof ctx.get === 'function' ? ctx.get('agents') : null
    if (svc && typeof svc.list === 'function') {
      for (const a of iterateAgentList(svc.list())) {
        if (!a) continue
        const id = String(a.id ?? a.childId ?? a.childKey ?? '').trim()
        if (id && (id === rec.childId || id === rec.key)) return true
      }
    }
  } catch { /* service unavailable: use event timestamps only */ }
  return Number.isFinite(rec.lastSeenAt) && (Date.now() - rec.lastSeenAt) <= SUBAGENT_STALE_GRACE_MS
}

/**
 * 可续接空闲成员清单（tools/pre-execute 时按当前根 Agent 缓存，供 sectionText / stateView / starReportText 使用）。
 * 宿主 listDescendants 的 id 是 SessionId（session-xxx），展示名取 name ?? path（UUID/SessionId 则按
 * sessionId 从运行名册反查），并从 state.runs[].agents / runRoster 补充 role、lastTask、runId、status。
 * 只缓存宿主描述符与名册元数据，不缓存会话对象；状态判定始终以实时 cooldowns /
 * contextExhausted 过滤，避免把冷却或上下文超限成员误列为可续接。
 */
const reusableMembersByRoot = new Map() // rootKey -> { at, members: [{ name, id, role, status, source }] }
const REUSABLE_MEMBERS_TTL_MS = 5 * 60 * 1000

function clearReusableMembersCache () {
  reusableMembersByRoot.clear()
}

const OPAQUE_SESSION_ID_RE = /^(?:session[-_])?[0-9a-f]{8}[-_]?[0-9a-f]{4}[-_]?[0-9a-f]{4}[-_]?[0-9a-f]{4}[-_]?[0-9a-f]{12}$/i

function isOpaqueAgentId (value) {
  const s = String(value ?? '').trim()
  return !!s && (OPAQUE_SESSION_ID_RE.test(s) || /^session-[0-9a-f-]{12,}$/i.test(s))
}

/** 从 state.runs[].agents 与 runRoster 建立按 name / sessionId 反查的可读名册索引。 */
function reusableRosterIndex (current = state) {
  const byName = new Map()
  const bySessionId = new Map()
  const runs = Array.isArray(current && current.runs) ? current.runs : []
  const roster = runRoster(current)
  const addByName = (rec) => {
    const key = rateLimitTargetKey(rec.name)
    if (!key || key === '(default)') return
    const prev = byName.get(key)
    if (!prev) {
      byName.set(key, { ...rec })
    } else {
      byName.set(key, {
        name: prev.name || rec.name,
        role: prev.role || rec.role,
        lastTask: prev.lastTask || rec.lastTask,
        runId: prev.runId || rec.runId,
        status: rec.status || prev.status,
        sessionId: prev.sessionId || rec.sessionId
      })
    }
  }
  for (const r of runs) {
    for (const a of Array.isArray(r && r.agents) ? r.agents : []) {
      if (!a || !a.name) continue
      const rec = {
        name: String(a.name).trim(),
        role: String(a.role || '').trim(),
        lastTask: String(a.task || r.goal || '').trim(),
        runId: r.id || '',
        status: String(a.status || '').trim(),
        sessionId: String(a.sessionId ?? a.id ?? a.childId ?? a.childSession ?? '').trim()
      }
      addByName(rec)
      if (rec.sessionId) bySessionId.set(rateLimitTargetKey(rec.sessionId), rec)
    }
  }
  for (const a of [...roster.currentMembers, ...roster.historyMembers]) {
    if (!a || !a.name) continue
    addByName({
      name: String(a.name).trim(),
      role: String(a.role || '').trim(),
      lastTask: String(a.goal || '').trim(),
      runId: a.runId || '',
      status: String(a.status || '').trim(),
      sessionId: ''
    })
  }
  return { byName, bySessionId }
}

/** 按 SessionId 反查可读名：优先当前调度目录/活动记录，再退回运行名册。 */
function rosterBySessionId (sessionId, index) {
  const key = rateLimitTargetKey(sessionId)
  if (!sessionId || key === '(default)') return null
  const dir = delegationScheduling.directory.get(sessionId)
  if (dir && dir.name) return { name: String(dir.name).trim() }
  const active = delegationScheduling.active.get(sessionId)
  if (active && active.name) return { name: String(active.name).trim() }
  const timeoutName = timeoutChildNameByChildId.get(sessionId)
  if (timeoutName) return { name: String(timeoutName).trim() }
  return index.bySessionId.get(key) || null
}

function isReusableMemberExcluded (name, sessionId) {
  const cooldowns = delegationScheduling.cooldowns
  const exhausted = delegationScheduling.contextExhausted
  const keys = [name, sessionId].filter(Boolean).map(rateLimitTargetKey)
  if (!keys.length) return false
  for (const k of keys) if (cooldowns.has(k) || exhausted.has(k)) return true
  for (const cd of cooldowns.values()) if (cd && cd.agent && keys.includes(rateLimitTargetKey(cd.agent))) return true
  for (const ce of exhausted.values()) if (ce && ce.agent && keys.includes(rateLimitTargetKey(ce.agent))) return true
  return false
}

function normalizeReusableMember (raw, source, index) {
  if (!raw || typeof raw !== 'object') return null
  const id = String(raw.id ?? raw.childId ?? raw.childKey ?? '').trim()
  const sessionId = id || String(raw.sessionId ?? raw.session?.id ?? '').trim()
  const statusRaw = String(raw.status ?? raw.state ?? raw.activity ?? '').trim().toLowerCase()
  const inactive = statusRaw === 'idle' || statusRaw === 'done' || statusRaw === 'waiting' || statusRaw === 'completed' || statusRaw === 'inactive' || statusRaw === ''
  if (!inactive) return null
  // 宿主描述符 name ?? path 为展示名；若只是 UUID/SessionId，则按 sessionId 反查运行名册可读名。
  let name = ''
  for (const candidate of [raw.name, raw.path, raw.agentName, raw.label]) {
    const s = String(candidate ?? '').trim()
    if (s && !isOpaqueAgentId(s)) { name = s; break }
  }
  const sessionHit = sessionId ? rosterBySessionId(sessionId, index) : null
  if (!name) name = String(sessionHit?.name || '').trim()
  if (!name) {
    const fallback = String(raw.path ?? raw.name ?? raw.label ?? raw.agentName ?? '').trim()
    name = fallback || id
  }
  if (!name && !id) return null
  const meta = index.byName.get(rateLimitTargetKey(name)) || sessionHit || {}
  const role = String(meta.role ?? raw.role ?? raw.roleName ?? '').trim()
  const lastTask = String(meta.lastTask ?? raw.lastTask ?? raw.task ?? '').trim()
  const runId = String(meta.runId ?? raw.runId ?? '').trim()
  return {
    name: name || id,
    id: id || name,
    sessionId: sessionId || id || name,
    role,
    lastTask,
    runId,
    status: statusRaw || 'idle',
    source
  }
}

/**
 * 全局 AgentRegistry 条目必须可证明属于当前 root 谱系/会话，才能纳入可续接成员缓存。
 * 优先用宿主 subagents.rootOf 判定活体归属；rootOf 抛错（历史/非活跃条目）时退化为
 * 显式 root/rootId/sessionId 与 parent 链校验；无法证明归属一律拒绝（保守，宁漏不串会话）。
 */
function reusableMemberBelongsToRoot (ctx, agent, root, rootKey, scope, agentsSvc) {
  if (!agent || typeof agent !== 'object') return false
  const id = String(agent.id ?? agent.childId ?? agent.childKey ?? '').trim()
  if (id && (id === root.id || id === rootKey)) return false
  let subagents = null
  try { subagents = ctx && typeof ctx.get === 'function' ? ctx.get('subagents') : null } catch { subagents = null }
  if (subagents && typeof subagents.rootOf === 'function') {
    try {
      const agentRoot = subagents.rootOf(agent)
      if (agentRoot === root) return true
      if (agentRoot && rootObjectKey(ctx, agentRoot) === rootKey) return true
      return false
    } catch { /* 非活跃/未知条目 rootOf 抛错：继续显式归属校验 */ }
  }
  const rootField = agent.root ?? agent.rootAgent ?? agent.rootId
  if (rootField && typeof rootField === 'object') return rootObjectKey(ctx, rootField) === rootKey
  if (typeof rootField === 'string' && rootField.trim()) {
    return rootField.trim() === rootKey || (!!root.id && rootField.trim() === root.id)
  }
  const expectedSession = normalizeSessionId(scope.sessionId)
  const ownSession = String(agent.sessionId ?? agent.session?.id ?? agent.session?.header?.id ?? '')
  if (ownSession && expectedSession && normalizeSessionId(ownSession) !== expectedSession) return false
  let parentId = String(agent.parentId ?? agent.parentSessionId ?? agent.parentSession ?? agent.session?.header?.parentSession ?? '').trim()
  const seen = new Set(id ? [id] : [])
  for (let hop = 0; hop < 16 && parentId; hop++) {
    if (parentId === root.id || parentId === rootKey || (expectedSession && parentId === expectedSession)) return true
    if (seen.has(parentId)) break
    seen.add(parentId)
    let parent = null
    try { parent = agentsSvc && typeof agentsSvc.get === 'function' ? agentsSvc.get(parentId) : null } catch { parent = null }
    const next = parent && typeof parent === 'object'
      ? String(parent.parentId ?? parent.parentSessionId ?? parent.parentSession ?? parent.session?.header?.parentSession ?? '')
      : ''
    parentId = next.trim()
  }
  return false
}

function cacheReusableMembers (ctx, exec) {
  try {
    const subagents = ctx && typeof ctx.get === 'function' ? ctx.get('subagents') : null
    const agentsSvc = ctx && typeof ctx.get === 'function' ? ctx.get('agents') : null
    if (!subagents || typeof subagents.rootOf !== 'function' || typeof subagents.listDescendants !== 'function') return
    const root = subagents.rootOf(exec?.agent) || exec?.agent
    if (!root) return
    const rootKey = rootObjectKey(ctx, root)
    const scope = execDelegationScope(ctx, exec)
    const descendants = iterateAgentList(subagents.listDescendants(root.id))
    const index = reusableRosterIndex(state)
    const records = []
    for (const d of descendants) {
      const info = normalizeReusableMember(d, 'descendants', index)
      if (!info) continue
      records.push(info)
    }
    for (const a of iterateAgentList(agentsSvc && typeof agentsSvc.list === 'function' ? agentsSvc.list() : null)) {
      if (!reusableMemberBelongsToRoot(ctx, a, root, rootKey, scope, agentsSvc)) continue
      const info = normalizeReusableMember(a, 'agents', index)
      if (!info) continue
      records.push(info)
    }
    const seen = new Set()
    const seenSessions = new Set()
    const members = []
    for (const rec of records) {
      if (isReusableMemberExcluded(rec.name, rec.sessionId)) continue
      const nameKey = rateLimitTargetKey(rec.name)
      const sessionKey = rec.sessionId ? rateLimitTargetKey(rec.sessionId) : ''
      if (seen.has(nameKey) || (sessionKey && seenSessions.has(sessionKey))) continue
      seen.add(nameKey)
      if (sessionKey) seenSessions.add(sessionKey)
      members.push(rec)
    }
    reusableMembersByRoot.set(`${rootKey}::${scope.sessionId}`, { at: Date.now(), rootKey, sessionId: scope.sessionId, members })
    trimMap(reusableMembersByRoot, 64)
  } catch { /* host services unavailable: keep previous cache */ }
}

function reusableMembersSnapshot (forExec = null) {
  const now = Date.now()
  for (const [key, rec] of [...reusableMembersByRoot]) {
    if (!rec || (now - rec.at) > REUSABLE_MEMBERS_TTL_MS) reusableMembersByRoot.delete(key)
  }
  let source = null
  if (forExec) {
    try {
      const scope = execDelegationScope(pluginCtx, forExec)
      source = reusableMembersByRoot.get(scope.key) || null
    } catch { source = null }
  } else {
    // 无 exec 上下文时绝不取「最新缓存条目」：存在多个根/会话缓存时无法判定当前会话，
    // 保守返回空；仅缓存中唯一根谱系时才允许使用。
    const live = [...reusableMembersByRoot.values()]
    const rootKeys = new Set(live.map((rec) => rec && rec.rootKey).filter(Boolean))
    if (live.length === 1 && rootKeys.size === 1) source = live[0]
  }
  const members = []
  const seen = new Set()
  const seenSessions = new Set()
  for (const m of (source && Array.isArray(source.members) ? source.members : [])) {
    if (!m || !m.name) continue
    const key = rateLimitTargetKey(m.name)
    const sessionId = m.sessionId || m.id || ''
    const sessionKey = sessionId ? rateLimitTargetKey(sessionId) : ''
    if (isReusableMemberExcluded(m.name, sessionId)) continue
    if (seen.has(key)) continue
    if (sessionKey && seenSessions.has(sessionKey)) continue
    seen.add(key)
    if (sessionKey) seenSessions.add(sessionKey)
    const role = String(m.role || '').trim()
    const lastTask = String(m.lastTask || '').trim()
    const bits = []
    if (role) bits.push(role)
    if (lastTask) bits.push(`上次：${lastTask}`)
    const display = bits.length ? `${m.name}（${bits.join('，')}）` : m.name
    members.push({
      name: m.name,
      id: m.id || sessionId,
      sessionId,
      role,
      lastTask,
      runId: m.runId || '',
      status: m.status || 'idle',
      display,
      resumeHint: `用 send_message({agent:'${m.name}', message:'...'}) 续接`
    })
  }
  return members
}

function reusableMembersLine (forExec = null) {
  const members = reusableMembersSnapshot(forExec)
  return members.length
    ? `可续接空闲成员：${members.map((m) => m.display).join('、')}（优先 send_message 续接，用 send_message({agent:'<name>', message:'...'}) 续接；仅无匹配/冷却中才新建）`
    : ''
}

/** 根 Agent 新建 subagent 前的只读候选名单提示（不硬拒绝、不写 pendingSpawns / readiness.children）。 */
function reusableMembersHint (exec = null) {
  const members = reusableMembersSnapshot(exec)
  return members.length
    ? `可续接空闲成员候选：${members.map((m) => m.display).join('、')}；优先用 send_message({agent:'<name>', message:'...'}) 续接，缺口才新建`
    : ''
}

function pruneSubagentActive (now = Date.now(), ctx = pluginCtx) {
  for (const [id, rec] of [...delegationScheduling.active]) {
    if (!rec) {
      delegationScheduling.active.delete(id)
      continue
    }
    // subagent/end 缺失时，只有超过 TTL 且没有宿主存活/近期信号才回收；
    // 仍存活的 child 不能因一次定时清理被误删。
    const staleAt = rec.staleAt ?? (rec.expiresAt ? rec.expiresAt + SUBAGENT_STALE_GRACE_MS : rec.startedAt + SUBAGENT_ACTIVE_TTL_MS + SUBAGENT_STALE_GRACE_MS)
    if (now > staleAt && !isSubagentStillLive(rec, ctx)) delegationScheduling.active.delete(id)
  }
  for (const [id, rec] of [...delegationScheduling.pendingSlots]) {
    if (!rec || (rec.expiresAt || 0) <= now) delegationScheduling.pendingSlots.delete(id)
  }
}

function reserveSubagentSlot (callId, scope, now = Date.now()) {
  if (!callId) return null
  pruneSubagentPending(now)
  const existing = delegationScheduling.pendingSlots.get(callId) || null
  if (existing && existing.expiresAt > now) return existing
  const rec = { callId, sessionId: scope?.sessionId || '', startedAt: now, expiresAt: now + SUBAGENT_PENDING_TTL_MS }
  delegationScheduling.pendingSlots.set(callId, rec)
  trimMap(delegationScheduling.pendingSlots, 256)
  return rec
}

function consumeSubagentSlot (childId, runTag, startedAt = Date.now(), parentSessionId = '') {
  if (childId) {
    const pending = delegationScheduling.pendingSlots.get(childId)
    if (pending) {
      delegationScheduling.pendingSlots.delete(childId)
      return true
    }
  }
  // 宿主通常在 subagent/start 才给出 childId，而预执行只有 callId；消费最早的一条同根/近期预约。
  for (const [id, rec] of [...delegationScheduling.pendingSlots]) {
    const sameRun = rec && runTag && rec.sessionId === runTag
    const sameParent = rec && parentSessionId && rec.sessionId === parentSessionId
    if (rec && (sameRun || sameParent || (!runTag && !parentSessionId && !rec.sessionId)) && rec.expiresAt > startedAt) {
      delegationScheduling.pendingSlots.delete(id)
      return true
    }
  }
  return false
}


/** 解析子 Agent childId→成员名：以目录映射为准，映射缺失/冲突时不误伤具名成员。 */
function resolveMemberForChild (childId, payloadName) {
  const payload = String(payloadName ?? '').trim()
  if (childId) {
    const dir = delegationScheduling.directory.get(childId)
    if (dir) {
      return { childId, name: dir.name || '', fromDirectory: true, dir }
    }
    if (payload) {
      for (const d of delegationScheduling.directory.values()) {
        if (d && d.name && d.name === payload && d.childId !== childId) {
          return { childId, name: '', fromDirectory: false, dir: null }
        }
      }
      return { childId, name: payload, fromDirectory: false, dir: null }
    }
    return { childId, name: '', fromDirectory: false, dir: null }
  }
  return { childId: '', name: payload, fromDirectory: false, dir: null }
}

function failureTextOf (failure) {
  try {
    const parts = [failure?.message, failure?.error, failure?.detail, failure?.reason, failure?.description]
    return parts.filter((x) => typeof x === 'string' && x).join(' ').trim()
  } catch { return '' }
}

/**
 * 订阅 agent/request-finish：分类模型层失败。
 * - RATE_LIMIT / HTTP 429：路由冷却 + 成员冷却 60 秒（expiresAt），归因到真实成员目录；
 * - ACCOUNT_QUOTA / QUOTA_EXCEEDED 等额度错误：不冷却成员，仅记录额度提示；
 * - CONTEXT_WINDOW_EXCEEDED：标记 contextExhausted 30 分钟 TTL（finish_run 清理）；
 * - 其他失败/未知事件：忽略（fail-open）。
 */
function handleAgentRequestFinish (ctx, payload) {
  try {
    const data = payload && typeof payload === 'object' ? payload : {}
    const childId = String(data.agentId ?? data.childId ?? data.id ?? data.agent?.id ?? '').trim()
    const payloadName = data.name ?? data.agentName ?? ''
    const member = resolveMemberForChild(childId, payloadName)
    const dir = member.dir || (childId ? delegationScheduling.directory.get(childId) : null)
    const payloadRoute = routeFromFinishPayload(data)
    let route = payloadRoute
    if (dir && (dir.provider || dir.model)) {
      const merged = normalizeModelRoute({ provider: dir.provider || payloadRoute?.provider || '', model: dir.model || payloadRoute?.model || '' })
      if (merged) route = merged
    }
    const failureObj = data.failure && typeof data.failure === 'object'
      ? data.failure
      : (data.reason && typeof data.reason === 'object' && data.reason.failure && typeof data.reason.failure === 'object'
          ? data.reason.failure
          : (data.reason && typeof data.reason === 'object' && (data.reason.code || data.reason.message || data.reason.errorCode || data.reason.status) ? data.reason : null))
    if (!failureObj) return false
    const code = String(failureObj.code ?? failureObj.errorCode ?? failureObj.type ?? failureObj.kind ?? '').trim().toUpperCase()
    const status = Number(failureObj.status ?? failureObj.statusCode ?? failureObj.httpStatus ?? data.status ?? data.statusCode ?? 0)
    const message = clip(failureTextOf(failureObj) || code, 200)
    const now = Date.now()
    const agentName = member.name || ''
    const key = agentName ? rateLimitTargetKey(agentName) : (childId ? `child:${childId}` : '(unknown)')
    const childActiveRec = childId ? delegationScheduling.active.get(childId) : null
    const parentSession = normalizeSessionId(data.parentSessionId ?? data.parentSession ?? childActiveRec?.parentSessionId ?? '')
    const byName = !childActiveRec && agentName && parentSession
      ? [...delegationScheduling.active.values()].find((r) => r && r.name === agentName && normalizeSessionId(r.parentSessionId) === parentSession)
      : null
    const activeRec = childActiveRec || byName || null
    let runId = activeRec?.runId || ''
    if (!runId) {
      const bySession = parentSession ? [...delegationReadiness.values()].find((r) => r && normalizeSessionId(r.sessionId) === parentSession) : null
      runId = bySession?.runId || ''
    }
    if (!runId) {
      for (const r of state?.runs || []) {
        if (!r || r.status !== 'running') continue
        if (agentName && Array.isArray(r.agents) && r.agents.some((a) => a && a.name === agentName)) { runId = r.id; break }
      }
    }
    // 无 child/parent/readiness/成员归属时保持 runId=''（进程级记录，fail-open），
    // 不猜测第一条全局 currentRun；否则 A 的无归属失败会污染 B，或 A finish 误清 B。
    pruneScheduleState(now)
    delegationScheduling.lastFailure = { agent: agentName, childId, code, status, at: now }
    if (MODEL_FAILURE_CODE_QUOTA.test(code)) {
      delegationScheduling.quotaNotices.push({
        agent: agentName,
        childId,
        provider: route?.provider || '',
        model: route?.model || '',
        code: code || 'QUOTA',
        message,
        at: now,
        expiresAt: now + QUOTA_NOTICE_TTL_MS
      })
      if (delegationScheduling.quotaNotices.length > 10) delegationScheduling.quotaNotices = delegationScheduling.quotaNotices.slice(-10)
      pushSchedulingEvent({ agent: agentName || '(unknown)', tool: MODEL_FINISH_EVENT, kind: 'quota_notice', code: code || 'QUOTA', provider: route?.provider || '', model: route?.model || '', at: now })
      return true
    }
    if (MODEL_FAILURE_CODE_CONTEXT.test(code)) {
      delegationScheduling.contextExhausted.set(key, {
        key,
        agent: agentName,
        childId,
        provider: route?.provider || '',
        model: route?.model || '',
        routeKey: route ? routeKeyOf(route) : '',
        code: code || 'CONTEXT_WINDOW_EXCEEDED',
        message,
        at: now,
        expiresAt: now + CONTEXT_EXHAUSTED_TTL_MS,
        ttlMs: CONTEXT_EXHAUSTED_TTL_MS,
        runId
      })
      trimMap(delegationScheduling.contextExhausted, 100)
      pushSchedulingEvent({ agent: agentName || '(unknown)', tool: MODEL_FINISH_EVENT, kind: 'context_exhausted', code: code || 'CONTEXT_WINDOW_EXCEEDED', at: now, expiresAt: now + CONTEXT_EXHAUSTED_TTL_MS })
      // 上下文超限由超限接管：暂停对应运行成员的超时监控、移出队列与受监控计数。
      timeoutPauseMemberForRun(runId, agentName, childId, now)
      return true
    }
    if (MODEL_FAILURE_CODE_RATE_LIMIT.test(code) || status === 429) {
      const rk = route ? routeKeyOf(route) : '?::?'
      const prev = delegationScheduling.cooldowns.get(key)
      const retryAt = now + RATE_LIMIT_COOLDOWN_MS
      delegationScheduling.cooldowns.set(key, {
        agent: agentName || '(unknown)',
        childId,
        tool: MODEL_FINISH_EVENT,
        source: 'model',
        provider: route?.provider || '',
        model: route?.model || '',
        routeKey: rk,
        at: now,
        retryAt,
        expiresAt: retryAt,
        hits: (prev?.hits || 0) + 1
      })
      const prevRc = delegationScheduling.routeCooldowns.get(rk)
      delegationScheduling.routeCooldowns.set(rk, {
        routeKey: rk,
        provider: route?.provider || '',
        model: route?.model || '',
        agent: agentName || '',
        childId,
        at: now,
        expiresAt: retryAt,
        retryAt,
        hits: (prevRc?.hits || 0) + 1
      })
      delegationScheduling.totalRateLimits += 1
      delegationScheduling.lastRateLimitAt = now
      pushSchedulingEvent({ agent: agentName || '(unknown)', tool: MODEL_FINISH_EVENT, kind: '429_cooldown', source: 'model', provider: route?.provider || '', model: route?.model || '', at: now, retryAt, expiresAt: retryAt })
      return true
    }
    return false
  } catch { return false }
}

function clearContextExhaustedForRun (runId) {
  if (!runId) return 0
  let removed = 0
  for (const [k, ce] of [...delegationScheduling.contextExhausted]) {
    // 仅清理明确归属该 run 的记录；无归属/进程级记录不因任一会话 finish 被误清。
    if (ce && ce.runId === runId) {
      delegationScheduling.contextExhausted.delete(k)
      removed += 1
    }
  }
  return removed
}

function clearSubagentStateForRun (runId) {
  if (!runId) return
  const run = Array.isArray(state?.runs) ? state.runs.find((r) => r && r.id === runId) : null
  const sessionId = normalizeSessionId(run?.sessionId)
  const legacyUnscoped = !sessionId
  for (const [k, rec] of [...delegationScheduling.active]) {
    if (!rec) continue
    if (rec.runId && rec.runId === runId) {
      delegationScheduling.active.delete(k)
      continue
    }
    // 只有本次 run 明确拥有 sessionId 时才按 parentSessionId 清理；空 session 不能吞掉
    // 其他会话/遗留 run 的 pending/active。
    if ((sessionId && normalizeSessionId(rec.parentSessionId) === sessionId && (!rec.runId || rec.runId === runId)) ||
      (legacyUnscoped && !rec.runId && !rec.parentSessionId)) {
      delegationScheduling.active.delete(k)
    }
  }
  for (const [k, rec] of [...delegationScheduling.pendingSlots]) {
    if (!rec) continue
    if ((sessionId && normalizeSessionId(rec.sessionId) === sessionId) ||
      (legacyUnscoped && !rec.sessionId)) delegationScheduling.pendingSlots.delete(k)
  }
}

function pruneScheduleState (now = Date.now()) {
  pruneRateLimitCooldowns(now)
  pruneSubagentActive(now, pluginCtx)
  for (const [k, rc] of [...delegationScheduling.routeCooldowns]) {
    if (!rc || (rc.expiresAt ?? rc.retryAt) <= now) delegationScheduling.routeCooldowns.delete(k)
  }
  for (const [k, ce] of [...delegationScheduling.contextExhausted]) {
    if (!ce || ce.expiresAt <= now) delegationScheduling.contextExhausted.delete(k)
  }
  delegationScheduling.quotaNotices = delegationScheduling.quotaNotices.filter((q) => q && q.expiresAt > now).slice(-10)
}

function rateLimitTargetKey (name) {
  return String(name || '').trim().toLowerCase() || '(default)'
}

function scheduleTargetFromExec (exec) {
  const args = exec && typeof exec === 'object'
    ? (exec.arguments && typeof exec.arguments === 'object' ? exec.arguments : (exec.args && typeof exec.args === 'object' ? exec.args : {}))
    : {}
  const tool = String(exec?.name ?? '').trim()
  const raw = tool === 'send_message'
    ? (args.agent ?? args.name ?? args.to ?? '')
    : (args.name ?? args.agentName ?? args.agent ?? args.description ?? '')
  const target = String(raw ?? '').trim()
  return { target: target || '(default)', key: rateLimitTargetKey(target) }
}

function toolResultText (result) {
  try {
    if (typeof result === 'string') return result
    if (!result || typeof result !== 'object') return ''
    const parts = []
    if (typeof result.text === 'string') parts.push(result.text)
    if (typeof result.message === 'string') parts.push(result.message)
    if (Array.isArray(result.content)) {
      for (const c of result.content) {
        if (typeof c === 'string') parts.push(c)
        else if (c && typeof c.text === 'string') parts.push(c.text)
      }
    }
    if (result.error) parts.push(typeof result.error === 'string' ? result.error : String(result.error.message || ''))
    if (result.value !== undefined) {
      try { parts.push(typeof result.value === 'string' ? result.value : JSON.stringify(result.value)) } catch { /* ignore */ }
    }
    return parts.join('\n')
  } catch { return '' }
}

function looksLikeRateLimit (result) {
  const failed = result && typeof result === 'object' && (result.isError === true || result.ok === false || result.error !== undefined || result.is_error === true)
  if (!failed) return false
  const text = toolResultText(result)
  return /\b429\b|rate[\s_-]*limit|too many requests|quota exceeded|额度不足|请求过于频繁/i.test(text)
}

function pruneRateLimitCooldowns (now = Date.now()) {
  for (const [key, cd] of delegationScheduling.cooldowns) {
    if (!cd || cd.retryAt <= now) delegationScheduling.cooldowns.delete(key)
  }
}

function schedulingSnapshot (now = Date.now(), policy = state?.policy) {
  pruneScheduleState(now)
  const baseConcurrency = Math.max(1, Number(policy?.maxConcurrent) || 4)
  const active = [...delegationScheduling.cooldowns.values()]
  const routeCooldowns = [...delegationScheduling.routeCooldowns.values()]
  const contextExhausted = [...delegationScheduling.contextExhausted.values()]
  const quotaNotices = delegationScheduling.quotaNotices.map((q) => ({ ...q }))
  const activeSubagents = [...delegationScheduling.active.values()].map((a) => ({ ...a }))
  const pendingSlots = [...delegationScheduling.pendingSlots.values()].map((p) => ({ ...p }))
  const lastRoute = delegationScheduling.lastRoute ? { ...delegationScheduling.lastRoute } : null
  const workbuddy = !!(lastRoute && lastRoute.workbuddy)
  const concurrencyLimit = workbuddy ? Math.min(baseConcurrency, WORKBUDDY_CONCURRENCY_CAP) : baseConcurrency
  const memberCooldownCount = active.length
  const activeCount = activeSubagents.length + pendingSlots.length
  const effectiveConcurrency = Math.max(1, concurrencyLimit - Math.max(memberCooldownCount, routeCooldowns.length))
  const hints = []
  if (active.length) {
    hints.push(`检测到 429 限流：${active.map((cd) => `${cd.agent}（约 ${Math.max(1, Math.ceil((cd.retryAt - now) / 1000))} 秒后可重试）`).join('、')}。429 冷却按插件进程全局记录，会影响其他会话的新 subagent 建议并发与同成员复用；建议并发降至 ${effectiveConcurrency}；${RATE_LIMIT_COOLDOWN_GUIDANCE}`)
  }
  if (workbuddy) hints.push(`当前路由 ${lastRoute.provider || lastRoute.model} 为 WorkBuddy：有效并发上限 min(maxConcurrent, ${WORKBUDDY_CONCURRENCY_CAP}) = ${concurrencyLimit}（base=${baseConcurrency}）。`)
  if (contextExhausted.length) {
    hints.push(`上下文超限：${contextExhausted.map((ce) => `${ce.agent || ce.childId || '(unknown)'}（约 ${Math.max(1, Math.ceil((ce.expiresAt - now) / 60000))} 分钟后清除）`).join('、')}。不要重试同一 Agent；请改派新 subagent 并附精简简报（只留路径、关键结论与下一步）。`)
  }
  if (quotaNotices.length) {
    hints.push(`额度提示：${quotaNotices.map((q) => q.agent || q.code).join('、')}（额度类错误不冷却成员；建议降低并发或调整档位）。`)
  }
  if (activeCount > effectiveConcurrency) {
    const pendingText = pendingSlots.length ? `（含待启动预约 ${pendingSlots.length} 个）` : ''
    hints.push(`当前活动子 Agent ${activeCount} 个${pendingText}，超过建议并发 ${effectiveConcurrency}（${activeCount}/${effectiveConcurrency}）：请等待运行中的成员完成、复用空闲成员，或降低并发/减少同时创建的子 Agent。`)
  }
  const hint = hints.join(' ')
  return {
    baseConcurrency,
    effectiveConcurrency,
    concurrencyLimit,
    activeCount,
    activeSubagents,
    pendingCount: pendingSlots.length,
    pendingSlots,
    activeTracking: delegationScheduling.activeEventsSeen,
    workbuddy,
    lastRoute,
    cooldowns: active.map((cd) => ({ ...cd })),
    routeCooldowns: routeCooldowns.map((rc) => ({ ...rc })),
    routeCooldownCount: routeCooldowns.length,
    contextExhausted: contextExhausted.map((ce) => ({ ...ce })),
    contextExhaustedCount: contextExhausted.length,
    quotaNotices,
    quotaNoticeCount: quotaNotices.length,
    events: delegationScheduling.events.slice(-20).map((ev) => ({ ...ev })),
    totalRateLimits: delegationScheduling.totalRateLimits,
    lastRateLimitAt: delegationScheduling.lastRateLimitAt,
    hint
  }
}

function resetDelegationScheduling () {
  delegationScheduling.cooldowns.clear()
  delegationScheduling.events.length = 0
  delegationScheduling.totalRateLimits = 0
  delegationScheduling.lastRateLimitAt = 0
  delegationScheduling.active.clear()
  delegationScheduling.pendingSlots.clear()
  delegationScheduling.activeEventsSeen = false
  delegationScheduling.directory.clear()
  delegationScheduling.pendingSpawns.clear()
  delegationScheduling.callTurns.clear()
  delegationScheduling.turns.clear()
  delegationScheduling.activeTurnBySession.clear()
  delegationScheduling.eventStreamSessions.clear()
  delegationScheduling.lastRoute = null
  delegationScheduling.routeCooldowns.clear()
  delegationScheduling.contextExhausted.clear()
  delegationScheduling.quotaNotices = []
  delegationScheduling.lastFailure = null
}

function observeToolOutcome (exec, result) {
  if (!exec || typeof exec !== 'object') return
  const tool = String(exec.name ?? '').trim()
  if (!RATE_LIMIT_TOOL_PATTERN.test(tool)) return
  const { target, key } = scheduleTargetFromExec(exec)
  const now = Date.now()
  pruneRateLimitCooldowns(now)
  if (looksLikeRateLimit(result)) {
    const prev = delegationScheduling.cooldowns.get(key)
    const retryAt = now + RATE_LIMIT_COOLDOWN_MS
    delegationScheduling.cooldowns.set(key, {
      agent: target,
      tool,
      at: now,
      retryAt,
      expiresAt: retryAt,
      source: 'tool',
      hits: (prev?.hits || 0) + 1
    })
    delegationScheduling.totalRateLimits += 1
    delegationScheduling.lastRateLimitAt = now
    pushSchedulingEvent({ agent: target, tool, at: now, retryAt, expiresAt: retryAt, kind: '429_cooldown', source: 'tool' })
    return
  }
  // 与 looksLikeRateLimit 使用同一失败判定：仅 result.error 的普通错误也属于失败，
  // 不能清除仍有效的 429 冷却；只有明确成功（非失败）或冷却过期才清除。
  const failed = result && typeof result === 'object' && (result.isError === true || result.ok === false || result.error !== undefined || result.is_error === true)
  if (!failed && key !== '(default)') delegationScheduling.cooldowns.delete(key)
}

function schedulingDecision (exec) {
  const tool = String(exec?.name ?? '').trim()
  if (!RATE_LIMIT_TOOL_PATTERN.test(tool)) return { kind: 'allow' }
  const now = Date.now()
  pruneScheduleState(now)
  const { target, key } = scheduleTargetFromExec(exec)
  const isSubagent = /^(?:subagent|spawn)(?:_|$)/.test(tool)
  if (key !== '(default)') {
    // 上下文超限优先于 429 冷却（不可复用优先）；仅拦截向该成员的 send_message，不拦截改派新 subagent。
    const ce = delegationScheduling.contextExhausted.get(key)
    if (ce && !isSubagent) {
      const waitMin = Math.max(1, Math.ceil((ce.expiresAt - now) / 60000))
      return {
        kind: 'deny',
        reason: `工具 "${tool}" 已被星阵调度门禁拦截：Agent "${target}" 已触发 ${ce.code || 'CONTEXT_WINDOW_EXCEEDED'}（上下文超限），不可复用；不要重试同一 Agent，请改派新的 subagent 并附精简简报（只留路径、关键结论与下一步，约 ${waitMin} 分钟后自动解除）。`,
        info: { name: 'MyTeamsContextExhaustedError', code: 'MY_TEAMS_CONTEXT_EXHAUSTED', agent: target, childId: ce.childId || '', failureCode: ce.code || 'CONTEXT_WINDOW_EXCEEDED', expiresAt: ce.expiresAt }
      }
    }
    const cd = delegationScheduling.cooldowns.get(key)
    if (cd) {
      // 模型层 429：新 subagent 放行，但提示降并发/调整档位，避免重复唤醒同一失败成员。
      if (isSubagent && cd.source === 'model') return { kind: 'allow', hint: routeDeferHint(cd, now, target) }
      const waitSec = Math.max(1, Math.ceil((cd.retryAt - now) / 1000))
      const snap = schedulingSnapshot(now)
      return {
        kind: 'deny',
        reason: `工具 "${tool}" 已被星阵 429 调度门禁暂时拦截：Agent "${target}" 此前请求触发 429 限流，仍在冷却中（约 ${waitSec} 秒后可重试）。${RATE_LIMIT_COOLDOWN_GUIDANCE} 当前建议并发：${snap.effectiveConcurrency}/${snap.baseConcurrency}。`,
        info: { name: 'MyTeamsRateLimitCooldownError', code: 'MY_TEAMS_RATE_LIMIT_COOLDOWN', agent: target, retryAt: cd.retryAt, expiresAt: cd.expiresAt ?? cd.retryAt, source: cd.source || 'tool' }
      }
    }
    // 新 subagent（名称不同）在任一路由有模型层 429 冷却时也放行并携带降并发/调整档位提示。
    if (isSubagent) {
      const modelCd = [...delegationScheduling.cooldowns.values()].find((c) => c && c.source === 'model')
      if (modelCd) return { kind: 'allow', hint: routeDeferHint(modelCd, now, modelCd.agent) }
    }
  } else if (isSubagent) {
    const cd = [...delegationScheduling.cooldowns.values()].find((c) => c && c.source === 'model')
    if (cd) return { kind: 'allow', hint: routeDeferHint(cd, now, cd.agent) }
  }
  return { kind: 'allow' }
}

function routeDeferHint (cd, now, target) {
  const waitSec = Math.max(1, Math.ceil((cd.retryAt - now) / 1000))
  const route = cd.provider || cd.model ? `${cd.provider || '?'}/${cd.model || '?'}` : '未知路由'
  return `新 subagent 已放行；但路由 ${route} 曾触发 429 冷却（约 ${waitSec} 秒后可重试），建议降低并发、调整档位或改派其他路由，不要重复唤醒失败成员 ${cd.agent || target || '(unknown)'}。`
}

/** v3.11 运行时并发门禁：优先使用 pendingSlots 预约；仅有事件流确认过的活动数才限制，
 * 事件完全缺失时保持 fail-open，避免未知宿主状态误拦普通调用。
 */
function concurrencyDecision (exec, ctx) {
  const now = Date.now()
  pruneScheduleState(now)
  const scope = execDelegationScope(ctx, exec)
  const callId = typeof exec?.callId === 'string' ? exec.callId : ''
  const reserved = callId ? delegationScheduling.pendingSlots.get(callId) : null
  // 持有有效 callId 的 subagent 调用可自行建立预约，不依赖先收到 start 事件；
  // 宿主没有 callId 且尚未观察到任何事件时仍 fail-open。
  const trackingKnown = delegationScheduling.activeEventsSeen || delegationScheduling.active.size > 0 || delegationScheduling.pendingSlots.size > 0 || !!reserved || !!callId
  if (!trackingKnown) return { kind: 'allow' }
  const base = Math.max(1, Number(state?.policy?.maxConcurrent) || 4)
  const explicitRoute = routeFromToolExec(exec)
  const route = explicitRoute || delegationScheduling.lastRoute || null
  const workbuddy = !!(route && route.workbuddy)
  const limit = workbuddy ? Math.min(base, WORKBUDDY_CONCURRENCY_CAP) : base
  let activeCount = delegationScheduling.active.size + delegationScheduling.pendingSlots.size
  // 同一 callId 的重入判定不把自己的预约计两次；其他并行调用全部能看到彼此预约。
  if (reserved) activeCount -= 1
  if (activeCount < limit) {
    if (callId) reserveSubagentSlot(callId, scope, now)
    const pendingCount = delegationScheduling.pendingSlots.size
    const reserveNote = pendingCount ? `（含待启动预约 ${pendingCount} 个）` : ''
    return { kind: 'allow', hint: workbuddy ? `WorkBuddy 路由有效并发上限 min(maxConcurrent, ${WORKBUDDY_CONCURRENCY_CAP}) = ${limit}（当前活动 ${activeCount} ${reserveNote}）。` : '' }
  }
  const memberTarget = scheduleTargetFromExec(exec)
  const routeLabel = route ? `${route.provider || '?'}/${route.model || '?'}` : '未知路由'
  return {
    kind: 'deny',
    reason: `工具 "${exec?.name || 'subagent'}" 已被星阵运行时并发上限拦截：当前活动子 Agent ${activeCount} 个，已达到${workbuddy && base > WORKBUDDY_CONCURRENCY_CAP ? ` WorkBuddy 路由 ` : ''}并发上限 ${limit}/${base}（${routeLabel}）。请等待活动成员结束、复用已有成员或调整档位/路由后再委派。`,
    info: { name: 'MyTeamsConcurrencyLimitError', code: 'MY_TEAMS_CONCURRENCY_LIMIT', activeCount, limit, baseConcurrency: base, effectiveConcurrency: limit, workbuddy, agent: memberTarget.target }
  }
}

/** turn 级门禁判定：事件流存在时按 turn 关联；无法归属/事件缺失时 fail-open 或退回旧 root+session 判定。 */
function turnGateCheck (ctx, exec) {
  const scope = execDelegationScope(ctx, exec)
  const streaming = delegationScheduling.eventStreamSessions.has(scope.sessionId) ||
    delegationScheduling.turns.size > 0 || delegationScheduling.callTurns.size > 0 || delegationScheduling.activeTurnBySession.size > 0
  if (!streaming) {
    return { tracked: false, legacy: true, scope }
  }
  const callId = typeof exec?.callId === 'string' ? exec.callId : ''
  const callRec = callId ? delegationScheduling.callTurns.get(callId) : null
  let turn = scope.turnId || (callRec && callRec.sessionId === scope.sessionId ? callRec.turn : '')
  if (turn) {
    const rec = findTurnRecord(scope.sessionId, turn)
    if (!rec) return { tracked: true, legacy: false, failOpen: true, scope, turn }
    return { tracked: true, legacy: false, failOpen: false, scope, turn, rec }
  }
  const activeTurn = delegationScheduling.activeTurnBySession.get(scope.sessionId)
  if (!activeTurn) return { tracked: true, legacy: false, failOpen: true, scope }
  const rec = findTurnRecord(scope.sessionId, activeTurn)
  if (!rec) return { tracked: true, legacy: false, failOpen: true, scope, turn: activeTurn }
  return { tracked: true, legacy: false, failOpen: false, scope, turn: activeTurn, rec }
}

/** 在 start_run 成功时把当前 turn 标记为就绪（若该 turn 已被 session/event 跟踪）。 */
function markTurnReadyForExec (ctx, exec, runId) {
  try {
    const scope = execDelegationScope(ctx, exec)
    const callId = typeof exec?.callId === 'string' ? exec.callId : ''
    const callRec = callId ? delegationScheduling.callTurns.get(callId) : null
    const turn = scope.turnId || (callRec && callRec.turn) || delegationScheduling.activeTurnBySession.get(scope.sessionId) || ''
    if (!turn) return null
    const rec = findTurnRecord(scope.sessionId, turn)
    if (!rec) return null
    rec.ready = true
    rec.runId = runId
    rec.startedAt = Date.now()
    return rec
  } catch { return null }
}

/** 观察工具结果与请求结束事件中的模型失败；未知/无法配对的事件 fail-open。 */
function observeAgentRequestFinish (ctx, payload) {
  try { handleAgentRequestFinish(ctx, payload) } catch { /* non-fatal */ }
}

function resetTurnTracking () {
  delegationScheduling.turns.clear()
  delegationScheduling.callTurns.clear()
  delegationScheduling.activeTurnBySession.clear()
  delegationScheduling.eventStreamSessions.clear()
  delegationScheduling.pendingSpawns.clear()
}

function resetActiveSubagents () {
  delegationScheduling.active.clear()
  delegationScheduling.pendingSlots.clear()
  delegationScheduling.activeEventsSeen = false
  delegationScheduling.directory.clear()
  clearReusableMembersCache()
}

function clearSchedulingCooldownForTests (key) {
  if (key === undefined) {
    delegationScheduling.cooldowns.clear()
    delegationScheduling.routeCooldowns.clear()
    return
  }
  delegationScheduling.cooldowns.delete(rateLimitTargetKey(key))
  for (const [rk, rc] of [...delegationScheduling.routeCooldowns]) {
    if (rc && (rateLimitTargetKey(rc.agent) === rateLimitTargetKey(key) || (rc.agent || '') === key)) delegationScheduling.routeCooldowns.delete(rk)
  }
}

/** tools/pre-execute 与 tools.guard 共用的判定逻辑：拦截根 Agent 的具体执行类工具，并要求 subagent* 前已 start_run。 */
function evaluateToolGate (ctx, exec, opts = {}) {
  if (!exec || typeof exec !== 'object') return { kind: 'allow' }
  const name = String(exec.name ?? '').trim()
  if (classifyTool(name) === 'deny') {
    if (!isRootAgentCall(ctx, exec.agent)) return { kind: 'allow' }
    return {
      kind: 'deny',
      reason: `工具 "${name}" 已被星阵运行时门禁拦截：${DELEGATION_DENY_GUIDANCE}`,
      info: { name: 'MyTeamsDelegationGateError', code: 'MY_TEAMS_ROOT_DELEGATION_REQUIRED' }
    }
  }
  // 复用唤醒（send_message）同样要求本次 start_run 就绪；只有 subagent* 预约新并发槽。
  // send_message 复用唤醒需在本 turn 已 start_run 就绪时才纳入就绪门禁（无目标参数的
  // GATE-02 白名单调用保持放行）；冷却/上下文超限校验对所有根 Agent 调用始终生效。
  const isReuseWake = name === 'send_message' && isRootAgentCall(ctx, exec.agent) && !!(toolExecArgs(exec).agent || toolExecArgs(exec).name || toolExecArgs(exec).to)
  const isDelegationTool = (SUBAGENT_TOOL_PATTERN.test(name) || isReuseWake) && isRootAgentCall(ctx, exec.agent)
  const reusableHint = !isReuseWake && SUBAGENT_TOOL_PATTERN.test(name) && isRootAgentCall(ctx, exec.agent)
    ? reusableMembersHint(exec)
    : ''
  if (isDelegationTool) {
    let readinessRec = null
    const turnGate = turnGateCheck(ctx, exec)
    if (turnGate.tracked && !turnGate.failOpen) {
      // v3.11 turn 级门禁：仅当本 turn 已就绪（star_run 在本 turn 内成功）且运行仍在进行时放行。
      const rec = turnGate.rec
      let run = rec && rec.runId ? state.runs.find((r) => r.id === rec.runId) : null
      // readinessRunForSession 是唯一判定：即使 legacy run.sessionId 为空，
      // 仍要求 readiness 记录属于同一 root+session，不能用空会话放行其他 turn/session。
      const currentReadyRun = rec && rec.ready && run ? readinessRunForSession(rec, turnGate.scope) : null
      let ready = !!(rec && rec.ready && run && currentReadyRun && run.id === currentReadyRun.id)
      if (!ready) {
        // 兼容 starReport 直接调用（未经 tool.execute 标记 turn）：同 root+session 的 readiness 的 turnId 必须等于本 turn。
        const legacyRec = delegationReadiness.get(turnGate.scope.key) || null
        const lrun = legacyRec ? state.runs.find((r) => r.id === legacyRec.runId) : null
        const legacyRun = lrun && lrun.status === 'running' && runBelongsToSession(lrun, turnGate.scope.sessionId) ? lrun : null
        if (legacyRec && legacyRec.rootKey === turnGate.scope.rootKey && normalizeSessionId(legacyRec.sessionId) === normalizeSessionId(turnGate.scope.sessionId) && legacyRec.turnId && String(legacyRec.turnId) === String(turnGate.turn) && legacyRun && readinessRunForSession(legacyRec, turnGate.scope)) {
          rec.ready = true
          rec.runId = legacyRec.runId
          run = legacyRun
          ready = true
        }
      }
      if (!ready) {
        const prefix = '本 turn 尚未通过 star_report 的 start_run 启动本次团队运行（上一 turn 的 start_run 不授权本 turn）'
        return {
          kind: 'deny',
          reason: `工具 "${name}" 已被星阵运行时委派就绪门禁拦截：${prefix}。${DELEGATION_READY_GUIDANCE}`,
          info: { name: 'MyTeamsDelegationReadinessError', code: 'MY_TEAMS_START_RUN_REQUIRED', turn: turnGate.turn, tracking: 'event' }
        }
      }
      readinessRec = delegationReadiness.get(turnGate.scope.key) || null
    } else if (!turnGate.tracked || turnGate.legacy) {
      const { rec, turnMismatch } = readinessForExec(ctx, exec)
      const run = rec ? state.runs.find((r) => r.id === rec.runId) : null
      if (!rec || !run || run.status !== 'running' || !readinessRunForSession(rec, turnGate.scope) || !runBelongsToSession(run, turnGate.scope.sessionId)) {
        const prefix = turnMismatch
          ? '本 turn 尚未通过 star_report 的 start_run 启动本次团队运行'
          : (rec ? '对应的团队运行已不在进行中（已结束或已停止）' : '尚未检测到本次运行通过 star_report 的 start_run 启动团队运行')
        return {
          kind: 'deny',
          reason: `工具 "${name}" 已被星阵运行时委派就绪门禁拦截：${prefix}。${DELEGATION_READY_GUIDANCE}`,
          info: { name: 'MyTeamsDelegationReadinessError', code: 'MY_TEAMS_START_RUN_REQUIRED' }
        }
      }
      readinessRec = rec
    } else {
      // 事件流存在但本调用无法归属到任何已跟踪 turn：fail-open（不拦截，也不误判为未就绪）。
      readinessRec = delegationReadiness.get(turnGate.scope.key) || null
    }
    const scheduling = schedulingDecision(exec)
    if (scheduling.kind === 'deny') return scheduling
    if (name !== 'send_message') {
      const concurrency = concurrencyDecision(exec, ctx)
      if (concurrency.kind === 'deny') return concurrency
      // 记录待配对 spawn（即使无 session/event 也可由 pre-execute 兜底配对）。
      const callIdNow = typeof exec.callId === 'string' && exec.callId ? exec.callId : ''
      if (callIdNow && !delegationScheduling.pendingSpawns.has(callIdNow)) {
        const args = toolExecArgs(exec)
        const route = routeFromToolExec(exec)
        const scopeNow = execDelegationScope(ctx, exec)
        delegationScheduling.pendingSpawns.set(callIdNow, {
          callId: callIdNow,
          parentSessionId: scopeNow.sessionId,
          name: String(args.name ?? args.agentName ?? '').trim(),
          provider: route?.provider || '',
          model: route?.model || '',
          route: route?.raw || '',
          at: Date.now()
        })
        if (route) delegationScheduling.lastRoute = route
        trimMap(delegationScheduling.pendingSpawns, 200)
      } else if (!callIdNow) {
        const route = routeFromToolExec(exec)
        if (route) delegationScheduling.lastRoute = route
      }
      if (opts.record) {
        if (readinessRec && Array.isArray(readinessRec.children)) readinessRec.children.push({
          tool: name,
          callId: typeof exec.callId === 'string' ? exec.callId : '',
          at: Date.now()
        })
      }
      return { kind: 'allow', hint: [scheduling.hint, concurrency.hint, reusableHint].filter(Boolean).join('；') }
    }
    // send_message 复用唤醒不占用新的 subagent 并发槽，也不写 pendingSpawns / readiness.children。
    return { kind: 'allow', hint: scheduling.hint || '' }
  }
  if (RATE_LIMIT_TOOL_PATTERN.test(name) && isRootAgentCall(ctx, exec.agent)) {
    const scheduling = schedulingDecision(exec)
    if (scheduling.kind === 'deny') return scheduling
    if (scheduling.kind === 'allow' && scheduling.hint) return { kind: 'allow', hint: scheduling.hint }
  }
  return { kind: 'allow' }
}

/**
 * star_report 的同步实现：参数与 POST /plugins/my-teams/team 的 payload 对齐，
 * 直接复用 applyTeamAction 的校验、冲突检测与持久化，不绕过任何现有逻辑。
 */
function starReport (args, sessionCtx) {
  timeoutTickAt()
  const body = args && typeof args === 'object' ? { ...args } : {}
  const supplied = sessionCtx && typeof sessionCtx === 'object' ? sessionCtx : {}
  const execSessionId = normalizeSessionId(supplied.sessionId)
  const selection = {
    runId: String(body.runId ?? '').trim(),
    sessionId: execSessionId || normalizeSessionId(body.sessionId),
    readinessRunId: String(supplied.readinessRunId ?? '').trim(),
    workspaceId: clip(supplied.workspaceId, 120),
    workspaceName: clip(supplied.workspaceName, 120)
  }
  if (selection.sessionId) body.sessionId = selection.sessionId
  const action = String(body.action ?? '').trim()
  if (!STAR_REPORT_ACTIONS.has(action)) {
    return {
      ok: false,
      message: `star_report 不支持 action "${action || '(空)'}"；可用动作：${[...STAR_REPORT_ACTIONS].join(' / ')}。`
    }
  }
  body.action = action
  if (action === 'finish_run') {
    const target = resolveTeamRun(state, selection)
    if (target && target.status === 'running' && (!Array.isArray(target.agents) || target.agents.length === 0)) {
      return {
        ok: false,
        message: '本次运行尚未委派任何子 Agent（成员 0 名），主 Agent 不能直接结束运行；请先通过 subagent 创建子 Agent 并用 report_agent 登记本次成员，再调用 finish_run。如确需中止空运行，请由用户在面板点击「结束本次」。'
      }
    }
  }
  // 主 Agent 只能记录系统/Agent 决策，禁止伪造用户日志（外部传入的 kind:'user' 一律忽略）。
  if (action === 'log_decision') body.kind = 'system'
  // 主 Agent 的超时处置固定记为「来源：主 Agent」，不能伪造用户来源或宿主确认。
  if (action === 'timeout_action') { body.channel = 'star_report'; body.source = 'lead'; body.op = String(body.op || '').trim() }
  return applyTeamAction(body, selection)
}

/** 把 applyTeamAction 的结果整理成适合模型阅读的紧凑文本（不返回完整 state / promptText）。 */
function starReportText (res, action, exec = null) {
  const result = res && typeof res === 'object' ? res : { ok: false, message: '插件未返回结果。' }
  const label = action || '未知动作'
  if (!result.ok) {
    return `星阵上报失败（${label}）：${result.message || '未知错误'}${result.conflict ? '（状态冲突：请先读取最新状态后重试）' : ''}`
  }
  const parts = [`星阵上报成功（${label}）：${result.message || ''}`]
  const reusableLine = reusableMembersLine(exec)
  if (reusableLine) parts.push(reusableLine)
  if (Array.isArray(result.interventions)) {
    parts.push(result.interventions.length
      ? `待处理干预：${result.interventions.map((iv) => `[${iv.id}] ${iv.text}`).join('；')}`
      : '待处理干预：无')
  }
  if (result.match) parts.push(`匹配结果：${JSON.stringify(result.match)}`)
  if (typeof result.roleCard === 'string' && result.roleCard) parts.push(result.roleCard)
  const run = result.state && Array.isArray(result.state.runs) ? result.state.runs.find((r) => r.id === result.state.currentRunId) || result.state.runs[0] : null
  if (run) parts.push(`当前运行：${run.id}（${run.status}），成员 ${Array.isArray(run.agents) ? run.agents.length : 0} 名，任务 ${Array.isArray(run.tasks) ? run.tasks.length : 0} 条。`)
  const timeoutSummary = result.state && result.state.timeout && result.state.timeout.summary
  if (timeoutSummary && timeoutSummary.pending > 0) {
    const queue = (result.state.timeout.queue || []).map((q) => q.name).join('、')
    parts.push(`待主 Agent 处置超时：${timeoutSummary.pending} 条（${queue}）；可用 star_report timeout_action 执行延长 / 催促 / 改派 / 拆分重试 / 请求停止。`)
  }
  const readiness = delegationReadinessSnapshot()
  const scheduling = schedulingSnapshot()
  const readyNow = readiness.length > 0
  const cooldownCount = scheduling.cooldowns.length
  const ctxCount = scheduling.contextExhaustedCount || 0
  const activeCount = scheduling.activeCount || 0
  const summaryBits = [
    `委派就绪：${readyNow ? '是' : '否'}`,
    `429 冷却 ${cooldownCount} 项`,
    `上下文超限 ${ctxCount} 项`,
    `建议并发 ${scheduling.effectiveConcurrency}/${scheduling.baseConcurrency}`,
    ...(scheduling.activeTracking ? [`活动子 Agent ${activeCount} 个`] : [])
  ]
  parts.push(`调度状态：${summaryBits.join('；')}${scheduling.hint ? '；' + scheduling.hint : ''}`)
  return parts.join('\n')
}

/**
 * 原生状态上报工具：主 Agent 唯一允许的星阵状态修改通道。
 * 运行时门禁会拦截主 Agent 的 ops_bash / curl，因此必须通过本工具上报。
 */
const starReportTool = {
  name: 'star_report',
  host: 'independent',
  description: [
    '星阵状态上报工具——主 Agent 唯一允许的星阵状态修改通道；仅主 Agent（根 Agent）可调用，子 Agent 调用会被拒绝。',
    '运行时硬门禁会拦截主 Agent 的写文件、命令执行、终端/桌面控制、联网搜索/抓取、代码审查执行等具体执行类工具，不要尝试用 ops_bash/curl 上报。',
    '支持动作：start_run（启动运行）、report_agent（登记/更新子 Agent，可选 backend: spawn/codex/claude）、report_task（单条任务更新）、sync_tasks（同步 team_task_list 任务快照）、log_decision（记录编队决策，始终记为系统/Agent 决策，外部传入 kind:"user" 会被忽略）、finish_run（结束运行）、match_playbook / match_standard / role_card / propose_standard / confirm_standard、pending_interventions / ack_intervention、timeout_action（主 Agent 超时处置，op 取 extend/urge/reassign/split/stop，固定来源「主 Agent」；宿主确认由 subagent/end 事件给出）、list / preview / v3。',
    '参数与 POST /plugins/my-teams/team 的 payload 对齐（action + 对应字段），校验与持久化复用同一套逻辑。',
    '主 Agent 只做调度、拆解、委派和验收；具体工作必须由 subagent / subagent_fork 创建的子 Agent 执行，并在委派中写清「具体任务 / 验收标准」。'
  ].join(''),
  parameters: {
    type: 'object',
    properties: {
      action: { type: 'string', description: '星阵状态动作', enum: [...STAR_REPORT_ACTIONS] },
      goal: { type: 'string', description: 'start_run / match_* / role_card 的目标描述' },
      playbookId: { type: 'string', description: '方法论 id（可选）' },
      workspaceHint: { type: 'string', description: '工作区提示（可选）' },
      industryId: { type: 'string', description: '行业 id（可选）' },
      autoMatch: { type: 'boolean', description: 'start_run 是否自动匹配方法论（smart / bind 默认 true；free 默认 false，仅显式 true 时匹配）' },
      runId: { type: 'string', description: '目标运行 id（默认当前运行）' },
      name: { type: 'string', description: 'report_agent 的子 Agent 名称' },
      op: { type: 'string', description: 'timeout_action 的处置动作：extend / urge / reassign / split / stop' },
      minutes: { type: 'integer', description: 'timeout_action extend-custom 的延长分钟数（1–120）' },
      backend: { type: 'string', description: 'report_agent 可选的子 Agent 后端：spawn / codex / claude / external' },
      role: { type: 'string', description: 'report_agent 的角色' },
      task: { type: 'string', description: 'report_agent 的任务' },
      model: { type: 'string', description: 'report_agent 的模型' },
      effort: { type: 'string', description: 'report_agent 的推理档位' },
      status: { type: 'string', description: 'report_agent / report_task / finish_run 的状态' },
      tokens: { type: 'string', description: 'report_agent 的 token 用量说明' },
      scopes: { type: 'string', description: 'report_agent 的写入范围' },
      decision: { type: 'string', description: 'report_agent / log_decision 的决策文本' },
      tasks: { type: 'array', items: { type: 'object', additionalProperties: true }, description: 'sync_tasks 的 team_task_list 完整快照数组' },
      text: { type: 'string', description: 'log_decision 的决策文本' },
      summary: { type: 'string', description: 'finish_run 的结果摘要' },
      id: { type: 'string', description: 'ack_intervention / report_task 的 id' },
      title: { type: 'string', description: 'report_task 的标题' },
      owner: { type: 'string', description: 'report_task 的负责人' },
      dep: { type: 'string', description: 'report_task 的依赖' },
      scope: { type: 'string', description: 'report_task 的写入范围' },
      standard: { type: 'object', additionalProperties: true, description: 'propose_standard / confirm_standard 的标准草案' },
      draftId: { type: 'string', description: 'confirm_standard 的草案 id' },
      confirmed: { type: 'boolean', description: 'confirm_standard 必须由用户明确确认为 true' },
      standardIds: { type: 'array', items: { type: 'string' }, description: 'role_card 指定的标准 id 列表' },
      roleName: { type: 'string', description: 'role_card 的角色名' },
      baseUpdatedAt: { type: 'string', description: '乐观并发基线（可选）' }
    },
    required: ['action'],
    additionalProperties: true
  },
  output: {
    schema: { type: 'string' },
    render: (_args, value) => [{ type: 'text', text: String(value ?? '') }]
  },
  async execute (args, exec) {
    const action = args && typeof args === 'object' ? String(args.action ?? '').trim() : ''
    // 工具入口仅允许根 Agent 调用；子 Agent 或无法判定调用方时直接返回失败文本（不抛异常）。
    if (!isRootAgentCall(pluginCtx, exec?.agent)) {
      return '星阵上报失败：仅主 Agent 可调用 star_report；请将结果直接回报给父 Agent，不要自行修改星阵运行状态。'
    }
    const scope = execDelegationScope(pluginCtx, exec)
    let readyRunId = null
    try {
      const ready = readinessForExec(pluginCtx, exec)
      readyRunId = ready && ready.rec ? ready.rec.runId : null
    } catch { readyRunId = null }
    const wsCtx = collectWorkspaceFromExec(exec)
    const sessionCtx = {
      sessionId: scope.sessionId,
      readinessRunId: readyRunId,
      workspaceId: wsCtx.workspaceId,
      workspaceName: wsCtx.workspaceName
    }
    let finishRunId = null
    if (action === 'finish_run') {
      const target = resolveTeamRun(state, {
        runId: args && args.runId,
        sessionId: sessionCtx.sessionId,
        readinessRunId: sessionCtx.readinessRunId
      })
      if (target) finishRunId = target.id
    }
    const res = starReport(args, sessionCtx)
    if (res && res.ok) {
      if (action === 'start_run') {
        const run = res.state && Array.isArray(res.state.runs) ? res.state.runs[0] : null
    if (run && run.status === 'running') recordDelegationStart(pluginCtx, exec, run.id)
      } else if (action === 'finish_run') {
        if (finishRunId) clearDelegationReadinessForRun(finishRunId)
        clearContextExhaustedForRun(finishRunId)
        pruneDelegationReadiness()
      }
    }
    return starReportText(res, action, exec)
  }
}

/** Exact text registered with ctx.systemPrompt.section. */
/** ---------- v3.12 超时策略：可观测计时、主 Agent 队列、用户事件级干预与宿主确认分离 ---------- */
function timeoutFmt (ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000))
  const mm = String(Math.floor(total / 60)).padStart(2, '0')
  const ss = String(total % 60).padStart(2, '0')
  return `${mm}:${ss}`
}

function timeoutBackendOf (raw) {
  if (raw && typeof raw === 'object') return timeoutBackendOf(raw.backend || raw.model || raw.provider)
  const s = String(raw || '').toLowerCase()
  if (s === 'spawn' || s === 'local' || s === 'local-spawn') return 'spawn'
  if (s.includes('codex')) return 'codex'
  if (s.includes('claude') || s.includes('anthropic')) return 'claude'
  // 未知后端一律按外部后端保守展示，避免承诺强制终止。
  return 'external'
}

function timeoutCapOf (m) {
  return TO_CAP[m && m.backend] || TO_CAP.external
}

function timeoutStageOf (m, config) {
  if (m.monitorPaused || m.contextExhausted) return 'paused'
  if (m.monitorCanceled) return 'screen'
  if (m.requestStatus === 'requesting') return 'requesting'
  if (m.requestStatus === 'confirmed') return 'stopped'
  if (m.remainingMs <= 0) return 'overdue'
  const warnAt = Math.round(m.timeoutMs * (1 - (config ? config.warningRatio : TO_RULES.warningRatio)))
  if (m.remainingMs <= warnAt) return 'warning'
  return 'normal'
}

function timeoutStageLabelOf (m, st) {
  if (st === 'stopped' && m.backend !== 'spawn') return '停止请求已处理'
  return TO_STAGE[st].label
}

function timeoutIsLiveOf (m) {
  return !!(m && !m.monitorPaused && !m.contextExhausted && !m.monitorCanceled && m.requestStatus === 'none' && !m.ended)
}

function timeoutUsedPctOf (m) {
  if (!m || !m.timeoutMs) return 0
  return Math.max(0, Math.min(100, Math.round((1 - m.remainingMs / m.timeoutMs) * 100)))
}

function timeoutOverdueMsOf (m) { return Math.max(0, -(m && m.remainingMs || 0)) }
function timeoutDisposeLeftMsOf (m, now = Date.now()) {
  return Math.max(0, m && m.deadlineAt != null ? m.deadlineAt - now : 0)
}

function timeoutTimeTextOf (m, st) {
  if (st === 'paused') return '已暂停'
  if (st === 'screen') return '不限时'
  if (st === 'requesting') return '等待确认'
  if (st === 'stopped') return m.backend === 'spawn' ? '已停止' : '未确认进程终止'
  if (st === 'overdue') return '已超时 ' + timeoutFmt(timeoutOverdueMsOf(m))
  return '剩余 ' + timeoutFmt(m.remainingMs)
}

function timeoutDetailOf (m, st, config, now = Date.now()) {
  if (st === 'paused') return '上下文超限 · 监控已暂停，恢复后重新计时'
  if (st === 'screen') return '超时监控已取消 · 恢复不限时运行'
  if (st === 'requesting') return '已发送停止请求，等待宿主确认'
  if (st === 'stopped') return m.backend === 'spawn' ? '宿主已确认进程停止' : '宿主确认停止请求已处理（未确认进程终止）'
  if (st === 'overdue') {
    if (m.disposedByLead || m.userPriority) return '已处置 · 不再自动升级'
    const left = timeoutDisposeLeftMsOf(m, now)
    return '主 Agent 处置窗口 · ' + (left <= 0 ? '等待自动升级' : '距升级 ' + timeoutFmt(left))
  }
  return '已用 ' + timeoutUsedPctOf(m) + '% · 阈值 ' + Math.round((config ? config.warningRatio : TO_RULES.warningRatio) * 100) + '%'
}

function timeoutBarWidthOf (m, st, config, now = Date.now()) {
  if (st === 'paused') return Math.max(0, Math.min(100, m.remainingMs / (m.timeoutMs || 1) * 100))
  if (st === 'screen' || st === 'requesting' || st === 'stopped') return 100
  const disposeMs = (config ? config.disposeMinutes : TO_RULES.disposeMinutes) * 60 * 1000
  if (st === 'overdue') return Math.max(0, Math.min(100, timeoutDisposeLeftMsOf(m, now) / disposeMs * 100))
  return Math.max(0, Math.min(100, m.remainingMs / m.timeoutMs * 100))
}

function timeoutLabelOf (m) {
  return m.name + '（' + timeoutCapOf(m).label + '）'
}

function timeoutClearPriority (m) {
  m.userPriority = false
  m.disposedByLead = false
}

function timeoutRunOf (current, runId) {
  const t = current && current.timeout
  if (!t || !t.byRun) return { members: {}, queue: [], summary: { total: 0, monitored: 0, pending: 0 } }
  if (runId && t.byRun[runId]) return t.byRun[runId]
  if (t.byRun['__default__']) return t.byRun['__default__']
  return { members: {}, queue: [], summary: { total: 0, monitored: 0, pending: 0 } }
}

function timeoutConfigOf (current = state) {
  return (current && current.timeout && current.timeout.config) || normalizeTimeoutConfig(null)
}

/** 成员在 429 冷却 / 上下文超限表中的双键集合（name 与 sessionId / childId）。 */
function timeoutMemberKeysOf (m, run) {
  const keys = []
  const push = (v) => {
    const k = rateLimitTargetKey(v)
    if (k && k !== '(default)' && !keys.includes(k)) keys.push(k)
  }
  push(m && m.name)
  push(m && m.sessionId)
  push(m && m.childId)
  push(run && run.sessionId)
  for (const [cid, nm] of timeoutChildNameByChildId) {
    if (m && m.name && rateLimitTargetKey(nm) === rateLimitTargetKey(m.name)) push(cid)
  }
  return keys
}

/** 429 冷却仅抑制重复催促/升级提示注入，不暂停计时、不清零 startedAt。 */
function timeoutRateLimitCooldownOf (m, run, now = Date.now()) {
  pruneRateLimitCooldowns(now)
  const keys = timeoutMemberKeysOf(m, run)
  if (!keys.length) return null
  for (const k of keys) {
    const cd = delegationScheduling.cooldowns.get(k)
    if (cd && (cd.retryAt ?? cd.expiresAt ?? 0) > now) return cd
  }
  for (const cd of delegationScheduling.cooldowns.values()) {
    if (!cd || (cd.retryAt ?? cd.expiresAt ?? 0) <= now) continue
    const candidates = [cd.agent, cd.childId, cd.childId ? 'child:' + cd.childId : '']
    if (candidates.some((v) => v && keys.includes(rateLimitTargetKey(v)))) return cd
  }
  return null
}

function timeoutContextExhaustedOf (m, run, now = Date.now()) {
  const keys = timeoutMemberKeysOf(m, run)
  if (!keys.length) return null
  for (const [k, ce] of delegationScheduling.contextExhausted) {
    if (!ce || ce.expiresAt <= now) continue
    const candidates = [k, ce.agent, ce.childId, ce.childId ? 'child:' + ce.childId : '']
    if (candidates.some((v) => v && keys.includes(rateLimitTargetKey(v)))) return ce
  }
  return null
}

function timeoutClearContextExhaustedOf (m, run) {
  const keys = timeoutMemberKeysOf(m, run)
  if (!keys.length) return 0
  let removed = 0
  for (const [k, ce] of [...delegationScheduling.contextExhausted]) {
    const candidates = [k, ce && ce.agent, ce && ce.childId, ce && ce.childId ? 'child:' + ce.childId : '']
    if (candidates.some((v) => v && keys.includes(rateLimitTargetKey(v)))) {
      delegationScheduling.contextExhausted.delete(k)
      removed += 1
    }
  }
  return removed
}

/** 上下文超限接管：冻结倒计时、移出受监控与待处置队列、抑制自动升级与暂缓提示。 */
function timeoutPauseForContextExhausted (m, run, now = Date.now()) {
  if (!m) return false
  const wasPaused = m.monitorPaused === true || m.contextExhausted === true
  if (!wasPaused && Number.isFinite(m.startedAt)) {
    m.remainingMs = m.timeoutMs - Math.max(0, now - m.startedAt)
  }
  m.monitorPaused = true
  m.contextExhausted = true
  m.pauseReason = 'context_exhausted'
  m.deferredInterventions = []
  m.overdueSince = null
  m.deadlineAt = null
  m.escalated = false
  m.notifySent = false
  m.overdueNotified = false
  m.userPriority = false
  m.disposedByLead = false
  m.stage = 'paused'
  m.usedPct = timeoutUsedPctOf(m)
  if (!wasPaused && run) timeoutLog(run, 'system', m.name, `来源：系统 · ${timeoutLabelOf(m)}上下文超限，超时监控已暂停并移出待处置队列；用户改派 / 延长 / 恢复计时后从恢复时刻重新起算。`)
  return !wasPaused
}

/** 用户显式恢复：解除超限暂停、清空旧窗口字段并以恢复时刻重起一个全新计时周期。 */
function timeoutResumePausedMember (m, run, config, now = Date.now()) {
  if (!m || (m.monitorPaused !== true && m.contextExhausted !== true)) return false
  m.monitorPaused = false
  m.contextExhausted = false
  m.pauseReason = ''
  m.deferredInterventions = []
  timeoutClearContextExhaustedOf(m, run)
  timeoutResetTimer(m, config, now)
  return true
}

/** 由 agent/request-finish 上下文超限事件联动对应运行中成员的超时监控。 */
function timeoutPauseMemberForRun (runId, agentName, childId, now = Date.now()) {
  if (!runId || !state || !state.timeout || !state.timeout.byRun) return false
  const tRun = state.timeout.byRun[runId]
  const run = Array.isArray(state.runs) ? state.runs.find((r) => r && r.id === runId && r.status === 'running') : null
  if (!tRun || !tRun.members || !run) return false
  const keys = [agentName, childId, childId ? timeoutChildNameByChildId.get(childId) : '']
    .filter(Boolean).map(rateLimitTargetKey)
  if (!keys.length) return false
  let changed = false
  for (const key of Object.keys(tRun.members)) {
    const m = tRun.members[key]
    if (!m) continue
    const memberKeys = [m.name, m.sessionId, m.childId].filter(Boolean).map(rateLimitTargetKey)
    if (!keys.some((k) => k !== '(default)' && (memberKeys.includes(k) || rateLimitTargetKey(m.name) === k))) continue
    if (timeoutPauseForContextExhausted(m, run, now)) changed = true
  }
  if (changed) {
    timeoutRefreshRun(tRun, timeoutConfigOf(state), now)
    commit(state)
  }
  return changed
}

/** 429 冷却期间暂缓 pendingInterventions 注入：保留去重标记，冷却结束后按事件一次性送达。 */
function timeoutQueueIntervention (run, m, text, source, kind) {
  if (!m) return
  if (!Array.isArray(m.deferredInterventions)) m.deferredInterventions = []
  const key = kind || 'timeout-notice'
  if (m.deferredInterventions.some((x) => x && x.key === key)) return
  m.deferredInterventions.push({ key, text, source, kind })
  m.deferredInterventions = m.deferredInterventions.slice(-20)
  timeoutLog(run, 'system', m.name, `429 冷却中：${text}（提示已暂缓，冷却结束后送达）`)
}

/** 冷却结束后一次性送达暂缓提示；已注入项清空，不重复注入。 */
function timeoutFlushDeferred (run, m) {
  if (!m || !Array.isArray(m.deferredInterventions) || !m.deferredInterventions.length) return 0
  const items = m.deferredInterventions
  m.deferredInterventions = []
  for (const item of items) timeoutPushIntervention(run, item.text, item.source, item.kind)
  timeoutLog(run, 'system', m.name, `429 冷却结束：已送达 ${items.length} 条暂缓的超时提示。`)
  return items.length
}

function timeoutRefreshRun (run, config, now = Date.now()) {
  const members = run.members || {}
  const queue = []
  let monitored = 0
  for (const key of Object.keys(members)) {
    const m = members[key]
    if (!m) continue
    m.stage = timeoutStageOf(m, config)
    m.usedPct = timeoutUsedPctOf(m)
    if (timeoutIsLiveOf(m)) monitored++
    if (timeoutIsLiveOf(m) && m.stage === 'overdue' && !m.disposedByLead && !m.userPriority) {
      const cap = timeoutCapOf(m)
      queue.push({
        name: m.name,
        role: m.role,
        backend: m.backend,
        backendLabel: cap.label,
        capShort: cap.short,
        capDetail: cap.detail,
        capStrong: cap.strong,
        suggest: cap.strong ? '建议：延长 +5 分钟或催促' : '建议：改派给新 Agent 或拆分重试',
        overdueMs: timeoutOverdueMsOf(m),
        disposeLeftMs: timeoutDisposeLeftMsOf(m, now),
        escalated: m.escalated === true,
        manualNote: m.manualNote || ''
      })
    }
  }
  queue.sort((a, b) => b.overdueMs - a.overdueMs)
  run.queue = queue
  run.summary = { total: Object.keys(members).length, monitored, pending: queue.length }
  return run
}

function timeoutLog (run, source, memberId, text) {
  const label = source === 'user' ? '用户' : source === 'lead' ? '主 Agent' : '系统'
  appendLog(run, `<b>来源：${label}</b>${memberId ? ` · <code>${memberId}</code>` : ''} · ${text}`, source === 'user' ? 'user' : 'system')
}

function timeoutPushIntervention (run, text, source, kind) {
  const item = {
    id: `to-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    text: clip(text, LIMITS.log),
    createdAt: stamp(),
    source: source === 'lead' ? 'lead' : source === 'system' ? 'system' : 'user',
    kind: clip(kind || 'timeout-notice', 40)
  }
  run.pendingInterventions = [...(run.pendingInterventions || []), item].slice(-20)
  return item
}

function timeoutResetTimer (m, config, now) {
  const timeoutMs = config.timeoutMinutes * 60 * 1000
  m.timeoutMs = timeoutMs
  m.startedAt = now
  m.remainingMs = timeoutMs
  m.overdueSince = null
  m.deadlineAt = null
  m.escalated = false
  m.notifySent = false
  m.overdueNotified = false
  m.stage = timeoutStageOf(m, config)
  m.usedPct = timeoutUsedPctOf(m)
  timeoutClearPriority(m)
}

function timeoutSyncMember (run, agent, config, now = Date.now()) {
  if (!run || !agent || !agent.name) return null
  const name = clip(agent.name, LIMITS.memberName)
  const members = run.members || (run.members = {})
  let m = members[name]
  if (!m) {
    m = normalizeTimeoutMember({
      name,
      role: agent.role,
      backend: agent.backend || agent.model,
      startedAt: now,
      timeoutMs: config.timeoutMinutes * 60 * 1000,
      remainingMs: config.timeoutMinutes * 60 * 1000
    }, config)
    members[name] = m
  } else {
    if (agent.role) m.role = clip(agent.role, LIMITS.memberRole)
    if (agent.backend) m.backend = timeoutBackendOf(agent.backend)
    m.backendLabel = TO_CAP[m.backend].label
    if (agent.status === 'done' || agent.status === 'stopped') m.ended = true
    else if (agent.status === 'running' || agent.status === 'idle' || agent.status === 'waiting') m.ended = false
  }
  if (timeoutIsLiveOf(m) && timeoutContextExhaustedOf(m, null, now)) timeoutPauseForContextExhausted(m, null, now)
  timeoutRefreshRun(run, config, now)
  return m
}

function timeoutTickMember (m, config, now, run) {
  if (!timeoutIsLiveOf(m)) return []
  if (timeoutContextExhaustedOf(m, run, now)) {
    const events = timeoutPauseForContextExhausted(m, run, now) ? [{ type: 'paused', name: m.name }] : []
    return events
  }
  const events = []
  const cd = timeoutRateLimitCooldownOf(m, run, now)
  if (!cd) {
    const flushed = timeoutFlushDeferred(run, m)
    if (flushed) events.push({ type: 'cooldown-flush', name: m.name, count: flushed })
  }
  const emit = (text, source, kind) => {
    if (cd) timeoutQueueIntervention(run, m, text, source, kind)
    else timeoutPushIntervention(run, text, source, kind)
  }
  const before = m.stage || 'normal'
  const elapsed = Math.max(0, now - m.startedAt)
  m.remainingMs = m.timeoutMs - elapsed
  m.usedPct = timeoutUsedPctOf(m)
  const after = timeoutStageOf(m, config)
  m.stage = after
  if (after !== 'overdue' && before === 'overdue') timeoutClearPriority(m)
  if (after === 'warning' && !m.notifySent) {
    m.notifySent = true
    const text = `插件提示主 Agent：${timeoutLabelOf(m)}即将超时（剩余 ${timeoutFmt(m.remainingMs)}），可延长、催促或改派。`
    timeoutLog(run, 'system', m.name, text)
    emit(`来源：系统 · ${text}`, 'system', 'timeout-warning')
    events.push({ type: 'warning', name: m.name, text })
  }
  if (after === 'overdue') {
    // 窗口初始化与 overdueNotified 告警去重解耦：跨阈值/重启时仍保证 deadlineAt 存在。
    if (m.overdueSince == null) {
      m.overdueSince = now - timeoutOverdueMsOf(m)
      m.deadlineAt = m.overdueSince + config.disposeMinutes * 60 * 1000
      m.escalated = false
    }
    if (!m.overdueNotified) {
      m.overdueNotified = true
      m.notifySent = true
      const text = `超时告警：${timeoutLabelOf(m)}已超时并进入「待主 Agent 处置」队列。`
      timeoutLog(run, 'system', m.name, text)
      emit(`来源：系统 · ${text}（超时后 ${config.disposeMinutes} 分钟未处置自动升级）`, 'system', 'timeout-overdue')
      events.push({ type: 'overdue', name: m.name, text })
    }
  }
  if (after === 'overdue' && m.deadlineAt != null && now >= m.deadlineAt && !m.escalated && !m.userPriority && !m.disposedByLead) {
    m.escalated = true
    m.manualNote = `已自动升级：主 Agent 未在 ${config.disposeMinutes} 分钟内处置`
    const text = `自动升级：${timeoutLabelOf(m)}超时后主 Agent 未在 ${config.disposeMinutes} 分钟内处置，已升级提醒。`
    timeoutLog(run, 'system', m.name, text)
    emit(`来源：系统 · ${text}`, 'system', 'timeout-escalated')
    events.push({ type: 'escalated', name: m.name, text })
  }
  return events
}

/** 按真实经过时间追平所有 running 运行的超时状态；仅有事件时落盘。 */
function timeoutTickAt (now = Date.now()) {
  if (!state || !state.timeout || !Array.isArray(state.runs)) return []
  const config = timeoutConfigOf(state)
  const allEvents = []
  let changed = false
  for (const run of state.runs) {
    if (!run || run.status !== 'running') continue
    const tRun = state.timeout.byRun[run.id]
    if (!tRun || !tRun.members || !Object.keys(tRun.members).length) continue
    for (const key of Object.keys(tRun.members)) {
      const ev = timeoutTickMember(tRun.members[key], config, now, run)
      if (ev.length) { allEvents.push(...ev); changed = true }
    }
    timeoutRefreshRun(tRun, config, now)
  }
  if (changed) commit(state)
  return allEvents
}

/** 超时视图投影：按 runId 隔离，成员与队列附带展示字段，serverAt 供客户端逐秒追平。 */
function timeoutViewOf (current = state, runId = null, now = Date.now()) {
  const config = timeoutConfigOf(current)
  const tRun = timeoutRunOf(current, runId)
  const teamRun = current && Array.isArray(current.runs)
    ? current.runs.find((r) => r && r.id === runId) || null
    : null
  const members = {}
  for (const key of Object.keys(tRun.members || {})) {
    const m = tRun.members[key]
    if (!m) continue
    const st = timeoutStageOf(m, config)
    const cap = timeoutCapOf(m)
    const cd = st === 'paused' ? null : timeoutRateLimitCooldownOf(m, teamRun, now)
    members[key] = Object.assign({}, m, {
      stage: st,
      stageLabel: timeoutStageLabelOf(m, st),
      stageCls: TO_STAGE[st].cls,
      stagePill: TO_STAGE[st].pill,
      timeText: timeoutTimeTextOf(m, st),
      detail: timeoutDetailOf(m, st, config, now),
      barWidth: timeoutBarWidthOf(m, st, config, now),
      usedPct: timeoutUsedPctOf(m),
      capLabel: cap.label,
      capShort: cap.short,
      capDetail: cap.detail,
      capStrong: cap.strong,
      suggest: cap.strong ? '建议：延长 +5 分钟或催促' : '建议：改派给新 Agent 或拆分重试',
      disposeLeftMs: timeoutDisposeLeftMsOf(m, now),
      overdueMs: timeoutOverdueMsOf(m),
      inCooldown: !!cd,
      cooldownLeftMs: cd ? Math.max(0, (cd.retryAt ?? cd.expiresAt ?? 0) - now) : 0,
      cooldownHint: cd ? '429 冷却中 · 计时继续，提示冷却后送达' : '',
      deferredCount: (m.deferredInterventions || []).length,
      monitorPaused: m.monitorPaused === true || m.contextExhausted === true
    })
  }
  const run = { members, queue: [], summary: { total: 0, monitored: 0, pending: 0 } }
  timeoutRefreshRun(run, config, now)
  return {
    config,
    members,
    queue: run.queue,
    summary: run.summary,
    serverAt: now
  }
}

/** 主 Agent（lead）或用户面板（user）执行超时动作；来源由调用通道决定，不可伪造。 */
function timeoutApplyOp (run, m, op, opts) {
  const config = opts.config || timeoutConfigOf(state)
  const now = Number.isFinite(opts.now) ? opts.now : Date.now()
  const source = opts.source === 'lead' ? 'lead' : 'user'
  const actor = source === 'lead' ? '主 Agent' : '用户'
  const name = m.name
  const disabled = m.monitorCanceled || m.requestStatus !== 'none'
  const needLive = op !== 'restore-monitor' && op !== 'confirm-host'
  if (needLive && disabled) return { ok: false, message: '当前状态无法执行该超时干预', member: m }
  // 上下文超限暂停与超时监控互斥：用户显式改派 / 延长 / 恢复计时视为恢复，清除暂停并从当前时刻重新计时。
  const recoveryOps = new Set(['extend', 'extend-custom', 'reassign', 'split', 'restore-monitor', 'cancel-monitor'])
  const recovered = (m.monitorPaused === true || m.contextExhausted === true) && recoveryOps.has(op)
    ? timeoutResumePausedMember(m, run, config, now)
    : false

  if (op === 'extend' || op === 'extend-custom') {
    const minutes = op === 'extend' ? 5 : strictInt(opts.minutes, TO_RULES.customMinutesMin, TO_RULES.customMinutesMax)
    if (minutes == null) return { ok: false, message: '请输入 1–120 的整数分钟', member: m }
    if (recovered) {
      m.manualNote = `${actor}已解除上下文超限暂停并重新计时 ${config.timeoutMinutes} 分钟`
      timeoutLog(run, source, name, `${m.manualNote}：${timeoutLabelOf(m)}，从恢复时刻重新起算。`)
      return { ok: true, message: '已解除超限暂停并重新计时', member: m }
    }
    const next = m.remainingMs + minutes * 60 * 1000
    m.remainingMs = next
    m.timeoutMs += minutes * 60 * 1000
    m.overdueSince = null
    m.deadlineAt = null
    m.escalated = false
    m.notifySent = false
    m.overdueNotified = false
    m.disposedByLead = false
    if (next <= 0 && source === 'user') m.userPriority = true
    else m.userPriority = false
    m.manualNote = `${actor}已延长 +${minutes} 分钟`
    timeoutLog(run, source, name, `${m.manualNote}：${timeoutLabelOf(m)}，当前剩余 ${timeoutFmt(m.remainingMs)}。`)
    return { ok: true, message: `已延长 +${minutes} 分钟`, member: m }
  }

  if (op === 'urge') {
    const wasOverdue = timeoutStageOf(m, config) === 'overdue'
    m.manualNote = source === 'user' ? '用户已催促主 Agent 处置' : '主 Agent 已催促成员并接管处置'
    if (wasOverdue) {
      if (source === 'user') m.userPriority = true
      else m.disposedByLead = true
      m.deadlineAt = null
    } else if (m.remainingMs > 0) {
      m.notifySent = true
    }
    timeoutLog(run, source, name, (source === 'user' ? '用户手动催促主 Agent 处置 ' : '主 Agent 催促 ') + timeoutLabelOf(m) + (wasOverdue ? '，已记录并移出待处置队列。' : '，已记录。'))
    return { ok: true, message: wasOverdue ? '已催促并移出待处置队列' : '已催促主 Agent 处置', member: m }
  }

  if (op === 'reassign' || op === 'split') {
    timeoutResetTimer(m, config, now)
    m.manualNote = `${actor}${op === 'reassign' ? '已改派给新 Agent' : '已拆分重试'}`
    timeoutLog(run, source, name, op === 'reassign'
      ? `${m.manualNote}：${name} 保留后端 ${timeoutCapOf(m).label}，超时从 ${config.timeoutMinutes} 分钟重新计时。`
      : `${m.manualNote}：${name} 拆为 2 个子任务并重试，超时重新计时 ${config.timeoutMinutes} 分钟。`)
    return { ok: true, message: op === 'reassign' ? '已改派给新 Agent' : '已拆分重试', member: m }
  }

  if (op === 'stop') {
    m.requestStatus = 'requesting'
    m.deadlineAt = null
    m.disposedByLead = false
    if (source === 'user') m.userPriority = true
    m.manualNote = '已发送停止请求，等待宿主确认'
    m.stage = 'requesting'
    timeoutLog(run, source, name, `${actor}请求停止 ${timeoutLabelOf(m)}；已发送停止请求，等待宿主确认（宿主确认后再更新阶段标签）。`)
    return { ok: true, message: '已发送停止请求，等待宿主确认', member: m }
  }

  if (op === 'cancel-monitor') {
    if (m.monitorCanceled) return { ok: false, message: '超时监控已取消，当前不限时运行', member: m }
    m.monitorCanceled = true
    m.overdueSince = null
    m.deadlineAt = null
    m.escalated = false
    m.notifySent = false
    m.overdueNotified = false
    m.disposedByLead = false
    m.userPriority = false
    m.manualNote = '已取消超时监控，恢复不限时运行'
    m.stage = 'screen'
    timeoutLog(run, source, name, `${actor}取消 ${timeoutLabelOf(m)} 超时监控，恢复不限时运行。`)
    return { ok: true, message: '已取消超时监控，恢复不限时运行', member: m }
  }

  if (op === 'restore-monitor') {
    m.monitorCanceled = false
    timeoutResetTimer(m, config, now)
    m.manualNote = '用户已恢复超时监控'
    timeoutLog(run, source, name, `用户恢复 ${timeoutLabelOf(m)} 超时监控，重新计时 ${config.timeoutMinutes} 分钟。`)
    return { ok: true, message: '已恢复超时监控', member: m }
  }

  return { ok: false, message: `未知超时动作 "${op}"`, member: m }
}

const timeoutChildNameByChildId = new Map()

/** 宿主确认停止：只有真实宿主事件可置 requestStatus='confirmed'。 */
function timeoutConfirmHost (runId, name, now = Date.now()) {
  const run = state.runs.find((r) => r && r.id === runId)
  if (!run) return { ok: false, message: '未找到对应运行' }
  const tRun = state.timeout.byRun[runId]
  const m = tRun && tRun.members && tRun.members[name]
  if (!m || m.requestStatus !== 'requesting') return { ok: false, message: '当前没有等待宿主确认的停止请求' }
  m.requestStatus = 'confirmed'
  m.overdueSince = null
  m.deadlineAt = null
  m.userPriority = false
  m.disposedByLead = false
  m.stage = 'stopped'
  m.manualNote = m.backend === 'spawn' ? '宿主已确认进程停止' : '宿主确认停止请求已处理（未确认进程终止）'
  timeoutLog(run, 'system', name, '宿主确认：' + timeoutLabelOf(m) + (m.backend === 'spawn'
    ? '进程已确认停止（本地 spawn 已强制退出）。'
    : '停止请求已由宿主处理（外部后端未确认进程终止）。'))
  timeoutRefreshRun(tRun, timeoutConfigOf(state), now)
  commit(state)
  return { ok: true, message: m.manualNote, member: m }
}

function timeoutHandleSubagentEnd (childId, runTag) {
  const key = String(childId || '').trim()
  const name = key ? timeoutChildNameByChildId.get(key) : ''
  if (name) timeoutChildNameByChildId.delete(key)
  if (!name && !runTag) return false
  for (const run of state.runs) {
    if (!run || run.status !== 'running') continue
    if (runTag && run.id !== runTag && !run.agents.some((a) => a && a.id === runTag)) continue
    const tRun = state.timeout.byRun[run.id]
    if (!tRun || !tRun.members) continue
    const m = name ? tRun.members[name] : null
    if (m && m.requestStatus === 'requesting') {
      timeoutConfirmHost(run.id, name)
      return true
    }
    if (m) {
      m.ended = true
      timeoutRefreshRun(tRun, timeoutConfigOf(state))
      return true
    }
  }
  return false
}

function sectionText (current = state) {
  const teams = activeTeams(current)
  const p = current.policy
  const methodologyPolicy = policyOf(p)
  const modelSel = modelSelectionState(pluginCtx)
  const modelSelectionUsable = modelSel.enabled && Array.isArray(modelSel.routes) && modelSel.routes.length > 0
  const cacheCount = reusableMembersSnapshot().length
  const reuseListGuide = cacheCount
    ? `已缓存 ${cacheCount} 名可续接成员（state.reusableMembers，含 name/role/上次任务），优先 \`send_message\` 续接。`
    : '先 `list_agents({})` 查空闲可续接成员，优先 `send_message` 续接。'
  const delegationStep = modelSelectionUsable
    ? `4. 先复用后新建：${reuseListGuide} 无匹配或冷却中才新建 \`subagent\`，显式传入 \`provider\` / \`model\` / \`reasoning_effort\`（从下方三档映射中选择，且必须来自 Host 允许的子 Agent 路由）；可用 \`list_subagent_models\` 查询当前可用路由。`
    : `4. 先复用后新建：${reuseListGuide} 无匹配或冷却中才新建 \`subagent\`，**不要传 \`provider\` / \`model\` / \`reasoning_effort\`**（Host 当前未启用子 Agent 模型选择，显式传参会报 \`MODEL_SELECTION_DISABLED\`），子 Agent 继承父 Agent 当前路由。`
  const tierLine = modelSelectionUsable
    ? `模型档位：强推理=${p.modelTiers.strong}；标准=${p.modelTiers.standard}；经济=${p.modelTiers.economy}。规划/架构/终审用强推理，批量执行/验证用经济档。`
    : `模型档位偏好（Host 当前未启用子 Agent 模型选择，尚未生效，子 Agent 继承父 Agent 路由）：强推理=${p.modelTiers.strong}；标准=${p.modelTiers.standard}；经济=${p.modelTiers.economy}。`
  const lines = [
    '## 星阵 · 动态编队协议（v3.12 · 自动启用）',
    '',
    '### 委派前置指令（最优先，极简照做）',
    '- 1. `start_run` 后 `list_agents({})` 查空闲可续接成员（或读 `state.reusableMembers`/摘要），优先 `send_message` 续接；无匹配/冷却中才新建。',
    '- 2. **缺口才在同一条助手消息内并行发起 `subagent` 新建**（同一条助手消息内一次性并行发起所有可并行的 `subagent` 调用）；每个 prompt 必须写清「具体任务 / 验收标准 / 写入范围 / 交付物」。',
    '- 3. 主 Agent 只拆解、协调、集成、验收与沟通；实现、调研、文档、测试全交子 Agent，不亲自写文件、跑命令、搜网页。',
    '- 未先 `start_run` 的 `subagent` 调用会被运行时拒绝（MY_TEAMS_START_RUN_REQUIRED）；0 名子 Agent 的运行不能 `finish_run`。',
    '- 429 调度：`subagent`/`send` 失败 429 时不重复唤醒同一失败 Agent；记录冷却、降低并发，冷却结束后顺序重试或改派其他 Agent / 路由。',
    '',
    '### 高效调度规则',
    '- **先拆解 DAG**：按依赖、并行批次、验收标准与 write_scopes 拆任务；无依赖批次同消息并行，有依赖才分批；**单写者**：write_scopes 重叠须串行或拆分。',
    '- **六要素委派简报**：具体任务 / 验收标准 / 写入范围 / 交付物 / 背景与输入（文件路径）/ 回报格式（产出、依据、未完成或风险、待确认）；上下文卫生：只给路径引用、不贴大段日志。',
    '- **避免过度编队**：小任务 1 名即可，本次最多 ' + p.maxAgents + ' 名；**先复用后新建**：先 list_agents 查空闲可续接成员 → 优先 send_message 续接 → 无匹配或 429 冷却/上下文超限才 subagent 新建；复用后可同名 `report_agent` 记状态（显式绑定为本次成员不是复用前提）。',
    '- **429 冷却**：降并发/调整档位；成员 `send_message` 被拒（MY_TEAMS_RATE_LIMIT_COOLDOWN），新 `subagent` 放行但优先换路由/降并发。',
    '- **CONTEXT_WINDOW_EXCEEDED**：不重试同一 Agent；改派新 `subagent` 附精简简报（路径、结论、下一步）。',
    '',
    '### 自动启用（最高优先级，无需用户触发）',
    '- 本协议默认自动生效。主 Agent 自行完成行业识别、标准匹配、方法论选择、任务拆解、成员命名与编队执行；**不得要求用户 @ 团队或成员、写出团队/成员/方法论名称，也不得要求用户手动开启、选择或配置任何内容**。',
    '- 除非用户明确说「不需要团队 / 只要简短回答 / 不要创建子 Agent」，凡涉及开发、设计、调研、分析、写作、规划、验证等需要实际交付的任务，一律按下方动态编队流程执行；简单闲聊或单步事实问答可简短直接回答。复杂任务不得跳过编队由主 Agent 单独完成。',
    '- 团队与成员名称由主 Agent 自动生成并在运行报告中说明；用户无需提供名字。',
    '- **可见启用标记（必须执行）**：启动编队在 `start_run` 后、创建第一个子 Agent 前的首条用户可见回复开头另起一行输出：`星阵已启用 · 本次编队：N 名成员（角色1 / 角色2 / …）`；增减或改名后续说明；未创建子 Agent 不得输出该标记，不能只写内部思考。',
    '- **自动留痕（必须执行）**：创建子 Agent 前先 `start_run`，随后 `log_decision` 写入编队决策（行业、标准、方法论、拆分、角色与档位），结束 `finish_run` 附结果摘要。',
    '- **必须并行委派（必须执行）**：先复用后新建——先 `list_agents` 查空闲可续接成员、优先 `send_message` 续接，缺口才在同一条助手消息内一次性发起所有可并行的 `subagent` 调用；所有可并行的独立子 Agent 必须在同一条助手消息内一次性发起，不得串行逐个创建；可拆为两个及以上独立子任务时至少并行 2 名，有依赖才分批。主 Agent 只调度、拆解、协调、验收与汇报，不得独自包揽全部实现；可委派工作交子 Agent。',
    '- **历史成员不算本次团队**：此前保留的「可续接」子 Agent 默认处于空闲，不是本次运行成员；历史空闲成员不计入本次编队，但**先复用后新建**：`start_run` 后先 `list_agents` 查空闲可续接成员（或读 `state.reusableMembers`）、优先 `send_message` 续接，仅无匹配或 429 冷却/上下文超限才 `subagent` 新建；复用后可同名 `report_agent` 记状态，非前提。',
    '- **状态如实上报**：只有实际在执行的子 Agent 才可上报 `status:"running"`；空闲或等待时如实上报 `status:"idle"` / `"waiting"`，完成后报 `status:"done"`。可并行任务仍空闲须立即派发或说明原因。',
    '',
    '### 运行时硬门禁（主 Agent 只调度，不亲自执行）',
    '- **主 Agent 职责**：需求澄清/拆解、启动星阵、并行委派、跟踪进度、验收整合、汇报。',
    '- **禁止主 Agent 亲自做具体工作**：文件写入/编辑（write、edit、apply_patch、ops_edit_file 等）、运行命令/测试（ops_bash、bash、shell、exec 等）、终端/桌面控制（terminal_*、cua_run_code）、联网搜索/抓取（web_search、web_fetch）、代码审查（codex_review_start）、插件管理（plugin_manager）、worktree（enter_worktree / exit_worktree）、终止后台任务（job_kill）均被 tools/pre-execute 拒绝；不要尝试绕过或改用其他工具自行执行。',
    '- **必须委派**：所有具体工作必须用 `subagent` / `subagent_fork` 交给子 Agent，委派 prompt 必须写明「具体任务 / 验收标准 / 写入范围 / 交付物」；子 Agent 不受此门禁限制。',
    '- **失败处理 / 429 感知调度**：子 Agent 失败、超时、429 或额度不足时，**不要自己接管具体工作**，也不要立刻重复唤醒同一失败 Agent；记录冷却、降低并发（见调度状态），冷却后顺序重试，或拆小任务 / 改派其他 Agent / 调整模型。',
    '- **允许主 Agent 直接使用的工具**：`subagent*`、`team_task_*`、`timeline_*`、`send_message`、`wait_agent`、`list_agents`、`list_subagent_models`、`skill`、`present`、`star_report`；只读检查：ops_inspect_local_file、ops_glob、ops_grep、read_image、ops_status、ops_discover_tools、session_search/session_event_*/session_trace、codex_review_status、job_output、job_list、terminal_read/terminal_list、user_terminal_read/user_terminal_list、windows_mcp_doctor。',
    '- **状态上报通道**：修改星阵状态只允许原生工具 `star_report`；`ops_bash` / curl 已被门禁拦截，不要尝试。',
    '',
    '### 编程任务收尾：自动只读代码审查',
    '- **触发条件**：编程任务（新增或修改代码、脚本、配置、补丁）编码与必要验证完成后，主 Agent 必须完成代码审查收尾（委派子 Agent 执行）；纯问答/调研/文档或用户说「不审查 / 跳过代码审查」时不触发。',
    '- **执行者**：代码审查由子 Agent 执行（主 Agent 调用 `codex_review_start` 会被运行时门禁拦截）；主 Agent 负责委派、只读跟踪 `codex_review_status` 与验收。',
    '- **先检查插件**：确认用户自研的代码审查插件 `dsh-plugin-codex-review` 已安装且已启用、子 Agent 可调用 `codex_review_start`（主 Agent 用只读工具或委派确认；不要自己调用 `codex_review_start`）。未安装先询问「是否安装代码审查插件并用它做只读审查？」，**不得静默安装**，同意后才委派安装、启用并重载；已安装未启用或子 Agent 不可用，询问同意后委派启用。',
    '- **权限判断**：看 `Current DSH file policy`；仅 `danger-full-access` 或更高时可直接委派只读审查；较低或无法确认时先询问「是否使用代码审查插件做只读审查？」，同意后才可委派；拒绝或未回复则跳过并如实说明未审查。',
    '- **只读边界（必须执行）**：只用 `codex_review_start`（`repoPath` 指向仓库/工作副本，默认 `scope:"uncommitted"`，已提交或比较分支传 `scope:"commit"` / `"branch"`），由主 Agent（只读 `codex_review_status`）或子 Agent 轮询至完成；固定只读，不改文件、不提交、不推送、不合并。**禁止** `codex_review_merge`、`codex_review_skip`、任何自动修复或写入类操作；blocker/high 向用户汇报并询问是否修复，由用户决定。',
    '- **结果汇报**：审查结束后报告范围、结论与 blocker/high 摘要；拿到完成状态前不得宣称审查通过。',
    '',
    '### 通用工作宪法（所有子 Agent 无条件遵守，自由编队同样生效）',
    ...current.constitution.map((c) => `- ${c}`),
    '',
    '### 主 Agent 的动态编队流程',
    '1. 先拆解任务 DAG（依赖、可并行批次、验收标准、write_scopes）。',
    '2. **行业识别与标准确认（优先于编队）**：先用 `star_report` 的 `match_standard`（goal，可选 industryId）查库；命中则核验官方条款；未命中则委派检索权威标准（国标/行标/监管规范）整理草案（行业、编号、机构、范围、条款、链接）并用 `propose_standard` 提交待确认区，**向用户展示并等待明确回复确认**后 `confirm_standard`（draftId, confirmed:true）入库；未确认不得当作既定约束写入角色卡。',
    '3. 主 Agent 依据任务目标、复杂度、跨角色协作需要，先调用 `star_report` 的 `match_playbook`（并按第 2 步 `match_standard`）智能选择匹配方法论或自由编队，不得牵强套用，也不得要求用户选择；用户显式指定 `playbookId` 时以用户指定为准。',
    delegationStep,
    '5. 每个子 Agent 的 prompt 必须包含角色卡：通用宪法 + 方法论原则 + 已确认标准 + 职责 + 交付物 + DoD；可用 `star_report` 的 `role_card`（standardIds）生成。',
    '6. 以 DSH 共享任务板（team_task_create/list/get/update）为任务唯一事实来源；成员任务绑定负责人、模型与 write_scopes；状态变更用 `sync_tasks`（team_task_list 快照）同步到面板，不手工维护第二套任务 id。',
    '7. 运行中监控状态，按需增补/缩编或调整模型；关键节点用 `pending_interventions` 查看插话，优先执行并 `ack_intervention` 确认；完成归档。',
    '8. 目标实质变化时先 `finish_run` 归档，再 `start_run` 新建；同一运行内目标或干预变化须重新规划并用 `report_agent` / `sync_tasks` 同步成员、模型与任务。',
    '',
    `### 运行护栏：最大子 Agent ${p.maxAgents}（单运行）· 建议最大并发 ${p.maxConcurrent}（活动）· 预算参考 ${p.budgetK}k token · 历史空闲成员累计不设上限，须先复用后新建 · 方法论策略：${POLICY_LABELS[methodologyPolicy]}；${POLICY_GUIDANCE[methodologyPolicy]}`,
    tierLine,
    '',
    `### 方法论库（${SMART_PLAYBOOK_GUIDE}）`
  ]
  for (const pb of allPlaybooks(current)) {
    const roles = pb.roles.map((r) => `${r.name}(${r.role})`).join('、')
    lines.push(`- ${pb.id}·${pb.name}：${roles || '自由定义'}`)
  }
  lines.push(
    '',
    '### 标准库（内置仅索引；库外须检索并经用户确认）'
  )
  for (const s of allStandards(current)) {
    lines.push(`- ${s.id}·${s.code ? s.code + ' ' : ''}${s.name}｜${s.industry || '通用'}`)
  }
  const interventionRun = sectionInterventionRun(current)
  if (interventionRun && Array.isArray(interventionRun.pendingInterventions) && interventionRun.pendingInterventions.length) {
    const hasTimeoutItems = interventionRun.pendingInterventions.some((iv) => iv && typeof iv.kind === 'string' && iv.kind.startsWith('timeout'))
    lines.push(
      '',
      hasTimeoutItems ? '### 待处理的超时策略提示与用户干预（最高优先级，必须执行）' : '### 待处理的用户干预（最高优先级，必须执行）',
      `用户通过「星阵」面板对当前运行（${interventionRun.id} · ${interventionRun.goal}）提交了以下干预。你必须在下一步行动中优先执行，并在用户可见回复中说明如何调整编队、模型或任务；落实后调用 \`star_report\` 的 ack_intervention 标记完成：`
    )
    for (const iv of interventionRun.pendingInterventions) {
      const src = iv.source === 'system' ? '系统' : iv.source === 'lead' ? '主 Agent' : '用户'
      lines.push(`- [${iv.id}] 来源：${src} · ${iv.text}（提交时间 ${iv.createdAt}）`)
    }
    lines.push(
      '',
      '### 运行中动态调整（与干预配套）',
      '- 收到干预或发现目标/约束变化时，立即重新规划：用 `star_report` 的 report_agent 同名更新已有成员、新名增补成员、status:"stopped" 缩编成员，并调用 log_decision 记录调整原因。',
      '- 不得只在日志里记录而不调整实际编队；完成后必须调用 ack_intervention。'
    )
  }
  lines.push(
    '',
    '### 编队状态上报（让「星阵」面板实时显示每个 Agent 的状态、任务与模型）',
    '主 Agent 只能通过原生工具 `star_report` 上报（这是唯一允许的星阵状态修改通道；`ops_bash` / curl 已被运行时门禁拦截），action 如下：',
    '- start_run（goal，可选 playbookId）、report_agent（name/role/task/model/effort/status/tokens/scopes/decision；status 取 running|idle|waiting|done|stopped）、sync_tasks（tasks 传 team_task_list 快照）、report_task（单条）、log_decision（text）、finish_run（summary）、pending_interventions、ack_intervention（id）；',
    '- propose_standard（standard）、confirm_standard（draftId, confirmed:true）、role_card（roleName, standardIds）、match_playbook / match_standard（goal，可选 industryId / playbookId）、list / preview / v3 只读；用户干预 intervene 仅由用户在面板提交，主 Agent 读取后 ack_intervention 确认。`star_report` 直接写入插件状态，无需 GUI 端口，也无需 curl。'
  )
  if (teams.length) {
    lines.push('', '### 可选：已激活的静态名册（v2，仅显式 @ 时路由）', `激活模式：${current.mode === 'single' ? '单队模式' : '多队协同'}。已激活：${teams.map((t) => `"${t.name}"`).join('、')}。`)
    for (const team of teams) {
      lines.push(`- ${team.name}：${team.members.map((m) => `${m.name}(${m.role})`).join('、') || '（暂无成员）'}`)
    }
    lines.push('只有用户明确写出 @TeamName 或 @member-name 时才按 v2 名册路由；其余所有请求一律按上面的动态编队协议自动执行，用户不需要 @ 或写出任何名字。')
  }
  return lines.join('\n')
}

function runRoster (current = state, selection = {}) {
  const runs = Array.isArray(current?.runs) ? current.runs : []
  const target = selectViewRun(current, selection)
  const currentMembers = []
  const historyMembers = []
  for (const r of runs) {
    if (!r) continue
    const agents = Array.isArray(r.agents) ? r.agents : []
    // 只有 currentRunId 指向的当前运行算「本次」；其他运行（包括历史上未归档、
    // 仍标记 running 的旧运行）一律归入历史成员，避免旧运行成员掩盖 0 子 Agent 告警。
    const isLive = !!target && r.id === target.id
    const bucket = isLive ? currentMembers : historyMembers
    for (const a of agents) {
      bucket.push({
        name: a?.name || '',
        role: a?.role || '',
        status: a?.status || '',
        runId: r.id,
        goal: r.goal || '',
        ...(isLive && r.status === 'running' ? {} : { runStatus: r.status })
      })
    }
  }
  return { currentRunId: target ? target.id : null, currentMembers, historyMembers }
}

/** 按调用来源会话投影 teams/roster：currentRunId/roster 与本次成员严格归属本会话；
 * runs 仍保留全量只读历史以保证既有 API/runId 查看契约，但带其他 sessionId 的 run 不参与
 * currentMembers/isCurrent，也不会因请求带 sessionId 被当成当前运行。
 */
function sessionScopedTeamView (current, sessionId, requestedRunId = '') {
  const sid = normalizeSessionId(sessionId)
  if (!sid) return stateView(current)
  const runs = Array.isArray(current?.runs) ? current.runs : []
  const selected = requestedRunId
    ? runs.find((r) => r && r.id === requestedRunId) || null
    : selectViewRun(current, { sessionId: sid })
  const roster = runRoster({ ...current, runs }, { sessionId: sid })
  const scopedRuns = runs.map((r) => {
    if (!r) return r
    const other = !!normalizeSessionId(r.sessionId) && normalizeSessionId(r.sessionId) !== sid
    return {
      ...r,
      isCurrent: !other && !!roster.currentRunId && r.id === roster.currentRunId,
      memberScope: !other && roster.currentRunId && r.id === roster.currentRunId ? 'current' : 'history',
      agentCount: Array.isArray(r.agents) ? r.agents.length : 0
    }
  })
  return stateView({ ...current, runs: scopedRuns }, { sessionId: sid, runId: requestedRunId })
}

/**
 * 全局视图（v3.13 纯增量字段）：汇总所有 status==='running' 的运行，跨会话/工作区可见，
 * 不受 sessionId 投影裁剪。纯函数：只读 current、浅拷贝展开，不修改原数组；字段缺失安全回退 []。
 * 不参与 currentRunId / roster / selectViewRun 的会话归属判定。
 */
function globalViewOf (current = state) {
  const source = current && typeof current === 'object' ? current : {}
  const inputRuns = Array.isArray(source.runs) ? source.runs : []
  const runs = []
  const tasks = []
  const agents = []
  const logBuckets = []
  const workspaceMap = new Map()
  let runningAgents = 0
  for (let order = 0; order < inputRuns.length; order++) {
    const r = inputRuns[order]
    if (!r || typeof r !== 'object' || r.status !== 'running') continue
    const workspaceId = normalizeWorkspaceId(r.workspaceId)
    const workspaceName = normalizeWorkspaceName(r.workspaceName)
    const runId = clip(r.id, 80)
    const sessionId = normalizeSessionId(r.sessionId) || null
    const goal = typeof r.goal === 'string' ? r.goal : ''
    const rAgents = Array.isArray(r.agents) ? r.agents : []
    const rTasks = Array.isArray(r.tasks) ? r.tasks : []
    const rLogs = Array.isArray(r.logs) ? r.logs : []
    const attach = { runId, sessionId, goal, workspaceId, workspaceName }
    runs.push({
      id: runId,
      sessionId,
      workspaceId,
      workspaceName,
      goal,
      status: r.status,
      playbookName: typeof r.playbookName === 'string' ? r.playbookName : null,
      createdAt: typeof r.createdAt === 'string' ? r.createdAt : null,
      updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : null,
      agents: rAgents.map((a) => (a && typeof a === 'object' ? { ...a } : a)),
      tasks: rTasks.map((t) => (t && typeof t === 'object' ? { ...t } : t)),
      logs: rLogs.slice(-GLOBAL_VIEW_RUN_LOG_LIMIT).map((l) => (l && typeof l === 'object' ? { ...l } : l))
    })
    for (const a of rAgents) {
      if (!a || typeof a !== 'object') continue
      agents.push({ ...a, ...attach })
      if (String(a.status || '').toLowerCase() === 'running') runningAgents += 1
    }
    for (const t of rTasks) {
      if (!t || typeof t !== 'object') continue
      tasks.push({ ...t, ...attach })
    }
    logBuckets.push({ at: Date.parse(r.updatedAt) || 0, order, logs: rLogs, attach })
    const ws = workspaceMap.get(workspaceId)
    if (ws) {
      ws.runCount += 1
      if (ws.name === DEFAULT_WORKSPACE_NAME && workspaceName !== DEFAULT_WORKSPACE_NAME) ws.name = workspaceName
    } else {
      workspaceMap.set(workspaceId, { id: workspaceId, name: workspaceName, runCount: 1 })
    }
  }
  // 日志按运行 updatedAt 倒序（同时间保持 runs 原顺序），同一运行内日志倒序，取最近 80 条。
  logBuckets.sort((x, y) => (y.at - x.at) || (x.order - y.order))
  const logs = []
  for (const bucket of logBuckets) {
    for (let i = bucket.logs.length - 1; i >= 0 && logs.length < GLOBAL_VIEW_LOG_LIMIT; i--) {
      const l = bucket.logs[i]
      if (!l || typeof l !== 'object') continue
      logs.push({ ...l, ...bucket.attach })
    }
    if (logs.length >= GLOBAL_VIEW_LOG_LIMIT) break
  }
  const workspaces = [...workspaceMap.values()].map((w) => ({ ...w }))
  return {
    runs,
    tasks,
    agents,
    logs,
    workspaces,
    counts: {
      runs: runs.length,
      tasks: tasks.length,
      agents: agents.length,
      runningAgents,
      workspaces: workspaces.length
    }
  }
}

function stateView (current = state, selection = {}) {
  const roster = runRoster(current, selection)
  const baseRuns = Array.isArray(current.runs) ? current.runs : []
  const runs = baseRuns.map((r) => ({
    ...r,
    isCurrent: !!roster.currentRunId && r.id === roster.currentRunId,
    memberScope: roster.currentRunId && r.id === roster.currentRunId ? 'current' : 'history',
    agentCount: Array.isArray(r.agents) ? r.agents.length : 0
  }))
  return {
    ...current,
    runs,
    version: SCHEMA,
    protocolVersion: PROTOCOL_VERSION,
    currentRunId: roster.currentRunId,
    roster,
    reusableMembers: reusableMembersSnapshot(),
    delegation: {
      readiness: delegationReadinessSnapshot(),
      scheduling: schedulingSnapshot()
    },
    timeout: timeoutViewOf(current, roster.currentRunId || null),
    playbooks: allPlaybooks(current),
    standards: allStandards(current),
    industries: INDUSTRIES.map(({ id, name, query }) => ({ id, name, query })),
    storage: { ok: !lastSaveError, error: lastSaveError },
    constitutionModified: constitutionModifiedOf(current.constitution),
    globalView: globalViewOf(current),
    promptText: sectionText(current)
  }
}

function json (res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store'
  })
  res.end(payload)
}

function readableBody (req, res) {
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
  if (type && type !== 'application/json' && type !== 'text/plain') {
    json(res, 415, { error: 'unsupported content type' })
    return Promise.resolve(undefined)
  }
  const max = 2 * 1024 * 1024
  let bytes = 0
  const chunks = []
  return new Promise((resolve) => {
    req.on('data', (c) => {
      bytes += c.length
      if (bytes > max) {
        json(res, 413, { error: 'payload too large' })
        resolve(undefined)
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) }
      catch { resolve(null) }
    })
    req.on('error', () => resolve(null))
  })
}

function headerValue (headers, name) {
  if (!headers) return ''
  if (typeof headers.get === 'function') {
    const v = headers.get(name)
    return v == null ? '' : String(v)
  }
  const key = name.toLowerCase()
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === key) {
      const v = headers[k]
      return Array.isArray(v) ? v.map(String).join(', ') : String(v ?? '')
    }
  }
  return ''
}

function trustedHeaders (headers, fallbackHost = '') {
  const origin = headerValue(headers, 'origin')
  if (origin) {
    let oh
    try { oh = new URL(origin).hostname.toLowerCase() }
    catch { return false }
    if (oh !== 'localhost' && oh !== '127.0.0.1' && oh !== '::1') return false
  }
  if (headerValue(headers, 'sec-fetch-site').toLowerCase() === 'cross-site') return false
  const host = (headerValue(headers, 'host') || fallbackHost).toLowerCase()
  const hostname = host.replace(/:\d+$/, '').replace(/^\[/, '').replace(/\]$/, '')
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
}

function trusted (req) {
  const origin = headerValue(req.headers, 'origin')
  if (origin) {
    let oh
    try { oh = new URL(origin).hostname.toLowerCase() }
    catch { return false }
    if (oh !== 'localhost' && oh !== '127.0.0.1' && oh !== '::1') return false
  }
  if (headerValue(req.headers, 'sec-fetch-site').toLowerCase() === 'cross-site') return false
  const host = (headerValue(req.headers, 'host') || '').toLowerCase()
  const hostname = host.replace(/:\d+$/, '').replace(/^\[/, '').replace(/\]$/, '')
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1') return true
  const local = (req.socket?.localAddress || '').toLowerCase()
  return local !== '' && (hostname === local || hostname === local.replace(/^::ffff:/, ''))
}

/** Host-level auth gate: only loopback / same-origin requests reach the handlers. */
function authRule (authReq) {
  return trustedHeaders(authReq.headers, authReq.url?.hostname || '') ? 'anonymous' : 'deny'
}

function slug (s) {
  const base = String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return base || `team-${Date.now().toString(36)}`
}

function parseMembers (list) {
  if (!Array.isArray(list)) return []
  return list
    .map((entry) => String(entry ?? ''))
    .filter((entry) => entry.trim() !== '')
    .map((entry) => {
      const [name, role = '', description = ''] = entry.split('|')
      return {
        name: clip(name, LIMITS.memberName),
        role: clip(role, LIMITS.memberRole),
        description: clip(description, LIMITS.memberDescription)
      }
    })
    .filter((m) => m.name !== '')
}

function parseTags (value) {
  if (value == null) return []
  return Array.isArray(value) ? value : String(value).split(/[,，]/)
}

function findTeam (key) {
  const k = String(key ?? '').trim().toLowerCase()
  if (!k) return null
  return state.teams.find((t) => t.id.toLowerCase() === k || t.name.toLowerCase() === k) || null
}

function currentRun (current = state) {
  return current.runs.find((r) => r.status === 'running') || null
}

/** 系统提示注入干预时优先取当前会话的 running run；无会话上下文时保持旧全局兼容。 */
function sectionInterventionRun (current = state) {
  const runs = Array.isArray(current?.runs) ? current.runs : []
  const scopes = [...delegationReadiness.values()].filter((rec) => rec && runs.some((r) => r && r.id === rec.runId && r.status === 'running'))
  const secSessions = delegationScheduling.eventStreamSessions
  const activeTurns = delegationScheduling.activeTurnBySession
  const activeSessionIds = [...new Set([...activeTurns.keys()])]
  const candidates = scopes.length ? scopes : []
  if (candidates.length === 1) {
    return runs.find((r) => r && r.id === candidates[0].runId && r.status === 'running') || currentRun(current)
  }
  if (candidates.length > 1) {
    // 当多个 readiness 并存时，按 session 的活跃 turn 选取本会话最近就绪的 run；
    // 不再用第一条全局 running，避免 A 看到 B 的干预。
    const ranked = candidates
      .filter((rec) => activeSessionIds.includes(normalizeSessionId(rec.sessionId)) || secSessions.has(normalizeSessionId(rec.sessionId)))
      .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))
    if (ranked[0]) return runs.find((r) => r && r.id === ranked[0].runId && r.status === 'running') || null
    return null
  }
  return currentRun(current)
}

/**
 * v3.11 多会话归属：按显式 runId → 当前 exec 的 sessionId → readiness run → 全局默认 running
 * 解析动作目标运行；显式 sessionId 对应的运行都已结束时不再回退到其他会话的运行。
 */
function normalizedRunSelection (sel) {
  const s = sel && typeof sel === 'object' ? sel : {}
  return {
    runId: String(s.runId ?? '').trim(),
    sessionId: normalizeSessionId(s.sessionId),
    readinessRunId: String(s.readinessRunId ?? '').trim()
  }
}

function resolveTeamRun (current = state, sel = {}) {
  const { runId, sessionId, readinessRunId } = normalizedRunSelection(sel)
  const runs = Array.isArray(current?.runs) ? current.runs : []
  if (runId) return runs.find((r) => r && r.id === runId) || null
  if (sessionId) {
    const ownLive = runs.find((r) => r && r.status === 'running' && normalizeSessionId(r.sessionId) === sessionId)
    if (ownLive) return ownLive
    if (readinessRunId) {
      const ready = runs.find((r) => r && r.id === readinessRunId && r.status === 'running' && runBelongsToSession(r, sessionId))
      if (ready) return ready
    }
    // 仅允许回落到 sessionId 为 null/'' 的遗留 run；带其他 sessionId 的 running 绝不跨会话写入。
    return runs.find((r) => r && r.status === 'running' && !normalizeSessionId(r.sessionId) && runBelongsToSession(r, sessionId)) || null
  }
  return runs.find((r) => r && r.status === 'running') || null
}

/** 视图选择：显式 runId 或匹配的 sessionId 优先；无匹配（含旧数据无 sessionId）回退全局默认 running。 */
function selectViewRun (current = state, sel = {}) {
  const { runId, sessionId, readinessRunId } = normalizedRunSelection(sel)
  const runs = Array.isArray(current?.runs) ? current.runs : []
  if (runId) return runs.find((r) => r && r.id === runId) || null
  if (sessionId) {
    const ownLive = runs.find((r) => r && r.status === 'running' && normalizeSessionId(r.sessionId) === sessionId)
    if (ownLive) return ownLive
    if (readinessRunId) {
      const ready = runs.find((r) => r && r.id === readinessRunId && r.status === 'running' && runBelongsToSession(r, sessionId))
      if (ready) return ready
    }
    const own = runs.find((r) => r && normalizeSessionId(r.sessionId) === sessionId)
    if (own) return own
    const legacy = runs.find((r) => r && r.status === 'running' && !normalizeSessionId(r.sessionId) && runBelongsToSession(r, sessionId))
    if (legacy) return legacy
    return null
  }
  return runs.find((r) => r && r.status === 'running') || null
}

function stampTime () {
  return new Date().toTimeString().slice(0, 8)
}

function appendLog (run, text, kind = 'system') {
  if (!run) return
  run.logs.push({ time: stampTime(), text: clip(text, LIMITS.log), kind })
  if (run.logs.length > 100) run.logs = run.logs.slice(-100)
  run.updatedAt = stamp()
}

function validateRoster (raw) {
  if (!raw || !Array.isArray(raw.teams)) return 'teams 必须是数组。'
  if (raw.teams.length > LIMITS.teams) return `团队数量超过上限 ${LIMITS.teams} 支。`
  const names = new Set()
  const ids = new Set()
  const members = new Set()
  for (const team of raw.teams) {
    if (!team || typeof team !== 'object') return '存在无效的团队对象。'
    const name = clip(team.name, LIMITS.name).toLowerCase()
    if (name && names.has(name)) return `团队名称 "${team.name}" 重复，请改名后再保存。`
    names.add(name)
    const id = clip(team.id, 100).toLowerCase()
    if (id && ids.has(id)) return `团队 id "${team.id}" 重复。`
    ids.add(id)
    const list = Array.isArray(team.members) ? team.members : []
    if (list.length > LIMITS.members) return `团队 "${team.name}" 成员超过上限 ${LIMITS.members} 人。`
    for (const m of list) {
      const mn = clip(m?.name, LIMITS.memberName).toLowerCase()
      if (!mn) continue
      if (members.has(mn)) return `成员名 "${m.name}" 已被其他团队占用（成员名需全局唯一）。`
      members.add(mn)
    }
  }
  return null
}

function applyTeamAction (body, ctxSelection) {
  timeoutTickAt()
  body = body || {}
  const action = String(body.action ?? '').trim()
  const supplied = ctxSelection && typeof ctxSelection === 'object' ? ctxSelection : {}
  const viewSelection = {
    runId: String(body.runId ?? '').trim(),
    sessionId: normalizeSessionId(supplied.sessionId || body.sessionId),
    readinessRunId: String(supplied.readinessRunId ?? '').trim()
  }
  const view = (current = state) => stateView(current, viewSelection)
  const ok = (message, extra) => ({ ok: true, message, state: extra ?? view() })
  const fail = (message) => ({ ok: false, message, state: view() })
  const READ_ACTIONS = new Set(['list', 'preview', 'v3', 'match_playbook', 'match_standard', 'role_card', 'pending_interventions'])
  if (body.baseUpdatedAt != null && !READ_ACTIONS.has(action) && body.baseUpdatedAt !== state.updatedAt) {
    return { ok: false, conflict: true, message: '配置已在别处更新，请刷新后再操作。', state: view() }
  }

  switch (action) {
    case 'list':
      return ok(`共 ${state.teams.length} 支团队，${state.runs.length} 次团队运行。`)

    case 'preview':
      return { ok: true, message: '当前注入提示预览', promptText: sectionText(), state: view() }

    case 'v3':
      return ok('v3 状态已读取。')

    case 'match_playbook': {
      const m = matchPlaybook(body.goal, body.workspaceHint)
      return { ok: true, message: m.playbook ? `匹配方法论：${m.playbook.name}（置信度 ${m.confidence}）` : '未匹配到明确领域，采用自由编队（仍遵守通用工作宪法）。', match: m, state: view() }
    }

    case 'match_standard': {
      const m = matchStandards(body.goal, body.workspaceHint, body.industryId)
      return {
        ok: true,
        message: m.status === 'hit'
          ? `识别行业「${m.industry?.name || '通用'}」，标准库命中 ${m.standards.length} 项。`
          : `识别行业「${m.industry?.name || '未确定'}」，标准库暂无匹配：请联网检索后提交草案请用户确认。`,
        match: m, state: view()
      }
    }

    case 'propose_standard': {
      const s = normalizeStandard(body.standard, false)
      if (!s) return fail('标准草案无效：需要 id 与 name。')
      if (!s.source && !s.url) return fail('标准草案无效：需要发布机构或来源链接。')
      if (!s.principles.length && !s.checklist.length) return fail('标准草案无效：需要关键条款或核查清单。')
      if (BUILTIN_STANDARDS.some((x) => x.id === s.id) || state.customStandards.some((x) => x.id === s.id)) {
        return fail(`标准 id "${s.id}" 已在标准库中，请勿重复提交。`)
      }
      s.status = 'draft'
      s.confirmedByUser = false
      s.proposedAt = stamp()
      const list = state.pendingStandards.filter((x) => x.id !== s.id)
      list.unshift(s)
      const next = commit({ ...state, pendingStandards: list.slice(0, 20) })
      return ok(`已提交标准草案「${s.name}」，等待用户确认后入库。`, view(next))
    }

    case 'confirm_standard': {
      if (body.confirmed !== true) return fail('必须经用户明确确认（confirmed: true）才能入库。')
      const draftId = normalizeStandardId(body.draftId || (body.standard && body.standard.id))
      const draft = state.pendingStandards.find((x) => x.id === draftId)
      if (!draft) return fail('未找到对应的待确认草案：请先调用 propose_standard 提交草案，待用户确认后再携 draftId 入库。')
      const s = normalizeStandard(body.standard || draft, false)
      if (!s || s.id !== draft.id) return fail('提交的标准数据与待确认草案不一致。')
      if (BUILTIN_STANDARDS.some((x) => x.id === s.id)) return fail('内置标准不可覆盖，请使用新的 id。')
      s.status = 'confirmed'
      s.confirmedByUser = true
      const list = state.customStandards.filter((x) => x.id !== s.id)
      list.unshift(s)
      const next = commit({
        ...state,
        customStandards: list.slice(0, 40),
        pendingStandards: state.pendingStandards.filter((x) => x.id !== s.id)
      })
      return ok(`用户已确认，标准「${s.name}」已入库。`, view(next))
    }

    case 'add_standard': {
      const s = normalizeStandard(body.standard, false)
      if (!s) return fail('标准数据无效：需要 id 与 name。')
      if (BUILTIN_STANDARDS.some((x) => x.id === s.id)) return fail('内置标准不可覆盖，请使用新的 id。')
      s.status = 'confirmed'
      s.confirmedByUser = true
      const list = state.customStandards.filter((x) => x.id !== s.id)
      list.unshift(s)
      const next = commit({
        ...state,
        customStandards: list.slice(0, 40),
        pendingStandards: state.pendingStandards.filter((x) => x.id !== s.id)
      })
      return ok(`标准「${s.name}」已手动确认并入库。`, view(next))
    }

    case 'reject_standard': {
      const id = normalizeStandardId(body.id)
      const next = commit({ ...state, pendingStandards: state.pendingStandards.filter((x) => x.id !== id) })
      return ok('已驳回标准草案。', view(next))
    }

    case 'delete_standard': {
      const id = normalizeStandardId(body.id)
      if (BUILTIN_STANDARDS.some((x) => x.id === id)) return fail('内置标准不可删除。')
      const next = commit({ ...state, customStandards: state.customStandards.filter((x) => x.id !== id) })
      return ok('已删除自定义标准。', view(next))
    }

    case 'role_card': {
      const pb = body.playbookId ? findPlaybook(body.playbookId) : null
      const ids = Array.isArray(body.standardIds) ? new Set(body.standardIds.map((x) => normalizeStandardId(x))) : null
      const goalStandards = body.goal ? matchStandards(body.goal, body.workspaceHint, body.industryId).standards : []
      const selected = ids ? allStandards().filter((s) => ids.has(s.id)) : []
      const standards = [...selected, ...goalStandards].filter((s, i, arr) => arr.findIndex((x) => x.id === s.id) === i)
      const card = roleCard(pb, String(body.roleName || '').trim() || '自由角色', state, standards)
      return { ok: true, message: '角色卡已生成', roleCard: card, state: view() }
    }

    case 'start_run': {
      const goal = clip(body.goal, LIMITS.goal)
      if (!goal) return fail('缺少目标 goal。')
      const methodologyPolicy = policyOf(state.policy)
      let pb = body.playbookId ? findPlaybook(body.playbookId) : null
      let confidence = null
      let playbookSource = pb ? 'user' : null
      const shouldAutoMatch = body.autoMatch !== false && (methodologyPolicy !== 'free' || body.autoMatch === true)
      if (!pb && shouldAutoMatch) {
        const m = matchPlaybook(goal, body.workspaceHint)
        if (m.playbook) { pb = m.playbook; confidence = m.confidence; playbookSource = 'matched' }
      }
      if (!pb && methodologyPolicy === 'bind') {
        return fail('当前策略要求每次运行绑定一套方法论（bind），但未能匹配到合适的方法论；请先通过 playbookId 选择一套方法论，或在「策略设置」中调整默认方法论策略（智能模式 / 自由编队）。')
      }
      const std = matchStandards(goal, body.workspaceHint, body.industryId)
      const draftRelated = state.pendingStandards.some((d) =>
        !std.industry || d.industry === std.industry.name || d.industries.includes(std.industry.id)
      )
      const standardStatus = std.status === 'hit' ? 'library'
        : (draftRelated ? 'pending_confirmation' : 'none')
      const ws = resolveRunWorkspace(body, supplied)
      const run = {
        id: `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        sessionId: normalizeSessionId(viewSelection.sessionId) || null,
        workspaceId: ws.workspaceId,
        workspaceName: ws.workspaceName,
        goal,
        playbookId: pb?.id || null,
        playbookName: pb?.name || null,
        industry: std.industry ? std.industry.name : null,
        standardIds: std.standards.map((s) => s.id),
        standardNames: std.standards.map((s) => s.code ? `${s.code} ${s.name}` : s.name),
        standardStatus,
        confidence,
        playbookSource: pb ? playbookSource : null,
        methodologyPolicy,
        status: 'running',
        decision: pb
          ? (typeof confidence === 'number'
              ? `匹配方法论「${pb.name}」（置信度 ${confidence}），按角色卡动态编队。`
              : `用户指定方法论「${pb.name}」，按角色卡动态编队。`)
          : '自由编队：主 Agent 按目标实时决定子 Agent 数量、分工与模型，全员遵守通用工作宪法。',
        agents: [], tasks: [], logs: [],
        pendingInterventions: [],
        createdAt: stamp(), updatedAt: stamp()
      }
      if (!state.timeout.byRun[run.id]) state.timeout.byRun[run.id] = normalizeTimeoutRun(null, timeoutConfigOf(state))
      appendLog(run, `创建团队运行 <b>${goal}</b>；${pb ? `选用方法论 <b>${pb.name}</b>` : '未绑定方法论（通用工作宪法生效）'}。`, 'system')
      appendLog(run, std.status === 'hit'
        ? `识别行业 <b>${std.industry?.name || '通用'}</b>，标准库命中：${std.standards.map((s) => s.code || s.name).join('、')}（具体条款以官方发布版本为准）。`
        : `识别行业 <b>${std.industry?.name || '未确定'}</b>，标准库暂无匹配；主 Agent 须联网检索权威标准并经用户确认后入库。`, 'system')
      const next = commit({ ...state, runs: [run, ...state.runs].slice(0, MAX_RUNS) })
      return ok(`已启动团队运行（${pb ? pb.name : '自由编队'}）。`, view(next))
    }

    case 'report_agent': {
      const run = resolveTeamRun(state, viewSelection)
      const name = clip(body.name, LIMITS.memberName)
      if (!name) return fail('缺少子 Agent 名称 name。')
      if (!run) return fail('没有进行中的团队运行，请先调用 start_run。')
      const status = ['planning', 'running', 'idle', 'waiting', 'done', 'stopped'].includes(body.status) ? body.status : 'running'
      const agent = {
        name,
        role: clip(body.role, LIMITS.memberRole),
        task: clip(body.task, LIMITS.task),
        model: clip(body.model, 120),
        effort: clip(body.effort, 40),
        status,
        tokens: clip(body.tokens, 40),
        scopes: clip(body.scopes, 160),
        playbookId: clip(body.playbookId, 80),
        updatedAt: stampTime()
      }
      if (body.backend) agent.backend = timeoutBackendOf(body.backend)
      const idx = run.agents.findIndex((a) => a.name === name)
      const created = idx < 0
      if (created) {
        if (run.agents.length >= state.policy.maxAgents) {
          return fail(`已达到最大子 Agent 上限 ${state.policy.maxAgents}，请先结束或合并已有 Agent。`)
        }
        run.agents.push(agent)
        appendLog(run, `实时创建 <code>${name}</code>${agent.role ? `（${agent.role}）` : ''}${agent.model ? ` → 分配 <b>${agent.model}${agent.effort ? ` · ${agent.effort}` : ''}</b>` : ''}。`, 'system')
      } else {
        const prevStatus = run.agents[idx].status
        run.agents[idx] = { ...run.agents[idx], ...agent, updatedAt: stampTime() }
        if (status === 'done' && prevStatus !== 'done') appendLog(run, `<code>${name}</code> 完成任务，主 Agent 验收通过。`, 'system')
      }
      if (body.decision) run.decision = clip(body.decision, 500)
      if (!state.timeout.byRun[run.id]) state.timeout.byRun[run.id] = normalizeTimeoutRun(null, timeoutConfigOf(state))
      timeoutSyncMember(state.timeout.byRun[run.id], agent, timeoutConfigOf(state))
      run.updatedAt = stamp()
      const next = commit({ ...state, runs: state.runs.map((r) => r.id === run.id ? run : r) })
      return ok(created ? `已记录新子 Agent ${name}。` : `已更新子 Agent ${name}。`, view(next))
    }

    case 'report_task': {
      const run = resolveTeamRun(state, viewSelection)
      const id = clip(body.id, 60)
      if (!id || !run) return fail('需要任务 id 与进行中的团队运行。')
      const idx = run.tasks.findIndex((t) => t.id === id)
      const status = mapTeamTaskStatus(body.status)
      if (status === 'deleted') {
        if (idx >= 0) {
          run.tasks.splice(idx, 1)
          run.updatedAt = stamp()
          const next = commit({ ...state, runs: state.runs.map((r) => r.id === run.id ? run : r) })
          return ok(`已移除任务 ${id}。`, view(next))
        }
        return ok(`任务 ${id} 已不存在。`, view())
      }
      const task = {
        id,
        title: clip(body.title, LIMITS.task),
        status,
        owner: clip(body.owner, LIMITS.memberName),
        model: clip(body.model || (idx >= 0 ? run.tasks[idx].model : ''), 120),
        dep: clip(body.dep, 120),
        scope: clip(body.scope, 160)
      }
      if (idx < 0) {
        if (run.tasks.length >= 80) return fail('任务板条目已达上限 80。')
        run.tasks.push(task)
      }
      else run.tasks[idx] = { ...run.tasks[idx], ...task }
      run.updatedAt = stamp()
      const next = commit({ ...state, runs: state.runs.map((r) => r.id === run.id ? run : r) })
      return ok(`已更新任务 ${id}。`, view(next))
    }

    case 'sync_tasks': {
      const run = resolveTeamRun(state, viewSelection)
      if (!run) return fail('需要 sync_tasks 的目标运行（无进行中的运行）。')
      const list = Array.isArray(body.tasks) ? body.tasks : null
      if (!list) return fail('sync_tasks 需要 tasks 数组（来自 team_task_list 的快照）。')
      const tasks = []
      const seen = new Set()
      const prevById = new Map((Array.isArray(run.tasks) ? run.tasks : []).map((t) => [t && t.id, t]))
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue
        const id = clip(raw.id, 60)
        if (!id || seen.has(id)) continue
        const status = mapTeamTaskStatus(raw.status)
        if (status === 'deleted') continue
        seen.add(id)
        const prev = prevById.get(id)
        tasks.push({
          id,
          title: clip(raw.title || raw.subject, LIMITS.task),
          status,
          owner: clip(taskOwnerOf(raw), LIMITS.memberName),
          model: clip(raw.model || prev?.model || '', 120),
          dep: clip(taskJoinList(raw.blockedBy ?? raw.blocked_by ?? raw.dep), 120),
          scope: clip(taskJoinList(raw.writeScopes ?? raw.write_scopes ?? raw.scope), 160)
        })
        if (tasks.length >= 80) break
      }
      run.tasks = tasks
      run.updatedAt = stamp()
      const next = commit({ ...state, runs: state.runs.map((r) => r.id === run.id ? run : r) })
      return ok(`已同步 ${tasks.length} 条任务快照。`, view(next))
    }

    case 'log_decision': {
      const run = resolveTeamRun(state, viewSelection)
      const text = clip(body.text, LIMITS.log)
      if (!text || !run) return fail('需要决策文本与进行中的团队运行。')
      appendLog(run, text, body.kind === 'user' ? 'user' : 'system')
      if (body.decision) run.decision = clip(body.decision, 500)
      const next = commit({ ...state, runs: state.runs.map((r) => r.id === run.id ? run : r) })
      return ok('已记录编队决策。', view(next))
    }

    case 'intervene': {
      const run = resolveTeamRun(state, viewSelection)
      const text = clip(body.text, LIMITS.log)
      if (!text) return fail('缺少干预内容 text。')
      if (!run) return fail('没有进行中的团队运行，无法记录干预。')
      const item = {
        id: `iv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        text,
        createdAt: stamp()
      }
      run.pendingInterventions = [...(run.pendingInterventions || []), item].slice(-20)
      appendLog(run, `用户插话：${text}`, 'user')
      if (body.decision) run.decision = clip(body.decision, 500)
      const next = commit({ ...state, runs: state.runs.map((r) => r.id === run.id ? run : r) })
      return ok(`干预已加入待处理队列（${item.id}），将在主 Agent 下一次模型请求的提示词中注入；主 Agent 落实后调用 ack_intervention 标记完成。`, view(next))
    }

    case 'pending_interventions': {
      const run = resolveTeamRun(state, viewSelection)
      if (!run) return { ok: true, message: '当前没有进行中的团队运行。', runId: null, interventions: [], state: view() }
      const interventions = Array.isArray(run.pendingInterventions) ? run.pendingInterventions : []
      return {
        ok: true,
        message: interventions.length ? `当前有 ${interventions.length} 条待处理的用户干预。` : '当前没有待处理的用户干预。',
        runId: run.id,
        interventions,
        state: view()
      }
    }

    case 'ack_intervention': {
      const run = resolveTeamRun(state, viewSelection)
      if (!run) return fail('没有进行中的团队运行，无法确认干预。')
      const list = Array.isArray(run.pendingInterventions) ? run.pendingInterventions : []
      if (!list.length) return ok('当前没有待处理的用户干预。')
      const id = clip(body.id, 80)
      if (id && !list.some((x) => x.id === id)) return fail(`未找到待处理的用户干预 ${id}。`)
      const removed = id ? list.filter((x) => x.id === id) : list
      run.pendingInterventions = id ? list.filter((x) => x.id !== id) : []
      for (const iv of removed) appendLog(run, `主 Agent 已确认处理用户干预：${iv.text}`, 'system')
      const next = commit({ ...state, runs: state.runs.map((r) => r.id === run.id ? run : r) })
      return ok(`已确认处理 ${removed.length} 条用户干预。`, view(next))
    }

    case 'timeout_action': {
      const run = resolveTeamRun(state, viewSelection)
      const name = clip(body.name, LIMITS.memberName)
      const op = clip(body.op, 40)
      if (!run) return fail('没有进行中的团队运行，无法执行超时干预。')
      if (!name) return fail('缺少超时干预目标成员 name。')
      if (!TO_OP_ACTIONS.has(op)) return fail('不支持的超时动作；仅允许延长 / 自定义延长 / 催促 / 改派 / 拆分重试 / 请求停止 / 取消或恢复超时监控。')
      const source = body.channel === 'star_report' ? 'lead' : 'user'
      if (op === 'restore-monitor' && source !== 'user') return fail('恢复超时监控仅由用户在面板执行。')
      const config = timeoutConfigOf(state)
      const now = Date.now()
      if (!state.timeout.byRun[run.id]) state.timeout.byRun[run.id] = normalizeTimeoutRun(null, config)
      const tRun = state.timeout.byRun[run.id]
      const m = tRun.members[name]
      if (!m) return fail(`成员 ${name} 不在本次运行的超时监控中。`)
      if (op === 'extend-custom') {
        const minutes = strictInt(body.minutes, TO_RULES.customMinutesMin, TO_RULES.customMinutesMax)
        if (minutes == null) return fail('请输入 1–120 的整数分钟')
      }
      const result = timeoutApplyOp(run, m, op, { source, now, config, minutes: body.minutes })
      if (!result.ok) return fail(result.message)
      timeoutRefreshRun(tRun, config, now)
      if (source === 'user') {
        timeoutPushIntervention(run, `来源：用户 · ${result.message}（${timeoutLabelOf(m)}，已立即生效，优先于主 Agent 自动处置与自动升级；请据此调整后续调度并 ack_intervention）。`, 'user', 'timeout-user-action')
      } else {
        timeoutPushIntervention(run, `来源：主 Agent · 已执行「${result.message}」（${timeoutLabelOf(m)}）。`, 'lead', 'timeout-lead-action')
      }
      run.updatedAt = stamp()
      const next = commit({ ...state, runs: state.runs.map((r) => r.id === run.id ? run : r) })
      return ok(result.message, view(next))
    }

    case 'timeout_config': {
      const c = { ...timeoutConfigOf(state) }
      const has = (k) => Object.prototype.hasOwnProperty.call(body, k)
      if (has('timeoutMinutes')) {
        const v = strictInt(body.timeoutMinutes, 1, 120)
        if (v == null) return fail('默认超时需为 1–120 的整数分钟。')
        c.timeoutMinutes = v
      }
      if (has('warningRatio')) {
        const v = Number(body.warningRatio)
        if (!Number.isFinite(v) || v < 0.1 || v > 0.99) return fail('即将超时阈值需为 0.1–0.99 之间。')
        c.warningRatio = v
      }
      if (has('disposeMinutes')) {
        const v = strictInt(body.disposeMinutes, 1, 60)
        if (v == null) return fail('自动升级处置窗口需为 1–60 的整数分钟。')
        c.disposeMinutes = v
      }
      const next = commit({ ...state, timeout: { ...state.timeout, config: c } })
      return ok('超时策略参数已更新。', view(next))
    }

    case 'finish_run': {
      const run = resolveTeamRun(state, viewSelection)
      if (!run) return fail('没有进行中的团队运行。')
      run.status = body.status === 'stopped' ? 'stopped' : 'done'
      run.pendingInterventions = []
      run.decision = clip(body.summary, 500) || (run.status === 'done' ? '编队完成，运行已归档。' : '团队运行已停止。')
      appendLog(run, run.decision, 'system')
      const next = commit({ ...state, runs: state.runs.map((r) => r.id === run.id ? run : r) })
      clearDelegationReadinessForRun(run.id)
      clearContextExhaustedForRun(run.id)
      clearSubagentStateForRun(run.id)
      return ok(run.decision, view(next))
    }

    case 'update_policy': {
      const p = { ...state.policy }
      const has = (k) => Object.prototype.hasOwnProperty.call(body, k)
      if (has('budgetK')) {
        const budgetK = strictInt(body.budgetK, 5, 1000)
        if (budgetK == null) return fail('预算上限需为 5–1000 的整数（单位 k token）。')
        p.budgetK = budgetK
      }
      if (has('maxAgents')) {
        const maxAgents = strictInt(body.maxAgents, 1, 32)
        if (maxAgents == null) return fail('最大子 Agent 需为 1–32 的整数。')
        p.maxAgents = maxAgents
      }
      if (has('maxConcurrent')) {
        const maxConcurrent = strictInt(body.maxConcurrent, 1, 8)
        if (maxConcurrent == null) return fail('最大并发需为 1–8 的整数。')
        p.maxConcurrent = maxConcurrent
      }
      if (body.methodologyPolicy != null && METHODOLOGY_POLICIES.includes(body.methodologyPolicy)) {
        p.methodologyPolicy = body.methodologyPolicy
      } else if (body.bindPlaybookByDefault != null) {
        p.methodologyPolicy = body.bindPlaybookByDefault === true ? 'bind' : 'smart'
      }
      if (!METHODOLOGY_POLICIES.includes(p.methodologyPolicy)) p.methodologyPolicy = policyOf(p)
      p.bindPlaybookByDefault = p.methodologyPolicy === 'bind'
      if (body.modelTiers && typeof body.modelTiers === 'object') {
        p.modelTiers = { ...p.modelTiers }
        for (const k of ['strong', 'standard', 'economy']) {
          if (body.modelTiers[k] != null) p.modelTiers[k] = clip(body.modelTiers[k], 120) || p.modelTiers[k]
        }
      }
      const next = commit({ ...state, policy: p })
      return ok('策略已更新。', view(next))
    }

    case 'update_constitution': {
      const checked = validateConstitutionInput(body.constitution)
      if (!checked.ok) return fail(checked.message)
      const next = commit({ ...state, constitution: checked.list })
      if (!next) return fail('通用工作宪法保存失败。')
      return ok('已保存通用工作宪法。', view(next))
    }

    case 'reset_constitution': {
      const next = commit({ ...state, constitution: [...CONSTITUTION] })
      if (!next) return fail('恢复默认通用工作宪法失败。')
      return ok('已恢复默认通用工作宪法。', view(next))
    }

    case 'save_playbook': {
      const pb = normalizePlaybook(body.playbook, false)
      if (!pb) return fail('方法论数据无效：需要 id 与 name。')
      if (BUILTIN_PLAYBOOKS.some((x) => x.id === pb.id)) return fail('内置方法论不可覆盖，请使用新的 id。')
      const list = state.customPlaybooks.filter((x) => x.id !== pb.id)
      list.push(pb)
      const next = commit({ ...state, customPlaybooks: list.slice(0, 20) })
      return ok(`已保存自定义方法论「${pb.name}」。`, view(next))
    }

    case 'delete_playbook': {
      const id = clip(body.id, 80)
      const next = commit({ ...state, customPlaybooks: state.customPlaybooks.filter((x) => x.id !== id) })
      return ok('已删除自定义方法论。', view(next))
    }

    case 'create_team': {
      const name = clip(body.name, LIMITS.name)
      if (!name) return fail('缺少团队名称 name。')
      if (state.teams.length >= LIMITS.teams) return fail(`团队数量已达上限 ${LIMITS.teams} 支。`)
      if (state.teams.some((t) => t.name.toLowerCase() === name.toLowerCase())) return fail(`团队名称 "${name}" 已存在。`)
      let id = slug(body.name)
      if (state.teams.some((t) => t.id === id)) {
        let n = 2
        while (state.teams.some((t) => t.id === `${id}-${n}`)) n++
        id = `${id}-${n}`
      }
      const team = {
        id,
        name,
        description: clip(body.description, LIMITS.description),
        tags: parseTags(body.tags),
        color: COLORS.includes(body.color) ? body.color : COLORS[state.teams.length % COLORS.length],
        instructions: clip(body.instructions, LIMITS.instructions),
        members: parseMembers(body.members)
      }
      const next = commit({ ...state, teams: [...state.teams, team] })
      return ok(`已新建团队 "${team.name}" (id: ${id})。`, view(next))
    }

    case 'update_team': {
      const team = findTeam(body.id ?? body.name)
      if (!team) return fail(`找不到 id 或名称为 "${body.id ?? body.name}" 的团队。`)
      const patch = { ...team }
      if (body.name != null) patch.name = clip(body.name, LIMITS.name) || team.name
      if (body.description != null) patch.description = clip(body.description, LIMITS.description)
      if (body.members != null) patch.members = parseMembers(body.members)
      if (body.tags != null) patch.tags = parseTags(body.tags)
      if (body.color != null && COLORS.includes(body.color)) patch.color = body.color
      if (body.instructions != null) patch.instructions = clip(body.instructions, LIMITS.instructions)
      const invalid = validateRoster({ teams: state.teams.map((t) => t.id === team.id ? patch : t) })
      if (invalid) return fail(invalid)
      const next = commit({ ...state, teams: state.teams.map((t) => t.id === team.id ? patch : t) })
      return ok(`已更新团队 "${patch.name}" (id: ${team.id})。`, view(next))
    }

    case 'delete_team': {
      const team = findTeam(body.id ?? body.name)
      if (!team) return fail(`找不到 id 或名称为 "${body.id ?? body.name}" 的团队。`)
      const next = commit({
        ...state,
        teams: state.teams.filter((t) => t.id !== team.id),
        activeTeamIds: state.activeTeamIds.filter((x) => x !== team.id)
      })
      return ok(`已删除团队 "${team.name}" (id: ${team.id})。`, view(next))
    }

    case 'activate': {
      const team = findTeam(body.id ?? body.name)
      if (!team) return fail(`找不到 id 或名称为 "${body.id ?? body.name}" 的团队。`)
      const activeTeamIds = state.mode === 'single'
        ? [team.id]
        : (state.activeTeamIds.includes(team.id) ? state.activeTeamIds : [...state.activeTeamIds, team.id])
      const next = commit({ ...state, activeTeamIds })
      return ok(`已激活团队 "${team.name}"。`, view(next))
    }

    case 'deactivate': {
      const team = findTeam(body.id ?? body.name)
      if (!team) return fail(`找不到 id 或名称为 "${body.id ?? body.name}" 的团队。`)
      const next = commit({ ...state, activeTeamIds: state.activeTeamIds.filter((x) => x !== team.id) })
      return ok(`已取消激活团队 "${team.id}"。`, view(next))
    }

    case 'set_mode': {
      if (body.mode !== 'multi' && body.mode !== 'single') return fail('mode 必须是 "single" 或 "multi"。')
      const activeTeamIds = body.mode === 'single' ? state.activeTeamIds.slice(0, 1) : state.activeTeamIds
      const next = commit({ ...state, mode: body.mode, activeTeamIds })
      return ok(`已切换为${body.mode === 'single' ? '单队模式' : '多队协同'}。`, view(next))
    }

    case 'import': {
      if (!Array.isArray(body.teams)) return fail('导入需要 teams 数组。')
      const invalid = validateRoster({ teams: body.teams })
      if (invalid) return fail(`导入失败：${invalid}`)
      const imported = normalize({
        version: SCHEMA,
        mode: body.mode ?? state.mode,
        activeTeamIds: body.activeTeamIds ?? state.activeTeamIds,
        updatedAt: state.updatedAt,
        teams: body.teams,
        policy: state.policy,
        constitution: state.constitution,
        customPlaybooks: state.customPlaybooks,
        customStandards: state.customStandards,
        pendingStandards: state.pendingStandards,
        runs: state.runs
      })
      if (!imported) return fail('导入数据格式不正确。')
      const next = commit(imported)
      return ok(`已导入 ${next.teams.length} 支团队。`, view(next))
    }

    case 'reset': {
      if (body.confirm !== true) return fail('恢复默认会清空标准库、方法论与运行记录，请携带 confirm: true 二次确认。')
      const next = commit(seed())
      return ok('已恢复默认配置。', view(next))
    }

    default:
      return fail(`未知 action "${action}"。`)
  }
}

async function teamHandler (req, res) {
  if (!trusted(req)) return json(res, 403, { error: 'forbidden' })
  if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
  const body = await readableBody(req, res)
  if (body === undefined) return
  if (body === null) return json(res, 400, { error: 'invalid json' })
  const result = applyTeamAction(body)
  if (result && result.ok && body && body.sessionId) {
    result.state = sessionScopedTeamView(state, body.sessionId, body.runId)
  }
  return json(res, result.ok ? 200 : (result.conflict ? 409 : 400), result)
}

async function handler (req, res) {
  if (!trusted(req)) return json(res, 403, { error: 'forbidden' })
  if (req.method === 'GET') {
    try { pullLiveBoardTasks(pluginCtx) } catch { /* non-fatal */ }
    try { timeoutTickAt() } catch { /* non-fatal */ }
    let selection = {}
    try {
      const parsed = new URL(req.url || '/', 'http://127.0.0.1')
      selection = {
        sessionId: normalizeSessionId(parsed.searchParams.get('sessionId')),
        runId: parsed.searchParams.get('runId') || ''
      }
    } catch { selection = {} }
    return json(res, 200, sessionScopedTeamView(state, selection.sessionId, selection.runId))
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
  const body = await readableBody(req, res)
  if (body === undefined) return
  if (body === null) return json(res, 400, { error: 'invalid json' })

  const payload = body && typeof body === 'object' && body.state && typeof body.state === 'object'
    ? body.state
    : body
  if (body && body.baseUpdatedAt != null && body.baseUpdatedAt !== state.updatedAt) {
    return json(res, 409, { error: 'conflict', message: '配置已在别处更新，请刷新后再编辑。', current: stateView() })
  }
  const invalid = validateRoster(payload)
  if (invalid) return json(res, 400, { error: invalid })
  const next = commit(payload)
  if (!next) return json(res, 400, { error: 'invalid state: teams must be an array' })
  return json(res, 200, stateView(next))
}

/**
 * Read the real model routes available to subagents from the Host.
 * - `modelController.catalog()` is the authoritative list of routable providers/models/efforts.
 * - `subagentModelSelection.allowedRoutes()` narrows it to routes the Host permits children to use.
 * - When child model selection is disabled, no explicit child route may be chosen.
 */
function modelSelectionState (ctx) {
  let sel
  try { sel = ctx?.get?.('subagentModelSelection') } catch { sel = undefined }
  if (!sel) return { available: false, enabled: false, routes: [], error: '当前 Host 未提供 subagentModelSelection 服务。' }
  const enabled = sel.enabled === true
  if (!enabled) return { available: true, enabled: false, routes: [], error: '' }
  let routes = []
  let error = ''
  if (typeof sel.allowedRoutes === 'function') {
    try {
      const list = sel.allowedRoutes()
      routes = Array.isArray(list) ? list : []
    } catch (err) {
      error = err?.message || String(err)
    }
  }
  return { available: true, enabled: true, routes, error }
}

async function buildModelCatalog (ctx) {
  const result = {
    ok: false,
    generatedAt: new Date().toISOString(),
    source: 'modelController.catalog',
    selection: { enabled: false },
    default: null,
    groups: [],
    routes: [],
    failures: [],
    error: ''
  }
  let mc
  let sel
  try { mc = ctx?.get?.('modelController') } catch { mc = undefined }
  try { sel = ctx?.get?.('subagentModelSelection') } catch { sel = undefined }
  if (!mc || typeof mc.catalog !== 'function') {
    result.error = '当前 Host 未提供 modelController，无法读取模型目录。'
    return result
  }
  let catalog
  try {
    catalog = await mc.catalog()
  } catch (err) {
    result.error = `读取模型目录失败：${err?.message || String(err)}`
    return result
  }
  if (!catalog || !Array.isArray(catalog.groups)) {
    result.error = '模型目录返回格式异常。'
    return result
  }
  let selectionEnabled = false
  let allowed = undefined
  let selectionError = ''
  if (sel) {
    selectionEnabled = sel.enabled === true
    if (selectionEnabled && typeof sel.allowedRoutes === 'function') {
      try { allowed = sel.allowedRoutes() } catch (err) {
        selectionError = err?.message || String(err)
        allowed = []
      }
    }
    if (typeof sel.defaultRoute === 'function') {
      try { result.default = sel.defaultRoute() || null } catch { result.default = null }
    }
  } else {
    selectionError = '当前 Host 未提供 subagentModelSelection 服务。'
  }
  result.selection = {
    enabled: selectionEnabled,
    hasAllowedRoutes: Array.isArray(allowed) && allowed.length > 0,
    allowedCount: Array.isArray(allowed) ? allowed.length : 0,
    error: selectionError
  }
  if (!result.default && catalog.default) result.default = catalog.default
  const allowedSet = Array.isArray(allowed)
    ? new Set(allowed.map((r) => `${r.provider}\u0000${r.model}`))
    : null
  const providerNames = new Map()
  for (const g of catalog.groups) {
    if (!g || !Array.isArray(g.models)) continue
    const group = { id: g.id, name: g.name || g.id, models: [] }
    for (const m of g.models) {
      if (!m || typeof m.id !== 'string') continue
      const routeAllowed = selectionEnabled && allowedSet !== null && allowedSet.has(`${g.id}\u0000${m.id}`)
      const efforts = Array.isArray(m.reasoning?.efforts) ? m.reasoning.efforts : []
      const effortList = efforts.length
        ? efforts.map((e) => ({
            id: e.id,
            name: e.name || e.id,
            description: e.description || '',
            isDefault: m.reasoning?.defaultEffort === e.id
          }))
        : [{ id: '', name: '默认', description: '', isDefault: true }]
      const model = {
        id: m.id,
        name: m.name || m.id,
        description: m.description || '',
        badge: m.badge || '',
        available: routeAllowed,
        efforts: effortList.map((e) => ({
          ...e,
          available: routeAllowed,
          label: `${g.id}/${m.id}${e.id ? ' · ' + e.id : ''}`,
          legacyLabel: `${m.id}${e.id ? ' · ' + e.id : ''}`
        }))
      }
      group.models.push(model)
      providerNames.set(g.id, g.name || g.id)
      for (const e of effortList) {
        const route = model.efforts.find((x) => x.id === e.id)
        result.routes.push({
          provider: g.id,
          providerName: g.name || g.id,
          model: m.id,
          modelName: m.name || m.id,
          effort: e.id,
          effortName: e.name || e.id,
          isDefaultEffort: !!e.isDefault,
          available: routeAllowed,
          label: route.label,
          legacyLabel: route.legacyLabel,
          display: `${m.name || m.id} · ${e.name || e.id}`
        })
      }
    }
    if (group.models.length) result.groups.push(group)
  }
  result.failures = Array.isArray(catalog.failures) ? catalog.failures : []
  result.selection.catalogCount = result.routes.length
  result.selection.availableCount = result.routes.filter((r) => r.available).length
  result.ok = true
  if (!selectionEnabled) {
    result.error = selectionError || 'Host 未启用子 Agent 模型选择：子 Agent 只能继承父 Agent 当前路由，无法显式指定档位。'
  } else if (selectionError) {
    result.error = selectionError
  } else if (!result.routes.some((r) => r.available)) {
    result.error = 'Host 未允许任何子 Agent 模型路由，请先在 DSH 设置中配置允许的子 Agent 模型。'
  }
  return result
}

async function modelsHandler (req, res) {
  if (!trusted(req)) return json(res, 403, { error: 'forbidden' })
  if (req.method !== 'GET') return json(res, 405, { error: 'method not allowed' })
  return json(res, 200, await buildModelCatalog(pluginCtx))
}

let pluginCtx = null

export const name = 'my-teams'

export function apply (ctx) {
  pluginCtx = ctx
  try { if (!existsSync(dataFile())) save(state) } catch { /* non-fatal */ }
  const timeoutTimer = setInterval(() => {
    try { timeoutTickAt() } catch { /* fail-open */ }
  }, TO_RULES.tickMs)
  if (typeof timeoutTimer.unref === 'function') timeoutTimer.unref()
  // 运行时委派门禁：拦截根 Agent（主 Agent）的具体执行类工具，子 Agent 不受限。
  // tools/pre-execute 给出明确的委派拒绝理由；tools.guard 作为单调兜底（防止其他插件短路放行）。
  if (typeof ctx.on === 'function') {
    ctx.on('tools/pre-execute', async (exec, next) => {
    const decision = evaluateToolGate(ctx, exec, { record: true })
    if (decision.kind === 'deny') return decision
    try { cacheReusableMembers(ctx, exec) } catch { /* fail-open */ }
    return typeof next === 'function' ? next() : decision
    })
    // 观察 subagent / spawn / send 类工具的最终结果：失败且命中 429 时记录冷却并降低建议并发。
    ctx.on('tools/result', (exec, result) => {
      try { observeToolOutcome(exec, result) } catch { /* non-fatal */ }
      try { mirrorTasksOnToolResult(ctx, exec, result) } catch { /* non-fatal */ }
    })
    // v3.11 事件驱动调度：turn 级门禁、运行时并发、模型层 429/额度/上下文超限。
    ctx.on('session/event', (session, event) => {
      try { handleSessionEvent(ctx, session, event) } catch { /* fail-open */ }
    })
    ctx.on('subagent/start', (info) => {
      try { handleSubagentStart(ctx, info) } catch { /* fail-open */ }
    })
    ctx.on('subagent/end', (info) => {
      try { handleSubagentEnd(ctx, info) } catch { /* fail-open */ }
    })
    ctx.on('agent/request-finish', (payload) => {
      try { handleAgentRequestFinish(ctx, payload) } catch { /* fail-open */ }
    })
  }
  if (typeof ctx.inject === 'function') {
    ctx.inject(['tools'], (c) => {
      if (c.tools && typeof c.tools.register === 'function') {
        c.effect(() => c.tools.register(starReportTool))
      }
      if (c.tools && typeof c.tools.guard === 'function') {
        c.effect(() => c.tools.guard((exec) => {
          const decision = evaluateToolGate(ctx, exec)
          return decision.kind === 'deny' ? { reason: decision.reason, info: decision.info } : undefined
        }))
      }
    })
  }
  ctx.inject(['webServer', 'systemPrompt'], (c) => {
    // 本地回环路由：按 WebAuthenticationRule 函数先做来源准入，再由 trusted(req) 二次兜底，
    // 供用户面板 / client 插件读取状态；主 Agent 的状态上报走原生工具 star_report（ops_bash 被门禁拦截），
    // 同时拒绝跨站/非回环请求。
    c.effect(() => c.webServer.register({ kind: 'exact', path: ROUTE, auth: authRule, handler }))
    c.effect(() => c.webServer.register({ kind: 'exact', path: ROUTE_TEAM, auth: authRule, handler: teamHandler }))
    c.effect(() => c.webServer.register({ kind: 'exact', path: ROUTE_MODELS, auth: authRule, handler: modelsHandler }))
    c.effect(() => c.systemPrompt.section({
      name: SECTION,
      order: 8500,
      text: () => sectionText(),
      interpolate: false
    }))
  })
}

// 供自动化测试与诊断使用的只读导出（不改变插件加载契约）。
export {
  ALLOWED_TOOLS,
  DENIED_TOOLS,
  PROTOCOL_VERSION,
  STAR_REPORT_ACTIONS,
  classifyTool,
  evaluateToolGate,
  concurrencyDecision,
  schedulingDecision,
  isRootAgentCall,
  starReport,
  starReportTool,
  delegationReadinessSnapshot,
  schedulingSnapshot,
  resetDelegationScheduling,
  resetTurnTracking,
  resetActiveSubagents,
  clearSchedulingCooldownForTests,
  handleSessionEvent,
  handleSubagentStart,
  handleSubagentEnd,
  handleAgentRequestFinish,
  clearContextExhaustedForRun,
  reusableMembersSnapshot,
  clearReusableMembersCache,
  WORKBUDDY_CONCURRENCY_CAP,
  CONTEXT_EXHAUSTED_TTL_MS,
  QUOTA_NOTICE_TTL_MS,
  clearDelegationReadinessForRun,
  pruneDelegationReadiness,
  mapTeamTaskStatus,
  boardToPanelTasks,
  tasksEqual,
  mirrorRunTasksFromBoard,
  mirrorTasksOnToolResult,
  pullLiveBoardTasks,
  normalize,
  globalViewOf,
  validateConstitutionInput,
  constitutionModifiedOf,
  DELEGATION_READINESS_TTL_MS,
  RATE_LIMIT_COOLDOWN_MS,
  TO_RULES,
  TO_CAP,
  TO_STAGE,
  TO_OP_ACTIONS,
  normalizeTimeout,
  timeoutStageOf,
  timeoutStageLabelOf,
  timeoutTimeTextOf,
  timeoutDetailOf,
  timeoutIsLiveOf,
  timeoutUsedPctOf,
  timeoutTickAt,
  timeoutApplyOp,
  timeoutConfirmHost,
  timeoutHandleSubagentEnd,
  timeoutViewOf
}
