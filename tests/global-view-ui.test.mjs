import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

/**
 * 全局视图（data.globalView）UI 回归：跨工作区对话卡片、工作区/对话筛选、
 * 卡片聚焦与详情、任务板 6 列、决策日志单行标签、globalView 缺失回退旧行为。
 * 使用进程内轻量 React Hook 宿主 + 内存 mock fetch，不读写真实状态文件。
 */

const POLICY = {
  maxAgents: 8,
  maxConcurrent: 4,
  budgetK: 100,
  modelTiers: {
    strong: 'deepseek-reasoner · high',
    standard: 'deepseek-chat · medium',
    economy: 'deepseek-chat · low'
  }
}

const CONVERSATIONS = [
  {
    id: 'conv-feedback', sessionId: 'sess-9f3a2c71', workspaceId: 'ws-default', workspaceName: '默认工作区',
    goal: '客户反馈分类与汇总', playbookName: '通用写作与整理', mainModel: 'deepseek-reasoner · high',
    agents: [
      { name: 'collector', role: '反馈收集', model: 'deepseek-chat · low', status: 'done', task: '采集客服会话与工单反馈' },
      { name: 'classifier', role: '反馈分类', model: 'deepseek-chat · medium', status: 'running', task: '按问题类型与紧急程度分类' },
      { name: 'analyst', role: '趋势分析', model: 'deepseek-reasoner · high', status: 'running', task: '提炼高频问题与改进建议' },
      { name: 'reporter', role: '报告撰写', model: 'deepseek-chat · low', status: 'idle', task: '等待分类结果后生成周报' }
    ],
    tasks: [
      { id: 'F1', title: '采集客服会话与工单反馈', status: 'done', owner: 'collector', model: 'deepseek-chat · low', dep: '—', scope: '反馈原始记录' },
      { id: 'F2', title: '按问题类型与紧急程度分类', status: 'running', owner: 'classifier', model: 'deepseek-chat · medium', dep: 'F1', scope: '分类标签表' },
      { id: 'F3', title: '提炼高频问题与改进建议', status: 'running', owner: 'analyst', model: 'deepseek-reasoner · high', dep: 'F2', scope: '汇总草稿' },
      { id: 'F4', title: '生成周度客户反馈汇总报告', status: 'pending', owner: 'reporter', model: 'deepseek-chat · low', dep: 'F3', scope: '周报文档' }
    ],
    logs: [
      { time: '10:12:04', kind: 'system', text: '主 Agent 拆解目标为 4 项任务，创建反馈收集与分类子 Agent。' },
      { time: '10:13:20', kind: 'system', text: 'collector 完成 F1：已采集 128 条客服会话与工单反馈。' },
      { time: '10:14:02', kind: 'user', text: '用户补充：优先关注退款与物流两类反馈。' },
      { time: '10:15:31', kind: 'system', text: 'classifier 与 analyst 正在并行处理分类与趋势分析。' }
    ]
  },
  {
    id: 'conv-report', sessionId: 'sess-4b8e1d20', workspaceId: 'ws-default', workspaceName: '默认工作区',
    goal: '季度数据报表生成', playbookName: '软件开发', mainModel: 'deepseek-chat · medium',
    agents: [
      { name: 'data-checker', role: '口径核对', model: 'deepseek-chat · low', status: 'done', task: '核对季度数据口径与来源' },
      { name: 'data-analyst', role: '数据汇总', model: 'deepseek-reasoner · high', status: 'running', task: '汇总各业务线收入与成本' },
      { name: 'chart-builder', role: '图表生成', model: 'deepseek-chat · medium', status: 'running', task: '生成趋势图表与同比分析' },
      { name: 'reviewer', role: '数据校验', model: 'deepseek-chat · medium', status: 'idle', task: '等待汇总结果后校验异常值' }
    ],
    tasks: [
      { id: 'R1', title: '核对季度数据口径与来源', status: 'done', owner: 'data-checker', model: 'deepseek-chat · low', dep: '—', scope: '数据口径说明' },
      { id: 'R2', title: '汇总各业务线收入与成本', status: 'running', owner: 'data-analyst', model: 'deepseek-reasoner · high', dep: 'R1', scope: '汇总数据表' },
      { id: 'R3', title: '生成趋势图表与同比分析', status: 'running', owner: 'chart-builder', model: 'deepseek-chat · medium', dep: 'R2', scope: '图表与指标卡' },
      { id: 'R4', title: '校验异常值与缺失数据', status: 'pending', owner: 'reviewer', model: 'deepseek-chat · medium', dep: 'R2', scope: '校验记录' }
    ],
    logs: [
      { time: '10:08:15', kind: 'system', text: '主 Agent 拆解目标为 4 项任务，优先核对数据口径。' },
      { time: '10:09:40', kind: 'system', text: 'data-checker 完成 R1：确认收入、成本与退款口径。' },
      { time: '10:11:12', kind: 'system', text: 'data-analyst 正在汇总各业务线数据，chart-builder 同步准备图表模板。' },
      { time: '10:12:55', kind: 'warn', text: '发现 1 处缺失数据，已记录并等待 reviewer 校验。' }
    ]
  },
  {
    id: 'conv-feature', sessionId: 'sess-7c5f90ab', workspaceId: 'ws-team', workspaceName: '我的团队工作区',
    goal: '新功能方案设计与验证', playbookName: 'AI 产品开发', mainModel: 'deepseek-chat · low',
    agents: [
      { name: 'researcher', role: '需求调研', model: 'deepseek-chat · low', status: 'done', task: '调研用户需求与现有方案' },
      { name: 'designer', role: '方案设计', model: 'deepseek-reasoner · high', status: 'running', task: '设计功能流程与交互原型' },
      { name: 'engineer', role: '可行性评估', model: 'deepseek-reasoner · high', status: 'running', task: '评估实现成本与风险' },
      { name: 'validator', role: '验证计划', model: 'deepseek-chat · medium', status: 'idle', task: '等待方案与评估结果' }
    ],
    tasks: [
      { id: 'N1', title: '调研用户需求与现有方案', status: 'done', owner: 'researcher', model: 'deepseek-chat · low', dep: '—', scope: '调研纪要' },
      { id: 'N2', title: '设计功能流程与交互原型', status: 'running', owner: 'designer', model: 'deepseek-reasoner · high', dep: 'N1', scope: '原型说明' },
      { id: 'N3', title: '评估实现成本与风险', status: 'running', owner: 'engineer', model: 'deepseek-reasoner · high', dep: 'N1', scope: '评估清单' },
      { id: 'N4', title: '制定验收标准与试点计划', status: 'pending', owner: 'validator', model: 'deepseek-chat · medium', dep: 'N2, N3', scope: '验收与试点方案' }
    ],
    logs: [
      { time: '10:16:10', kind: 'system', text: '主 Agent 拆解目标为 4 项任务，决定先调研再设计与评估并行。' },
      { time: '10:17:32', kind: 'system', text: 'researcher 完成 N1：整理 12 条用户需求与 4 个现有方案。' },
      { time: '10:18:45', kind: 'system', text: 'designer 正在输出功能流程，engineer 同步评估实现成本。' },
      { time: '10:19:20', kind: 'user', text: '用户提醒：优先保证核心流程可落地。' }
    ]
  },
  {
    id: 'conv-pr-triage', sessionId: 'sess-2d6c8e14', workspaceId: 'ws-review', workspaceName: '代码审查工作区',
    goal: '并行编队与 PR 讨论修复功能故障排查', playbookName: '软件开发',
    // mainModel 故意缺省：覆盖 gvMainOf 无 run.mainAgent.model / run.model 时回退 '—' 的路径
    agents: [
      { name: 'log-investigator', role: '日志排查', model: 'deepseek-chat · medium', status: 'done', task: '复现并定位功能故障现象' },
      { name: 'ui-diagnoser', role: '界面诊断', model: 'deepseek-reasoner · high', status: 'running', task: '梳理 PR 讨论中的修复建议与风险' },
      { name: 'fix-implementer', role: '修复实现', model: 'deepseek-reasoner · high', status: 'running', task: '实现最小修复并补充验证' },
      { name: 'qa-verifier', role: '回归验证', model: 'deepseek-chat · medium', status: 'idle', task: '等待修复完成后回归验证' }
    ],
    tasks: [
      { id: 'D1', title: '复现并定位功能故障现象', status: 'done', owner: 'log-investigator', model: 'deepseek-chat · medium', dep: '—', scope: '排查记录' },
      { id: 'D2', title: '梳理 PR 讨论中的修复建议与风险', status: 'running', owner: 'ui-diagnoser', model: 'deepseek-reasoner · high', dep: 'D1', scope: '诊断结论' },
      { id: 'D3', title: '实现最小修复并补充验证', status: 'running', owner: 'fix-implementer', model: 'deepseek-reasoner · high', dep: 'D2', scope: '修复改动' },
      { id: 'D4', title: '回归验证修复并整理结论', status: 'pending', owner: 'qa-verifier', model: 'deepseek-chat · medium', dep: 'D3', scope: '验证记录' }
    ],
    logs: [
      { time: '10:20:05', kind: 'system', text: '主 Agent 拆解目标为 4 项任务，先排查日志再定位界面故障。' },
      { time: '10:21:18', kind: 'system', text: 'log-investigator 完成 D1：已定位到异常分支并整理复现步骤。' },
      { time: '10:22:40', kind: 'user', text: '用户补充：参考 PR 讨论中提到的修复思路，优先验证边界情况。' },
      { time: '10:23:12', kind: 'system', text: 'ui-diagnoser 与 fix-implementer 正在并行处理诊断与修复。' }
    ]
  }
]

