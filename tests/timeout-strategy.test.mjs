import test, { after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * v3.12 超时策略（TO-00~TO-49 / TO-M01 核心项）自动化验收。
 * 隔离状态文件，覆盖宿主状态机、主 Agent 5 动作、用户 7 动作、
 * pendingInterventions 注入与来源防伪造、停止请求/宿主确认分离、
 * 后端能力文案边界、旧 state 兼容、多会话隔离、PROMPT-02 基线与客户端渲染契约。
 */
const tmp = mkdtempSync(join(tmpdir(), 'my-teams-timeout-test-'))
process.env.USERPROFILE = tmp
process.env.HOME = tmp

const REAL_NOW = Date.now
let NOW = 1700000000000
Date.now = () => NOW

const mod = await import('../index.js')
const routes = new Map()
const registeredTools = new Map()
const subagentEndHandlers = []
const subagentStartHandlers = []

const fakeCtx = {
  get (name) {
    if (name === 'subagents') return { rootOf (agent) { return agent && (agent.root || agent) } }
    return undefined
  },
  on (event, handler) {
    if (event === 'subagent/end') subagentEndHandlers.push(handler)
    if (event === 'subagent/start') subagentStartHandlers.push(handler)
  },
  inject (deps, cb) {
    cb({
      effect (fn) { return fn() },
      webServer: { register (route) { routes.set(route.path, route.handler) } },
      systemPrompt: { section () {} },
      tools: {
        register (def) { registeredTools.set(def.name, def) },
        guard () { return () => {} }
      }
    })
  }
}
mod.apply(fakeCtx)

const rootAgent = { id: 'session-to-root' }
const star = (args) => Promise.resolve(mod.starReport(args, { sessionId: rootAgent.id }))

async function callRoute (path, body, method = 'POST') {
  const handler = routes.get(String(path || '').split('?')[0])
  assert.equal(typeof handler, 'function', `应注册路由 ${path}`)
  let status = 0
  let payload = null
  const res = {
    writeHead (s) { status = s },
    end (text) { payload = JSON.parse(text) }
  }
  const req = {
    method,
    url: path,
    headers: { host: '127.0.0.1', 'content-type': 'application/json' },
    on (ev, fn) {
      if (ev === 'data') fn(Buffer.from(JSON.stringify(body || {})))
      if (ev === 'end') fn()
      return this
    },
    destroy () {}
  }
  await handler(req, res)
  return { status, body: payload }
}

const postTeam = (body) => callRoute('/plugins/my-teams/team', body, 'POST').then((r) => r.body)
const getState = (qs = '') => callRoute('/plugins/my-teams/state' + qs, {}, 'GET').then((r) => r.body)
const tick = (now = NOW) => mod.timeoutTickAt(now)
const advance = (ms) => { NOW += ms; return tick(NOW) }
const logsOf = (state, runId) => {
  const run = state.runs.find((r) => r.id === runId)
  return (run && run.logs) || []
}
const textsOf = (state, runId) => logsOf(state, runId).map((l) => l.text).join('\n')
const pendingOf = (state, runId) => {
  const run = state.runs.find((r) => r.id === runId)
  return (run && run.pendingInterventions) || []
}
const memberOf = (state, runId, name) => {
  const t = state && state.timeout
  if (t && t.members && t.members[name]) return t.members[name]
  const view = mod.timeoutViewOf(state, runId, NOW)
  return view.members[name] || null
}

async function startCleanRun (goal = 'TO 超时策略测试', opts = {}) {
  const reset = await postTeam({ action: 'reset', confirm: true })
  assert.equal(reset.ok, true)
  const started = await star({ action: 'start_run', goal })
  assert.equal(started.ok, true)
  assert.match(mod.starReport({ action: 'list' }).message || '共', /共/)
  const runId = mod.starReport({ action: 'list' }).state.currentRunId
  assert.ok(runId)
  await star({ action: 'report_agent', name: 'coder', role: '代码实现', status: 'running', backend: opts.backend || 'spawn' })
  return runId
}

beforeEach(() => {
  NOW = 1700000000000
})

after(() => {
  Date.now = REAL_NOW
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  rmSync(tmp, { recursive: true, force: true })
})

test('TO-01/03/12/15: 默认规则 15 分钟 / 80% 预警 / 2 分钟升级，已用百分比逐秒追平且边界精确', async () => {
  const runId = await startCleanRun()
  const s0 = await getState('?runId=' + runId)
  assert.equal(s0.timeout.config.timeoutMinutes, 15)
  assert.equal(s0.timeout.config.warningRatio, 0.8)
  assert.equal(s0.timeout.config.disposeMinutes, 2)
  assert.equal(s0.timeout.config.tickMs, 1000)
  assert.equal(s0.timeout.config.customMinutesMin, 1)
  assert.equal(s0.timeout.config.customMinutesMax, 120)
  assert.equal(s0.timeout.summary.total, 1)
  assert.equal(s0.timeout.summary.monitored, 1)
  assert.equal(s0.timeout.summary.pending, 0)
  assert.equal(memberOf(s0, runId, 'coder').usedPct, 0)
  assert.equal(memberOf(s0, runId, 'coder').detail, '已用 0% · 阈值 80%')
  assert.equal(memberOf(s0, runId, 'coder').timeText, '剩余 15:00')

  advance(7.5 * 60 * 1000)
  let s = await getState()
  assert.equal(memberOf(s, runId, 'coder').usedPct, 50)
  assert.equal(memberOf(s, runId, 'coder').stage, 'normal')

  advance(4 * 60 * 1000 + 25 * 1000) // 累计 11:55 = 715s → 已用 79%
  s = await getState()
  assert.equal(memberOf(s, runId, 'coder').usedPct, 79)
  assert.equal(memberOf(s, runId, 'coder').stage, 'normal')

  advance(5000) // 恰好 12 分钟 → 已用 80%，剩余 3 分钟
  s = await getState()
  assert.equal(memberOf(s, runId, 'coder').usedPct, 80)
  assert.equal(memberOf(s, runId, 'coder').stage, 'warning')
  assert.equal(memberOf(s, runId, 'coder').timeText, '剩余 03:00')
  assert.equal(memberOf(s, runId, 'coder').detail, '已用 80% · 阈值 80%')
  assert.match(textsOf(s, runId), /来源：系统.*插件提示主 Agent：coder（本地 spawn）即将超时（剩余 03:00），可延长、催促或改派。/)
  assert.equal(pendingOf(s, runId).filter((x) => x.kind === 'timeout-warning').length, 1)

  advance(3 * 60 * 1000) // 恰好 15 分钟 → overdue
  s = await getState()
  assert.equal(memberOf(s, runId, 'coder').stage, 'overdue')
  assert.equal(memberOf(s, runId, 'coder').timeText, '已超时 00:00')
  assert.equal(s.timeout.summary.pending, 1)
  assert.equal(s.timeout.queue.length, 1)
  assert.equal(s.timeout.queue[0].disposeLeftMs, 2 * 60 * 1000)
  assert.equal(s.timeout.queue[0].suggest, '建议：延长 +5 分钟或催促')
  assert.match(textsOf(s, runId), /超时告警：coder（本地 spawn）已超时并进入「待主 Agent 处置」队列。/)

  advance(2 * 60 * 1000 - 1000) // 119s，不升级
  s = await getState()
  assert.equal(logsOf(s, runId).filter((l) => l.text.includes('自动升级')).length, 0)

  advance(1000) // 120s，到点升级且仅一次
  s = await getState()
  assert.equal(logsOf(s, runId).filter((l) => l.text.includes('自动升级：')).length, 1)
  advance(60 * 1000)
  s = await getState()
  assert.equal(logsOf(s, runId).filter((l) => l.text.includes('自动升级：')).length, 1)
})

test('TO-02/16/17/18: 跨阈值窗口初始化与告警去重解耦，重复 tick/重载不覆盖窗口且不重复升级', async () => {
  // 复用上一步运行：先验证 overdueSince/deadlineAt 已初始化
  const runId = mod.starReport({ action: 'list' }).state.currentRunId
  const s = await getState()
  const m = s.timeout.members.coder
  assert.equal(typeof m.overdueSince, 'number')
  assert.equal(m.deadlineAt, m.overdueSince + 2 * 60 * 1000)
  assert.equal(m.overdueNotified, true)
  assert.equal(m.escalated, true)
  const raw = JSON.parse(readFileSync(join(tmp, '.dsh', 'my-teams.json'), 'utf8'))
  assert.equal(mod.normalizeTimeout(raw.timeout).byRun[runId].members.coder.deadlineAt, m.deadlineAt, '重载归一化不覆盖 deadlineAt')

  // 新开一次干净运行，专门验证告警去重标记不阻断窗口初始化
  // （此处直接在同一进程用 reset，通过 HTTP 重置后重跑）
    const fresh = await startCleanRun('TO-02 窗口初始化')
    const rid = fresh
    // 一次性跳到 overdue（模拟隐藏标签页/重启追平）
    NOW += 15 * 60 * 1000 + 3000
    const events = tick(NOW)
    assert.ok(events.some((e) => e.type === 'overdue'))
    assert.ok(!events.some((e) => e.type === 'escalated'), '刚进入超限 3 秒尚未到自动升级窗口')
    const state = await getState()
    const cm = memberOf(state, rid, 'coder')
    assert.equal(cm.stage, 'overdue')
    assert.equal(cm.deadlineAt, cm.overdueSince + 2 * 60 * 1000)
    assert.equal(logsOf(state, rid).filter((l) => l.text.includes('超时告警：')).length, 1)
    NOW += 2 * 60 * 1000
    const esc = tick(NOW)
    assert.ok(esc.some((e) => e.type === 'escalated'), '到 2 分钟处置窗口应补写一次自动升级')
    assert.equal(logsOf(await getState(), rid).filter((l) => l.text.includes('自动升级：')).length, 1)
    // 重复 tick 不覆盖窗口、不重复告警/升级
    const after = tick(NOW + 5000)
    assert.deepEqual(after, [])
    assert.equal(logsOf(await getState(), rid).filter((l) => l.text.includes('超时告警：')).length, 1)
})

test('TO-04/21-26: 待处置队列字段与主 Agent 5 动作（来源：主 Agent），催促后不再显示等待自动升级', async () => {
  const runId = await startCleanRun('TO-04 主 Agent 五动作')
  await star({ action: 'report_agent', name: 'reviewer', role: '代码评审', status: 'running', backend: 'codex' })
  NOW += 15 * 60 * 1000 + 20 * 1000
  tick(NOW)
  let s = await getState()
  assert.equal(s.timeout.queue.length, 2)
  for (const q of s.timeout.queue) {
    assert.ok(q.name && q.backendLabel && q.suggest && q.capDetail && typeof q.overdueMs === 'number' && typeof q.disposeLeftMs === 'number')
    assert.match(q.suggest, q.capStrong ? /延长 \+5 分钟或催促/ : /改派给新 Agent 或拆分重试/)
  }
  assert.equal(memberOf(s, runId, 'coder').detail, '主 Agent 处置窗口 · 距升级 01:40')

  // 1. extend +5 分钟
  assert.equal((await star({ action: 'timeout_action', name: 'coder', op: 'extend' })).ok, true)
  s = await getState()
  assert.equal(memberOf(s, runId, 'coder').stage, 'normal')
  assert.equal(s.timeout.queue.length, 1)
  assert.match(textsOf(s, runId), /来源：主 Agent.*主 Agent已延长 \+5 分钟：coder/)

  // 2. urge（对 reviewer）：清 deadlineAt，详情改为「已处置 · 不再自动升级」
  await star({ action: 'timeout_action', name: 'reviewer', op: 'urge' })
  s = await getState()
  assert.equal(s.timeout.queue.length, 0)
  assert.equal(memberOf(s, runId, 'reviewer').deadlineAt, null)
  assert.equal(memberOf(s, runId, 'reviewer').disposedByLead, true)
  assert.equal(memberOf(s, runId, 'reviewer').detail, '已处置 · 不再自动升级')
  assert.doesNotMatch(textsOf(s, runId), /来源：主 Agent · 主 Agent 催促 reviewer.*等待自动升级/)
  NOW += 3 * 60 * 1000
  tick(NOW)
  // 保持 coder 不过期，隔离 reviewer 的催促与自动升级验证
  await star({ action: 'timeout_action', name: 'coder', op: 'extend' })
  await star({ action: 'timeout_action', name: 'coder', op: 'cancel-monitor' })
  assert.equal(logsOf(await getState(), runId).filter((l) => l.text.includes('自动升级：')).length, 0)

  // 3~5. reassign / split / stop（重新构造一名超时成员后逐个动作）
  await star({ action: 'timeout_action', name: 'reviewer', op: 'reassign' })
  s = await getState()
  assert.equal(memberOf(s, runId, 'reviewer').stage, 'normal')
  assert.equal(memberOf(s, runId, 'reviewer').timeoutMs, 15 * 60 * 1000)
  assert.match(textsOf(s, runId), /来源：主 Agent.*主 Agent已改派给新 Agent：reviewer/)

  NOW += 15 * 60 * 1000 + 1000
  tick(NOW)
  assert.equal((await getState()).timeout.queue.length, 1)
  await star({ action: 'timeout_action', name: 'reviewer', op: 'split' })
  s = await getState()
  assert.equal(s.timeout.queue.length, 0)
  assert.equal(memberOf(s, runId, 'reviewer').stage, 'normal')
  assert.match(textsOf(s, runId), /来源：主 Agent.*主 Agent已拆分重试：reviewer 拆为 2 个子任务并重试/)

  NOW += 15 * 60 * 1000 + 1000
  tick(NOW)
  assert.equal((await getState()).timeout.queue.length, 1)
  const stopRes = await star({ action: 'timeout_action', name: 'reviewer', op: 'stop' })
  assert.equal(stopRes.ok, true)
  s = await getState()
  assert.equal(s.timeout.queue.length, 0)
  assert.equal(memberOf(s, runId, 'reviewer').requestStatus, 'requesting')
  assert.equal(memberOf(s, runId, 'reviewer').stage, 'requesting')
  assert.equal(memberOf(s, runId, 'reviewer').timeText, '等待确认')
  assert.equal(memberOf(s, runId, 'reviewer').detail, '已发送停止请求，等待宿主确认')
  assert.match(textsOf(s, runId), /来源：主 Agent.*主 Agent请求停止 reviewer（Codex）；已发送停止请求，等待宿主确认/)
})

test('TO-05/27-31/35: 用户 7 动作、非法自定义分钟拒绝、pendingInterventions 注入与事件级优先级', async () => {
  const runId = await startCleanRun('TO-05 用户干预')
  const userAct = (name, op, extra = {}) => postTeam(Object.assign({ action: 'timeout_action', runId, name, op, source: 'lead' }, extra))
  // 注意：上面故意传 source:'lead'，用户通道必须强制归为 user，防止伪造主 Agent 来源

  const extend5 = await userAct('coder', 'extend', { minutes: 5 })
  assert.equal(extend5.ok, true)
  let s = await getState()
  assert.equal(memberOf(s, runId, 'coder').timeoutMs, 20 * 60 * 1000)
  assert.match(textsOf(s, runId), /来源：用户.*用户已延长 \+5 分钟：coder/)
  assert.equal(pendingOf(s, runId).at(-1).source, 'user')
  assert.equal(pendingOf(s, runId).at(-1).kind, 'timeout-user-action')
  assert.match(mod.starReport({ action: 'preview' }).promptText, /来源：用户.*已延长 \+5 分钟/)

  for (const bad of ['', '0', '-1', '1.5', '121', '999', 'abc', '120a']) {
    const before = JSON.stringify((await getState()).runs.find((r) => r.id === runId).logs)
    const r = await userAct('coder', 'extend-custom', { minutes: bad })
    assert.equal(r.ok, false, `非法值 ${bad} 必须拒绝`)
    assert.equal(r.message, '请输入 1–120 的整数分钟')
    assert.equal(JSON.stringify((await getState()).runs.find((r) => r.id === runId).logs), before, '非法输入不写日志')
  }
  assert.equal((await userAct('coder', 'extend-custom', { minutes: 1 })).ok, true)
  assert.equal(memberOf(await getState(), runId, 'coder').timeoutMs, 21 * 60 * 1000)
  assert.equal((await userAct('coder', 'extend-custom', { minutes: 120 })).ok, true)
  assert.equal(memberOf(await getState(), runId, 'coder').timeoutMs, 141 * 60 * 1000)

  // 催促 / 改派 / 拆分重试
  assert.equal((await userAct('coder', 'urge')).ok, true)
  assert.match(textsOf(await getState(), runId), /来源：用户.*用户手动催促主 Agent 处置 coder/)
  assert.equal((await userAct('coder', 'reassign')).ok, true)
  assert.equal(memberOf(await getState(), runId, 'coder').timeoutMs, 15 * 60 * 1000)
  assert.match(textsOf(await getState(), runId), /来源：用户.*用户已改派给新 Agent：coder/)
  assert.equal((await userAct('coder', 'split')).ok, true)
  assert.match(textsOf(await getState(), runId), /来源：用户.*用户已拆分重试：coder/)

  // 用户干预事件级优先级：恢复计时后再次自然超时仍入队并自动升级
  NOW += 15 * 60 * 1000 + 1000
  tick(NOW)
  s = await getState()
  assert.equal(s.timeout.queue.length, 1)
  assert.equal((await userAct('coder', 'extend')).ok, true)
  s = await getState()
  assert.equal(s.timeout.queue.length, 0)
  assert.equal(memberOf(s, runId, 'coder').userPriority, false)
  assert.equal(memberOf(s, runId, 'coder').disposedByLead, false)
  assert.equal(memberOf(s, runId, 'coder').stage, 'normal', '延长 5 分钟后回到正常监控')
  assert.equal(memberOf(s, runId, 'coder').detail, '已用 75% · 阈值 80%')
  // 回正常后推进至下一次自然超时
  NOW += 5 * 60 * 1000 + 1000
  tick(NOW)
  s = await getState()
  assert.equal(memberOf(s, runId, 'coder').stage, 'overdue')
  assert.equal(s.timeout.queue.length, 1, '用户干预不永久豁免下一次自然超时')
  NOW += 2 * 60 * 1000
  tick(NOW)
  assert.equal(logsOf(await getState(), runId).filter((l) => l.text.includes('自动升级：')).length, 1)

  // 取消监控 → 恢复监控
  assert.equal((await userAct('coder', 'cancel-monitor')).ok, true)
  s = await getState()
  assert.equal(memberOf(s, runId, 'coder').stage, 'screen')
  assert.equal(memberOf(s, runId, 'coder').timeText, '不限时')
  assert.equal(memberOf(s, runId, 'coder').detail, '超时监控已取消 · 恢复不限时运行')
  assert.equal(s.timeout.summary.monitored, 0)
  const alertsBeforeCancel = logsOf(s, runId).filter((l) => l.text.includes('超时告警：')).length
  NOW += 30 * 60 * 1000
  tick(NOW)
  assert.equal(logsOf(await getState(), runId).filter((l) => l.text.includes('超时告警：')).length, alertsBeforeCancel, '取消监控不再触发告警')
  assert.equal((await userAct('coder', 'restore-monitor')).ok, true)
  s = await getState()
  assert.equal(memberOf(s, runId, 'coder').stage, 'normal')
  assert.equal(s.timeout.summary.monitored, 1)
  assert.match(textsOf(s, runId), /来源：用户.*用户恢复 coder（本地 spawn） 超时监控，重新计时 15 分钟。/)

  // 请求停止（用户通道）→ requesting，且不可伪造宿主确认
  assert.equal((await userAct('coder', 'stop')).ok, true)
  s = await getState()
  assert.equal(memberOf(s, runId, 'coder').requestStatus, 'requesting')
  assert.equal(memberOf(s, runId, 'coder').detail, '已发送停止请求，等待宿主确认')
  assert.equal((await userAct('coder', 'confirm-host')).ok, false, '用户/主 Agent 均不得直接伪造宿主确认')
  assert.equal((await star({ action: 'timeout_action', name: 'coder', op: 'confirm-host' })).ok, false)
})

test('TO-06/36-41: 停止请求/宿主确认分离与本地 spawn vs 外部后端能力文案边界', async () => {
  const runId = await startCleanRun('TO-06 后端能力', { backend: 'spawn' })
  await star({ action: 'report_agent', name: 'researcher', role: '行业研究', status: 'running', backend: 'codex' })
  await star({ action: 'report_agent', name: 'writer', role: 'MRD 撰写', status: 'running', backend: 'claude' })
  await star({ action: 'report_agent', name: 'qa', role: '测试验收', status: 'running' })
  let s = await getState()
  assert.equal(memberOf(s, runId, 'coder').capShort, '可强制停止')
  assert.equal(memberOf(s, runId, 'coder').capDetail, '本地 spawn 进程，可强制停止并确认退出')
  assert.equal(memberOf(s, runId, 'researcher').capShort, '仅能请求停止')
  assert.equal(memberOf(s, runId, 'researcher').capDetail, 'Codex 外部后端，仅能请求停止，无法确认进程终止')
  assert.equal(memberOf(s, runId, 'writer').capDetail, 'Claude Code 外部后端，仅能请求停止，无法确认进程终止')

  // 用户通道对两类后端请求停止
  for (const name of ['coder', 'researcher']) {
    const r = await postTeam({ action: 'timeout_action', runId, name, op: 'stop' })
    assert.equal(r.ok, true)
  }
  s = await getState()
  for (const name of ['coder', 'researcher']) {
    const m = memberOf(s, runId, name)
    assert.equal(m.requestStatus, 'requesting')
    assert.equal(m.stageLabel, '请求停止中')
    assert.equal(m.timeText, '等待确认')
    assert.equal(m.detail, '已发送停止请求，等待宿主确认')
    assert.doesNotMatch(textsOf(s, runId), new RegExp(`宿主已确认进程停止.*${name}`))
  }

  // 真实宿主确认事件（subagent/end）→ confirmed
  assert.equal(mod.timeoutConfirmHost(runId, 'nonexistent').ok, false)
  assert.equal(mod.timeoutConfirmHost(runId, 'coder').ok, true)
  assert.equal(mod.timeoutConfirmHost(runId, 'coder').ok, false, '重复确认幂等')
  assert.equal(mod.timeoutConfirmHost(runId, 'researcher').ok, true)
  s = await getState()
  assert.equal(memberOf(s, runId, 'coder').stageLabel, '已停止')
  assert.equal(memberOf(s, runId, 'coder').timeText, '已停止')
  assert.equal(memberOf(s, runId, 'coder').detail, '宿主已确认进程停止')
  assert.equal(memberOf(s, runId, 'researcher').stageLabel, '停止请求已处理')
  assert.equal(memberOf(s, runId, 'researcher').timeText, '未确认进程终止')
  assert.equal(memberOf(s, runId, 'researcher').detail, '宿主确认停止请求已处理（未确认进程终止）')
  assert.match(textsOf(s, runId), /来源：系统.*宿主确认：coder（本地 spawn）进程已确认停止（本地 spawn 已强制退出）。/)
  assert.match(textsOf(s, runId), /来源：系统.*宿主确认：researcher（Codex）停止请求已由宿主处理（外部后端未确认进程终止）。/)
  assert.equal(s.timeout.summary.monitored, 2)

  // 外部后端全文禁用词审查（成员、队列、日志）
  assert.doesNotMatch(JSON.stringify(s.timeout), /researcher[^\n]{0,160}宿主已确认进程停止/)
  assert.doesNotMatch(textsOf(s, runId).split('\n').filter((l) => l.includes('researcher')).join('\n'), /宿主已确认进程停止/)
  assert.doesNotMatch(textsOf(s, runId), /已杀进程/)
  assert.doesNotMatch(textsOf(s, runId), /处置后 2 分钟自动升级/)

  // subagent/end 事件路径映射 childId→memberName 后自动确认
  subagentStartHandlers.forEach((h) => h({ id: 'child-writer-1', parentSessionId: 'session-to-root', name: 'writer' }))
  assert.equal((await postTeam({ action: 'timeout_action', runId, name: 'writer', op: 'stop' })).ok, true)
  subagentEndHandlers.forEach((h) => h({ id: 'child-writer-1' }))
  assert.equal(memberOf(await getState(), runId, 'writer').requestStatus, 'confirmed')
  assert.equal(memberOf(await getState(), runId, 'writer').stageLabel, '停止请求已处理')
})

test('TO-07/43/44/TO-CONFIG: 汇总计数、日志来源、策略参数校验与持久化', async () => {
  const runId = await startCleanRun('TO-CONFIG 参数')
  await star({ action: 'report_agent', name: 'codex-worker', role: '调研', status: 'running', backend: 'codex' })

  const bad = await postTeam({ action: 'timeout_config', timeoutMinutes: 0 })
  assert.equal(bad.ok, false)
  assert.equal((await getState()).timeout.config.timeoutMinutes, 15)
  assert.equal((await postTeam({ action: 'timeout_config', warningRatio: 1.5 })).ok, false)
  assert.equal((await postTeam({ action: 'timeout_config', disposeMinutes: 61 })).ok, false)
  const ok = await postTeam({ action: 'timeout_config', timeoutMinutes: 10, warningRatio: 0.7, disposeMinutes: 3 })
  assert.equal(ok.ok, true)
  assert.equal((await getState()).timeout.config.timeoutMinutes, 10)
  assert.equal((await getState()).timeout.config.warningRatio, 0.7)
  assert.equal((await getState()).timeout.config.disposeMinutes, 3)
  // 持久化到磁盘并经 normalize 恢复
  const persisted = JSON.parse(readFileSync(join(tmp, '.dsh', 'my-teams.json'), 'utf8'))
  assert.equal(mod.normalize(persisted).timeout.config.disposeMinutes, 3)

  // 新成员按新配置计时（10 分钟 / 70% = 7 分钟预警）
  await star({ action: 'report_agent', name: 'newbie', role: '实现', status: 'running', backend: 'spawn' })
  NOW += 7 * 60 * 1000
  tick(NOW)
  let s = await getState()
  assert.equal(memberOf(s, runId, 'newbie').stage, 'warning')
  assert.equal(memberOf(s, runId, 'newbie').detail, '已用 70% · 阈值 70%')
  assert.equal(memberOf(s, runId, 'coder').stage, 'normal', '旧成员原有 timeoutMs 与阈值不被回填重置')

  assert.equal((await postTeam({ action: 'timeout_action', runId, name: 'coder', op: 'cancel-monitor' })).ok, true)
  s = await getState()
  assert.equal(s.timeout.summary.total, 3)
  assert.equal(s.timeout.summary.monitored, 2)
  assert.equal(s.timeout.summary.pending, 0)
  const logText = textsOf(s, runId)
  assert.match(logText, /来源：系统/)
  assert.match(logText, /来源：用户/)
  assert.doesNotMatch(logText, /NaN|undefined/)
})

test('TO-08/45/46: 旧 state 兼容、重启追平恢复与多会话超时监控隔离', async () => {
  // 旧 state（无 timeout 字段）归一化不崩溃且回退默认值
  const legacy = mod.normalize({ version: 6, teams: [], runs: [], updatedAt: 'old-rev' })
  assert.equal(legacy.timeout.config.timeoutMinutes, 15)
  assert.equal(legacy.timeout.config.warningRatio, 0.8)
  assert.equal(legacy.timeout.config.disposeMinutes, 2)
  assert.deepEqual(legacy.timeout.summary, { total: 0, monitored: 0, pending: 0 })

  // 多会话 A/B 各自运行，A 超时与用户干预不串入 B
  await postTeam({ action: 'reset', confirm: true })
  const aRoot = { id: 'session-to-A' }
  const bRoot = { id: 'session-to-B' }
  assert.equal(typeof registeredTools.get('star_report').execute, 'function', 'star_report 原生工具已注册')
  const starAs = (agent, args) => registeredTools.get('star_report').execute(args, { agent, sessionId: agent.id, callId: 'to-multisession' })
  assert.match(await starAs(aRoot, { action: 'start_run', goal: 'TO-45 会话 A' }), /星阵上报成功/)
  assert.match(await starAs(aRoot, { action: 'report_agent', name: 'alpha', status: 'running', backend: 'spawn' }), /星阵上报成功/)
  assert.match(await starAs(bRoot, { action: 'start_run', goal: 'TO-45 会话 B' }), /星阵上报成功/)
  assert.match(await starAs(bRoot, { action: 'report_agent', name: 'beta', status: 'running', backend: 'codex' }), /星阵上报成功/)
  const all = mod.starReport({ action: 'list' }).state
  const runA = all.runs.find((r) => r.goal === 'TO-45 会话 A')
  const runB = all.runs.find((r) => r.goal === 'TO-45 会话 B')
  assert.ok(runA && runB && runA.id !== runB.id)

  NOW += 15 * 60 * 1000 + 1000
  tick(NOW)
  const viewA = await getState('?sessionId=session-to-A')
  const viewB = await getState('?sessionId=session-to-B')
  assert.equal(viewA.timeout.summary.pending, 1)
  assert.equal(viewB.timeout.summary.pending, 1)
  assert.ok(viewA.timeout.members.alpha)
  assert.ok(!viewA.timeout.members.beta, 'A 视图不得含 B 成员')
  assert.ok(viewB.timeout.members.beta)
  assert.ok(!viewB.timeout.members.alpha, 'B 视图不得含 A 成员')

  const actA = await postTeam({ action: 'timeout_action', runId: runA.id, name: 'alpha', op: 'extend' })
  assert.equal(actA.ok, true)
  assert.equal((await getState('?sessionId=session-to-A')).timeout.summary.pending, 0)
  assert.equal((await getState('?sessionId=session-to-B')).timeout.summary.pending, 1)
  assert.equal(logsOf((await getState('?sessionId=session-to-B')), runB.id).filter((l) => l.text.includes('来源：用户')).length, 0)

  // 重载归一化后按 startedAt 追平，不重复告警、不重复升级
  const raw = JSON.parse(readFileSync(join(tmp, '.dsh', 'my-teams.json'), 'utf8'))
  const restored = mod.normalize(raw)
  const bm = restored.timeout.byRun[runB.id].members.beta
  assert.equal(bm.stage, 'overdue')
  assert.equal(typeof bm.deadlineAt, 'number')
  const countBefore = logsOf(await getState('?sessionId=session-to-B'), runB.id).filter((l) => l.text.includes('超时告警：')).length
  NOW += 1000
  tick(NOW)
  assert.equal(logsOf(await getState('?sessionId=session-to-B'), runB.id).filter((l) => l.text.includes('超时告警：')).length, countBefore)
})

test('TO-09/47-49: PROMPT-02 静态基线不击穿、动态注入仅事件触发、能力边界与禁用词', async () => {
  await postTeam({ action: 'reset', confirm: true })
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.version, '3.12.0')
  assert.equal(mod.PROTOCOL_VERSION, '3.12')
  assert.equal(mod.TO_RULES.defaultTimeoutMs, 15 * 60 * 1000)
  assert.equal(mod.TO_RULES.warningRatio, 0.8)
  assert.equal(mod.TO_RULES.disposeMinutes, 2)
  assert.equal(mod.TO_RULES.tickMs, 1000)
  assert.equal(mod.DELEGATION_READINESS_TTL_MS, 30 * 60 * 1000)
  assert.ok(!mod.STAR_REPORT_ACTIONS.has('intervene'), 'star_report 不得开放 intervene')
  assert.ok(!mod.STAR_REPORT_ACTIONS.has('timeout_config'))
  assert.ok(mod.STAR_REPORT_ACTIONS.has('timeout_action'))
  assert.ok(!TO_OP_ACTIONS_MEMBERS().includes('confirm-host'), 'star_report 不得提供宿主确认动作')

  const cleanPrompt = mod.starReport({ action: 'preview' }).promptText
  assert.equal(cleanPrompt.split('\n').length, 87, '静态提示段固定 87 行')
  assert.ok(cleanPrompt.length >= 7900 && cleanPrompt.length <= 8100, `静态提示段 ${cleanPrompt.length} 应在 7900–8100`)
  assert.ok(cleanPrompt.length <= Math.floor(9813 * 0.83), '不击穿当前 PROMPT-02 硬目标 8144')
  assert.match(cleanPrompt, /^## 星阵 · 动态编队协议（v3\.12 · 自动启用）$/m)
  assert.doesNotMatch(cleanPrompt, /待处理的超时策略提示与用户干预/, '无超时事件时不得注入动态超时段')

  // 触发超时后动态段才注入，且 ack_intervention 后消失
  const runId = await startCleanRun('TO-09 动态注入')
  NOW += 15 * 60 * 1000 + 1000
  tick(NOW)
  const withTimeout = mod.starReport({ action: 'preview' }).promptText
  assert.match(withTimeout, /待处理的超时策略提示与用户干预/)
  assert.match(withTimeout, /来源：系统 · 超时告警：coder/)
  assert.ok(withTimeout.length > cleanPrompt.length)
  const pending = mod.starReport({ action: 'pending_interventions' }).interventions
  assert.ok(pending.length >= 1)
  assert.equal((await star({ action: 'ack_intervention', id: pending[0].id })).ok, true)
  assert.equal(mod.starReport({ action: 'pending_interventions' }).interventions.length, pending.length - 1)

  // finish_run 清理 pendingInterventions，且静态提示段回到无超时注入态
  assert.equal((await star({ action: 'finish_run', runId, summary: 'TO-09 结束' })).ok, true)
  const afterFinish = mod.starReport({ action: 'preview' }).promptText
  assert.ok(afterFinish.length <= 8100)
  assert.match(afterFinish, /^## 星阵 · 动态编队协议（v3\.12 · 自动启用）$/m)
})

function TO_OP_ACTIONS_MEMBERS () {
  return [...mod.TO_OP_ACTIONS]
}

test('TO-UI / TO-M01（自动化部分）: 客户端规则弹窗、超时区块、7 动作抽屉与 375px 响应式契约', async () => {
  const client = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const zh = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  const en = JSON.parse(readFileSync(new URL('../locale/en.json', import.meta.url), 'utf8'))
  for (const key of ['nav', 'title', 'rulesTitle', 'subtitle', 'summary', 'rulesButton', 'monitored', 'queue', 'queueEmpty', 'priority', 'capNote', 'drawerTitle', 'intervene', 'invalidMinutes', 'actionExtend', 'actionCustom', 'actionUrge', 'actionReassign', 'actionSplit', 'actionStop', 'actionCancel', 'ruleNote', 'configFormTitle', 'configFormHint', 'fieldTimeoutMinutes', 'fieldWarningRatio', 'fieldDisposeMinutes', 'save', 'resetDefault', 'invalidTimeoutMinutes', 'invalidWarningRatio', 'invalidDisposeMinutes', 'configSaved', 'configSaveFailed', 'newOnlyNote']) {
    assert.ok(zh.timeout[key] && en.timeout[key], `locale 缺少 timeout.${key}`)
  }
  assert.match(client, /t\('nav\.timeout'\)/)
  assert.match(client, /⏱ 超时策略 · 规则摘要/)
  assert.match(client, /'超时后 ' \+ timeoutConfig\.disposeMinutes \+ ' 分钟未处置自动升级'/)
  assert.match(client, /已发送停止请求，等待宿主确认/)
  assert.match(client, /宿主确认停止请求已处理（未确认进程终止）/)

  // 轻量 React Hook 宿主：渲染真实 client.js Panel，验证交互不发错、动作请求正确
  const state = {
    updatedAt: 'rev-to-1',
    currentRunId: 'run-to-1',
    roster: { currentRunId: 'run-to-1', currentMembers: [{ name: 'coder', role: '代码实现', status: 'running' }], historyMembers: [] },
    runs: [{ id: 'run-to-1', status: 'running', goal: 'TO-UI', decision: '编排中', agents: [{ name: 'coder', role: '代码实现', status: 'running' }], tasks: [], logs: [] }],
    playbooks: [],
    constitution: ['先读后改：不凭猜测覆盖。'],
    constitutionModified: false,
    policy: { maxAgents: 8, maxConcurrent: 4, budgetK: 100, modelTiers: {} },
    timeout: {
      config: { timeoutMinutes: 15, warningRatio: 0.8, disposeMinutes: 2 },
      members: {
        coder: { name: 'coder', role: '代码实现', backend: 'codex', timeoutMs: 900000, remainingMs: 0, deadlineAt: NOW + 90000, overdueSince: NOW - 30000, requestStatus: 'none', monitorCanceled: false, disposedByLead: false, userPriority: false, manualNote: '' }
      },
      queue: [{ name: 'coder', role: '代码实现', backend: 'codex', backendLabel: 'Codex', capStrong: false, capDetail: 'Codex 外部后端，仅能请求停止，无法确认进程终止', suggest: '建议：改派给新 Agent 或拆分重试', overdueMs: 30000, disposeLeftMs: 90000 }],
      summary: { total: 1, monitored: 1, pending: 1 },
      serverAt: NOW
    }
  }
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
      pendingEffects.push(() => { hooks[i] = { deps: deps || null, cleanup: fn() } })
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
    Promise.resolve().then(() => { scheduled = false; try { render() } catch (e) { renderError = e } })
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
  const fakeWindow = { confirm: () => true, __ModuleLoader__: { load (m) { moduleDef = m } } }
  const fakeDocument = {
    head: { appendChild () {} },
    getElementById: () => null,
    createElement: () => ({}),
    querySelector: () => null,
    addEventListener (type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn) },
    removeEventListener (type, fn) {
      const arr = listeners.get(type)
      if (!arr) return
      const i = arr.indexOf(fn)
      if (i >= 0) arr.splice(i, 1)
    }
  }
  const browserFetch = async (url, init) => {
    if (url === '/plugins/my-teams/state' && (!init || !init.method)) return { ok: true, status: 200, json: async () => state }
    if (url === '/plugins/my-teams/team' && init && init.method === 'POST') {
      const parsed = JSON.parse(init.body)
      posts.push(parsed)
      return { ok: true, status: 200, json: async () => ({ ok: true, message: '已执行', state }) }
    }
    throw new Error('unexpected fetch: ' + url)
  }
  new Function('window', 'document', 'navigator', 'fetch', 'setInterval', 'clearInterval', 'setTimeout', 'console', client)(
    fakeWindow, fakeDocument, {}, browserFetch, () => 0, () => {}, () => 0,
    { error: (...a) => consoleErrors.push(a.join(' ')), warn: () => {}, log: () => {} }
  )
  const clientMod = moduleDef.factory((name) => {
    if (name === 'react') return React
    throw new Error('unexpected require: ' + name)
  })
  clientMod.apply({
    effect (fn) { return fn() },
    locale: { register () {}, bind () { return (k) => k } },
    get () { return undefined },
    slots: {
      inject (name, cb) { if (typeof cb === 'function') cb() },
      register (def, comp) { if (def && def.name === 'main') Panel = comp; return () => {} }
    }
  })
  render()
  for (let i = 0; i < 8; i++) await Promise.resolve()
  assert.equal(renderError, null)
  assert.equal(consoleErrors.length, 0)

  const walk = (node, fn) => {
    if (node == null || typeof node === 'boolean') return
    if (Array.isArray(node)) { node.forEach((n) => walk(n, fn)); return }
    if (typeof node !== 'object') return
    fn(node)
    if (node.props && node.props.children) walk(node.props.children, fn)
  }
  const collect = (pred) => {
    const out = []
    walk(currentTree, (n) => { if (pred(n)) out.push(n) })
    return out
  }
  const textOf = (n) => {
    if (n == null || typeof n === 'boolean') return ''
    if (Array.isArray(n)) return n.map(textOf).join('')
    if (typeof n !== 'object') return String(n)
    return textOf(n.props && n.props.children)
  }
  const section = collect((n) => n.props && n.props['data-role'] === 'timeout-section')
  assert.equal(section.length, 1, '实时编队应含超时策略区块')
  assert.match(textOf(section[0]), /超时策略 · 主 Agent 主动干预 \/ 用户手动干预/)
  assert.match(textOf(section[0]), /共 1 名 · 受监控 1 · 待处置 1/)
  assert.match(textOf(section[0]), /已超时 00:30/)
  assert.match(textOf(section[0]), /距自动升级 01:30/)
  assert.match(textOf(section[0]), /超时后 2 分钟未处置自动升级/)

  // 顶栏规则弹窗入口
  const rulesBtn = collect((n) => n.type === 'button' && textOf(n) === 'nav.timeout')
  assert.equal(rulesBtn.length, 1)
  rulesBtn[0].props.onClick()
  await Promise.resolve()
  const rulesModal = collect((n) => n.props && n.props['data-role'] === 'timeout-rules-modal')
  assert.equal(rulesModal.length, 1)
  assert.match(textOf(rulesModal[0]), /后端能力差异/)
  assert.match(textOf(rulesModal[0]), /停止请求与宿主确认分开/)
  assert.match(textOf(rulesModal[0]), /当前 15 分钟超时/)
  assert.match(textOf(rulesModal[0]), /timeout\.newOnlyNote/)
  assert.match(textOf(rulesModal[0]), /timeout\.configFormTitle/)
  assert.match(zh.timeout.newOnlyNote, /新配置只作用于新计时；已开始的成员沿用原计时/)
  collect((n) => n.type === 'button' && textOf(n) === '知道了')[0].props.onClick()
  await Promise.resolve()

  // 成员「干预」抽屉 + 7 动作 + 非法自定义分钟提示
  const interveneBtn = collect((n) => n.type === 'button' && n.props['data-role'] === 'timeout-intervene')
  assert.equal(interveneBtn.length, 1)
  interveneBtn[0].props.onClick()
  await Promise.resolve()
  const drawer = collect((n) => n.props && n.props['data-role'] === 'timeout-drawer')
  assert.equal(drawer.length, 1)
  const drawerText = textOf(drawer[0])
  for (const label of ['+5 分钟', '自定义延长', '催促主 Agent', '改派', '拆分重试', '请求停止', '取消超时监控（恢复不限时）']) {
    assert.ok(drawerText.includes(label), `抽屉缺少动作 ${label}`)
  }
  const customInput = collect((n) => n.props && n.props['data-role'] === 'to3-custom-minutes')[0]
  customInput.props.onChange({ target: { value: '121' } })
  await Promise.resolve()
  const customBtn = collect((n) => n.type === 'button' && textOf(n) === '自定义延长')[0]
  customBtn.props.onClick()
  await Promise.resolve()
  assert.equal(collect((n) => n.props && n.props['data-role'] === 'to3-error').length, 1, '非法自定义分钟应提示')
  assert.equal(posts.length, 0, '非法输入不发请求')
  assert.match(textOf(collect((n) => n.props && n.props['data-role'] === 'to3-error')[0]), /请输入 1–120 的整数分钟/)

  // 合法自定义延长发送 timeout_action，来源由用户通道强制为 user
  customInput.props.onChange({ target: { value: '7' } })
  await Promise.resolve()
  collect((n) => n.type === 'button' && textOf(n) === '自定义延长')[0].props.onClick()
  await Promise.resolve()
  assert.equal(posts.length, 1)
  assert.equal(posts[0].action, 'timeout_action')
  assert.equal(posts[0].op, 'extend-custom')
  assert.equal(posts[0].minutes, 7)
  assert.equal(posts[0].name, 'coder')

  // 队列 5 动作按钮齐全，点击「催促」发送 timeout_action（客户端通道强制为 user 来源）
  for (const label of ['延长', '催促', '改派', '拆分重试', '请求停止']) {
    assert.ok(collect((n) => n.type === 'button' && textOf(n) === label).length >= 1, `队列缺少动作 ${label}`)
  }
  const urgeBtn = collect((n) => n.type === 'button' && textOf(n) === '催促').slice(-1)[0]
  urgeBtn.props.onClick()
  await Promise.resolve()
  assert.equal(posts.length, 2)
  assert.equal(posts[1].op, 'urge')
  // Esc 关闭干预抽屉：useEffect 依赖含 toDrawer != null，避免捕获挂载时的旧闭包
  const dispatchEsc = async () => {
    for (const fn of (listeners.get('keydown') || []).slice()) fn({ key: 'Escape', stopPropagation () {}, preventDefault () {} })
    await Promise.resolve()
  }
  interveneBtn[0].props.onClick()
  await Promise.resolve()
  assert.equal(collect((n) => n.props && n.props['data-role'] === 'timeout-drawer').length, 1, '干预抽屉应已打开')
  await dispatchEsc()
  assert.equal(collect((n) => n.props && n.props['data-role'] === 'timeout-drawer').length, 0, '按 Escape 应关闭干预抽屉')
  assert.equal(posts.length, 2, 'Esc 关闭抽屉不应触发额外请求')

  // 已处置成员卡片与队列文案一致：与 prototype.html 口径相同「已处置 · 不再自动升级」
  state.timeout.members.coder.disposedByLead = true
  state.timeout.members.coder.deadlineAt = null
  state.timeout.members.coder.manualNote = '主 Agent 已催促成员并接管处置'
  state.timeout.queue[0].disposedByLead = true
  render()
  await Promise.resolve()
  const disposedSection = collect((n) => n.props && n.props['data-role'] === 'timeout-section')
  assert.equal(disposedSection.length, 1)
  assert.match(textOf(disposedSection[0]), /已处置 · 不再自动升级/)
  assert.match(textOf(disposedSection[0]), /主 Agent 已催促成员并接管处置/)
  assert.match(client, /@media\(max-width:460px\)\{\s*\.mt3-wrap \.to3-card\{padding:11px 10px\}\s*\.mt3-wrap \.to3-head\{flex-direction:column/)
  assert.equal(renderError, null)
})

function toConfigStateOf (config) {
  return {
    updatedAt: 'rev-to-cfg-1',
    currentRunId: 'run-to-cfg',
    roster: { currentRunId: 'run-to-cfg', currentMembers: [{ name: 'coder', role: '代码实现', status: 'running' }], historyMembers: [] },
    runs: [{ id: 'run-to-cfg', status: 'running', goal: 'TO-UI-CONFIG', decision: '编排中', agents: [{ name: 'coder', role: '代码实现', status: 'running' }], tasks: [], logs: [] }],
    playbooks: [],
    constitution: ['先读后改：不凭猜测覆盖。'],
    constitutionModified: false,
    policy: { maxAgents: 8, maxConcurrent: 4, budgetK: 100, modelTiers: {} },
    timeout: {
      config,
      members: {
        coder: { name: 'coder', role: '代码实现', backend: 'spawn', timeoutMs: 1200000, remainingMs: 900000, deadlineAt: null, overdueSince: null, requestStatus: 'none', monitorCanceled: false, disposedByLead: false, userPriority: false, manualNote: '' }
      },
      queue: [],
      summary: { total: 1, monitored: 1, pending: 0 },
      serverAt: NOW
    }
  }
}

function createToConfigHost (clientSource, initialState) {
  const zhLocale = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  const state = JSON.parse(JSON.stringify(initialState))
  const hooks = []
  let hookIdx = 0
  let pendingEffects = []
  let scheduled = false
  let currentTree = null
  let Panel = null
  let renderError = null
  const posts = []
  const consoleErrors = []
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
      pendingEffects.push(() => { hooks[i] = { deps: deps || null, cleanup: fn() } })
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
    Promise.resolve().then(() => { scheduled = false; try { render() } catch (e) { renderError = e } })
  }
  function render () {
    hookIdx = 0
    pendingEffects = []
    currentTree = Panel({ backToConversation: () => {} })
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
  const browserFetch = async (url, init) => {
    if (url === '/plugins/my-teams/state' && (!init || !init.method)) return { ok: true, status: 200, json: async () => state }
    if (url === '/plugins/my-teams/team' && init && init.method === 'POST') {
      const parsed = JSON.parse(init.body)
      posts.push(parsed)
      if (parsed.action === 'timeout_config') {
        if (Object.prototype.hasOwnProperty.call(parsed, 'timeoutMinutes')) state.timeout.config.timeoutMinutes = parsed.timeoutMinutes
        if (Object.prototype.hasOwnProperty.call(parsed, 'warningRatio')) state.timeout.config.warningRatio = parsed.warningRatio
        if (Object.prototype.hasOwnProperty.call(parsed, 'disposeMinutes')) state.timeout.config.disposeMinutes = parsed.disposeMinutes
        state.updatedAt = 'rev-to-config-' + posts.length
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, message: '超时策略参数已更新。', state }) }
    }
    throw new Error('unexpected fetch: ' + url)
  }
  new Function('window', 'document', 'navigator', 'fetch', 'setInterval', 'clearInterval', 'setTimeout', 'console', clientSource)(
    fakeWindow, fakeDocument, {}, browserFetch, () => 0, () => {}, () => 0,
    { error: (...a) => consoleErrors.push(a.join(' ')), warn: () => {}, log: () => {} }
  )
  const clientMod = moduleDef.factory((name) => {
    if (name === 'react') return React
    throw new Error('unexpected require: ' + name)
  })
  clientMod.apply({
    effect (fn) { return fn() },
    locale: { register () {}, bind () { return (k) => zhLocale[k] || k } },
    get () { return undefined },
    slots: {
      inject (name, cb) { if (typeof cb === 'function') cb() },
      register (def, comp) { if (def && def.name === 'main') Panel = comp; return () => {} }
    }
  })
  const walk = (node, fn) => {
    if (node == null || typeof node === 'boolean') return
    if (Array.isArray(node)) { node.forEach((n) => walk(n, fn)); return }
    if (typeof node !== 'object') return
    fn(node)
    if (node.props && node.props.children) walk(node.props.children, fn)
  }
  const collect = (pred) => {
    const out = []
    walk(currentTree, (n) => { if (pred(n)) out.push(n) })
    return out
  }
  const textOf = (n) => {
    if (n == null || typeof n === 'boolean') return ''
    if (Array.isArray(n)) return n.map(textOf).join('')
    if (typeof n !== 'object') return String(n)
    return textOf(n.props && n.props.children)
  }
  const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
    if (scheduled) { scheduled = false; render() }
    for (let i = 0; i < 4; i++) await Promise.resolve()
  }
  render()
  return { state, posts, collect, textOf, flush, render, getError: () => renderError, consoleErrors }
}

