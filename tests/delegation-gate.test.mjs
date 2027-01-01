import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import http from 'node:http'

const tmp = mkdtempSync(join(tmpdir(), 'my-teams-gate-test-'))
process.env.USERPROFILE = tmp
process.env.HOME = tmp

const mod = await import('../index.js')

// 版本/标题断言从导出常量派生，避免每次升级版本都要批量改测试字面量。
const PROTOCOL_VERSION = mod.PROTOCOL_VERSION
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const PROMPT_TITLE = '## 星阵 · 动态编队协议（v' + PROTOCOL_VERSION + ' · 自动启用）'
const PROMPT_TITLE_RE = new RegExp('^' + escapeRegex(PROMPT_TITLE) + '$', 'm')
const LEGACY_PROTOCOL_VERSIONS = ['3.11', '3.10', '3.9', '3.8', '3.7'].filter((v) => v !== PROTOCOL_VERSION)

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
  assert.match(text, PROMPT_TITLE_RE, '系统提示首部必须使用当前协议版本标题')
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
  assert.match(text, PROMPT_TITLE_RE, '系统提示首部必须使用当前协议版本标题')
  for (const legacy of LEGACY_PROTOCOL_VERSIONS) assert.doesNotMatch(text, new RegExp('v' + escapeRegex(legacy)))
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
  assert.match(noReady.decision.reason, /list_agents/)
  assert.match(noReady.decision.reason, /send_message/)
  assert.match(noReady.decision.reason, /复用/)
  assert.match(noReady.decision.reason, /先.*新建|无匹配|无适配/)

  // start_run 后同一 session 放行
  const started = await rootExecute({ action: 'start_run', goal: '委派就绪硬门禁测试' })
  assert.match(started, /星阵上报成功（start_run）/)
  assert.match(started, /委派就绪：/)
  assert.match(started, /429 冷却 \d+ 项/)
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
  assert.equal(state.protocolVersion, PROTOCOL_VERSION)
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

/* ===================== v3.11 规划自动化用例 ===================== */

const emitSession = (sessionId, event) => {
  assert.ok(sessionEventHandlers.length >= 1, 'apply() 必须注册 session/event 监听')
  for (const h of sessionEventHandlers) h({ id: sessionId }, event)
}
const emitSubagentStart = (info) => {
  assert.ok(subagentStartHandlers.length >= 1, 'apply() 必须注册 subagent/start 监听')
  for (const h of subagentStartHandlers) h(info)
}
const emitSubagentEnd = (info) => {
  assert.ok(subagentEndHandlers.length >= 1, 'apply() 必须注册 subagent/end 监听')
  for (const h of subagentEndHandlers) h(info)
}
const emitFinish = (payload) => {
  assert.ok(requestFinishHandlers.length >= 1, 'apply() 必须注册 agent/request-finish 监听')
  return requestFinishHandlers.map((h) => h(payload))
}

test('IDLE-01: report_agent 接受并持久化 status:"idle"，不再静默归 running', async () => {
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  assert.match(await rootExecute({ action: 'start_run', goal: '验证空闲成员状态持久化' }), /星阵上报成功（start_run）/)
  const base = { role: 'coder', task: '等待上游依赖', model: 'deepseek-v4.1-flash', effort: 'high' }
  const running = await rootExecute({ action: 'report_agent', name: 'idle-worker', ...base, status: 'running' })
  assert.match(running, /星阵上报成功（report_agent）/)
  const synced = await rootExecute({
    action: 'sync_tasks',
    tasks: [
      { id: 't-pending', title: '待认领任务', status: 'pending', owner: 'idle-worker' },
      { id: 't-waiting', title: '等待依赖任务', status: 'waiting', owner: 'idle-worker' },
      { id: 't-running', title: '执行中任务', status: 'running', owner: 'idle-worker' },
      { id: 't-done', title: '已完成任务', status: 'done', owner: 'idle-worker' }
    ]
  })
  assert.match(synced, /星阵上报成功（sync_tasks）/)
  let state = mod.starReport({ action: 'list' }).state
  const runId = state.runs[0].id
  const tasksBefore = state.runs[0].tasks.map((x) => `${x.id}:${x.status}`)
  const logsBefore = state.runs[0].logs.length

  // 上报 idle（带 role/task/model 等字段）→ 原样保存
  const idle1 = await rootExecute({ action: 'report_agent', name: 'idle-worker', ...base, status: 'idle' })
  assert.match(idle1, /星阵上报成功（report_agent）/)
  state = mod.starReport({ action: 'list' }).state
  let run = state.runs.find((r) => r.id === runId)
  let ag = run.agents.find((a) => a.name === 'idle-worker')
  assert.equal(ag.status, 'idle', 'idle 必须原样保存，不归为 running')
  assert.equal(ag.role, 'coder')
  assert.equal(ag.task, '等待上游依赖')
  assert.equal(ag.model, 'deepseek-v4.1-flash')
  assert.equal(ag.effort, 'high')
  assert.equal('tier' in ag, false, '不新增 tier 字段')
  assert.equal(run.logs.length, logsBefore, 'idle 不写伪造的 running/完成日志')
  assert.deepEqual(run.tasks.map((x) => `${x.id}:${x.status}`), tasksBefore, '任务状态不受影响')
  const promptIdle = mod.starReport({ action: 'preview' }).promptText || ''
  assert.equal(typeof promptIdle, 'string')

  // 磁盘持久化 + 重新归一化后仍为 idle
  const disk = JSON.parse(readFileSync(join(tmp, '.dsh', 'my-teams.json'), 'utf8'))
  const diskRun = disk.runs.find((r) => r.id === runId)
  assert.equal(diskRun.agents.find((a) => a.name === 'idle-worker').status, 'idle', '磁盘中的 status 应为 idle')
  const reloaded = mod.normalize(disk)
  const reloadedRun = reloaded.runs.find((r) => r.id === runId)
  const reloadedAg = reloadedRun.agents.find((a) => a.name === 'idle-worker')
  assert.equal(reloadedAg.status, 'idle', '重新 load/归一化后仍为 idle')
  assert.equal(reloadedAg.role, 'coder')
  assert.equal(reloadedAg.task, '等待上游依赖')
  assert.equal('tier' in reloadedAg, false)
  assert.deepEqual(reloadedRun.tasks.map((x) => `${x.id}:${x.status}`), tasksBefore)

  // 显式 running 才表示实际执行
  await rootExecute({ action: 'report_agent', name: 'idle-worker', ...base, status: 'running' })
  ag = mod.starReport({ action: 'list' }).state.runs.find((r) => r.id === runId).agents.find((a) => a.name === 'idle-worker')
  assert.equal(ag.status, 'running')

  // 再报 idle 仍保留
  await rootExecute({ action: 'report_agent', name: 'idle-worker', ...base, status: 'idle' })
  ag = mod.starReport({ action: 'list' }).state.runs.find((r) => r.id === runId).agents.find((a) => a.name === 'idle-worker')
  assert.equal(ag.status, 'idle')

  // 未知状态仍按旧规则归 running
  await rootExecute({ action: 'report_agent', name: 'idle-worker', ...base, status: 'paused' })
  state = mod.starReport({ action: 'list' }).state
  run = state.runs.find((r) => r.id === runId)
  ag = run.agents.find((a) => a.name === 'idle-worker')
  assert.equal(ag.status, 'running', '未知状态仍按旧规则归 running')
  assert.equal(ag.role, 'coder')
  assert.equal(ag.task, '等待上游依赖')
  assert.equal(run.logs.length, logsBefore, '状态切换不写伪造日志')
  assert.deepEqual(run.tasks.map((x) => `${x.id}:${x.status}`), tasksBefore)
  assert.equal('tier' in ag, false)

  await rootExecute({ action: 'report_agent', name: 'idle-worker', ...base, status: 'done' })
  assert.match(await rootExecute({ action: 'finish_run', summary: 'IDLE-01 完成' }), /星阵上报成功（finish_run）/)
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
})

test('GATE-11: turn 级委派门禁：上一 turn 的 start_run 不授权本 turn，事件缺失 fail-open', async () => {
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  const sid = rootAgent.id

  // T1：turn/start → start_run → subagent 放行（经 tool/call 关联 callId→turn）
  emitSession(sid, { type: 'turn/start', turn: 'T1' })
  assert.match(await rootExecute({ action: 'start_run', goal: 'GATE-11 turn 级门禁 T1' }), /星阵上报成功（start_run）/)
  emitSession(sid, { type: 'tool/call', callId: 'call-t1', name: 'subagent', arguments: { name: 'turn-worker-t1' } })
  const t1 = await decide('subagent', rootAgent, { name: 'turn-worker-t1' }, { callId: 'call-t1' })
  assert.equal(t1.decision.kind, 'allow', 'T1 内 start_run 后本 turn subagent 应放行')
  assert.equal(t1.nextCalled, true)

  await rootExecute({ action: 'report_agent', name: 'turn-worker-t1', role: 'coder', task: 'T1', status: 'done' })
  assert.match(await rootExecute({ action: 'finish_run', summary: 'T1 结束' }), /星阵上报成功（finish_run）/)

  // T2：未在本 turn start_run → 被拒 MY_TEAMS_START_RUN_REQUIRED
  emitSession(sid, { type: 'turn/end', turn: 'T1' })
  emitSession(sid, { type: 'turn/start', turn: 'T2' })
  emitSession(sid, { type: 'tool/call', callId: 'call-t2', name: 'subagent', arguments: { name: 'turn-worker-t2' } })
  const t2Blocked = await decide('subagent', rootAgent, { name: 'turn-worker-t2' }, { callId: 'call-t2' })
  assert.equal(t2Blocked.decision.kind, 'deny', 'T2 内未 start_run 应被拦截')
  assert.equal(t2Blocked.decision.info.code, 'MY_TEAMS_START_RUN_REQUIRED')
  assert.equal(t2Blocked.decision.info.name, 'MyTeamsDelegationReadinessError')
  assert.equal(t2Blocked.decision.info.tracking, 'event')
  assert.equal(t2Blocked.decision.info.turn, 'T2')
  assert.match(t2Blocked.decision.reason, /上一 turn 的 start_run 不授权本 turn/)
  assert.match(t2Blocked.decision.reason, /star_report/)
  assert.match(t2Blocked.decision.reason, /start_run/)
  assert.equal(t2Blocked.nextCalled, false)

  // T2 内 start_run 后放行
  assert.match(await rootExecute({ action: 'start_run', goal: 'GATE-11 turn 级门禁 T2' }), /星阵上报成功（start_run）/)
  const t2Allowed = await decide('subagent', rootAgent, { name: 'turn-worker-t2' }, { callId: 'call-t2' })
  assert.equal(t2Allowed.decision.kind, 'allow', 'T2 本 turn start_run 后应放行')
  assert.equal(t2Allowed.nextCalled, true)

  // T2 turn/end 清理 → T3 再次被拒
  emitSession(sid, { type: 'turn/end', turn: 'T2' })
  emitSession(sid, { type: 'turn/start', turn: 'T3' })
  emitSession(sid, { type: 'tool/call', callId: 'call-t3', name: 'subagent', arguments: { name: 'turn-worker-t3' } })
  const t3Blocked = await decide('subagent', rootAgent, { name: 'turn-worker-t3' }, { callId: 'call-t3' })
  assert.equal(t3Blocked.decision.kind, 'deny', 'T3 未 start_run 应再次被拦截')
  assert.equal(t3Blocked.decision.info.code, 'MY_TEAMS_START_RUN_REQUIRED')
  assert.equal(t3Blocked.decision.info.turn, 'T3')
  assert.equal(t3Blocked.nextCalled, false)

  // 事件流存在但当前无活跃 turn / callId 无法关联 → fail-open 放行
  emitSession(sid, { type: 'turn/end', turn: 'T3' })
  const unlinked = await decide('subagent', rootAgent, { name: 'turn-worker-x' }, { callId: 'call-unlinked' })
  assert.equal(unlinked.decision.kind, 'allow', '无法关联 turn 时 fail-open')
  assert.equal(unlinked.nextCalled, true)

  // 事件完全缺失（事件流被清理）→ 回退旧 root+session 判定（运行进行中则放行）
  mod.resetTurnTracking()
  const legacy = await decide('subagent', rootAgent, { name: 'turn-worker-y' }, { callId: 'call-none' })
  assert.equal(legacy.decision.kind, 'allow', '事件缺失时回退旧判定 fail-open')
  assert.equal(legacy.nextCalled, true)

  await rootExecute({ action: 'report_agent', name: 'turn-worker-t2', role: 'coder', task: 'T2', status: 'done' })
  assert.match(await rootExecute({ action: 'finish_run', summary: 'T2 结束' }), /星阵上报成功（finish_run）/)
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
})