function buildGlobalView () {
  const runs = CONVERSATIONS.map((c) => ({
    id: c.id, sessionId: c.sessionId, workspaceId: c.workspaceId, workspaceName: c.workspaceName,
    goal: c.goal, status: 'running', playbookName: c.playbookName,
    // 3c58e7d 后 gvMainOf 不再回退 policy.modelTiers，主代理模型需由 run.mainAgent.model / run.model 提供；
    // 按会话派生不同模型值，conv-pr-triage 故意缺省以覆盖 gvMainOf 输出 '—' 的回退路径
    mainAgent: c.mainModel ? { name: 'lead', role: '主代理', model: c.mainModel } : { name: 'lead', role: '主代理' },
    createdAt: '2027-01-02T10:00:00', updatedAt: '2027-01-02T10:15:00',
    agents: c.agents, tasks: c.tasks, logs: c.logs
  }))
  const withMeta = (c, item) => Object.assign({}, item, {
    runId: c.id, sessionId: c.sessionId, goal: c.goal, workspaceId: c.workspaceId, workspaceName: c.workspaceName
  })
  const tasks = CONVERSATIONS.flatMap((c) => c.tasks.map((t) => withMeta(c, t)))
  const agents = CONVERSATIONS.flatMap((c) => c.agents.map((a) => withMeta(c, a)))
  const logs = CONVERSATIONS.flatMap((c) => c.logs.map((l) => withMeta(c, l)))
  const workspaces = [
    { id: 'ws-default', name: '默认工作区', runCount: 2 },
    { id: 'ws-team', name: '我的团队工作区', runCount: 1 },
    { id: 'ws-review', name: '代码审查工作区', runCount: 1 }
  ]
  return {
    runs, tasks, agents, logs, workspaces,
    counts: { runs: 4, tasks: 16, agents: 16, runningAgents: 8, workspaces: 3 }
  }
}

