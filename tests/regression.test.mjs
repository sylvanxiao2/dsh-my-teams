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

test.after(() => {
  server.close()
  rmSync(tmp, { recursive: true, force: true })
})
