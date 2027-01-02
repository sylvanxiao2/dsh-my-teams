import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import http from 'node:http'

// 隔离状态文件：绝不触碰真实 USERPROFILE / HOME 下的 ~/.dsh/my-teams.json。
const tmp = mkdtempSync(join(tmpdir(), 'my-teams-global-view-test-'))
process.env.USERPROFILE = tmp
process.env.HOME = tmp

const mod = await import('../index.js')

const rootAgent = { id: 'session-exec' }
const services = {
  subagents: { rootOf: (a) => (a && a.root) || a },
  agents: { list: () => [rootAgent] }
}
const routes = new Map()
const registeredTools = new Map()
const fakeCtx = {
  get (name) { return services[name] },
  on () {},
  inject (_deps, cb) {
    cb({
      effect (fn) { return fn() },
      tools: {
        register (tool) { registeredTools.set(tool.name, tool) },
        guard () {}
      },
      webServer: { register (route) { routes.set(route.path, route.handler) } },
      systemPrompt: { section () {} }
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
after(async () => {
  await new Promise((resolve) => server.close(resolve))
  try { mod.resetDelegationScheduling(); mod.resetTurnTracking(); mod.resetActiveSubagents() } catch { /* non-fatal */ }
  rmSync(tmp, { recursive: true, force: true })
})

async function postTeam (body) {
  const res = await fetch(base + '/plugins/my-teams/team', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  return res.json()
}

async function getState (query = '') {
  const res = await fetch(base + '/plugins/my-teams/state' + query)
  return res.json()
}

let runA1 = null
let runB = null
let runA2 = null
let runC = null

/* ---------- 1. 跨工作区多 running run 汇总 ---------- */

test('GLOBAL-01: 跨工作区多 running run 汇总为 globalView（tasks/agents/logs/workspaces/counts），非 running 不纳入', async () => {
  // 工作区 A 运行一（显式 workspaceId + workspaceName）
  const a1 = await postTeam({ action: 'start_run', goal: '工作区 A 运行一', sessionId: 'session-A', workspaceId: 'ws-a', workspaceName: '工作区 A' })
  assert.equal(a1.ok, true, a1.message)
  runA1 = a1.state.runs[0]
  assert.equal(runA1.workspaceId, 'ws-a')
  assert.equal(runA1.workspaceName, '工作区 A')

  // 工作区 B 运行（仅 workspaceHint：名称取提示，ID 由名称稳定派生）
  const b = await postTeam({ action: 'start_run', goal: '工作区 B 运行', sessionId: 'session-B', workspaceHint: '工作区 B' })
  assert.equal(b.ok, true, b.message)
  runB = b.state.runs[0]
  assert.equal(runB.workspaceName, '工作区 B')
  assert.match(runB.workspaceId, /^ws-/)

  // 工作区 A 运行二（同一工作区第二次运行）
  const a2 = await postTeam({ action: 'start_run', goal: '工作区 A 运行二', sessionId: 'session-A', workspaceId: 'ws-a', workspaceName: '工作区 A' })
  assert.equal(a2.ok, true, a2.message)
  runA2 = a2.state.runs[0]

  // 工作区 C：创建成员/任务后归档，不应进入 globalView
  const c = await postTeam({ action: 'start_run', goal: '工作区 C 已归档运行', sessionId: 'session-C', workspaceId: 'ws-c', workspaceName: '工作区 C' })
  assert.equal(c.ok, true, c.message)
  runC = c.state.runs[0]
  assert.equal((await postTeam({ action: 'report_agent', sessionId: 'session-C', runId: runC.id, name: 'gamma', role: 'qa', status: 'running' })).ok, true)
  assert.equal((await postTeam({ action: 'sync_tasks', sessionId: 'session-C', runId: runC.id, tasks: [{ id: 'c1', subject: '已归档任务', status: 'running', owner: 'gamma' }] })).ok, true)
  const fin = await postTeam({ action: 'finish_run', sessionId: 'session-C', runId: runC.id, summary: '归档运行 C' })
  assert.equal(fin.ok, true, fin.message)

  // 成员与任务
  assert.equal((await postTeam({ action: 'report_agent', sessionId: 'session-A', runId: runA1.id, name: 'alpha-done', role: 'reviewer', status: 'done' })).ok, true)
  assert.equal((await postTeam({ action: 'sync_tasks', sessionId: 'session-A', runId: runA1.id, tasks: [{ id: 'a1', subject: 'A1 任务', status: 'done', owner: 'alpha-done' }] })).ok, true)

  assert.equal((await postTeam({ action: 'report_agent', sessionId: 'session-A', runId: runA2.id, name: 'alpha', role: 'coder', status: 'running' })).ok, true)
  assert.equal((await postTeam({
    action: 'sync_tasks',
    sessionId: 'session-A',
    runId: runA2.id,
    tasks: [
      { id: 't1', subject: 'A2 任务一', status: 'running', owner: 'alpha' },
      { id: 't2', subject: 'A2 任务二', status: 'pending', owner: 'alpha' }
    ]
  })).ok, true)

  assert.equal((await postTeam({ action: 'report_agent', sessionId: 'session-B', name: 'beta', role: 'coder', status: 'running' })).ok, true)
  assert.equal((await postTeam({ action: 'report_agent', sessionId: 'session-B', name: 'beta-idle', role: 'qa', status: 'idle' })).ok, true)
  assert.equal((await postTeam({ action: 'sync_tasks', sessionId: 'session-B', runId: runB.id, tasks: [{ id: 'b1', subject: 'B 任务', status: 'pending', owner: 'beta' }] })).ok, true)

  const st = await getState()
  const gv = st.globalView
  assert.ok(gv && typeof gv === 'object', 'stateView 必须返回 globalView')
  assert.deepEqual(Object.keys(gv).sort(), ['agents', 'counts', 'logs', 'runs', 'tasks', 'workspaces'])

  // runs：只含 status==='running'，保持 runs 原顺序（新建在前）
  assert.deepEqual(gv.runs.map((r) => r.id), [runA2.id, runB.id, runA1.id])
  assert.ok(!gv.runs.some((r) => r.id === runC.id), '已归档运行不得进入 globalView')
  const gA2 = gv.runs.find((r) => r.id === runA2.id)
  for (const k of ['id', 'sessionId', 'workspaceId', 'workspaceName', 'goal', 'status', 'playbookName', 'createdAt', 'updatedAt', 'agents', 'tasks', 'logs']) {
    assert.ok(Object.prototype.hasOwnProperty.call(gA2, k), `globalView.runs 条目应含字段 ${k}`)
  }
  assert.equal(gA2.sessionId, 'session-A')
  assert.equal(gA2.workspaceId, 'ws-a')
  assert.equal(gA2.workspaceName, '工作区 A')
  assert.equal(gA2.goal, '工作区 A 运行二')
  assert.equal(gA2.status, 'running')
  assert.equal(gA2.agents.length, 1)
  assert.equal(gA2.agents[0].name, 'alpha')
  assert.equal(gA2.tasks.length, 2)
  assert.ok(Array.isArray(gA2.logs) && gA2.logs.length > 0)

  // tasks：每条附 runId/sessionId/goal/workspaceId/workspaceName
  assert.equal(gv.tasks.length, 4)
  const tB = gv.tasks.find((t) => t.id === 'b1')
  assert.ok(tB)
  assert.equal(tB.runId, runB.id)
  assert.equal(tB.sessionId, 'session-B')
  assert.equal(tB.goal, '工作区 B 运行')
  assert.equal(tB.workspaceId, runB.workspaceId)
  assert.equal(tB.workspaceName, '工作区 B')
  assert.equal(tB.title, 'B 任务')
  assert.equal(tB.status, 'pending')
  assert.equal(tB.owner, 'beta')
  assert.equal(gv.tasks.filter((t) => t.runId === runA2.id).length, 2)
  assert.equal(gv.tasks.filter((t) => t.runId === runA1.id).length, 1)
  assert.ok(!gv.tasks.some((t) => t.id === 'c1'), '已归档运行的任务不得进入 globalView.tasks')

  // agents：每条附 runId/sessionId/goal/workspaceId/workspaceName
  assert.equal(gv.agents.length, 4)
  const agentBeta = gv.agents.find((a) => a.name === 'beta' && a.runId === runB.id)
  assert.ok(agentBeta)
  assert.equal(agentBeta.sessionId, 'session-B')
  assert.equal(agentBeta.goal, '工作区 B 运行')
  assert.equal(agentBeta.workspaceId, runB.workspaceId)
  assert.equal(agentBeta.workspaceName, '工作区 B')
  assert.equal(agentBeta.role, 'coder')
  assert.equal(agentBeta.status, 'running')
  assert.ok(!gv.agents.some((a) => a.name === 'gamma'), '已归档运行的成员不得进入 globalView.agents')

  // workspaces：按 workspaceId 去重汇总（按首次出现顺序）
  assert.deepEqual(gv.workspaces, [
    { id: 'ws-a', name: '工作区 A', runCount: 2 },
    { id: runB.workspaceId, name: '工作区 B', runCount: 1 }
  ])

  // counts
  assert.deepEqual(gv.counts, { runs: 3, tasks: 4, agents: 4, runningAgents: 2, workspaces: 2 })

  // logs：按运行 updatedAt 倒序（runB 最后被更新，日志在最前）；每条附归属字段
  assert.ok(gv.logs.length > 0 && gv.logs.length <= 80)
  assert.equal(gv.logs[0].runId, runB.id)
  assert.equal(gv.logs[0].sessionId, 'session-B')
  assert.equal(gv.logs[0].goal, '工作区 B 运行')
  assert.equal(gv.logs[0].workspaceId, runB.workspaceId)
  assert.equal(gv.logs[0].workspaceName, '工作区 B')
  assert.ok(typeof gv.logs[0].text === 'string' && gv.logs[0].text.length > 0)
  const firstLogIndex = (id) => gv.logs.findIndex((l) => l.runId === id)
  assert.ok(firstLogIndex(runB.id) < firstLogIndex(runA2.id), 'runB 日志应排在 runA2 之前')
  assert.ok(firstLogIndex(runA2.id) < firstLogIndex(runA1.id), 'runA2 日志应排在 runA1 之前')
  assert.ok(!gv.logs.some((l) => l.runId === runC.id))
})

/* ---------- 2. 会话投影不变 + globalView 全量 ---------- */

test('GLOBAL-02: 带 sessionId 的会话投影保持不变（currentRunId/roster/isCurrent），globalView 仍全量可见', async () => {
  const global = await getState()
  const gvAll = global.globalView

  const stateA = await getState('?sessionId=session-A')
  assert.equal(stateA.currentRunId, runA2.id)
  assert.equal(stateA.roster.currentRunId, runA2.id)
  assert.deepEqual(stateA.roster.currentMembers.map((m) => m.name), ['alpha'])
  assert.equal(stateA.runs.find((r) => r.id === runA2.id).isCurrent, true)
  assert.equal(stateA.runs.find((r) => r.id === runB.id).isCurrent, false)
  assert.equal(stateA.runs.find((r) => r.id === runB.id).memberScope, 'history')
  // 会话投影未裁剪 globalView
  assert.deepEqual(stateA.globalView.runs.map((r) => r.id), [runA2.id, runB.id, runA1.id])
  assert.ok(stateA.globalView.tasks.some((t) => t.runId === runB.id && t.id === 'b1'), '其他会话的任务仍应在 globalView.tasks')
  assert.ok(stateA.globalView.agents.some((a) => a.runId === runB.id && a.name === 'beta'))
  assert.deepEqual(stateA.globalView, gvAll)

  const stateB = await getState('?sessionId=session-B')
  assert.equal(stateB.currentRunId, runB.id)
  assert.equal(stateB.roster.currentRunId, runB.id)
  assert.deepEqual(stateB.roster.currentMembers.map((m) => m.name).sort(), ['beta', 'beta-idle'])
  assert.equal(stateB.runs.find((r) => r.id === runB.id).isCurrent, true)
  assert.equal(stateB.runs.find((r) => r.id === runA2.id).isCurrent, false)
  assert.deepEqual(stateB.globalView.runs.map((r) => r.id), [runA2.id, runB.id, runA1.id])
  assert.deepEqual(stateB.globalView, gvAll)

  // 未知会话：currentRunId 显式为 null（不回退到其他会话），globalView 仍全量
  const stateNone = await getState('?sessionId=session-unknown')
  assert.equal(stateNone.currentRunId, null)
  assert.equal(stateNone.roster.currentRunId, null)
  assert.deepEqual(stateNone.roster.currentMembers, [])
  assert.deepEqual(stateNone.globalView.runs.map((r) => r.id), [runA2.id, runB.id, runA1.id])
  assert.deepEqual(stateNone.globalView, gvAll)

  // 显式 runId 选择优先于 sessionId，globalView 不变
  const stateRun = await getState('?sessionId=session-B&runId=' + encodeURIComponent(runA1.id))
  assert.equal(stateRun.currentRunId, runA1.id)
  assert.deepEqual(stateRun.globalView, gvAll)
})

/* ---------- 3. 纯函数空态/字段缺失安全 ---------- */

test('GLOBAL-03: 空态/字段缺失安全回退，纯函数不修改原数组，normalizeRun 保留工作区默认值', () => {
  const empty = { runs: [], tasks: [], agents: [], logs: [], workspaces: [], counts: { runs: 0, tasks: 0, agents: 0, runningAgents: 0, workspaces: 0 } }
  assert.deepEqual(mod.globalViewOf({ runs: [] }), empty)
  assert.deepEqual(mod.globalViewOf({}), empty)
  assert.deepEqual(mod.globalViewOf(null), empty)
  assert.deepEqual(mod.globalViewOf('not-a-state'), empty)

  // 字段缺失/类型错误的 running run：安全回退，不抛错
  const minimal = mod.globalViewOf({
    runs: [
      { id: 'r-min', status: 'running' },
      { id: 'r-bad', status: 'running', agents: 'oops', tasks: null, logs: 42, sessionId: '', goal: 123, workspaceId: '', workspaceName: '   ' },
      { id: 'r-done', status: 'done', tasks: [{ id: 'x' }], agents: [{ name: 'x', status: 'running' }], logs: [{ time: '00:00:00', text: 'done-log', kind: 'system' }] },
      null,
      { id: 'r-no-status' }
    ]
  })
  assert.deepEqual(minimal.runs.map((r) => r.id), ['r-min', 'r-bad'])
  const rMin = minimal.runs[0]
  assert.equal(rMin.workspaceId, 'default')
  assert.equal(rMin.workspaceName, '默认工作区')
  assert.equal(rMin.sessionId, null)
  assert.equal(rMin.goal, '')
  assert.equal(rMin.playbookName, null)
  assert.equal(rMin.createdAt, null)
  assert.equal(rMin.updatedAt, null)
  assert.deepEqual(rMin.agents, [])
  assert.deepEqual(rMin.tasks, [])
  assert.deepEqual(rMin.logs, [])
  const rBad = minimal.runs[1]
  assert.deepEqual(rBad.agents, [])
  assert.deepEqual(rBad.tasks, [])
  assert.deepEqual(rBad.logs, [])
  assert.equal(rBad.workspaceId, 'default')
  assert.equal(rBad.workspaceName, '默认工作区')
  assert.equal(rBad.sessionId, null)
  assert.equal(rBad.goal, '')
  assert.deepEqual(minimal.tasks, [])
  assert.deepEqual(minimal.agents, [])
  assert.deepEqual(minimal.logs, [])
  assert.deepEqual(minimal.workspaces, [{ id: 'default', name: '默认工作区', runCount: 2 }])
  assert.deepEqual(minimal.counts, { runs: 2, tasks: 0, agents: 0, runningAgents: 0, workspaces: 1 })
  assert.ok(!minimal.runs.some((r) => r.id === 'r-done'), 'done run 不纳入')

  // 纯函数：不修改原数组/原对象，浅拷贝展开
  const input = {
    runs: [{
      id: 'r-pure',
      status: 'running',
      sessionId: 'session-P',
      goal: '纯函数测试',
      workspaceId: 'ws-p',
      workspaceName: '工作区 P',
      updatedAt: '2027-01-02T00:00:00.000Z',
      agents: [{ name: 'p-agent', status: 'running' }],
      tasks: [{ id: 'p1', title: '任务', status: 'running' }],
      logs: [{ time: '10:00:00', text: '日志', kind: 'system' }]
    }]
  }
  const snapshot = JSON.stringify(input)
  const gv = mod.globalViewOf(input)
  assert.equal(JSON.stringify(input), snapshot, 'globalViewOf 不得修改输入')
  assert.notEqual(gv.runs, input.runs)
  assert.notEqual(gv.runs[0].agents, input.runs[0].agents)
  assert.notEqual(gv.runs[0].tasks, input.runs[0].tasks)
  assert.notEqual(gv.runs[0].logs, input.runs[0].logs)
  assert.notEqual(gv.tasks[0], input.runs[0].tasks[0])
  assert.notEqual(gv.agents[0], input.runs[0].agents[0])
  assert.notEqual(gv.logs[0], input.runs[0].logs[0])
  assert.equal(input.runs[0].tasks[0].runId, undefined, '原任务对象不得被附加归属字段')
  assert.equal(gv.tasks[0].runId, 'r-pure')
  assert.equal(gv.tasks[0].workspaceId, 'ws-p')
  assert.equal(gv.tasks[0].workspaceName, '工作区 P')
  assert.equal(gv.tasks[0].sessionId, 'session-P')
  assert.equal(gv.tasks[0].goal, '纯函数测试')
  assert.equal(gv.agents[0].runId, 'r-pure')
  assert.equal(gv.logs[0].runId, 'r-pure')
  assert.equal(gv.logs[0].sessionId, 'session-P')

  // 日志上限：单运行最多保留 20 条，跨运行汇总最多 80 条，均按时间倒序
  const manyLogs = Array.from({ length: 50 }, (_, i) => ({ time: '10:00:00', text: 'L' + i, kind: 'system' }))
  const olderLogs = Array.from({ length: 60 }, (_, i) => ({ time: '09:00:00', text: 'O' + i, kind: 'system' }))
  const capped = mod.globalViewOf({
    runs: [
      { id: 'r-new', status: 'running', sessionId: 's-new', goal: '新运行', workspaceId: 'ws-n', workspaceName: '新工作区', updatedAt: '2027-01-02T02:00:00.000Z', logs: manyLogs },
      { id: 'r-old', status: 'running', sessionId: 's-old', goal: '旧运行', workspaceId: 'ws-o', workspaceName: '旧工作区', updatedAt: '2027-01-02T01:00:00.000Z', logs: olderLogs }
    ]
  })
  assert.equal(capped.runs[0].logs.length, 20, 'globalView.runs[].logs 只保留最近 20 条')
  assert.equal(capped.runs[0].logs[0].text, 'L30')
  assert.equal(capped.runs[0].logs[19].text, 'L49')
  assert.equal(capped.runs[1].logs.length, 20)
  assert.equal(capped.logs.length, 80, 'globalView.logs 上限 80 条')
  assert.equal(capped.logs[0].text, 'L49')
  assert.equal(capped.logs[0].runId, 'r-new')
  assert.equal(capped.logs[0].sessionId, 's-new')
  assert.equal(capped.logs[0].goal, '新运行')
  assert.equal(capped.logs[0].workspaceId, 'ws-n')
  assert.equal(capped.logs[0].workspaceName, '新工作区')
  assert.equal(capped.logs[49].text, 'L0')
  assert.equal(capped.logs[50].text, 'O59', '新运行日志取完后按 updatedAt 倒序接着取旧运行日志')
  assert.equal(capped.logs[50].runId, 'r-old')
  assert.equal(capped.logs[79].text, 'O30')
  assert.ok(!capped.logs.some((l) => l.text === 'O29'), '超出最近 80 条的旧日志应被截断')

  // normalizeRun 默认值 & 保留自定义
  const normalized = mod.normalize({
    teams: [],
    runs: [
      { id: 'r-legacy', status: 'running', goal: '旧数据' },
      { id: 'r-custom', status: 'running', goal: '新数据', workspaceId: 'ws-x', workspaceName: '工作区 X' }
    ]
  })
  assert.equal(normalized.runs.find((r) => r.id === 'r-legacy').workspaceId, 'default')
  assert.equal(normalized.runs.find((r) => r.id === 'r-legacy').workspaceName, '默认工作区')
  assert.equal(normalized.runs.find((r) => r.id === 'r-custom').workspaceId, 'ws-x')
  assert.equal(normalized.runs.find((r) => r.id === 'r-custom').workspaceName, '工作区 X')
})

/* ---------- 4. HTTP GET /state 与 POST 响应 ---------- */

test('GLOBAL-04: HTTP GET /state 返回 globalView 且不受 sessionId/runId 裁剪；POST 响应同样携带全量 globalView', async () => {
  const urls = [
    '',
    '?sessionId=session-A',
    '?sessionId=session-B',
    '?sessionId=session-unknown',
    '?sessionId=session-A&runId=' + encodeURIComponent(runA1.id)
  ]
  const views = []
  for (const q of urls) {
    const res = await fetch(base + '/plugins/my-teams/state' + q)
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.ok(body.globalView && typeof body.globalView === 'object', `GET /state${q} 应返回 globalView`)
    assert.deepEqual(body.globalView.runs.map((r) => r.id), [runA2.id, runB.id, runA1.id], `GET /state${q} 的 globalView 不应被裁剪`)
    assert.deepEqual(body.globalView.counts, { runs: 3, tasks: 4, agents: 4, runningAgents: 2, workspaces: 2 })
    for (const t of body.globalView.tasks) {
      for (const k of ['runId', 'sessionId', 'goal', 'workspaceId', 'workspaceName']) {
        assert.ok(Object.prototype.hasOwnProperty.call(t, k), `globalView.tasks 条目应含 ${k}`)
      }
    }
    for (const a of body.globalView.agents) {
      for (const k of ['runId', 'sessionId', 'goal', 'workspaceId', 'workspaceName']) {
        assert.ok(Object.prototype.hasOwnProperty.call(a, k), `globalView.agents 条目应含 ${k}`)
      }
    }
    for (const l of body.globalView.logs) {
      for (const k of ['runId', 'sessionId', 'goal', 'workspaceId', 'workspaceName']) {
        assert.ok(Object.prototype.hasOwnProperty.call(l, k), `globalView.logs 条目应含 ${k}`)
      }
    }
    views.push(body.globalView)
  }
  for (const v of views.slice(1)) assert.deepEqual(v, views[0], '不同 sessionId/runId 下 globalView 应完全一致')

  // POST 响应（applyTeamAction 的 view）同样带全量 globalView，会话归属仍按 sessionId
  const listed = await postTeam({ action: 'list', sessionId: 'session-A' })
  assert.equal(listed.ok, true)
  assert.ok(listed.state.globalView, 'POST 响应 state 应带 globalView')
  assert.deepEqual(listed.state.globalView, views[0])
  assert.equal(listed.state.currentRunId, runA2.id)
  assert.equal(listed.state.roster.currentRunId, runA2.id)
})

/* ---------- 5. start_run 工作区采集 ---------- */

test('GLOBAL-05: start_run 工作区采集（显式 / workspaceHint / 宿主 exec.agent.session / 默认值）', async () => {
  // 1) 显式 workspaceId + workspaceName
  const explicit = await postTeam({ action: 'start_run', goal: '显式工作区采集', sessionId: 'session-W', workspaceId: 'ws-explicit', workspaceName: '显式工作区' })
  assert.equal(explicit.ok, true, explicit.message)
  const rExplicit = explicit.state.runs[0]
  assert.equal(rExplicit.workspaceId, 'ws-explicit')
  assert.equal(rExplicit.workspaceName, '显式工作区')

  // 2) 仅 workspaceHint：名称取提示，ID 由名称稳定派生（同名同 ID）
  const hint1 = await postTeam({ action: 'start_run', goal: '提示工作区采集一', sessionId: 'session-W', workspaceHint: '我的团队' })
  const hint2 = await postTeam({ action: 'start_run', goal: '提示工作区采集二', sessionId: 'session-W', workspaceHint: '我的团队' })
  assert.equal(hint1.ok, true, hint1.message)
  assert.equal(hint2.ok, true, hint2.message)
  const rHint1 = hint1.state.runs[0]
  const rHint2 = hint2.state.runs[0]
  assert.equal(rHint1.workspaceName, '我的团队')
  assert.match(rHint1.workspaceId, /^ws-/)
  assert.equal(rHint1.workspaceId, rHint2.workspaceId, '同名工作区应派生相同 ID')
  assert.notEqual(rHint1.workspaceId, 'ws-explicit')

  // 3) 无任何工作区信息：默认值，不臆造具体名称
  const fallback = await postTeam({ action: 'start_run', goal: '默认工作区采集', sessionId: 'session-W' })
  assert.equal(fallback.ok, true, fallback.message)
  const rFallback = fallback.state.runs[0]
  assert.equal(rFallback.workspaceId, 'default')
  assert.equal(rFallback.workspaceName, '默认工作区')

  // 4) 宿主 exec.agent.session 上下文（只读采集 workspaceId / workspaceName）
  const execAgent = { id: 'session-exec', session: { id: 'session-exec', workspaceId: 'ws-exec', workspaceName: '执行器工作区' } }
  const execStarted = await mod.starReportTool.execute({ action: 'start_run', goal: '宿主上下文工作区采集' }, { agent: execAgent })
  assert.match(execStarted, /星阵上报成功（start_run）/)
  const stExec = await getState('?sessionId=session-exec')
  const rExec = stExec.runs.find((r) => r.id === stExec.currentRunId)
  assert.ok(rExec)
  assert.equal(rExec.sessionId, 'session-exec')
  assert.equal(rExec.workspaceId, 'ws-exec')
  assert.equal(rExec.workspaceName, '执行器工作区')
  assert.ok(stExec.globalView.workspaces.some((w) => w.id === 'ws-exec' && w.name === '执行器工作区' && w.runCount === 1))
  assert.ok(stExec.globalView.runs.some((r) => r.id === rExec.id && r.workspaceName === '执行器工作区'))

  // 5) 宿主 session.workspace 对象形态
  const execObjAgent = { id: 'session-exec-obj', session: { id: 'session-exec-obj', workspace: { id: 'ws-obj', name: '对象工作区' } } }
  const execObjStarted = await mod.starReportTool.execute({ action: 'start_run', goal: '宿主对象工作区采集' }, { agent: execObjAgent })
  assert.match(execObjStarted, /星阵上报成功（start_run）/)
  const stObj = await getState('?sessionId=session-exec-obj')
  const rObj = stObj.runs.find((r) => r.id === stObj.currentRunId)
  assert.ok(rObj)
  assert.equal(rObj.workspaceId, 'ws-obj')
  assert.equal(rObj.workspaceName, '对象工作区')

  // 6) 宿主上下文缺失工作区字段（仅有 cwd）：回退默认值，绝不臆造具体工作区名
  const execNoWsAgent = { id: 'session-exec-none', session: { id: 'session-exec-none', cwd: 'D:/some/where' } }
  const execNoWs = await mod.starReportTool.execute({ action: 'start_run', goal: '宿主上下文缺省工作区' }, { agent: execNoWsAgent })
  assert.match(execNoWs, /星阵上报成功（start_run）/)
  const stNone = await getState('?sessionId=session-exec-none')
  const rNone = stNone.runs.find((r) => r.id === stNone.currentRunId)
  assert.ok(rNone)
  assert.equal(rNone.workspaceId, 'default')
  assert.equal(rNone.workspaceName, '默认工作区', '宿主上下文缺失时不得臆造工作区名')

  // globalView 同步反映新增工作区
  const stAll = await getState()
  const wsIds = stAll.globalView.workspaces.map((w) => w.id)
  for (const id of ['ws-explicit', rHint1.workspaceId, 'default', 'ws-exec', 'ws-obj']) {
    assert.ok(wsIds.includes(id), `globalView.workspaces 应含 ${id}`)
  }
  assert.equal(stAll.globalView.counts.workspaces, wsIds.length)
  assert.equal(stAll.globalView.counts.runs, stAll.globalView.runs.length)
  assert.equal(stAll.globalView.counts.tasks, stAll.globalView.tasks.length)
  assert.equal(stAll.globalView.counts.agents, stAll.globalView.agents.length)
})
