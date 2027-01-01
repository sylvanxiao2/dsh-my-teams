import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

/**
 * 通用工作宪法编辑 / 恢复默认：客户端 Panel 行为回归。
 * 复用 tests/regression.test.mjs 的轻量 React Hook 宿主思路，但完全用内存 mock 驱动
 * GET /plugins/my-teams/state 与 POST /plugins/my-teams/team，不读写真实状态文件。
 */

const DEFAULT_8 = [
  '先读后改：改前先读现状与约定，不凭猜测覆盖。',
  '最小变更：只做范围内必要改动，不擅自扩大或引入无关依赖。',
  '严格边界：只在指定 write_scopes 内写；跨范围先回报。',
  '事实与推断分离：结论可溯源，不确定标「待验证」，不臆造。',
  '结构化汇报：交付给「产出 / 依据 / 未完成或风险 / 待确认项」。',
  '阻塞即上报：权限/依赖/信息缺失立即回报，不静默硬编。',
  '可追溯可回滚：决策与改动留痕；高风险先确认、可回退。',
  '遵循平台原生能力：复用 subagent、共享任务板与投影，不重复造调度器。'
]

const CUSTOM_3 = [
  '先读后改：改前先读现状与约定（自定义版）。',
  '新增原则：这是用户新增的一条自定义原则。',
  '结构化汇报：交付给「产出 / 依据 / 未完成或风险 / 待确认项」。'
]

const POLICY = { maxAgents: 8, maxConcurrent: 4, budgetK: 100, modelTiers: {} }

function makeState (extra) {
  return Object.assign({
    updatedAt: 'rev-1',
    runs: [],
    playbooks: [],
    constitution: DEFAULT_8.slice(),
    constitutionModified: false,
    policy: POLICY
  }, extra || {})
}

function createConstitutionHarness (options) {
  const opts = options || {}
  let currentState = opts.initial
  const respond = opts.respond || (async () => ({ ok: false, message: 'unexpected POST' }))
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
      const res = await respond(parsed, posts.length)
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
  const findByRole = (role, root) => findAll((n) => n.props && n.props['data-role'] === role, root)[0] || null
  const findById = (id, root) => findAll((n) => n.props && n.props.id === id, root)[0] || null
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
    if (typeof node.props.onClick !== 'function') throw new Error('click target has no onClick')
    return node.props.onClick({ stopPropagation () {}, preventDefault () {} })
  }
  const change = async (node, value) => {
    if (!node) throw new Error('change target not found')
    if (node.props && node.props.disabled) throw new Error('change target is disabled')
    node.props.onChange({ target: { value } })
    await flush(1)
  }
  const keydown = async (key) => {
    const arr = (listeners.get('keydown') || []).slice()
    for (const fn of arr) fn({ key, stopPropagation () {}, preventDefault () {} })
    await flush(1)
  }
  const openPlaybooks = async () => {
    const tab = tabByText('方法论库')
    assert.ok(tab, '应存在方法论库标签')
    click(tab)
    await flush(2)
  }
  const openEditor = async () => {
    click(findById('mt3-constitution-edit'))
    await flush(1)
    const modal = findByRole('constitution-editor')
    assert.ok(modal, '应打开编辑通用工作宪法弹窗')
    return modal
  }
  const listTexts = () => {
    const card = findAll((n) => n.props && typeof n.props.className === 'string' && n.props.className.split(/\s+/).includes('mt3-card') && textOf(n).includes('通用工作宪法 · 始终生效'))[0]
    assert.ok(card, '应渲染通用工作宪法卡片')
    const list = findByClass('mt3-list', card)[0]
    assert.ok(list, '应渲染通用工作宪法列表')
    return findAll((n) => n.type === 'li', list).map((n) => textOf(n))
  }

  return {
    posts,
    consoleErrors,
    flush,
    textOf,
    findAll,
    findByClass,
    findByRole,
    findById,
    tabByText,
    click,
    change,
    keydown,
    openPlaybooks,
    openEditor,
    listTexts,
    setState (next) { currentState = next },
    getState () { return currentState }
  }
}