test('TO-UI-CONFIG-01: 规则弹窗含 3 个可编辑输入与保存/恢复默认，合法值提交正确 payload 并刷新当前配置文案', async () => {
  const client = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const host = createToConfigHost(client, toConfigStateOf({ timeoutMinutes: 15, warningRatio: 0.8, disposeMinutes: 2 }))
  await host.flush()
  const byRole = (role) => host.collect((n) => n.props && n.props['data-role'] === role)
  assert.equal(byRole('to3-config-timeout').length, 0, '弹窗未打开时无配置表单')
  const sectionRulesBtn = host.collect((n) => n.type === 'button' && host.textOf(n) === '规则摘要')[0]
  assert.ok(sectionRulesBtn, '超时区块应有规则摘要入口')
  sectionRulesBtn.props.onClick()
  await host.flush()
  const modal = byRole('timeout-rules-modal')
  assert.equal(modal.length, 1, '规则摘要入口复用规则弹窗')
  assert.equal(byRole('timeout-config-form').length, 1)
  assert.equal(byRole('to3-config-timeout').length, 1)
  assert.equal(byRole('to3-config-warning').length, 1)
  assert.equal(byRole('to3-config-dispose').length, 1)
  assert.equal(byRole('to3-config-timeout')[0].props.value, '15')
  assert.equal(byRole('to3-config-warning')[0].props.value, '80')
  assert.equal(byRole('to3-config-dispose')[0].props.value, '2')
  const btn = (label) => host.collect((n) => n.type === 'button' && host.textOf(n) === label)
  assert.equal(btn('保存').length, 1)
  assert.equal(btn('恢复默认').length, 1)
  assert.match(host.textOf(modal[0]), /当前 15 分钟超时/)
  assert.match(host.textOf(modal[0]), /80% 即将超时阈值/)
  assert.match(host.textOf(modal[0]), /超时后 2 分钟未处置自动升级/)
  assert.match(host.textOf(modal[0]), /新配置只作用于新计时；已开始的成员沿用原计时/)

  byRole('to3-config-timeout')[0].props.onChange({ target: { value: '20' } })
  await host.flush()
  byRole('to3-config-warning')[0].props.onChange({ target: { value: '70' } })
  await host.flush()
  byRole('to3-config-dispose')[0].props.onChange({ target: { value: '3' } })
  await host.flush()
  btn('保存')[0].props.onClick()
  await host.flush()
  assert.equal(host.posts.length, 1)
  assert.equal(host.posts[0].action, 'timeout_config')
  assert.deepEqual(
    { timeoutMinutes: host.posts[0].timeoutMinutes, warningRatio: host.posts[0].warningRatio, disposeMinutes: host.posts[0].disposeMinutes },
    { timeoutMinutes: 20, warningRatio: 0.7, disposeMinutes: 3 }
  )
  const modalAfter = byRole('timeout-rules-modal')[0]
  assert.match(host.textOf(modalAfter), /当前 20 分钟超时/)
  assert.match(host.textOf(modalAfter), /70% 即将超时阈值/)
  assert.match(host.textOf(modalAfter), /剩余 30%/)
  assert.match(host.textOf(modalAfter), /超时后 3 分钟未处置自动升级/)
  assert.match(host.textOf(modalAfter), /来源：用户/)
  assert.match(host.textOf(byRole('to3-config-notice')[0]), /来源：用户/)
  const sectionAfter = byRole('timeout-section')[0]
  assert.match(host.textOf(sectionAfter), /当前 20 分钟超时 · 70% 即将超时 · 超时后 3 分钟未处置自动升级/)
  assert.match(host.textOf(sectionAfter), /新配置只作用于新计时；已开始的成员沿用原计时/)
  assert.equal(host.getError(), null)
  assert.equal(host.consoleErrors.length, 0)
})

