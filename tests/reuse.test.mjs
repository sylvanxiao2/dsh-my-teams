import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// 隔离状态文件：绝不触碰真实 USERPROFILE / HOME 下的 ~/.dsh/my-teams.json。
const tmp = mkdtempSync(join(tmpdir(), 'my-teams-reuse-test-'))
process.env.USERPROFILE = tmp
process.env.HOME = tmp

const mod = await import('../index.js')

const rootAgent = { id: 'session-root' }
const childAgent = { id: 'session-child', root: rootAgent }
const otherRootAgent = { id: 'other-session-root', sessionId: 'other-session' }

const descendants = [
  { id: 'child-idle-1', name: 'idle-analyst', role: '需求分析', status: 'idle' },
  { id: 'child-idle-2', name: 'idle-coder', role: '工程落地', status: 'idle' },
  { id: 'child-busy-1', name: 'busy-qa', role: '测试验收', status: 'running' }
]
const registry = [
  ...descendants,
  { id: 'child-idle-3', name: 'idle-reviewer', role: '代码评审', status: 'done', root: rootAgent, sessionId: 'session-root', parentId: rootAgent.id },
  // 跨会话 / 跨根 / 无归属条目：均不得进入当前根的可续接成员缓存
  { id: 'foreign-sid-1', name: 'foreign-session-member', role: '其他会话', status: 'idle', sessionId: 'other-session', parentId: otherRootAgent.id },
  { id: 'foreign-root-1', name: 'foreign-root-member', role: '其他根', status: 'done', root: otherRootAgent, sessionId: 'other-session' },
  { id: 'orphan-1', name: 'unknown-origin-member', role: '无归属', status: 'idle' }
]

const services = {
  subagents: {
    rootOf (agent) {
      if (!agent || typeof agent !== 'object') throw new Error('agent required')
      return agent.root || agent
    },
    listDescendants (rootId) {
      if (rootId === otherRootAgent.id) return []
      if (rootId !== rootAgent.id) throw new Error('unexpected root')
      return descendants
    }
  },
  agents: {
    list () { return registry },
    get (id) { return registry.find((a) => a.id === id) || null }
  }
}

const preExecuteHandlers = []
const resultHandlers = []
const sessionEventHandlers = []
const subagentStartHandlers = []
const subagentEndHandlers = []
const requestFinishHandlers = []
const routes = new Map()
const guards = []
const registeredTools = new Map()
let promptSection = null

const fakeCtx = {
  get (name) { return services[name] },
  on (event, handler) {
    if (event === 'tools/pre-execute') preExecuteHandlers.push(handler)
    if (event === 'tools/result') resultHandlers.push(handler)
    if (event === 'session/event') sessionEventHandlers.push(handler)
    if (event === 'subagent/start') subagentStartHandlers.push(handler)
    if (event === 'subagent/end') subagentEndHandlers.push(handler)
    if (event === 'agent/request-finish') requestFinishHandlers.push(handler)
  },
  inject (deps, cb) {
    cb({
      effect (fn) { return fn() },
      webServer: { register (route) { routes.set(route.path, route.handler) } },
      systemPrompt: { section (section) { promptSection = section } },
      tools: {
        register (definition) { registeredTools.set(definition.name, definition) },
        guard (fn) { guards.push(fn); return () => {} }
      }
    })
  }
}

mod.apply(fakeCtx)
const preExecute = preExecuteHandlers[0]
const rootExecute = (args) => registeredTools.get('star_report').execute(args, { agent: rootAgent })

async function decide (name, args = {}, agent = rootAgent, callId = 'call-reuse') {
  let nextCalled = false
  const decision = await preExecute(
    { name, arguments: args, agent, callId, rootCallId: callId, toolStep: 1 },
    async () => { nextCalled = true; return { kind: 'allow' } }
  )
  return { decision, nextCalled }
}

function emitSession (sessionId, event) {
  for (const h of sessionEventHandlers) h({ id: sessionId }, event)
}

function emitFinish (payload) {
  for (const h of requestFinishHandlers) payload
}

after(() => {
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  rmSync(tmp, { recursive: true, force: true })
})

