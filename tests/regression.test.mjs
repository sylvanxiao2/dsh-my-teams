import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import http from 'node:http'

const tmp = mkdtempSync(join(tmpdir(), 'my-teams-test-'))
process.env.USERPROFILE = tmp
process.env.HOME = tmp

const mod = await import('../index.js')

// 版本/标题断言从导出常量派生，避免升级版本时批量改写测试字面量。
const PROTOCOL_VERSION = mod.PROTOCOL_VERSION
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const PROMPT_TITLE = '## 星阵 · 动态编队协议（v' + PROTOCOL_VERSION + ' · 自动启用）'
const PROMPT_TITLE_RE = new RegExp('^' + escapeRegex(PROMPT_TITLE) + '$', 'm')
const LEGACY_PROTOCOL_VERSIONS = ['3.11', '3.10', '3.9', '3.8', '3.7'].filter((v) => v !== PROTOCOL_VERSION)
const routes = new Map()
let promptSection = null
const fakeHost = { enabled: false, allowed: [] }
const fakeCatalog = {
  default: { provider: 'p-a', model: 'm-strong' },
  groups: [
    {
      id: 'p-a',
      name: 'Provider A',
      models: [
        { id: 'm-strong', name: 'Strong', reasoning: { defaultEffort: 'high', efforts: [{ id: 'high', name: 'High' }, { id: 'low', name: 'Low' }] } },
        { id: 'm-standard', name: 'Standard', reasoning: { defaultEffort: 'medium', efforts: [{ id: 'medium', name: 'Medium' }] } }
      ]
    },
    { id: 'p-b', name: 'Provider B', models: [{ id: 'm-cheap', name: 'Cheap' }] }
  ]
}
const fakeServices = {
  modelController: { async catalog () { return fakeCatalog } },
  subagentModelSelection: {
    get enabled () { return fakeHost.enabled },
    allowedRoutes () { return fakeHost.enabled ? fakeHost.allowed : undefined },
    defaultRoute () { return undefined }
  }
}
const fakeCtx = {
  get (name) { return fakeServices[name] },
  inject (deps, cb) {
    cb({
      effect (fn) { return fn() },
      webServer: { register (route) { routes.set(route.path, route.handler) } },
      systemPrompt: { section (section) { promptSection = section } }
    })
  }
}
mod.apply(fakeCtx)