test('TO-UI-CONFIG-02: 非法输入（0/121/小数/空/49%/96%/0/31）就地提示且不发 timeout_config 请求', async () => {
  const client = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const host = createToConfigHost(client, toConfigStateOf({ timeoutMinutes: 15, warningRatio: 0.8, disposeMinutes: 2 }))
  await host.flush()
  const byRole = (role) => host.collect((n) => n.props && n.props['data-role'] === role)
  host.collect((n) => n.type === 'button' && host.textOf(n) === '规则摘要')[0].props.onClick()
  await host.flush()
  assert.equal(byRole('timeout-rules-modal').length, 1)
  const cases = [
    ['0', '80', '2', /超时时长需为 1–120 的整数分钟/],
    ['121', '80', '2', /超时时长需为 1–120 的整数分钟/],
    ['12.5', '80', '2', /超时时长需为 1–120 的整数分钟/],
    ['', '80', '2', /超时时长需为 1–120 的整数分钟/],
    ['15', '49', '2', /即将超时阈值需为 50–95 的百分比整数/],
    ['15', '96', '2', /即将超时阈值需为 50–95 的百分比整数/],
    ['15', '80.5', '2', /即将超时阈值需为 50–95 的百分比整数/],
    ['15', '', '2', /即将超时阈值需为 50–95 的百分比整数/],
    ['15', '80', '0', /处置窗口需为 1–30 的整数分钟/],
    ['15', '80', '31', /处置窗口需为 1–30 的整数分钟/],
    ['15', '80', '2.5', /处置窗口需为 1–30 的整数分钟/],
    ['15', '80', '', /处置窗口需为 1–30 的整数分钟/]
  ]
  for (const [minutes, pct, dispose, pattern] of cases) {
    byRole('to3-config-timeout')[0].props.onChange({ target: { value: minutes } })
    await host.flush()
    byRole('to3-config-warning')[0].props.onChange({ target: { value: pct } })
    await host.flush()
    byRole('to3-config-dispose')[0].props.onChange({ target: { value: dispose } })
    await host.flush()
    host.collect((n) => n.type === 'button' && host.textOf(n) === '保存')[0].props.onClick()
    await host.flush()
    assert.equal(host.posts.length, 0, `非法输入 ${minutes}/${pct}/${dispose} 不应发请求`)
    const err = byRole('to3-config-error')
    assert.equal(err.length, 1, `非法输入 ${minutes}/${pct}/${dispose} 应就地提示`)
    assert.match(host.textOf(err[0]), pattern)
  }
  // 修正为合法值后可正常保存并清掉错误
  byRole('to3-config-timeout')[0].props.onChange({ target: { value: '30' } })
  await host.flush()
  byRole('to3-config-warning')[0].props.onChange({ target: { value: '90' } })
  await host.flush()
  byRole('to3-config-dispose')[0].props.onChange({ target: { value: '5' } })
  await host.flush()
  host.collect((n) => n.type === 'button' && host.textOf(n) === '保存')[0].props.onClick()
  await host.flush()
  assert.equal(byRole('to3-config-error').length, 0)
  assert.equal(host.posts.length, 1)
  assert.deepEqual(
    { timeoutMinutes: host.posts[0].timeoutMinutes, warningRatio: host.posts[0].warningRatio, disposeMinutes: host.posts[0].disposeMinutes },
    { timeoutMinutes: 30, warningRatio: 0.9, disposeMinutes: 5 }
  )
})

