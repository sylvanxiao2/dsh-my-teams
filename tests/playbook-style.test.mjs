import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

/**
 * 方法论库卡片化视觉/结构回归：
 * 复用 tests/constitution-ui.test.mjs 的内存 React Hook 宿主，直接驱动 client.js 面板，
 * 不读写真实 ~/.dsh/my-teams.json，不依赖 jsdom。
 */

const POLICY = { maxAgents: 8, maxConcurrent: 4, budgetK: 100, modelTiers: {} }

const PLAYBOOKS = [
  {
    id: 'software-engineering',
    name: '软件工程',
    builtin: true,
    description: '需求确认 → 架构 → 实现 → 测试 → 评审，强调最小改动、可回滚与可验证。',
    keywords: ['代码', '开发'],
    principles: ['先定位边界与影响面，再给最小改动方案。', '保持向后兼容。'],
    checklist: ['改动范围已限定', '测试与评审证据齐全'],
    roles: [
      { name: 'analyst', role: '需求分析', tier: 'economy', responsibilities: ['拆解需求与验收标准'], deliverables: ['验收清单'], doD: ['每条验收标准可验证'] },
      { name: 'architect', role: '架构设计', tier: 'strong', responsibilities: ['确定最小改动方案与接口契约'], deliverables: ['架构与契约说明'], doD: ['契约与现有约定一致'] },
      { name: 'coder', role: '代码实现', tier: 'strong', responsibilities: ['按契约实现'], deliverables: ['可运行代码'], doD: ['通过语法与功能验证'] }
    ]
  },
  {
    id: 'ai-product-design',
    name: 'AI 产品开发',
    builtin: true,
    description: '在产品设计之上叠加可评测性、非确定性交互与安全治理。',
    keywords: ['智能体', '评测'],
    principles: ['先定义可评测的成功。'],
    roles: [
      { name: 'ai-pm', role: '场景与边界', tier: 'strong', responsibilities: ['明确能力边界'], deliverables: ['能力边界说明'], doD: ['边界清晰'] },
      { name: 'eval', role: '评测设计', tier: 'standard', responsibilities: ['构建 golden set'], deliverables: ['评测集'], doD: ['指标可自动复测'] },
      { name: 'safety', role: '安全与合规', tier: 'standard', responsibilities: ['最小权限与输入校验'], deliverables: ['安全清单'], doD: ['高风险有确认'] },
      { name: 'engineer', role: '工程落地', tier: 'strong', responsibilities: ['复用平台原生能力'], deliverables: ['实现代码'], doD: ['可观测、可回滚'] }
    ]
  }
]

const CONSTITUTION = [
  '先读后改：改前先读现状与约定。',
  '最小变更：只做范围内必要改动。',
  '严格边界：只在指定 write_scopes 内写。',
  '事实与推断分离：结论可溯源。',
  '结构化汇报：交付给「产出 / 依据 / 未完成或风险 / 待确认项」。',
  '阻塞即上报：权限/依赖/信息缺失立即回报。',
  '可追溯可回滚：决策与改动留痕。',
  '遵循平台原生能力：复用 subagent、共享任务板与投影。'
]

function makeState (extra) {
  return Object.assign({
    updatedAt: 'rev-1',
    runs: [],
    playbooks: PLAYBOOKS,
    constitution: CONSTITUTION.slice(),
    constitutionModified: false,
    policy: POLICY
  }, extra || {})
}