const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname
  const handler = routes.get(pathname)
  if (!handler) { res.writeHead(404); res.end(); return }
  await handler(req, res)
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${server.address().port}`

async function team (body) {
  const res = await fetch(base + '/plugins/my-teams/team', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  return res.json()
}

async function models () {
  return fetch(base + '/plugins/my-teams/models').then((r) => r.json())
}

function promptText () {
  return promptSection.text()
}

test('D-01: 显式指定方法论启动时不出现「置信度 null」', async () => {
  const res = await team({ action: 'start_run', goal: '实现一个可回滚的插件修复', playbookId: 'software-engineering' })
  assert.equal(res.ok, true)
  const run = res.state.runs[0]
  assert.equal(run.playbookId, 'software-engineering')
  assert.equal(run.playbookSource, 'user')
  assert.equal(run.confidence, null)
  assert.match(run.decision, /用户指定方法论「软件工程」/)
  assert.doesNotMatch(run.decision, /null/i)
  assert.doesNotMatch(run.logs.map((x) => x.text).join('\n'), /置信度 null/i)
})

test('D-02: 真实干预进入待处理队列，注入提示词并可确认处理', async () => {
  const sent = await team({ action: 'intervene', text: '测试改用经济模型' })
  assert.equal(sent.ok, true)
  const run = sent.state.runs[0]
  assert.equal(run.pendingInterventions.length, 1)
  const item = run.pendingInterventions[0]
  assert.match(item.id, /^iv-/)
  assert.equal(item.text, '测试改用经济模型')
  assert.match(sent.message, /待处理队列/)
  assert.match(sent.message, /ack_intervention/)

  assert.match(promptText(), /待处理的用户干预（最高优先级，必须执行）/)
  assert.match(promptText(), /测试改用经济模型/)
  assert.match(promptText(), new RegExp(item.id))

  const pending = await team({ action: 'pending_interventions' })
  assert.equal(pending.ok, true)
  assert.equal(pending.interventions.length, 1)
  assert.equal(pending.interventions[0].id, item.id)

  const acked = await team({ action: 'ack_intervention', id: item.id })
  assert.equal(acked.ok, true)
  const after = acked.state.runs[0]
  assert.equal(after.pendingInterventions.length, 0)
  assert.doesNotMatch(promptText(), /测试改用经济模型/)
  assert.match(after.logs.map((x) => x.text).join('\n'), /主 Agent 已确认处理用户干预：测试改用经济模型/)
})

test('D-02: 无运行时报错，结束后清空待处理干预', async () => {
  await team({ action: 'intervene', text: '结束前待处理' })
  const finished = await team({ action: 'finish_run', summary: '测试运行结束' })
  assert.equal(finished.ok, true)
  assert.equal(finished.state.runs[0].status, 'done')
  assert.equal(finished.state.runs[0].pendingInterventions.length, 0)
  assert.doesNotMatch(promptText(), /待处理的用户干预/)

  const noRun = await team({ action: 'intervene', text: '没有运行时的干预' })
  assert.equal(noRun.ok, false)
  assert.match(noRun.message, /没有进行中的团队运行/)
})

test('D-06: 选用此方法论打开新建弹窗并预选方法论', () => {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(source, /openNewTeam\(currentPb\.id\)/)
  assert.match(source, /function openNewTeam \(playbookId\) \{\s*setNewPb\(playbookId \|\| 'auto'\)\s*setNewTeamOpen\(true\)/)
  assert.match(source, /value: newPb/)
  assert.doesNotMatch(source, /onClick: \(\) => \{ setGoal\(''\); setChosenPb\(currentPb\.id\); setTab\('live'\) \}/)
})

test('SESS-CONC-PANEL: 双会话并发下真实 live 面板渲染共享建议并发 2/2 与活动 2（两会话 UI 摘要一致，不把 maxConcurrent 当每会话配额）', async () => {
  // 真实回归数据来自 SESS-CONC-01 的部署契约：A/B 各 1 个 active（全局 base=2, activeCount=2），
  // 第三个调用已被并发门禁拒绝，前端应从同一 delegation.scheduling 派生摘要而非自行按会话放大。
  const policy = { maxAgents: 8, maxConcurrent: 2, budgetK: 100, modelTiers: {}, methodologyPolicy: 'smart' }
  const runA = {
    id: 'run-shared-A', sessionId: 'sess-shared-A', status: 'running', goal: '双会话共享上限 A', decision: '',
    agents: [{ name: 'SC-worker-A', role: 'coder', status: 'running', task: 'A 任务' }], tasks: []
  }
  const runB = {
    id: 'run-shared-B', sessionId: 'sess-shared-B', status: 'running', goal: '双会话共享上限 B', decision: '',
    agents: [{ name: 'SC-worker-B', role: 'coder', status: 'running', task: 'B 任务' }], tasks: []
  }
  const sharedScheduling = {
    baseConcurrency: 2,
    effectiveConcurrency: 2,
    concurrencyLimit: 2,
    activeCount: 2,
    activeSubagents: [
      { key: 'sc-child-A', childId: 'sc-child-A', parentSessionId: 'sess-shared-A', name: 'SC-worker-A', provider: 'plain-A', model: 'mA' },
      { key: 'sc-child-B', childId: 'sc-child-B', parentSessionId: 'sess-shared-B', name: 'SC-worker-B', provider: 'plain-B', model: 'mB' }
    ],
    pendingCount: 0,
    activeTracking: true,
    workbuddy: false,
    lastRoute: null,
    cooldowns: [], routeCooldowns: [], routeCooldownCount: 0,
    contextExhausted: [], contextExhaustedCount: 0,
    quotaNotices: [], quotaNoticeCount: 0,
    events: [], totalRateLimits: 0, lastRateLimitAt: 0,
    hint: ''
  }
  const stateFor = (self, other) => ({
    currentRunId: self.id,
    runs: [self, other],
    roster: { currentRunId: self.id, currentMembers: self.agents, historyMembers: [] },
    delegation: { readiness: [], scheduling: sharedScheduling },
    playbooks: [], constitution: [], policy
  })
  const harnessA = createPanelHarness({ sessionId: 'sess-shared-A', getState: () => stateFor(runA, runB) })
  const harnessB = createPanelHarness({ sessionId: 'sess-shared-B', getState: () => stateFor(runB, runA) })
  await harnessA.flush(4)
  await harnessB.flush(4)
  const summaryA = harnessA.findByClass('mtp-sched-summary')
  const summaryB = harnessB.findByClass('mtp-sched-summary')
  assert.equal(summaryA.length, 1, 'A 会话 live 面板应渲染一条调度摘要')
  assert.equal(summaryB.length, 1, 'B 会话 live 面板应渲染一条调度摘要')
  const textA = harnessA.textOf(summaryA[0]).replace(/\s+/g, ' ').trim()
  const textB = harnessB.textOf(summaryB[0]).replace(/\s+/g, ' ').trim()
  assert.equal(textA, textB, 'A/B 面板共享同一 scheduling，摘要应一致')
  assert.equal(textA, '建议并发 2/2 · 活动子 Agent 2 个 · 429 冷却 0 项 · 上下文超限 0 项')
  assert.ok(!/NaN|undefined/.test(textA))
  assert.ok(!textA.includes('超过建议并发'), '恰好满载不应误报超限')

  // 只显示本会话的 1 名成员卡，但摘要仍来自跨会话共享的 activeCount/baseConcurrency。
  assert.equal(harnessA.findByClass('mtp-agent').length, 1)
  assert.equal(harnessB.findByClass('mtp-agent').length, 1)
  assert.ok(harnessA.textOf(harnessA.findByClass('mtp-agent')[0]).includes('SC-worker-A'))
  assert.ok(harnessB.textOf(harnessB.findByClass('mtp-agent')[0]).includes('SC-worker-B'))
  assert.ok(!harnessA.textOf(harnessA.findByClass('mtp-agent')[0]).includes('SC-worker-B'))
  assert.ok(!harnessB.textOf(harnessB.findByClass('mtp-agent')[0]).includes('SC-worker-A'))
})

test('MODEL-01: Host 未启用模型选择时仍返回完整目录，提示词不要求传模型参数', async () => {
  fakeHost.enabled = false
  fakeHost.allowed = []
  const catalog = await models()
  assert.equal(catalog.ok, true)
  assert.equal(catalog.selection.enabled, false)
  assert.equal(catalog.routes.length, 4)
  assert.ok(catalog.routes.every((r) => r.available === false))
  assert.match(catalog.error, /未启用子 Agent 模型选择/)
  const prompt = promptText()
  assert.match(prompt, /不要传 `provider` \/ `model` \/ `reasoning_effort`/)
  assert.match(prompt, /继承父 Agent 当前路由/)
  assert.doesNotMatch(prompt, /显式传入 `provider` \/ `model` \/ `reasoning_effort`/)
  assert.match(prompt, /模型档位偏好（Host 当前未启用/)
})

test('MODEL-02: Host 未启用时预算与模型档位偏好仍可保存', async () => {
  fakeHost.enabled = false
  fakeHost.allowed = []
  const res = await team({
    action: 'update_policy',
    budgetK: 123,
    modelTiers: { strong: 'p-a/m-strong · high', standard: 'p-a/m-standard · medium', economy: 'p-b/m-cheap' }
  })
  assert.equal(res.ok, true)
  assert.equal(res.state.policy.budgetK, 123)
  assert.equal(res.state.policy.modelTiers.strong, 'p-a/m-strong · high')
  assert.equal(res.state.policy.modelTiers.economy, 'p-b/m-cheap')
  assert.match(promptText(), /强推理=p-a\/m-strong · high/)
  assert.match(promptText(), /Host 当前未启用子 Agent 模型选择，尚未生效/)
})

test('MODEL-03: Host 启用时只标记白名单路由可用，提示词要求显式传模型参数', async () => {
  fakeHost.enabled = true
  fakeHost.allowed = [{ provider: 'p-a', model: 'm-strong' }]
  const catalog = await models()
  assert.equal(catalog.ok, true)
  assert.equal(catalog.selection.enabled, true)
  assert.equal(catalog.selection.hasAllowedRoutes, true)
  assert.equal(catalog.selection.allowedCount, 1)
  assert.equal(catalog.selection.availableCount, 2)
  assert.equal(catalog.routes.filter((r) => r.available).length, 2)
  assert.ok(catalog.routes.filter((r) => r.available).every((r) => r.provider === 'p-a' && r.model === 'm-strong'))
  const prompt = promptText()
  assert.match(prompt, /显式传入 `provider` \/ `model` \/ `reasoning_effort`/)
  assert.match(prompt, /必须来自 Host 允许的子 Agent 路由/)
  assert.doesNotMatch(prompt, /不要传 `provider`/)
  assert.match(prompt, /模型档位：强推理=/)
  fakeHost.enabled = false
  fakeHost.allowed = []
})

test('ORCH-01: 协议要求并行委派、隔离历史空闲成员并如实上报状态', () => {
  const prompt = promptText()
  assert.match(prompt, PROMPT_TITLE_RE)
  for (const legacy of LEGACY_PROTOCOL_VERSIONS) assert.doesNotMatch(prompt, new RegExp('v' + escapeRegex(legacy)))
  assert.match(prompt, /委派前置指令（最优先，极简照做）/)
  assert.match(prompt, /未先 `start_run` 的 `subagent` 调用会被运行时拒绝/)
  assert.match(prompt, /复杂任务不得跳过编队由主 Agent 单独完成/)
  assert.match(prompt, /必须并行委派（必须执行）/)
  assert.match(prompt, /同一条助手消息内一次性发起所有可并行的 `subagent` 调用/)
  assert.match(prompt, /不得独自包揽全部实现/)
  assert.match(prompt, /主 Agent 只调度、拆解、协调、验收与汇报/)
  assert.match(prompt, /429 感知调度/)
  assert.match(prompt, /历史成员不算本次团队/)
  assert.match(prompt, /此前保留的「可续接」子 Agent 默认处于空闲，不是本次运行成员/)
  assert.match(prompt, /list_agents/)
  assert.match(prompt, /send_message/)
  assert.match(prompt, /复用/)
  assert.match(prompt, /先.*新建|无匹配|无适配/)
  assert.match(prompt, /状态如实上报/)
  assert.match(prompt, /只有实际在执行的子 Agent 才可上报 `status:"running"`/)
  assert.match(prompt, /缺口才在同一条助手消息内一次性发起|先复用后新建/)
})

test('POLICY-01: 默认 smart 策略下 start_run 自动匹配并绑定方法论，run 记录策略快照', async () => {
  const listed = await team({ action: 'list' })
  assert.equal(listed.ok, true)
  assert.equal(listed.state.protocolVersion, PROTOCOL_VERSION)
  assert.equal(listed.state.policy.methodologyPolicy, 'smart')
  assert.equal(listed.state.policy.bindPlaybookByDefault, false)

  const res = await team({ action: 'start_run', goal: '实现一个可回滚的插件修复' })
  assert.equal(res.ok, true)
  const run = res.state.runs[0]
  assert.equal(run.playbookId, 'software-engineering')
  assert.equal(run.playbookSource, 'matched')
  assert.ok(typeof run.confidence === 'number' && run.confidence > 0)
  assert.equal(run.methodologyPolicy, 'smart')

  const miss = await team({ action: 'start_run', goal: '今天天气很好，出去散步' })
  assert.equal(miss.ok, true)
  assert.equal(miss.state.runs[0].playbookId, null)
  assert.equal(miss.state.runs[0].playbookSource, null)
  assert.equal(miss.state.runs[0].methodologyPolicy, 'smart')
})

test('POLICY-02: free 策略默认不自动匹配，显式 autoMatch:true 才匹配', async () => {
  const set = await team({ action: 'update_policy', methodologyPolicy: 'free' })
  assert.equal(set.ok, true)
  assert.equal(set.state.policy.methodologyPolicy, 'free')
  assert.equal(set.state.policy.bindPlaybookByDefault, false)

  const res = await team({ action: 'start_run', goal: '实现一个可回滚的插件修复' })
  assert.equal(res.ok, true)
  assert.equal(res.state.runs[0].playbookId, null)
  assert.equal(res.state.runs[0].playbookSource, null)
  assert.equal(res.state.runs[0].methodologyPolicy, 'free')

  const explicit = await team({ action: 'start_run', goal: '实现一个可回滚的插件修复', autoMatch: true })
  assert.equal(explicit.ok, true)
  assert.equal(explicit.state.runs[0].playbookId, 'software-engineering')
  assert.equal(explicit.state.runs[0].playbookSource, 'matched')
  assert.equal(explicit.state.runs[0].methodologyPolicy, 'free')

  const again = await team({ action: 'update_policy', methodologyPolicy: 'smart' })
  assert.equal(again.ok, true)
})

test('POLICY-03: bind 策略自动匹配命中则绑定，匹配不到或 autoMatch:false 拒绝，显式 playbookId 放行', async () => {
  const set = await team({ action: 'update_policy', methodologyPolicy: 'bind' })
  assert.equal(set.ok, true)
  assert.equal(set.state.policy.methodologyPolicy, 'bind')
  assert.equal(set.state.policy.bindPlaybookByDefault, true)

  const hit = await team({ action: 'start_run', goal: '实现一个可回滚的插件修复' })
  assert.equal(hit.ok, true)
  assert.equal(hit.state.runs[0].playbookId, 'software-engineering')
  assert.equal(hit.state.runs[0].playbookSource, 'matched')
  assert.equal(hit.state.runs[0].methodologyPolicy, 'bind')

  const miss = await team({ action: 'start_run', goal: '今天天气很好，出去散步' })
  assert.equal(miss.ok, false)
  assert.match(miss.message, /绑定一套方法论/)
  assert.match(miss.message, /playbookId/)
  assert.match(miss.message, /调整.*策略/)

  const noAuto = await team({ action: 'start_run', goal: '实现一个可回滚的插件修复', autoMatch: false })
  assert.equal(noAuto.ok, false)
  assert.match(noAuto.message, /绑定一套方法论/)

  const explicit = await team({ action: 'start_run', goal: '今天天气很好，出去散步', playbookId: 'general-writing' })
  assert.equal(explicit.ok, true)
  assert.equal(explicit.state.runs[0].playbookId, 'general-writing')
  assert.equal(explicit.state.runs[0].playbookSource, 'user')
  assert.equal(explicit.state.runs[0].confidence, null)
  assert.equal(explicit.state.runs[0].methodologyPolicy, 'bind')

  const reset = await team({ action: 'update_policy', methodologyPolicy: 'smart' })
  assert.equal(reset.ok, true)
})

test('POLICY-04: update_policy 三策略同步旧布尔字段，methodologyPolicy 优先，normalize 兼容旧状态', async () => {
  let res = await team({ action: 'update_policy', bindPlaybookByDefault: true })
  assert.equal(res.ok, true)
  assert.equal(res.state.policy.methodologyPolicy, 'bind')
  assert.equal(res.state.policy.bindPlaybookByDefault, true)

  res = await team({ action: 'update_policy', bindPlaybookByDefault: false })
  assert.equal(res.ok, true)
  assert.equal(res.state.policy.methodologyPolicy, 'smart')
  assert.equal(res.state.policy.bindPlaybookByDefault, false)

  res = await team({ action: 'update_policy', methodologyPolicy: 'free', bindPlaybookByDefault: true })
  assert.equal(res.ok, true)
  assert.equal(res.state.policy.methodologyPolicy, 'free')
  assert.equal(res.state.policy.bindPlaybookByDefault, false)

  res = await team({ action: 'update_policy', methodologyPolicy: 'bind', bindPlaybookByDefault: false })
  assert.equal(res.ok, true)
  assert.equal(res.state.policy.methodologyPolicy, 'bind')
  assert.equal(res.state.policy.bindPlaybookByDefault, true)

  const legacyFalse = mod.normalize({ teams: [], policy: { bindPlaybookByDefault: false } })
  assert.equal(legacyFalse.policy.methodologyPolicy, 'smart')
  assert.equal(legacyFalse.policy.bindPlaybookByDefault, false)
  const legacyTrue = mod.normalize({ teams: [], policy: { bindPlaybookByDefault: true } })
  assert.equal(legacyTrue.policy.methodologyPolicy, 'bind')
  assert.equal(legacyTrue.policy.bindPlaybookByDefault, true)
  const missing = mod.normalize({ teams: [] })
  assert.equal(missing.policy.methodologyPolicy, 'smart')
  assert.equal(missing.policy.bindPlaybookByDefault, false)
  const explicit = mod.normalize({ teams: [], policy: { methodologyPolicy: 'free', bindPlaybookByDefault: true } })
  assert.equal(explicit.policy.methodologyPolicy, 'free')
  assert.equal(explicit.policy.bindPlaybookByDefault, false)

  res = await team({ action: 'update_policy', methodologyPolicy: 'smart' })
  assert.equal(res.ok, true)
})

test(`POLICY-05: 提示段含 v${PROTOCOL_VERSION}、三策略文案与智能模式指导并保留既有锚点；client 渲染三选项`, async () => {
  let prompt = promptText()
  assert.match(prompt, PROMPT_TITLE_RE)
  for (const legacy of LEGACY_PROTOCOL_VERSIONS) assert.doesNotMatch(prompt, new RegExp('v' + escapeRegex(legacy)))
  assert.match(prompt, /方法论策略：智能模式（根据任务情况智能选择）/)
  assert.match(prompt, /主 Agent 依据任务目标、复杂度、跨角色协作需要/)
  assert.match(prompt, /智能选择匹配方法论或自由编队，不得牵强套用，也不得要求用户选择/)
  assert.match(prompt, /### 方法论库（主 Agent 依据任务目标、复杂度、跨角色协作需要/)
  assert.match(prompt, /未命中回退自由编队/)
  // 保留既有协议锚点
  assert.match(prompt, /委派前置指令（最优先，极简照做）/)
  assert.match(prompt, /`start_run`/)
  assert.match(prompt, /必须并行委派（必须执行）/)
  assert.match(prompt, /429 感知调度/)
  assert.match(prompt, /自动只读代码审查/)
  assert.match(prompt, /运行时硬门禁（主 Agent 只调度，不亲自执行）/)

  await team({ action: 'update_policy', methodologyPolicy: 'free' })
  prompt = promptText()
  assert.match(prompt, /方法论策略：自由编队（不强制绑定，宪法生效）/)
  assert.match(prompt, /默认不自动匹配（除非显式传 `autoMatch:true`）/)
  await team({ action: 'update_policy', methodologyPolicy: 'bind' })
  prompt = promptText()
  assert.match(prompt, /方法论策略：每次运行必须选一套方法论/)
  assert.match(prompt, /匹配不到（或 `autoMatch:false` 且未显式指定）则拒绝/)
  await team({ action: 'update_policy', methodologyPolicy: 'smart' })

  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(source, /'智能模式（根据任务情况智能选择）'/)
  assert.match(source, /'自由编队（不强制绑定，宪法生效）'/)
  assert.match(source, /'每次运行必须选一套方法论'/)
  assert.match(source, /value: policyValueOf\(d\)/)
  assert.match(source, /methodologyPolicy: policyValue,/)
  assert.match(source, /bindPlaybookByDefault: policyValue === 'bind'/)
  assert.match(source, /return d && d\.bindPlaybookByDefault === true \? 'bind' : 'smart'/)
})

function extractClientFn (name, depNames, depValues) {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const start = source.indexOf('function ' + name + ' (')
  assert.ok(start >= 0, 'client.js 应包含函数 ' + name)
  const open = source.indexOf('{', start)
  let depth = 0
  let end = -1
  for (let j = open; j < source.length; j++) {
    const ch = source[j]
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) { end = j + 1; break }
    }
  }
  assert.ok(end > 0, '无法定位函数 ' + name + ' 的结束位置')
  const code = source.slice(start, end)
  if (Array.isArray(depNames)) {
    return new Function(...depNames, 'return (' + code + ')')(...(depValues || []))
  }
  return new Function('return (' + code + ')')()
}

test('LIVE-01: 真实 running 运行（2 名成员）时标题/状态/成员数不再显示尚未启动编队', () => {
  const deriveLiveView = extractClientFn('deriveLiveView')
  const deriveViewStatus = extractClientFn('deriveViewStatus')
  const active = {
    id: 'run-live', status: 'running', goal: '实现星阵智能模式',
    decision: '启动编队：并行实现与测试。',
    agents: [{ name: 'coder', role: '实现工程师' }, { name: 'tester', role: '测试工程师' }],
    tasks: [{ id: 't1', status: 'running' }, { id: 't2', status: 'pending' }]
  }
  const view = null
  const liveRun = deriveLiveView(view, active)
  assert.equal(liveRun, active)
  assert.equal(deriveViewStatus(view, liveRun), 'running')
  assert.equal(active.agents.length, 2)

  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(source, /const liveRun = deriveLiveView\(view, active\)/)
  assert.match(source, /const viewStatus = deriveViewStatus\(view, liveRun\)/)
  assert.match(source, /'目标：' \+ \(liveRun\.goal \|\| ''\)/)
  assert.match(source, /richText\(liveRun\.desc \|\| liveRun\.decision \|\| '主 Agent 正在规划…'\)/)
  assert.match(source, /richText\(liveRun\.decision \|\| '主 Agent 正在规划…'\)/)
  assert.match(source, /viewStatus === 'running'/)
})

test('LIVE-02: 真实 0 成员运行仍告警；演示 view 与无运行状态不回归', () => {
  const deriveLiveView = extractClientFn('deriveLiveView')
  const deriveViewStatus = extractClientFn('deriveViewStatus')
  const zero = { id: 'run-zero', status: 'running', goal: '等待委派', agents: [] }
  const liveRun = deriveLiveView(null, zero)
  assert.equal(liveRun, zero)
  assert.equal(deriveViewStatus(null, liveRun), 'running')
  assert.equal(liveRun.agents.length, 0)
  assert.equal(deriveLiveView(null, null), null)
  assert.equal(deriveViewStatus(null, null), 'idle')
  const demoView = { status: 'done', goal: '演示目标', agents: {} }
  assert.equal(deriveLiveView(demoView, zero), null)
  assert.equal(deriveViewStatus(demoView, null), 'done')

  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(source, /const showZeroAlert = !view && liveActive && currentMembers\.length === 0/)
  assert.match(source, /const shownAgents = view \? agentList : currentMembers/)
})

test('BUDGET-01: 预算上限从 100 成功改为其它值并回读，提示词同步更新', async () => {
  const init = await team({ action: 'update_policy', budgetK: 100 })
  assert.equal(init.ok, true)
  const before = await team({ action: 'list' })
  assert.equal(before.state.policy.budgetK, 100)

  const saved = await team({ action: 'update_policy', budgetK: 250 })
  assert.equal(saved.ok, true)
  assert.equal(saved.state.policy.budgetK, 250)
  assert.match(promptText(), /预算参考 250k token/)

  const reread = await team({ action: 'list' })
  assert.equal(reread.state.policy.budgetK, 250)
  assert.equal(reread.state.promptText.includes('预算参考 250k token'), true)

  const reset = await team({ action: 'update_policy', budgetK: 100 })
  assert.equal(reset.ok, true)
  assert.equal(reset.state.policy.budgetK, 100)
})

test('BUDGET-02: 过期 baseUpdatedAt 返回冲突旧策略，用最新 updatedAt 重试成功且保留用户输入', async () => {
  const base = await team({ action: 'update_policy', budgetK: 120 })
  assert.equal(base.ok, true)
  const staleBase = base.state.updatedAt

  // 活跃运行更新状态，使客户端手里的 updatedAt 过期
  const started = await team({ action: 'start_run', goal: '实现插件预算保存测试', playbookId: 'software-engineering' })
  assert.equal(started.ok, true)

  const draft = {
    budgetK: 321, maxAgents: 6, maxConcurrent: 3,
    methodologyPolicy: 'free', bindPlaybookByDefault: false
  }
  const conflict = await team(Object.assign({ action: 'update_policy', baseUpdatedAt: staleBase }, draft))
  assert.equal(conflict.ok, false)
  assert.equal(conflict.conflict, true)
  assert.equal(conflict.state.policy.budgetK, 120) // 服务端仍为旧策略，草稿未落入

  // 客户端应保留草稿并用冲突响应里最新的 updatedAt 自动重试
  const retried = await team(Object.assign({ action: 'update_policy', baseUpdatedAt: conflict.state.updatedAt }, draft))
  assert.equal(retried.ok, true)
  assert.equal(retried.state.policy.budgetK, 321)
  assert.equal(retried.state.policy.maxAgents, 6)
  assert.equal(retried.state.policy.maxConcurrent, 3)
  assert.equal(retried.state.policy.methodologyPolicy, 'free')
  assert.equal(retried.state.policy.bindPlaybookByDefault, false)

  const reread = await team({ action: 'list' })
  assert.equal(reread.state.policy.budgetK, 321)
  assert.match(promptText(), /预算参考 321k token/)
  assert.match(promptText(), /方法论策略：自由编队/)

  const restore = await team({ action: 'update_policy', budgetK: 100, maxAgents: 8, maxConcurrent: 4, methodologyPolicy: 'smart' })
  assert.equal(restore.ok, true)
})

test('BUDGET-03: 客户端冲突仅自动重试一次并保留草稿；失败响应不覆盖草稿；/models 不阻塞保存', async () => {
  const shouldApplyState = extractClientFn('shouldApplyState')
  const nextConflictRetry = extractClientFn('nextConflictRetry')
  const opts = { preserveDraft: true, retryConflict: true }
  const conflictRes = {
    ok: false, conflict: true, message: '配置已在别处更新，请刷新后再操作。',
    state: { updatedAt: 'T2', policy: { budgetK: 100 } }
  }

  // 冲突/失败响应不应用服务端策略到草稿；成功才应用；其它 action 保持原行为
  assert.equal(shouldApplyState('update_policy', conflictRes, opts), false)
  assert.equal(shouldApplyState('update_policy', { ok: false, message: '校验失败', state: { updatedAt: 'T2', policy: { budgetK: 100 } } }, opts), false)
  assert.equal(shouldApplyState('update_policy', { ok: true, state: { updatedAt: 'T3', policy: { budgetK: 321 } } }, opts), true)
  assert.equal(shouldApplyState('start_run', { ok: false, state: { updatedAt: 'T2' } }, opts), true)
  assert.equal(shouldApplyState('update_policy', null, opts), false)

  // 仅冲突、仅 update_policy、仅未重试过时才返回重试基线
  assert.equal(nextConflictRetry('update_policy', conflictRes, opts, false), 'T2')
  assert.equal(nextConflictRetry('update_policy', conflictRes, opts, true), null)
  assert.equal(nextConflictRetry('update_policy', { ok: false, state: { updatedAt: 'T2' } }, opts, false), null)
  assert.equal(nextConflictRetry('start_run', conflictRes, opts, false), null)
  assert.equal(nextConflictRetry('update_policy', conflictRes, {}, false), null)

  // 模拟 client api() 保存流程：草稿 321，首次冲突不覆盖，自动用 T2 重试一次，保留用户输入
  let draft = { budgetK: 321, maxAgents: 6, maxConcurrent: 3, methodologyPolicy: 'free' }
  const requests = []
  const runApiLike = async (extra, responses, initialBase) => {
    const send = (baseUpdatedAt, retried) => {
      const payload = Object.assign({ action: 'update_policy', baseUpdatedAt }, extra)
      requests.push(payload)
      const res = responses[requests.length - 1]
      return Promise.resolve({ json: () => Promise.resolve(res) }).then((r) => r.json()).then((res2) => {
        const retryBase = nextConflictRetry('update_policy', res2, opts, retried)
        if (retryBase) return send(retryBase, true)
        if (shouldApplyState('update_policy', res2, opts)) draft = res2.state.policy
        return res2
      })
    }
    return send(initialBase, false)
  }
  const finalOk = await runApiLike({ budgetK: 321, maxAgents: 6, maxConcurrent: 3, methodologyPolicy: 'free' }, [
    conflictRes,
    { ok: true, message: '策略已更新。', state: { updatedAt: 'T3', policy: { budgetK: 321, maxAgents: 6, maxConcurrent: 3, methodologyPolicy: 'free', bindPlaybookByDefault: false } } }
  ], 'T1')
  assert.equal(finalOk.ok, true)
  assert.equal(requests.length, 2)
  assert.equal(requests[0].baseUpdatedAt, 'T1')
  assert.equal(requests[0].budgetK, 321)
  assert.equal(requests[1].baseUpdatedAt, 'T2')
  assert.equal(requests[1].budgetK, 321)
  assert.equal(requests[1].maxAgents, 6)
  assert.equal(draft.budgetK, 321)

  // 重试后仍冲突：只再请求一次，最终失败时不覆盖草稿
  draft = { budgetK: 321 }
  requests.length = 0
  const finalFail = await runApiLike({ budgetK: 321 }, [conflictRes, conflictRes], 'T1')
  assert.equal(finalFail.ok, false)
  assert.equal(requests.length, 2)
  assert.equal(draft.budgetK, 321)

  // 源码锚点：保存走 preserveDraft/retryConflict；/models 加载或失败不阻塞保存按钮
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(source, /\}, \{ preserveDraft: true, retryConflict: true \}\)/)
  assert.match(source, /disabled: busy \|\| blocking, onClick: savePolicy/)
  assert.doesNotMatch(source, /disabled: busy \|\| loading \|\| blocking/)
  assert.match(source, /const blocking = enabled && issues\.length > 0/)
  assert.match(source, /const send = \(baseUpdatedAt, retried\) => fetch/)
  assert.match(source, /if \(shouldApplyState\(action, res, opts\)\)/)

  // 模型目录失败/未启用时校验直接放行（不阻塞预算与运行护栏保存）；已启用时仍校验白名单
  const resolveTierValue = extractClientFn('resolveTierValue')
  const policyRouteIssues = extractClientFn('policyRouteIssues',
    ['resolveTierValue', 'TIER_LABEL'],
    [resolveTierValue, { strong: '强推理', standard: '标准', economy: '经济' }])
  const tiersAll = { modelTiers: { strong: 'p-a/m', standard: 'p-a/m', economy: 'p-a/m' } }
  assert.deepEqual(policyRouteIssues(tiersAll, { ok: false, error: '读取失败', routes: [] }), [])
  assert.deepEqual(policyRouteIssues(tiersAll, { ok: true, selection: { enabled: false }, routes: [] }), [])
  assert.deepEqual(policyRouteIssues(tiersAll, { ok: true, selection: { enabled: true }, routes: [{ label: 'p-a/m', available: true }] }), [])
  const badTiers = { modelTiers: { strong: 'p-b/other', standard: 'p-a/m', economy: 'p-a/m' } }
  const issues = policyRouteIssues(badTiers, { ok: true, selection: { enabled: true }, routes: [{ label: 'p-a/m', available: true }] })
  assert.equal(issues.length, 1)
  assert.match(issues[0], /强推理档/)
})

test('BUDGET-04: 服务端 update_policy 严格校验预算/护栏，非法输入明确失败且状态与磁盘不变，合法值写入', async () => {
  const init = await team({ action: 'update_policy', budgetK: 137, maxAgents: 8, maxConcurrent: 4, methodologyPolicy: 'smart' })
  assert.equal(init.ok, true)
  const dataPath = join(tmp, '.dsh', 'my-teams.json')
  const disk = () => readFileSync(dataPath, 'utf8')
  const beforeDisk = disk()
  const before = await team({ action: 'list' })

  // 非法输入：明确失败、返回既有 state，状态/updatedAt/磁盘均不变（不再静默回退旧值 100/137）
  for (const bad of [2000, 0, 150.5, '', 100000, 'abc', 4, 1001, -5, true, null]) {
    const res = await team({ action: 'update_policy', budgetK: bad })
    assert.equal(res.ok, false, 'budgetK=' + JSON.stringify(bad))
    assert.equal(res.message, '预算上限需为 5–1000 的整数（单位 k token）。')
    assert.equal(res.state.policy.budgetK, 137)
    const reread = await team({ action: 'list' })
    assert.equal(reread.state.policy.budgetK, 137)
    assert.equal(reread.state.updatedAt, before.state.updatedAt)
    assert.equal(disk(), beforeDisk)
  }

  // 护栏字段非法同样明确失败，且与合法字段同传时不会部分落库
  const badAgents = await team({ action: 'update_policy', budgetK: 200, maxAgents: 0 })
  assert.equal(badAgents.ok, false)
  assert.equal(badAgents.message, '最大子 Agent 需为 1–32 的整数。')
  const badConcurrent = await team({ action: 'update_policy', maxConcurrent: 9 })
  assert.equal(badConcurrent.ok, false)
  assert.equal(badConcurrent.message, '最大并发需为 1–8 的整数。')
  const untouched = await team({ action: 'list' })
  assert.equal(untouched.state.policy.budgetK, 137)
  assert.equal(untouched.state.updatedAt, before.state.updatedAt)
  assert.equal(disk(), beforeDisk)

  // 合法整数 137 真实写入内存/磁盘并同步提示词
  const saved = await team({ action: 'update_policy', budgetK: 137 })
  assert.equal(saved.ok, true)
  assert.equal(saved.message, '策略已更新。')
  assert.equal(saved.state.policy.budgetK, 137)
  assert.equal((await team({ action: 'list' })).state.policy.budgetK, 137)
  assert.equal(JSON.parse(disk()).policy.budgetK, 137)
  assert.match(promptText(), /预算参考 137k token/)

  // 边界值 5 / 1000 合法
  assert.equal((await team({ action: 'update_policy', budgetK: 5 })).state.policy.budgetK, 5)
  assert.equal((await team({ action: 'update_policy', budgetK: 1000 })).state.policy.budgetK, 1000)
  assert.equal((await team({ action: 'update_policy', budgetK: 100 })).state.policy.budgetK, 100)
})

/**
 * 轻量 React Hook 测试宿主：在 Node 中真实加载 client.js 的 Panel，
 * 用测试 HTTP 服务做 fetch 代理，驱动打开弹窗/输入/点击保存并检查真实渲染树。
 */
function createPanelHarness (options) {
  const opts = options || {}
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const hooks = []
  let hookIdx = 0
  let pendingEffects = []
  let scheduled = false
  let currentTree = null
  let Panel = null
  let renderError = null
  let postCount = 0
  const posts = []
  const calls = []

  const browserFetch = async (url, init) => {
    const method = (init && init.method) || 'GET'
    const body = init && typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    calls.push({ url: String(url), method, body, init })
    if (url === '/plugins/my-teams/team' && init && init.method === 'POST') {
      postCount += 1
      const parsed = JSON.parse(init.body)
      posts.push(parsed)
      if (opts.onPost) await opts.onPost(postCount, parsed)
    }
    if (String(url).startsWith('/plugins/my-teams/state') && method === 'GET' && typeof opts.getState === 'function') {
      const custom = await opts.getState(url)
      return { ok: true, status: 200, json: async () => custom }
    }
    return fetch(base + url, init)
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
    const sessionIdOf = () => String((typeof opts.sessionId === 'function' ? opts.sessionId() : opts.sessionId) || '').trim()
    const panelProps = {
      t: (k) => k,
      backToConversation: () => {},
      getCurrentSessionId: typeof opts.getCurrentSessionId === 'function' ? opts.getCurrentSessionId : sessionIdOf
    }
    if (opts.useSessions === false) {
      // 显式禁用隐式 useSessions，用于验证注入回退
    } else if (typeof opts.useSessions === 'function') {
      panelProps.useSessions = opts.useSessions
    } else if (sessionIdOf()) {
      panelProps.useSessions = (selector) => {
        const id = sessionIdOf()
        if (!id) return ''
        return selector({ ids: [id], byId: { [id]: { id, retainedBy: { mainView: 1 } } } })
      }
    }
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
  const fakeDocument = { head: { appendChild () {} }, getElementById: () => null, createElement: () => ({}), querySelector: () => null }
  new Function('window', 'document', 'navigator', 'fetch', 'setInterval', 'clearInterval', 'setTimeout', 'console', source)(
    fakeWindow, fakeDocument, {}, browserFetch, () => 0, () => {}, () => 0, console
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
  const modal = () => findByClass('mtp-modal')[0] || null
  const modalInputs = () => findByClass('mtp-modal').length
    ? findAll((n) => n.type === 'input' && n.props.type === 'number', modal())
    : []
  const modalButtons = () => (modal() ? findAll((n) => n.type === 'button', modal()) : [])
  const buttonByText = (text) => modalButtons().find((b) => textOf(b).includes(text)) || null
  const openButton = () => findAll((n) => n.type === 'button' && textOf(n).includes('模型与预算'))[0] || null
  const flush = async (rounds) => {
    for (let i = 0; i < (rounds || 4); i++) {
      await new Promise((resolve) => setTimeout(resolve, 25))
      if (renderError) throw renderError
    }
  }
  return {
    posts,
    calls,
    flush,
    modal,
    modalInputs,
    buttonByText,
    openButton,
    findAll,
    findButton: (text) => findAll((n) => n.type === 'button' && textOf(n).includes(text))[0] || null,
    findByClass,
    textOf,
    click (node) {
      if (!node) throw new Error('click target not found')
      return node.props.onClick({ stopPropagation () {}, preventDefault () {} })
    },
    async setBudget (value) {
      const input = modalInputs()[2]
      if (!input) throw new Error('budget input not found')
      input.props.onChange({ target: { value } })
      await flush(1)
    }
  }
}

test('BUDGET-05: 客户端保存前校验预算，非法输入不发 POST/不关弹窗/显示范围错误并保留草稿；合法 137 正确请求并回读', async () => {
  const baseInit = await team({ action: 'update_policy', budgetK: 100, maxAgents: 8, maxConcurrent: 4, methodologyPolicy: 'smart' })
  assert.equal(baseInit.ok, true)
  const harness = createPanelHarness({})
  await harness.flush(4)
  assert.equal(harness.modal(), null)
  harness.click(harness.openButton())
  await harness.flush(2)
  assert.ok(harness.modal(), '应打开模型与预算策略弹窗')
  assert.equal(String(harness.modalInputs()[2].props.value), '100')

  // 非法输入：弹窗内报错、不发请求、不关闭弹窗、草稿原样保留、保存按钮可用
  for (const bad of ['2000', '0', '150.5', '', '100000', '5.5']) {
    await harness.setBudget(bad)
    const before = harness.posts.length
    harness.click(harness.buttonByText('保存策略'))
    await harness.flush(3)
    assert.equal(harness.posts.length, before, '非法预算不应发 POST：' + JSON.stringify(bad))
    assert.ok(harness.modal(), '非法预算不应关闭弹窗：' + JSON.stringify(bad))
    const errs = harness.findByClass('mt3-err', harness.modal())
    assert.ok(errs.length > 0, '弹窗内应显示错误区')
    assert.match(harness.textOf(errs[0]), /5–1000/)
    assert.match(harness.textOf(errs[0]), /k token/)
    assert.equal(String(harness.modalInputs()[2].props.value), bad, '草稿应保留：' + JSON.stringify(bad))
    assert.equal(harness.buttonByText('保存策略').props.disabled, false)
  }

  // 输入提示明确范围与单位换算
  const modalText = harness.textOf(harness.modal())
  assert.match(modalText, /范围 5–1000，单位 k token/)
  assert.match(modalText, /100 = 100k token = 100,000 token/)

  // 合法 137：发出正确请求，成功后才关闭弹窗，服务端与重新打开的弹窗均回读 137
  await harness.setBudget('137')
  const beforeValid = harness.posts.length
  harness.click(harness.buttonByText('保存策略'))
  await harness.flush(4)
  assert.equal(harness.posts.length, beforeValid + 1)
  const sent = harness.posts[harness.posts.length - 1]
  assert.equal(sent.action, 'update_policy')
  assert.equal(sent.budgetK, 137)
  assert.equal(sent.maxAgents, 8)
  assert.equal(sent.maxConcurrent, 4)
  assert.equal(sent.methodologyPolicy, 'smart')
  assert.equal(sent.bindPlaybookByDefault, false)
  assert.equal(sent.baseUpdatedAt, baseInit.state.updatedAt)
  assert.equal(harness.modal(), null, '保存成功后应关闭弹窗')
  const reread = await team({ action: 'list' })
  assert.equal(reread.state.policy.budgetK, 137)
  harness.click(harness.openButton())
  await harness.flush(2)
  assert.equal(String(harness.modalInputs()[2].props.value), '137', '重新打开弹窗应回读 137')
  harness.click(harness.buttonByText('取消'))
  await harness.flush(1)
  assert.equal(harness.modal(), null)
})

test('BUDGET-06: 连续 409 冲突后弹窗内错误可见、草稿保留、busy 复位并可再次保存成功', async () => {
  const init = await team({ action: 'update_policy', budgetK: 100, maxAgents: 8, maxConcurrent: 4, methodologyPolicy: 'smart' })
  assert.equal(init.ok, true)
  let postSeq = 0
  const harness = createPanelHarness({
    onPost: async (n) => {
      postSeq = n
      // 在客户端用最新基线自动重试的第二次请求前，再让服务端被别处修改一次 → 连续两次 409
      if (n === 2) await team({ action: 'update_policy', budgetK: 139 })
    }
  })
  await harness.flush(4)
  harness.click(harness.openButton())
  await harness.flush(2)
  await harness.setBudget('555')

  // 弹窗打开后服务端被别处更新，客户端手里的 updatedAt 过期
  const bumped = await team({ action: 'update_policy', budgetK: 138 })
  assert.equal(bumped.ok, true)
  const staleBase = init.state.updatedAt
  harness.click(harness.buttonByText('保存策略'))
  await harness.flush(5)

  // 仅自动重试一次：共 2 次请求，基线从旧值更新为第一次冲突返回的最新 updatedAt
  assert.equal(postSeq, 2)
  assert.equal(harness.posts.length, 2)
  assert.equal(harness.posts[0].budgetK, 555)
  assert.equal(harness.posts[1].budgetK, 555)
  assert.equal(harness.posts[0].baseUpdatedAt, staleBase)
  assert.notEqual(harness.posts[1].baseUpdatedAt, staleBase)

  // 失败后：弹窗不关闭、错误显示在 .mtp-modal 内、草稿仍是 555、按钮复位可再次保存
  assert.ok(harness.modal(), '冲突失败后弹窗不应关闭')
  const errs = harness.findByClass('mt3-err', harness.modal())
  assert.ok(errs.length > 0, '弹窗内应显示冲突错误')
  assert.match(harness.textOf(errs[0]), /配置已在别处更新/)
  assert.equal(String(harness.modalInputs()[2].props.value), '555', '失败不能用旧值覆盖草稿')
  const saveBtn = harness.buttonByText('保存策略')
  assert.equal(saveBtn.props.disabled, false, 'busy 应复位，可再次点击保存')
  assert.equal((await team({ action: 'list' })).state.policy.budgetK, 139, '失败请求不得写入服务端')

  // 再次点保存：用最新基线重试成功，草稿 555 最终落库
  harness.click(saveBtn)
  await harness.flush(5)
  assert.equal(harness.posts.length, 4)
  assert.equal(harness.modal(), null, '再次保存成功后关闭弹窗')
  const finalState = await team({ action: 'list' })
  assert.equal(finalState.state.policy.budgetK, 555)
  assert.equal(JSON.parse(readFileSync(join(tmp, '.dsh', 'my-teams.json'), 'utf8')).policy.budgetK, 555)

  // 纯函数：nextConflictRetry 有界（最多重试一次），非法响应/其它 action 不重试
  const nextConflictRetry = extractClientFn('nextConflictRetry')
  const conflictRes = { ok: false, conflict: true, state: { updatedAt: 'T-next' } }
  assert.equal(nextConflictRetry('update_policy', conflictRes, { retryConflict: true }, false), 'T-next')
  assert.equal(nextConflictRetry('update_policy', conflictRes, { retryConflict: true }, true), null)

  const restore = await team({ action: 'update_policy', budgetK: 100, maxAgents: 8, maxConcurrent: 4, methodologyPolicy: 'smart' })
  assert.equal(restore.ok, true)
})

test('ICON-01: 左侧菜单星阵图标为 icon.svg 同源徽章，不再使用旧双人剪影，Icon 与 sidebar.panellist 注册保持', () => {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const iconSvg = readFileSync(new URL('../icon.svg', import.meta.url), 'utf8')

  // 取出 client.js 内联 ICON_SVG 拼接后的实际 SVG 文本
  const block = source.match(/const ICON_SVG =\s*([\s\S]*?)\n\s*const ICON_URI/)
  assert.ok(block, 'client.js 应保留 ICON_SVG 常量')
  const inlineSvg = [...block[1].matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]).join('')

  // data URI 仍使用 encodeURIComponent 安全转义（# 等字符不会破坏 data URI）
  assert.match(source, /const ICON_URI = 'data:image\/svg\+xml,' \+ encodeURIComponent\(ICON_SVG\)/)

  // 新星阵徽章核心特征（64×64 坐标系，与 icon.svg 一致）
  assert.match(inlineSvg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 64 64">/)
  assert.doesNotMatch(inlineSvg, /viewBox="0 0 24 24"/)
  // 深靛蓝→紫罗兰渐变圆角徽章 + 发光层 + 内描边
  assert.ok(inlineSvg.includes('<linearGradient id="xz-icon-bg" x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">'))
  for (const stop of ['<stop offset="0" stop-color="#1e1b4b"/>', '<stop offset="0.52" stop-color="#4338ca"/>', '<stop offset="1" stop-color="#7c3aed"/>']) {
    assert.ok(inlineSvg.includes(stop), '渐变徽章应含色标 ' + stop)
  }
  assert.ok(inlineSvg.includes('<radialGradient id="xz-icon-glow" cx="32" cy="32" r="24" gradientUnits="userSpaceOnUse">'))
  assert.ok(inlineSvg.includes('<rect x="4" y="4" width="56" height="56" rx="14" fill="url(#xz-icon-bg)"/>'))
  assert.ok(inlineSvg.includes('<rect x="4" y="4" width="56" height="56" rx="14" fill="url(#xz-icon-glow)"/>'))
  assert.ok(inlineSvg.includes('<rect x="5" y="5" width="54" height="54" rx="13" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="1.5"/>'))
  // 白色四芒主星（星形 path 与 icon.svg 逐字符一致）
  const starPath = iconSvg.match(/<path d="([^"]+)"/)
  assert.ok(starPath, 'icon.svg 应含四芒主星 path')
  assert.ok(inlineSvg.includes('<path d="' + starPath[1] + '" fill="url(#xz-icon-star)"/>'), '四芒主星 path 应与 icon.svg 一致')
  assert.ok(inlineSvg.includes('<linearGradient id="xz-icon-star" x1="32" y1="12" x2="32" y2="52" gradientUnits="userSpaceOnUse">'))
  // 斜向椭圆轨道（-32°）与两颗白色卫星星点
  assert.ok(inlineSvg.includes('<ellipse cx="32" cy="32" rx="26.5" ry="13" transform="rotate(-32 32 32)" fill="none" stroke="#e0e7ff" stroke-width="1.75" stroke-opacity="0.34"/>'))
  assert.ok(inlineSvg.includes('<g fill="#ffffff">'))
  assert.ok(inlineSvg.includes('<circle cx="50" cy="15" r="3.1"/>'))
  assert.ok(inlineSvg.includes('<circle cx="14" cy="49" r="3.1"/>'))
  assert.equal((inlineSvg.match(/<circle /g) || []).length, 2, '徽章应只有两颗卫星星点')

  // 核心图形与 icon.svg 完整一致：仅渐变 id 加 xz-icon- 前缀，去掉 title/role/aria-label/width/height（装饰性由 img 负责）
  const expected = iconSvg
    .replace(/<title>[\s\S]*?<\/title>\s*/g, '')
    .replace(/ width="64" height="64" role="img" aria-label="星阵"/, '')
    .replace(/\bid="xz-bg"/g, 'id="xz-icon-bg"')
    .replace(/\bid="xz-glow"/g, 'id="xz-icon-glow"')
    .replace(/\bid="xz-star"/g, 'id="xz-icon-star"')
    .replace(/url\(#xz-bg\)/g, 'url(#xz-icon-bg)')
    .replace(/url\(#xz-glow\)/g, 'url(#xz-icon-glow)')
    .replace(/url\(#xz-star\)/g, 'url(#xz-icon-star)')
    .replace(/>\s+</g, '><')
    .trim()
  assert.equal(inlineSvg, expected, '内联 ICON_SVG 应与 icon.svg 核心图形一致（仅渐变 id 加前缀）')

  // 不再含旧双人剪影（旧 viewBox/描边/path/circle 全部移除）
  assert.doesNotMatch(inlineSvg, /M16 21v-2|M22 21v-2|M16 3\.13|cx="9" cy="7"|#60708f/)
  assert.doesNotMatch(source, /M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2/, 'client.js 不应残留旧双人剪影 path')

  // 渐变 id 唯一且不会与页面/源码其它元素冲突：每个 id 仅定义一次、所有 url(#...) 引用都能解析
  const ids = [...inlineSvg.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1])
  assert.deepEqual(ids, ['xz-icon-bg', 'xz-icon-glow', 'xz-icon-star'])
  for (const id of ids) {
    const defsInSource = (source.match(new RegExp('id="' + id + '"', 'g')) || []).length
    assert.equal(defsInSource, 1, '渐变 id ' + id + ' 应在 client.js 中只定义一次')
  }
  const refs = [...inlineSvg.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1])
  assert.ok(refs.length > 0, '徽章应使用渐变引用')
  for (const ref of refs) assert.ok(ids.includes(ref), 'url(#' + ref + ') 应指向已定义渐变')

  // Icon 组件保持：用 ICON_URI 渲染 img，默认 18px，alt="" 且 aria-hidden="true"
  const iconFn = source.match(/function Icon \(props\) \{([\s\S]*?)\n    \}/)
  assert.ok(iconFn, 'client.js 应保留 Icon 组件')
  assert.match(iconFn[1], /props\.size[\s\S]*?\? props\.size : 18/, 'Icon 默认尺寸应保持 18px')
  assert.match(iconFn[1], /h\('img', \{/)
  assert.match(iconFn[1], /src: ICON_URI/)
  assert.match(iconFn[1], /alt: ''/)
  assert.match(iconFn[1], /'aria-hidden': 'true'/)
  assert.match(iconFn[1], /width: edge,[\s\S]*?height: edge/)

  // 左侧菜单 sidebar.panellist 注册仍把 Icon 作为渲染组件
  assert.match(source, /ctx\.slots\.inject\('sidebar\.panellist',[\s\S]*?\}, Icon\)\)/)
})

test('TASKS-01: 真实 running 运行同步任务快照后，任务板标签渲染 active.tasks（标题/负责人/模型/依赖/写范围）且不再显示空态', async () => {
  const started = await team({ action: 'start_run', goal: '真实运行任务板渲染回归' })
  assert.equal(started.ok, true)
  const runId = started.state.runs[0].id
  const synced = await team({
    action: 'sync_tasks',
    runId,
    tasks: [
      { id: 't1', title: '实现真实运行任务板渲染', status: 'running', owner: 'taskboard-fixer', model: 'deepseek-v4.1-flash · high', dep: '—', scope: 'client.js' },
      { id: 't2', title: '补充任务板自动化回归测试', status: 'pending', owner: 'qa', model: 'deepseek-v4.1-flash · medium', dep: 't1', scope: 'tests/**' }
    ]
  })
  assert.equal(synced.ok, true)
  const run = synced.state.runs.find((r) => r.id === runId)
  assert.equal(run.status, 'running')
  assert.equal(run.tasks.length, 2)
  assert.equal(run.tasks[0].title, '实现真实运行任务板渲染')
  assert.equal(run.tasks[0].owner, 'taskboard-fixer')
  assert.equal(run.tasks[0].model, 'deepseek-v4.1-flash · high')
  assert.equal(run.tasks[1].dep, 't1')
  assert.equal(run.tasks[1].scope, 'tests/**')

  const harness = createPanelHarness({})
  await harness.flush(4)

  // 实时编队标签：任务进度指标仍读取 active.tasks（2 条任务，0 条完成）
  const taskMetric = harness.findByClass('mtp-metric').find((n) => harness.textOf(n).startsWith('任务进度'))
  assert.ok(taskMetric, '应渲染任务进度指标')
  assert.equal(harness.textOf(taskMetric).replace(/\s+/g, ''), '任务进度0/2')

  // 切换到「任务板」标签
  const tasksTab = harness.findByClass('mtp-tab').find((n) => harness.textOf(n).trim() === '任务板')
  assert.ok(tasksTab, '应存在任务板标签按钮')
  harness.click(tasksTab)
  await harness.flush(2)

  const tables = harness.findByClass('mtp-table')
  assert.equal(tables.length, 1, '真实运行任务板应渲染任务表格')
  const boardText = harness.textOf(tables[0])
  assert.match(boardText, /t1 · 实现真实运行任务板渲染/)
  assert.match(boardText, /t2 · 补充任务板自动化回归测试/)
  assert.match(boardText, /taskboard-fixer/)
  assert.match(boardText, /deepseek-v4\.1-flash · high/)
  assert.match(boardText, /qa/)
  assert.match(boardText, /deepseek-v4\.1-flash · medium/)
  assert.match(boardText, /依赖 t1 · tests\/\*\*/)
  assert.match(boardText, /运行中/)
  assert.match(boardText, /待处理/)
  const notes = harness.findByClass('mtp-note').map((n) => harness.textOf(n))
  assert.ok(!notes.some((s) => s.includes('暂无任务')), '真实运行有任务时不应显示「暂无任务」空态')

  // 清理：结束本次运行，避免影响后续测试
  const finished = await team({ action: 'finish_run', runId, summary: 'TASKS-01 清理' })
  assert.equal(finished.ok, true)
})

test('TASKS-02: 真实运行无任务仍显示空态；无运行时的演示模式任务板仍读取 view.tasks 不回归', async () => {
  const policy = { maxAgents: 8, maxConcurrent: 4, budgetK: 100, modelTiers: {} }
  const emptyHarness = createPanelHarness({
    getState: () => ({
      runs: [{ id: 'run-empty', status: 'running', goal: '空任务运行', decision: '', agents: [], tasks: [] }],
      playbooks: [], constitution: [], policy
    })
  })
  await emptyHarness.flush(4)
  emptyHarness.click(emptyHarness.findByClass('mtp-tab').find((n) => emptyHarness.textOf(n).trim() === '任务板'))
  await emptyHarness.flush(2)
  assert.equal(emptyHarness.findByClass('mtp-table').length, 0, '空任务运行不应渲染任务表格')
  const emptyNotes = emptyHarness.findByClass('mtp-note').map((n) => emptyHarness.textOf(n))
  assert.ok(emptyNotes.some((s) => s.includes('暂无任务。启动团队运行后')), '空任务运行应显示「暂无任务」空态')

  const missingHarness = createPanelHarness({
    getState: () => ({
      runs: [{ id: 'run-notasks', status: 'running', goal: '缺少 tasks 字段的运行', decision: '', agents: [] }],
      playbooks: [], constitution: [], policy
    })
  })
  await missingHarness.flush(4)
  missingHarness.click(missingHarness.findByClass('mtp-tab').find((n) => missingHarness.textOf(n).trim() === '任务板'))
  await missingHarness.flush(2)
  assert.equal(missingHarness.findByClass('mtp-table').length, 0, '无 tasks 字段不应渲染任务表格')
  assert.ok(missingHarness.findByClass('mtp-note').map((n) => missingHarness.textOf(n)).some((s) => s.includes('暂无任务')))

  // 演示模式：无运行记录时面板自动展示演示快照，任务板仍应显示演示任务
  const demoHarness = createPanelHarness({
    getState: () => ({ runs: [], playbooks: [], constitution: [], policy })
  })
  await demoHarness.flush(4)
  demoHarness.click(demoHarness.findByClass('mtp-tab').find((n) => demoHarness.textOf(n).trim() === '任务板'))
  await demoHarness.flush(2)
  const demoTables = demoHarness.findByClass('mtp-table')
  assert.equal(demoTables.length, 1, '演示模式任务板应渲染演示任务表格')
  const demoText = demoHarness.textOf(demoTables[0])
  assert.match(demoText, /T1 · 梳理验收标准与边界条件/)
  assert.match(demoText, /analyst/)
  assert.match(demoText, /deepseek-chat · low/)
  assert.ok(!demoHarness.findByClass('mtp-note').map((n) => demoHarness.textOf(n)).some((s) => s.includes('暂无任务')), '演示模式不应显示空态')
})

test('PANEL-02: 实时面板调度摘要、idle/429/上下文成员状态展示，历史成员隔离与旧 state 兼容', async () => {
  const policy = { maxAgents: 8, maxConcurrent: 4, budgetK: 100, modelTiers: {} }
  const liveState = {
    currentRunId: 'run-live',
    runs: [
      { id: 'run-old', status: 'done', goal: '历史运行目标', decision: '', agents: [{ name: 'hist-member', role: 'coder', status: 'done', model: 'm-old' }], tasks: [] },
      {
        id: 'run-live',
        status: 'running',
        goal: 'PANEL-02 调度展示',
        decision: '',
        agents: [
          { name: 'idle-worker', role: 'coder', status: 'idle', task: '等待上游依赖', model: 'deepseek-v4.1-flash', effort: 'high' },
          { name: 'run-worker', role: 'tester', status: 'running', task: '执行回归', model: 'deepseek-v4.1-flash', effort: 'standard' },
          { name: 'cool-A', role: 'coder', status: 'running', task: '冷却成员', model: 'm', effort: 'standard' },
          { name: 'ctx-B', role: 'coder', status: 'running', task: '上下文超限成员', model: 'm', effort: 'standard' }
        ],
        tasks: []
      }
    ],
    roster: { historyMembers: [{ name: 'hist-member', role: 'coder', runStatus: 'done', goal: '历史运行目标', runId: 'run-old' }] },
    delegation: {
      readiness: [],
      scheduling: {
        baseConcurrency: 4,
        effectiveConcurrency: 2,
        concurrencyLimit: 4,
        activeCount: 0,
        activeSubagents: [],
        activeTracking: true,
        workbuddy: false,
        lastRoute: null,
        cooldowns: [{ agent: 'cool-A', provider: 'p', model: 'm', retryAt: 1, expiresAt: 1, source: 'model' }],
        routeCooldowns: [{ provider: 'p', model: 'm', agent: 'cool-A', expiresAt: 1 }],
        routeCooldownCount: 1,
        contextExhausted: [{ agent: 'ctx-B', childId: 'child-ctx-B', expiresAt: 1 }],
        contextExhaustedCount: 1,
        quotaNotices: [],
        quotaNoticeCount: 0,
        events: [],
        totalRateLimits: 1,
        lastRateLimitAt: 1,
        hint: ''
      }
    },
    playbooks: [], constitution: [], policy
  }
  const harness = createPanelHarness({ getState: () => liveState })
  await harness.flush(4)

  // 调度摘要来自 delegation.scheduling
  const summaries = harness.findByClass('mtp-sched-summary')
  assert.equal(summaries.length, 1, '实时面板应渲染一条调度摘要')
  assert.equal(harness.textOf(summaries[0]).replace(/\s+/g, ' ').trim(), '建议并发 2/4 · 429 冷却 1 项 · 上下文超限 1 项')
  assert.ok(!/NaN|undefined/.test(harness.textOf(summaries[0])), '摘要不得出现 NaN/undefined')

  // 本次运行成员计数仅算当前运行 4 名，历史成员不计入
  const memberMetric = harness.findByClass('mtp-metric').find((n) => harness.textOf(n).startsWith('本次运行成员'))
  assert.ok(memberMetric, '应渲染本次运行成员指标')
  assert.match(harness.textOf(memberMetric).replace(/\s+/g, ''), /^本次运行成员4\/8/)
  assert.ok(!/NaN|undefined/.test(harness.textOf(memberMetric)))

  // 成员卡状态标签
  const cards = harness.findByClass('mtp-agent')
  assert.equal(cards.length, 4, '仅渲染本次运行 4 名成员卡')
  const cardByName = (name) => cards.find((c) => harness.textOf(c).includes(name))
  const pillText = (name) => {
    const card = cardByName(name)
    assert.ok(card, `应渲染成员卡 ${name}`)
    const pill = harness.findByClass('mtp-pill', card)[0]
    assert.ok(pill, `成员卡 ${name} 应有状态标签`)
    return harness.textOf(pill).replace(/\s+/g, '').trim()
  }
  assert.equal(pillText('idle-worker'), '空闲', 'idle 应显示空闲而非运行中')
  assert.equal(pillText('run-worker'), '运行中')
  assert.equal(pillText('cool-A'), '429冷却', '429 冷却成员应显示 429 冷却')
  assert.equal(pillText('ctx-B'), '上下文超限（不可复用）', '上下文超限成员应显示不可复用')
  for (const name of ['idle-worker', 'run-worker', 'cool-A', 'ctx-B']) {
    const t = harness.textOf(cardByName(name))
    assert.ok(!/NaN|undefined/.test(t), `成员卡 ${name} 不得出现 NaN/undefined`)
  }
  assert.equal(cardByName('hist-member'), undefined, '历史成员不进入本次运行成员卡')

  // 历史成员区域仍展示且标注不计入本次运行
  const history = harness.findByClass('mtp-history-member')
  assert.equal(history.length, 1, '应展示 1 名历史成员')
  assert.match(harness.textOf(history[0]), /hist-member/)
  assert.ok(harness.findByClass('mtp-note').some((n) => harness.textOf(n).includes('历史成员（不计入本次运行）')))

  // 无活动（0 成员）实时状态：显示 0 成员告警/待命，不崩溃、不出现 NaN/undefined（无 scheduling 时也不渲染摘要）
  const idleHarness = createPanelHarness({
    getState: () => ({
      currentRunId: 'run-idle',
      runs: [{ id: 'run-idle', status: 'running', goal: '无活动成员', decision: '', agents: [], tasks: [] }],
      roster: { historyMembers: [] },
      playbooks: [], constitution: [], policy
    })
  })
  await idleHarness.flush(4)
  assert.equal(idleHarness.findByClass('mtp-sched-summary').length, 0, '缺失 scheduling 的旧 state 不应渲染调度摘要')
  const idleTexts = idleHarness.findByClass('mtp-pill').map((n) => idleHarness.textOf(n))
  assert.ok(idleTexts.includes('待命') || idleTexts.includes('—'), '无活动状态应显示待命或 —')
  assert.ok(idleHarness.findByClass('mtp-alert').some((n) => idleHarness.textOf(n).includes('尚未委派子 Agent') && idleHarness.textOf(n).includes('0 名')) || idleHarness.findByClass('mtp-empty').length === 1, '无活动应显示 0 成员告警或空态')
  assert.ok(!/NaN|undefined/.test(idleTexts.join(' ')), '无活动状态标签不得出现 NaN/undefined')

  // 旧 state（缺失 delegation/scheduling）：idle 标签仍回退展示、不崩溃、无摘要无 NaN/undefined
  const legacyHarness = createPanelHarness({
    getState: () => ({
      currentRunId: 'run-legacy',
      runs: [{ id: 'run-legacy', status: 'running', goal: '旧 state 兼容', decision: '', agents: [{ name: 'legacy-idle', role: 'coder', status: 'idle', task: '待命任务' }], tasks: [] }],
      playbooks: [], constitution: [], policy
    })
  })
  await legacyHarness.flush(4)
  assert.equal(legacyHarness.findByClass('mtp-sched-summary').length, 0, '旧 state 不应渲染调度摘要')
  const legacyCard = legacyHarness.findByClass('mtp-agent')[0]
  assert.ok(legacyCard, '旧 state 应正常渲染成员卡')
  const legacyText = legacyHarness.textOf(legacyCard)
  assert.ok(!/NaN|undefined/.test(legacyText), '旧 state 成员卡不得出现 NaN/undefined')
  assert.match(legacyHarness.textOf(legacyHarness.findByClass('mtp-pill', legacyCard)[0]).replace(/\s+/g, ''), /空闲/)

  // 演示 view 不消费实时 scheduling、不出现实时调度摘要
  const demoHarness = createPanelHarness({ getState: () => ({ runs: [], playbooks: [], constitution: [], policy }) })
  await demoHarness.flush(4)
  assert.equal(demoHarness.findByClass('mtp-sched-summary').length, 0, '演示模式不应显示实时调度摘要')
  const demoSummary = demoHarness.findByClass('mtp-note').map((n) => demoHarness.textOf(n)).join(' ')
  assert.ok(!/NaN|undefined/.test(demoSummary))
})

test('HIGH-1: 面板从 useSessions/getCurrentSessionId 取当前会话，state GET 与 start_run/intervene/finish_run 请求真实携带 sessionId/runId', async () => {
  const stateOf = async (qs = '') => fetch(base + '/plugins/my-teams/state' + qs, { cache: 'no-store' }).then((r) => r.json())
  const seedRes = await team({ action: 'start_run', goal: 'HIGH-1 会话 A 种子运行', sessionId: 'sess-panel-A' })
  assert.equal(seedRes.ok, true)
  const seed = (await team({ action: 'list' })).state.runs.find((r) => r.goal === 'HIGH-1 会话 A 种子运行')
  assert.ok(seed && seed.sessionId === 'sess-panel-A')
  const seedAgent = await team({ action: 'report_agent', sessionId: 'sess-panel-A', runId: seed.id, name: 'panel-A-seed-agent', role: 'coder', status: 'running' })
  assert.equal(seedAgent.ok, true)
  const bRes = await team({ action: 'start_run', goal: 'HIGH-1 会话 B 并发运行', sessionId: 'sess-panel-B' })
  assert.equal(bRes.ok, true)
  const runB = (await team({ action: 'list' })).state.runs.find((r) => r.goal === 'HIGH-1 会话 B 并发运行')
  assert.ok(runB && runB.sessionId === 'sess-panel-B')
  const bAgent = await team({ action: 'report_agent', sessionId: 'sess-panel-B', runId: runB.id, name: 'panel-B-agent', role: 'qa', status: 'running' })
  assert.equal(bAgent.ok, true)

  const harness = createPanelHarness({ sessionId: 'sess-panel-A' })
  try {
    await harness.flush(4)
    const stateGets = harness.calls.filter((c) => c.method === 'GET' && new URL(c.url, 'http://local').pathname === '/plugins/my-teams/state')
    assert.ok(stateGets.length >= 1, '面板 load() 应发出 state GET')
    for (const c of stateGets) assert.equal(new URL(c.url, 'http://local').searchParams.get('sessionId'), 'sess-panel-A', 'state GET 必须真实带当前 sessionId')
    assert.ok(stateGets.some((c) => c.url.includes('?sessionId=sess-panel-A')))
    const cards = harness.findByClass('mtp-agent')
    assert.ok(cards.some((c) => harness.textOf(c).includes('panel-A-seed-agent')), '应显示本会话种子成员')
    assert.ok(!cards.some((c) => harness.textOf(c).includes('panel-B-agent')), '本会话当前成员卡不得混入 B 会话成员')

    // 从面板新建团队：start_run POST body 必须携带 sessionId
    const newBtn = harness.findButton('新建团队')
    assert.ok(newBtn, '应存在新建团队按钮')
    harness.click(newBtn)
    await harness.flush(2)
    const textarea = harness.findAll((n) => n.type === 'textarea', harness.modal())[0]
    assert.ok(textarea, '新建团队弹窗应包含目标输入框')
    textarea.props.onChange({ target: { value: 'HIGH-1 面板新建会话运行' } })
    await harness.flush(1)
    harness.click(harness.buttonByText('启动编队'))
    await harness.flush(6)
    const startPost = harness.posts.find((p) => p.action === 'start_run' && p.goal === 'HIGH-1 面板新建会话运行')
    assert.ok(startPost, '点击启动编队应 POST start_run')
    assert.equal(startPost.sessionId, 'sess-panel-A', 'start_run body 必须真实带 sessionId')
    const runAnew = (await team({ action: 'list' })).state.runs.find((r) => r.goal === 'HIGH-1 面板新建会话运行')
    assert.ok(runAnew && runAnew.sessionId === 'sess-panel-A')

    // 归档旧种子；给新运行登记成员，供面板干预/结束与后续 roster 展示
    const seedDone = await team({ action: 'finish_run', sessionId: 'sess-panel-A', runId: seed.id, summary: 'HIGH-1 种子归档' })
    assert.equal(seedDone.ok, true)
    const anewAgent = await team({ action: 'report_agent', sessionId: 'sess-panel-A', runId: runAnew.id, name: 'panel-Anew-agent', role: 'coder', status: 'running' })
    assert.equal(anewAgent.ok, true)
    // 外部 team() 写入改变了 updatedAt；点击面板刷新同步最新基线（真实环境由 2.5s 轮询完成）
    const refreshBefore = harness.findButton('refresh')
    assert.ok(refreshBefore, '应有刷新按钮')
    harness.click(refreshBefore)
    await harness.flush(4)

    const interveneBtn = harness.findButton('测试改用经济模型')
    assert.ok(interveneBtn, '应有干预快捷按钮')
    harness.click(interveneBtn)
    await harness.flush(5)
    const ivPost = harness.posts.find((p) => p.action === 'intervene')
    assert.ok(ivPost, '点击干预应 POST intervene')
    assert.equal(ivPost.sessionId, 'sess-panel-A')
    assert.equal(ivPost.runId, runAnew.id, 'intervene 应显式带所选 runId')
    let runsNow = (await team({ action: 'list' })).state.runs
    assert.ok(runsNow.find((r) => r.id === runAnew.id).pendingInterventions.some((x) => x.text === '测试改用经济模型'))
    assert.equal(runsNow.find((r) => r.id === runB.id).pendingInterventions.length, 0, '干预不得写入 B 会话运行')

    const finishBtn = harness.findButton('结束本次')
    assert.ok(finishBtn, '运行中应有结束本次按钮')
    harness.click(finishBtn)
    await harness.flush(6)
    const finishPost = harness.posts.find((p) => p.action === 'finish_run')
    assert.ok(finishPost, '点击结束本次应 POST finish_run')
    assert.equal(finishPost.sessionId, 'sess-panel-A')
    assert.equal(finishPost.runId, runAnew.id)
    runsNow = (await team({ action: 'list' })).state.runs
    assert.equal(runsNow.find((r) => r.id === runAnew.id).status, 'done')
    assert.equal(runsNow.find((r) => r.id === runB.id).status, 'running', 'B 会话运行不受面板 A 操作影响')
    assert.ok(runsNow.find((r) => r.id === runB.id).agents.some((a) => a.name === 'panel-B-agent'))
    assert.ok(!runsNow.find((r) => r.id === runB.id).logs.some((l) => String(l.text).includes('测试改用经济模型')))

    // 本会话已结束 run：服务端 selectViewRun 返回它（不回落 B），roster.currentMembers 含其成员
    const endedA = await stateOf('?sessionId=sess-panel-A')
    assert.equal(endedA.currentRunId, runAnew.id)
    assert.ok(endedA.roster.currentMembers.some((m) => m.name === 'panel-Anew-agent'))
    assert.equal(endedA.runs.find((r) => r.id === runB.id).isCurrent, false)
    // 面板刷新后，已结束 run 的成员仍在本次运行卡中展示
    const refreshBtn = harness.findButton('refresh')
    if (refreshBtn) harness.click(refreshBtn)
    await harness.flush(4)
    assert.ok(harness.findByClass('mtp-agent').some((c) => harness.textOf(c).includes('panel-Anew-agent')), '已结束 run 的成员应由 roster 正常展示')

    // 旧宿主无 useSessions 时，经注入 getCurrentSessionId 回退读取当前会话
    const fallback = createPanelHarness({ sessionId: 'sess-fallback', useSessions: false, getCurrentSessionId: () => 'sess-fallback' })
    await fallback.flush(3)
    const fbGets = fallback.calls.filter((c) => c.method === 'GET' && new URL(c.url, 'http://local').pathname === '/plugins/my-teams/state')
    assert.ok(fbGets.length >= 1)
    for (const c of fbGets) assert.equal(new URL(c.url, 'http://local').searchParams.get('sessionId'), 'sess-fallback')
    // 真实宿主 props 优先级：useSessions 与 getCurrentSessionId 同时存在时以 useSessions 选中会话为准
    const both = createPanelHarness({ sessionId: 'sess-from-useSessions', getCurrentSessionId: () => 'sess-from-inject' })
    await both.flush(3)
    const bothGets = both.calls.filter((c) => c.method === 'GET' && new URL(c.url, 'http://local').pathname === '/plugins/my-teams/state')
    assert.ok(bothGets.length >= 1)
    for (const c of bothGets) assert.equal(new URL(c.url, 'http://local').searchParams.get('sessionId'), 'sess-from-useSessions')
  } finally {
    const finishB = await team({ action: 'finish_run', sessionId: 'sess-panel-B', runId: runB.id, summary: 'HIGH-1 B 归档' })
    assert.equal(finishB.ok, true)
  }
})

test('LOW-1: 客户端优先消费服务端 roster，显式 currentRunId=null 不回落到其他会话 running，旧 state 兼容回退', async () => {
  const policy = { maxAgents: 8, maxConcurrent: 4, budgetK: 100, modelTiers: {}, methodologyPolicy: 'smart' }
  // 显式 currentRunId=null：即使 runs 中有其他会话的 running+成员，也不得回落到它
  const nullHarness = createPanelHarness({
    sessionId: 'sess-no-own-run',
    getState: () => ({
      currentRunId: null,
      runs: [{
        id: 'run-other-session', sessionId: 'sess-other', status: 'running', goal: '其他会话运行', decision: '',
        agents: [{ name: 'other-session-agent', role: 'qa', status: 'running', task: 'B 的工作' }], tasks: []
      }],
      roster: { currentRunId: null, currentMembers: [], historyMembers: [] },
      playbooks: [], constitution: [], policy
    })
  })
  await nullHarness.flush(4)
  assert.equal(nullHarness.findByClass('mtp-agent').length, 0, 'currentRunId=null 时不得渲染其他会话成员卡')
  const nullText = nullHarness.textOf(nullHarness.findAll((n) => n.className === 'mt3-wrap')[0] || null)
  assert.ok(!nullText.includes('other-session-agent'), '不得把其他会话成员当作本次成员展示')
  assert.ok(nullHarness.findByClass('mtp-empty').some((n) => nullHarness.textOf(n).includes('本次运行尚未委派子 Agent')), '应展示本次运行无成员空态')

  // 优先消费 roster.currentMembers/historyMembers，而不是自算 active.agents；选中已结束 run 时成员正常展示
  const rosterHarness = createPanelHarness({
    sessionId: 'sess-roster',
    getState: () => ({
      currentRunId: 'run-ended-A',
      runs: [
        {
          id: 'run-ended-A', sessionId: 'sess-roster', status: 'done', goal: '已结束的本会话运行', decision: '',
          agents: [{ name: 'IGNORED-active-agents-fallback', role: 'coder', status: 'done', task: '不应展示' }], tasks: []
        },
        {
          id: 'run-B', sessionId: 'sess-other', status: 'running', goal: '其他会话仍在运行', decision: '',
          agents: [{ name: 'B-active-agent', role: 'qa', status: 'running', task: 'B' }], tasks: []
        }
      ],
      roster: {
        currentRunId: 'run-ended-A',
        currentMembers: [{ name: 'roster-member-A', role: 'coder', status: 'done', runId: 'run-ended-A', runStatus: 'done', goal: '已结束的本会话运行' }],
        historyMembers: [{ name: 'history-member-X', role: 'qa', status: 'done', runId: 'run-B', runStatus: 'done', goal: '历史运行' }]
      },
      playbooks: [], constitution: [], policy
    })
  })
  await rosterHarness.flush(4)
  const cards = rosterHarness.findByClass('mtp-agent')
  assert.equal(cards.length, 1, '应只展示 roster.currentMembers 中的 1 名成员卡')
  const cardText = rosterHarness.textOf(cards[0])
  assert.ok(cardText.includes('roster-member-A'), '应消费 roster.currentMembers')
  assert.ok(!cardText.includes('IGNORED-active-agents-fallback'), '不得绕过 roster 用 active.agents 自算')
  assert.ok(!rosterHarness.findByClass('mtp-alert').some((n) => rosterHarness.textOf(n).includes('尚未委派子 Agent')), '已结束 run 有成员时不应出现 0 成员告警')
  const history = rosterHarness.findByClass('mtp-history-member')
  assert.equal(history.length, 1)
  assert.match(rosterHarness.textOf(history[0]), /history-member-X/)
  assert.ok(!rosterHarness.textOf(history[0]).includes('roster-member-A'), '本次成员不应重复进入历史成员')

  // 旧格式 state（缺少 currentRunId 字段与 roster）才回退到 running/runs[0] 与 active.agents
  const legacyHarness = createPanelHarness({
    getState: () => ({
      runs: [{
        id: 'run-old-shape', status: 'running', goal: '旧格式运行', decision: '',
        agents: [{ name: 'old-shape-agent', role: 'coder', status: 'running', task: '旧格式成员' }], tasks: []
      }],
      playbooks: [], constitution: [], policy
    })
  })
  await legacyHarness.flush(4)
  const legacyCards = legacyHarness.findByClass('mtp-agent')
  assert.equal(legacyCards.length, 1, '旧格式缺失 currentRunId/roster 时兼容回退 active.agents')
  assert.ok(legacyHarness.textOf(legacyCards[0]).includes('old-shape-agent'))
})

test.after(() => {
  server.close()
  rmSync(tmp, { recursive: true, force: true })
})