function makeState (extra) {
  return Object.assign({
    updatedAt: 'rev-1',
    currentRunId: null,
    runs: [],
    playbooks: [],
    constitution: [],
    policy: POLICY,
    globalView: buildGlobalView()
  }, extra || {})
}

function createGlobalHarness (options) {
  const opts = options || {}
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const consoleErrors = []
  const calls = []
  const hooks = []
  let hookIdx = 0
  let pendingEffects = []
  let scheduled = false
  let currentTree = null
  let Panel = null
  let renderError = null
  const state = opts.state

  const browserFetch = async (url, init) => {
    const method = (init && init.method) || 'GET'
    calls.push({ url, method })
    if (method === 'GET' && String(url).startsWith('/plugins/my-teams/state')) {
      return { ok: true, status: 200, json: async () => state }
    }
    if (method === 'POST' && url === '/plugins/my-teams/team') {
      return { ok: true, status: 200, json: async () => ({ ok: true, message: 'ok' }) }
    }
    throw new Error('unexpected fetch: ' + method + ' ' + url)
  }
  const React = {
    createElement (type, props, ...children) {
      return { type, props: Object.assign({}, props || {}, { children: children.length <= 1 ? children[0] : children }) }
    },
    useState (init) {
      const i = hookIdx++
      if (!(i in hooks)) hooks[i] = typeof init === 'function' ? init() : init
      const set = (v) => {
        const next = typeof v === 'function' ? v(hooks[i]) : v
        if (!Object.is(next, hooks[i])) { hooks[i] = next; schedule() }
      }
      return [hooks[i], set]
    },
    useEffect (fn, deps) {
      const i = hookIdx++
      const prev = hooks[i]
      const changed = !prev || !deps || !prev.deps || deps.length !== prev.deps.length || deps.some((d, k) => !Object.is(d, prev.deps[k]))
      if (!changed) return
      if (prev && typeof prev.cleanup === 'function') prev.cleanup()
      hooks[i] = { deps: deps || null, cleanup: prev ? prev.cleanup : undefined }
      pendingEffects.push(() => {
        const cleanup = fn()
        hooks[i] = { deps: deps || null, cleanup }
      })
    },
    useRef (init) {
      const i = hookIdx++
      if (!(i in hooks)) hooks[i] = { current: init }
      return hooks[i]
    }
  }
  function schedule () {
    if (scheduled) return
    scheduled = true
    Promise.resolve().then(() => {
      scheduled = false
      try { render() } catch (e) { renderError = e }
    })
  }
  function render () {
    hookIdx = 0
    pendingEffects = []
    const panelProps = { t: (k) => k, backToConversation: () => {} }
    if (typeof opts.useSessions === 'function') panelProps.useSessions = opts.useSessions
    currentTree = Panel(panelProps)
    const effects = pendingEffects
    pendingEffects = []
    for (const run of effects) run()
  }
  let moduleDef = null
  const fakeWindow = { confirm: () => true, __ModuleLoader__: { load (m) { moduleDef = m } } }
  const fakeDocument = {
    head: { appendChild () {} },
    getElementById: () => null,
    createElement: () => ({}),
    querySelector: () => null,
    addEventListener () {},
    removeEventListener () {}
  }
  const fakeConsole = {
    error: (...a) => consoleErrors.push(a.map(String).join(' ')),
    warn: () => {},
    log: () => {}
  }
  new Function('window', 'document', 'navigator', 'fetch', 'setInterval', 'clearInterval', 'setTimeout', 'console', source)(
    fakeWindow, fakeDocument, {}, browserFetch, () => 0, () => {}, () => 0, fakeConsole
  )
  const mod = moduleDef.factory((name) => {
    if (name === 'react') return React
    throw new Error('unexpected require: ' + name)
  })
  const ctx = {
    effect (fn) { return fn() },
    locale: { register () {}, bind () { return (k) => k } },
    get () { return undefined },
    slots: {
      inject (name, cb) { if (typeof cb === 'function') cb() },
      register (def, comp) { if (def && def.name === 'main') Panel = comp; return () => {} }
    }
  }
  mod.apply(ctx)
  if (!Panel) throw new Error('client Panel was not registered')
  render()

  const walk = (node, fn) => {
    if (node == null || typeof node === 'boolean') return
    if (Array.isArray(node)) { node.forEach((n) => walk(n, fn)); return }
    if (typeof node !== 'object') return
    if (typeof node.type === 'function') { walk(node.type(node.props), fn); return }
    fn(node)
    if (node.props) walk(node.props.children, fn)
  }
  const textOf = (node) => {
    if (node == null || typeof node === 'boolean') return ''
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(textOf).join('')
    if (typeof node.type === 'function') return textOf(node.type(node.props))
    return node.props ? textOf(node.props.children) : ''
  }
  const findAll = (pred, root) => {
    const out = []
    walk(root || currentTree, (n) => { if (pred(n)) out.push(n) })
    return out
  }
  const findByClass = (cls, root) => findAll((n) => {
    const c = n.props && n.props.className
    return typeof c === 'string' && c.split(/\s+/).includes(cls)
  }, root)
  const findAllByRole = (role, root) => findAll((n) => n.props && n.props['data-role'] === role, root)
  const findByRole = (role, root) => findAllByRole(role, root)[0] || null
  const findById = (id, root) => findAll((n) => n.props && n.props.id === id, root)[0] || null
  const buttonByText = (text, root) => findAll((n) => n.type === 'button' && textOf(n).trim() === text, root)[0] || null
  const tabByText = (text) => findAll((n) => n.type === 'button' && textOf(n).trim() === text)[0] || null
  const flush = async (rounds) => {
    for (let i = 0; i < (rounds || 4); i++) {
      await new Promise((resolve) => setTimeout(resolve, 25))
      if (renderError) throw renderError
    }
  }
  const click = (node) => {
    if (!node) throw new Error('click target not found')
    if (node.props && node.props.disabled) return undefined
    return node.props.onClick({ stopPropagation () {}, preventDefault () {} })
  }
  const selectValue = async (node, value) => {
    if (!node) throw new Error('select target not found')
    node.props.onChange({ target: { value }, stopPropagation () {}, preventDefault () {} })
    await flush(1)
  }
  const switchTab = async (label) => {
    const btn = tabByText(label)
    assert.ok(btn, '应存在功能标签：' + label)
    click(btn)
    await flush(1)
  }
  const cards = () => findAllByRole('global-conversation-card')
  const cardTitles = () => cards().map((c) => textOf(findByClass('mtp-gv-title', c)))
  const taskRows = () => findAllByRole('global-task-row')
  const logRows = () => findAllByRole('global-log-row')
  return {
    state,
    calls,
    consoleErrors,
    flush,
    textOf,
    findAll,
    findByClass,
    findByRole,
    findAllByRole,
    findById,
    buttonByText,
    tabByText,
    click,
    selectValue,
    switchTab,
    cards,
    cardTitles,
    taskRows,
    logRows
  }
}