test('TO-UI-CONFIG-03: 恢复默认提交 15/80/2，且保持新配置只作用于新计时', async () => {
  const client = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const host = createToConfigHost(client, toConfigStateOf({ timeoutMinutes: 20, warningRatio: 0.7, disposeMinutes: 3 }))
  await host.flush()
  const byRole = (role) => host.collect((n) => n.props && n.props['data-role'] === role)
  host.collect((n) => n.type === 'button' && host.textOf(n) === '规则摘要')[0].props.onClick()
  await host.flush()
  assert.equal(byRole('to3-config-timeout')[0].props.value, '20')
  assert.equal(byRole('to3-config-warning')[0].props.value, '70')
  assert.equal(byRole('to3-config-dispose')[0].props.value, '3')
  host.collect((n) => n.type === 'button' && host.textOf(n) === '恢复默认')[0].props.onClick()
  await host.flush()
  assert.equal(host.posts.length, 1)
  assert.equal(host.posts[0].action, 'timeout_config')
  assert.deepEqual(
    { timeoutMinutes: host.posts[0].timeoutMinutes, warningRatio: host.posts[0].warningRatio, disposeMinutes: host.posts[0].disposeMinutes },
    { timeoutMinutes: 15, warningRatio: 0.8, disposeMinutes: 2 }
  )
  const modal = byRole('timeout-rules-modal')[0]
  assert.match(host.textOf(modal), /当前 15 分钟超时/)
  assert.match(host.textOf(modal), /80% 即将超时阈值/)
  assert.match(host.textOf(modal), /超时后 2 分钟未处置自动升级/)
  assert.match(host.textOf(modal), /来源：用户/)
  assert.match(host.textOf(modal), /新配置只作用于新计时；已开始的成员沿用原计时/)
  assert.match(host.textOf(byRole('timeout-section')[0]), /当前 15 分钟超时/)
  // 已开始的成员沿用原计时：配置写入不改写运行中成员的 timeoutMs / remainingMs
  assert.equal(host.state.timeout.members.coder.timeoutMs, 1200000)
  assert.equal(host.state.timeout.members.coder.remainingMs, 900000)
  assert.equal(mod.TO_RULES.defaultTimeoutMs, 15 * 60 * 1000)
  assert.equal(mod.TO_RULES.warningRatio, 0.8)
  assert.equal(mod.TO_RULES.disposeMinutes, 2)
})

