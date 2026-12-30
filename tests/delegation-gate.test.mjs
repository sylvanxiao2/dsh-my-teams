import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tmp = mkdtempSync(join(tmpdir(), 'my-teams-gate-test-'))
process.env.USERPROFILE = tmp
process.env.HOME = tmp

const mod = await import('../index.js')

const rootAgent = { id: 'session-root' }
const childAgent = { id: 'session-child', root: rootAgent }
const services = {
  subagents: {
    rootOf (agent) {
      if (!agent || typeof agent !== 'object') throw new Error('agent required')
      if (agent.throwOnRootOf) throw new Error('agent not live')
      return agent.root || agent
    }
  }
}

const preExecuteHandlers = []
const resultHandlers = []
const guards = []
const registeredTools = new Map()
let promptSection = null

const fakeCtx = {
  get (name) { return services[name] },
  on (event, handler) {
    if (event === 'tools/pre-execute') preExecuteHandlers.push(handler)
    if (event === 'tools/result') resultHandlers.push(handler)
  },
  inject (deps, cb) {
    cb({
      effect (fn) { return fn() },
      webServer: { register () {} },
      systemPrompt: { section (section) { promptSection = section } },
      tools: {
        register (definition) { registeredTools.set(definition.name, definition) },
        guard (fn) { guards.push(fn); return () => {} }
      }
    })
  }
}

mod.apply(fakeCtx)

/** star_report 工具入口仅允许根 Agent 调用：测试统一以根 Agent 的 exec 调用。 */
const rootExecute = (args) => registeredTools.get('star_report').execute(args, { agent: rootAgent })

const preExecute = preExecuteHandlers[0]
assert.equal(typeof preExecute, 'function', 'apply() 必须注册 tools/pre-execute 监听')

async function decide (name, agent, args = {}, extra = {}) {
  let nextCalled = false
  const decision = await preExecute(
    { name, arguments: args, agent, callId: 'call-1', rootCallId: 'call-1', toolStep: 1, ...extra },
    async () => { nextCalled = true; return { kind: 'allow' } }
  )
  return { decision, nextCalled }
}

const DENIED_CASES = [
  'write', 'edit', 'apply_patch', 'multi_edit', 'write_file', 'edit_file', 'create_file', 'delete_file',
  'ops_edit_file', 'ops_write_file', 'ops_apply_patch', 'ops_delete_file', 'ops_move_file',
  'ops_bash', 'bash', 'shell', 'exec', 'run_command', 'powershell', 'cmd',
  'terminal_open', 'terminal_send', 'terminal_close', 'terminal_signal',
  'cua_run_code', 'cua_click',
  'web_fetch', 'web_search', 'fetch', 'http_request',
  'codex_review_start', 'codex_review_merge', 'codex_review_skip', 'codex_review_pr_start',
  'run_code', 'execute_code', 'execute_command', 'python', 'node',
  'schedule_create', 'schedule_edit', 'schedule_delete', 'browser_navigate',
  'plugin_manager', 'enter_worktree', 'exit_worktree', 'job_kill'
]

const ALLOWED_CASES = [
  'star_report',
  'team_task_create', 'team_task_list', 'team_task_get', 'team_task_update',
  'timeline_create', 'timeline_list', 'timeline_update', 'timeline_report',
  'send_message', 'wait_agent', 'list_agents', 'list_subagent_models', 'skill', 'present',
  'ops_inspect_local_file', 'ops_glob', 'ops_grep', 'read_image', 'ops_status',
  'ops_discover_tools', 'job_output', 'job_list',
  'terminal_read', 'terminal_list', 'user_terminal_read', 'user_terminal_list', 'windows_mcp_doctor',
  'session_search', 'session_event_search', 'session_event_read', 'session_event_trace', 'session_trace',
  'codex_review_status', 'codex_review_pr_status',
  'get_goal', 'create_goal', 'update_goal', 'schedule_list', 'schedule_view'
]

test('GATE-01: 根 Agent 调用写文件/命令/终端/抓取/代码执行类工具被 deny，且 reason 含委派提示', async () => {
  for (const name of DENIED_CASES) {
    const { decision, nextCalled } = await decide(name, rootAgent, { path: 'x', command: 'rm -rf /' })
    assert.equal(decision.kind, 'deny', `${name} 应被拒绝`)
    assert.equal(nextCalled, false, `${name} 被拒绝后不应继续执行`)
    assert.match(decision.reason, /星阵/)
    assert.match(decision.reason, /只做调度、拆解、委派和验收/)
    assert.match(decision.reason, /subagent/)
    assert.match(decision.reason, /具体任务 \/ 验收标准/)
    assert.match(decision.reason, /star_report/)
    assert.equal(decision.info.code, 'MY_TEAMS_ROOT_DELEGATION_REQUIRED')
    assert.equal(decision.info.name, 'MyTeamsDelegationGateError')
    assert.equal(mod.classifyTool(name), 'deny', `${name} 分类应为 deny`)
  }
})