test('GV-01: 默认全局视图展示跨工作区 4 个运行中对话卡片（主/子 Agent、状态、进度、最近日志、工作区 pill），无单对话模式切换', async () => {
  const h = createGlobalHarness({ state: makeState() })
  await h.flush(3)

  const bar = h.findByRole('global-bar')
  assert.ok(bar, '应渲染顶栏全局控制条')
  const barText = h.textOf(bar)
  assert.ok(barText.includes('对话任务全局看板'))
  assert.ok(barText.includes('星阵面向所有工作区的对话'))
  assert.equal(h.findAll((n) => n.props && n.props['data-global-mode']).length, 0, '不应存在模式切换控件')
  assert.ok(!barText.includes('单对话视图') && !h.textOf(bar).includes('单对话视图'))
  assert.equal(h.findById('mt3-global-workspace').type, 'select')
  assert.equal(h.findById('mt3-global-run').type, 'select')
  assert.equal(h.textOf(h.findByRole('global-counts')), '全部工作区 · 3 个工作区 · 4 个对话 · 16 项任务 · 16 名子 Agent')

  const wsOptions = h.findAll((n) => n.type === 'option', h.findById('mt3-global-workspace')).map((n) => h.textOf(n))
  assert.deepEqual(wsOptions, [
    '全部工作区（3 个工作区 · 4 个运行中对话）',
    '默认工作区（2 个运行中对话）',
    '我的团队工作区（1 个运行中对话）',
    '代码审查工作区（1 个运行中对话）'
  ])
  const runOptions = h.findAll((n) => n.type === 'option', h.findById('mt3-global-run')).map((n) => h.textOf(n))
  assert.equal(runOptions.length, 5)
  assert.ok(runOptions[0].includes('全部对话（4 个运行中）'))
  assert.ok(runOptions.some((x) => x.includes('[默认工作区] 客户反馈分类与汇总') && x.includes('运行中 2 个子 Agent')))
  assert.ok(runOptions.some((x) => x.includes('[代码审查工作区] 并行编队与 PR 讨论修复功能故障排查') && x.includes('运行中 2 个子 Agent')))

  const cards = h.cards()
  assert.equal(cards.length, 4, '默认应展示 4 个运行中对话卡片')
  const titles = h.cardTitles()
  for (const t of ['客户反馈分类与汇总', '季度数据报表生成', '新功能方案设计与验证', '并行编队与 PR 讨论修复功能故障排查']) {
    assert.ok(titles.some((x) => x.includes(t)), '缺少对话卡片：' + t + '，实际：' + titles.join(' / '))
  }
  assert.equal(cards.filter((c) => h.textOf(h.findByRole('global-ws-tag', c)).includes('默认工作区')).length, 2)
  assert.equal(cards.filter((c) => h.textOf(h.findByRole('global-ws-tag', c)).includes('我的团队工作区')).length, 1)
  assert.equal(cards.filter((c) => h.textOf(h.findByRole('global-ws-tag', c)).includes('代码审查工作区')).length, 1)

  const expectedMainModels = [
    ['客户反馈分类与汇总', 'deepseek-reasoner · high'],
    ['季度数据报表生成', 'deepseek-chat · medium'],
    ['新功能方案设计与验证', 'deepseek-chat · low'],
    ['并行编队与 PR 讨论修复功能故障排查', '—']
  ]
  const mainModelOf = (head, playbookName) => {
    const name = '主代理 lead'
    const status = '运行中·正在调用工具'
    const start = head.indexOf(name)
    const end = head.indexOf(status, start + name.length)
    assert.ok(start >= 0 && end > start, '主代理头部结构异常：' + head)
    // 头部结构：主代理 lead · <模型> · <方法论名> · 会话 <sessionId…截断>；
    // 按方法论名边界截断，避免段内方法论名/会话截断符「…」干扰剥离（9b9fa8b 回归根因）
    const pb = head.indexOf(' · ' + playbookName, start + name.length)
    assert.ok(pb >= 0 && pb < end, '主代理头部缺少方法论名「' + playbookName + '」：' + head)
    return head.slice(start + name.length, pb).replace(/^[\s·•|:：,，-]+|[\s·•|:：,，-]+$/g, '')
  }
  for (const c of cards) {
    const title = h.textOf(h.findByClass('mtp-gv-title', c))
    const entry = expectedMainModels.find(([goal]) => title.includes(goal))
    assert.ok(entry, '无法识别对话卡片：' + title.slice(0, 60))
    const conv = CONVERSATIONS.find((x) => title.includes(x.goal))
    assert.ok(conv, '无法定位夹具会话：' + title.slice(0, 60))
    const head = h.textOf(h.findByClass('mtp-gv-card-head', c))
    assert.ok(head.includes('主代理 lead'), '主代理名称缺失：' + head)
    assert.equal(mainModelOf(head, conv.playbookName), entry[1], '主代理模型应为「' + entry[1] + '」，实际：' + head)
    assert.ok(head.includes('运行中·正在调用工具'), '主代理状态缺失：' + head)
    const agents = h.findAllByRole('global-agent', c)
    assert.equal(agents.length, 4, '每张卡片应有 4 名子 Agent')
    const statuses = agents.map((a) => h.textOf(h.findByClass('mtp-gv-pill', a)))
    assert.ok(statuses.some((s) => s.includes('运行中')))
    assert.ok(statuses.some((s) => s.includes('空闲')))
    assert.ok(statuses.some((s) => s.includes('已完成')))
    assert.ok(agents.every((a) => h.textOf(h.findByClass('mtp-gv-agent-name', a)) && h.textOf(h.findByClass('mtp-gv-agent-role', a)) && h.textOf(h.findByClass('mtp-gv-agent-model', a)) && h.textOf(h.findByClass('mtp-gv-agent-task', a))))
    assert.ok(h.textOf(h.findByClass('mtp-gv-lastlog', c)).includes('最近日志'))
    assert.ok(h.textOf(h.findByClass('mtp-gv-badge', c)).includes('4 项任务'))
    assert.ok(h.findByClass('mtp-gv-progress', c))
  }
  const prCard = cards.find((c) => h.textOf(c).includes('PR 讨论修复功能故障排查'))
  assert.ok(prCard, '应存在 PR 相关对话卡片')
  for (const name of ['ui-diagnoser', 'log-investigator', 'fix-implementer', 'qa-verifier']) {
    assert.ok(h.findAllByRole('global-agent', prCard).some((a) => h.textOf(a).includes(name)), 'PR 对话缺少子 Agent：' + name)
  }
  assert.equal(h.findByRole('global-detail'), null, '未聚焦时不应显示详情区')
  assert.equal(h.findByClass('mtp-legacy-live').length, 1, 'globalView 存在时旧单运行演示区应隐藏保留（不参与可见界面）')
  assert.equal(h.findByClass('mtp-legacy-live')[0].props.style.display, 'none')
  assert.deepEqual(h.consoleErrors, [])
})