test('CONST-UI-01: 默认态渲染 8 条默认宪法、默认 pill、恢复默认禁用；旧 state 缺 constitutionModified 保守视为默认', async () => {
  const h = createConstitutionHarness({ initial: makeState(), respond: async () => ({ ok: false, message: 'unexpected POST' }) })
  await h.flush(3)
  await h.openPlaybooks()

  const card = h.findAll((n) => n.props && typeof n.props.className === 'string' && n.props.className.split(/\s+/).includes('mt3-card') && h.textOf(n).includes('通用工作宪法 · 始终生效'))[0]
  assert.ok(card, '应渲染通用工作宪法卡片')
  const cardText = h.textOf(card)
  assert.ok(cardText.includes('通用工作宪法 · 始终生效'))
  assert.ok(cardText.includes('自由编队同样适用'))
  assert.ok(cardText.includes('修改保存到本机插件状态，对所有会话生效'))
  assert.ok(cardText.includes('逐字还原最初的 8 条默认宪法'))
  assert.deepEqual(h.listTexts(), DEFAULT_8)

  const pill = h.findByRole('constitution-state')
  assert.ok(pill, '应渲染宪法状态 pill')
  assert.equal(h.textOf(pill), '默认')
  assert.ok(String(pill.props.className).split(/\s+/).includes('green'))
  assert.ok(!String(pill.props.className).split(/\s+/).includes('amber'))

  const edit = h.findById('mt3-constitution-edit')
  const reset = h.findById('mt3-constitution-reset')
  assert.ok(edit && reset, '应渲染编辑宪法与恢复默认按钮')
  assert.equal(h.textOf(edit), '✎ 编辑宪法')
  assert.equal(h.textOf(reset), '↺ 恢复默认')
  assert.equal(edit.props.disabled, false)
  assert.equal(reset.props.disabled, true)
  assert.equal(reset.props.title, '当前已是默认内容')

  // 默认态点击恢复默认（disabled）不弹确认、不发请求、不改内容
  h.click(reset)
  await h.flush(2)
  assert.equal(h.findByRole('constitution-reset-modal'), null)
  assert.equal(h.posts.length, 0)
  assert.deepEqual(h.listTexts(), DEFAULT_8)
  assert.deepEqual(h.consoleErrors, [])

  // 兼容旧 state：没有 constitutionModified 字段时保守视为默认
  const legacyState = makeState()
  delete legacyState.constitutionModified
  const legacy = createConstitutionHarness({ initial: legacyState, respond: async () => ({ ok: false, message: 'unexpected POST' }) })
  await legacy.flush(3)
  await legacy.openPlaybooks()
  assert.equal(legacy.textOf(legacy.findByRole('constitution-state')), '默认')
  assert.equal(legacy.findById('mt3-constitution-reset').props.disabled, true)
  assert.deepEqual(legacy.listTexts(), DEFAULT_8)
  assert.deepEqual(legacy.consoleErrors, [])
})