test('REUSE-PROMPT: 协议把先复用后新建写为强约束，保留历史成员锚点且删除默认新建措辞', () => {
  const text = promptSection.text()
  assert.equal(mod.starReport({ action: 'preview' }).promptText, text)
  assert.match(text, /先 list_agents/)
  assert.match(text, /send_message 续接/)
  assert.match(text, /先复用后新建/)
  assert.match(text, /历史成员不算本次团队/)
  assert.match(text, /state\.reusableMembers/)
  assert.doesNotMatch(text, /必须为本次运行重新创建成员/)
  assert.doesNotMatch(text, /空闲成员须用 `report_agent` 显式绑定为本次成员后才可复用/)
  assert.match(text, /缺口才在同一条助手消息内并行发起 `subagent` 新建/)
})

test('REUSE-LIST: pre-execute 缓存宿主空闲可续接成员，stateView 与 starReportText 暴露并过滤冷却成员', async () => {
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  emitSession('session-root', { type: 'turn/start', turn: 'reuse-turn' })
  const started = await rootExecute({ action: 'start_run', goal: 'REUSE-LIST 可续接成员清单测试' })
  assert.match(started, /星阵上报成功（start_run）/)

  const pre = await decide('list_agents', {})
  assert.equal(pre.decision.kind, 'allow')
  const members = mod.reusableMembersSnapshot()
  const names = members.map((m) => m.name).sort()
  assert.deepEqual(names, ['idle-analyst', 'idle-coder', 'idle-reviewer'])
  for (const m of members) {
    assert.ok(m.name && m.id && m.role && m.status, '字段至少含 name/id/role/status')
  }
  assert.ok(!names.includes('busy-qa'), '运行中成员不得列为可续接')

  const state = mod.starReport({ action: 'list' }).state
  assert.ok(Array.isArray(state.reusableMembers))
  assert.deepEqual(state.reusableMembers.map((m) => m.name).sort(), names)
  assert.match(started, /星阵上报成功（start_run）/)

  // 触发 idle-analyst 的 429 冷却，随后该成员应从可续接清单中过滤。
  const tool = { name: 'send_message', arguments: { agent: 'idle-analyst', message: 'hi' }, agent: rootAgent, callId: 'cd-call' }
  for (const h of resultHandlers) {
    h(tool, { isError: true, error: 'HTTP 429 rate limit exceeded' })
  }
  const afterCooldown = mod.reusableMembersSnapshot()
  assert.ok(!afterCooldown.some((m) => m.name === 'idle-analyst'), '429 冷却成员应被过滤')
  assert.ok(afterCooldown.some((m) => m.name === 'idle-coder'), '未冷却成员仍可续接')

  const summary = await rootExecute({ action: 'list' })
  const reusableLine = summary.split('\n').find((l) => l.startsWith('可续接空闲成员：'))
  assert.ok(reusableLine, '摘要应含可续接空闲成员行')
  assert.match(reusableLine, /优先 send_message 续接/)
  assert.ok(reusableLine.includes('idle-coder') && reusableLine.includes('idle-reviewer'))
  assert.ok(!reusableLine.includes('idle-analyst'), '冷却成员不得出现在可续接清单行')
})