test('GV-02: 工作区筛选联动实时编队卡片、任务板、决策日志与计数；切换工作区自动重置对话筛选', async () => {
  const h = createGlobalHarness({ state: makeState() })
  await h.flush(3)
  const wsSel = () => h.findById('mt3-global-workspace')
  const runSel = () => h.findById('mt3-global-run')

  await h.selectValue(wsSel(), 'ws-review')
  assert.equal(h.cards().length, 1)
  assert.ok(h.cardTitles()[0].includes('PR 讨论修复功能故障排查'))
  assert.equal(h.textOf(h.findByRole('global-counts')), '工作区 代码审查工作区 · 1 个工作区 · 1 个对话 · 4 项任务 · 4 名子 Agent')
  assert.equal(h.findAll((n) => n.type === 'option', runSel()).length, 2)
  assert.ok(h.findAll((n) => n.type === 'option', runSel()).map((n) => h.textOf(n)).some((x) => x.includes('并行编队与 PR 讨论修复功能故障排查')))

  await h.switchTab('任务板')
  let table = h.findByRole('global-tasks')
  assert.ok(table)
  let heads = h.findAll((n) => n.type === 'th', table).map((n) => h.textOf(n))
  assert.deepEqual(heads, ['所属对话', '任务', '状态', '负责人', '使用模型', '依赖 / 写范围'])
  assert.equal(h.taskRows().length, 4)
  for (const r of h.taskRows()) {
    assert.equal(r.props['data-run-id'], 'conv-pr-triage')
    const tds = h.findAll((n) => n.type === 'td', r)
    assert.equal(tds.length, 6)
    const convCell = h.textOf(tds[0])
    assert.ok(convCell.includes('▤ 代码审查工作区'))
    assert.ok(convCell.includes('并行编队与 PR') && convCell.includes('…'))
    assert.ok(convCell.includes('sess-2d6c8e1…') || convCell.includes('sess-2d6c8e14'))
  }
  let logs = h.logRows()
  assert.equal(logs.length, 4)
  for (const l of logs) {
    assert.equal(l.props['data-run-id'], 'conv-pr-triage')
    const meta = h.findByClass('mtp-gv-log-meta', l)
    assert.ok(meta)
    assert.equal(h.textOf(h.findByClass('mtp-gv-ws', meta)), '▤ 代码审查')
    assert.ok(h.textOf(h.findByClass('mtp-gv-conv', meta)).includes('并行编队与 PR 讨论修复功能故障排查'))
  }

  await h.switchTab('实时编队')
  await h.selectValue(wsSel(), 'ws-default')
  assert.equal(h.cards().length, 2)
  assert.equal(h.logRows().length, 8)
  assert.equal(h.textOf(h.findByRole('global-counts')), '工作区 默认工作区 · 1 个工作区 · 2 个对话 · 8 项任务 · 8 名子 Agent')
  assert.equal(h.findAll((n) => n.type === 'option', runSel()).length, 3)
  await h.switchTab('任务板')
  assert.equal(h.taskRows().length, 8)
  await h.switchTab('实时编队')

  // 先选默认工作区的某个对话，再切工作区 → 对话筛选应自动重置为 all
  await h.selectValue(runSel(), 'conv-feedback')
  assert.equal(h.cards().length, 1)
  assert.equal(h.logRows().length, 4)
  await h.switchTab('任务板')
  assert.equal(h.taskRows().length, 4)
  await h.selectValue(wsSel(), 'ws-team')
  assert.equal(runSel().props.value, 'all')
  await h.switchTab('实时编队')
  assert.equal(h.cards().length, 1)
  assert.ok(h.cardTitles()[0].includes('新功能方案设计与验证'))
  assert.equal(h.logRows().length, 4)
  assert.equal(h.textOf(h.findByRole('global-counts')), '工作区 我的团队工作区 · 1 个工作区 · 1 个对话 · 4 项任务 · 4 名子 Agent')
  await h.switchTab('任务板')
  assert.equal(h.taskRows().length, 4)
  assert.ok(h.taskRows().every((r) => r.props['data-run-id'] === 'conv-feature'))
  assert.deepEqual(h.consoleErrors, [])
})