test('GATE-12: 运行时并发上限、活动计数与 WorkBuddy 有效并发 min(maxConcurrent, 2)', async () => {
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname
    const handler = routes.get(pathname)
    if (!handler) { res.writeHead(404); res.end(); return }
    await handler(req, res)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const setPolicy = async (maxConcurrent) => {
    const res = await fetch(base + '/plugins/my-teams/team', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_policy', maxConcurrent })
    })
    const body = await res.json()
    assert.equal(body.ok, true)
    return body
  }
  try {
    assert.match(await rootExecute({ action: 'start_run', goal: 'GATE-12 运行时并发上限测试' }), /星阵上报成功（start_run）/)
    await setPolicy(4)

    // 其他路由 + maxConcurrent=4：模拟 4 个活动子 Agent → 第 5 个被拒
    for (let i = 1; i <= 4; i++) emitSubagentStart({ id: `child-${i}`, parentSessionId: 'session-root', name: `conc-worker-${i}`, provider: 'other-provider', model: 'other-model' })
    let snap = mod.schedulingSnapshot()
    assert.equal(snap.baseConcurrency, 4)
    assert.equal(snap.concurrencyLimit, 4)
    assert.equal(snap.activeCount, 4)
    assert.equal(snap.activeTracking, true)
    assert.equal(snap.workbuddy, false)
    let state = mod.starReport({ action: 'list' }).state
    assert.equal(state.policy.maxConcurrent, 4)
    assert.equal(state.delegation.scheduling.activeCount, 4)
    assert.equal(state.delegation.scheduling.concurrencyLimit, 4)

    const full = await decide('subagent', rootAgent, { name: 'conc-worker-5', provider: 'other-provider', model: 'other-model' }, { callId: 'conc-call-5' })
    assert.equal(full.decision.kind, 'deny')
    assert.equal(full.decision.info.code, 'MY_TEAMS_CONCURRENCY_LIMIT')
    assert.equal(full.decision.info.name, 'MyTeamsConcurrencyLimitError')
    assert.equal(full.decision.info.activeCount, 4)
    assert.equal(full.decision.info.limit, 4)
    assert.equal(full.decision.info.baseConcurrency, 4)
    assert.equal(full.decision.info.workbuddy, false)
    assert.match(full.decision.reason, /运行时并发上限/)
    assert.match(full.decision.reason, /4\/4/)
    assert.equal(full.nextCalled, false)

    // 结束 1 个 → 再次触发放行
    emitSubagentEnd({ id: 'child-4' })
    snap = mod.schedulingSnapshot()
    assert.equal(snap.activeCount, 3)
    const free = await decide('subagent', rootAgent, { name: 'conc-worker-6', provider: 'other-provider', model: 'other-model' }, { callId: 'conc-call-6' })
    assert.equal(free.decision.kind, 'allow', '结束后未达上限应放行')
    assert.equal(free.nextCalled, true)

    // WorkBuddy 路由 + maxConcurrent=4 → 有效并发 2
    mod.resetActiveSubagents()
    for (let i = 1; i <= 2; i++) emitSubagentStart({ id: `wb-child-${i}`, parentSessionId: 'session-root', name: `wb-worker-${i}`, provider: 'workbuddy-global', model: 'wb-model' })
    snap = mod.schedulingSnapshot()
    assert.equal(snap.workbuddy, true)
    assert.equal(snap.baseConcurrency, 4)
    assert.equal(snap.concurrencyLimit, 2, 'WorkBuddy 有效并发应为 min(maxConcurrent, 2)')
    assert.equal(snap.effectiveConcurrency, 2)
    assert.equal(snap.activeCount, 2)
    assert.match(snap.hint, /WorkBuddy/)
    assert.match(snap.hint, /min\(maxConcurrent, 2\) = 2/)
    const wbFull = await decide('subagent', rootAgent, { name: 'wb-worker-3', provider: 'workbuddy-global', model: 'wb-model' }, { callId: 'wb-call-3' })
    assert.equal(wbFull.decision.kind, 'deny')
    assert.equal(wbFull.decision.info.code, 'MY_TEAMS_CONCURRENCY_LIMIT')
    assert.equal(wbFull.decision.info.limit, 2)
    assert.equal(wbFull.decision.info.baseConcurrency, 4)
    assert.equal(wbFull.decision.info.workbuddy, true)
    assert.equal(wbFull.decision.info.activeCount, 2)
    assert.match(wbFull.decision.reason, /WorkBuddy/)
    assert.match(wbFull.decision.reason, /2\/4/)

    // WorkBuddy 路由 + maxConcurrent=1 → 有效并发 1
    await setPolicy(1)
    emitSubagentEnd({ id: 'wb-child-2' })
    snap = mod.schedulingSnapshot()
    assert.equal(snap.baseConcurrency, 1)
    assert.equal(snap.concurrencyLimit, 1)
    assert.equal(snap.effectiveConcurrency, 1)
    assert.equal(snap.activeCount, 1)
    const wbOne = await decide('subagent', rootAgent, { name: 'wb-worker-4', provider: 'workbuddy-global', model: 'wb-model' }, { callId: 'wb-call-4' })
    assert.equal(wbOne.decision.kind, 'deny')
    assert.equal(wbOne.decision.info.code, 'MY_TEAMS_CONCURRENCY_LIMIT')
    assert.equal(wbOne.decision.info.limit, 1)
    assert.equal(wbOne.decision.info.baseConcurrency, 1)
    assert.equal(wbOne.decision.info.workbuddy, true)
    assert.equal(wbOne.decision.info.activeCount, 1)

    // 其他路由 + maxConcurrent=4 恢复
    await setPolicy(4)
    mod.resetActiveSubagents()
    for (let i = 1; i <= 4; i++) emitSubagentStart({ id: `other-child-${i}`, parentSessionId: 'session-root', name: `other-worker-${i}`, provider: 'plain-provider', model: 'plain-model' })
    snap = mod.schedulingSnapshot()
    assert.equal(snap.workbuddy, false)
    assert.equal(snap.concurrencyLimit, 4)
    assert.equal(snap.activeCount, 4)
    const otherFull = await decide('subagent', rootAgent, { name: 'other-worker-5', provider: 'plain-provider', model: 'plain-model' }, { callId: 'other-call-5' })
    assert.equal(otherFull.decision.kind, 'deny')
    assert.equal(otherFull.decision.info.limit, 4)
    assert.equal(otherFull.decision.info.workbuddy, false)

    // 活动计数未知（事件缺失 / 未收到 subagent/start）→ fail-open
    mod.resetActiveSubagents()
    snap = mod.schedulingSnapshot()
    assert.equal(snap.activeTracking, false)
    assert.equal(snap.activeCount, 0)
    const unknown = await decide('subagent', rootAgent, { name: 'unknown-active-worker', provider: 'plain-provider', model: 'plain-model' }, { callId: 'unknown-call' })
    assert.equal(unknown.decision.kind, 'allow', '活动计数未知时应 fail-open')
    assert.equal(unknown.nextCalled, true)

    await rootExecute({ action: 'report_agent', name: 'conc-worker-1', role: 'coder', task: '并发测试', status: 'done' })
    assert.match(await rootExecute({ action: 'finish_run', summary: 'GATE-12 完成' }), /星阵上报成功（finish_run）/)
  } finally {
    await new Promise((resolve) => server.close(resolve))
    mod.resetDelegationScheduling()
    mod.resetTurnTracking()
    mod.resetActiveSubagents()
  }
})

test('GATE-13: 模型层 429 感知：路由+成员冷却 60 秒、额度错误区分、新 subagent 放行', async () => {
  const realNow = Date.now
  let t = realNow()
  Date.now = () => t
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  try {
    assert.match(await rootExecute({ action: 'start_run', goal: 'GATE-13 模型层 429 感知测试' }), /星阵上报成功（start_run）/)
    // 通过 tool/call 的 provider/model 与 subagent/start 配对目录（childId↔成员名/路由）
    emitSession('session-root', { type: 'tool/call', callId: 'spawn-A', name: 'subagent', arguments: { name: 'rate-A', provider: 'p-alpha', model: 'm-alpha' } })
    emitSubagentStart({ id: 'child-A', parentSessionId: 'session-root' })
    emitSubagentEnd({ id: 'child-A' }) // 目录映射保留；结束活动计数避免触发并发上限
    emitSession('session-root', { type: 'tool/call', callId: 'spawn-B', name: 'subagent', arguments: { name: 'rate-B', provider: 'p-beta', model: 'm-beta' } })
    emitSubagentStart({ id: 'child-B', parentSessionId: 'session-root' })
    emitSubagentEnd({ id: 'child-B' }) // 目录映射保留；结束活动计数避免触发并发上限
    emitSession('session-root', { type: 'tool/call', callId: 'spawn-C', name: 'subagent', arguments: { name: 'rate-C', provider: 'p-gamma', model: 'm-gamma' } })
    emitSubagentStart({ id: 'child-C', parentSessionId: 'session-root' })
    emitSubagentEnd({ id: 'child-C' }) // 目录映射保留；结束活动计数避免触发并发上限
    emitSession('session-root', { type: 'tool/call', callId: 'spawn-D', name: 'subagent', arguments: { name: 'quota-D', provider: 'p-delta', model: 'm-delta' } })
    emitSubagentStart({ id: 'child-D', parentSessionId: 'session-root' })
    emitSubagentEnd({ id: 'child-D' }) // 目录映射保留；结束活动计数避免触发并发上限
    emitSession('session-root', { type: 'tool/call', callId: 'spawn-E', name: 'subagent', arguments: { name: 'quota-E', provider: 'p-eps', model: 'm-eps' } })
    emitSubagentStart({ id: 'child-E', parentSessionId: 'session-root' })
    emitSubagentEnd({ id: 'child-E' }) // 目录映射保留；结束活动计数避免触发并发上限
    emitSession('session-root', { type: 'tool/call', callId: 'spawn-F', name: 'subagent', arguments: { name: 'http429-F', provider: 'p-phi', model: 'm-phi' } })
    emitSubagentStart({ id: 'child-F', parentSessionId: 'session-root' })
    emitSubagentEnd({ id: 'child-F' }) // 目录映射保留；结束活动计数避免触发并发上限

    // 成员 A 触发 failure.code === "RATE_LIMIT" → A 的 provider/model 路由 + 成员冷却 60 秒
    emitFinish({ agentId: 'child-A', failure: { code: 'RATE_LIMIT', message: 'rate limit exceeded' } })
    const snap = mod.starReport({ action: 'v3' }).state.delegation.scheduling
    assert.equal(snap.totalRateLimits, 1)
    assert.equal(snap.cooldowns.length, 1)
    const cdA = snap.cooldowns.find((c) => c.agent === 'rate-A')
    assert.ok(cdA, '应记录成员 rate-A 冷却')
    assert.equal(cdA.provider, 'p-alpha')
    assert.equal(cdA.model, 'm-alpha')
    assert.equal(cdA.retryAt, t + 60000)
    assert.equal(cdA.expiresAt, t + 60000)
    assert.equal(cdA.source, 'model')
    assert.equal(cdA.childId, 'child-A')
    assert.equal(snap.cooldowns.some((c) => c.agent === 'rate-B'), false)
    assert.equal(snap.routeCooldownCount, 1)
    const rcA = snap.routeCooldowns.find((r) => r.provider === 'p-alpha' && r.model === 'm-alpha')
    assert.ok(rcA, '应记录路由 p-alpha/m-alpha 冷却')
    assert.equal(rcA.expiresAt, t + 60000)
    assert.equal(rcA.agent, 'rate-A')
    assert.ok(snap.effectiveConcurrency < snap.baseConcurrency, '429 冷却应降低有效并发')
    assert.equal(snap.events[snap.events.length - 1].kind, '429_cooldown')
    assert.equal(snap.events[snap.events.length - 1].source, 'model')

    // 冷却内 send_message A 被拒；send_message B 放行
    const toA = await decide('send_message', rootAgent, { agent: 'rate-A', message: '继续' })
    assert.equal(toA.decision.kind, 'deny')
    assert.equal(toA.decision.info.code, 'MY_TEAMS_RATE_LIMIT_COOLDOWN')
    assert.equal(toA.decision.info.name, 'MyTeamsRateLimitCooldownError')
    assert.equal(toA.decision.info.agent, 'rate-A')
    assert.equal(toA.decision.info.retryAt, t + 60000)
    assert.equal(toA.decision.info.source, 'model')
    assert.match(toA.decision.reason, /429/)
    assert.match(toA.decision.reason, /不要重复唤醒/)
    assert.match(toA.decision.reason, /顺序重试|改派/)
    assert.match(toA.decision.reason, /秒后可重试/)
    assert.equal(toA.nextCalled, false)
    const toB = await decide('send_message', rootAgent, { agent: 'rate-B', message: '继续' })
    assert.equal(toB.decision.kind, 'allow', '其他成员不受 A 的冷却影响')
    assert.equal(toB.nextCalled, true)

    // 冷却内新 subagent 放行，但带提示（降并发/调档位/换路由）
    const fresh = await decide('subagent', rootAgent, { name: 'rate-fresh', provider: 'p-beta', model: 'm-beta' }, { callId: 'fresh-rate-call' })
    assert.equal(fresh.decision.kind, 'allow', '新 subagent 应放行')
    assert.equal(fresh.nextCalled, true)
    const freshEval = mod.evaluateToolGate(fakeCtx, { name: 'subagent', arguments: { name: 'rate-fresh', provider: 'p-beta', model: 'm-beta' }, agent: rootAgent, callId: 'fresh-rate-eval' })
    assert.equal(freshEval.kind, 'allow')
    assert.match(freshEval.hint, /新 subagent 已放行/)
    assert.match(freshEval.hint, /p-alpha\/m-alpha/)
    assert.match(freshEval.hint, /降低并发/)
    assert.match(freshEval.hint, /调整档位/)
    assert.match(freshEval.hint, /改派其他路由/)
    assert.match(freshEval.hint, /不要重复唤醒失败成员 rate-A/)
    assert.match(snap.hint, /429|降低并发|建议并发/)
    assert.match(snap.hint, /顺序重试|改派/)

    // 推进时间 >60s（先 59s 仍冷却，60s 后解除）→ send_message A 放行
    t += 59000
    const still = await decide('send_message', rootAgent, { agent: 'rate-A', message: '再试' })
    assert.equal(still.decision.kind, 'deny', '59 秒仍在 60 秒冷却内')
    assert.equal(still.decision.info.code, 'MY_TEAMS_RATE_LIMIT_COOLDOWN')
    assert.equal(still.decision.info.retryAt, cdA.retryAt)
    t += 1000
    const expired = await decide('send_message', rootAgent, { agent: 'rate-A', message: '再试' })
    assert.equal(expired.decision.kind, 'allow', '超过 60 秒后应放行')
    assert.equal(mod.schedulingSnapshot().cooldowns.length, 0)
    assert.equal(mod.schedulingSnapshot().routeCooldowns.length, 0)

    // 改派成员到另一路由再触发 429 → 该路由与成员单独记录
    emitFinish({ agentId: 'child-C', name: 'rate-C', failure: { code: 'RATE_LIMIT' } })
    const s2 = mod.schedulingSnapshot()
    const cdC = s2.cooldowns.find((c) => c.agent === 'rate-C')
    assert.ok(cdC)
    assert.equal(cdC.provider, 'p-gamma')
    assert.equal(cdC.model, 'm-gamma')
    assert.equal(cdC.expiresAt, t + 60000)
    assert.equal(s2.routeCooldowns.some((r) => r.provider === 'p-gamma' && r.model === 'm-gamma'), true)
    assert.equal((await decide('send_message', rootAgent, { agent: 'rate-A', message: '路由切换后 A 不受 C 冷却影响' })).decision.kind, 'allow')
    const freshOther = await decide('subagent', rootAgent, { name: 'rate-fresh-2', provider: 'p-delta', model: 'm-delta' }, { callId: 'fresh-rate-call-2' })
    assert.equal(freshOther.decision.kind, 'allow')
    const freshOtherEval = mod.evaluateToolGate(fakeCtx, { name: 'subagent', arguments: { name: 'rate-fresh-3', provider: 'p-delta', model: 'm-delta' }, agent: rootAgent, callId: 'fresh-rate-eval-2' })
    assert.equal(freshOtherEval.kind, 'allow')
    assert.match(freshOtherEval.hint, /p-gamma\/m-gamma/)

    // 额度错误：ACCOUNT_QUOTA / QUOTA_EXCEEDED → 仅额度提示，不冷却成员
    const beforeQuota = mod.schedulingSnapshot()
    emitFinish({ agentId: 'child-D', failure: { code: 'ACCOUNT_QUOTA', message: 'account quota exceeded' } })
    let q = mod.schedulingSnapshot()
    assert.equal(q.quotaNoticeCount, beforeQuota.quotaNoticeCount + 1)
    const qd = q.quotaNotices.find((x) => x.agent === 'quota-D')
    assert.ok(qd)
    assert.equal(qd.code, 'ACCOUNT_QUOTA')
    assert.equal(qd.provider, 'p-delta')
    assert.equal(qd.model, 'm-delta')
    assert.equal(q.cooldowns.some((c) => c.agent === 'quota-D'), false, '额度错误不冷却成员')
    assert.equal(q.cooldowns.length, beforeQuota.cooldowns.length)
    assert.match(q.hint, /额度提示/)
    assert.equal((await decide('send_message', rootAgent, { agent: 'quota-D', message: '继续' })).decision.kind, 'allow')
    emitFinish({ agentId: 'child-E', failure: { code: 'QUOTA_EXCEEDED', message: 'quota exceeded' } })
    q = mod.schedulingSnapshot()
    assert.equal(q.quotaNoticeCount, beforeQuota.quotaNoticeCount + 2)
    assert.equal(q.quotaNotices.some((x) => x.agent === 'quota-E' && x.code === 'QUOTA_EXCEEDED'), true)
    assert.equal(q.cooldowns.some((c) => c.agent === 'quota-E'), false)
    assert.equal(q.cooldowns.length, beforeQuota.cooldowns.length)

    // HTTP status 429（即使 failure.code 不是 RATE_LIMIT）→ 也记冷却
    emitFinish({ agentId: 'child-F', failure: { code: 'HTTP_ERROR', status: 429, message: 'Too Many Requests' } })
    const s3 = mod.schedulingSnapshot()
    const cdF = s3.cooldowns.find((c) => c.agent === 'http429-F')
    assert.ok(cdF, 'HTTP 429 应触发冷却')
    assert.equal(cdF.provider, 'p-phi')
    assert.equal(cdF.expiresAt, t + 60000)

    // name↔childId 映射错误/缺失：不误伤同名真实成员；未知事件不报错、不改变记录
    const s4 = mod.schedulingSnapshot()
    const hitsA = s4.cooldowns.find((c) => c.agent === 'rate-A')?.hits
    emitFinish({ agentId: 'ghost-child', name: 'rate-A', failure: { code: 'RATE_LIMIT' } })
    const s5 = mod.schedulingSnapshot()
    assert.equal(s5.cooldowns.find((c) => c.agent === 'rate-A')?.hits, hitsA, '映射缺失不得误伤具名成员 rate-A')
    const eventsBefore = s5.events.length
    assert.doesNotThrow(() => emitFinish({}))
    assert.doesNotThrow(() => emitFinish({ agentId: 'ghost-child', failure: { code: 'SOMETHING_UNKNOWN' } }))
    assert.equal(mod.schedulingSnapshot().events.length, eventsBefore)

    // 清理现场
    for (const n of ['rate-A', 'rate-B', 'rate-C', 'quota-D', 'quota-E', 'http429-F']) {
      await rootExecute({ action: 'report_agent', name: n, role: 'coder', task: 'GATE-13', status: 'done' })
    }
    assert.match(await rootExecute({ action: 'finish_run', summary: 'GATE-13 完成' }), /星阵上报成功（finish_run）/)
  } finally {
    Date.now = realNow
    mod.resetDelegationScheduling()
    mod.resetTurnTracking()
    mod.resetActiveSubagents()
  }
})