test('TO-08-R1: 重载按 startedAt 追平停机时长，非活跃态冻结不递减', async () => {
  const runId = await startCleanRun('TO-08-R1 重载追平')
  advance(5 * 60 * 1000)
  const raw = JSON.parse(readFileSync(join(tmp, '.dsh', 'my-teams.json'), 'utf8'))
  // 无告警事件时超时 tick 不落盘，磁盘仍保留旧 remainingMs；startedAt 是追平基准
  assert.equal(raw.timeout.byRun[runId].members.coder.remainingMs, 15 * 60 * 1000)
  assert.equal(raw.timeout.byRun[runId].members.coder.startedAt, NOW - 5 * 60 * 1000)

  NOW += 4 * 60 * 1000 // 模拟宿主停机 4 分钟后插件重载
  let restored = mod.normalize(raw)
  let m = restored.timeout.byRun[runId].members.coder
  assert.equal(m.remainingMs, 6 * 60 * 1000, '停机 4 分钟后按 startedAt 追平累计 9 分钟')
  assert.equal(m.stage, 'normal')
  assert.equal(m.usedPct, 60)

  NOW += 8 * 60 * 1000 // 停机累计 12 分钟，跨过超时阈值
  restored = mod.normalize(raw)
  m = restored.timeout.byRun[runId].members.coder
  assert.equal(m.remainingMs, -2 * 60 * 1000)
  assert.equal(m.stage, 'overdue')

  // 延长后同刻重载不丢扩展，再经停机继续按 startedAt 递减
  const base = NOW
  const extendedRaw = {
    config: raw.timeout.config,
    byRun: { r1: { members: { coder: { name: 'coder', startedAt: base - 10 * 60 * 1000, timeoutMs: 20 * 60 * 1000, remainingMs: 10 * 60 * 1000 } } } }
  }
  assert.equal(mod.normalizeTimeout(extendedRaw).byRun.r1.members.coder.remainingMs, 10 * 60 * 1000)
  NOW += 3 * 60 * 1000
  assert.equal(mod.normalizeTimeout(extendedRaw).byRun.r1.members.coder.remainingMs, 7 * 60 * 1000)

  // 取消监控 / 请求停止中 / 宿主已确认停止不递减；活跃成员照常递减
  const frozen = mod.normalizeTimeout({
    config: raw.timeout.config,
    byRun: { r1: { members: {
      canceled: { name: 'canceled', startedAt: NOW - 8 * 60 * 1000, timeoutMs: 15 * 60 * 1000, remainingMs: 10 * 60 * 1000, monitorCanceled: true },
      requesting: { name: 'requesting', startedAt: NOW - 8 * 60 * 1000, timeoutMs: 15 * 60 * 1000, remainingMs: 10 * 60 * 1000, requestStatus: 'requesting' },
      confirmed: { name: 'confirmed', startedAt: NOW - 8 * 60 * 1000, timeoutMs: 15 * 60 * 1000, remainingMs: 10 * 60 * 1000, requestStatus: 'confirmed' },
      live: { name: 'live', startedAt: NOW - 8 * 60 * 1000, timeoutMs: 15 * 60 * 1000, remainingMs: 10 * 60 * 1000 }
    } } }
  })
  for (const name of ['canceled', 'requesting', 'confirmed']) {
    assert.equal(frozen.byRun.r1.members[name].remainingMs, 10 * 60 * 1000, `${name} 重载不递减`)
  }
  assert.equal(frozen.byRun.r1.members.live.remainingMs, 7 * 60 * 1000, '活跃成员按 startedAt 追平 8 分钟')

  // 已结束 run 与 timeoutTickAt 保持一致，不随 commit/normalize 继续递减
  const finished = mod.normalize({
    version: 6,
    teams: [],
    runs: [{ id: 'run-done', status: 'done', goal: 'done', decision: '完成', agents: [], tasks: [], logs: [] }],
    timeout: {
      byRun: { 'run-done': { members: { coder: { name: 'coder', startedAt: NOW - 20 * 60 * 1000, timeoutMs: 15 * 60 * 1000, remainingMs: 8 * 60 * 1000 } } } }
    },
    updatedAt: 'rev-done'
  })
  assert.equal(finished.timeout.byRun['run-done'].members.coder.remainingMs, 8 * 60 * 1000, '已结束 run 归一化冻结剩余时间')
})