function createHarness (options) {
  const opts = options || {}
  let currentState = opts.initial || makeState()
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const hooks = []
  let hookIdx = 0
  let pendingEffects = []
  let scheduled = false
  let currentTree = null
  let Panel = null
  let renderError = null
  const posts = []
  const consoleErrors = []
  const listeners = new Map()

  const browserFetch = async (url, init) => {
    if (url === '/plugins/my-teams/state' && (!init || !init.method)) {
      return { ok: true, status: 200, json: async () => currentState }
    }
    if (url === '/plugins/my-teams/team' && init && init.method === 'POST') {
      const parsed = JSON.parse(init.body)
      posts.push(parsed)
      const res = parsed.action === 'role_card'
        ? { ok: true, state: currentState, roleCard: '角色卡正文 · ' + (parsed.roleName || '') }
        : { ok: true, state: currentState }
      return { ok: true, status: 200, json: async () => res }
    }
    throw new Error('unexpected fetch: ' + url)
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
    currentTree = Panel({ t: (k) => k, backToConversation: () => {} })
    const effects = pendingEffects
    pendingEffects = []
    for (const run of effects) run()
  }

  let moduleDef = null
  const fakeWindow = {
    confirm: () => true,
    __ModuleLoader__: { load (m) { moduleDef = m } }
  }
  const fakeDocument = {
    head: { appendChild () {} },
    getElementById: () => null,
    createElement: () => ({}),
    querySelector: () => null,
    addEventListener (type, fn) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(fn)
    },
    removeEventListener (type, fn) {
      const arr = listeners.get(type)
      if (!arr) return
      const i = arr.indexOf(fn)
      if (i >= 0) arr.splice(i, 1)
    }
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
  mod.apply({
    effect (fn) { return fn() },
    locale: { register () {}, bind () { return (k) => k } },
    get () { return undefined },
    slots: {
      inject (name, cb) { if (typeof cb === 'function') cb() },
      register (def, comp) { if (def && def.name === 'main') Panel = comp; return () => {} }
    }
  })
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
  const buttonByText = (text, root) => findAll((n) => n.type === 'button' && textOf(n).trim() === text, root)[0] || null
  const flush = async (rounds) => {
    for (let i = 0; i < (rounds || 4); i++) {
      await new Promise((resolve) => setTimeout(resolve, 25))
      if (renderError) throw renderError
    }
  }
  const click = (node) => {
    if (!node) throw new Error('click target not found')
    if (node.props && node.props.disabled) return undefined
    if (typeof node.props.onClick !== 'function') throw new Error('click target has no onClick')
    return node.props.onClick({ stopPropagation () {}, preventDefault () {} })
  }
  const openPlaybooks = async () => {
    click(buttonByText('方法论库'))
    await flush(2)
  }

  return {
    posts, consoleErrors, flush, textOf, findAll, findByClass, buttonByText, click, openPlaybooks,
    getState () { return currentState }
  }
}

test('PB-STYLE-01: 方法论库渲染原型 pill 标签与 .pb-detail 两栏卡片结构', async () => {
  const h = createHarness()
  await h.flush(3)
  await h.openPlaybooks()

  const tabs = h.findByClass('pb-tab')
  assert.equal(tabs.length, PLAYBOOKS.length, '每个方法论应对应一个 pill 标签')
  assert.equal(h.textOf(tabs[0]).includes('软件工程'), true, 'pill 保留方法论名称以便点击')
  const selectedTab = tabs.find((t) => t.props['aria-selected'] === true)
  assert.ok(selectedTab, '应有一个选中的 pill 标签')
  assert.equal(h.textOf(selectedTab).includes('AI 产品开发'), true, '默认选中 AI 产品开发（沿用现有 pbId 初值）')
  assert.equal(tabs[0].props.children[1].props['data-n'], PLAYBOOKS[0].roles.length, 'pill 展示角色数')

  const detail = h.findByClass('pb-detail')[0]
  assert.ok(detail, '应渲染 .pb-detail 详情容器')
  assert.equal(h.textOf(h.findByClass('pb-name', detail)[0]).includes('AI 产品开发'), true)
  assert.equal(h.findByClass('pb-head', detail).length, 1)
  assert.equal(h.findByClass('pb-icon', detail).length, 1)
  assert.equal(h.findByClass('pb-grid', detail).length, 1)
  assert.equal(h.findByClass('pb-side', detail).length, 1)
  assert.equal(h.findByClass('pb-roles', detail).length, 1)
  assert.equal(h.textOf(detail).includes('先定义可评测的成功'), true, '显示领域原则')
  assert.equal(h.textOf(detail).includes('边界清晰'), true, '无 checklist 时由角色 doD 派生验收清单')
  assert.equal(h.textOf(detail).includes('通用工作宪法'), true, '无标准字段时展示通用工作宪法占位')
  assert.equal(h.findByClass('pb-del', detail).length, 0, '内置方法论不显示删除按钮')

  const boxes = h.findByClass('pb-box', detail)
  assert.equal(boxes.length, 3, '左栏应有领域原则 / 验收清单 / 适用标准三张卡片')
  assert.deepEqual(boxes.map((b) => b.props['data-pb']), ['principles', 'checklist', 'standards'])
  assert.equal(h.textOf(boxes[0]).includes('领域原则'), true)
  assert.equal(h.textOf(boxes[1]).includes('验收清单'), true)
  assert.equal(h.textOf(boxes[2]).includes('适用标准'), true)
  assert.equal(h.findByClass('pb-num', boxes[0]).length, 1, '领域原则使用编号圆点列表')
  assert.equal(h.findByClass('pb-check', boxes[1]).length, 1, '验收清单使用勾选方块列表')

  const roles = h.findByClass('pb-role', detail)
  assert.equal(roles.length, PLAYBOOKS[1].roles.length, '右栏角色卡片数等于 roles.length')
  for (const r of roles) {
    assert.equal(h.findByClass('pb-role-top', r).length, 1)
    assert.equal(h.findByClass('pb-role-id', r).length, 1)
    assert.equal(h.findByClass('pb-role-btn', r).length, 1)
    assert.equal(h.findByClass('pb-row-k', r).length, 3, '职责/交付/DoD 三行')
    assert.equal(h.textOf(h.findByClass('pb-row-v', r)[0]).length > 0, true)
  }
  assert.equal(h.textOf(roles[0]).includes('强推理档'), true, '档位使用 TIER_LABEL 显示')
  assert.equal(h.textOf(roles[1]).includes('标准档'), true)
  assert.equal(h.textOf(h.findByClass('pb-col-h', detail)[0]).includes('4 个角色'), true)

  // 既有交互与宪法卡片按钮仍存在
  assert.ok(h.buttonByText('预览角色卡', detail), '保留「预览角色卡」')
  assert.ok(h.buttonByText('选用此方法论', detail), '保留「选用此方法论」')
  assert.ok(h.buttonByText('角色卡 →', roles[0]), '角色卡按钮存在')
  assert.ok(h.buttonByText('✎ 编辑宪法'), '保留宪法编辑按钮')
  assert.ok(h.buttonByText('↺ 恢复默认'), '保留宪法恢复默认按钮')
  assert.equal(h.consoleErrors.length, 0, '0 控制台错误')
})