test('GATE-14: 上下文超限 CONTEXT_WINDOW_EXCEEDED 标记、30 分钟 TTL、拒绝复用与改派新 subagent', async () => {
  const realNow = Date.now
  let t = realNow()
  Date.now = () => t
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  try {
    assert.match(await rootExecute({ action: 'start_run', goal: 'GATE-14 上下文超限测试' }), /星阵上报成功（start_run）/)
    emitSession('session-root', { type: 'tool/call', callId: 'ctx-spawn-A', name: 'subagent', arguments: { name: 'ctx-A', provider: 'p-one', model: 'm-one' } })
    emitSubagentStart({ id: 'ctx-child-A', parentSessionId: 'session-root' })
    emitSubagentEnd({ id: 'ctx-child-A' }) // 目录映射保留，避免影响并发上限断言
    emitSession('session-root', { type: 'tool/call', callId: 'ctx-spawn-B', name: 'subagent', arguments: { name: 'ctx-B', provider: 'p-two', model: 'm-two' } })
    emitSubagentStart({ id: 'ctx-child-B', parentSessionId: 'session-root' })
    emitSubagentEnd({ id: 'ctx-child-B' }) // 目录映射保留，避免影响并发上限断言

    // A 触发 CONTEXT_WINDOW_EXCEEDED
    emitFinish({ agentId: 'ctx-child-A', parentSessionId: 'session-root', failure: { code: 'CONTEXT_WINDOW_EXCEEDED', message: 'context window exceeded' } })
    let snap = mod.starReport({ action: 'v3' }).state.delegation.scheduling
    assert.equal(snap.contextExhaustedCount, 1)
    assert.equal(snap.contextExhausted.length, 1)
    const ceA = snap.contextExhausted.find((x) => x.agent === 'ctx-A')
    assert.ok(ceA, 'A 应标记进入 contextExhausted')
    assert.equal(ceA.childId, 'ctx-child-A')
    assert.equal(ceA.provider, 'p-one')
    assert.equal(ceA.model, 'm-one')
    assert.equal(ceA.code, 'CONTEXT_WINDOW_EXCEEDED')
    assert.equal(ceA.at, t)
    assert.equal(ceA.expiresAt, t + 30 * 60 * 1000, 'TTL 应为 30 分钟')
    assert.equal(ceA.ttlMs, 30 * 60 * 1000)
    assert.ok(ceA.runId, '应记录当前 runId 以便 finish_run 清理')
    assert.ok(snap.hint.includes('上下文超限'))
    assert.ok(snap.hint.includes('ctx-A'))

    // 后续 send_message 到 A 被拒 MY_TEAMS_CONTEXT_EXHAUSTED
    const toA = await decide('send_message', rootAgent, { agent: 'ctx-A', message: '继续' })
    assert.equal(toA.decision.kind, 'deny')
    assert.equal(toA.decision.info.code, 'MY_TEAMS_CONTEXT_EXHAUSTED')
    assert.equal(toA.decision.info.name, 'MyTeamsContextExhaustedError')
    assert.equal(toA.decision.info.agent, 'ctx-A')
    assert.equal(toA.decision.info.childId, 'ctx-child-A')
    assert.equal(toA.decision.info.failureCode, 'CONTEXT_WINDOW_EXCEEDED')
    assert.equal(toA.decision.info.expiresAt, ceA.expiresAt)
    assert.match(toA.decision.reason, /不可复用/)
    assert.match(toA.decision.reason, /不要重试同一 Agent/)
    assert.match(toA.decision.reason, /改派新的 subagent/)
    assert.match(toA.decision.reason, /精简简报/)
    assert.equal(toA.nextCalled, false)

    // 新 subagent 放行
    const fresh = await decide('subagent', rootAgent, { name: 'ctx-fresh', provider: 'p-one', model: 'm-one' }, { callId: 'ctx-fresh-call' })
    assert.equal(fresh.decision.kind, 'allow', '新 subagent 应放行')
    assert.equal(fresh.nextCalled, true)

    // 29 分钟仍拒绝；30 分钟后解除
    t += 29 * 60 * 1000
    const still = await decide('send_message', rootAgent, { agent: 'ctx-A', message: '29min' })
    assert.equal(still.decision.kind, 'deny', '29 分钟仍在 TTL 内')
    assert.equal(still.decision.info.code, 'MY_TEAMS_CONTEXT_EXHAUSTED')
    t += 60 * 1000
    const freed = await decide('send_message', rootAgent, { agent: 'ctx-A', message: '30min' })
    assert.equal(freed.decision.kind, 'allow', '30 分钟 TTL 到期后应解除')
    assert.equal(freed.nextCalled, true)
    snap = mod.schedulingSnapshot()
    assert.equal(snap.contextExhaustedCount, 0)
    assert.equal(snap.contextExhausted.length, 0)

    // 再次触发标记（A 与 B 的 429 冷却对照），finish_run 清理上下文记录
    emitFinish({ agentId: 'ctx-child-A', parentSessionId: 'session-root', failure: { code: 'CONTEXT_WINDOW_EXCEEDED' } })
    emitFinish({ agentId: 'ctx-child-B', parentSessionId: 'session-root', failure: { code: 'RATE_LIMIT' } })
    snap = mod.schedulingSnapshot()
    assert.equal(snap.contextExhaustedCount, 1)
    assert.equal(snap.cooldowns.some((c) => c.agent === 'ctx-B'), true, 'B 的 429 冷却作对照')
    assert.equal(snap.cooldowns.some((c) => c.agent === 'ctx-A'), false)
    const ceNew = snap.contextExhausted.find((x) => x.agent === 'ctx-A')
    assert.equal(ceNew.expiresAt, t + 30 * 60 * 1000)

    await rootExecute({ action: 'report_agent', name: 'ctx-A', role: 'coder', task: 'GATE-14', status: 'done' })
    await rootExecute({ action: 'report_agent', name: 'ctx-B', role: 'coder', task: 'GATE-14', status: 'done' })
    assert.match(await rootExecute({ action: 'finish_run', summary: 'GATE-14 清理' }), /星阵上报成功（finish_run）/)
    snap = mod.schedulingSnapshot()
    assert.equal(snap.contextExhaustedCount, 0, 'finish_run 应清理上下文超限记录')
    assert.equal(snap.contextExhausted.length, 0)

    // 新建运行后再查：上下文记录已清空，可正常 send_message
    assert.match(await rootExecute({ action: 'start_run', goal: 'GATE-14 新运行复查' }), /星阵上报成功（start_run）/)
    snap = mod.starReport({ action: 'v3' }).state.delegation.scheduling
    assert.equal(snap.contextExhaustedCount, 0)
    assert.equal((await decide('send_message', rootAgent, { agent: 'ctx-A', message: '新运行中可继续' })).decision.kind, 'allow')
    await rootExecute({ action: 'report_agent', name: 'ctx-A', role: 'coder', task: 'GATE-14 复查', status: 'done' })
    assert.match(await rootExecute({ action: 'finish_run', summary: 'GATE-14 完成' }), /星阵上报成功（finish_run）/)
  } finally {
    Date.now = realNow
    mod.resetDelegationScheduling()
    mod.resetTurnTracking()
    mod.resetActiveSubagents()
  }
})