test('GV-03: 对话筛选 / 卡片点击与聚焦按钮聚焦 / 聚焦详情区 / 两种重置按钮联动', async () => {
  const h = createGlobalHarness({ state: makeState() })
  await h.flush(3)
  const runSel = () => h.findById('mt3-global-run')
  const wsSel = () => h.findById('mt3-global-workspace')

  await h.selectValue(runSel(), 'conv-report')
  assert.equal(h.cards().length, 1)
  assert.ok(h.cardTitles()[0].includes('季度数据报表生成'))
  const detail = h.findByRole('global-detail')
  assert.ok(detail, '聚焦后应显示详情区')
  assert.equal(detail.props['data-run-id'], 'conv-report')
  const detailText = h.textOf(detail)
  assert.ok(detailText.includes('聚焦对话详情 · 季度数据报表生成'))
  assert.ok(detailText.includes('主代理'))
  assert.ok(detailText.includes('任务（4 项）'))
  assert.ok(detailText.includes('子 Agent（4 名）'))
  assert.ok(detailText.includes('最近日志（4 条）'))
  assert.equal(h.findAllByRole('global-detail').length, 1)
  assert.equal(h.findAll((n) => n.type === 'li', detail).length, 4)
  assert.equal(h.findByRole('global-run-reset', detail).props['data-role'], 'global-run-reset')
  assert.ok(h.findByRole('global-all-reset', detail))
  assert.equal(h.logRows().length, 4)
  assert.ok(h.logRows().every((l) => l.props['data-run-id'] === 'conv-report'))
  assert.ok(h.logRows().every((l) => h.textOf(h.findByClass('mtp-gv-conv', l)).includes('季度数据报表生成')))

  await h.switchTab('任务板')
  assert.equal(h.taskRows().length, 4)
  assert.ok(h.taskRows().every((r) => r.props['data-run-id'] === 'conv-report'))
  await h.switchTab('实时编队')

  // 查看全部工作区重置
  h.click(h.findByRole('global-all-reset'))
  await h.flush(1)
  assert.equal(wsSel().props.value, 'all')
  assert.equal(runSel().props.value, 'all')
  assert.equal(h.cards().length, 4)
  assert.equal(h.findByRole('global-detail'), null)
  assert.equal(h.logRows().length, 16)
  await h.switchTab('任务板')
  assert.equal(h.taskRows().length, 16)
  await h.switchTab('实时编队')

  // 点击卡片聚焦
  const featureCard = h.cards().find((c) => h.textOf(c).includes('新功能方案设计与验证'))
  assert.ok(featureCard)
  h.click(featureCard)
  await h.flush(1)
  assert.equal(runSel().props.value, 'conv-feature')
  assert.equal(h.cards().length, 1)
  assert.equal(h.logRows().length, 4)
  assert.ok(h.logRows().every((l) => l.props['data-run-id'] === 'conv-feature'))
  assert.equal(h.findByRole('global-detail').props['data-run-id'], 'conv-feature')
  assert.ok(h.textOf(h.findByRole('global-detail')).includes('聚焦对话详情 · 新功能方案设计与验证'))
  assert.ok(h.findByClass('mtp-gv-card')[0].props.className.includes('focused'))
  assert.equal(h.textOf(h.findByRole('global-focus')), '已聚焦')
  await h.switchTab('任务板')
  assert.equal(h.taskRows().length, 4)
  assert.ok(h.taskRows().every((r) => r.props['data-run-id'] === 'conv-feature'))
  await h.switchTab('实时编队')

  // 聚焦按钮（从全部重置后点击某卡片的「聚焦此对话」）
  h.click(h.findByRole('global-all-reset'))
  await h.flush(1)
  assert.equal(h.cards().length, 4)
  const reportCard = h.cards().find((c) => h.textOf(c).includes('季度数据报表生成'))
  const reportFocusBtn = h.findAllByRole('global-focus', reportCard)[0]
  assert.ok(reportFocusBtn)
  h.click(reportFocusBtn)
  await h.flush(1)
  assert.equal(runSel().props.value, 'conv-report')
  assert.equal(h.cards().length, 1)
  assert.equal(h.findByRole('global-detail').props['data-run-id'], 'conv-report')

  // 工作区 + 对话组合筛选 → 仅重置对话保留工作区 → 全部重置
  await h.selectValue(wsSel(), 'ws-default')
  await h.selectValue(runSel(), 'conv-feedback')
  assert.equal(h.cards().length, 1)
  assert.equal(h.logRows().length, 4)
  assert.ok(h.logRows().every((l) => l.props['data-run-id'] === 'conv-feedback'))
  assert.equal(h.findByRole('global-detail').props['data-run-id'], 'conv-feedback')
  await h.switchTab('任务板')
  assert.equal(h.taskRows().length, 4)
  assert.ok(h.taskRows().every((r) => r.props['data-run-id'] === 'conv-feedback'))
  await h.switchTab('实时编队')

  h.click(h.findByRole('global-run-reset', h.findByRole('global-detail')))
  await h.flush(1)
  assert.equal(wsSel().props.value, 'ws-default')
  assert.equal(runSel().props.value, 'all')
  assert.equal(h.cards().length, 2)
  assert.equal(h.logRows().length, 8)
  assert.equal(h.findByRole('global-detail'), null)
  assert.ok(h.findByRole('global-all-reset'), '仅工作区筛选时也应提供查看全部工作区按钮')
  await h.switchTab('任务板')
  assert.equal(h.taskRows().length, 8)
  await h.switchTab('实时编队')
  h.click(h.findByRole('global-all-reset'))
  await h.flush(1)
  assert.equal(wsSel().props.value, 'all')
  assert.equal(runSel().props.value, 'all')
  assert.equal(h.cards().length, 4)
  assert.equal(h.logRows().length, 16)
  await h.switchTab('任务板')
  assert.equal(h.taskRows().length, 16)
  assert.deepEqual(h.consoleErrors, [])
})

