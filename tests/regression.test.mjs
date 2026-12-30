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
  assert.match(prompt, /## 星阵 · 动态编队协议（v3\.10 · 自动启用）/)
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
  assert.match(prompt, /状态如实上报/)
  assert.match(prompt, /只有实际在执行的子 Agent 才可上报 `status:"running"`/)
  assert.match(prompt, /所有可并行的独立子 Agent 必须在同一条助手消息内一次性发起，不得串行逐个创建/)
})

test('POLICY-01: 默认 smart 策略下 start_run 自动匹配并绑定方法论，run 记录策略快照', async () => {
  const listed = await team({ action: 'list' })
  assert.equal(listed.ok, true)
  assert.equal(listed.state.protocolVersion, '3.10')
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

test('POLICY-05: 提示段含 v3.10、三策略文案与智能模式指导并保留既有锚点；client 渲染三选项', async () => {
  let prompt = promptText()
  assert.match(prompt, /## 星阵 · 动态编队协议（v3\.10 · 自动启用）/)
  assert.doesNotMatch(prompt, /v3\.9/)
  assert.match(prompt, /方法论策略：智能模式（根据任务情况智能选择）/)
  assert.match(prompt, /主 Agent 依据任务目标、复杂度、跨角色协作需要/)
  assert.match(prompt, /智能选择匹配方法论或自由编队，不得牵强套用，也不得要求用户选择/)
  assert.match(prompt, /### 方法论库（主 Agent 依据任务目标、复杂度、跨角色协作需要/)
  assert.match(prompt, /未命中回退自由编队/)
  // 保留既有协议锚点
  assert.match(prompt, /委派前置指令（最优先，极简照做）/)
  assert.match(prompt, /先调用 `star_report` 的 `start_run`/)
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

function extractClientFn (name) {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const m = source.match(new RegExp('function ' + name + ' \\([^)]*\\) \\{[\\s\\S]*?\\n    \\}'))
  assert.ok(m, 'client.js 应包含函数 ' + name)
  return new Function('return (' + m[0] + ')')()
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

test.after(() => {
  server.close()
  rmSync(tmp, { recursive: true, force: true })
})