test('CONST-UI-02: 打开编辑弹窗预填 8 行与计数；取消/遮罩/Esc 关闭且不发请求、不改内容', async () => {
  const h = createConstitutionHarness({ initial: makeState(), respond: async () => ({ ok: false, message: 'unexpected POST' }) })
  await h.flush(3)
  await h.openPlaybooks()

  const modal = await h.openEditor()
  const modalText = h.textOf(modal)
  assert.ok(modalText.includes('编辑通用工作宪法'))
  assert.ok(modalText.includes('每行一条，格式：标题：描述；1–24 条，每条不超过 300 字'))
  assert.ok(modalText.includes('取消'))
  assert.ok(modalText.includes('保存宪法'))
  const textarea = h.findById('mt3-constitution-input')
  assert.ok(textarea, '编辑弹窗应包含 textarea')
  assert.equal(textarea.props.value, DEFAULT_8.join('\n'))
  assert.equal(textarea.props.rows, 12)
  assert.equal(h.textOf(h.findByRole('constitution-count')), '当前 8 条（1–24 条，每条不超过 300 字）')

  // 取消：关闭且不发请求、内容不变
  await h.change(textarea, '临时：不应保存')
  assert.equal(h.textOf(h.findByRole('constitution-count')), '当前 1 条（1–24 条，每条不超过 300 字）')
  h.click(h.findById('mt3-constitution-cancel'))
  await h.flush(2)
  assert.equal(h.findByRole('constitution-editor'), null)
  assert.equal(h.posts.length, 0)
  assert.deepEqual(h.listTexts(), DEFAULT_8)
  assert.equal(h.textOf(h.findByRole('constitution-state')), '默认')

  // 点击遮罩：取消
  await h.openEditor()
  await h.change(h.findById('mt3-constitution-input'), '临时：遮罩取消')
  h.click(h.findByRole('constitution-editor-mask'))
  await h.flush(2)
  assert.equal(h.findByRole('constitution-editor'), null)
  assert.equal(h.posts.length, 0)
  assert.deepEqual(h.listTexts(), DEFAULT_8)

  // Esc：取消（监听器已由组件 effect 注册到 fakeDocument）
  await h.openEditor()
  await h.change(h.findById('mt3-constitution-input'), '临时：Esc 取消')
  await h.keydown('Escape')
  assert.equal(h.findByRole('constitution-editor'), null)
  assert.equal(h.posts.length, 0)
  assert.deepEqual(h.listTexts(), DEFAULT_8)

  // 点击弹窗内容区不关闭
  await h.openEditor()
  h.click(h.findByRole('constitution-editor'))
  await h.flush(1)
  assert.ok(h.findByRole('constitution-editor'), '点击弹窗内容区不应关闭')
  h.click(h.findById('mt3-constitution-cancel'))
  await h.flush(1)
  assert.equal(h.findByRole('constitution-editor'), null)
  assert.deepEqual(h.consoleErrors, [])
})

test('CONST-UI-03: 非法输入显示对应校验错误、不调用 send、弹窗保持打开且草稿保留', async () => {
  const h = createConstitutionHarness({ initial: makeState(), respond: async () => ({ ok: false, message: 'unexpected POST' }) })
  await h.flush(3)
  await h.openPlaybooks()
  await h.openEditor()

  const cases = [
    { raw: '', expect: '至少保留 1 条宪法条目' },
    { raw: '   \n\n \t \n', expect: '至少保留 1 条宪法条目' },
    { raw: Array.from({ length: 25 }, (_, i) => `条目${i + 1}：描述${i + 1}`).join('\n'), expect: '通用工作宪法最多 24 条' },
    { raw: '没有冒号的条目', expect: '第 1 条缺少标题（格式：标题：描述）' },
    { raw: '：只有描述没有标题', expect: '第 1 条缺少标题（格式：标题：描述）' },
    { raw: '合法：描述\n：空标题', expect: '第 2 条缺少标题（格式：标题：描述）' },
    { raw: '标题：' + '字'.repeat(298), expect: '第 1 条超过 300 字上限' },
    { raw: '合法：描述\n超长：' + '字'.repeat(299), expect: '第 2 条超过 300 字上限' }
  ]
  for (const c of cases) {
    await h.change(h.findById('mt3-constitution-input'), c.raw)
    const before = h.posts.length
    h.click(h.findById('mt3-constitution-save'))
    await h.flush(2)
    assert.equal(h.posts.length, before, '非法输入不应调用 send：' + JSON.stringify(c.raw.slice(0, 30)))
    assert.ok(h.findByRole('constitution-editor'), '非法输入不应关闭弹窗：' + JSON.stringify(c.expect))
    const err = h.findByRole('constitution-error')
    assert.ok(err, '应显示校验错误区：' + JSON.stringify(c.expect))
    assert.equal(h.textOf(err), c.expect)
    assert.equal(h.findById('mt3-constitution-input').props.value, c.raw, '草稿应保留')
    assert.equal(h.findById('mt3-constitution-save').props.disabled, false)
    assert.deepEqual(h.listTexts(), DEFAULT_8)
    assert.equal(h.textOf(h.findByRole('constitution-state')), '默认')
  }
  assert.equal(h.posts.length, 0)
  assert.deepEqual(h.consoleErrors, [])
})