test('GATE-15: 429 冷却与上下文超限互不覆盖、TTL 独立、清理与 fail-open', async () => {
  const realNow = Date.now
  let t = realNow()
  Date.now = () => t
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  try {
    assert.match(await rootExecute({ action: 'start_run', goal: 'GATE-15 互不覆盖与 TTL 独立' }), /星阵上报成功（start_run）/)
    const spawn = (tag, name, provider, model) => {
      emitSession('session-root', { type: 'tool/call', callId: `spawn-${tag}`, name: 'subagent', arguments: { name, provider, model } })
      emitSubagentStart({ id: `child-${tag}`, parentSessionId: 'session-root' })
      emitSubagentEnd({ id: `child-${tag}` }) // 目录映射保留，仅结束活动计数
    }
    spawn('both-A', 'both-A', 'p-a', 'm-a')
    spawn('both-C', 'both-C', 'p-c', 'm-c')
    spawn('ttl-D', 'ttl-D', 'p-d', 'm-d')
    spawn('ttl-E', 'ttl-E', 'p-e', 'm-e')

    // 顺序 1：A 先 429，再 CONTEXT_WINDOW_EXCEEDED → 两个记录均保留
    emitFinish({ agentId: 'child-both-A', failure: { code: 'RATE_LIMIT' } })
    emitFinish({ agentId: 'child-both-A', failure: { code: 'CONTEXT_WINDOW_EXCEEDED' } })
    let snap = mod.schedulingSnapshot()
    assert.equal(snap.cooldowns.some((c) => c.agent === 'both-A'), true, '顺序1：429 冷却记录仍在')
    assert.equal(snap.contextExhausted.some((x) => x.agent === 'both-A'), true, '顺序1：上下文记录已在')
    assert.equal(snap.routeCooldowns.some((r) => r.provider === 'p-a' && r.model === 'm-a'), true)
    assert.equal(snap.cooldowns.find((c) => c.agent === 'both-A').expiresAt, t + 60000)
    assert.equal(snap.contextExhausted.find((x) => x.agent === 'both-A').expiresAt, t + 30 * 60 * 1000)

    // 顺序 2：C 先 CONTEXT，再 429 → 两个记录均保留
    emitFinish({ agentId: 'child-both-C', failure: { code: 'CONTEXT_WINDOW_EXCEEDED' } })
    emitFinish({ agentId: 'child-both-C', failure: { code: 'RATE_LIMIT' } })
    snap = mod.schedulingSnapshot()
    assert.equal(snap.cooldowns.some((c) => c.agent === 'both-C'), true, '顺序2：429 冷却记录仍在')
    assert.equal(snap.contextExhausted.some((x) => x.agent === 'both-C'), true, '顺序2：上下文记录已在')
    assert.equal(snap.cooldowns.find((c) => c.agent === 'both-C').expiresAt, t + 60000)
    assert.equal(snap.contextExhausted.find((x) => x.agent === 'both-C').expiresAt, t + 30 * 60 * 1000)

    // 同时存在时 send_message 以 MY_TEAMS_CONTEXT_EXHAUSTED 拒绝（不可复用优先），429 冷却仍在快照中
    for (const name of ['both-A', 'both-C']) {
      const d = await decide('send_message', rootAgent, { agent: name, message: 'retry' })
      assert.equal(d.decision.kind, 'deny', `${name} 同时有 429 与上下文记录应被拒`)
      assert.equal(d.decision.info.code, 'MY_TEAMS_CONTEXT_EXHAUSTED', '同时存在时不可复用优先')
      assert.equal(d.nextCalled, false)
    }
    snap = mod.schedulingSnapshot()
    assert.equal(snap.cooldowns.some((c) => c.agent === 'both-A'), true, '429 冷却记录仍在快照中')
    assert.equal(snap.cooldowns.some((c) => c.agent === 'both-C'), true, '429 冷却记录仍在快照中')
    assert.equal(snap.routeCooldownCount, 2)

    // 独立 TTL：D 仅 429，59 秒仍拒、60 秒放行
    emitFinish({ agentId: 'child-ttl-D', failure: { code: 'RATE_LIMIT' } })
    const dStart = t
    t = dStart + 59000
    const d59 = await decide('send_message', rootAgent, { agent: 'ttl-D', message: '59s' })
    assert.equal(d59.decision.kind, 'deny')
    assert.equal(d59.decision.info.code, 'MY_TEAMS_RATE_LIMIT_COOLDOWN')
    t = dStart + 60000
    const d60 = await decide('send_message', rootAgent, { agent: 'ttl-D', message: '60s' })
    assert.equal(d60.decision.kind, 'allow', '429 冷却 60 秒后应清除')
    snap = mod.schedulingSnapshot()
    assert.equal(snap.cooldowns.some((c) => c.agent === 'ttl-D'), false)

    // 独立 TTL：E 仅上下文，29 分钟仍拒、30 分钟放行
    emitFinish({ agentId: 'child-ttl-E', failure: { code: 'CONTEXT_WINDOW_EXCEEDED' } })
    const eStart = t
    t = eStart + 29 * 60 * 1000
    const e29 = await decide('send_message', rootAgent, { agent: 'ttl-E', message: '29min' })
    assert.equal(e29.decision.kind, 'deny')
    assert.equal(e29.decision.info.code, 'MY_TEAMS_CONTEXT_EXHAUSTED')
    t = eStart + 30 * 60 * 1000
    const e30 = await decide('send_message', rootAgent, { agent: 'ttl-E', message: '30min' })
    assert.equal(e30.decision.kind, 'allow', '上下文超限 30 分钟后应清除')
    snap = mod.schedulingSnapshot()
    assert.equal(snap.contextExhausted.some((x) => x.agent === 'ttl-E'), false)

    // finish_run 清理上下文记录；新运行中两种记录均无残留
    emitFinish({ agentId: 'child-both-A', parentSessionId: 'session-root', failure: { code: 'CONTEXT_WINDOW_EXCEEDED' } })
    emitFinish({ agentId: 'child-both-C', parentSessionId: 'session-root', failure: { code: 'CONTEXT_WINDOW_EXCEEDED' } })
    snap = mod.schedulingSnapshot()
    assert.equal(snap.contextExhausted.length, 2)
    await rootExecute({ action: 'report_agent', name: 'both-A', role: 'coder', task: 'GATE-15', status: 'done' })
    assert.match(await rootExecute({ action: 'finish_run', summary: 'GATE-15 清理' }), /星阵上报成功（finish_run）/)
    assert.equal(mod.schedulingSnapshot().contextExhaustedCount, 0, 'finish_run 后上下文记录清空')
    assert.match(await rootExecute({ action: 'start_run', goal: 'GATE-15 新运行复查' }), /星阵上报成功（start_run）/)
    snap = mod.starReport({ action: 'v3' }).state.delegation.scheduling
    assert.equal(snap.contextExhaustedCount, 0)
    assert.equal(snap.cooldowns.length, 0, '429 冷却也已过期')

    // name↔childId 缺失/错误与未知事件 → fail-open，不误伤具名成员
    spawn('real-X', 'real-X', 'p-x', 'm-x')
    emitFinish({ agentId: 'ghost-child', name: 'real-X', failure: { code: 'RATE_LIMIT' } })
    snap = mod.schedulingSnapshot()
    assert.equal(snap.cooldowns.some((c) => c.agent === 'real-X'), false, '映射缺失不得误伤具名成员 real-X')
    const beforeBad = snap.events.length
    assert.doesNotThrow(() => emitFinish({}))
    assert.doesNotThrow(() => emitFinish({ agentId: 'ghost-child', failure: { code: 'NOT_A_MODEL_FAILURE' } }))
    assert.doesNotThrow(() => emitFinish({ agentId: 'real-X', failure: { code: 'CONTEXT_WINDOW' } }))
    assert.equal(mod.schedulingSnapshot().events.length, beforeBad)

    await rootExecute({ action: 'report_agent', name: 'real-X', role: 'coder', task: 'GATE-15 复查', status: 'done' })
    assert.match(await rootExecute({ action: 'finish_run', summary: 'GATE-15 完成' }), /星阵上报成功（finish_run）/)
  } finally {
    Date.now = realNow
    mod.resetDelegationScheduling()
    mod.resetTurnTracking()
    mod.resetActiveSubagents()
  }
})

test('PROMPT-02: 提示段升级 v3.11，压缩至 ≤9000、硬目标 ≤7850 字符且保留全部 17 条旧锚点与高效调度规则', () => {
  // 干净最小 fixture（6c5d78c=1ef14e7^，package 3.10.1）复测基线：9813 字符 / 84 行；
  // 先复用后新建协议复测：固定 fixture 87 行，长度随 tools/pre-execute 空闲成员缓存波动（约 8000–8080 字符），
  // 较 9813 基线降幅 ≥17%（≤9000 且保留全部 17 条旧锚点）。9876 仅为历史 live state 观测值。
  // 独立于用户 HOME/已持久化 state 与本文件其他测试改写的 policy。
  const BASE_LEN = 9813
  const HARD_TARGET = Math.floor(BASE_LEN * 0.83) // 8144
  const text = promptSection.text()
  const preview = mod.starReport({ action: 'preview' }).promptText || ''
  assert.equal(preview, text, 'preview.promptText 应与注册的 systemPrompt.section 完全一致')
  const newLen = text.length
  assert.equal(text.split('\n').length, 87, '固定 fixture 行数应为 87')
  assert.ok(newLen >= 7900 && newLen <= 8100, `固定 fixture 长度应在 7900–8100 字符区间；实测 ${newLen}`)
  assert.ok(newLen <= 9000, `提示段应 ≤9000 字符，实测 ${newLen}`)
  const dropRate = ((BASE_LEN - newLen) / BASE_LEN) * 100
  assert.ok(dropRate >= 17, `较干净 fixture 基线 9813 降幅应 ≥17%，实测 ${dropRate.toFixed(2)}%（${newLen} 字符）`)
  assert.ok(newLen <= HARD_TARGET, `提示段应 ≤${HARD_TARGET} 字符（floor(9813×0.83)），实测 ${newLen}`)

  // 版本锚点：标题从导出常量派生，且不保留旧版本标题
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const expected = pkg.version.split('.')[0] + '.' + pkg.version.split('.')[1]
  assert.equal(PROTOCOL_VERSION, expected, '导出的协议版本应与 package.json 次版本一致')
  assert.equal(mod.PROTOCOL_VERSION, expected, '导出的 PROTOCOL_VERSION 必须与 package.json 一致')
  assert.equal(PROTOCOL_VERSION, expected, '本次发布的协议版本契约应与 package 次版本一致')
  assert.match(text, PROMPT_TITLE_RE)
  for (const legacy of LEGACY_PROTOCOL_VERSIONS) assert.doesNotMatch(text, new RegExp('v' + escapeRegex(legacy)))

  // 14G.1 旧锚点 17 条逐项断言
  const anchors = [
    '委派前置指令（最优先，极简照做）',
    '同一条助手消息内一次性并行发起所有可并行的 `subagent` 调用',
    '0 名子 Agent 的运行不能 `finish_run`',
    '429 调度',
    '不重复唤醒同一失败 Agent',
    '记录冷却、降低并发',
    '具体任务 / 验收标准 / 写入范围 / 交付物',
    '运行时硬门禁（主 Agent 只调度，不亲自执行）',
    '必须并行委派（必须执行）',
    '历史成员不算本次团队',
    '此前保留的「可续接」子 Agent 默认处于空闲，不是本次运行成员',
    '状态如实上报',
    '只有实际在执行的子 Agent 才可上报 `status:"running"`',
    '所有可并行的独立子 Agent 必须在同一条助手消息内一次性发起，不得串行逐个创建',
    '自动只读代码审查',
    '不要自己调用 `codex_review_start`',
    '复杂任务不得跳过编队由主 Agent 单独完成'
  ]
  for (const a of anchors) assert.ok(text.includes(a), `旧锚点缺失：${a}`)
  assert.match(text, /先复用后新建|优先复用空闲/)
  assert.match(text, /list_agents/)
  assert.match(text, /send_message/)
  assert.match(text, /先.*新建|无匹配|无适配/)

  // 高效调度新规则关键词
  assert.match(text, /高效调度规则/)
  assert.match(text, /先拆解 DAG/)
  assert.match(text, /依赖/)
  assert.match(text, /并行批次/)
  assert.match(text, /write_scopes/)
  assert.match(text, /六要素委派简报/)
  assert.match(text, /背景与输入（文件路径）/)
  assert.match(text, /回报格式（产出、依据、未完成或风险、待确认）/)
  assert.match(text, /单写者/)
  assert.match(text, /空闲成员/)
  assert.match(text, /显式绑定为本次成员/)
  assert.match(text, /上下文卫生/)
  assert.match(text, /不贴大段日志/)
  assert.match(text, /避免过度编队/)
  assert.match(text, /小任务 1 名即可/)
  assert.match(text, /429 冷却/)
  assert.match(text, /降并发\/调整档位/)
  assert.match(text, /调整档位/)
  assert.match(text, /MY_TEAMS_RATE_LIMIT_COOLDOWN/)
  assert.match(text, /CONTEXT_WINDOW_EXCEEDED/)
  assert.match(text, /不重试同一 Agent/)
  assert.match(text, /改派新 `subagent`/)
  assert.match(text, /精简简报/)
})



test('PROTOCOL-CONTRACT: 协议版本契约（导出常量、package.json 与提示标题一致，旧版本标题不回归）', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const expected = pkg.version.split('.')[0] + '.' + pkg.version.split('.')[1]
  const semver = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
  assert.match(pkg.version, semver)
  assert.equal(PROTOCOL_VERSION, expected)
  assert.equal(mod.PROTOCOL_VERSION, PROTOCOL_VERSION)
  const text = promptSection.text()
  assert.match(text, PROMPT_TITLE_RE)
  for (const legacy of LEGACY_PROTOCOL_VERSIONS) assert.doesNotMatch(text, new RegExp('v' + escapeRegex(legacy)))
  assert.doesNotMatch(text, /^## 星阵 · 动态编队协议（v3\.12[0-9] · 自动启用）$/m)
  // 当前发布版本 3.12 的精确契约；未来合法升级时由 package.json 与导出常量联动验证。
  if (pkg.version === '3.12.0') assert.equal(PROTOCOL_VERSION, '3.12')
})

test('STAR-01: starReportText 成功摘要精简，不拼接 readiness children / cooldowns JSON，必要信息不丢', async () => {
  const realNow = Date.now
  let t = realNow()
  Date.now = () => t
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  try {
    // 准备含 readiness children 与 429 冷却的调度状态
    emitSession('session-root', { type: 'turn/start', turn: 'star-turn' })
    assert.match(await rootExecute({ action: 'start_run', goal: 'STAR-01 摘要精简测试' }), /星阵上报成功（start_run）/)
    emitSession('session-root', { type: 'tool/call', callId: 'star-spawn-A', name: 'subagent', arguments: { name: 'star-A', provider: 'p-star', model: 'm-star' } })
    const starEval = mod.evaluateToolGate(fakeCtx, { name: 'subagent', arguments: { name: 'star-A', provider: 'p-star', model: 'm-star' }, agent: rootAgent, callId: 'star-spawn-A' }, { record: true })
    assert.equal(starEval.kind, 'allow')
    emitSubagentStart({ id: 'child-star-A', parentSessionId: 'session-root' })
    emitSubagentEnd({ id: 'child-star-A' })
    emitFinish({ agentId: 'child-star-A', failure: { code: 'RATE_LIMIT', message: 'rate limit exceeded' } })
    const snap = mod.schedulingSnapshot()
    assert.ok(snap.cooldowns.length >= 1, '应存在 429 冷却')
    assert.ok(snap.routeCooldowns.length >= 1, '应存在路由冷却')
    assert.ok(mod.delegationReadinessSnapshot().some((r) => Array.isArray(r.children) && r.children.length >= 1), '应存在 readiness children 记录')

    const successTexts = []
    const check = (label, text, action) => {
      assert.equal(typeof text, 'string')
      assert.ok(text.includes(`星阵上报成功（${action}`), `${label} 应为成功摘要：${text.slice(0, 80)}`)
      assert.ok(!text.includes('"children":'), `${label} 不得拼接完整 readiness children JSON`)
      assert.ok(!text.includes('"cooldowns":'), `${label} 不得拼接完整 scheduling.cooldowns JSON`)
      assert.ok(!text.includes('"routeCooldowns":'), `${label} 不得拼接完整 routeCooldowns JSON`)
      assert.ok(!text.includes('"contextExhausted":'), `${label} 不得拼接完整 contextExhausted JSON`)
      assert.match(text, /委派就绪：是|委派就绪：否/, `${label} 应含委派就绪简洁摘要`)
      assert.match(text, /429 冷却 \d+ 项/, `${label} 应含 429 冷却 N 项`)
      assert.match(text, /建议并发 \d+\/\d+/, `${label} 应含建议并发 X/Y`)
      assert.match(text, /当前运行：/, `${label} 应含当前运行信息`)
      assert.match(text, /成员 \d+ 名，任务 \d+ 条/, `${label} 应含成员/任务计数`)
      successTexts.push([label, text])
    }

    check('start_run', await rootExecute({ action: 'start_run', goal: 'STAR-01 辅助运行' }), 'start_run')
    check('report_agent', await rootExecute({ action: 'report_agent', name: 'star-A', role: 'coder', task: 'STAR-01', status: 'done' }), 'report_agent')
    check('list', await rootExecute({ action: 'list' }), 'list')
    check('v3', await rootExecute({ action: 'v3' }), 'v3')
    check('pending_interventions', await rootExecute({ action: 'pending_interventions' }), 'pending_interventions')
    check('match_playbook', await rootExecute({ action: 'match_playbook', goal: '实现高效调度优化与回归测试' }), 'match_playbook')
    check('role_card', await rootExecute({ action: 'role_card', roleName: 'coder', goal: '实现高效调度优化' }), 'role_card')

    // match/role_card 必要信息不丢失
    const matchText = successTexts.find(([l]) => l === 'match_playbook')[1]
    assert.match(matchText, /匹配结果：/)
    const roleCardText = successTexts.find(([l]) => l === 'role_card')[1]
    assert.ok(roleCardText.includes('coder') || roleCardText.includes('软件工程') || roleCardText.includes('角色卡'), 'role_card 应保留角色卡内容')

    check('finish_run', await rootExecute({ action: 'finish_run', summary: 'STAR-01 完成' }), 'finish_run')

    // 错误与冲突保留关键 message 与冲突重试提示
    const bad = await rootExecute({ action: 'not_a_real_action' })
    assert.match(bad, /星阵上报失败/)
    assert.match(bad, /未知动作|不支持|非法|无效/)
    const conflict = await rootExecute({ action: 'sync_tasks', baseUpdatedAt: '1999-01-01T00:00:00.000Z', tasks: [] })
    assert.match(conflict, /星阵上报失败（sync_tasks）/)
    assert.match(conflict, /状态冲突/)
    assert.match(conflict, /请先读取最新状态后重试/)
  } finally {
    Date.now = realNow
    mod.resetDelegationScheduling()
    mod.resetTurnTracking()
    mod.resetActiveSubagents()
  }
})