test('GATE-02: 根 Agent 调用调度/团队/时间线/消息/等待/只读检查/star_report 被 allow', async () => {
  for (const name of ALLOWED_CASES) {
    const { decision, nextCalled } = await decide(name, rootAgent, {})
    assert.equal(decision.kind, 'allow', `${name} 应被放行`)
    assert.equal(nextCalled, true, `${name} 应调用 next()`)
    assert.equal(mod.classifyTool(name), 'allow', `${name} 分类应为 allow`)
  }
})

test('GATE-03: 子 Agent 调用 write/edit/apply_patch/ops_bash/web_fetch 等被 allow（不受门禁限制）', async () => {
  for (const name of ['write', 'edit', 'apply_patch', 'ops_bash', 'bash', 'web_fetch', 'web_search', 'cua_run_code', 'terminal_send', 'codex_review_start']) {
    const { decision, nextCalled } = await decide(name, childAgent, { path: 'a.js', content: 'x' })
    assert.equal(decision.kind, 'allow', `子 Agent 调用 ${name} 应被放行`)
    assert.equal(nextCalled, true)
    assert.equal(guards[0]({ name, arguments: {}, agent: childAgent }), undefined, `guard 不应拦截子 Agent 的 ${name}`)
  }
})

test('GATE-04: 无法判断调用方/服务缺失/空调用时默认放行，不误伤简单问答与只读检查', async () => {
  // 无 agent（例如纯文本回答不触发工具，或宿主未提供 agent 上下文）
  assert.equal((await decide('write', undefined)).decision.kind, 'allow')
  // agent 无法由 rootOf 判定（抛错）
  assert.equal((await decide('ops_bash', { id: 'x', throwOnRootOf: true })).decision.kind, 'allow')
  // subagents 服务缺失
  const saved = services.subagents
  delete services.subagents
  try {
    assert.equal((await decide('write', rootAgent)).decision.kind, 'allow')
    assert.equal((await decide('write', childAgent)).decision.kind, 'allow')
  } finally {
    services.subagents = saved
  }
  // 空调用 / 未知工具不报错
  assert.equal((await preExecute(undefined, async () => ({ kind: 'allow' }))).kind, 'allow')
  assert.equal((await decide('some_future_readonly_tool', rootAgent)).decision.kind, 'allow')
  assert.equal(mod.classifyTool(''), 'unknown')
  assert.equal(mod.classifyTool(undefined), 'unknown')
})

test('GATE-05: tools.guard 作为单调兜底：根 Agent 被拒绝，子 Agent 与允许工具放行', () => {
  assert.equal(guards.length, 1, 'apply() 必须注册 tools.guard 兜底')
  const guard = guards[0]
  const denied = guard({ name: 'write', arguments: {}, agent: rootAgent })
  assert.ok(denied && typeof denied.reason === 'string')
  assert.match(denied.reason, /subagent/)
  assert.equal(denied.info.code, 'MY_TEAMS_ROOT_DELEGATION_REQUIRED')
  assert.equal(guard({ name: 'write', arguments: {}, agent: childAgent }), undefined)
  assert.equal(guard({ name: 'star_report', arguments: {}, agent: rootAgent }), undefined)
  assert.equal(guard({ name: 'ops_bash', arguments: {}, agent: undefined }), undefined)
  assert.equal(guard(undefined), undefined)
})