test('CONST-UI-04: 合法编辑保存：保存中禁用防重复提交；send(update_constitution,{constitution}) 正确；成功后列表/pill/按钮更新', async () => {
  let release = null
  let captured = null
  const h = createConstitutionHarness({
    initial: makeState(),
    respond: async (body) => {
      captured = body
      await new Promise((resolve) => { release = resolve })
      const next = makeState({ constitution: body.constitution.slice(), constitutionModified: true })
      h.setState(next)
      return { ok: true, message: '已保存通用工作宪法。', state: next }
    }
  })
  await h.flush(3)
  await h.openPlaybooks()
  await h.openEditor()

  const raw = '  先读后改：改前先读现状与约定（自定义版）。  \n\n新增原则: 这是用户新增的一条自定义原则。\n  结构化汇报：交付给「产出 / 依据 / 未完成或风险 / 待确认项」。\n\n'
  await h.change(h.findById('mt3-constitution-input'), raw)
  assert.equal(h.textOf(h.findByRole('constitution-count')), '当前 3 条（1–24 条，每条不超过 300 字）')
  h.click(h.findById('mt3-constitution-save'))
  await h.flush(1)

  // 请求进行中：弹窗保持打开、保存按钮禁用并显示「保存中…」、重复点击不会重复发送
  assert.equal(h.posts.length, 1)
  assert.equal(captured.action, 'update_constitution')
  assert.deepEqual(captured.constitution, CUSTOM_3)
  assert.equal(captured.baseUpdatedAt, 'rev-1')
  assert.ok(h.findByRole('constitution-editor'), '响应返回前弹窗应保持打开')
  const busySave = h.findById('mt3-constitution-save')
  assert.equal(busySave.props.disabled, true)
  assert.equal(h.textOf(busySave), '保存中…')
  assert.equal(h.findById('mt3-constitution-cancel').props.disabled, true)
  h.click(busySave)
  await h.flush(1)
  assert.equal(h.posts.length, 1, '保存中重复点击不应重复发送')

  release()
  await h.flush(3)
  assert.equal(h.findByRole('constitution-editor'), null, '保存成功后应关闭弹窗')
  assert.deepEqual(h.listTexts(), CUSTOM_3)
  const pill = h.findByRole('constitution-state')
  assert.equal(h.textOf(pill), '已自定义')
  assert.ok(String(pill.props.className).split(/\s+/).includes('amber'))
  assert.ok(!String(pill.props.className).split(/\s+/).includes('green'))
  const reset = h.findById('mt3-constitution-reset')
  assert.equal(reset.props.disabled, false)
  assert.equal(reset.props.title, '还原为最初的 8 条默认宪法')
  assert.ok(h.findAll((n) => n.props && n.props.className === 'mtp-pill green').some((n) => h.textOf(n).includes('已保存通用工作宪法。')), '成功提示应显示服务端 message')
  assert.deepEqual(h.consoleErrors, [])
})

test('CONST-UI-05: 后端保存失败保留弹窗并展示后端错误，不应用失败响应 state；可修正后重试成功；网络失败给出兜底错误', async () => {
  let attempt = 0
  const h = createConstitutionHarness({
    initial: makeState(),
    respond: async (body) => {
      attempt += 1
      if (attempt === 1) {
        return {
          ok: false,
          message: '第 2 条超过 300 字上限',
          state: makeState({ constitution: ['后端失败响应不应被应用'], constitutionModified: true })
        }
      }
      const next = makeState({ constitution: body.constitution.slice(), constitutionModified: true })
      h.setState(next)
      return { ok: true, message: '已保存通用工作宪法。', state: next }
    }
  })
  await h.flush(3)
  await h.openPlaybooks()
  await h.openEditor()
  await h.change(h.findById('mt3-constitution-input'), CUSTOM_3.join('\n'))
  h.click(h.findById('mt3-constitution-save'))
  await h.flush(3)
  assert.equal(h.posts.length, 1)
  assert.ok(h.findByRole('constitution-editor'), '保存失败应保持弹窗打开')
  assert.equal(h.textOf(h.findByRole('constitution-error')), '第 2 条超过 300 字上限')
  assert.equal(h.findById('mt3-constitution-input').props.value, CUSTOM_3.join('\n'))
  assert.deepEqual(h.listTexts(), DEFAULT_8, '失败响应中的 state 不应被应用')
  assert.equal(h.textOf(h.findByRole('constitution-state')), '默认')
  assert.equal(h.findById('mt3-constitution-reset').props.disabled, true)
  assert.equal(h.findById('mt3-constitution-save').props.disabled, false)

  // 原草稿重试成功
  h.click(h.findById('mt3-constitution-save'))
  await h.flush(3)
  assert.equal(h.posts.length, 2)
  assert.equal(h.findByRole('constitution-editor'), null)
  assert.deepEqual(h.listTexts(), CUSTOM_3)
  assert.equal(h.textOf(h.findByRole('constitution-state')), '已自定义')
  assert.deepEqual(h.consoleErrors, [])

  // 网络异常：api 捕获并返回 null，弹窗保持打开并显示兜底错误
  const net = createConstitutionHarness({
    initial: makeState(),
    respond: async () => { throw new Error('network down') }
  })
  await net.flush(3)
  await net.openPlaybooks()
  await net.openEditor()
  await net.change(net.findById('mt3-constitution-input'), CUSTOM_3.join('\n'))
  net.click(net.findById('mt3-constitution-save'))
  await net.flush(3)
  assert.equal(net.posts.length, 1)
  assert.ok(net.findByRole('constitution-editor'), '网络失败应保持弹窗打开')
  assert.equal(net.textOf(net.findByRole('constitution-error')), '保存通用工作宪法失败，请重试。')
  assert.deepEqual(net.listTexts(), DEFAULT_8)
  assert.equal(net.findById('mt3-constitution-save').props.disabled, false)
  assert.deepEqual(net.consoleErrors, [])
})