test('GV-04: 任务板 6 列「所属对话」跨对话汇总；日志单行工作区短胶囊 + 对话胶囊；空 globalView 显示空态', async () => {
  const h = createGlobalHarness({ state: makeState() })
  await h.flush(3)
  await h.switchTab('任务板')
  const table = h.findByRole('global-tasks')
  assert.ok(table)
  const heads = h.findAll((n) => n.type === 'th', table).map((n) => h.textOf(n))
  assert.deepEqual(heads, ['所属对话', '任务', '状态', '负责人', '使用模型', '依赖 / 写范围'])
  assert.equal(h.taskRows().length, 16)
  const taskText = h.textOf(h.findByRole('global-tasks'))
  for (const t of ['采集客服会话与工单反馈', '核对季度数据口径与来源', '调研用户需求与现有方案', '梳理 PR 讨论中的修复建议与风险', '回归验证修复并整理结论']) {
    assert.ok(taskText.includes(t), '任务板缺少跨对话任务：' + t)
  }
  for (const r of h.taskRows()) {
    const tds = h.findAll((n) => n.type === 'td', r)
    assert.equal(tds.length, 6)
    const convText = h.textOf(tds[0])
    assert.ok(convText.includes('▤ '), '所属对话列应带工作区前缀')
    assert.ok(convText.includes('默认工作区') || convText.includes('我的团队工作区') || convText.includes('代码审查工作区'))
    assert.ok(convText.includes('sess-'))
  }
  assert.ok(h.taskRows().some((r) => h.textOf(r).includes('▤ 代码审查工作区') && h.textOf(r).includes('并行编队与 PR') && h.textOf(r).includes('…')))

  await h.switchTab('实时编队')
  const logs = h.logRows()
  assert.equal(logs.length, 16)
  for (const l of logs) {
    const meta = h.findByClass('mtp-gv-log-meta', l)
    assert.ok(meta, '每条日志应带单行 meta 容器')
    const spans = h.findAll((n) => n.type === 'span', meta)
    assert.equal(spans.length, 2)
    const ws = h.textOf(spans[0])
    assert.ok(['▤ 默认', '▤ 我的团队', '▤ 代码审查'].includes(ws), '工作区标签应为短胶囊：' + ws)
    assert.ok(h.textOf(spans[1]).length > 0)
    const kids = Array.isArray(l.props.children) ? l.props.children : []
    assert.ok(kids[0] && kids[0].props && kids[0].props.className === 'mtp-gv-log-meta', 'meta 应在正文上方')
    assert.ok(kids[1] && kids[1].type === 'time')
    assert.ok(kids[2] && kids[2].props && kids[2].props.className === 'txt')
  }
  assert.ok(['▤ 默认', '▤ 我的团队', '▤ 代码审查'].every((x) => h.findAllByRole('global-log-row').some((l) => h.textOf(h.findByClass('mtp-gv-ws', l)) === x)))
  assert.ok(h.textOf(h.findByClass('mtp-timeline')[0]).includes('参考 PR 讨论中提到的修复思路'))

  // globalView 存在但为空：全局空态（不是旧单运行空态）
  const emptyState = makeState({ globalView: { runs: [], tasks: [], agents: [], logs: [], workspaces: [], counts: { runs: 0, tasks: 0, agents: 0, runningAgents: 0, workspaces: 0 } } })
  const empty = createGlobalHarness({ state: emptyState })
  await empty.flush(3)
  assert.equal(empty.cards().length, 0)
  assert.ok(empty.textOf(empty.findByRole('global-cards')).includes('暂无运行中的对话任务。'))
  assert.equal(empty.textOf(empty.findByRole('global-counts')), '全部工作区 · 0 个工作区 · 0 个对话 · 0 项任务 · 0 名子 Agent')
  assert.ok(empty.textOf(empty.findByClass('mtp-timeline')[0]).includes('暂无决策日志。当前筛选条件下没有运行中对话的决策日志。'))
  await empty.switchTab('任务板')
  assert.equal(empty.taskRows().length, 0)
  assert.equal(empty.findByRole('global-tasks'), null)
  assert.ok(empty.findAll((n) => n.props && n.props.className === 'mtp-note').some((n) => empty.textOf(n) === '暂无任务。当前筛选条件下没有共享任务。'))
  assert.deepEqual(h.consoleErrors, [])
  assert.deepEqual(empty.consoleErrors, [])
})