test('PROMPT-01: 系统提示包含运行时硬门禁规则、star_report 上报方式与失败重派规则，且保留既有协议', () => {
  assert.ok(promptSection, 'systemPrompt.section 必须已注册')
  const text = promptSection.text()
  assert.match(text, /运行时硬门禁（主 Agent 只调度，不亲自执行）/)
  assert.match(text, /禁止主 Agent 亲自做具体工作/)
  assert.match(text, /不要尝试绕过或改用其他工具自行执行/)
  assert.match(text, /所有具体工作必须用 `subagent` \/ `subagent_fork` 交给子 Agent/)
  assert.match(text, /具体任务 \/ 验收标准 \/ 写入范围 \/ 交付物/)
  assert.match(text, /不要自己接管具体工作/)
  assert.match(text, /429/)
  assert.match(text, /顺序重试/)
  assert.match(text, /委派前置指令（最优先，极简照做）/)
  assert.match(text, /同一条助手消息内一次性并行发起所有可并行的 `subagent` 调用/)
  assert.match(text, /0 名子 Agent 的运行不能 `finish_run`/)
  assert.match(text, /429 调度/)
  assert.match(text, /不重复唤醒同一失败 Agent/)
  assert.match(text, /记录冷却、降低并发/)
  assert.match(text, /原生工具 `star_report`/)
  assert.match(text, /唯一允许的星阵状态修改通道/)
  assert.match(text, /无需 GUI 端口，也无需 curl/)
  assert.doesNotMatch(text, /用 bash 调 curl POST/)
  assert.match(text, /## 星阵 · 动态编队协议（v3\.10 · 自动启用）/)
  assert.doesNotMatch(text, /v3\.9/)
  assert.doesNotMatch(text, /v3\.8/)
  assert.doesNotMatch(text, /v3\.7/)
  assert.match(text, /复杂任务不得跳过编队由主 Agent 单独完成/)
  assert.match(text, /必须并行委派（必须执行）/)
  assert.match(text, /历史成员不算本次团队/)
  assert.match(text, /状态如实上报/)
  assert.match(text, /自动只读代码审查/)
  assert.match(text, /由子 Agent 执行/)
  assert.match(text, /主 Agent 必须完成代码审查收尾（委派子 Agent 执行）/)
  assert.match(text, /确认用户自研的代码审查插件 `dsh-plugin-codex-review` 已安装且已启用、子 Agent 可调用 `codex_review_start`/)
  assert.match(text, /不要自己调用 `codex_review_start`/)
  assert.match(text, /plugin_manager/)
  assert.match(text, /enter_worktree \/ exit_worktree/)
  assert.match(text, /job_kill/)
  assert.match(text, /windows_mcp_doctor/)
})

test('REPORT-01: star_report 已注册为原生工具，说明强调唯一上报通道与子 Agent 执行', () => {
  const tool = registeredTools.get('star_report')
  assert.ok(tool, 'star_report 必须通过 ctx.tools.register 注册')
  assert.equal(typeof tool.execute, 'function')
  assert.equal(tool.name, 'star_report')
  assert.match(tool.description, /唯一允许的星阵状态修改通道/)
  assert.match(tool.description, /仅主 Agent（根 Agent）可调用/)
  assert.match(tool.description, /子 Agent/)
  assert.match(tool.description, /subagent/)
  assert.match(tool.description, /不要尝试用 ops_bash\/curl 上报/)
  assert.match(tool.description, /report_task/)
  assert.match(tool.description, /kind:"user" 会被忽略/)
  assert.equal(tool.parameters.type, 'object')
  assert.deepEqual(tool.parameters.required, ['action'])
  for (const action of ['start_run', 'report_agent', 'sync_tasks', 'log_decision', 'finish_run']) {
    assert.ok(tool.parameters.properties.action.enum.includes(action), `action 枚举应包含 ${action}`)
    assert.ok(mod.STAR_REPORT_ACTIONS.has(action))
  }
  // star_report 自身必须被门禁放行
  assert.equal(mod.classifyTool('star_report'), 'allow')
})

test('REPORT-02: star_report 各 action 正常更新状态（start_run/report_agent/sync_tasks/log_decision/finish_run）', async () => {
  const tool = registeredTools.get('star_report')

  const started = await rootExecute({ action: 'start_run', goal: '实现星阵运行时委派门禁', playbookId: 'software-engineering' })
  assert.equal(typeof started, 'string')
  assert.match(started, /星阵上报成功（start_run）/)
  assert.match(started, /当前运行：run-/)
  assert.doesNotMatch(started, /## 星阵/) // 不把完整 promptText 塞回上下文

  let state = mod.starReport({ action: 'v3' }).state
  const run = state.runs[0]
  assert.equal(run.status, 'running')
  assert.equal(run.goal, '实现星阵运行时委派门禁')
  assert.equal(run.playbookId, 'software-engineering')

  const agent1 = await rootExecute({ action: 'report_agent', name: 'guard-coder', role: 'coder', task: '实现门禁', model: 'deepseek-chat', effort: 'high', status: 'running', tokens: '12k', scopes: 'index.js' })
  assert.match(agent1, /星阵上报成功（report_agent）/)
  const agent2 = await rootExecute({ action: 'report_agent', name: 'doc-writer', role: 'writer', task: '同步文档', status: 'waiting' })
  assert.match(agent2, /星阵上报成功（report_agent）/)
  state = mod.starReport({ action: 'v3' }).state
  assert.equal(state.runs[0].agents.length, 2)
  assert.equal(state.runs[0].agents[0].name, 'guard-coder')
  assert.equal(state.runs[0].agents[0].model, 'deepseek-chat')
  assert.equal(state.runs[0].agents[0].scopes, 'index.js')
  assert.equal(state.runs[0].agents[1].status, 'waiting')

  const synced = await rootExecute({
    action: 'sync_tasks',
    tasks: [
      { id: 't1', subject: '实现运行时门禁', status: 'running', owner: 'guard-coder', model: 'deepseek-chat', blocked_by: [], write_scopes: ['index.js', 'tests/'] },
      { id: 't2', title: '同步文档', status: 'pending', owner: 'doc-writer' }
    ]
  })
  assert.match(synced, /星阵上报成功（sync_tasks）/)
  state = mod.starReport({ action: 'v3' }).state
  assert.equal(state.runs[0].tasks.length, 2)
  assert.equal(state.runs[0].tasks[0].title, '实现运行时门禁')
  assert.equal(state.runs[0].tasks[0].owner, 'guard-coder')
  assert.equal(state.runs[0].tasks[0].dep, '')
  assert.equal(state.runs[0].tasks[0].scope, 'index.js,tests/')
  assert.equal(state.runs[0].tasks[1].title, '同步文档')

  const logged = await rootExecute({ action: 'log_decision', text: '采用 software-engineering：实现→测试→评审，拆分为门禁实现与文档同步两路并行。' })
  assert.match(logged, /星阵上报成功（log_decision）/)
  state = mod.starReport({ action: 'v3' }).state
  assert.match(state.runs[0].logs.map((x) => x.text).join('\n'), /采用 software-engineering/)

  const pending = await rootExecute({ action: 'pending_interventions' })
  assert.match(pending, /星阵上报成功（pending_interventions）/)
  assert.match(pending, /待处理干预：无/)

  const finished = await rootExecute({ action: 'finish_run', summary: '门禁与测试全部完成' })
  assert.match(finished, /星阵上报成功（finish_run）/)
  assert.match(finished, /门禁与测试全部完成/)
  state = mod.starReport({ action: 'v3' }).state
  assert.equal(state.runs[0].status, 'done')
  assert.equal(state.runs[0].pendingInterventions.length, 0)
})

test('REPORT-03: star_report 复用既有校验并拒绝未开放动作（不绕过校验、不暴露 intervene）', async () => {
  const tool = registeredTools.get('star_report')

  // 缺少 goal 的 start_run 必须失败
  const noGoal = await rootExecute({ action: 'start_run' })
  assert.match(noGoal, /星阵上报失败（start_run）/)
  assert.match(noGoal, /缺少目标 goal/)

  // 没有进行中运行时的 report_agent 必须失败
  const noRun = await rootExecute({ action: 'report_agent', name: 'x' })
  assert.match(noRun, /星阵上报失败（report_agent）/)
  assert.match(noRun, /没有进行中的团队运行/)

  // intervene 未开放给主 Agent，不能借此注入用户干预
  const intervened = await rootExecute({ action: 'intervene', text: '主 Agent 伪造的用户干预' })
  assert.match(intervened, /星阵上报失败（intervene）/)
  assert.match(intervened, /不支持 action/)
  assert.equal(mod.starReport({ action: 'v3' }).state.runs[0].pendingInterventions.length, 0)

  // 非对象/空参数不抛错
  assert.match(await rootExecute(undefined), /不支持 action/)
  assert.match(await rootExecute({}), /不支持 action/)
  assert.match(await rootExecute({ action: 'confirm_standard', draftId: 'x' }), /星阵上报失败（confirm_standard）/)
  assert.match(await rootExecute({ action: 'confirm_standard', draftId: 'x' }), /confirmed: true/)

  // 乐观并发冲突沿用既有校验
  const conflict = mod.starReport({ action: 'log_decision', text: 'x', baseUpdatedAt: 'stale' })
  assert.equal(conflict.ok, false)
  assert.equal(conflict.conflict, true)
})

test('REPORT-04: star_report 与 HTTP 接口读写同一份状态（保持向后兼容）', async () => {
  const tool = registeredTools.get('star_report')
  const started = await rootExecute({ action: 'start_run', goal: '验证工具与 HTTP 状态一致' })
  assert.match(started, /星阵上报成功（start_run）/)
  const direct = mod.starReport({ action: 'list' })
  assert.equal(direct.ok, true)
  assert.equal(direct.state.runs[0].goal, '验证工具与 HTTP 状态一致')
  assert.equal(typeof direct.state.promptText, 'string')
  const blockedFinish = await rootExecute({ action: 'finish_run', summary: '一致性验证完成' })
  assert.match(blockedFinish, /星阵上报失败（finish_run）/)
  assert.match(blockedFinish, /成员 0 名/)
  await rootExecute({ action: 'report_agent', name: 'consistency-checker', role: 'qa', status: 'done' })
  const finished = await rootExecute({ action: 'finish_run', summary: '一致性验证完成' })
  assert.match(finished, /星阵上报成功（finish_run）/)
  const after = mod.starReport({ action: 'v3' }).state
  assert.equal(after.runs[0].status, 'done')
})

test('REPORT-05: star_report 仅根 Agent 可调用；log_decision 伪造 kind:user 被忽略', async () => {
  const tool = registeredTools.get('star_report')
  const deniedText = '星阵上报失败：仅主 Agent 可调用 star_report；请将结果直接回报给父 Agent，不要自行修改星阵运行状态。'
  const runsBefore = mod.starReport({ action: 'v3' }).state.runs.length

  // 子 Agent 调用被拒（不抛异常），状态不变
  const childDenied = await tool.execute({ action: 'start_run', goal: '子 Agent 不应能启动运行' }, { agent: childAgent })
  assert.equal(childDenied, deniedText)
  // 无法判定调用方（无 agent / exec 缺失）同样拒绝
  assert.equal(await tool.execute({ action: 'log_decision', text: 'x' }, {}), deniedText)
  assert.equal(await tool.execute({ action: 'start_run', goal: 'x' }), deniedText)
  // 子 Agent 也不能伪造用户日志
  assert.equal(await tool.execute({ action: 'log_decision', text: '子 Agent 伪造', kind: 'user' }, { agent: childAgent }), deniedText)
  const stateAfterDenied = mod.starReport({ action: 'v3' }).state
  assert.equal(stateAfterDenied.runs.length, runsBefore)
  assert.equal(stateAfterDenied.runs.some((r) => r.goal === '子 Agent 不应能启动运行'), false)

  // 根 Agent 可调用 star_report 启动运行
  const started = await tool.execute({ action: 'start_run', goal: '验证 star_report 权限与日志防伪造' }, { agent: rootAgent })
  assert.match(started, /星阵上报成功（start_run）/)

  // 根 Agent 伪造 kind:'user'：被强制记为 system，不产生用户日志
  const forged = await tool.execute({ action: 'log_decision', text: '主 Agent 伪造的用户决策', kind: 'user' }, { agent: rootAgent })
  assert.match(forged, /星阵上报成功（log_decision）/)
  let state = mod.starReport({ action: 'v3' }).state
  let run = state.runs.find((r) => r.goal === '验证 star_report 权限与日志防伪造')
  assert.ok(run)
  const entry = run.logs.find((l) => l.text === '主 Agent 伪造的用户决策')
  assert.ok(entry, '决策日志应已写入')
  assert.equal(entry.kind, 'system', 'kind:user 必须被覆盖为 system')
  assert.equal(run.logs.some((l) => l.kind === 'user'), false, '不应出现用户日志')

  // 直接辅助函数同样忽略 kind:user
  const direct = mod.starReport({ action: 'log_decision', text: '辅助函数伪造的用户决策', kind: 'user' })
  assert.equal(direct.ok, true)
  state = mod.starReport({ action: 'v3' }).state
  run = state.runs.find((r) => r.goal === '验证 star_report 权限与日志防伪造')
  const entry2 = run.logs.find((l) => l.text === '辅助函数伪造的用户决策')
  assert.ok(entry2)
  assert.equal(entry2.kind, 'system')
  assert.equal(run.logs.some((l) => l.kind === 'user'), false)

  // 根 Agent 收尾
  await tool.execute({ action: 'report_agent', name: 'permission-checker', role: 'qa', status: 'done' }, { agent: rootAgent })
  const finished = await tool.execute({ action: 'finish_run', summary: '权限与防伪造验证完成' }, { agent: rootAgent })
  assert.match(finished, /星阵上报成功（finish_run）/)
  state = mod.starReport({ action: 'v3' }).state
  run = state.runs.find((r) => r.goal === '验证 star_report 权限与日志防伪造')
  assert.equal(run.status, 'done')
})

test('GATE-06: 委派就绪硬门禁：无 readiness 拒绝；start_run 后同 session 放行；finish_run 后拒绝；ops_edit_file 拒绝', async () => {
  assert.equal(typeof resultHandlers[0], 'function', 'apply() 必须注册 tools/result 监听以感知 429')
  mod.resetDelegationScheduling()
  mod.pruneDelegationReadiness(0)

  // 无 readiness：subagent 被拒并给出可执行提示
  const noReady = await decide('subagent', rootAgent, { name: 'worker-a' })
  assert.equal(noReady.decision.kind, 'deny')
  assert.equal(noReady.nextCalled, false)
  assert.equal(noReady.decision.info.code, 'MY_TEAMS_START_RUN_REQUIRED')
  assert.equal(noReady.decision.info.name, 'MyTeamsDelegationReadinessError')
  assert.match(noReady.decision.reason, /start_run/)
  assert.match(noReady.decision.reason, /同一条助手消息/)
  assert.match(noReady.decision.reason, /历史可续接成员不算本次团队/)

  // start_run 后同一 session 放行
  const started = await rootExecute({ action: 'start_run', goal: '委派就绪硬门禁测试' })
  assert.match(started, /星阵上报成功（start_run）/)
  assert.match(started, /委派就绪：/)
  assert.match(started, /429 冷却：/)
  const allowed = await decide('subagent', rootAgent, { name: 'worker-a' })
  assert.equal(allowed.decision.kind, 'allow')
  assert.equal(allowed.nextCalled, true)
  assert.equal((await decide('subagent_fork', rootAgent, { name: 'worker-b' })).decision.kind, 'allow')
  assert.equal((await decide('subagent_codex', rootAgent, { name: 'worker-c' })).decision.kind, 'allow')

  // 0 名子 Agent 不能 finish_run
  const zeroFinish = await rootExecute({ action: 'finish_run', summary: '未委派就结束' })
  assert.match(zeroFinish, /星阵上报失败（finish_run）/)
  assert.match(zeroFinish, /成员 0 名/)
  assert.match(zeroFinish, /不能直接结束运行/)

  // 登记成员后可结束
  await rootExecute({ action: 'report_agent', name: 'worker-a', role: 'coder', status: 'running' })
  const finished = await rootExecute({ action: 'finish_run', summary: '委派就绪测试完成' })
  assert.match(finished, /星阵上报成功（finish_run）/)
  assert.equal(mod.delegationReadinessSnapshot().length, 0, 'finish_run 后必须清理 readiness')

  // finish 后拒绝
  const afterFinish = await decide('subagent', rootAgent, { name: 'worker-d' })
  assert.equal(afterFinish.decision.kind, 'deny')
  assert.equal(afterFinish.decision.info.code, 'MY_TEAMS_START_RUN_REQUIRED')
  assert.match(afterFinish.decision.reason, /已不在进行中|尚未检测到/)

  // ops_edit_file 明确进入 DENIED_TOOLS 且根 Agent 被拒
  assert.equal(mod.DENIED_TOOLS.has('ops_edit_file'), true)
  assert.equal(mod.classifyTool('ops_edit_file'), 'deny')
  const editDenied = await decide('ops_edit_file', rootAgent, { path: 'index.js' })
  assert.equal(editDenied.decision.kind, 'deny')
  assert.equal(editDenied.decision.info.code, 'MY_TEAMS_ROOT_DELEGATION_REQUIRED')
})

test('GATE-07: turn 级就绪：跨 turn 的 subagent 被拒绝；TTL 过期后清理并拒绝', async () => {
  mod.resetDelegationScheduling()
  mod.pruneDelegationReadiness(0)
  const turnRoot = { id: 'root-turn', session: { id: 'sess-turn' } }
  const execA = { agent: turnRoot, turnId: 'turn-A' }
  const execB = { agent: turnRoot, turnId: 'turn-B' }
  const tool = registeredTools.get('star_report')
  const started = await tool.execute({ action: 'start_run', goal: 'turn 级委派就绪测试' }, execA)
  assert.match(started, /星阵上报成功（start_run）/)
  assert.equal((await decide('subagent', turnRoot, { name: 'w' }, { turnId: 'turn-A' })).decision.kind, 'allow')
  const crossTurn = await decide('subagent', turnRoot, { name: 'w' }, { turnId: 'turn-B' })
  assert.equal(crossTurn.decision.kind, 'deny')
  assert.equal(crossTurn.decision.info.code, 'MY_TEAMS_START_RUN_REQUIRED')
  assert.match(crossTurn.decision.reason, /本 turn 尚未通过 star_report 的 start_run/)

  // TTL 过期：清理后同一 turn 也被拒绝
  mod.pruneDelegationReadiness(Date.now() + mod.DELEGATION_READINESS_TTL_MS + 1)
  assert.equal(mod.delegationReadinessSnapshot().length, 0)
  const expired = await decide('subagent', turnRoot, { name: 'w' }, { turnId: 'turn-A' })
  assert.equal(expired.decision.kind, 'deny')

  // 清理现场
  await tool.execute({ action: 'report_agent', name: 'turn-worker', role: 'qa', status: 'done' }, execA)
  const finished = await tool.execute({ action: 'finish_run', summary: 'turn 级测试完成' }, execA)
  assert.match(finished, /星阵上报成功（finish_run）/)
})

test('GATE-08: 历史成员不计本次运行；state 暴露 currentRunId/roster；新运行就绪子列表重新计数', async () => {
  mod.resetDelegationScheduling()
  mod.pruneDelegationReadiness(0)
  assert.match(await rootExecute({ action: 'start_run', goal: '历史成员隔离测试 A' }), /星阵上报成功/)
  assert.match(await rootExecute({ action: 'report_agent', name: 'hist-member', role: 'coder', status: 'done' }), /星阵上报成功/)
  assert.match(await rootExecute({ action: 'finish_run', summary: 'A 完成' }), /星阵上报成功/)

  assert.match(await rootExecute({ action: 'start_run', goal: '历史成员隔离测试 B' }), /星阵上报成功/)
  const state = mod.starReport({ action: 'list' }).state
  assert.equal(state.protocolVersion, '3.10')
  assert.equal(state.runs[0].isCurrent, true)
  assert.equal(state.runs[0].memberScope, 'current')
  assert.equal(state.runs[0].agentCount, 0)
  assert.equal(state.runs[1].isCurrent, false)
  assert.equal(state.runs[1].memberScope, 'history')
  assert.equal(state.runs[1].agentCount, 1)
  assert.equal(state.roster.currentRunId, state.runs[0].id)
  assert.equal(state.roster.currentMembers.length, 0)
  assert.ok(state.roster.historyMembers.some((m) => m.name === 'hist-member' && m.runId === state.runs[1].id && m.runStatus === 'done'))
  assert.equal(state.delegation.readiness.length, 1)
  assert.equal(state.delegation.readiness[0].runId, state.runs[0].id)
  assert.equal(state.delegation.readiness[0].children.length, 0, '新运行不应继承上一运行的子 Agent 计数')

  // 登记本次成员后再查询：只进本次，不一并计入历史
  await rootExecute({ action: 'report_agent', name: 'new-member', role: 'qa', status: 'running' })
  const state2 = mod.starReport({ action: 'list' }).state
  assert.deepEqual(state2.roster.currentMembers.map((m) => m.name), ['new-member'])
  assert.ok(state2.roster.historyMembers.some((m) => m.name === 'hist-member'))
  assert.equal(state2.roster.historyMembers.some((m) => m.name === 'new-member'), false)

  // 0 子 Agent 告警所需字段：当前运行成员数为 1（此前为 0）
  assert.equal(state2.runs[0].agentCount, 1)

  // 未归档的旧 running 运行（B）不计入新运行（C）的本次成员，避免掩盖 0 子 Agent 告警
  assert.match(await rootExecute({ action: 'start_run', goal: '历史成员隔离测试 C' }), /星阵上报成功/)
  const state3 = mod.starReport({ action: 'list' }).state
  assert.equal(state3.roster.currentRunId, state3.runs[0].id)
  assert.equal(state3.roster.currentRunId === state3.runs[0].id, true)
  assert.equal(state3.roster.currentMembers.length, 0)
  assert.ok(state3.roster.historyMembers.some((m) => m.name === 'new-member' && m.runStatus === 'running'))
  await rootExecute({ action: 'report_agent', name: 'member-c', role: 'qa', status: 'running' })
  const state4 = mod.starReport({ action: 'list' }).state
  assert.deepEqual(state4.roster.currentMembers.map((m) => m.name), ['member-c'])
  await rootExecute({ action: 'finish_run', summary: 'C 完成' })

  // B 仍为 running（未归档），finish_run 归档它；之后全是已结束运行
  await rootExecute({ action: 'finish_run', summary: 'B 完成' })
})

test('GATE-09: 429 感知调度：结果失败 429 记录冷却、不重复唤醒同一失败 Agent、降低建议并发', async () => {
  mod.resetDelegationScheduling()
  mod.pruneDelegationReadiness(0)
  assert.match(await rootExecute({ action: 'start_run', goal: '429 感知调度测试' }), /星阵上报成功/)
  const observe = resultHandlers[0]

  observe(
    { name: 'subagent', arguments: { name: 'worker-429', description: 'x' }, agent: rootAgent, callId: 'rate-1' },
    { isError: true, content: [{ type: 'text', text: 'HTTP 429 Too Many Requests: rate limit exceeded' }] }
  )
  const snap = mod.schedulingSnapshot()
  assert.equal(snap.totalRateLimits, 1)
  assert.equal(snap.cooldowns.length, 1)
  assert.equal(snap.cooldowns[0].agent, 'worker-429')
  assert.ok(snap.cooldowns[0].retryAt > Date.now())
  assert.ok(snap.effectiveConcurrency < snap.baseConcurrency)
  assert.match(snap.hint, /降低并发|建议并发/)
  assert.match(snap.hint, /顺序重试|改派/)
  assert.match(snap.hint, /不要重复唤醒/)

  // 冷却期内重复唤醒同一 Agent → 拒绝并提示
  const blocked = await decide('subagent', rootAgent, { name: 'worker-429' })
  assert.equal(blocked.decision.kind, 'deny')
  assert.equal(blocked.decision.info.code, 'MY_TEAMS_RATE_LIMIT_COOLDOWN')
  assert.equal(blocked.decision.info.name, 'MyTeamsRateLimitCooldownError')
  assert.match(blocked.decision.reason, /429/)
  assert.match(blocked.decision.reason, /不要重复唤醒/)
  assert.match(blocked.decision.reason, /顺序重试|改派/)
  const sendBlocked = await decide('send_message', rootAgent, { agent: 'worker-429', message: 'retry' })
  assert.equal(sendBlocked.decision.kind, 'deny')
  assert.equal(sendBlocked.decision.info.code, 'MY_TEAMS_RATE_LIMIT_COOLDOWN')

  // 其他 Agent 不受同一冷却影响（可改派）
  const other = await decide('subagent', rootAgent, { name: 'worker-other' })
  assert.equal(other.decision.kind, 'allow')
  // 非 429 的失败不触发冷却
  observe(
    { name: 'subagent', arguments: { name: 'worker-other' }, agent: rootAgent, callId: 'err-1' },
    { isError: true, content: [{ type: 'text', text: 'timeout after 30s' }] }
  )
  assert.equal(mod.schedulingSnapshot().cooldowns.some((c) => c.agent === 'worker-other'), false)
  // state 暴露调度 debug 字段
  const state = mod.starReport({ action: 'list' }).state
  assert.equal(state.delegation.scheduling.totalRateLimits, 1)
  assert.equal(state.delegation.scheduling.cooldowns.length, 1)

  // 清理现场
  await rootExecute({ action: 'report_agent', name: 'worker-429', role: 'coder', status: 'done' })
  await rootExecute({ action: 'finish_run', summary: '429 调度测试完成' })
  mod.resetDelegationScheduling()
})

test('GATE-10: 429 冷却不被普通错误（result.error）清除；成功或过期后才清除', async () => {
  mod.resetDelegationScheduling()
  mod.pruneDelegationReadiness(0)
  assert.match(await rootExecute({ action: 'start_run', goal: '429 普通错误不清除冷却测试' }), /星阵上报成功/)
  const observe = resultHandlers[0]
  const exec = { name: 'subagent', arguments: { name: 'worker-err' }, agent: rootAgent, callId: 'rate-err-1' }

  // 先以 HTTP 429 建立 60 秒冷却
  observe(exec, { isError: true, content: [{ type: 'text', text: 'HTTP 429 Too Many Requests: rate limit exceeded' }] })
  let snap = mod.schedulingSnapshot()
  assert.equal(snap.cooldowns.length, 1)
  assert.equal(snap.cooldowns[0].agent, 'worker-err')
  const retryAt = snap.cooldowns[0].retryAt

  // 同 target 随后返回普通错误（含 result.error，非 429）：不得清除仍然有效的冷却
  observe(exec, {
    isError: true,
    error: { message: 'timeout after 30s' },
    content: [{ type: 'text', text: 'timeout after 30s' }]
  })
  snap = mod.schedulingSnapshot()
  assert.equal(snap.cooldowns.length, 1, '普通 error 不得清除 429 冷却')
  assert.equal(snap.cooldowns[0].agent, 'worker-err')
  assert.equal(snap.cooldowns[0].retryAt, retryAt)

  // 仅带 result.error、无 content 的普通失败同样不清除冷却
  observe(exec, { error: 'tool execution failed: ECONNRESET' })
  snap = mod.schedulingSnapshot()
  assert.equal(snap.cooldowns.length, 1, '仅 result.error 的普通失败不得清除 429 冷却')
  assert.equal(snap.cooldowns[0].retryAt, retryAt)

  // 冷却期内重复唤醒仍被拒绝
  const blocked = await decide('subagent', rootAgent, { name: 'worker-err' })
  assert.equal(blocked.decision.kind, 'deny')
  assert.equal(blocked.decision.info.code, 'MY_TEAMS_RATE_LIMIT_COOLDOWN')

  // 过期后清理：时间推进到冷却结束之后，snapshot 清理并放行
  const origNow = Date.now
  try {
    Date.now = () => origNow() + 61_000
    snap = mod.schedulingSnapshot()
    assert.equal(snap.cooldowns.length, 0, '过期冷却应被清理')
    const allowed = await decide('subagent', rootAgent, { name: 'worker-err' })
    assert.equal(allowed.decision.kind, 'allow')
  } finally {
    Date.now = origNow
  }

  // 成功结果仍保持原有恢复语义：清除该 target 的有效冷却
  observe(exec, { isError: true, error: 'HTTP 429', content: [{ type: 'text', text: '429 rate limit' }] })
  assert.equal(mod.schedulingSnapshot().cooldowns.length, 1)
  observe(exec, { isError: false, ok: true, content: [{ type: 'text', text: 'done' }] })
  assert.equal(mod.schedulingSnapshot().cooldowns.length, 0, '成功结果应清除冷却')

  await rootExecute({ action: 'report_agent', name: 'worker-err', role: 'coder', status: 'done' })
  await rootExecute({ action: 'finish_run', summary: '429 普通错误测试完成' })
  mod.resetDelegationScheduling()
})

test('PANEL-01: 面板区分本次运行成员与历史成员并显示 0 子 Agent 告警（兼容旧 state）', () => {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(source, /本次运行成员/)
  assert.match(source, /历史成员/)
  assert.match(source, /不计入本次运行/)
  assert.match(source, /尚未委派子 Agent/)
  assert.match(source, /currentRunId|roster/)
  assert.match(source, /Array\.isArray\(/)
})

after(() => {
  try { rmSync(tmp, { recursive: true, force: true }) } catch { /* non-fatal */ }
})