test('CONST-UI-06: 已修改态恢复默认：确认弹窗取消/遮罩不发请求；确认调用 reset_constitution 并逐字还原 8 条', async () => {
  const modified = makeState({ constitution: CUSTOM_3.slice(), constitutionModified: true })
  const h = createConstitutionHarness({
    initial: modified,
    respond: async (body) => {
      if (body.action === 'reset_constitution') {
        const next = makeState({ constitution: DEFAULT_8.slice(), constitutionModified: false })
        h.setState(next)
        return { ok: true, message: '已恢复默认通用工作宪法。', state: next }
      }
      return { ok: false, message: 'unexpected action: ' + body.action }
    }
  })
  await h.flush(3)
  await h.openPlaybooks()
  assert.deepEqual(h.listTexts(), CUSTOM_3)
  const pill0 = h.findByRole('constitution-state')
  assert.equal(h.textOf(pill0), '已自定义')
  assert.ok(String(pill0.props.className).split(/\s+/).includes('amber'))
  assert.equal(h.findById('mt3-constitution-reset').props.disabled, false)

  // 打开确认弹窗
  h.click(h.findById('mt3-constitution-reset'))
  await h.flush(1)
  const modal = h.findByRole('constitution-reset-modal')
  assert.ok(modal, '已修改态点击恢复默认应打开确认弹窗')
  const modalText = h.textOf(modal)
  assert.ok(modalText.includes('恢复默认通用工作宪法？'))
  assert.ok(modalText.includes('将把通用工作宪法逐字还原为最初的 8 条默认内容'))
  assert.ok(modalText.includes('取消'))
  assert.ok(modalText.includes('恢复默认'))
  assert.equal(h.posts.length, 0)

  // 取消：不发请求、不改状态
  h.click(h.findById('mt3-constitution-reset-cancel'))
  await h.flush(2)
  assert.equal(h.findByRole('constitution-reset-modal'), null)
  assert.equal(h.posts.length, 0)
  assert.deepEqual(h.listTexts(), CUSTOM_3)
  assert.equal(h.textOf(h.findByRole('constitution-state')), '已自定义')

  // 点击遮罩：取消
  h.click(h.findById('mt3-constitution-reset'))
  await h.flush(1)
  h.click(h.findByRole('constitution-reset-mask'))
  await h.flush(2)
  assert.equal(h.findByRole('constitution-reset-modal'), null)
  assert.equal(h.posts.length, 0)
  assert.deepEqual(h.listTexts(), CUSTOM_3)

  // 确认：发送 reset_constitution，成功后逐字还原
  h.click(h.findById('mt3-constitution-reset'))
  await h.flush(1)
  h.click(h.findById('mt3-constitution-reset-confirm'))
  await h.flush(3)
  assert.equal(h.posts.length, 1)
  assert.equal(h.posts[0].action, 'reset_constitution')
  assert.equal(h.posts[0].constitution, undefined)
  assert.equal(h.posts[0].baseUpdatedAt, 'rev-1')
  assert.equal(h.findByRole('constitution-reset-modal'), null, '恢复成功后应关闭确认弹窗')
  assert.deepEqual(h.listTexts(), DEFAULT_8, '恢复默认后应逐字还原最初的 8 条')
  const pill = h.findByRole('constitution-state')
  assert.equal(h.textOf(pill), '默认')
  assert.ok(String(pill.props.className).split(/\s+/).includes('green'))
  assert.ok(!String(pill.props.className).split(/\s+/).includes('amber'))
  const reset = h.findById('mt3-constitution-reset')
  assert.equal(reset.props.disabled, true)
  assert.equal(reset.props.title, '当前已是默认内容')
  assert.ok(h.findAll((n) => n.props && n.props.className === 'mtp-pill green').some((n) => h.textOf(n).includes('已恢复默认通用工作宪法。')), '成功提示应显示服务端 message')
  assert.deepEqual(h.consoleErrors, [])
})

