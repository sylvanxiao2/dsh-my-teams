import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import http from 'node:http'

// 隔离数据文件：导入 index.js 会读写 ~/.dsh/my-teams.json，这里重定向到临时目录。
const tmp = mkdtempSync(join(tmpdir(), 'my-teams-mirror-test-'))
process.env.USERPROFILE = tmp
process.env.HOME = tmp

const mod = await import('../index.js')
const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8')

/* ---------- 假宿主：agents / subagents / agentTeams ---------- */
const rootAgent = { id: 'root-session-1' }
const childAgent = { id: 'child-1', root: rootAgent }
let board = []
let teamEnabled = true
const listCalls = []
const services = {
  subagents: { rootOf: (a) => (a && a.root) || a },
  agents: { list: () => [rootAgent, childAgent] },
  agentTeams: {
    isEnabled: (caller) => teamEnabled && caller === rootAgent,
    listTasks: (caller) => {
      listCalls.push(caller)
      if (!teamEnabled) throw new Error('TEAM_DISABLED')
      return board.map((t) => ({ ...t }))
    }
  }
}
const routes = new Map()
const listeners = new Map()
const registeredTools = new Map()
const fakeCtx = {
  get (name) { return services[name] },
  on (event, fn) { listeners.set(event, fn) },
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
after(() => new Promise((resolve) => server.close(resolve)))

async function postTeam (body) {
  const res = await fetch(base + '/plugins/my-teams/team', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  return res.json()
}

async function getState () {
  const res = await fetch(base + '/plugins/my-teams/state')
  return res.json()
}

/* ---------- 1. 纯函数 ---------- */

test('MIRROR-01: mapTeamTaskStatus 映射宿主/面板状态', () => {
  assert.equal(mod.mapTeamTaskStatus('pending'), 'pending')
  assert.equal(mod.mapTeamTaskStatus('in_progress'), 'running')
  assert.equal(mod.mapTeamTaskStatus('completed'), 'done')
  assert.equal(mod.mapTeamTaskStatus('deleted'), 'deleted')
  assert.equal(mod.mapTeamTaskStatus('running'), 'running')
  assert.equal(mod.mapTeamTaskStatus('done'), 'done')
  assert.equal(mod.mapTeamTaskStatus('waiting'), 'waiting')
  assert.equal(mod.mapTeamTaskStatus('unknown-status'), 'pending')
  assert.equal(mod.mapTeamTaskStatus(undefined), 'pending')
})

test('MIRROR-02: boardToPanelTasks 字段映射、deleted 移除、model 保留/按 owner 补齐', () => {
  const board = [
    { id: 't1', subject: '实现镜像', status: 'in_progress', owner: 'coder', blockedBy: ['t0'], writeScopes: ['index.js', 'tests/'], revision: 2 },
    { id: 't2', subject: '补测试', status: 'completed', owner: 'qa', blockedBy: [], writeScopes: [] },
    { id: 't3', subject: '已删除', status: 'deleted', owner: 'ghost', blockedBy: [], writeScopes: [] },
    { id: 't4', title: '等待依赖', status: 'pending', ownerName: 'qa', blocked_by: ['t1'], write_scopes: ['docs/**'] }
  ]
  const prev = new Map([['t1', { id: 't1', model: 'deepseek-v4.1-flash · high' }]])
  const agents = [{ name: 'qa', model: 'deepseek-chat' }]
  const tasks = mod.boardToPanelTasks(board, prev, agents)
  assert.equal(tasks.length, 3)
  assert.deepEqual(tasks.find((t) => t.id === 't1'), {
    id: 't1',
    title: '实现镜像',
    status: 'running',
    owner: 'coder',
    model: 'deepseek-v4.1-flash · high',
    dep: 't0',
    scope: 'index.js,tests/'
  })
  const t2 = tasks.find((t) => t.id === 't2')
  assert.equal(t2.status, 'done')
  assert.equal(t2.model, 'deepseek-chat')
  const t4 = tasks.find((t) => t.id === 't4')
  assert.equal(t4.title, '等待依赖')
  assert.equal(t4.status, 'pending')
  assert.equal(t4.owner, 'qa')
  assert.equal(t4.dep, 't1')
  assert.equal(t4.scope, 'docs/**')
  assert.equal(tasks.some((t) => t.id === 't3'), false, 'deleted 条目必须被移除')
})

test('MIRROR-03: boardToPanelTasks 上限 80 条', () => {
  const big = Array.from({ length: 120 }, (_, i) => ({
    id: `b${i}`, subject: `任务${i}`, status: 'pending', owner: '', blockedBy: [], writeScopes: []
  }))
  const tasks = mod.boardToPanelTasks(big, new Map())
  assert.equal(tasks.length, 80)
  assert.equal(tasks[0].id, 'b0')
  assert.equal(tasks[79].id, 'b79')
})

test('MIRROR-04: 源码契约（tools/result 调用镜像、sync_tasks/report_task 归一化、GET 拉取、只读导出）', () => {
  assert.match(source, /ctx\.on\('tools\/result',\s*\(exec, result\) => \{[\s\S]{0,400}?mirrorTasksOnToolResult\(ctx, exec, result\)/)
  assert.match(source, /case 'sync_tasks':[\s\S]{0,900}?mapTeamTaskStatus\(raw\.status\)/)
  assert.match(source, /if \(status === 'deleted'\) continue/)
  assert.match(source, /case 'report_task':[\s\S]{0,600}?mapTeamTaskStatus\(body\.status\)/)
  assert.match(source, /req\.method === 'GET'\) \{[\s\S]{0,200}?pullLiveBoardTasks\(pluginCtx\)/)
  assert.match(source, /export \{[\s\S]*?mapTeamTaskStatus,[\s\S]*?boardToPanelTasks,/)
})

/* ---------- 2. 手动上报归一化（sync_tasks / report_task） ---------- */

test('MIRROR-05: sync_tasks 接受 in_progress/completed、跳过 deleted 并保留字段映射', async () => {
  const started = await postTeam({ action: 'start_run', goal: '任务板镜像集成测试' })
  assert.equal(started.ok, true)
  const runId = started.state.runs[0].id

  const synced = await postTeam({
    action: 'sync_tasks',
    runId,
    tasks: [
      { id: 's1', subject: '进行中任务', status: 'in_progress', owner: 'coder', model: 'm-1', blockedBy: ['s0'], writeScopes: ['index.js', 'tests/'] },
      { id: 's2', subject: '已完成任务', status: 'completed', owner: 'qa' },
      { id: 's3', subject: '已删除任务', status: 'deleted', owner: 'ghost' },
      { id: 's4', subject: '等待任务', status: 'waiting', owner: 'qa', blocked_by: ['s1'], write_scopes: ['docs/**'] }
    ]
  })
  assert.equal(synced.ok, true)
  const run = synced.state.runs.find((r) => r.id === runId)
  assert.equal(run.tasks.length, 3)
  const s1 = run.tasks.find((t) => t.id === 's1')
  assert.equal(s1.status, 'running')
  assert.equal(s1.title, '进行中任务')
  assert.equal(s1.owner, 'coder')
  assert.equal(s1.model, 'm-1')
  assert.equal(s1.dep, 's0')
  assert.equal(s1.scope, 'index.js,tests/')
  assert.equal(run.tasks.find((t) => t.id === 's2').status, 'done')
  assert.equal(run.tasks.find((t) => t.id === 's3'), undefined, 'deleted 条目应被跳过')
  const s4 = run.tasks.find((t) => t.id === 's4')
  assert.equal(s4.status, 'waiting')
  assert.equal(s4.dep, 's1')
  assert.equal(s4.scope, 'docs/**')

  // report_task 同样接受宿主状态，并保留既有 model；deleted 表示移除。
  const r1 = await postTeam({ action: 'report_task', runId, id: 'r1', title: '上报任务', status: 'in_progress', owner: 'coder', model: 'm-2' })
  assert.equal(r1.state.runs.find((r) => r.id === runId).tasks.find((t) => t.id === 'r1').status, 'running')
  const r2 = await postTeam({ action: 'report_task', runId, id: 'r1', status: 'completed' })
  const rt = r2.state.runs.find((r) => r.id === runId).tasks.find((t) => t.id === 'r1')
  assert.equal(rt.status, 'done')
  assert.equal(rt.model, 'm-2', 'report_task 未传 model 时应保留既有值')
  const r3 = await postTeam({ action: 'report_task', runId, id: 'r1', status: 'deleted' })
  assert.equal(r3.ok, true)
  assert.equal(r3.state.runs.find((r) => r.id === runId).tasks.find((t) => t.id === 'r1'), undefined)
})

/* ---------- 3. tools/result 回调自动镜像 ---------- */

test('MIRROR-06: team_task_* 工具成功后经 tools/result 自动镜像到绑定运行（子 Agent 调用归到根 Agent）', async () => {
  assert.equal(typeof listeners.get('tools/result'), 'function')
  // 通过 star_report 工具 execute 启动：写入 delegationReadiness（rootKey ↔ runId 绑定）。
  const startedText = await mod.starReportTool.execute({ action: 'start_run', goal: '任务板镜像 tools/result 回调测试' }, { agent: rootAgent })
  assert.match(startedText, /星阵上报成功（start_run）/)
  const state0 = await getState()
  const mirrorRunId = state0.runs[0].id
  assert.equal(state0.runs[0].status, 'running')

  board = [
    { id: 'm1', subject: '宿主任务一', status: 'in_progress', owner: 'coder', blockedBy: [], writeScopes: ['index.js'] },
    { id: 'm2', subject: '宿主任务二', status: 'pending', owner: 'qa', blockedBy: ['m1'], writeScopes: ['tests/**'] }
  ]
  listeners.get('tools/result')({ name: 'team_task_update', agent: childAgent }, { isError: false, value: {} })

  const st = await getState()
  const run = st.runs.find((r) => r.id === mirrorRunId)
  assert.equal(run.tasks.length, 2)
  assert.equal(run.tasks[0].id, 'm1')
  assert.equal(run.tasks[0].title, '宿主任务一')
  assert.equal(run.tasks[0].status, 'running')
  assert.equal(run.tasks[0].scope, 'index.js')
  assert.equal(run.tasks[1].id, 'm2')
  assert.equal(run.tasks[1].dep, 'm1')
  assert.equal(run.tasks[1].scope, 'tests/**')
  assert.equal(listCalls[listCalls.length - 1], rootAgent, 'listTasks 的 caller 必须是根 Agent')

  // 多会话隔离：另一个未绑定的运行不被覆盖。
  const other = st.runs.find((r) => r.id !== mirrorRunId && r.status === 'running' && r.tasks.some((t) => t.id === 's1'))
  assert.ok(other, '前一步手动同步的运行仍应保留自己的任务')
  assert.equal(other.tasks.some((t) => t.id === 'm1'), false)

  // 失败结果或非 team_task_* 工具不触发镜像。
  assert.equal(mod.mirrorTasksOnToolResult(fakeCtx, { name: 'team_task_update', agent: childAgent }, { isError: true, error: 'boom' }), false)
  assert.equal(mod.mirrorTasksOnToolResult(fakeCtx, { name: 'ops_bash', agent: childAgent }, { isError: false }), false)
  assert.equal(mod.mirrorTasksOnToolResult(fakeCtx, { name: 'team_task_update', agent: childAgent }, undefined), false)
})

/* ---------- 4. GET /state 轻量校正 ---------- */

test('MIRROR-07: GET /state 拉取实时任务板（deleted 移除），内容不变时不写盘', async () => {
  const beforeState = await getState()
  const mirrorRunId = beforeState.runs[0].id

  board = [
    { id: 'm1', subject: '宿主任务一', status: 'completed', owner: 'coder', blockedBy: [], writeScopes: ['index.js'] },
    { id: 'm2', subject: '宿主任务二', status: 'deleted', owner: 'qa', blockedBy: [], writeScopes: [] },
    { id: 'm3', subject: '宿主任务三', status: 'in_progress', owner: 'qa', blockedBy: ['m1'], writeScopes: ['tests/**'] }
  ]
  const st = await getState()
  const run = st.runs.find((r) => r.id === mirrorRunId)
  assert.equal(run.tasks.length, 2)
  assert.equal(run.tasks[0].id, 'm1')
  assert.equal(run.tasks[0].status, 'done')
  assert.equal(run.tasks[1].id, 'm3')
  assert.equal(run.tasks[1].status, 'running')
  assert.equal(run.tasks[1].dep, 'm1')
  assert.equal(run.tasks.some((t) => t.id === 'm2'), false, 'deleted 任务应被移除')

  // 任务板未变化时再次 GET：updatedAt 不刷新（不写盘）。
  const st2 = await getState()
  assert.equal(st2.updatedAt, st.updatedAt, '内容等价时不应 commit')
  assert.equal(st2.runs.find((r) => r.id === mirrorRunId).updatedAt, run.updatedAt)
})

test('MIRROR-08: 任务板禁用或服务缺失时静默跳过，不影响 GET /state', async () => {
  const st = await getState()
  const mirrorRunId = st.runs[0].id
  teamEnabled = false
  board = [{ id: 'z1', subject: '禁用时不应写入', status: 'pending', owner: '', blockedBy: [], writeScopes: [] }]
  const st2 = await getState()
  assert.equal(st2.runs.find((r) => r.id === mirrorRunId).tasks.length, 2, 'isEnabled=false 时不得镜像')
  assert.equal(mod.pullLiveBoardTasks(fakeCtx), 0)
  assert.equal(mod.mirrorRunTasksFromBoard(fakeCtx, rootAgent, st2.runs.find((r) => r.id === mirrorRunId)), false)

  const noSvcCtx = { get: () => undefined }
  assert.equal(mod.pullLiveBoardTasks(noSvcCtx), 0)
  assert.equal(mod.mirrorRunTasksFromBoard(noSvcCtx, rootAgent, st2.runs.find((r) => r.id === mirrorRunId)), false)
  teamEnabled = true
})

/* ---------- 5. R1 回归：宿主任务板为空时不得清空手工写入的任务 ---------- */

test('MIRROR-09: 空任务板（或全 deleted）不清空已手工写入的任务；非空时仍正常镜像与移除 deleted', async () => {
  // 1) 建立经 star_report start_run 绑定 readiness 的新运行
  const startedText = await mod.starReportTool.execute({ action: 'start_run', goal: '任务板为空时不得清空手工任务（R1 回归）' }, { agent: rootAgent })
  assert.match(startedText, /星阵上报成功（start_run）/)
  let st = await getState()
  const runId = st.runs[0].id
  assert.equal(st.runs[0].status, 'running')

  // 2) 手工 sync_tasks 写入 2 条（只写插件 state，不写宿主任务板）
  const synced = await postTeam({
    action: 'sync_tasks',
    runId,
    tasks: [
      { id: 'h1', subject: '手工任务一', status: 'running', owner: 'coder', model: 'm-a', blockedBy: [], writeScopes: ['index.js'] },
      { id: 'h2', subject: '手工任务二', status: 'pending', owner: 'qa', model: 'm-b', blockedBy: ['h1'], writeScopes: ['tests/**'] }
    ]
  })
  assert.equal(synced.ok, true)
  assert.equal(synced.state.runs.find((r) => r.id === runId).tasks.length, 2)

  // 3) 宿主任务板为空：GET /state 拉取校正不得清空
  board = []
  st = await getState()
  let run = st.runs.find((r) => r.id === runId)
  assert.equal(run.tasks.length, 2, '空任务板不得清空手工任务')
  assert.equal(run.tasks[0].id, 'h1')
  assert.equal(run.tasks[1].id, 'h2')

  // 4) 宿主任务板全部为 deleted：同样不得清空
  board = [{ id: 'h1', subject: '手工任务一', status: 'deleted', owner: 'coder', blockedBy: [], writeScopes: [] }]
  st = await getState()
  run = st.runs.find((r) => r.id === runId)
  assert.equal(run.tasks.length, 2, '全部 deleted 的宿主任务板不得清空手工任务')

  // 5) tools/result 回调（team_task_update 成功）在空任务板时也不得清空
  board = []
  listeners.get('tools/result')({ name: 'team_task_update', agent: childAgent }, { isError: false, value: {} })
  st = await getState()
  run = st.runs.find((r) => r.id === runId)
  assert.equal(run.tasks.length, 2, '空任务板触发 tools/result 不得清空手工任务')
  assert.equal(run.tasks[0].id, 'h1')

  // 6) 宿主任务板非空时正常镜像（覆盖为权威任务板）
  board = [
    { id: 'b1', subject: '宿主任务一', status: 'in_progress', owner: 'coder', blockedBy: [], writeScopes: ['index.js'] },
    { id: 'b2', subject: '宿主任务二', status: 'pending', owner: 'qa', blockedBy: ['b1'], writeScopes: ['tests/**'] }
  ]
  st = await getState()
  run = st.runs.find((r) => r.id === runId)
  assert.equal(run.tasks.length, 2)
  assert.equal(run.tasks[0].id, 'b1')
  assert.equal(run.tasks[0].status, 'running')
  assert.equal(run.tasks[1].id, 'b2')
  assert.equal(run.tasks[1].status, 'pending')

  // 7) 宿主任务板中某任务 deleted 而其余非空：仍正确移除该任务
  board = [
    { id: 'b1', subject: '宿主任务一', status: 'completed', owner: 'coder', blockedBy: [], writeScopes: ['index.js'] },
    { id: 'b2', subject: '宿主任务二', status: 'deleted', owner: 'qa', blockedBy: [], writeScopes: [] },
    { id: 'b3', subject: '宿主任务三', status: 'pending', owner: 'qa', blockedBy: ['b1'], writeScopes: ['docs/**'] }
  ]
  st = await getState()
  run = st.runs.find((r) => r.id === runId)
  assert.equal(run.tasks.length, 2)
  assert.equal(run.tasks[0].id, 'b1')
  assert.equal(run.tasks[0].status, 'done')
  assert.equal(run.tasks[1].id, 'b3')
  assert.equal(run.tasks.some((t) => t.id === 'b2'), false, 'board 非空时 deleted 任务应被移除')

  // 8) 直接调用 mirrorRunTasksFromBoard：空任务板返回 false 且不写盘
  board = []
  const before = await getState()
  assert.equal(mod.mirrorRunTasksFromBoard(fakeCtx, rootAgent, before.runs.find((r) => r.id === runId)), false)
  const after = await getState()
  assert.equal(after.runs.find((r) => r.id === runId).tasks.length, 2)
  assert.equal(after.runs.find((r) => r.id === runId).tasks[0].id, 'b1')
})
