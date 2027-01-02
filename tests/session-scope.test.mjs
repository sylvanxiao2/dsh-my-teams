import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

/**
 * 会话归属与真实运行决策日志回归：
 * 1) useSessions 的 mainView 行若停留在 subagent / side 子会话，应沿 parentId 上溯到根会话；
 * 2) 真实运行（view=null）时编队决策日志回退读取 active.logs。
 * 使用进程内轻量 React Hook 宿主 + 内存 mock fetch，不读写真实状态文件。
 */

const POLICY = { maxAgents: 8, maxConcurrent: 4, budgetK: 100, modelTiers: {} }

function makeState (extra) {
  return Object.assign({
    updatedAt: 'rev-1',
    currentRunId: null,
    runs: [],
    playbooks: [],
    constitution: [],
    policy: POLICY
  }, extra || {})
}

function createSessionHarness (options) {
  const opts = options || {}
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const calls = []
  const consoleErrors = []
  const hooks = []
  let hookIdx = 0
  let pendingEffects = []
  let scheduled = false
  let currentTree = null
  let Panel = null
  let renderError = null

  const browserFetch = async (url, init) => {
    const method = (init && init.method) || 'GET'
    const parsedUrl = new URL(url, 'http://local')
    const body = init && init.body ? JSON.parse(init.body) : null
    calls.push({ url, method, body })
    if (parsedUrl.pathname === '/plugins/my-teams/state' && method === 'GET') {
      const sid = parsedUrl.searchParams.get('sessionId') || ''
      const state = typeof opts.getState === 'function' ? await opts.getState(sid, parsedUrl) : opts.state
      return { ok: true, status: 200, json: async () => state }
    }
    if (parsedUrl.pathname === '/plugins/my-teams/team' && method === 'POST') {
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
    const panelProps = {
      t: (k) => k,
      backToConversation: () => {}
    }
    if (typeof opts.useSessions === 'function') panelProps.useSessions = opts.useSessions
    if (typeof opts.getCurrentSessionId === 'function') panelProps.getCurrentSessionId = opts.getCurrentSessionId
    currentTree = Panel(panelProps)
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
    querySelector: () => null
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
  const flush = async (rounds) => {
    for (let i = 0; i < (rounds || 4); i++) {
      await new Promise((resolve) => setTimeout(resolve, 25))
      if (renderError) throw renderError
    }
  }
  const stateGets = () => calls.filter((c) => c.method === 'GET' && new URL(c.url, 'http://local').pathname === '/plugins/my-teams/state')
  const requestedSessionIds = () => stateGets().map((c) => new URL(c.url, 'http://local').searchParams.get('sessionId'))

  return {
    calls,
    consoleErrors,
    flush,
    textOf,
    findAll,
    findByClass,
    stateGets,
    requestedSessionIds
  }
}

function useSessionsFrom (byId) {
  return (selector) => selector({ ids: Object.keys(byId), byId })
}

function row (id, extra) {
  return Object.assign({ id }, extra || {})
}

test('SESSION-01: 普通会话不因 parentId 上溯；mainView 行保持自身 id', async () => {
  const byId = {
    'sess-root': row('sess-root', { origin: 'main', parentId: 'sess-other', retainedBy: { mainView: 1 } }),
    'sess-other': row('sess-other', { origin: 'main', retainedBy: {} })
  }
  const snapshot = JSON.stringify(byId)
  const state = makeState({
    currentRunId: 'run-root',
    runs: [{ id: 'run-root', sessionId: 'sess-root', status: 'running', goal: '根会话运行', decision: '', agents: [], tasks: [], logs: [] }]
  })
  const h = createSessionHarness({ state, useSessions: useSessionsFrom(byId) })
  await h.flush(3)
  assert.ok(h.requestedSessionIds().length >= 1, '面板应发出 state GET')
  assert.deepEqual([...new Set(h.requestedSessionIds())], ['sess-root'], '普通会话应保持自身 id，不应上溯')
  assert.equal(JSON.stringify(byId), snapshot, 'selector 不应修改 useSessions state')
  assert.match(h.textOf(h.findByClass('mtp-goal')[0]), /根会话运行/)
  assert.deepEqual(h.consoleErrors, [])
})

test('SESSION-02: mainView 停留在 subagent / side 子会话时沿 parentId 上溯到根会话', async () => {
  const cases = [
    {
      name: 'subagent 子会话 → 根会话',
      byId: {
        'sess-root': row('sess-root', { origin: 'main', retainedBy: {} }),
        'sess-child': row('sess-child', { origin: 'subagent', parentId: 'sess-root', retainedBy: { mainView: 1 } })
      },
      expect: 'sess-root'
    },
    {
      name: 'side 子会话 → 根会话',
      byId: {
        'sess-root': row('sess-root', { origin: 'main', retainedBy: {} }),
        'sess-side': row('sess-side', { origin: 'side', parentId: 'sess-root', retainedBy: { mainView: 1 } })
      },
      expect: 'sess-root'
    },
    {
      name: '多层嵌套 subagent → subagent → 根会话',
      byId: {
        'sess-root': row('sess-root', { origin: 'main', retainedBy: {} }),
        'sess-mid': row('sess-mid', { origin: 'subagent', parentId: 'sess-root', retainedBy: {} }),
        'sess-leaf': row('sess-leaf', { origin: 'subagent', parentId: 'sess-mid', retainedBy: { mainView: 1 } })
      },
      expect: 'sess-root'
    }
  ]
  for (const c of cases) {
    const state = makeState({
      currentRunId: 'run-root',
      runs: [{ id: 'run-root', sessionId: 'sess-root', status: 'running', goal: '根会话运行目标', decision: '', agents: [], tasks: [], logs: [] }]
    })
    const h = createSessionHarness({ state, useSessions: useSessionsFrom(c.byId) })
    await h.flush(3)
    assert.deepEqual([...new Set(h.requestedSessionIds())], [c.expect], c.name + ' 应请求根会话 id')
    assert.match(h.textOf(h.findByClass('mtp-goal')[0]), /根会话运行目标/, c.name + ' 应加载根会话状态')
    assert.deepEqual(h.consoleErrors, [], c.name + ' 不应有控制台错误')
  }
})

test('SESSION-03: 防环与父缺失：循环 parentId 不死循环，缺失 parent 安全退回当前行 id', { timeout: 5000 }, async () => {
  // 环：a → b → a（a 为 mainView 行），应终止且不崩溃
  const cycleById = {
    a: row('a', { origin: 'subagent', parentId: 'b', retainedBy: { mainView: 1 } }),
    b: row('b', { origin: 'subagent', parentId: 'a', retainedBy: {} })
  }
  const cycle = createSessionHarness({ state: makeState(), useSessions: useSessionsFrom(cycleById) })
  await cycle.flush(3)
  const cycleIds = [...new Set(cycle.requestedSessionIds())]
  assert.equal(cycleIds.length, 1, '环状 parentId 只应产生一个会话 id')
  assert.ok(['a', 'b'].includes(cycleIds[0]), '环状 parentId 应安全终止并返回已访问行 id：' + cycleIds[0])
  assert.deepEqual(cycle.consoleErrors, [])

  // 父缺失：child 的 parentId 不在 byId 中，应退回当前行 id 而不是抛错/undefined
  const missingById = {
    'sess-child': row('sess-child', { origin: 'subagent', parentId: 'ghost-parent', retainedBy: { mainView: 1 } })
  }
  const missing = createSessionHarness({ state: makeState(), useSessions: useSessionsFrom(missingById) })
  await missing.flush(3)
  assert.deepEqual([...new Set(missing.requestedSessionIds())], ['sess-child'], '父缺失时应退回当前行 id')
  assert.ok(!/undefined|null/.test(missing.requestedSessionIds().join(',')))
  assert.deepEqual(missing.consoleErrors, [])
})

test('SESSION-04: 真实 running 运行（view=null）时编队决策日志读取 active.logs 并渲染', async () => {
  const run = {
    id: 'run-real',
    sessionId: 'sess-root',
    status: 'running',
    goal: '真实运行目标',
    decision: '启动编队：并行实现与测试。',
    agents: [],
    tasks: [],
    logs: [
      { time: '10:00:01', kind: 'system', text: '创建团队运行 <b>真实运行目标</b>' },
      { time: '10:01:02', kind: 'user', text: '用户插话：测试改用经济模型' },
      { time: '10:02:03', kind: 'warn', text: '模型层 429 冷却 <code>coder</code>' }
    ]
  }
  const state = makeState({ currentRunId: 'run-real', runs: [run] })
  const byId = { 'sess-root': row('sess-root', { origin: 'main', retainedBy: { mainView: 1 } }) }
  const h = createSessionHarness({ state, useSessions: useSessionsFrom(byId) })
  await h.flush(3)

  const inspector = h.findByClass('mtp-inspector')[0]
  assert.ok(inspector, '应渲染编队决策日志侧栏')
  const logs = h.findByClass('mtp-log', inspector)
  assert.equal(logs.length, 3, '真实运行应渲染 active.logs 的 3 条决策日志')
  const texts = logs.map((n) => h.textOf(n))
  assert.match(texts[0], /10:00:01.*创建团队运行 真实运行目标/)
  assert.match(texts[1], /10:01:02.*用户插话：测试改用经济模型/)
  assert.match(texts[2], /10:02:03.*模型层 429 冷却 coder/)
  assert.ok(!texts.join(' ').includes('<b>') && !texts.join(' ').includes('<code>'), '日志富文本标签应被渲染而非原样输出')
  assert.ok(logs[1].props.className.split(/\s+/).includes('user'), 'user 类型日志应带 user 样式')
  assert.ok(logs[2].props.className.split(/\s+/).includes('warn'), 'warn 类型日志应带 warn 样式')
  assert.ok(!h.textOf(inspector).includes('暂无决策日志'), '有日志时不应显示空态')
  assert.deepEqual(h.consoleErrors, [])
})

test('SESSION-05: 真实运行无 logs / logs 非数组时回退空列表，renderInspector 显示空态且不报错', async () => {
  for (const logs of [undefined, null, 'not-an-array']) {
    const run = { id: 'run-empty', status: 'running', goal: '无日志运行', decision: '', agents: [], tasks: [] }
    if (logs !== undefined) run.logs = logs
    const state = makeState({ currentRunId: 'run-empty', runs: [run] })
    const h = createSessionHarness({ state, useSessions: () => '' })
    await h.flush(3)
    const inspector = h.findByClass('mtp-inspector')[0]
    assert.ok(inspector, '应渲染编队决策日志侧栏')
    assert.equal(h.findByClass('mtp-log', inspector).length, 0, '无 logs 时不应渲染日志条目')
    assert.ok(h.textOf(inspector).includes('暂无决策日志'), '无 logs 时应显示空态文案')
    assert.deepEqual(h.consoleErrors, [])
  }
})

test('SESSION-06: 真实运行日志与子会话上溯组合：子会话 mainView 请求根会话并渲染根运行日志', async () => {
  const run = {
    id: 'run-combo',
    sessionId: 'sess-root',
    status: 'running',
    goal: '组合场景运行',
    decision: '',
    agents: [],
    tasks: [],
    logs: [{ time: '11:00:00', kind: 'system', text: '组合场景决策日志' }]
  }
  const state = makeState({ currentRunId: 'run-combo', runs: [run] })
  const byId = {
    'sess-root': row('sess-root', { origin: 'main', retainedBy: {} }),
    'sess-child': row('sess-child', { origin: 'subagent', parentId: 'sess-root', retainedBy: { mainView: 1 } })
  }
  const h = createSessionHarness({ state, useSessions: useSessionsFrom(byId) })
  await h.flush(3)
  assert.deepEqual([...new Set(h.requestedSessionIds())], ['sess-root'])
  const logs = h.findByClass('mtp-log')
  assert.equal(logs.length, 1)
  assert.match(h.textOf(logs[0]), /11:00:00.*组合场景决策日志/)
  assert.match(h.textOf(h.findByClass('mtp-goal')[0]), /组合场景运行/)
  assert.deepEqual(h.consoleErrors, [])
})