test('CONST-UI-07: 恢复默认失败保留确认弹窗并展示错误，列表/状态不变（不应用失败响应 state）', async () => {
  const h = createConstitutionHarness({
    initial: makeState({ constitution: CUSTOM_3.slice(), constitutionModified: true }),
    respond: async () => ({
      ok: false,
      message: '恢复默认通用工作宪法失败。',
      state: makeState({ constitution: DEFAULT_8.slice(), constitutionModified: false })
    })
  })
  await h.flush(3)
  await h.openPlaybooks()
  h.click(h.findById('mt3-constitution-reset'))
  await h.flush(1)
  h.click(h.findById('mt3-constitution-reset-confirm'))
  await h.flush(3)
  assert.equal(h.posts.length, 1)
  assert.equal(h.posts[0].action, 'reset_constitution')
  assert.ok(h.findByRole('constitution-reset-modal'), '恢复失败应保留确认弹窗')
  assert.equal(h.textOf(h.findByRole('constitution-reset-error')), '恢复默认通用工作宪法失败。')
  assert.deepEqual(h.listTexts(), CUSTOM_3)
  assert.equal(h.textOf(h.findByRole('constitution-state')), '已自定义')
  assert.equal(h.findById('mt3-constitution-reset-confirm').props.disabled, false)
  h.click(h.findById('mt3-constitution-reset-cancel'))
  await h.flush(2)
  assert.equal(h.findByRole('constitution-reset-modal'), null)
  assert.deepEqual(h.consoleErrors, [])
})

test('CONST-UI-08: 边界合法值：24 条可保存；单条 300 字（含冒号）可保存', async () => {
  const h = createConstitutionHarness({
    initial: makeState(),
    respond: async (body) => {
      const next = makeState({ constitution: body.constitution.slice(), constitutionModified: true })
      h.setState(next)
      return { ok: true, message: '已保存通用工作宪法。', state: next }
    }
  })
  await h.flush(3)
  await h.openPlaybooks()
  await h.openEditor()
  const lines24 = Array.from({ length: 24 }, (_, i) => `条目${i + 1}：描述${i + 1}`)
  await h.change(h.findById('mt3-constitution-input'), lines24.join('\n'))
  assert.equal(h.textOf(h.findByRole('constitution-count')), '当前 24 条（1–24 条，每条不超过 300 字）')
  h.click(h.findById('mt3-constitution-save'))
  await h.flush(3)
  assert.equal(h.posts.length, 1)
  assert.deepEqual(h.posts[0].constitution, lines24)
  assert.equal(h.findByRole('constitution-editor'), null)
  assert.deepEqual(h.listTexts(), lines24)

  await h.openEditor()
  const line300 = '标题：' + '字'.repeat(297)
  assert.equal(line300.length, 300)
  await h.change(h.findById('mt3-constitution-input'), line300)
  h.click(h.findById('mt3-constitution-save'))
  await h.flush(3)
  assert.equal(h.posts.length, 2)
  assert.deepEqual(h.posts[1].constitution, [line300])
  assert.equal(h.findByRole('constitution-editor'), null)
  assert.deepEqual(h.listTexts(), [line300])
  assert.deepEqual(h.consoleErrors, [])
})