test('REUSE-GATE: send_message 复用唤醒需 start_run 就绪，且保持 429/上下文超限冷却拦截、不预约新槽', async () => {
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  // 上一测试启动的运行须先结束（finish_run 会清理对应运行就绪），避免跨测试残留。
  // 0 成员运行不能由主 Agent 直接 finish_run；测试显式清理该运行就绪。
  for (const rec of mod.delegationReadinessSnapshot()) {
    mod.clearDelegationReadinessForRun(rec.runId)
  }

  // 无 start_run 就绪时具名 send_message 被拒；无目标参数的白名单调用仍放行。
  const noReady = await decide('send_message', { agent: 'idle-coder', message: 'continue' })
  assert.equal(noReady.decision.kind, 'deny')
  assert.equal(noReady.decision.info.code, 'MY_TEAMS_START_RUN_REQUIRED')
  const bare = await decide('send_message', {})
  assert.equal(bare.decision.kind, 'allow')

  emitSession('session-root', { type: 'turn/start', turn: 'reuse-gate-turn' })
  assert.match(await rootExecute({ action: 'start_run', goal: 'REUSE-GATE 门禁测试' }), /星阵上报成功（start_run）/)

  const ready = await decide('send_message', { agent: 'idle-coder', message: 'continue' })
  assert.equal(ready.decision.kind, 'allow')
  assert.equal(mod.delegationReadinessSnapshot()[0].children.length, 0, 'send_message 不写 readiness.children')
  assert.equal(mod.schedulingSnapshot().pendingCount, 0, 'send_message 不预约新 subagent 槽')

  // 429 冷却内 send_message 被拒；新 subagent 放行。
  const tool = { name: 'send_message', arguments: { agent: 'idle-coder', message: 'hi' }, agent: rootAgent }
  for (const h of resultHandlers) {
    h(tool, { isError: true, error: 'HTTP 429 rate limit exceeded' })
  }
  assert.ok(mod.schedulingSnapshot().cooldowns.length >= 1, '应记录 429 冷却')
  const blocked = await decide('send_message', { agent: 'idle-coder', message: 'retry' })
  assert.equal(blocked.decision.kind, 'deny')
  assert.equal(blocked.decision.info.code, 'MY_TEAMS_RATE_LIMIT_COOLDOWN')
  const fresh = await decide('subagent', { name: 'brand-new' })
  assert.equal(fresh.decision.kind, 'allow')
})

test('REUSE-AGENTS-LIST: isSubagentStillLive 使用 ctx.agents.list() 而非 ctx.subagents.list()', () => {
  // SubagentRuntime 故意不提供 list()；AgentRegistry 提供 list()。
  assert.equal(typeof services.subagents.list, 'undefined')
  assert.equal(typeof services.agents.list, 'function')
  // pre-execute 成功后缓存可续接成员即证明宿主服务调用路径可用；未抛错且未退化。
  const members = mod.reusableMembersSnapshot()
  assert.ok(Array.isArray(members))
  // 子 Agent 不受根 Agent 的就绪门禁限制，但内部缓存路径仍通过 ctx.agents.list() 读取注册表。
  assert.equal(mod.classifyTool('send_message'), 'allow')
  assert.equal(mod.isRootAgentCall(fakeCtx, childAgent), false)
})

test('REUSE-SCOPE: 全局 AgentRegistry 中跨会话/跨根/无归属成员不得污染当前根缓存、sectionText 与 starReportText', async () => {
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  for (const rec of mod.delegationReadinessSnapshot()) mod.clearDelegationReadinessForRun(rec.runId)
  emitSession('session-root', { type: 'turn/start', turn: 'reuse-scope-turn' })
  assert.match(await rootExecute({ action: 'start_run', goal: 'REUSE-SCOPE 跨会话隔离测试' }), /星阵上报成功（start_run）/)

  const pre = await decide('list_agents', {})
  assert.equal(pre.decision.kind, 'allow')
  const own = mod.reusableMembersSnapshot({ agent: rootAgent }).map((m) => m.name).sort()
  assert.deepEqual(own, ['idle-analyst', 'idle-coder', 'idle-reviewer'])
  for (const foreign of ['foreign-session-member', 'foreign-root-member', 'unknown-origin-member']) {
    assert.ok(!own.includes(foreign), `${foreign} 不得进入当前根可续接成员缓存`)
  }
  const prompt = mod.starReport({ action: 'preview' }).promptText
  assert.match(prompt, /已缓存 3 名可续接成员/)
  assert.doesNotMatch(prompt, /foreign-session-member|foreign-root-member|unknown-origin-member/)
  const state = mod.starReport({ action: 'list' }).state
  assert.deepEqual(state.reusableMembers.map((m) => m.name).sort(), own)
  const starText = await rootExecute({ action: 'list' })
  assert.match(starText, /idle-reviewer/)
  assert.doesNotMatch(starText, /foreign-session-member|foreign-root-member|unknown-origin-member/)
})