test('TO-08-R2: 多 run 归一化顶层不按插入顺序镜像，旧扁平 state 仍兼容', () => {
  const base = NOW
  const multi = mod.normalizeTimeout({
    byRun: {
      'run-first': { members: { alpha: { name: 'alpha', startedAt: base - 60000, timeoutMs: 900000, remainingMs: 840000 } } },
      'run-second': { members: { beta: { name: 'beta', startedAt: base - 120000, timeoutMs: 900000, remainingMs: 780000 } } }
    }
  })
  assert.deepEqual(multi.members, {}, '多 run 顶层成员不得镜像最早 run')
  assert.deepEqual(multi.queue, [])
  assert.deepEqual(multi.summary, { total: 0, monitored: 0, pending: 0 })
  assert.ok(multi.byRun['run-first'].members.alpha)
  assert.ok(multi.byRun['run-second'].members.beta)
  assert.equal(multi.byRun['run-second'].members.beta.remainingMs, 780000)

  const viewSecond = mod.timeoutViewOf({ timeout: multi }, 'run-second', base)
  assert.ok(viewSecond.members.beta && !viewSecond.members.alpha)
  assert.equal(viewSecond.summary.total, 1)

  const flat = mod.normalizeTimeout({
    members: { legacy: { name: 'legacy', startedAt: base - 60000, timeoutMs: 900000, remainingMs: 840000 } }
  })
  assert.ok(flat.members.legacy, '旧扁平结构顶层仍兼容')
  assert.equal(flat.byRun.__default__.members.legacy.name, 'legacy')
  assert.equal(flat.summary.total, 1)
})