test('GV-05: data.globalView 缺失时安全回退既有 logList/taskList/旧 live 行为（不显示全局条与全局卡片）', async () => {
  const legacyState = {
    updatedAt: 'rev-1',
    currentRunId: 'run-old',
    runs: [{
      id: 'run-old', status: 'running', goal: '旧会话运行目标', decision: '旧会话决策',
      agents: [{ name: 'legacy-worker', role: 'coder', status: 'running', task: '旧会话任务执行', model: 'm-old', effort: 'high', tokens: '1.2k' }],
      tasks: [{ id: 'T1', title: '旧会话任务', status: 'running', owner: 'legacy-worker', model: 'm-old', dep: '—', scope: 'legacy.js' }],
      logs: [{ time: '10:00:00', kind: 'system', text: '旧会话日志：主 Agent 动作' }]
    }],
    playbooks: [], constitution: [], policy: POLICY
  }
  const h = createGlobalHarness({ state: legacyState })
  await h.flush(3)
  assert.equal(h.findByRole('global-bar'), null, '无 globalView 不应渲染全局控制条')
  assert.equal(h.cards().length, 0, '无 globalView 不应渲染全局对话卡片')
  assert.equal(h.findByClass('mtp-legacy-live').length, 0, '无 globalView 时旧 live 直接渲染（无需隐藏容器）')
  assert.ok(h.findByClass('mtp-goal').length === 1 && h.textOf(h.findByClass('mtp-goal')[0]).includes('旧会话运行目标'))
  assert.equal(h.findByClass('mtp-agent').length, 1)
  assert.ok(h.textOf(h.findByClass('mtp-agent')[0]).includes('legacy-worker'))
  const logs = h.findByClass('mtp-log')
  assert.equal(logs.length, 1)
  assert.ok(h.textOf(logs[0]).includes('旧会话日志：主 Agent 动作'))
  assert.equal(h.findByClass('mtp-gv-log-meta').length, 0)
  await h.switchTab('任务板')
  const tables = h.findByClass('mtp-table')
  assert.equal(tables.length, 1)
  const heads = h.findAll((n) => n.type === 'th', tables[0]).map((n) => h.textOf(n))
  assert.deepEqual(heads, ['任务', '状态', '负责人', '使用模型', '依赖 / 写范围'])
  assert.equal(h.taskRows().length, 0, '旧任务行不应带 global-task-row 标记')
  assert.ok(h.textOf(tables[0]).includes('旧会话任务'))
  assert.ok(h.textOf(tables[0]).includes('legacy-worker'))

  // 旧空任务态文案保持（TASKS-02 兼容）
  const oldEmpty = {
    updatedAt: 'rev-1', currentRunId: 'run-empty', runs: [{ id: 'run-empty', status: 'running', goal: '空任务运行', decision: '', agents: [], tasks: [], logs: [] }],
    playbooks: [], constitution: [], policy: POLICY
  }
  const e = createGlobalHarness({ state: oldEmpty })
  await e.flush(3)
  await e.switchTab('任务板')
  assert.equal(e.findByClass('mtp-table').length, 0)
  assert.ok(e.findAll((n) => n.props && n.props.className === 'mtp-note').some((n) => e.textOf(n).includes('暂无任务。启动团队运行后')))
  assert.ok(e.textOf(e.findByClass('mtp-timeline')[0]).includes('暂无决策日志。启动团队运行或播放演示后'))
  assert.deepEqual(h.consoleErrors, [])
  assert.deepEqual(e.consoleErrors, [])
})

test('GV-06: 对话标题/工作区/日志/任务内容均以纯文本渲染，HTML 注入不产生节点或脚本执行', async () => {
  const state = makeState()
  state.globalView.runs[0].goal = '<img src=x onerror=window.__xssGoal=1>'
  state.globalView.runs[0].workspaceName = '<script>window.__xssWs=1</script>'
  state.globalView.tasks[0].title = '<img src=x onerror=window.__xssTask=1>'
  state.globalView.tasks[0].goal = '<img src=x onerror=window.__xssTaskGoal=1>'
  state.globalView.logs[0].text = '<img src=x onerror=window.__xssLog=1>'
  state.globalView.logs[0].goal = '<img src=x onerror=window.__xssLogGoal=1>'
  state.globalView.agents[0].task = '<img src=x onerror=window.__xssAgent=1>'
  // 同步 run 内嵌套副本
  state.globalView.runs[0].agents[0].task = '<img src=x onerror=window.__xssAgent=1>'
  state.globalView.runs[0].logs[0].text = '<img src=x onerror=window.__xssLog=1>'
  state.globalView.runs[0].tasks[0].title = '<img src=x onerror=window.__xssTask=1>'
  const h = createGlobalHarness({ state })
  await h.flush(3)
  assert.equal(h.findAll((n) => n.type === 'img').length, 0, '全局实时编队不应产生注入 img 节点')
  assert.ok(h.textOf(h.findByRole('global-live')).includes('<img src=x onerror=window.__xssGoal=1>'))
  assert.ok(h.textOf(h.findByRole('global-live')).includes('<script>window.__xssWs=1</script>'))
  await h.switchTab('任务板')
  assert.equal(h.findAll((n) => n.type === 'img').length, 0, '全局任务板不应产生注入 img 节点')
  assert.ok(h.textOf(h.findByRole('global-tasks')).includes('<img src=x onerror=window.__xssTask=1>'))
  await h.switchTab('实时编队')
  assert.equal(h.findAll((n) => n.type === 'img').length, 0, '全局日志不应产生注入 img 节点')
  assert.ok(h.textOf(h.findByClass('mtp-timeline')[0]).includes('<img src=x onerror=window.__xssLog=1>'))
  assert.equal(h.findAllByRole('global-log-row')[0].props.children[0].props.children[1].props.children, '<img src=x onerror=window.__xssLogGoal=1>')
  assert.deepEqual(h.consoleErrors, [])
})