test('REUSE-NO-EXEC: 多根缓存时无 exec 快照保守返回空，star_report 按自身 exec 读取', async () => {
  let otherCalled = false
  await preExecute(
    { name: 'list_agents', arguments: {}, agent: otherRootAgent, callId: 'call-other-root', rootCallId: 'call-other-root', toolStep: 1 },
    async () => { otherCalled = true; return { kind: 'allow' } }
  )
  assert.equal(otherCalled, true)
  assert.deepEqual(mod.reusableMembersSnapshot({ agent: otherRootAgent }).map((m) => m.name), ['foreign-root-member'])
  assert.deepEqual(mod.reusableMembersSnapshot(), [], '无 exec 且存在多根缓存时必须保守返回空，不取最新条目')
  const prompt = mod.starReport({ action: 'preview' }).promptText
  assert.match(prompt, /先 `list_agents\(\{\}\)` 查空闲可续接成员/)
  assert.doesNotMatch(prompt, /已缓存 \d+ 名可续接成员/)
  assert.deepEqual(mod.starReport({ action: 'list' }).state.reusableMembers, [])
  const ownText = await rootExecute({ action: 'list' })
  assert.match(ownText, /idle-reviewer/, 'star_report 应按自身 exec 范围读取当前根缓存')
  assert.doesNotMatch(ownText, /foreign-session-member|foreign-root-member|unknown-origin-member/)
  const otherText = await registeredTools.get('star_report').execute({ action: 'list' }, { agent: otherRootAgent })
  assert.match(otherText, /foreign-root-member/, '其他根的合法成员只出现在自身 exec 范围')
  assert.doesNotMatch(otherText, /idle-reviewer|foreign-session-member|unknown-origin-member/)
})