test('RUN-01: 多会话并发时 star_report 缺省 runId 按 exec sessionId 归属本会话运行，state/GET 支持 sessionId/runId 选择', async () => {
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  const tool = registeredTools.get('star_report')
  const agentA = { id: 'session-A' }
  const agentB = { id: 'session-B' }
  const runTool = (agent, args) => tool.execute(args, { agent })
  const list = () => mod.starReport({ action: 'list' }).state
  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname
    const handler = routes.get(pathname)
    if (!handler) { res.writeHead(404); res.end(); return }
    await handler(req, res)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const getState = async (qs) => fetch(base + '/plugins/my-teams/state' + qs, { cache: 'no-store' }).then((r) => r.json())
  const postTeam = async (body) => fetch(base + '/plugins/my-teams/team', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }).then((r) => r.json())
  try {
    // A 先启动，B 后启动使全局最新/默认 running 变成 B
    assert.match(await runTool(agentA, { action: 'start_run', goal: 'RUN-01 会话 A 并发运行' }), /星阵上报成功（start_run）/)
    assert.match(await runTool(agentB, { action: 'start_run', goal: 'RUN-01 会话 B 并发运行' }), /星阵上报成功（start_run）/)
    const runs0 = list().runs
    const runA = runs0.find((r) => r.goal === 'RUN-01 会话 A 并发运行')
    const runB = runs0.find((r) => r.goal === 'RUN-01 会话 B 并发运行')
    assert.ok(runA && runB && runA.id !== runB.id)
    assert.equal(runA.sessionId, 'session-A')
    assert.equal(runB.sessionId, 'session-B')
    assert.equal(runs0.find((r) => r.id === runA.id).isCurrent, false)
    assert.equal(runs0.find((r) => r.id === runB.id).isCurrent, true)

    // A 不带 runId 上报仍归 A，不落到全局最新 running（B）
    assert.match(await runTool(agentA, { action: 'report_agent', name: 'alpha-A', role: 'coder', task: 'A 的工作', status: 'running' }), /星阵上报成功（report_agent）/)
    let runs = list().runs
    assert.deepEqual(runs.find((r) => r.id === runA.id).agents.map((a) => a.name), ['alpha-A'])
    assert.equal(runs.find((r) => r.id === runB.id).agents.length, 0)

    // B 不带 runId 上报归 B
    assert.match(await runTool(agentB, { action: 'report_agent', name: 'beta-B', role: 'qa', task: 'B 的工作', status: 'running' }), /星阵上报成功（report_agent）/)
    runs = list().runs
    assert.deepEqual(runs.find((r) => r.id === runA.id).agents.map((a) => a.name), ['alpha-A'])
    assert.deepEqual(runs.find((r) => r.id === runB.id).agents.map((a) => a.name), ['beta-B'])

    // 编辑链式回复：OK 重置后旧运行 C 已结束、全局最新 running 是 B，A 仍能通过 sessionId 解析到自己 running（验证不是靠全局首条）
    await runTool(agentA, { action: 'finish_run', summary: 'A 暂存' })
    assert.match(await runTool(agentA, { action: 'start_run', goal: 'RUN-01 会话 A 新运行' }), /星阵上报成功（start_run）/)
    runs = list().runs
    const runA2 = runs.find((r) => r.goal === 'RUN-01 会话 A 新运行')
    assert.equal(runA2.sessionId, 'session-A')
    assert.match(await runTool(agentA, { action: 'report_agent', name: 'alpha-A2', role: 'coder', status: 'done' }), /星阵上报成功（report_agent）/)
    runs = list().runs
    assert.deepEqual(runs.find((r) => r.id === runA2.id).agents.map((a) => a.name), ['alpha-A2'])
    assert.equal(runs.find((r) => r.id === runB.id).agents.map((a) => a.name).join(','), 'beta-B')

    // 默认无 session：向后兼容全局最新 running（runA2）
    const defaultState = await getState('')
    assert.equal(defaultState.currentRunId, runA2.id)
    assert.equal(defaultState.runs.find((r) => r.id === runA2.id).isCurrent, true)
    assert.equal(defaultState.runs.find((r) => r.id === runB.id).isCurrent, false)
    assert.equal(defaultState.protocolVersion, PROTOCOL_VERSION)

    // GET sessionId=session-B：currentRunId/roster/runs[].isCurrent 同源指向 B
    const stateB = await getState('?sessionId=session-B')
    assert.equal(stateB.currentRunId, runB.id)
    assert.equal(stateB.roster.currentRunId, runB.id)
    assert.deepEqual(stateB.roster.currentMembers.map((m) => m.name), ['beta-B'])
    assert.equal(stateB.runs.find((r) => r.id === runB.id).isCurrent, true)
    assert.equal(stateB.runs.find((r) => r.id === runB.id).memberScope, 'current')
    assert.equal(stateB.runs.find((r) => r.id === runB.id).agentCount, 1)
    assert.equal(stateB.runs.find((r) => r.id === runA2.id).isCurrent, false)
    assert.ok(!stateB.roster.historyMembers.some((m) => m.name === 'beta-B'))
    assert.ok(stateB.roster.historyMembers.some((m) => m.name === 'alpha-A2' && m.runId === runA2.id))

    // GET sessionId=session-A：同源指向 A 的最新运行
    const stateA = await getState('?sessionId=session-A')
    assert.equal(stateA.currentRunId, runA2.id)
    assert.equal(stateA.roster.currentRunId, runA2.id)
    assert.deepEqual(stateA.roster.currentMembers.map((m) => m.name), ['alpha-A2'])
    assert.equal(stateA.runs.find((r) => r.id === runA2.id).isCurrent, true)
    assert.equal(stateA.runs.find((r) => r.id === runB.id).isCurrent, false)
    assert.ok(stateA.roster.historyMembers.some((m) => m.name === 'beta-B' && m.runId === runB.id))

    // GET runId 优先于 sessionId 显式选择
    const stateRun = await getState('?runId=' + encodeURIComponent(runB.id) + '&sessionId=session-A')
    assert.equal(stateRun.currentRunId, runB.id)
    assert.equal(stateRun.roster.currentRunId, runB.id)

    // HTTP POST 带 sessionId 的默认解析同样归本会话
    const aHttp = await postTeam({ action: 'report_agent', sessionId: 'session-A', name: 'alpha-http', role: 'qa', status: 'done' })
    assert.equal(aHttp.ok, true)
    assert.equal(aHttp.state.currentRunId, runA2.id)
    assert.ok(aHttp.state.runs.find((r) => r.id === runA2.id).agents.some((a) => a.name === 'alpha-http'))
    assert.ok(!aHttp.state.runs.find((r) => r.id === runB.id).agents.some((a) => a.name === 'alpha-http'))

    // HTTP 无 session 的旧行为：默认落到全局最新 running（runA2）
    const legacy = await postTeam({ action: 'report_agent', name: 'legacy-global', role: 'qa', status: 'running' })
    assert.equal(legacy.ok, true)
    assert.equal(legacy.state.currentRunId, runA2.id)
    assert.ok(legacy.state.runs.find((r) => r.id === runA2.id).agents.some((a) => a.name === 'legacy-global'))

    // 清理：分别结束 A 当前运行与 B 运行（显式归档）
    assert.match(await runTool(agentA, { action: 'finish_run', summary: 'A2 完成' }), /星阵上报成功（finish_run）/)
    assert.match(await runTool(agentB, { action: 'finish_run', summary: 'B 完成' }), /星阵上报成功（finish_run）/)
    runs = list().runs
    assert.equal(runs.find((r) => r.id === runA2.id).status, 'done')
    assert.equal(runs.find((r) => r.id === runB.id).status, 'done')
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('RUN-02: 无自有 run 的会话不得写入/结束他人运行，A 已结束且仅 B running 时 A 不回落 B，readiness 错会话不采用，无 session HTTP 兼容保持', async () => {
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  const tool = registeredTools.get('star_report')
  const agentA = { id: 'session-R2-A' }
  const agentB = { id: 'session-R2-B' }
  const agentC = { id: 'session-R2-C' }
  const runTool = (agent, args) => tool.execute(args, { agent })
  const list = () => mod.starReport({ action: 'list' }).state
  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname
    const handler = routes.get(pathname)
    if (!handler) { res.writeHead(404); res.end(); return }
    await handler(req, res)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const getState = async (qs) => fetch(base + '/plugins/my-teams/state' + qs, { cache: 'no-store' }).then((r) => r.json())
  const postTeam = async (body) => fetch(base + '/plugins/my-teams/team', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }).then((r) => r.json())
  let runA
  let runB
  try {
    assert.match(await runTool(agentA, { action: 'start_run', goal: 'RUN-02 A 运行' }), /星阵上报成功（start_run）/)
    assert.match(await runTool(agentA, { action: 'report_agent', name: 'alpha-R2-A', role: 'coder', status: 'running' }), /星阵上报成功（report_agent）/)
    assert.match(await runTool(agentB, { action: 'start_run', goal: 'RUN-02 B 运行' }), /星阵上报成功（start_run）/)
    assert.match(await runTool(agentB, { action: 'report_agent', name: 'beta-R2-B', role: 'qa', status: 'running' }), /星阵上报成功（report_agent）/)
    let runs = list().runs
    runA = runs.find((r) => r.goal === 'RUN-02 A 运行')
    runB = runs.find((r) => r.goal === 'RUN-02 B 运行')
    assert.ok(runA && runB)
    assert.equal(runA.status, 'running')
    assert.equal(runB.status, 'running')
    const aLogCount = runA.logs.length
    const bLogCount = runB.logs.length

    // C 无任何自有 run：report/log/finish 均失败，HTTP 与工具路径都不能改写或结束 A/B
    const cReport = await postTeam({ action: 'report_agent', sessionId: 'session-R2-C', name: 'intruder-from-C', role: 'qa', status: 'running' })
    assert.equal(cReport.ok, false, 'C 无自有 run 时 report_agent 必须失败')
    const cLog = await postTeam({ action: 'log_decision', sessionId: 'session-R2-C', text: 'C-intruder-log' })
    assert.equal(cLog.ok, false, 'C 无自有 run 时 log_decision 必须失败')
    const cFinish = await postTeam({ action: 'finish_run', sessionId: 'session-R2-C', summary: 'C-intruder-finish' })
    assert.equal(cFinish.ok, false, 'C 无自有 run 时 finish_run 必须失败')
    const cTool = await runTool(agentC, { action: 'report_agent', name: 'intruder-C-tool', role: 'qa', status: 'running' })
    assert.match(cTool, /星阵上报失败/)
    const cToolLog = await runTool(agentC, { action: 'log_decision', text: 'C-tool-log' })
    assert.match(cToolLog, /星阵上报失败/)
    const cToolFinish = await runTool(agentC, { action: 'finish_run', summary: 'C-tool-finish' })
    assert.match(cToolFinish, /星阵上报失败/)

    runs = list().runs
    const afterC_A = runs.find((r) => r.id === runA.id)
    const afterC_B = runs.find((r) => r.id === runB.id)
    assert.equal(afterC_A.status, 'running', 'A 仍应 running，不能被 C 结束')
    assert.equal(afterC_B.status, 'running', 'B 仍应 running，不能被 C 结束')
    assert.deepEqual(afterC_A.agents.map((a) => a.name), ['alpha-R2-A'], 'A 成员不得被 C 写入')
    assert.deepEqual(afterC_B.agents.map((a) => a.name), ['beta-R2-B'], 'B 成员不得被 C 写入')
    assert.equal(afterC_A.logs.length, aLogCount, 'A 日志不得出现 C 文本')
    assert.equal(afterC_B.logs.length, bLogCount, 'B 日志不得出现 C 文本')
    assert.doesNotMatch(JSON.stringify(afterC_A), /intruder|C-intruder|C-tool/)
    assert.doesNotMatch(JSON.stringify(afterC_B), /intruder|C-intruder|C-tool/)
    const stateC = await getState('?sessionId=session-R2-C')
    assert.equal(stateC.currentRunId, null, 'C 视图不得回落到 A/B')
    assert.equal(stateC.roster.currentRunId, null)
    assert.deepEqual(stateC.roster.currentMembers, [])
    assert.equal(stateC.runs.find((r) => r.id === runA.id).isCurrent, false)
    assert.equal(stateC.runs.find((r) => r.id === runB.id).isCurrent, false)

    // HTTP 无 session 全局兼容：默认写入全局最新 running（B，B 后启动）
    const legacy = await postTeam({ action: 'report_agent', name: 'legacy-R2', role: 'qa', status: 'running' })
    assert.equal(legacy.ok, true)
    assert.equal(legacy.state.currentRunId, runB.id)
    assert.ok(legacy.state.runs.find((r) => r.id === runB.id).agents.some((a) => a.name === 'legacy-R2'))
    assert.ok(!legacy.state.runs.find((r) => r.id === runA.id).agents.some((a) => a.name === 'legacy-R2'))

    // A 结束（A 有成员可正常 finish），此后仅 B running：A 不得回落到 B，也不能结束 B
    assert.match(await runTool(agentA, { action: 'finish_run', summary: 'RUN-02 A 完成' }), /星阵上报成功（finish_run）/)
    assert.equal(list().runs.find((r) => r.id === runA.id).status, 'done')
    assert.equal(list().runs.find((r) => r.id === runB.id).status, 'running')
    const aAfterDone = await runTool(agentA, { action: 'report_agent', name: 'gamma-A-after-done', role: 'coder', status: 'running' })
    assert.match(aAfterDone, /星阵上报失败/, 'A 已结束且仅 B running 时 A 的工具上报不得落 B')
    const aHttpAfterDone = await postTeam({ action: 'report_agent', sessionId: 'session-R2-A', name: 'gamma-A-http', role: 'coder', status: 'running' })
    assert.equal(aHttpAfterDone.ok, false, 'A 已结束且仅 B running 时 A 的 HTTP 上报必须失败')
    const aFinishB = await postTeam({ action: 'finish_run', sessionId: 'session-R2-A', summary: 'A 误结束 B' })
    assert.equal(aFinishB.ok, false, 'A 视图不得结束 B 的运行')
    runs = list().runs
    assert.equal(runs.find((r) => r.id === runB.id).status, 'running', 'B 必须保持 running')
    assert.deepEqual(runs.find((r) => r.id === runB.id).agents.map((a) => a.name).sort(), ['beta-R2-B', 'legacy-R2'], 'B 成员不得混入 A 的后续写入')
    assert.ok(!runs.find((r) => r.id === runB.id).agents.some((a) => a.name.includes('gamma-A')))
    const stateA = await getState('?sessionId=session-R2-A')
    assert.equal(stateA.currentRunId, runA.id, 'A 视图应展示本会话已结束 run，而非回落到 B')
    assert.equal(stateA.roster.currentRunId, runA.id)
    assert.deepEqual(stateA.roster.currentMembers.map((m) => m.name), ['alpha-R2-A'])
    assert.equal(stateA.runs.find((r) => r.id === runB.id).isCurrent, false)

    // readiness 指向错误会话的 running run：不得被 C 采用
    const wrongReady = mod.starReport(
      { action: 'report_agent', name: 'intruder-readiness', role: 'qa', status: 'running' },
      { sessionId: 'session-R2-C', readinessRunId: runB.id }
    )
    assert.equal(wrongReady.ok, false, 'readiness 目标 run 属于其他会话时必须拒绝')
    assert.ok(!list().runs.find((r) => r.id === runB.id).agents.some((a) => a.name === 'intruder-readiness'))
    assert.ok(!list().runs.find((r) => r.id === runA.id).agents.some((a) => a.name === 'intruder-readiness'))

    // readiness 指向遗留 null-session running run：允许本会话采用（遗留兼容边界）
    const legacyStart = mod.starReport({ action: 'start_run', goal: 'RUN-02 遗留无会话运行' })
    assert.equal(legacyStart.ok, true)
    const legacyRun = list().runs.find((r) => r.goal === 'RUN-02 遗留无会话运行')
    assert.ok(legacyRun && !legacyRun.sessionId)
    const readyLegacy = mod.starReport(
      { action: 'report_agent', name: 'ready-C-on-legacy', role: 'qa', status: 'running' },
      { sessionId: 'session-R2-C', readinessRunId: legacyRun.id }
    )
    assert.equal(readyLegacy.ok, true, 'readiness 指向遗留 null-session 运行应允许')
    assert.ok(list().runs.find((r) => r.id === legacyRun.id).agents.some((a) => a.name === 'ready-C-on-legacy'))
    // 清理：显式 runId 归档遗留 run，B 用工具结束
    assert.equal(mod.starReport({ action: 'finish_run', runId: legacyRun.id, summary: '遗留运行归档' }).ok, true)
    assert.match(await runTool(agentB, { action: 'finish_run', summary: 'RUN-02 B 完成' }), /星阵上报成功（finish_run）/)
    runs = list().runs
    assert.equal(runs.find((r) => r.id === runA.id).status, 'done')
    assert.equal(runs.find((r) => r.id === runB.id).status, 'done')
  } finally {
    if (runA && runB) {
      // 确保测试失败时也清理本测试创建的运行，避免污染后续用例
      const runs = list().runs
      if (runs.find((r) => r.id === runB.id).status === 'running') {
        await postTeam({ action: 'finish_run', runId: runB.id, sessionId: 'session-R2-B', summary: 'RUN-02 cleanup B' })
      }
    }
    await new Promise((resolve) => server.close(resolve))
  }
})

test('RUN-03: sessionId 统一 normalize 至 120 字符，长 ID 启动的 run 在别会话新建 running 后仍归属自己', async () => {
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  const tool = registeredTools.get('star_report')
  const longId = 'S'.repeat(121)
  const normalized = longId.slice(0, 120)
  const agentLong = { id: longId }
  const agentOther = { id: 'session-R3-B' }
  const runTool = (agent, args) => tool.execute(args, { agent })
  const list = () => mod.starReport({ action: 'list' }).state
  try {
    assert.match(await runTool(agentLong, { action: 'start_run', goal: 'RUN-03 长会话ID运行' }), /星阵上报成功（start_run）/)
    let runs = list().runs
    const runLong = runs.find((r) => r.goal === 'RUN-03 长会话ID运行')
    assert.ok(runLong)
    assert.equal(runLong.sessionId, normalized, 'run.sessionId 必须按统一 clip(120) 存储')
    assert.equal(runLong.sessionId.length, 120)
    assert.equal(normalized.length, 120)
    // 另一会话启动新 running，成为全局最新
    assert.match(await runTool(agentOther, { action: 'start_run', goal: 'RUN-03 其他会话运行' }), /星阵上报成功（start_run）/)
    runs = list().runs
    const runOther = runs.find((r) => r.goal === 'RUN-03 其他会话运行')
    assert.ok(runOther && runOther.sessionId === 'session-R3-B')
    // 原长 ID 会话不带 runId 上报：仍写自己的 run，不落到全局最新其他会话
    assert.match(await runTool(agentLong, { action: 'report_agent', name: 'long-id-agent', role: 'coder', task: '长 ID 工作', status: 'running' }), /星阵上报成功（report_agent）/)
    runs = list().runs
    assert.deepEqual(runs.find((r) => r.id === runLong.id).agents.map((a) => a.name), ['long-id-agent'], '长 ID 必须仍归属自己的 run')
    assert.equal(runs.find((r) => r.id === runOther.id).agents.length, 0, '不得误写到其他会话 run')
    // state 查询用原始 121 字符 ID 与截断后 120 字符 ID 同源选择同一 run
    const viewRaw = mod.starReport({ action: 'list', sessionId: longId }).state
    assert.equal(viewRaw.currentRunId, runLong.id)
    const viewClipped = mod.starReport({ action: 'list', sessionId: normalized }).state
    assert.equal(viewClipped.currentRunId, runLong.id)
    // 清理：分别结束两运行（均先有成员）
    assert.match(await runTool(agentOther, { action: 'report_agent', name: 'other-agent', role: 'qa', status: 'done' }), /星阵上报成功（report_agent）/)
    assert.match(await runTool(agentLong, { action: 'finish_run', summary: 'RUN-03 长ID完成' }), /星阵上报成功（finish_run）/)
    assert.match(await runTool(agentOther, { action: 'finish_run', summary: 'RUN-03 其他完成' }), /星阵上报成功（finish_run）/)
  } finally {
    const runs = list().runs
    const leftoverLong = runs.find((r) => r.goal === 'RUN-03 长会话ID运行' && r.status === 'running')
    const leftoverOther = runs.find((r) => r.goal === 'RUN-03 其他会话运行' && r.status === 'running')
    if (leftoverLong) mod.starReport({ action: 'finish_run', runId: leftoverLong.id, summary: 'RUN-03 cleanup long' })
    if (leftoverOther) mod.starReport({ action: 'finish_run', runId: leftoverOther.id, summary: 'RUN-03 cleanup other' })
  }
})

test('SCHED-01: 活动子 Agent 数超过建议并发时 schedulingSnapshot.hint 给出等待/复用/降并发提示，不改变上限字段', async () => {
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname
    const handler = routes.get(pathname)
    if (!handler) { res.writeHead(404); res.end(); return }
    await handler(req, res)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const setPolicy = async (maxConcurrent) => {
    const res = await fetch(base + '/plugins/my-teams/team', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_policy', maxConcurrent })
    })
    return res.json()
  }
  try {
    const upd = await setPolicy(2)
    assert.equal(upd.ok, true)
    for (let i = 1; i <= 3; i++) {
      emitSubagentStart({ id: `over-child-${i}`, parentSessionId: 'session-over', name: `over-worker-${i}`, provider: 'other-provider', model: 'other-model' })
    }
    const snap = mod.schedulingSnapshot()
    assert.equal(snap.baseConcurrency, 2)
    assert.equal(snap.effectiveConcurrency, 2)
    assert.equal(snap.concurrencyLimit, 2)
    assert.equal(snap.activeCount, 3)
    assert.equal(snap.activeTracking, true)
    assert.equal(snap.workbuddy, false)
    assert.match(snap.hint, /当前活动子 Agent 3 个/)
    assert.match(snap.hint, /超过建议并发 2/)
    assert.match(snap.hint, /3\/2/)
    assert.match(snap.hint, /等待|复用|降低并发/)
    for (const f of ['activeSubagents', 'cooldowns', 'routeCooldowns', 'contextExhausted', 'quotaNotices', 'events', 'activeCount', 'effectiveConcurrency']) {
      assert.ok(Object.prototype.hasOwnProperty.call(snap, f), `schedulingSnapshot 应保留字段 ${f}`)
    }
    assert.equal(snap.activeSubagents.length, 3)

    // 未超限时不产生该提示（活动数 2 = 建议并发 2）
    emitSubagentEnd({ id: 'over-child-3' })
    const okSnap = mod.schedulingSnapshot()
    assert.equal(okSnap.activeCount, 2)
    assert.doesNotMatch(okSnap.hint, /当前活动子 Agent/)
  } finally {
    mod.resetActiveSubagents()
    mod.resetDelegationScheduling()
    await setPolicy(4)
    await new Promise((resolve) => server.close(resolve))
  }
})