test('TO-UI-R3: 客户端 disposeLeftMs 与队列统一按 serverAt 相对基准插值', async () => {
  const client = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const serverAt = NOW
  const state = {
    updatedAt: 'rev-to-clock',
    currentRunId: 'run-clock',
    roster: { currentRunId: 'run-clock', currentMembers: [{ name: 'coder', role: '代码实现', status: 'running' }], historyMembers: [] },
    runs: [{ id: 'run-clock', status: 'running', goal: 'clock', decision: '编排中', agents: [{ name: 'coder', role: '代码实现', status: 'running' }], tasks: [], logs: [] }],
    playbooks: [],
    constitution: ['先读后改。'],
    constitutionModified: false,
    policy: { maxAgents: 8, maxConcurrent: 4, budgetK: 100, modelTiers: {} },
    timeout: {
      config: { timeoutMinutes: 15, warningRatio: 0.8, disposeMinutes: 2 },
      members: {
        coder: { name: 'coder', role: '代码实现', backend: 'codex', timeoutMs: 900000, remainingMs: 0, deadlineAt: serverAt + 90000, overdueSince: serverAt - 30000, requestStatus: 'none', monitorCanceled: false, disposedByLead: false, userPriority: false, manualNote: '' }
      },
      queue: [{ name: 'coder', role: '代码实现', backend: 'codex', backendLabel: 'Codex', capStrong: false, capDetail: 'Codex 外部后端，仅能请求停止，无法确认进程终止', suggest: '建议：改派给新 Agent 或拆分重试', overdueMs: 30000, disposeLeftMs: 90000 }],
      summary: { total: 1, monitored: 0, pending: 1 },
      serverAt
    }
  }
  const REAL_NOW_FN = Date.now
  Date.now = () => NOW + 45000 // 客户端本地时钟比服务端快 45 秒
  try {
    const hooks = []
    let hookIdx = 0
    let pendingEffects = []
    let scheduled = false
    let currentTree = null
    let Panel = null
    let renderError = null
    let intervalTick = null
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
        pendingEffects.push(() => { hooks[i] = { deps: deps || null, cleanup: fn() } })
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
      Promise.resolve().then(() => { scheduled = false; try { render() } catch (e) { renderError = e } })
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
    const fakeWindow = { confirm: () => true, __ModuleLoader__: { load (m) { moduleDef = m } } }
    const fakeDocument = {
      head: { appendChild () {} },
      getElementById: () => null,
      createElement: () => ({}),
      querySelector: () => null,
      addEventListener () {},
      removeEventListener () {}
    }
    const browserFetch = async (url) => {
      if (url === '/plugins/my-teams/state') return { ok: true, status: 200, json: async () => state }
      throw new Error('unexpected fetch: ' + url)
    }
    new Function('window', 'document', 'navigator', 'fetch', 'setInterval', 'clearInterval', 'setTimeout', 'console', client)(
      fakeWindow, fakeDocument, {}, browserFetch, (fn) => { intervalTick = fn; return 1 }, () => {}, () => 0,
      { error: () => {}, warn: () => {}, log: () => {} }
    )
    const clientMod = moduleDef.factory((name) => name === 'react' ? React : (() => { throw new Error('unexpected require: ' + name) })())
    clientMod.apply({
      effect (fn) { return fn() },
      locale: { register () {}, bind () { return (k) => k } },
      get () { return undefined },
      slots: {
        inject (name, cb) { if (typeof cb === 'function') cb() },
        register (def, comp) { if (def && def.name === 'main') Panel = comp; return () => {} }
      }
    })
    render()
    for (let i = 0; i < 8; i++) await Promise.resolve()
    assert.equal(renderError, null)
    const walk = (node, fn) => {
      if (node == null || typeof node === 'boolean') return
      if (Array.isArray(node)) { node.forEach((n) => walk(n, fn)); return }
      if (typeof node !== 'object') return
      fn(node)
      if (node.props && node.props.children) walk(node.props.children, fn)
    }
    const textOf = (n) => {
      if (n == null || typeof n === 'boolean') return ''
      if (Array.isArray(n)) return n.map(textOf).join('')
      if (typeof n !== 'object') return String(n)
      return textOf(n.props && n.props.children)
    }
    const sectionTextOf = () => {
      let text = ''
      walk(currentTree, (n) => { if (n.props && n.props['data-role'] === 'timeout-section') text = textOf(n) })
      return text
    }
    // 初始未启动插值：卡片与队列同以 serverAt 为准，不受本地 +45s 偏移影响
    assert.match(sectionTextOf(), /距升级 01:30/)
    assert.match(sectionTextOf(), /距自动升级 01:30/)
    assert.doesNotMatch(sectionTextOf(), /距升级 00:45/)

    // 启动每秒本地插值后，卡片与队列继续保持一致
    state.timeout.summary.monitored = 1
    render()
    for (let i = 0; i < 8; i++) await Promise.resolve()
    assert.equal(typeof intervalTick, 'function')
    NOW += 5000
    intervalTick()
    for (let i = 0; i < 8; i++) await Promise.resolve()
    const finalText = sectionTextOf()
    assert.match(finalText, /距升级 01:25/)
    assert.match(finalText, /距自动升级 01:25/)
    assert.equal(renderError, null)
  } finally {
    Date.now = REAL_NOW_FN
  }
})

function clientStateWithTimeout (timeout) {
  return {
    updatedAt: 'rev-linkage',
    currentRunId: 'run-linkage',
    roster: { currentRunId: 'run-linkage', currentMembers: [{ name: 'coder', role: '代码实现', status: 'running' }], historyMembers: [] },
    runs: [{ id: 'run-linkage', status: 'running', goal: '联动口径', decision: '编排中', agents: [{ name: 'coder', role: '代码实现', status: 'running' }], tasks: [], logs: [] }],
    playbooks: [],
    constitution: ['先读后改。'],
    constitutionModified: false,
    policy: { maxAgents: 8, maxConcurrent: 4, budgetK: 100, modelTiers: {} },
    timeout,
    scheduling: { cooldowns: [], contextExhausted: [], active: [], pendingSlots: [], routeCooldowns: [], quotaNotices: [], effectiveConcurrency: 4, baseConcurrency: 4 }
  }
}

async function renderTimeoutClient (state, t) {
  const client = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const hooks = []
  let hookIdx = 0
  let pendingEffects = []
  let scheduled = false
  let currentTree = null
  let Panel = null
  let renderError = null
  const consoleErrors = []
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
      pendingEffects.push(() => { hooks[i] = { deps: deps || null, cleanup: fn() } })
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
    Promise.resolve().then(() => { scheduled = false; try { render() } catch (e) { renderError = e } })
  }
  function render () {
    hookIdx = 0
    pendingEffects = []
    currentTree = Panel({ t, backToConversation: () => {} })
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
  const browserFetch = async (url) => {
    if (url === '/plugins/my-teams/state') return { ok: true, status: 200, json: async () => state }
    throw new Error('unexpected fetch: ' + url)
  }
  new Function('window', 'document', 'navigator', 'fetch', 'setInterval', 'clearInterval', 'setTimeout', 'console', client)(
    fakeWindow, fakeDocument, {}, browserFetch, () => 0, () => {}, () => 0,
    { error: (...a) => consoleErrors.push(a.join(' ')), warn: () => {}, log: () => {} }
  )
  const clientMod = moduleDef.factory((name) => {
    if (name === 'react') return React
    throw new Error('unexpected require: ' + name)
  })
  clientMod.apply({
    effect (fn) { return fn() },
    locale: { register () {}, bind () { return (k) => k } },
    get () { return undefined },
    slots: {
      inject (name, cb) { if (typeof cb === 'function') cb() },
      register (def, comp) { if (def && def.name === 'main') Panel = comp; return () => {} }
    }
  })
  render()
  for (let i = 0; i < 8; i++) await Promise.resolve()
  assert.equal(renderError, null)
  assert.equal(consoleErrors.length, 0)
  const walk = (node, fn) => {
    if (node == null || typeof node === 'boolean') return
    if (Array.isArray(node)) { node.forEach((n) => walk(n, fn)); return }
    if (typeof node !== 'object') return
    fn(node)
    if (node.props && node.props.children) walk(node.props.children, fn)
  }
  const textOf = (n) => {
    if (n == null || typeof n === 'boolean') return ''
    if (Array.isArray(n)) return n.map(textOf).join('')
    if (typeof n !== 'object') return String(n)
    return textOf(n.props && n.props.children)
  }
  const sectionText = () => {
    let text = ''
    walk(currentTree, (n) => { if (n.props && n.props['data-role'] === 'timeout-section') text = textOf(n) })
    return text
  }
  return { walk, textOf, tree: () => currentTree, sectionText }
}