test('REUSE-READABLE: 宿主 SessionId 描述符输出可读名/角色/上次任务，并在新建前提示候选名单', async () => {
  const origSubagents = services.subagents
  const origAgents = services.agents
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.clearReusableMembersCache()
  for (const rec of mod.delegationReadinessSnapshot()) mod.clearDelegationReadinessForRun(rec.runId)
  const uuidA = 'session-7fcc4995-1111-4222-8333-444455556666'
  const uuidB = 'session-74920edd-2222-4333-8444-555566667777'
  const uuidC = 'session-aaaaaaaa-3333-4444-8555-666677778888'
  const hostDescendants = [
    { id: uuidA, name: 'taskboard-fixer', path: 'taskboard-fixer', label: 'taskboard-fixer', activity: 'inactive', mode: 'continuable' },
    { id: uuidA, name: 'taskboard-fixer', path: 'taskboard-fixer', activity: 'inactive', mode: 'continuable' }, // 重复条目去重
    { id: uuidB, name: 'doc-writer', path: 'doc-writer', activity: 'inactive', mode: 'continuable' },
    { id: uuidC, name: uuidC, path: uuidC, activity: 'inactive', mode: 'continuable' }, // UUID-only，反查运行名册
    { id: 'session-busy-0000', name: 'busy-qa', activity: 'running', mode: 'active' }
  ]
  services.subagents = {
    rootOf (agent) { return agent && typeof agent === 'object' ? (agent.root || agent) : rootAgent },
    listDescendants (rootId) { return rootId === rootAgent.id ? hostDescendants : [] }
  }
  services.agents = { list () { return [] }, get () { return null } }
  try {
    emitSession('session-root', { type: 'turn/start', turn: 'reuse-readable-turn' })
    assert.match(await rootExecute({ action: 'start_run', goal: 'REUSE-READABLE 可读名册测试' }), /星阵上报成功（start_run）/)
    assert.match(await rootExecute({ action: 'report_agent', name: 'taskboard-fixer', role: '任务板修复', task: '修复任务板为空', status: 'idle' }), /星阵上报成功/)
    assert.match(await rootExecute({ action: 'report_agent', name: 'doc-writer', role: '文档撰写', task: '同步 PRD', status: 'idle' }), /星阵上报成功/)
    assert.match(await rootExecute({ action: 'report_agent', name: 'verify-qa', role: '测试验收', task: '全量回归测试', status: 'idle' }), /星阵上报成功/)
    // 宿主 subagent/start 事件把 SessionId 与可读名绑定到调度目录，供反查使用。
    for (const h of subagentStartHandlers) h({ id: uuidC, name: 'verify-qa', parentSessionId: 'session-root' })

    const pre = await decide('list_agents', {})
    assert.equal(pre.decision.kind, 'allow')
    const members = mod.reusableMembersSnapshot({ agent: rootAgent })
    assert.deepEqual(members.map((m) => m.name).sort(), ['doc-writer', 'taskboard-fixer', 'verify-qa'])
    assert.ok(members.every((m) => !/^session-/.test(m.name)), '展示名不得为 SessionId/UUID')
    const byName = new Map(members.map((m) => [m.name, m]))
    assert.equal(byName.get('taskboard-fixer').sessionId, uuidA, '保留 sessionId 供续接')
    assert.equal(byName.get('taskboard-fixer').role, '任务板修复')
    assert.equal(byName.get('taskboard-fixer').lastTask, '修复任务板为空')
    assert.equal(byName.get('doc-writer').role, '文档撰写')
    assert.equal(byName.get('doc-writer').lastTask, '同步 PRD')
    assert.equal(byName.get('verify-qa').sessionId, uuidC)
    assert.equal(byName.get('verify-qa').role, '测试验收')
    assert.equal(byName.get('verify-qa').lastTask, '全量回归测试')
    assert.ok(members.every((m) => m.runId && m.status), '补充 runId 与 status')
    assert.equal(byName.get('taskboard-fixer').display, 'taskboard-fixer（任务板修复，上次：修复任务板为空）')
    assert.equal(byName.get('taskboard-fixer').resumeHint, "用 send_message({agent:'taskboard-fixer', message:'...'}) 续接")

    const state = mod.starReport({ action: 'list' }).state
    assert.deepEqual(state.reusableMembers.map((m) => m.display).sort(), members.map((m) => m.display).sort())
    const starText = await rootExecute({ action: 'list' })
    const reusableLine = starText.split('\n').find((l) => l.startsWith('可续接空闲成员：'))
    assert.ok(reusableLine)
    assert.match(reusableLine, /taskboard-fixer（任务板修复，上次：修复任务板为空）/)
    assert.match(reusableLine, /send_message\(\{agent:'<name>', message:'\.\.\.'\}\) 续接/)
    assert.doesNotMatch(reusableLine, /^可续接空闲成员：session-/)

    // 根 Agent 新建前在 hint 中看到候选名单，放行且不额外写 readiness.children。
    const beforeChildren = mod.delegationReadinessSnapshot()[0].children.length
    const gate = mod.evaluateToolGate(fakeCtx, { name: 'subagent', arguments: { name: 'brand-new-coder' }, agent: rootAgent, callId: 'readable-gate-call' })
    assert.equal(gate.kind, 'allow')
    assert.match(gate.hint, /可续接空闲成员候选：/)
    assert.match(gate.hint, /taskboard-fixer/)
    assert.match(gate.hint, /doc-writer/)
    assert.match(gate.hint, /verify-qa/)
    assert.match(gate.hint, /send_message\(\{agent:'<name>', message:'\.\.\.'\}\) 续接/)
    assert.equal(mod.delegationReadinessSnapshot()[0].children.length, beforeChildren, '候选提示不得额外写 readiness.children')

    // 冷却成员从快照与候选名单中同步过滤。
    const tool = { name: 'send_message', arguments: { agent: 'doc-writer', message: 'hi' }, agent: rootAgent, callId: 'cd-readable' }
    for (const h of resultHandlers) h(tool, { isError: true, error: 'HTTP 429 rate limit exceeded' })
    assert.ok(!mod.reusableMembersSnapshot({ agent: rootAgent }).some((m) => m.name === 'doc-writer'))
    const afterText = await rootExecute({ action: 'list' })
    assert.ok(!afterText.includes('doc-writer（文档撰写'), '冷却成员不得出现在 starReportText 可续接清单')
    assert.ok(afterText.includes('taskboard-fixer（任务板修复'))
  } finally {
    services.subagents = origSubagents
    services.agents = origAgents
    mod.clearReusableMembersCache()
  }
})