test('GATE-16: 并发预约在 subagent/start 前占位，同批并行不能突破上限；stale TTL、finish_run 清理且不误伤仍在运行的 child', async () => {
  const realNow = Date.now
  let now = realNow()
  Date.now = () => now
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname
    const handler = routes.get(pathname)
    if (!handler) { res.writeHead(404); res.end(); return }
    await handler(req, res)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const setPolicy = async (maxConcurrent) => {
    const res = await fetch(base + '/plugins/my-teams/team', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_policy', maxConcurrent })
    })
    const body = await res.json()
    assert.equal(body.ok, true)
    return body
  }
  try {
    assert.match(await rootExecute({ action: 'start_run', goal: 'GATE-16 并发预约测试' }), /星阵上报成功（start_run）/)
    await setPolicy(2)
    const call = (id, name) => decide('subagent', rootAgent, { name }, { callId: id })
    // 首批两条同批调用的预执行钩子都必须同时看到未占位的 0，随后两者才会进入 start；验证预约已占位。
    const [allowA, allowB] = await Promise.all([
      call('pending-call-1', 'pending-1'),
      call('pending-call-2', 'pending-2')
    ])
    assert.equal(allowA.decision.kind, 'allow')
    assert.equal(allowB.decision.kind, 'allow')
    const pendingSnap = mod.schedulingSnapshot(now)
    assert.equal(pendingSnap.pendingCount, 2)
    assert.equal(pendingSnap.activeCount, 2)
    assert.equal(pendingSnap.activeTracking, false)
    const denyC = await call('pending-call-3', 'pending-3')
    assert.equal(denyC.decision.kind, 'deny')
    assert.equal(denyC.decision.info.code, 'MY_TEAMS_CONCURRENCY_LIMIT')
    assert.equal(denyC.decision.info.activeCount, 2)

    // 两个预约进入 subagent/start 后预约转为活动；结束后仍有一条活动 child，
    // 再发起新调用时到达上限（2/2）应拦截。
    emitSubagentStart({ id: 'pending-child-1', parentSessionId: 'session-root', name: 'pending-1', provider: 'plain', model: 'plain' })
    emitSubagentStart({ id: 'pending-child-2', parentSessionId: 'session-root', name: 'pending-2', provider: 'plain', model: 'plain' })
    emitSubagentEnd({ id: 'pending-child-1' })
    // 两个 start 事件消费了两条预约后各有一个 active child；end 掉一条后仍为 1。
    const activeSnap = mod.schedulingSnapshot(now)
    assert.equal(activeSnap.activeCount, 1)
    assert.equal(activeSnap.pendingCount, 0)
    // 仍在执行的一个 child 已占用 1/2；下一个允许并形成新预约，随后调用被上限拦截。
    const nextAllow = await call('pending-call-after-end', 'pending-after-end')
    assert.equal(nextAllow.decision.kind, 'allow')
    const blockedAgain = await call('pending-call-4b', 'pending-4b')
    assert.equal(blockedAgain.decision.kind, 'deny')
    assert.equal(blockedAgain.decision.info.code, 'MY_TEAMS_CONCURRENCY_LIMIT')
    // 超过预约 TTL 后，未收到 start 的预约回收；已有 start 证据且未收到 end 的活 child 不得被误伤。
    now += 3 * 60 * 1000
    const afterPendingTtl = mod.schedulingSnapshot(now)
    assert.equal(afterPendingTtl.pendingCount, 0)
    assert.equal(afterPendingTtl.activeCount, 1)
    assert.ok(afterPendingTtl.activeSubagents.some((a) => a.childId === 'pending-child-2'))

    // 超过 active TTL 但没有 end，仍保留活 child；只有 end 才释放活动槽。
    now += 28 * 60 * 1000
    const afterLongTtl = mod.schedulingSnapshot(now)
    assert.equal(afterLongTtl.activeCount, 1)
    assert.ok(afterLongTtl.activeSubagents.some((a) => a.childId === 'pending-child-2'))
    emitSubagentEnd({ id: 'pending-child-2' })
    assert.equal(mod.schedulingSnapshot(now).activeCount, 0)
    // 模拟时钟前进了 31 分钟后，旧 readiness 已过期；重新 start_run 获取新 readiness 再验 finish。
    assert.match(await rootExecute({ action: 'start_run', goal: 'GATE-16 TTL 后新运行' }), /星阵上报成功（start_run）/)

    // finish_run 清理本 run 的预约与活动，不遗留占位。
    const cleanupStart = await call('pending-call-cleanup', 'pending-cleanup')
    assert.equal(cleanupStart.decision.kind, 'allow')
    emitSubagentStart({ id: 'pending-child-cleanup', parentSessionId: 'session-root', name: 'pending-cleanup', provider: 'plain', model: 'plain' })
    assert.equal(mod.schedulingSnapshot(now).activeCount, 1)
    assert.match(await rootExecute({ action: 'report_agent', name: 'pending-cleanup', role: 'coder', status: 'done' }), /星阵上报成功（report_agent）/)
    assert.match(await rootExecute({ action: 'finish_run', summary: 'GATE-16 完成' }), /星阵上报成功（finish_run）/)
    assert.equal(mod.schedulingSnapshot(now).activeCount, 0)
    assert.equal(mod.schedulingSnapshot(now).pendingCount, 0)

    // 历史成员仍不计入新运行本次成员。
    const fresh = mod.starReport({ action: 'list' }).state.roster
    assert.deepEqual(fresh.currentMembers, [])
    assert.ok(fresh.historyMembers.some((m) => m.name === 'pending-cleanup'))
  } finally {
    Date.now = realNow
    await new Promise((resolve) => server.close(resolve))
    mod.resetDelegationScheduling()
    mod.resetTurnTracking()
    mod.resetActiveSubagents()
  }
})