test('PB-STYLE-02: 切换方法论后角色卡片计数、原则与验收清单同步更新，角色卡可点击', async () => {
  const h = createHarness()
  await h.flush(3)
  await h.openPlaybooks()

  const tab = h.findByClass('pb-tab')[0]
  assert.equal(h.textOf(tab).includes('软件工程'), true)
  h.click(tab)
  await flushFor(h, 2)

  const detail = h.findByClass('pb-detail')[0]
  assert.ok(detail)
  assert.equal(h.textOf(h.findByClass('pb-name', detail)[0]).includes('软件工程'), true)
  assert.equal(h.findByClass('pb-role', detail).length, PLAYBOOKS[0].roles.length, '角色卡片数随切换更新')
  assert.equal(h.textOf(h.findByClass('pb-col-h', detail)[0]).includes('3 个角色'), true)
  assert.equal(h.textOf(h.findByClass('pb-box', detail)[0]).includes('先定位边界与影响面'), true, '领域原则已更新')
  assert.equal(h.textOf(h.findByClass('pb-box', detail)[0]).includes('2 条'), true, '原则计数已更新')
  assert.equal(h.textOf(h.findByClass('pb-check', detail)[0]).includes('改动范围已限定'), true, '有 checklist 时直接使用')
  assert.equal(h.findByClass('pb-role-btn', detail).length, PLAYBOOKS[0].roles.length)

  const roleCardBtn = h.findByClass('pb-role-btn', detail)[0]
  h.click(roleCardBtn)
  await flushFor(h, 2)
  assert.equal(h.consoleErrors.length, 0, '点击角色卡按钮不应产生控制台错误')
  assert.equal(h.findByClass('mt3-modal').length, 1, '打开角色卡弹窗')
  assert.equal(h.textOf(h.findByClass('mt3-modal')[0]).includes('角色卡 · 软件工程'), true)

  const useBtn = h.buttonByText('选用此方法论', detail)
  assert.ok(useBtn, '保留选用此方法论')
  h.click(useBtn)
  await flushFor(h, 2)
  assert.equal(h.consoleErrors.length, 0, '点击选用此方法论不应产生控制台错误')
  assert.equal(h.findByClass('mt3-modal').length, 1, '打开新建团队弹窗')
})

test('PB-STYLE-03: 自定义方法论保留删除按钮与自定义标记', async () => {
  const custom = {
    id: 'legal-review', name: '法务合规审查', builtin: false,
    description: '逐条标注依据，不臆造法条。', keywords: ['合同'],
    principles: ['先确认适用法域与生效版本。'], roles: []
  }
  const h = createHarness({ initial: makeState({ playbooks: PLAYBOOKS.concat([custom]) }) })
  await h.flush(3)
  await h.openPlaybooks()

  const customTab = h.findByClass('pb-tab')[2]
  assert.equal(h.findByClass('pb-tab-flag', customTab).length, 1, '自定义 pill 带自定义标记')
  h.click(customTab)
  await flushFor(h, 2)
  const detail = h.findByClass('pb-detail')[0]
  assert.equal(h.textOf(h.findByClass('pb-name', detail)[0]).includes('自定义'), true, '头部显示自定义标签')
  assert.ok(h.buttonByText('删除此自定义方法论', detail), '保留删除此自定义方法论按钮')
  assert.equal(h.findByClass('pb-role', detail).length, 0)
  assert.equal(h.consoleErrors.length, 0)
})

async function flushFor (h, rounds) {
  await h.flush(rounds)
}