test('TO-LINK-01: 429 冷却与超时监控叠加——计时继续、日志照记、提示暂缓且冷却结束后一次性送达', async () => {
  mod.resetDelegationScheduling()
  const runId = await startCleanRun('TO-LINK-01 429 冷却叠加')
  const startedAt = memberOf(await getState(), runId, 'coder').startedAt
  const sim429 = () => mod.handleAgentRequestFinish({}, { name: 'coder', childId: 'child-coder', failure: { code: 'RATE_LIMIT', status: 429 } })
  assert.equal(sim429(), true)
  let s = await getState('?runId=' + runId)
  assert.equal(memberOf(s, runId, 'coder').inCooldown, true)
  assert.equal(memberOf(s, runId, 'coder').cooldownHint, '429 冷却中 · 计时继续，提示冷却后送达')

  advance(11 * 60 * 1000 + 59 * 1000) // 11:59，尚未预警
  assert.equal(sim429(), true)
  // 持续 429 限流：每 50s 刷新一次 60s 冷却，覆盖 12:01 预警、15:01 超时告警与 17:01 自动升级
  for (let i = 0; i < 7; i++) {
    advance(50 * 1000)
    assert.equal(sim429(), true)
  }
  s = await getState('?runId=' + runId)
  const m = memberOf(s, runId, 'coder')
  assert.equal(m.notifySent, true, '预警去重标记照常写入')
  assert.equal(m.overdueNotified, true, '超时告警去重标记照常写入')
  assert.equal(m.escalated, true, '自动升级标记照常写入')
  assert.equal(m.startedAt, startedAt, '冷却期间不清零 startedAt')
  assert.ok(m.remainingMs < -120000, '冷却期间倒计时按真实时间继续递减')
  assert.equal(s.timeout.summary.pending, 1)
  assert.equal(s.timeout.queue.length, 1)
  assert.equal(m.deferredCount, 3, '三条提示暂缓待送达')
  assert.equal(pendingOf(s, runId).filter((x) => /^timeout-(warning|overdue|escalated)$/.test(x.kind)).length, 0, '冷却期无重复提示注入')
  assert.match(textsOf(s, runId), /插件提示主 Agent：coder/)
  assert.match(textsOf(s, runId), /超时告警：coder/)
  assert.match(textsOf(s, runId), /自动升级：coder/)

  advance(60 * 1000 + 1000) // 冷却结束，一次性送达全部暂缓提示
  s = await getState('?runId=' + runId)
  assert.equal(pendingOf(s, runId).filter((x) => x.kind === 'timeout-warning').length, 1)
  assert.equal(pendingOf(s, runId).filter((x) => x.kind === 'timeout-overdue').length, 1)
  assert.equal(pendingOf(s, runId).filter((x) => x.kind === 'timeout-escalated').length, 1)
  assert.equal(memberOf(s, runId, 'coder').deferredCount, 0)
  assert.match(textsOf(s, runId), /429 冷却结束：已送达 3 条暂缓的超时提示。/)
  advance(30 * 1000)
  s = await getState('?runId=' + runId)
  assert.equal(pendingOf(s, runId).filter((x) => x.kind === 'timeout-warning').length, 1, '不重复注入同一事件')
  assert.equal(pendingOf(s, runId).filter((x) => x.kind === 'timeout-overdue').length, 1)
  assert.equal(pendingOf(s, runId).filter((x) => x.kind === 'timeout-escalated').length, 1)
})

test('TO-LINK-02: 上下文超限与超时监控互斥——暂停、不递减、不入队列、不自动升级且 UI 显示暂停文案', async () => {
  mod.resetDelegationScheduling()
  const runId = await startCleanRun('TO-LINK-02 超限接管')
  advance(15 * 60 * 1000 + 1000)
  assert.equal((await getState('?runId=' + runId)).timeout.summary.pending, 1)
  assert.equal(mod.handleAgentRequestFinish({}, { name: 'coder', childId: 'child-ctx', failure: { code: 'CONTEXT_WINDOW_EXCEEDED' } }), true)

  let s = await getState('?runId=' + runId)
  let m = memberOf(s, runId, 'coder')
  assert.equal(m.monitorPaused, true)
  assert.equal(m.contextExhausted, true)
  assert.equal(m.stage, 'paused')
  assert.equal(m.deadlineAt, null)
  assert.equal(m.overdueSince, null)
  assert.equal(s.timeout.summary.monitored, 0)
  assert.equal(s.timeout.summary.pending, 0)
  assert.equal(s.timeout.queue.length, 0)
  const frozenRemaining = m.remainingMs
  const logsBefore = logsOf(s, runId).length
  const pendingBefore = pendingOf(s, runId).length

  advance(3 * 60 * 1000) // 远超处置窗口，不自动升级、倒计时不递减
  s = await getState('?runId=' + runId)
  m = memberOf(s, runId, 'coder')
  assert.equal(m.remainingMs, frozenRemaining)
  assert.equal(m.stage, 'paused')
  assert.equal(logsOf(s, runId).length, logsBefore)
  assert.equal(pendingOf(s, runId).length, pendingBefore)
  assert.doesNotMatch(textsOf(s, runId), /自动升级：/)
  assert.equal(s.timeout.queue.length, 0)
  assert.match(textsOf(s, runId), /上下文超限，超时监控已暂停并移出待处置队列/)

  const view = s.timeout
  assert.equal(view.members.coder.stageLabel, '上下文超限 · 监控已暂停')
  assert.equal(view.members.coder.detail, '上下文超限 · 监控已暂停，恢复后重新计时')
  assert.equal(view.members.coder.timeText, '已暂停')

  const zh = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  const en = JSON.parse(readFileSync(new URL('../locale/en.json', import.meta.url), 'utf8'))
  for (const key of ['cooldownHint', 'pausedStage', 'pausedTime', 'pausedDetail', 'pausedNote', 'recoveryNote', 'linkageNote']) {
    assert.ok(zh.timeout[key] && en.timeout[key], `locale 缺少 timeout.${key}`)
  }
  assert.match(zh.timeout.pausedStage, /上下文超限 · 监控已暂停/)
  assert.match(zh.timeout.cooldownHint, /429 冷却中 · 计时继续，提示冷却后送达/)
  assert.match(readFileSync(new URL('../prototype.html', import.meta.url), 'utf8'), /联动口径：.*429 冷却与超时监控叠加/)

  const tr = (k) => (zh.timeout[k.split('.')[1]] || k)
  const ui = await renderTimeoutClient(clientStateWithTimeout({
    config: { timeoutMinutes: 15, warningRatio: 0.8, disposeMinutes: 2 },
    members: Object.assign({}, view.members, {
      cooling: { name: 'cooling', role: '联调', backend: 'spawn', timeoutMs: 900000, remainingMs: 420000, startedAt: NOW - 480000, deadlineAt: null, overdueSince: null, requestStatus: 'none', monitorCanceled: false, inCooldown: true, cooldownHint: zh.timeout.cooldownHint }
    }),
    queue: [],
    summary: { total: 2, monitored: 1, pending: 0 },
    serverAt: NOW
  }), tr)
  const section = ui.sectionText()
  assert.match(section, /上下文超限 · 监控已暂停/)
  assert.match(section, /上下文超限 · 监控已暂停，恢复后重新计时/)
  assert.match(section, /429 冷却中 · 计时继续，提示冷却后送达/)
  let pausedPill = 0
  let cooldownHintNode = 0
  ui.walk(ui.tree(), (n) => {
    if (n.props && String(n.props.className || '').includes('state-paused')) pausedPill++
    if (n.props && n.props['data-role'] === 'timeout-cooldown-hint') cooldownHintNode++
  })
  assert.equal(pausedPill, 1, 'React 树包含暂停态成员卡')
  assert.equal(cooldownHintNode, 1, 'React 树包含冷却提示节点')
})

test('TO-LINK-03: 显式改派 / 延长恢复后从恢复时刻重新起算，再次自然超时仍可进入队列', async () => {
  mod.resetDelegationScheduling()
  const runId = await startCleanRun('TO-LINK-03 显式恢复')
  advance(15 * 60 * 1000 + 1000)
  assert.equal((await getState('?runId=' + runId)).timeout.summary.pending, 1)
  assert.equal(mod.handleAgentRequestFinish({}, { name: 'coder', childId: 'child-ctx', failure: { code: 'CONTEXT_WINDOW_EXCEEDED' } }), true)
  advance(60 * 1000)
  const pausedAt = NOW
  assert.equal(memberOf(await getState(), runId, 'coder').stage, 'paused')

  const act = await postTeam({ action: 'timeout_action', runId, name: 'coder', op: 'reassign' })
  assert.equal(act.ok, true)
  let s = await getState('?runId=' + runId)
  let m = memberOf(s, runId, 'coder')
  assert.equal(m.monitorPaused, false)
  assert.equal(m.contextExhausted, false)
  assert.equal(m.startedAt, pausedAt, '从恢复时刻重置 startedAt')
  assert.equal(m.remainingMs, 900000)
  assert.equal(m.overdueSince, null)
  assert.equal(m.deadlineAt, null)
  assert.equal(m.overdueNotified, false)
  assert.equal(m.userPriority, false)
  assert.equal(s.timeout.summary.monitored, 1)
  assert.equal(s.timeout.queue.length, 0)

  advance(15 * 60 * 1000 + 1000)
  s = await getState('?runId=' + runId)
  m = memberOf(s, runId, 'coder')
  assert.equal(m.stage, 'overdue')
  assert.equal(s.timeout.queue.length, 1)
  assert.equal(s.timeout.summary.pending, 1)
  assert.equal(pendingOf(s, runId).filter((x) => x.kind === 'timeout-overdue').length >= 1, true)

  // 再次超限暂停，改用「延长」显式恢复：重置为全新计时周期，不叠加旧窗口
  assert.equal(mod.handleAgentRequestFinish({}, { name: 'coder', childId: 'child-ctx', failure: { code: 'CONTEXT_WINDOW_EXCEEDED' } }), true)
  advance(30 * 1000)
  const resumedAt = NOW
  const ext = await postTeam({ action: 'timeout_action', runId, name: 'coder', op: 'extend' })
  assert.equal(ext.ok, true)
  s = await getState('?runId=' + runId)
  m = memberOf(s, runId, 'coder')
  assert.equal(m.monitorPaused, false)
  assert.equal(m.startedAt, resumedAt)
  assert.equal(m.timeoutMs, 900000)
  assert.equal(m.remainingMs, 900000)
  assert.equal(m.deadlineAt, null)
  assert.equal(s.timeout.summary.monitored, 1)
  assert.equal(s.timeout.queue.length, 0)
})