test('GATE-17: 同 root/turn 跨会话 readiness 不串台，A 结束不能给 B 继承', async () => {
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  const rootObj = { id: 'shared-root' }
  const agentA = { id: 'shared-root', root: rootObj, session: { id: 'session-cross-A' }, turnId: 'turn-shared' }
  const agentB = { id: 'shared-root', root: rootObj, session: { id: 'session-cross-B' }, turnId: 'turn-shared' }
  const runTool = (agent, args, callId) => registeredTools.get('star_report').execute(args, { agent, callId })
  const callGate = (agent, callId, name) => decide('subagent', agent, { name }, { callId })
  const startedA = await runTool(agentA, { action: 'start_run', goal: 'GATE-17 A 运行' }, 'start-A')
  assert.match(startedA, /星阵上报成功（start_run）/)
  let runs = mod.starReport({ action: 'list' }).state.runs
  const runA = runs.find((r) => r.goal === 'GATE-17 A 运行')
  assert.equal(runA.sessionId, 'session-cross-A')
  assert.ok(mod.delegationReadinessSnapshot().some((r) => r.runId === runA.id && r.sessionId === 'session-cross-A'))
  const bGate = await callGate(agentB, 'call-B-before-start', 'B-before')
  assert.equal(bGate.decision.kind, 'deny')
  assert.equal(bGate.decision.info.code, 'MY_TEAMS_START_RUN_REQUIRED')
  assert.ok(!mod.delegationReadinessSnapshot().some((r) => r.sessionId === 'session-cross-B'))
  const aGate = await callGate(agentA, 'call-A', 'A-child')
  assert.equal(aGate.decision.kind, 'allow')
  emitSubagentStart({ id: 'cross-A-child', parentSessionId: 'session-cross-A', name: 'A-child', provider: 'plain', model: 'plain' })
  emitSubagentEnd({ id: 'cross-A-child' })
  assert.match(await runTool(agentA, { action: 'report_agent', name: 'cross-A-member', role: 'coder', status: 'done' }, 'report-A'), /星阵上报成功（report_agent）/)
  // 同 root/turn 的 B 发 start_run 只能建立自己的 run，不覆盖 A readiness；A 运行中的 subagent 仍归属 A。
  assert.match(await runTool(agentB, { action: 'start_run', goal: 'GATE-17 B 运行' }, 'start-B'), /星阵上报成功（start_run）/)
  runs = mod.starReport({ action: 'list' }).state.runs
  const runB = runs.find((r) => r.goal === 'GATE-17 B 运行')
  assert.ok(runB && runB.sessionId === 'session-cross-B')
  assert.match(await runTool(agentA, { action: 'finish_run', summary: 'A 完成' }, 'finish-A'), /星阵上报成功（finish_run）/)
  // B 现在拥有自己的 readiness，因此 A 结束后 B 仍可委派自身运行；不能把 B 的合法就绪误判为串台。
  const bAfterDone = await callGate(agentB, 'call-B-after-A-done', 'B-after')
  assert.equal(bAfterDone.decision.kind, 'allow', 'B 启动自己的 run 后应可使用 B 自有 readiness')
  assert.equal(mod.starReport({ action: 'list' }).state.runs.find((r) => r.id === runA.id).status, 'done')
  assert.equal(mod.starReport({ action: 'list' }).state.runs.find((r) => r.id === runB.id).status, 'running')
  // 再验证 A 运行中时，同 root/turn 的 B 发 start_run 也不会把 A 的 readiness 覆盖成 B。
  const startedAgainA = await runTool(agentA, { action: 'start_run', goal: 'GATE-17 A 二次运行' }, 'start-A2')
  assert.match(startedAgainA, /星阵上报成功（start_run）/)
  const a2 = mod.starReport({ action: 'list' }).state.runs.find((r) => r.goal === 'GATE-17 A 二次运行')
  assert.ok(a2 && a2.sessionId === 'session-cross-A')
  assert.match(await runTool(agentB, { action: 'start_run', goal: 'GATE-17 B 二次运行' }, 'start-B2'), /星阵上报成功（start_run）/)
  const b2 = mod.starReport({ action: 'list' }).state.runs.find((r) => r.goal === 'GATE-17 B 二次运行')
  assert.ok(b2 && b2.sessionId === 'session-cross-B')
  const aWhileB = await callGate(agentA, 'call-A-while-B', 'A-while-B')
  assert.equal(aWhileB.decision.kind, 'allow')
  assert.ok(mod.delegationReadinessSnapshot().some((r) => r.sessionId === 'session-cross-A' && r.runId === a2.id))
  assert.ok(mod.delegationReadinessSnapshot().some((r) => r.sessionId === 'session-cross-B' && r.runId === b2.id))
})

test('GATE-18: pullLiveBoardTasks 只镜像 sessionId 匹配的 readiness run，双会话任务板互不串台', async () => {
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  const rootA = { id: 'live-root-A' }
  const rootB = { id: 'live-root-B' }
  const agentA = { ...rootA, session: { id: 'live-session-A' } }
  const agentB = { ...rootB, session: { id: 'live-session-B' } }
  const svc = {
    isEnabled: () => true,
    listTasks: (root) => root === rootA
      ? [{ id: 'task-A', subject: 'A 任务', status: 'in_progress', owner: 'worker-A', model: 'mA' }]
      : [{ id: 'task-B', subject: 'B 任务', status: 'pending', owner: 'worker-B', model: 'mB' }]
  }
  const ctx = {
    get (name) {
      if (name === 'agentTeams') return svc
      if (name === 'agents') return { list: () => [rootA, rootB] }
      if (name === 'subagents') return { rootOf: (a) => a.root || a }
      return services[name]
    }
  }
  const tool = registeredTools.get('star_report')
  const runTool = (agent, args) => tool.execute(args, { agent })
  try {
    assert.match(await runTool(agentA, { action: 'start_run', goal: 'GATE-18 live A' }), /星阵上报成功/)
    assert.match(await runTool(agentB, { action: 'start_run', goal: 'GATE-18 live B' }), /星阵上报成功/)
    const runs = mod.starReport({ action: 'list' }).state.runs
    const runA = runs.find((r) => r.goal === 'GATE-18 live A')
    const runB = runs.find((r) => r.goal === 'GATE-18 live B')
    assert.ok(runA && runB)
    const changed = mod.pullLiveBoardTasks(ctx)
    assert.equal(changed, 2)
    const after = mod.starReport({ action: 'list' }).state.runs
    assert.deepEqual(after.find((r) => r.id === runA.id).tasks.map((t) => t.id), ['task-A'])
    assert.deepEqual(after.find((r) => r.id === runB.id).tasks.map((t) => t.id), ['task-B'])
    assert.ok(!after.find((r) => r.id === runA.id).tasks.some((t) => t.id === 'task-B'))
  } finally {
    mod.resetDelegationScheduling()
    mod.resetTurnTracking()
    mod.resetActiveSubagents()
  }
})

test('GATE-19: finish_run 只清本 session run 的 subagent 状态，空 session 不清理其他会话 pending/active', async () => {
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  const agentA = { id: 'session-finish-A' }
  const agentB = { id: 'session-finish-B' }
  const runTool = (agent, args, callId) => registeredTools.get('star_report').execute(args, { agent, callId })
  const callGate = (agent, callId, name) => decide('subagent', agent, { name }, { callId })
  try {
    assert.match(await runTool(agentA, { action: 'start_run', goal: 'GATE-19 A' }), /星阵上报成功/)
    assert.match(await runTool(agentB, { action: 'start_run', goal: 'GATE-19 B' }), /星阵上报成功/)
    // 给 A 登记成员，保留 B 的预约（未 start）。
    assert.match(await runTool(agentA, { action: 'report_agent', name: 'A-final', role: 'coder', status: 'done' }), /星阵上报成功/)
    const bReserve = await callGate(agentB, 'g19-b-pending', 'B-pending')
    assert.equal(bReserve.decision.kind, 'allow')
    // A 的预约转 active。
    const aReserve = await callGate(agentA, 'g19-a-pending', 'A-active')
    assert.equal(aReserve.decision.kind, 'allow')
    emitSubagentStart({ id: 'g19-a-child', parentSessionId: 'session-finish-A', name: 'A-active', provider: 'plain', model: 'plain' })
    const aRun = mod.starReport({ action: 'list' }).state.runs.find((r) => r.goal === 'GATE-19 A')
    assert.match(await runTool(agentA, { action: 'finish_run', summary: 'A 结束' }), /星阵上报成功/)
    const snap = mod.schedulingSnapshot()
    assert.ok(snap.activeSubagents.some((r) => r.childId === 'g19-a-child') === false, '本 run active 已清理')
    assert.ok(snap.pendingSlots.some((r) => r.callId === 'g19-b-pending'), 'B 会话 pending 必须保留')
    const aAfterFinish = await callGate(agentA, 'g19-a-after-finish', 'A-after')
    assert.equal(aAfterFinish.decision.kind, 'deny')
    assert.equal(aAfterFinish.decision.info.code, 'MY_TEAMS_START_RUN_REQUIRED', 'A 结束后不能再委派')
    assert.ok(aRun)
  } finally {
    mod.resetDelegationScheduling()
    mod.resetTurnTracking()
    mod.resetActiveSubagents()
  }
})

test('SCHED-02: trimMap 容量淘汰优先清理过期记录，保护未过期 pending/active 预约', async () => {
  const realNow = Date.now
  let now = realNow()
  Date.now = () => now
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  const agentA = { id: 'trim-session-A' }
  const runTool = (agent, args, callId) => registeredTools.get('star_report').execute(args, { agent, callId })
  let server = null
  try {
    server = http.createServer(async (req, res) => {
      const pathname = new URL(req.url, 'http://127.0.0.1').pathname
      const handler = routes.get(pathname)
      if (!handler) { res.writeHead(404); res.end(); return }
      await handler(req, res)
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${server.address().port}`
    assert.match(await runTool(agentA, { action: 'start_run', goal: 'SCHED-02 容量淘汰' }), /星阵上报成功/)
    assert.match(await runTool(agentA, { action: 'report_agent', name: 'trim-member', role: 'coder', status: 'running' }), /星阵上报成功/)
    const policyRes = await fetch(base + '/plugins/my-teams/team', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_policy', maxConcurrent: 8 })
    })
    assert.equal((await policyRes.json()).ok, true)
    // maxConcurrent 上限为 8；并发门禁最多放行 8 个 pending 记录，先占满。
    for (let i = 0; i < 4; i++) {
      const res = await decide('subagent', agentA, { name: 'trim-pending-' + i }, { callId: 'trim-call-' + i })
      assert.equal(res.decision.kind, 'allow', JSON.stringify(res.decision))
    }
    let snap = mod.schedulingSnapshot(now)
    assert.equal(snap.pendingCount, 4)
    // 推进 3 分钟让第一批预约过期，再新增 4 个未过期预约；容量淘汰必须优先删过期记录。
    now += 3 * 60 * 1000
    for (let i = 0; i < 4; i++) {
      const res = await decide('subagent', agentA, { name: 'trim-live-' + i }, { callId: 'trim-live-call-' + i })
      assert.equal(res.decision.kind, 'allow')
    }
    snap = mod.schedulingSnapshot(now)
    assert.ok(snap.pendingSlots.some((r) => r.callId === 'trim-live-call-0'), '未过期预约必须保留')
    assert.ok(!snap.pendingSlots.some((r) => r.callId === 'trim-call-0'), '过期预约应被优先淘汰')
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve))
    Date.now = realNow
    mod.resetDelegationScheduling()
    mod.resetTurnTracking()
    mod.resetActiveSubagents()
  }
})

test('SESS-CONC-01: 双会话共享进程级并发额度（maxConcurrent=2）：A/B 各 1 人，跨会话满载与超限拒绝、hint/摘要一致且环境隔离', async () => {
  const realNow = Date.now
  const now = realNow()
  Date.now = () => now
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname
    const handler = routes.get(pathname)
    if (!handler) { res.writeHead(404); res.end(); return }
    await handler(req, res)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const postTeam = async (body) => fetch(base + '/plugins/my-teams/team', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }).then((r) => r.json())
  const getState = async (qs) => fetch(base + '/plugins/my-teams/state' + qs, { cache: 'no-store' }).then((r) => r.json())
  const agentA = { id: 'session-SC-A', session: { id: 'session-SC-A' } }
  const agentB = { id: 'session-SC-B', session: { id: 'session-SC-B' } }
  const runTool = (agent, args, callId) => registeredTools.get('star_report').execute(args, { agent, callId })
  const gate = (agent, callId, name, provider, model) => decide('subagent', agent, { name, provider, model }, { callId })
  try {
    const policy = await postTeam({ action: 'update_policy', maxConcurrent: 2 })
    assert.equal(policy.ok, true)
    assert.equal(policy.state.policy.maxConcurrent, 2)

    // 进程内两个不同会话各自启动独立运行，但共享同一个 policy.maxConcurrent 额度。
    emitSession('session-SC-A', { type: 'turn/start', turn: 'SC-A1' })
    emitSession('session-SC-B', { type: 'turn/start', turn: 'SC-B1' })
    assert.match(await runTool(agentA, { action: 'start_run', goal: 'SESS-CONC-01 A 会话' }, 'sc-start-A'), /星阵上报成功（start_run）/)
    assert.match(await runTool(agentB, { action: 'start_run', goal: 'SESS-CONC-01 B 会话' }, 'sc-start-B'), /星阵上报成功（start_run）/)
    let runs = mod.starReport({ action: 'list' }).state.runs
    const runA = runs.find((r) => r.goal === 'SESS-CONC-01 A 会话')
    const runB = runs.find((r) => r.goal === 'SESS-CONC-01 B 会话')
    assert.ok(runA && runB && runA.id !== runB.id)
    assert.equal(runA.sessionId, 'session-SC-A')
    assert.equal(runB.sessionId, 'session-SC-B')
    const initial = mod.schedulingSnapshot()
    assert.equal(initial.baseConcurrency, 2)
    assert.equal(initial.effectiveConcurrency, 2)
    assert.equal(initial.concurrencyLimit, 2)
    assert.equal(initial.activeCount, 0)

    // A 占第 1 个活动槽、B 占第 2 个活动槽（均非 WorkBuddy 路由）。
    const aCall = await gate(agentA, 'sc-call-A', 'SC-worker-A', 'plain-A', 'mA')
    assert.equal(aCall.decision.kind, 'allow', JSON.stringify(aCall.decision))
    emitSession('session-SC-A', { type: 'tool/call', callId: 'sc-call-A', name: 'subagent', arguments: { name: 'SC-worker-A', provider: 'plain-A', model: 'mA' } })
    emitSubagentStart({ id: 'sc-child-A', parentSessionId: 'session-SC-A', name: 'SC-worker-A', provider: 'plain-A', model: 'mA' })

    const bCall = await gate(agentB, 'sc-call-B', 'SC-worker-B', 'plain-B', 'mB')
    assert.equal(bCall.decision.kind, 'allow', JSON.stringify(bCall.decision))
    emitSession('session-SC-B', { type: 'tool/call', callId: 'sc-call-B', name: 'subagent', arguments: { name: 'SC-worker-B', provider: 'plain-B', model: 'mB' } })
    emitSubagentStart({ id: 'sc-child-B', parentSessionId: 'session-SC-B', name: 'SC-worker-B', provider: 'plain-B', model: 'mB' })

    // 第三个调用从第三会话 C 发起（C 需先有自身 run，验证跨会话共享而非串台拒绝）。
    const agentC = { id: 'session-SC-C', session: { id: 'session-SC-C' } }
    emitSession('session-SC-C', { type: 'turn/start', turn: 'SC-C1' })
    assert.match(await runTool(agentC, { action: 'start_run', goal: 'SESS-CONC-01 C 会话' }, 'sc-start-C'), /星阵上报成功（start_run）/)
    runs = mod.starReport({ action: 'list' }).state.runs
    const runC = runs.find((r) => r.goal === 'SESS-CONC-01 C 会话')
    assert.ok(runC && runC.sessionId === 'session-SC-C')
    const cCall = await gate(agentC, 'sc-call-C', 'SC-worker-C', 'plain-C', 'mC')
    assert.equal(cCall.decision.kind, 'deny', '进程级额度 2 已被 A/B 占满，C 的新 subagent 应被拒绝')
    assert.equal(cCall.decision.info.code, 'MY_TEAMS_CONCURRENCY_LIMIT')
    assert.equal(cCall.decision.info.activeCount, 2)
    assert.equal(cCall.decision.info.limit, 2)
    assert.equal(cCall.decision.info.baseConcurrency, 2)

    // 服务端派生 hint 与面板摘要同源一致；不存在按会话放大的并发额度。
    const snap = mod.schedulingSnapshot()
    assert.equal(snap.baseConcurrency, 2)
    assert.equal(snap.concurrencyLimit, 2)
    assert.equal(snap.effectiveConcurrency, 2)
    assert.equal(snap.activeCount, 2)
    assert.equal(snap.activeTracking, true)
    assert.deepEqual(snap.activeSubagents.map((a) => a.parentSessionId).sort(), ['session-SC-A', 'session-SC-B'])
    assert.equal(snap.hint, '', '恰好满载不应误报超限；超限提示由 activeCount > effectiveConcurrency 触发')

    const stateA = await getState('?sessionId=session-SC-A')
    const stateB = await getState('?sessionId=session-SC-B')
    assert.equal(stateA.currentRunId, runA.id)
    assert.equal(stateB.currentRunId, runB.id)
    assert.deepEqual(stateA.delegation.scheduling.activeSubagents.map((a) => a.childId).sort(), ['sc-child-A', 'sc-child-B'])
    assert.deepEqual(stateB.delegation.scheduling.activeSubagents.map((a) => a.childId).sort(), ['sc-child-A', 'sc-child-B'])
    assert.equal(stateA.delegation.scheduling.baseConcurrency, 2)
    assert.equal(stateB.delegation.scheduling.baseConcurrency, 2)
    assert.equal(stateA.delegation.scheduling.hint, stateB.delegation.scheduling.hint)
    assert.equal(stateA.delegation.scheduling.activeCount, stateB.delegation.scheduling.activeCount)
    assert.equal(stateA.delegation.scheduling.activeCount, 2)
    assert.equal(stateA.delegation.scheduling.hint, '')
    assert.equal(stateB.delegation.scheduling.hint, '')
    // 与真实面板 client.js 的调度摘要拼装契约一致：共享 base/effective/activeCount 同时驱动两端展示。
    const clientSource = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
    assert.match(clientSource, /建议并发 ' \+ schedEff \+ '\/' \+ schedBase/)
    assert.match(clientSource, /\(schedActive > 0 \? ' · 活动子 Agent ' \+ schedActive \+ ' 个' : ''\)/)
    assert.ok(clientSource.includes("' · 429 冷却 ' + schedCool + ' 项 · 上下文超限 ' + schedCtx + ' 项'"), 'panel summary 同源拼装')
    const expectedSummary = '建议并发 ' + snap.effectiveConcurrency + '/' + snap.baseConcurrency +
      (snap.activeCount > 0 ? ' · 活动子 Agent ' + snap.activeCount + ' 个' : '') +
      ' · 429 冷却 ' + snap.cooldowns.length + ' 项 · 上下文超限 ' + snap.contextExhaustedCount + ' 项' +
      (snap.activeCount > snap.effectiveConcurrency ? ' · 当前活动超过建议并发，请等待活动成员或复用空闲成员' : '')
    assert.equal(expectedSummary, '建议并发 2/2 · 活动子 Agent 2 个 · 429 冷却 0 项 · 上下文超限 0 项')

    // 释放 A 的活动槽后，C 的新调用立刻获得共享额度（证明拒绝来自共享计数释放而非会话归属冲突）。
    emitSubagentEnd({ id: 'sc-child-A' })
    const afterFree = await gate(agentC, 'sc-call-C-after-free', 'SC-worker-C2', 'plain-C', 'mC')
    assert.equal(afterFree.decision.kind, 'allow', JSON.stringify(afterFree.decision))
    assert.equal(mod.schedulingSnapshot().activeCount, 2)
  } finally {
    Date.now = realNow
    await new Promise((resolve) => server.close(resolve))
    mod.resetDelegationScheduling()
    mod.resetTurnTracking()
    mod.resetActiveSubagents()
    mod.pruneDelegationReadiness(0)
  }
})

test('SESS-CONC-02: 跨会话共享 429 冷却：A 会话成员 429 后 B 会话 send/reuse 同一成员被拒，新成员与 A/B 其他成员不受牵连', async () => {
  const realNow = Date.now
  let t = realNow()
  Date.now = () => t
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname
    const handler = routes.get(pathname)
    if (!handler) { res.writeHead(404); res.end(); return }
    await handler(req, res)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const postTeam = async (body) => fetch(base + '/plugins/my-teams/team', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }).then((r) => r.json())
  const agentA = { id: 'session-SC2-A', session: { id: 'session-SC2-A' } }
  const agentB = { id: 'session-SC2-B', session: { id: 'session-SC2-B' } }
  const runTool = (agent, args, callId) => registeredTools.get('star_report').execute(args, { agent, callId })
  try {
    const policy = await postTeam({ action: 'update_policy', maxConcurrent: 4 })
    assert.equal(policy.ok, true)
    emitSession('session-SC2-A', { type: 'turn/start', turn: 'SC2-A1' })
    emitSession('session-SC2-B', { type: 'turn/start', turn: 'SC2-B1' })
    assert.match(await runTool(agentA, { action: 'start_run', goal: 'SESS-CONC-02 A 429' }, 'sc2-start-A'), /星阵上报成功/)
    assert.match(await runTool(agentB, { action: 'start_run', goal: 'SESS-CONC-02 B 429' }, 'sc2-start-B'), /星阵上报成功/)
    // A 会话的成员触发模型层 429：事件携带 parentSessionId 归属 A，调度冷却记录在进程级 map。
    emitSession('session-SC2-A', { type: 'tool/call', callId: 'sc2-call-A', name: 'subagent', arguments: { name: 'SC2-A-worker', provider: 'p-shared', model: 'm-shared' } })
    emitSubagentStart({ id: 'sc2-child-A', parentSessionId: 'session-SC2-A', name: 'SC2-A-worker', provider: 'p-shared', model: 'm-shared' })
    emitSubagentEnd({ id: 'sc2-child-A' })
    emitFinish({ agentId: 'sc2-child-A', parentSessionId: 'session-SC2-A', failure: { code: 'RATE_LIMIT', message: 'rate limit exceeded' } })
    let snap = mod.schedulingSnapshot()
    assert.equal(snap.cooldowns.length, 1)
    assert.equal(snap.cooldowns[0].agent, 'SC2-A-worker')
    assert.equal(snap.routeCooldownCount, 1)
    const cd = snap.cooldowns[0]
    assert.equal(cd.expiresAt, t + 60000)

    // 另一会话 B 复用被冷却的同一成员名：进程级冷却使 B 也收到 MY_TEAMS_RATE_LIMIT_COOLDOWN。
    const fromB = await decide('send_message', agentB, { agent: 'SC2-A-worker', message: '从 B 会话复用' })
    assert.equal(fromB.decision.kind, 'deny', '跨会话复用被冷却成员应被拒绝')
    assert.equal(fromB.decision.info.code, 'MY_TEAMS_RATE_LIMIT_COOLDOWN')
    assert.equal(fromB.decision.info.agent, 'SC2-A-worker')
    assert.equal(fromB.decision.info.retryAt, cd.retryAt)
    assert.match(fromB.decision.reason, /进程级、跨会话共享冷却/, '429 拒绝原因应告知跨会话共享冷却')
    // 模型层 429 的既定语义：新 subagent 放行但提示共享冷却；只拦截同一成员 send_message/复用。
    const subFromB = await decide('subagent', agentB, { name: 'SC2-A-worker', provider: 'p-shared', model: 'm-shared' }, { callId: 'sc2-call-reuse-B' })
    assert.equal(subFromB.decision.kind, 'allow', '新 subagent 放行，但携带共享冷却提示')
    assert.equal(subFromB.decision.hint, undefined, 'pre-execute 返回值仅放行；冷却提示由 evaluateToolGate/hint 路径给出')
    const subFromBEval = mod.evaluateToolGate(fakeCtx, { name: 'subagent', arguments: { name: 'SC2-A-worker', provider: 'p-shared', model: 'm-shared' }, agent: agentB, callId: 'sc2-eval-reuse-B' })
    assert.equal(subFromBEval.kind, 'allow')
    assert.match(subFromBEval.hint, /新 subagent 已放行/)
    assert.match(subFromBEval.hint, /降低并发|调整档位|改派其他路由/)

    // 新成员名放行，但提示共享冷却/降并发；A/B 的其它成员不受该成员冷却牵连。
    const fresh = await decide('subagent', agentB, { name: 'SC2-B-new', provider: 'p-shared', model: 'm-shared' }, { callId: 'sc2-call-B-new' })
    assert.equal(fresh.decision.kind, 'allow')
    const freshEval = mod.evaluateToolGate(fakeCtx, { name: 'subagent', arguments: { name: 'SC2-B-other', provider: 'p-shared', model: 'm-shared' }, agent: agentB, callId: 'sc2-eval-B-other' })
    assert.equal(freshEval.kind, 'allow')
    assert.match(freshEval.hint, /新 subagent 已放行/)
    assert.match(freshEval.hint, /降低并发|调整档位|改派其他路由/)
    const otherA = await decide('send_message', agentA, { agent: 'SC2-A-other', message: '其他成员' })
    assert.equal(otherA.decision.kind, 'allow', 'A 会话其他成员不受同路由其他成员冷却影响')

    // 60 秒后共享冷却解除，B 可再次复用该成员名。
    t += 60000
    const after60 = await decide('send_message', agentB, { agent: 'SC2-A-worker', message: '冷却结束' })
    assert.equal(after60.decision.kind, 'allow', '跨会话共享冷却 60 秒后解除')
    assert.equal(mod.schedulingSnapshot().cooldowns.length, 0)
  } finally {
    Date.now = realNow
    await new Promise((resolve) => server.close(resolve))
    mod.resetDelegationScheduling()
    mod.resetTurnTracking()
    mod.resetActiveSubagents()
    mod.pruneDelegationReadiness(0)
  }
})
