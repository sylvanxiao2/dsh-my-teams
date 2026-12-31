# 星阵（xingzhen）· 动态编队协议 v3.11.0 高效调度（主 Agent 只调度、子 Agent 执行）

> **版本状态**：当前为 **v3.11.0「高效调度」验收修复（已提交 `424f7e7`，已推送 `origin/release/v3.7.0`）**（2026-12-31；package 3.11.0；历史基线 `36d8b15`）。当前主干自动化 **66/66**：`regression` **28** + `delegation-gate` **37** + `finish-attribution` **1**（含 GATE-16~19、SCHED-02、SESS-CONC-01/02/PANEL、UNOWNED-01、PROTOCOL-CONTRACT 与多会话隔离修复）；`npm test` 额外运行 task-mirror 9、constitution 7、constitution-ui 8、playbook-style 3（共 93 条，其中 9+7+8+3 单独列示）。历史提交链 `1ef14e7`→`a50efa0`→`cee5368`→`4aff96b` 的 48/50/54 口径保留为历史，不代表当前提交 `36d8b15` 的验收口径。v3.11.0 曾在 PRD v1.12 中列为规划目标，现已在代码、自动化与真实插件状态接口落地；历史规划记录保留在 PRD §12.4 / D-25、测试用例 14G.1 与本文「版本演进」说明中。

星阵（英文名 Star Formation，包名 `@local/dsh-xingzhen`，当前插件版本 **v3.11.0**（2026-12-31 验收修复，已提交 `424f7e7`、已推送 `origin/release/v3.7.0`；历史基线 `36d8b15`；package 3.11.0），路由/入口 id/数据文件沿用 `my-teams`）让主 Agent 根据用户目标实时组建 AI 团队：**对话中自动启用，不需要 @ 团队、@ 成员，也不需要用户写出团队名或成员名**；通用工作宪法始终生效，按行业识别 → 标准库 → 方法论匹配 → 角色卡 → 子 Agent 派发与验收的顺序执行。v2 静态名册仅作为可选兼容能力保留。v3.11.0 已实现高效调度：`report_agent` 接受并持久化 `status:"idle"`、提示段升级 v3.11 并压缩至 **7729 字符**（较干净 fixture 基线 9813 下降 2084 字符 / 21.24%）、WorkBuddy 路由有效并发 `min(maxConcurrent, 2)`、`starReportText` 成功摘要精简，以及事件驱动的 turn 级委派门禁、运行时并发上限、模型层 429 冷却/上下文超限与面板调度摘要；当前主干自动化 **66/66** 通过（`regression` 28 + `delegation-gate` 37 + `finish-attribution` 1，含 SESS-CONC-01/02/PANEL、UNOWNED-01、SCHED-02 与 PROMPT-02 修复），详见下文「高效调度（v3.11 已实现）」章节、PRD v1.19 §12.4 与测试用例第 14G 节。

## 核心机制

- **主 Agent 只调度、子 Agent 执行（v3.8 新增，运行时硬门禁）**：插件通过 Host 的 `tools/pre-execute` 拦截根 Agent（主 Agent）的具体执行类工具（写文件/编辑、shell/命令、终端/桌面控制、联网搜索/抓取、代码执行、代码审查执行、定时任务写入等），返回 `MY_TEAMS_ROOT_DELEGATION_REQUIRED` 拒绝理由并提示改用 `subagent` / `subagent_fork` 委派；同时以 `tools.guard` 单调兜底，防止其他插件短路放行。子 Agent 不受限制；未知工具默认放行；状态上报改走原生 `star_report` 工具（主 Agent 唯一允许的星阵状态修改通道，HTTP 路由仍保留给面板/client/子 Agent）。
- **调度加固（v3.9 新增）**：① **委派就绪硬门禁**：`star_report start_run` 按 root + session（能取到 `turnId` 时同时按 turn）记录就绪；未就绪、就绪已过期、已 `finish_run` 或运行不在进行中时，根 Agent 的 `subagent` / `subagent_fork` / `subagent_codex` 调用被拒绝并返回 `MY_TEAMS_START_RUN_REQUIRED`；0 名子 Agent 的 `running` 运行拒绝主 Agent 的 `star_report finish_run`（面板/HTTP 仍可中止）；`ops_edit_file` 及 `ops_write_file` / `ops_apply_patch` / `ops_delete_file` / `ops_move_file` 等文件编辑类工具补入拒绝清单。② **前置委派指令**：注入提示词头部新增「委派前置指令（最优先，极简照做）」，强调先 `start_run`、同一条助手消息内并行派发、主 Agent 只调度/拆解/验收。③ **429 感知调度**：观察 `subagent` / `spawn` / `send` 类工具的最终结果，失败并命中 429/限流/额度不足即记录 60 秒冷却、降低建议并发；冷却期内重复唤醒同一失败 Agent（`subagent` 或 `send_message`）被拒绝（`MY_TEAMS_RATE_LIMIT_COOLDOWN`），并提示顺序重试或改派。④ **面板成员隔离**：区分本次运行成员与历史成员（历史成员不计入本次运行），本次运行尚未委派子 Agent（0 名）时显示告警；`state` 新增 `protocolVersion`、`currentRunId`、`roster`、`delegation`，并兼容旧 `state`。
- **智能方法论策略（v3.10 新增）**：`policy.methodologyPolicy` 取 `smart` / `free` / `bind`，默认 `smart`（智能模式）：主 Agent 依据任务目标、复杂度、跨角色协作需要智能选择匹配方法论或自由编队，不得牵强套用，也不得要求用户选择；`start_run` 未显式指定 `playbookId` 且 `autoMatch !== false` 时自动 `match_playbook`，命中则绑定（置信度照旧），未命中回退自由编队。`free`：未指定 `playbookId` 时默认不自动匹配（除非显式 `autoMatch: true`），直接自由编队、通用工作宪法生效。`bind`：未指定 `playbookId` 时可自动匹配，匹配不到（或 `autoMatch:false` 且无显式 `playbookId`）则拒绝并提示选择方法论或调整策略。旧字段 `bindPlaybookByDefault` 兼容映射：`true` → `bind`、旧状态缺省或 `false` → `smart`，归一化后同步为派生字段；`update_policy` 接受 `methodologyPolicy`（合法新字段优先于旧布尔）；运行快照记录本次所用策略；提示词护栏行与方法论库标题按策略生成；`state.protocolVersion` 升为 `"3.10"`。面板「⚙ 模型与预算」的默认方法论策略下拉提供三选项并兼容读取旧字段。
- **高效调度（v3.11 已实现）**：`report_agent` 接受并持久化 `status:"idle"`（不再静默归为 `running`，未知状态仍归 `running`）；提示段升级为 `## 星阵 · 动态编队协议（v3.11 · 自动启用）` 并压缩至 **7729 字符**（干净 fixture 基线 9813，减少 2084 / 21.24%；满足 ≤9000、降幅 ≥20% 与严格目标 ≤7850；保留全部 17 项旧锚点并写入高效调度规则）；WorkBuddy 路由（`workbuddy` / `workbuddy-global`）有效并发 `min(maxConcurrent, 2)`、其他路由 `maxConcurrent`（不新增配置字段）；`starReportText` 成功摘要精简，不再拼接完整 readiness `children` 或 `scheduling.cooldowns` JSON。事件驱动层（`session/event`、`subagent/start`、`subagent/end`、`agent/request-finish`，`tools/result` 兼容兜底）：turn 级委派门禁（`MY_TEAMS_START_RUN_REQUIRED`）、运行时并发上限（`MY_TEAMS_CONCURRENCY_LIMIT`）、模型层 429 冷却 60 秒（`MY_TEAMS_RATE_LIMIT_COOLDOWN`；额度类不记限流）、`CONTEXT_WINDOW_EXCEEDED` 标记 `contextExhausted` 30 分钟（`MY_TEAMS_CONTEXT_EXHAUSTED`，拒绝复用、新 `subagent` 放行）；事件缺失或无法关联时 fail-open。面板新增调度摘要、`idle` 空闲、429 冷却、上下文超限（不可复用）与零成员运行「待命」标签（与既有 0 成员告警并存）；旧 `state` 缺 `scheduling` 兼容回退。提交 `36d8b15` 主干隔离实跑 **61/61（regression 27 + delegation-gate 34）**；历史提交 `4aff96b` 的 54/54、`cee5368` 50/50、`1ef14e7` 48/48 仅作历史口径，详见下文「高效调度（v3.11 已实现）」章节、PRD v1.16 §12.4 与测试用例 14G。
- **多会话运行隔离与面板会话归属（v3.11.0，历史 `4aff96b` + 验收修复 `36d8b15`）**：`normalizeSessionId`（trim + clip 120）让写/读/比较同源；`runBelongsToSession` 兼容遗留 null/`''`；`resolveTeamRun` / `selectViewRun` 仅回落无 `sessionId` 的遗留 run，绝不回落到其他会话的 run（C 无自有 run 时不能改/结束 A 的 run，A 已结束且仅 B running 时 A 不回落 B）；`client.js` 用 `useSessions` / `getCurrentSessionId` 取当前会话，`load()` GET 带 `?sessionId=`、`api()` body 带 `sessionId`、面板 `start_run` 带 `sessionId`/`runId`；`roster.currentMembers` 优先消费（旧格式回退 `active.agents`）；`LEGACY_PROTOCOL_VERSIONS` 加入 `'3.11'` 并由 `PROTOCOL_VERSION` 过滤当前版本。验收修复 `36d8b15` 进一步让 `readinessRunForSession` / `recordDelegationStart` 严格 sessionId、`turnGate` 统一、`pullLiveBoardTasks` 校验 readiness run、`sectionInterventionRun`/失败 runId 归属与 `consumeSubagentSlot` 按 childSession 防抢预约；`finish_run` 只清本 run/session（`GATE-17/18/19`、`RUN-02/03`、`HIGH-1/LOW-1`）。`schedulingSnapshot` 在活动子 Agent 数超过建议并发时向 `hint` 追加中文提示（含待启动预约数，请等待/复用/降并发），不改上限字段、不弱化门禁，既有 429/WorkBuddy/上下文/额度提示保留（`SCHED-01`）。
- **多会话运行隔离（v3.11.0 验收修复，已提交 `36d8b15`）**：在 `4aff96b` 的会话归属基础上，`readinessRunForSession` / `recordDelegationStart` 严格按 `sessionId` 绑定（同 root/turn 跨会话不串台，A 结束不能给 B 继承，`GATE-17`）；`turnGate` 统一按 session 判定，`pullLiveBoardTasks` 只镜像 `sessionId` 匹配的 readiness run（双会话任务板互不串台，`GATE-18`）；`sectionInterventionRun` 与失败 `runId` 归属按当前会话；`consumeSubagentSlot` 按 `childSession` 防抢预约；`finish_run` 只清理本 run/session 的 subagent 状态，空 session 不清理其他会话的 pending/active（`GATE-19`）；`RUN-02` / `RUN-03`、`HIGH-1` / `LOW-1` 继续覆盖归属、长 sessionId 与面板请求契约。历史提交 `4aff96b` 的 `normalizeSessionId`、`runBelongsToSession`、`resolveTeamRun`/`selectViewRun`、`useSessions`/`getCurrentSessionId`、`roster.currentMembers`、`LEGACY_PROTOCOL_VERSIONS` 保留。
- **运行时并发预约与清理（v3.11.0 验收修复，已提交 `36d8b15`）**：`pendingSlots` 在 `subagent/start` 前预约占位（约 2 分钟 TTL），同批并行不能突破上限；已启动 active 记录带约 30 分钟 TTL 并检查宿主存活，不误伤仍在运行的 child；`finish_run` 只清本 run/session 状态；`activeCount > effectiveConcurrency` 时 `schedulingSnapshot().hint` 解释待启动预约与超限，不改上限字段；`starReportText` 摘要去重；保留 429 / WorkBuddy / 上下文/额度提示（`GATE-16`、`GATE-19`、`SCHED-01`）。
- **调度提示与并发预约（v3.11.0 验收修复，已提交 `36d8b15`）**：`pendingSlots` 约 2 分钟预约占位，同批 `subagent` 并行不能突破上限；active 约 30 分钟 TTL + 宿主存活保护不误伤活 child；`schedulingSnapshot` 在 `activeCount > effectiveConcurrency` 时由中文 `hint` 解释并含待启动预约数，摘要去重；`finish_run` 只清本 run/session 的 pending/active 状态；既有 429/WorkBuddy/上下文/额度提示保留（`GATE-16`、`GATE-19`、`SCHED-01`）。
- **通用工作宪法（8 条）**：无条件写入所有子 Agent 的角色卡，自由编队同样生效，是团队最低行为契约。
- **自动启用（v3.3 新增）**：注入的系统提示最高优先级声明——主 Agent 对每次需要实际交付的请求默认直接执行动态编队，自行完成行业识别、标准匹配、方法论选择、任务拆解、成员命名与编队；不得要求用户 @ 或写出任何名字。仅当用户明确说「不需要团队 / 只要简短回答 / 不要创建子 Agent」时才跳过；简单闲聊或单步事实问答可简短直接回答。
- **可见启用标记与自动留痕（v3.3 新增）**：主 Agent 每次实际启动编队时，必须在创建第一个子 Agent 前的用户可见回复开头输出一行 `星阵已启用 · 本次编队：N 名成员（角色1 / 角色2 / …）`，不能只写在内部思考里；同时先调用 `start_run` 再调用 `log_decision` 写入编队决策，使「星阵」面板出现对应运行与日志；未创建子 Agent 的简单问答不输出该标记。
- **编程后自动只读代码审查（v3.4 新增）**：编程任务（新增或修改代码、脚本、配置、补丁）完成并验证后，主 Agent 检查自研代码审查插件 `dsh-plugin-codex-review`。未安装时先询问是否安装并用它做只读审查，用户明确同意后才安装、启用并重载；已安装且已启用时，仅当会话权限为 `danger-full-access`（完全权限）或更高才启动只读审查，若为 `workspace-write`、`read-only`、其他较低权限或无法确认权限，则先询问用户是否使用该插件做只读审查，明确同意后才启动。v3.8 起主 Agent 自身的 `codex_review_start` 被运行时门禁拒绝：须由主 Agent 委派子 Agent 执行 `codex_review_start`，主 Agent 只用 `codex_review_status` / `codex_review_pr_status` 只读轮询；不自动修复、提交、推送、合并或跳过；发现 blocker/high 问题汇报用户并询问是否修复。
- **同一会话多次运行与运行中动态调整（v3.5 新增）**：每次需要实际交付的请求都新建一次运行；目标发生实质变化时先 `finish_run` 再 `start_run`；同一运行内目标调整或收到用户干预时，主 Agent 必须重新规划，并通过 `report_agent`（同名更新 / 新名增补 / `status:"stopped"` 缩编）与 `sync_tasks` 同步成员、模型和任务，不能只写日志。
- **强制并行委派与成员隔离（v3.6 新增）**：可并行的独立子任务必须在同一条助手消息中一次性发起全部 `subagent` 调用（至少 2 名），主 Agent 只做拆解、协调、集成、验收与沟通，不得独自包揽实现而让子 Agent 空闲；会话中历史保留的「可续接」子 Agent 默认空闲、不计入本次团队，每次运行须重新创建或明确续接并绑定；只有实际执行的成员才能上报 `running`，空闲/等待须如实上报。v3.6 起该约束写在提示词中；v3.8 起增加运行时门禁（见下条），主 Agent 亲自执行具体工作的工具会被直接拒绝；v3.9 起 `subagent` 还需本次 `start_run` 委派就绪（见下条），但门禁只覆盖已列出的工具名/模式，未知工具默认放行，也不能保证模型一定把任务委派完整（见 PRD D-17、D-20）。
- **行业识别与标准确认**：`match_standard` 先判断行业并查标准库（8 条内置工作索引 + 用户已确认标准）。库内未命中时，由主 Agent 委派子 Agent 检索权威标准并回报（v3.8 起主 Agent 自身的 `web_search` / `web_fetch` 被运行时门禁拒绝），主 Agent 再通过 `star_report` / HTTP 调用 `propose_standard` 提交草案到面板「待确认标准草案」，**用户明确确认后**才可用 `confirm_standard`（`draftId` + `confirmed: true`）入库。
- **方法论库（Playbooks）**：6 套内置方法论 + 自定义方法论，按目标关键词/行业匹配（v3.10 起由 `methodologyPolicy` 控制自动匹配、自由编队或强制绑定，见上）。`role_card` 合成宪法 + 方法论原则 + 适用标准 + 角色职责 + 交付物 + DoD。
- **实时看板**：主 Agent 通过原生 `star_report` 工具上报运行、子 Agent、任务板与决策（v3.8 起；与本地 HTTP 路由共用同一套校验与持久化，HTTP 路由保留给面板、client 与子 Agent），面板展示模型档位、并发、写范围与日志。演示模式下的插话会真实改变本地演示编队；真实运行的 `intervene`（仅用户面板调用，未对 `star_report` 开放）会写入待处理干预队列并在主 Agent 下一次模型请求的系统提示中注入，主 Agent 通过 `pending_interventions` 轮询、执行后调用 `ack_intervention` 确认；实际是否改变编队仍取决于主 Agent 遵循协议（详见 PRD 第 12 节 D-16）。
- **模型与预算策略弹窗修复（v3.7 新增）**：预算上限、最大子 Agent、最大并发可正常编辑保存（修复打开弹窗后轮询覆盖草稿的问题）；三档模型档位改为从 DSH 实际模型目录下拉选择（`modelController.catalog`），不再手填模型 ID。Host 启用子 Agent 模型选择时只允许 `subagentModelSelection.allowedRoutes` 白名单内的路由，校验失败禁止保存；Host 未启用时仍可查看完整目录并保存档位偏好，但提示词明确要求主 Agent 不要向 `subagent` 传 `provider/model/reasoning_effort`，子 Agent 继承父 Agent 路由。提示词按 Host 实际状态生成，避免在未启用时误导模型。角色/成员偏好、模型范围、预算护栏等原型规划项仍未落地到插件，详见 PRD D-18。
- **运行护栏**：`maxAgents` 服务端硬上限（1–32，默认 8）；`maxConcurrent`（1–8，默认 4）自 v3.11 起同时参与运行时并发门禁（按 `subagent/start` / `subagent/end` 活动计数；WorkBuddy 路由有效并发 `min(maxConcurrent, 2)`，其他 `maxConcurrent`，不新增配置字段；事件状态未知或缺失 fail-open）；**并发额度为插件进程级、跨会话共享：`maxConcurrent` 不是每会话配额，A/B 两个会话各 1 个子 Agent 同时运行时共享同一个上限，第三个跨会话调用会被 `MY_TEAMS_CONCURRENCY_LIMIT` 拦截**（回归 `SESS-CONC-01`）；`budgetK`（5–1000，默认 100）为提示词建议值（运行期预算阻断/提示仍未实现），保存时三者均严格整数校验，非法拒绝并提示；`methodologyPolicy` 控制 `start_run` 的方法论绑定行为：`smart` 智能选择/自动匹配（命中绑定、未命中回退）、`free` 默认不自动匹配、`bind` 必须绑定（匹配不到或 `autoMatch:false` 且无显式 `playbookId` 时拒绝）；旧 `bindPlaybookByDefault:true` 兼容映射为 `bind`，旧状态缺省或 `false` 映射为 `smart`。`modelTiers` 在 Host 启用子 Agent 模型选择时由提示词引导主 Agent 显式传给 `subagent`，未启用时仅保存为偏好并在提示词中标注尚未生效。v3.11 的事件驱动调度契约与已知边界见 PRD §12.4。
- **v2 兼容**：静态名册、单队/多队激活、导入导出、`@提及` 全部保留；已激活名册只在用户显式写出 `@TeamName` / `@member-name` 时参与路由，其余请求一律走自动动态编队；`import` 导入名册时保留 v3 策略/标准/方法论/运行记录；`reset` 需 `confirm: true` 二次确认。

## 运行时委派门禁与 `star_report`（v3.8）

v3.8 起星阵不只靠提示词约束「主 Agent 只调度」，而是在 Host 侧加了运行时硬门禁：

- **判定逻辑**：`ctx.on('tools/pre-execute', ...)` 与 `ctx.inject(['tools'], c => c.tools.guard(...))` 共用 `evaluateToolGate()`。仅当 `subagents.rootOf(exec.agent) === exec.agent`（根 Agent）且工具被 `classifyTool()` 分类为 `deny` 时拒绝；子 Agent 调用放行；`exec.agent` 缺失、`subagents` 服务缺失或 `rootOf` 抛错时默认放行（宁可漏拦，不误伤）。`tools.guard` 是单调兜底，防止其他插件更早短路 `pre-execute` 放行。`isRootAgentCall(ctx, agent)` 同时用于 `star_report` 工具入口的仅根 Agent 校验（无法判定调用方时拒绝上报）。
- **拒绝返回**：`{ kind: 'deny', reason, info: { name: 'MyTeamsDelegationGateError', code: 'MY_TEAMS_ROOT_DELEGATION_REQUIRED' } }`，`reason` 固定为：`工具 "xxx" 已被星阵运行时门禁拦截：星阵要求主 Agent 只做调度、拆解、委派和验收，不得亲自执行具体工作。请调用 subagent / subagent_fork 把具体工作交给子 Agent，并把「具体任务 / 验收标准」写进委派；状态上报请使用 star_report 工具（它是主 Agent 唯一允许的星阵状态上报通道）。`
- **主 Agent 被拒绝的工具（仅根 Agent）**：
  - 文件写入/编辑：`write`、`edit`、`apply_patch`、`multi_edit`、`write_file`、`edit_file`、`create_file`、`delete_file`、`move_file`、`copy_file`、`patch`、`ops_edit_file`、`ops_write_file`、`ops_apply_patch`、`ops_delete_file`、`ops_move_file`、`ops_copy_file`、`ops_create_file`，以及 `^(write|edit|create|delete|remove|move|copy)_`、`^ops_(write|edit|apply_patch|delete|move|copy|create|rename)(_|$)` 模式；
  - shell / 命令执行：`ops_bash`、`bash`、`shell`、`exec`、`run_command`、`execute_command`、`powershell`、`cmd` 及相关模式；
  - 终端 / 桌面控制：`terminal_open` / `terminal_send` / `terminal_close` / `terminal_signal`、`cua_run_code`、`^cua_`；`terminal_read` / `terminal_list` / `user_terminal_read` / `user_terminal_list` 为只读工具，放行；
  - 联网搜索/抓取：`web_fetch`、`web_search`、`fetch`、`http_request`、`^web_`、`^browser_`、`^(http|https|curl|fetch)(_|$)`；
  - 代码执行 / 代码审查执行：`run_code`、`execute_code`、`code_interpreter`、`python`/`node`/`repl`、`codex_review_start` / `merge` / `skip` / `cancel` / `pr_start` / `pr_cancel` 及 `^codex_review_`；
  - 其他副作用：`schedule_create`、`schedule_edit`、`schedule_delete`（及 `pause`/`resume` 模式）；插件管理 `plugin_manager`、worktree 切换 `enter_worktree` / `exit_worktree`、终止后台任务 `job_kill`（安装/启用插件、切换 worktree、终止后台任务属于具体执行或副作用）。
- **主 Agent 允许的工具**：`star_report`（仅根 Agent 可调用，见下）、`subagent` / `subagent_fork` / `subagent_codex`、`team_task_*`、`timeline_*`、`send_message`、`wait_agent`、`list_agents`、`list_subagent_models`、`skill`、`present`、`ops_inspect_local_file`、`ops_glob`、`ops_grep`、`ops_status`、`read_image`、`ops_discover_tools`、`job_output`、`job_list`、`terminal_read`、`terminal_list`、`user_terminal_read`、`user_terminal_list`、`windows_mcp_doctor`（只读诊断，不安装/不修复）、`session_search` / `session_event_*` / `session_trace`、`codex_review_status` / `codex_review_pr_status`、`get_goal` / `create_goal` / `update_goal`、`schedule_list` / `schedule_view`；以及模式 `^subagent(_|$)`、`^team_task_`、`^timeline_`、`^session_`、`^list_`、`^get_`、`_(list|get|status|read|view)$`。纯文本回答不调用工具不受影响；未知工具默认放行。
- **失败重新委派**：子 Agent 失败、超时或 429 时，主 Agent 应拆小任务、换子 Agent 或按路由调整模型后重新委派，不得自己接管执行。

### 调度加固（v3.9）

- **委派就绪硬门禁**：`star_report` 的 `start_run` 成功后在当前 root + session（`exec` 能取到 turn 标识时同时绑定该 turn）记录委派就绪（默认 TTL 30 分钟）；根 Agent 的 `subagent` / `subagent_fork` / `subagent_codex` 只有命中有效就绪且对应运行仍为 `running` 才放行，否则返回 `info.name = MyTeamsDelegationReadinessError`、`info.code = MY_TEAMS_START_RUN_REQUIRED` 并提示先调用 `star_report start_run` 再同一条消息内并行派发。跨 turn、TTL 过期、`finish_run` 后、运行被停止后均视为未就绪；`finish_run` 只清理对应运行的 readiness。
- **0 子 Agent 运行保护**：`star_report finish_run` 发现目标运行仍为 `running` 且已登记成员为 0 时返回失败并提示先通过 `subagent` 创建子 Agent 并 `report_agent` 登记；HTTP/面板的 `finish_run` 仍可用于中止空运行。
- **429 感知调度**：Host `tools/result` 观察到 `subagent` / `spawn` / `send` 类工具最终失败且文本命中 `429` / `rate limit` / `too many requests` / `quota exceeded` / `额度不足` / `请求过于频繁` 时，为该目标记录 60 秒冷却，降低 `schedulingSnapshot()` 中的建议并发；冷却期内重复唤醒同一目标（`subagent` 或 `send_message`）被 `MyTeamsRateLimitCooldownError` / `MY_TEAMS_RATE_LIMIT_COOLDOWN` 拒绝，其他目标仍放行。**冷却与限流状态按插件进程全局记录（不按会话拆分）**：任一主 Agent 的 429 会降低所有会话的 `effectiveConcurrency` 并出现在 `delegation.scheduling.hint`，同成员复用也受该进程级冷却影响；不同 provider/model 的 `routeCooldowns` 只影响对应路由，其他路由的成员仍可派发。会话隔离只作用于运行、成员、任务与面板视图，不隔离进程级 429 冷却。
- **提示词与文档一致**：v3.11 的 `sectionText()` 版本锚点为 `## 星阵 · 动态编队协议（v3.11 · 自动启用）`；v3.9–v3.10 的前置指令原文仅作为历史记录保留（完整旧锚点清单见 PRD §12.4.2 / 测试用例 14G.1，完整当前提示段请用 `preview` 或只读 `GET /plugins/my-teams/state` 获取）：

```text
## 星阵 · 动态编队协议（v3.11 · 自动启用）
```
- **状态与面板**：`GET /plugins/my-teams/state` 返回 `protocolVersion: "3.11"`、`currentRunId`、`roster`（`currentMembers` / `historyMembers`）、`delegation`（`readiness` / `scheduling`）；`runs[]` 每项带 `isCurrent`、`memberScope`、`agentCount`（v3.10 起还带 `methodologyPolicy` 快照，取值 `smart` / `free` / `bind`；旧运行缺省为 `null`，旧运行不补写快照）。`client.js` 实时编队页只把本次运行成员计入指标，历史成员单独列为「历史成员（不计入本次运行）」，本次运行 0 成员时显示告警。`client.js` 对旧 `state`（无 `roster` / `currentRunId`）自动回退计算，不影响旧状态文件。

### 智能方法论策略（v3.10）

- **字段与默认值**：`policy.methodologyPolicy` 取 `'smart' | 'free' | 'bind'`，默认 `'smart'`；`normalize` 归一化时兼容旧字段：`methodologyPolicy` 为合法值时以其为准；否则 `bindPlaybookByDefault === true` 映射为 `'bind'`，旧状态缺省或 `false` 映射为 `'smart'`。`policy.bindPlaybookByDefault` 保留为派生兼容字段（`methodologyPolicy === 'bind'` 时为 `true`）。
- **三策略 `start_run` 语义**（未显式指定 `playbookId` 时）：

  | 策略 | 默认是否自动匹配 | 命中 | 未命中 | `autoMatch:false` |
  | --- | --- | --- | --- | --- |
  | `smart` 智能模式（默认） | 是（`autoMatch !== false`） | 绑定方法论（置信度照旧，`playbookSource:"matched"`） | 回退自由编队（`playbookId:null`） | 不匹配，按自由编队启动 |
  | `free` 自由编队 | 否，除非显式 `autoMatch:true` | 显式要求时绑定方法论 | 自由编队，通用工作宪法生效 | 不匹配，自由编队 |
  | `bind` 绑定方法论 | 是（`autoMatch !== false`） | 绑定方法论 | **拒绝**并提示选择方法论/调整策略 | **拒绝**并提示选择方法论/调整策略 |

  显式 `playbookId` 时始终以用户指定为准（`playbookSource: "user"`、`confidence: null`），任何策略均放行；决策与日志仍不输出「置信度 null」。每次运行创建时在 `run.methodologyPolicy` 记录本次策略快照（旧运行缺省 `null`）。
- **`update_policy`**：接受 `methodologyPolicy`；若同时传合法 `methodologyPolicy` 与旧 `bindPlaybookByDefault`，以 `methodologyPolicy` 为准；仅传旧布尔时 `true` → `bind`、`false` → `smart`；非法或缺失 `methodologyPolicy` 时按旧布尔映射回退，并始终把 `bindPlaybookByDefault` 同步为 `methodologyPolicy === 'bind'`。
- **提示词**：`sectionText()` 版本锚点为 `## 星阵 · 动态编队协议（v3.10 · 自动启用）`；主 Agent 流程第 3 步改为依据任务目标、复杂度、跨角色协作需要，先调用 `match_playbook`（并按第 2 步 `match_standard`）智能选择匹配方法论或自由编队，不得牵强套用，也不得要求用户选择，用户显式 `playbookId` 时以用户指定为准；护栏行追加 `方法论策略：<文案>；<策略指导>`，方法论库标题为 `### 方法论库（主 Agent 依据任务目标、复杂度、跨角色协作需要，…）`。三策略文案与指导见 `POLICY_LABELS` / `POLICY_GUIDANCE`；`state.protocolVersion` 为 `"3.10"`。
- **面板**：`client.js` 的 `policyValueOf()` 兼容读取旧策略（缺 `methodologyPolicy` 时 `bindPlaybookByDefault === true` → `bind`，否则 `smart`）；「⚙ 模型与预算」下拉三选项为 `smart` 智能模式（根据任务情况智能选择）/ `free` 自由编队（不强制绑定，宪法生效）/ `bind` 每次运行必须选一套方法论，保存时同时提交 `methodologyPolicy` 与派生的 `bindPlaybookByDefault`。
- **live 运行视图修复**：`deriveLiveView(view, active)` 在无演示 view 时以当前真实运行作为 `liveRun`，`deriveViewStatus(view, liveRun)` 用它推导状态；真实 `running` 运行（含 2 名成员）不再误显示「尚未启动编队」，目标/决策/成员数取真实运行，0 成员运行仍告警（自动化 `LIVE-01` / `LIVE-02`）。
- **已知边界**：`smart`/`bind` 的「匹配不到」判定仍基于既有 `matchPlaybook` 置信度阈值与规则匹配；智能选择是否合理仍取决于主 Agent 遵循提示词（见 PRD D-21）。`bind` 拒绝文案中的「策略设置」为旧称，面板入口现为「⚙ 模型与预算」，文案统一待实现侧后续处理。

### 高效调度（v3.11 已实现）

> **状态**：v3.11.0「高效调度」提交链为 `1ef14e7` → `a50efa0` → `cee5368` → `4aff96b` → `36d8b15`（package 3.11.0；`4aff96b` 为 `fix(v3.11): 多会话运行隔离与面板会话归属修复（task-33）`，父 `cee5368`，仅改 index.js/client.js/两个测试文件，+488/-35）。`36d8b15` 的验收修复已提交并推送；**后续 `424f7e7` 已提交并推送 `origin/release/v3.7.0`**：SESS-CONC-01/02/PANEL 锁定进程级并发与 429 冷却共享、无归属失败记录不猜 `currentRun`（UNOWNED-01）、trimMap 优先淘汰过期记录保护未过期预约（SCHED-02）、GATE-14/15 fixture 显式归属。本节当前口径以 `424f7e7` 为准，历史 48/50/54 计数保留。PRD v1.12 的规划记录与测试用例 14G.1 的基线实测是 2026-12-31 当日较早的历史记录，已在 PRD v1.19 与测试用例 14G 更新为已实现实录。

#### P0 已实现

- **`idle` 状态持久化（IDLE-01）**：`report_agent` 的 `status` 接受 `idle` 并原样保存到运行成员状态与磁盘（不再静默归为 `running`）；`running` / `idle` 可往返切换，未知状态仍归 `running`；不新增 `tier` 字段，任务状态不受影响。
- **提示段 v3.11（PROMPT-02）**：标题为 `## 星阵 · 动态编队协议（v3.11 · 自动启用）`；在干净隔离的提交 `6c5d78c`（BEFORE，v3.10.1）与 `1ef14e7`（AFTER，v3.11.0）导出中用固定最小 fixture 复测：`promptSection.text()` 与 `preview.promptText` 全等，BEFORE **9813 字符 / 84 行** → AFTER **7729 字符 / 87 行**，减少 **2084 字符 / 21.24%**，满足 ≤9000、降幅 ≥20% 与严格目标 `floor(9813×0.8)=7850`。上述 7729 是 PROMPT-02 固定 fixture 验收值；实际运行态 `promptText` 随持久化 state 变化，历史 10:15:51 live state 只读观测 **9876** 字符仅为历史 live 值，不是固定 fixture 基线，也不作为断言值。保留全部 **17 项旧锚点**与高效调度规则（先拆解 DAG/单写者、六要素委派简报、空闲成员显式绑定、上下文卫生、避免过度编队、429 冷却降并发/调整档位、`CONTEXT_WINDOW_EXCEEDED` 改派新 `subagent` 与精简简报、`MY_TEAMS_RATE_LIMIT_COOLDOWN` 等）；不含旧版本标题字样。旧版本断言已参数化：`PROMPT-01`、`GATE-08`、`ORCH-01`、`POLICY-01`、`POLICY-05` 从 `PROTOCOL_VERSION`/`PROMPT_TITLE_RE`/`LEGACY_PROTOCOL_VERSIONS` 派生，并新增 `PROTOCOL-CONTRACT` 校验 `package.json` 与导出常量一致。
- **WorkBuddy 有效并发常量（GATE-12）**：路由 `workbuddy` / `workbuddy-global`（按 `lastRoute` 判定）有效并发 `min(policy.maxConcurrent, 2)`，其他路由为 `policy.maxConcurrent`；不新增配置字段。
- **`starReportText` 精简（STAR-01）**：成功摘要不再拼接完整 readiness `children` 或 `scheduling.cooldowns` JSON，保留紧凑的委派就绪、429 冷却数、建议并发、当前运行/成员/任务计数等必要摘要；错误/冲突的 `message` 保留。

#### P1 已实现（事件驱动、fail-open）

- **turn 级委派门禁（GATE-11）**：订阅 `ctx.on('session/event')`，由 `handleSessionEvent` 消费 `turn/start`、`tool/call`、`turn/end` 关联 root、session、turn、callId；只有当前 turn 的 `start_run` 就绪才放行根 Agent 的 `subagent` 调用，上一 turn 的就绪不授权本 turn，turn/end 清理；无法关联事件时 fail-open。未就绪返回 `info.name = MyTeamsDelegationReadinessError` / `info.code = MY_TEAMS_START_RUN_REQUIRED`。
- **运行时并发上限（GATE-12）**：订阅 `subagent/start` / `subagent/end` 维护活动计数；达到有效并发上限拦截新 `subagent`，返回 `MyTeamsConcurrencyLimitError` / `MY_TEAMS_CONCURRENCY_LIMIT`（含 activeCount、limit、baseConcurrency、effectiveConcurrency、workbuddy、agent）；仅收到 `subagent/start` 后活动计数已知时生效，状态未知或事件缺失 fail-open；`state.delegation.scheduling` 暴露 `activeSubagents` / `activeTracking`。**`active` / `pendingSlots` / `baseConcurrency` 属于插件进程级全局状态，跨会话共享同一 `policy.maxConcurrent` 额度**：A 会话与 B 会话各自 1 个子 Agent 只占满 2 个全局槽，不按 sessionId 各算 2 个；第三个调用无论来自哪个会话都会被共享上限拒绝（`SESS-CONC-01`），释放任一槽后其他会话立即可用。
- **模型层 429 冷却（GATE-13）**：订阅 `agent/request-finish`，`failure.code === "RATE_LIMIT"` 或 HTTP status 429 按 provider/model 路由与成员记录冷却 **60 秒**（`RATE_LIMIT_COOLDOWN_MS`），冷却内对同一目标 `send_message` 返回 `MyTeamsRateLimitCooldownError` / `MY_TEAMS_RATE_LIMIT_COOLDOWN`（附 agent、retryAt、expiresAt、source）；新 `subagent` 放行并提示降并发/调整档位；`ACCOUNT_QUOTA` / `QUOTA_EXCEEDED` 等额度类只记提醒、不记 60 秒限流冷却；name 与 childId 正确配对；旧 `tools/result` 文本观察作为兼容兜底保留。**模型层 429 冷却与 `routeCooldowns` 同样是插件进程级、跨会话共享：A 会话的成员触发后，B 会话复用同名成员也会被 `MY_TEAMS_RATE_LIMIT_COOLDOWN` 拒绝，其他成员/路由仍放行**（`SESS-CONC-02`）；会话隔离只作用于 run/roster/readiness/任务板，不隔离进程级并发额度或 429 冷却。
- **上下文超限与互不覆盖（GATE-14 / GATE-15）**：`failure.code === "CONTEXT_WINDOW_EXCEEDED"` 或 HTTP 400 且文本命中上下文超限时标记 `contextExhausted`（TTL **30 分钟**，`CONTEXT_EXHAUSTED_TTL_MS` 或 `finish_run` 清理）；后续复用该成员的 `send_message` 被拒绝并返回 `MyTeamsContextExhaustedError` / `MY_TEAMS_CONTEXT_EXHAUSTED`（提示改派新 `subagent` 并压缩简报），新 `subagent` 放行；429 冷却与上下文超限分记录、互不覆盖，各自 TTL 独立；429 与上下文超限同时命中时优先按上下文超限拒绝；未知/无法配对事件 fail-open。
- **面板与状态（PANEL-02）**：`stateView` 的 `delegation.scheduling` 派生快照（`schedulingSnapshot()`）字段包括 `baseConcurrency`、`effectiveConcurrency`、`concurrencyLimit`、`activeCount`、`activeSubagents`、`activeTracking`、`workbuddy`、`lastRoute`、`cooldowns`、`routeCooldowns`、`routeCooldownCount`、`contextExhausted`、`contextExhaustedCount`、`quotaNotices`、`quotaNoticeCount`、`events`、`totalRateLimits`、`lastRateLimitAt`、`hint`；旧 state 缺 `scheduling` 时回退不崩溃。live 面板以 `.mtp-sched-summary`（`role="status"`）展示 `建议并发 X/Y · 429 冷却 N 项 · 上下文超限 M 项`（如 `建议并发 2/4 · 429 冷却 1 项 · 上下文超限 1 项`）；成员卡状态显示 `idle` →「空闲」、running →「运行中」、冷却中 →「429 冷却」、上下文超限 →「上下文超限（不可复用）」；历史成员不计入本次运行；**零成员 running 运行的新增「待命」状态标签与既有「0 名子 Agent」告警并存**（主控 pill 显示「待命」，告警仍提示尚未委派子 Agent）；仅真实视图读取服务端 `delegation.scheduling`，演示视图使用原型内部演示数据（不等同于真实调度）。

#### 兼容性、边界与实测

- 不新增 policy 配置字段；`budgetK` / `maxAgents` / `maxConcurrent` / `methodologyPolicy`、旧 `bindPlaybookByDefault`、schema v6 与 `star_report` 16 个开放动作均不变；HTTP 路径兼容；旧运行/旧 state 缺 `scheduling` 回退不崩溃；不改变任务状态与既有回归预期（`TASKS-*`、`MIRROR-*` 不属于 v3.11 提交，不计入本版计数）。
- **验收实测（提交 `424f7e7`，2026-12-31，临时隔离目录运行 `npm test`）：主干 **75 tests / 75 pass / 0 fail / 0 skipped**（`regression` 28 + `delegation-gate` 37 + `finish-attribution` 1 + `task-mirror` 9）；其中主口径 **66 条** = `regression` 28 + `delegation-gate` 37 + `finish-attribution` 1（UNOWNED-01）；额外并行套件 `constitution` 7/7、`constitution-ui` 8/8、`playbook-style` 3/3（共 18 条，不计入 66 条主计数；`npm test` 共 93 条）。历史隔离口径保留：`36d8b15` 61/61；`1ef14e7` 48 条（23+25）；`cee5368` 50 条（23+27）；`4aff96b` 54 条（25+29）。`TASKS-*`、`MIRROR-*` 等并行内容不计入主计数。
- 版本断言常量化：`PROMPT_TITLE_RE` 由 `PROTOCOL_VERSION` 派生、`LEGACY_PROTOCOL_VERSIONS` 过滤当前版本，新增 `PROTOCOL-CONTRACT` 校验 `package.json`、导出常量、提示标题与旧版本标题互斥；`PROMPT-01`、`GATE-08`、`ORCH-01`、`POLICY-01`、`POLICY-05` 原行为断言均保留，旧 39 条测试在 v3.11 上由旧硬编码 34/39 变为按版本契约全绿。
- **进程级并发与 429 冷却（task-8 语义锁定，`424f7e7` 已提交）**：不按会话拆分并发额度；A、B 两会话各 1 个子 Agent 共享 `maxConcurrent` 上限，超限调用返回 `MY_TEAMS_CONCURRENCY_LIMIT`、共享 `hint` 在 `activeCount > effectiveConcurrency` 时提示等待/复用/降并发，A/B 面板从同一 `delegation.scheduling` 渲染一致摘要（`SESS-CONC-01`、`SESS-CONC-PANEL`）。模型层 429 与路由冷却跨会话共享，A 成员冷却期内 B 复用同名成员被拒（`SESS-CONC-02`）。无 child/parent/readiness/成员归属的失败记录仅保留进程级，不猜测全局 `currentRun`，A 会话 `finish_run` 不误清 B 会话（`UNOWNED-01`）；`trimMap` 容量淘汰优先清过期记录、保护未过期 pending/active（`SCHED-02`）；会话隔离仅作用于 run/roster/readiness/任务板，不改变进程级额度语义。
- 当前边界：提示段压缩与模型层事件只作用于新的事件/路径，旧 `tools/result` 观察仍是兼容兜底；事件上报缺失、无法关联 turn/callId/route 时仍可能漏拦（fail-open 设计）；`budgetK` 运行期阻断仍未实现；真实浏览器视觉走查与真实会话端到端仍属手工探索项，不计入自动化通过。

### `star_report` 原生工具

主 Agent 唯一允许的星阵状态修改通道（`host: "independent"`，`parameters.required = ["action"]`，`additionalProperties: true`），直接复用 `applyTeamAction` 的校验、冲突检测与持久化，参数与 `POST /plugins/my-teams/team` 的 payload 对齐；返回紧凑文本（不回传完整 `state` / `promptText`）；v3.11 起 `starReportText` 成功摘要进一步精简（不再拼接 readiness `children` 或 `scheduling.cooldowns` JSON，保留必要摘要与错误/冲突 message），失败时提示原因与冲突。

**仅主 Agent（根 Agent）可调用**：工具入口 `execute(args, exec)` 用 `isRootAgentCall(ctx, exec?.agent)` 判定；子 Agent 或无法判定调用方（无 `agent` / 缺 `exec`）时返回固定文本「星阵上报失败：仅主 Agent 可调用 star_report；请将结果直接回报给父 Agent，不要自行修改星阵运行状态。」且不改变状态、不抛异常。子 Agent 应把结果作为普通回复回报给父 Agent。同步辅助函数 `starReport(args)` 仍保留用于单测与内部逻辑（同样强制 `log_decision` 为 `system`）。

开放动作（16 个）：`list`、`preview`、`v3`、`match_playbook`、`match_standard`、`role_card`、`propose_standard`、`confirm_standard`、`start_run`、`report_agent`、`report_task`、`sync_tasks`、`log_decision`、`finish_run`、`pending_interventions`、`ack_intervention`。**未开放**：`intervene`（仅用户面板）、`update_policy`、`save_playbook` / `delete_playbook`、`add_standard` / `reject_standard` / `delete_standard`、`create_team` / `update_team` / `delete_team` / `activate` / `deactivate` / `set_mode` / `import` / `reset` 等；调用未开放动作返回失败并列出可用动作。

参数：`action`、`goal`、`playbookId`、`workspaceHint`、`industryId`、`autoMatch`、`runId`、`name`、`role`、`task`、`model`、`effort`、`status`、`tokens`、`scopes`、`decision`、`tasks`、`text`、`summary`、`id`、`title`、`owner`、`dep`、`scope`、`standard`、`draftId`、`confirmed`、`standardIds`、`roleName`、`baseUpdatedAt`（含义与 HTTP 路由同名参数一致）。`log_decision` 不接受外部 `kind`：经 `star_report` 或直接 `starReport()` 调用都强制 `kind:'system'`，传入 `kind:'user'` 会被覆盖，不能伪造用户日志；`kind:'user'` 日志只由用户在面板发送干预产生。工具说明中已补充 `report_task`、仅根 Agent 可调用与 `log_decision` 忽略 `kind:'user'`。

主 Agent 调用示例（工具参数，不再是 bash/curl）：

```json
{ "action": "start_run", "goal": "为插件补充运行时门禁文档", "playbookId": "software-engineering" }
{ "action": "report_agent", "name": "docs-writer", "role": "文档", "task": "更新 README/PRD/测试用例", "status": "running", "scopes": "README.md, PRD.md, 测试用例.md" }
{ "action": "sync_tasks", "tasks": [ /* team_task_list 完整快照 */ ] }
{ "action": "log_decision", "text": "……" }
{ "action": "finish_run", "summary": "……" }
```

HTTP 路由 `POST /plugins/my-teams/team` 与 `GET/POST /plugins/my-teams/state` 继续保留，供面板、`client.js` 与子 Agent 使用，并与 `star_report` 读写同一份状态（自动化测试 `REPORT-04` 验证兼容）；`star_report` 工具本身仅根 Agent 可调用（自动化 `REPORT-05` 验证子 Agent / 无 agent / 缺 `exec` 被拒且状态不变）。

### 已知边界与风险

> **v3.11.0 已实现边界**：高效调度（IDLE-01、GATE-11~19、PANEL-02、STAR-01、PROMPT-02、PROTOCOL-CONTRACT、SCHED-02、SESS-CONC-01/02/PANEL、UNOWNED-01 等）已在提交 `424f7e7` 验收，主干 **66/66**（regression 28 + delegation-gate 37 + finish-attribution 1）；事件缺失/状态未知 fail-open、`budgetK` 运行期阻断未实现、真实浏览器/真实会话走查仍为手工探索项，详见 PRD §12.4 / D-25（已解决）与测试用例第 14G 节。

- 门禁只覆盖当前已列出的工具名/模式（含第二轮加固新增拒绝的 `plugin_manager`、`enter_worktree`、`exit_worktree`、`job_kill` 与新增放行的只读 `ops_discover_tools`、`job_output`、`job_list`、`terminal_read`、`terminal_list`、`user_terminal_read`、`user_terminal_list`、`windows_mcp_doctor`）；**未知工具默认放行**，`mcp__*` 写操作仍未覆盖，可按需在 `DENIED_TOOL_PATTERNS` 补充。
- 若其他插件更早短路 `tools/pre-execute`，`tools.guard` 仍会兜底拒绝；但门禁不替代宿主权限控制，也不是安全沙箱。
- `exec.agent` 缺失、`subagents` 服务缺失或 `rootOf` 抛错时门禁放行（宁可漏拦，不误伤）；但 `star_report` 工具入口遇到同样情况会拒绝上报（仅根 Agent 可调用，无法判定视为非根）。
- 运行时门禁需重载/重启插件后生效；子 Agent 不受限；主 Agent 仍可只读检查结果与使用调度/验收工具；简单问答/纯文本不受影响。
- 门禁只拦截主 Agent 亲自执行具体工作，不保证主 Agent 一定把任务委派完整；子 Agent 的具体执行工具不受限（子 Agent 仍不能调用 `star_report`，也不能伪造 `kind:'user'` 日志）；提示词与门禁是两层约束（见 PRD D-17）。

## 版本演进：v3.11.0 从规划到实现（`36d8b15` 与 `424f7e7` 均已提交）

- 2026-12-31 早先的 PRD v1.12 / README 曾把「高效调度」登记为规划目标（尚未实现/不计入 39 条）；该历史记录保留在 PRD §12.4 文档修订说明与测试用例 14G.1 的基线实测中。
- 提交链 `1ef14e7` → `a50efa0` → `cee5368` → `4aff96b` 完成了 v3.11.0 初始实现与多会话隔离修复（历史实跑 48/50/54）；`36d8b15` 的验收修复已提交并推送；**后续 `424f7e7` 已提交并推送 `origin/release/v3.7.0`**：进程级跨会话并发/429 冷却语义（`SESS-CONC-01/02/PANEL`）、无归属失败不猜 `currentRun`（`UNOWNED-01`）、`trimMap` 过期优先淘汰保护未过期预约（`SCHED-02`）、GATE-14/15 fixture 显式 `parentSessionId` 归属；严格会话归属（`readinessRunForSession`/`recordDelegationStart`/`turnGate`/`pullLiveBoardTasks`/`sectionInterventionRun`/`consumeSubagentSlot`）、`GATE-16~19`、`RUN-02/03`、`HIGH-1/LOW-1`、pendingSlots 2 分钟预约与 active 30 分钟宿主存活保护、`finish_run` 本 session 清理、摘要去重、PROMPT-02 固定 fixture 9813→7729/87（21.24%）与旧版本断言参数化（`PROTOCOL-CONTRACT`）。`424f7e7` 主干 **66/66**（regression 28 + delegation-gate 37 + finish-attribution 1）；`npm test` 共 93 条（额外 task-mirror 9、constitution 7、constitution-ui 8、playbook-style 3）；历史 `36d8b15` 61/61。
- 原型 `prototype.html` 的 v3.11 调度演示仍标注「仅原型演示」，使用自身启发式演示数据，不消费真实 `state.delegation.scheduling`；真实插件行为以本节与 PRD §12.4 的实现为准。

## 管理面板

左侧栏点击「星阵」进入（面板标题「星阵」，副标题「AI 动态编队 · 自动启用 · 实时可观测」），顶栏与页面布局对齐 `prototype.html`：左侧为页面区，右侧常驻「编队决策日志」与干预输入框。左侧菜单「星阵」入口图标由 `client.js` 内联的 `ICON_SVG` 渲染（星阵徽章：深靛蓝→紫罗兰渐变圆角底 + 发光层 + 白色四芒主星 + 斜向椭圆轨道 + 两颗白色卫星星点，与 [`icon.svg`](./icon.svg) 同源，仅渐变 id 加 `xz-icon-` 前缀），经 `Icon` 组件以 data URI `img` 输出（默认 18px、`alt=""`、`aria-hidden="true"`）；`sidebar.panellist` 注册仍使用 `Icon`。只替换 `icon.svg` 不会改变侧栏图标，需改 `client.js` 的 `ICON_SVG` 并重载插件/刷新页面后生效。

| 标签 | 内容 |
| --- | --- |
| 实时编队 | 目标横幅、5 项指标（存活子 Agent / 任务进度 / 模型档位 / 累计 Token / 预算消耗）、编队总控、子 Agent 卡片（状态/任务/模型档位/用量/写范围）；内置「播放编队演示」「暂停」「重置」，支持向团队插话干预（演示与真实运行均可） |
| 任务板 | 共享任务板表格：任务、状态、负责人、使用模型、依赖与写范围 |
| 蓝图与历史 | 6 套内置方法论 + 自由编队的可选蓝图卡片；历史团队运行列表与「运行报告」弹窗（目标、决策、子 Agent、任务板、日志） |
| 标准库 | 行业识别（可手动指定行业）、待确认标准草案（确认/驳回）、已确认标准库、手动新增标准 |
| 方法论库 | 查看宪法、浏览内置与自定义方法论、预览角色卡、新建/删除自定义方法论 |
| 静态名册 | v2 团队激活/停用、@提及复制、JSON 导入导出、恢复默认（二次确认） |

顶栏右侧提供「⚙ 模型与预算」弹窗（`maxAgents`、`maxConcurrent`、`budgetK`、默认方法论策略（智能模式 / 自由编队 / 绑定方法论）、三档模型路由）与「＋ 新建团队」弹窗（目标输入、方法论选择、快速目标、启动编队）。预算输入框提示范围 5–1000，单位 k token（如 100 = 100k token = 100,000 token），须为整数；服务端严格校验，非法输入在弹窗内就地显示错误且不保存。

> **v3.10.0 补丁（D-22）**：`update_policy` 保存仅在 `res.ok === true` 时刷新草稿，失败/冲突不覆盖用户输入；`baseUpdatedAt` 过期冲突时用响应中最新的 `state.updatedAt` 自动重试一次（仍失败才提示并保留草稿）；保存按钮 `disabled: busy || blocking` 不再被 `/models` 加载或失败阻塞，Host 未启用模型选择时预算/护栏/策略可正常保存，已启用时仍校验路由白名单。

> **v3.10.0 补丁（D-23）**：修复左侧菜单仍显示旧双人剪影的问题。根因是 `client.js` 的 `ICON_SVG` 硬编码旧图标，而 `Icon` 组件与 `sidebar.panellist` 注册都使用它；现已将 `ICON_SVG` 替换为与 `icon.svg` 同源的星阵徽章内联 SVG（移除旧剪影特征，渐变 id 加 `xz-icon-` 前缀），`Icon` 默认 18px、`alt=""`、`aria-hidden="true"` 与注册方式不变。刷新页面或重载插件后生效；自动化 `ICON-01` 覆盖源码契约，实现侧已用真实 data URI 在 Chrome headless 以 18px/36px 渲染确认徽章各元素清晰可辨（暗底/白底），真实界面视觉走查 `ICON-M01` 待执行（详见 PRD v1.10 D-23）。

> **v3.10.1 补丁（D-24，2026-12-31）**：`update_policy` 对 `budgetK`（5–1000）、`maxAgents`（1–32）、`maxConcurrent`（1–8）做严格整数校验（Number 整数或纯数字字符串；`2000/0/150.5/''/100000/'abc'/4/1001/-5/true/null` 等拒绝），任一字段非法返回 `ok:false` + 精确提示（如「预算上限需为 5–1000 的整数（单位 k token）。」），不 commit、不写盘、`state`/`updatedAt` 不变、同请求不部分落库；合法输入写入并同步提示词。面板新增 `budgetErrorOf()` 在 `savePolicy()` 发请求前预校验预算，非法时 0 次 POST、弹窗不关、草稿不改；预算输入增加 `step:1` 与 `aria-label`，提示「预算上限范围 5–1000，单位 k token（如 100 = 100k token = 100,000 token），须为整数，保存后立即生效」；错误显示在弹窗内（`.mt3-err.mtp-modal-err`，`role="alert"`，desc 之后），`openPolicy()` 清空旧错误，轮询在弹窗打开期间不再清空错误；`api()` 保留草稿保护与 409 最多自动重试一次（未扩大次数），重试仍失败在弹窗内显示「配置已在别处更新」并保留草稿，可再次点击保存。自动化新增 `BUDGET-04~06`；`npm test` 39/39（regression 22 + delegation-gate 17）。真实浏览器走查待执行。

## 原型预览

`prototype.html` 是独立的高保真交互原型，直接用 Chrome / Edge 打开即可（不依赖 DSH 运行环境）。它包含完整 6 个页面与弹窗、两套可播放的演示脚本（软件开发 / 市场调研）以及可点击的筛选、搜索、确认、导入导出、插话干预等交互：

- 实时编队：目标横幅、5 项指标、子 Agent 卡片、详情弹窗、演示播放 / 暂停 / 重置、插话干预（切换经济档、增补安全审查、暂停 / 恢复扩编）。
- 任务板：状态筛选、关键词搜索、任务表格。
- 蓝图与历史：7 张可选蓝图、3 条历史运行与运行报告弹窗。
- 标准库：行业识别与手动切换、草案确认 / 驳回、已确认标准移除、手动新增。
- 方法论库：通用工作宪法、6 套内置 + 自定义方法论、角色卡预览、新建 / 删除自定义方法论。
- 静态名册：激活开关、@ 团队 / 成员复制、JSON 导入导出、恢复默认（二次确认）。
- 策略弹窗（v3.10）：默认方法论策略为智能模式 / 自由编队 / 绑定方法论三选项，说明文案随选项切换；新建团队弹窗的「自动匹配」选项标签、提示文案与护栏标签按当前策略生成，目标横幅显示策略胶囊；兼容旧 `bindPlaybookByDefault`。
- 调度状态演示（v3.11，仅原型演示）：标题/徽标/协议弹窗同步为「v3.11.0 高效调度」；内置模拟 429 冷却、上下文超限、历史成员隔离与调度摘要展示，数据为原型启发式演示，不读取真实插件 `delegation.scheduling`（真实实现见 PRD §12.4）。

页面截图：`prototype-preview.png`（实时编队）、`prototype-tasks.png`、`prototype-blueprints.png`、`prototype-report.png`、`prototype-standards.png`、`prototype-methods.png`、`prototype-roster.png`、`prototype-newteam.png`、`prototype-research.png`。

## 数据结构（schema v6）

持久化在 `~/.dsh/my-teams.json`，写入采用文件锁 + 临时文件 + 原子重命名。内置标准为 `origin: "builtin"`、`confirmedByUser: false`（随插件启用，非用户确认）；仅用户确认或手动新增的外部标准才是 `confirmedByUser: true`。主要字段：

```json
{
  "version": 6,
  "mode": "single",
  "activeTeamIds": [],
  "teams": [],
  "policy": {
    "maxAgents": 8, "maxConcurrent": 4, "budgetK": 100,
    "methodologyPolicy": "smart",
    "bindPlaybookByDefault": false,
    "modelTiers": { "strong": "...", "standard": "...", "economy": "..." }
  },
  "constitution": [],
  "customPlaybooks": [],
  "customStandards": [],
  "pendingStandards": [],
  "runs": [],
  "updatedAt": "2026-12-30T10:00:00.000Z"
}
```

`policy.methodologyPolicy` 取值 `smart` / `free` / `bind`，默认 `smart`；旧 `bindPlaybookByDefault:true` 映射为 `bind`，缺省或 `false` 映射为 `smart`；`bindPlaybookByDefault` 保留为派生兼容字段（`methodologyPolicy === "bind"`）。`run` 新增 `methodologyPolicy` 快照（旧运行缺省 `null`）。`GET /plugins/my-teams/state` 另外返回 `protocolVersion: "3.11"`、`playbooks`、`standards`、`industries`、`promptText`（当前注入的系统提示全文）与派生 `delegation.scheduling` 调度快照（v3.11；字段见下文「高效调度（v3.11 已实现）」）。

## 本地 HTTP 路由

仅允许本机来源（`localhost` / `127.0.0.1` / `::1` / 本地 socket 地址）访问：路由级 `auth` 采用函数型 `WebAuthenticationRule`（校验 Origin/Host/Sec-Fetch-Site），handler 内 `trusted()` 再兜底一次。写类动作支持 `baseUpdatedAt` 乐观并发检查，冲突返回 409；持久化使用文件锁 + 临时文件原子重命名，状态中的 `storage` 字段反馈最近一次落盘结果。

### `GET /plugins/my-teams/state`

返回完整状态、派生视图与 `promptText`。

### `POST /plugins/my-teams/state`

保存整份状态，请求体 `{ "state": {...}, "baseUpdatedAt": "..." }`（兼容裸状态对象）。

### `POST /plugins/my-teams/team`

返回 `{ ok, message, state }`。主要 `action`：

> v3.8 起主 Agent 的状态上报请使用原生 `star_report` 工具（动作集合见上文「运行时委派门禁与 `star_report`」）；本路由仍保留供面板、client 与子 Agent 使用；`intervene` 仅由面板/用户侧调用，未对主 Agent 的 `star_report` 开放。

| 分类 | `action` | 参数 |
| --- | --- | --- |
| 只读 | `list` / `preview` / `v3` | — |
| 匹配 | `match_playbook` / `match_standard` | `goal`, `workspaceHint`, `industryId` |
| 标准 | `propose_standard` | `standard`（需 `id`, `name`, `source`/`url`, `principles`/`checklist`） |
| 标准 | `confirm_standard` | `draftId`, `confirmed: true`（须已存在待确认草案） |
| 标准 | `add_standard` | `standard`（面板手动新增，用户直接确认） |
| 标准 | `reject_standard` / `delete_standard` | `id` |
| 角色卡 | `role_card` | `playbookId`, `roleName`, `goal`, `standardIds` |
| 运行 | `start_run` | `goal`, `playbookId`, `autoMatch`（缺省随策略：smart/bind 自动匹配；free 仅显式 `true` 才匹配）, `industryId` |
| 运行 | `report_agent` | `runId`, `name`, `role`, `task`, `model`, `effort`, `status`, `tokens`, `scopes` |
| 运行 | `sync_tasks` | `runId`, `tasks`（`team_task_list` 快照数组，作为任务板镜像的首选同步方式） |
| 运行 | `report_task` | `runId`, `id`, `title`, `status`, `owner`, `model`, `dep`, `scope`（兼容单条更新） |
| 运行 | `log_decision` / `intervene` / `finish_run` | `runId`, `text` / `summary` |
| 运行 | `pending_interventions` | `runId?`（只读；返回待处理干预队列） |
| 运行 | `ack_intervention` | `runId?`, `id?`（缺省确认全部待处理干预） |
| 方法论 | `save_playbook` / `delete_playbook` | `playbook` / `id` |
| 策略 | `update_policy` | 策略对象（含 `methodologyPolicy`：`smart` / `free` / `bind`；兼容旧 `bindPlaybookByDefault`） |
| v2 名册 | `create_team` / `update_team` / `delete_team` / `activate` / `deactivate` / `set_mode` / `import` / `reset` | 见 v2 名册约定；`reset` 需 `confirm: true` |

调用示例（`<GUI端口>` 取本场对话已知的 GUI 地址端口；供面板、client 与子 Agent 使用，主 Agent 请改用 `star_report`）：

```bash
curl -s -X POST http://127.0.0.1:<GUI端口>/plugins/my-teams/team \
  -H "content-type: application/json" \
  -d '{"action":"match_standard","goal":"做一个面向欧盟用户的健康数据 App"}'
```

## 技术实现

- `index.js`：`apply(ctx)` 在 `ctx.inject(['webServer', 'systemPrompt'])` 中注册两条 exact 路由与 `systemPrompt.section`；`sectionText()` 是注入文本与 UI 预览的唯一来源。v3.8 新增运行时委派门禁：`ctx.on('tools/pre-execute', ...)` 返回 `{ kind: 'deny', reason, info }` 拒绝根 Agent 的具体执行类工具，并在 `ctx.inject(['tools'], ...)` 中注册 `tools.guard` 单调兜底；原生工具 `star_report`（host `independent`）复用 `applyTeamAction`，工具入口仅根 Agent 可调用，`log_decision` 强制记为 `system` 日志。v3.9 新增：`delegationReadiness`（root+session+turn 就绪，`recordDelegationStart` / `readinessForExec` / `clearDelegationReadinessForRun` / `pruneDelegationReadiness`）、`tools/result` 观察 429 并维护 `delegationScheduling`（`observeToolOutcome` / `schedulingSnapshot` / `schedulingDecision`）、`runRoster` 与 `stateView` 扩展字段。v3.10 新增：`METHODOLOGY_POLICIES`、`POLICY_LABELS`、`POLICY_GUIDANCE`、`policyOf()`（缺 `methodologyPolicy` 时按旧 `bindPlaybookByDefault` 映射：`true`→`bind`、否则 `smart`）、只读导出的 `normalize`；`start_run` 按策略决定是否自动匹配并把 `methodologyPolicy` 快照写入运行，`update_policy` 支持新字段与旧布尔兼容，提示词版本升级为 v3.10。v3.11 新增：`PROTOCOL_VERSION = "3.11"`；事件监听 `session/event`→`handleSessionEvent`、`subagent/start`→`handleSubagentStart`、`subagent/end`→`handleSubagentEnd`、`agent/request-finish`→`handleAgentRequestFinish`，保留 `tools/result`→`observeToolOutcome` 兼容兜底；`pushSchedulingEvent` / `pruneScheduleState` / `schedulingSnapshot` / `schedulingDecision` / `concurrencyDecision` / `evaluateToolGate` / `starReportText`；`report_agent` 接受 `idle`；新增错误 `MyTeamsConcurrencyLimitError`（`MY_TEAMS_CONCURRENCY_LIMIT`）、`MyTeamsRateLimitCooldownError`（`MY_TEAMS_RATE_LIMIT_COOLDOWN`）、`MyTeamsContextExhaustedError`（`MY_TEAMS_CONTEXT_EXHAUSTED`）；导出 `WORKBUDDY_CONCURRENCY_CAP`、`RATE_LIMIT_COOLDOWN_MS`、`CONTEXT_EXHAUSTED_TTL_MS`、`QUOTA_NOTICE_TTL_MS` 与各 handler/reset 辅助函数供测试。
- `client.js`：`window.__ModuleLoader__.load` 客户端包，通过 `ctx.slots.inject('sidebar.panellist', ...)` 与 `ctx.slots.inject('main', ...)` 注册面板，内置中英文兜底文案；v3.10 新增 `policyValueOf()` 兼容旧策略展示、策略下拉三选项与 `methodologyPolicy` 提交，并修复真实运行 live 视图（`deriveLiveView()` / `deriveViewStatus()`）；左侧菜单图标 `ICON_SVG` 自 v3.10.0 补丁起改为与 `icon.svg` 同源的星阵徽章内联 SVG（原为硬编码旧双人剪影，D-23），由 `Icon` 组件渲染并用于 `sidebar.panellist` 注册。v3.11 新增：`agentStatusInfo` 支持 `idle`→「空闲」；`memberSchedInfo` 根据 `delegation.scheduling` 的 `cooldowns` / `contextExhausted` 叠加「429 冷却」「上下文超限（不可复用）」；live 面板 `.mtp-sched-summary` 显示「建议并发 X/Y · 429 冷却 N 项 · 上下文超限 M 项」；零成员 running 运行主控 pill 显示「待命」并保留既有 0 成员告警；旧 state 缺 `scheduling` 时兼容回退。
- `locale/zh.json`、`locale/en.json`：插件管理器展示元数据。
- `package.json`、`cordis.patch.yml`：声明扩展点与客户端入口。

## 产品文档

- [`PRD.md`](./PRD.md)：产品需求文档 **v1.19**（2026-12-31；当前实现为 **v3.11.0** 验收修复，已提交 `424f7e7` / schema v6），包含用户与场景、FR-01~FR-17 功能需求与验收标准、数据模型、HTTP 接口规格与 `star_report` 工具规格（9.4）、非功能需求、发布验收清单，以及第 12 节「已修复缺陷、实现边界与风险」（D-01~D-24 既有记录保留；D-25 记为已解决，说明 v3.11.0 原规划与提交链 `1ef14e7`→`a50efa0`→`cee5368`→`4aff96b` 及 `36d8b15` 验收口径；§12.4 记录高效调度实现范围、事件状态契约、实测与剩余边界；§11.11 为已勾选的验收清单）。
- [`测试用例.md`](./测试用例.md)：与 PRD 功能编号一一对应的测试用例基线（2026-12-31，当前为 **v3.11.0** 验收修复，已提交 `424f7e7`；历史基线 `36d8b15`，PRD v1.19），覆盖界面入口、只读匹配、实时编队与演示、任务板、历史、标准确认、方法论、静态名册、策略、上报、接口安全与并发、持久化；主干自动化测试共 **66 条**（`424f7e7` 隔离 `npm test` 实跑）：`tests/regression.test.mjs` **28 条** + `tests/delegation-gate.test.mjs` **37 条** + `tests/finish-attribution.test.mjs` **1 条**（历史 `36d8b15` 为 61/61；`4aff96b` 为 54/54）；`TASKS-*`/`MIRROR-*` 等并行测试不作为主计数增量；并保留 POL-08~13、PROTO-10~13、PROTO-15（可选原型走查）与真实会话走查（GATE-M01 等）待办，未执行用例仍标「待执行」。

## 自动化回归测试

> **v3.11.0 已实现并通过（提交 `424f7e7`）**：自动化含 `IDLE-01`、`GATE-11~19`、`SCHED-02`、`SESS-CONC-01/02/PANEL`、`PROMPT-02`、`STAR-01`、`PROTOCOL-CONTRACT`、`UNOWNED-01` 与 `PANEL-02`、`HIGH-1`、`LOW-1`，并保留 `RUN-01~03`、`SCHED-01`；定义见 [`测试用例.md`](./测试用例.md) 第 14G 节；可选原型走查 `PROTO-15` 仍为手工待执行项，不计入自动化通过数。

```bash
node --test tests/regression.test.mjs tests/delegation-gate.test.mjs
```

**提交 `424f7e7` 隔离实测（2026-12-31，临时隔离目录，Node v24.22.1）：`npm test` 共 93 条、全部通过（0 fail / 0 skipped）**：主口径 **66 条** = `regression` 28 + `delegation-gate` 37 + `finish-attribution` 1（UNOWNED-01）；额外套件 `task-mirror` 9/9（与主命令同批，共 75/75）、`constitution` 7/7、`constitution-ui` 8/8、`playbook-style` 3/3（另计，不计入 66 条主计数）。`424f7e7` 已提交并推送 `origin/release/v3.7.0`；历史 `36d8b15` 为 61/61，`4aff96b` 54/54，`cee5368` 50/50，`1ef14e7` 48/48。`package.json` 的 `test` 脚本已把 `tests/finish-attribution.test.mjs` 加入主 `node --test` 列表。注意：`TASKS-*`/`MIRROR-*` 等并行内容不作为主计数增量。Windows 下不要用 `node --test tests/` 目录形式（Node 24 会报 `MODULE_NOT_FOUND`），请显式列出文件。测试使用临时 `USERPROFILE`/`HOME` 与假 `ctx`（捕获路由、系统提示段与假模型服务）在本地 HTTP 服务上运行，不会读写真实 `~/.dsh/my-teams.json`。

- `tests/regression.test.mjs`（`424f7e7` 28 条；`36d8b15` 历史 27 条）：D-01 显式方法论启动决策不含「置信度 null」；D-02×2 `intervene` 入队、提示词注入、`pending_interventions` 查询、`ack_intervention` 确认与 `finish_run` 清理；D-06 方法论库「选用此方法论」源码契约（调用 `openNewTeam(currentPb.id)` 打开弹窗、写入 `newPb` 且下拉 `value: newPb`；真实界面走查另见测试用例 `PB-13`）；MODEL-01~03 Host 未启用模型选择时 `/models` 仍返回完整目录且提示词要求不要传模型参数、预算与模型档位偏好仍可保存、Host 启用时仅白名单路由可用且提示词要求显式传模型参数；ORCH-01 并行委派协议提示词契约（当前标题由 `PROTOCOL_VERSION` 派生，旧版本标题互斥）；POLICY-01~05 v3.10 智能方法论策略（默认 smart 自动匹配/未命中回退、free 默认不匹配/显式 autoMatch:true、bind 命中绑定/未命中或 autoMatch:false 拒绝、update_policy 三策略与旧字段兼容、提示段三策略文案与面板三选项）；LIVE-01/02 真实 running 运行 live 视图与 0 成员告警/演示兼容；BUDGET-01~03 预算保存回读/409 冲突重试一次/草稿保护；ICON-01 左侧菜单内联星阵徽章与 `icon.svg` 同源契约；BUDGET-04~06 v3.10.1 严格整数校验、客户端预算预校验/弹窗内错误区/连续 409 仅重试一次并保留草稿；**PANEL-02** live 运行渲染单条 `.mtp-sched-summary`（如「建议并发 2/4 · 429 冷却 1 项 · 上下文超限 1 项」，无 NaN/undefined）、本次运行成员 4/8 计数、不渲染历史成员卡、成员卡按服务端调度状态显示 `idle`→空闲 / `429 冷却` / `上下文超限（不可复用）` / `运行中`、旧 state 缺 `scheduling` 兼容回退、零成员 running 运行的「待命」pill 与既有 0 成员告警并存；`HIGH-1`/`LOW-1` 覆盖 `useSessions`/`getCurrentSessionId`、`?sessionId=`/`runId` body、优先 `roster.currentMembers` 与无显式 `currentRunId` 回退；`SESS-CONC-PANEL` 为当前新增（共享建议并发 2/2 与活动 2，A/B 成员卡不串台）；`TASKS-01/02` 保留在当前文件，计入 28 条主干统计。
- `tests/delegation-gate.test.mjs`（`424f7e7` 37 条；`36d8b15` 历史 34 条）：历史 29 条结构为原 17 条（GATE-01~10、PROMPT-01、REPORT-01~05、PANEL-01）+ v3.11 新增 8 条（IDLE-01、GATE-11~15、PROMPT-02、STAR-01）+ 多会话/调度 4 条（RUN-01~03、SCHED-01）；提交 `36d8b15` 新增 **GATE-16**（并发预约在 `subagent/start` 前占位、同批不能突破上限、stale TTL、`finish_run` 清理且不误伤活 child）、**GATE-17**（同 root/turn 跨会话 readiness 不串台）、**GATE-18**（`pullLiveBoardTasks` 只镜像 sessionId 匹配的 readiness run、双会话任务板互不串台）、**GATE-19**（`finish_run` 只清本 session run 的 subagent 状态，空 session 不清理其他会话 pending/active）、**PROTOCOL-CONTRACT**（`package.json` 次版本、导出 `PROTOCOL_VERSION`、提示标题一致，旧版本标题不回归）。`424f7e7` 新增 `GATE-14/15` fixture 显式 `parentSessionId` 归属、`SCHED-02`（trimMap 过期优先淘汰并保护未过期 pending/active）、`SESS-CONC-01/02`（跨会话共享进程级并发与 429 冷却）；37/37 通过；`PROMPT-02` 固定 fixture 7729/87 行（9813→7729，减少 2084/21.24%，≤7850/≤9000/≥20%），旧 5 条版本断言已参数化并通过。
- 测试口径说明：`424f7e7` 主干 **66/66 = regression 28 + delegation-gate 37 + finish-attribution 1（UNOWNED-01，已提交并推送）**；`npm test` 同批 75/75（另含 `task-mirror` 9/9），额外独立运行 `constitution` 7/7、`constitution-ui` 8/8、`playbook-style` 3/3（合计 18 条，不混入 66 条主计数；`npm test` 总计 93 条）。历史 `36d8b15` 为 **61/61 = regression 27 + delegation-gate 34**，`4aff96b` 为 **54/54 = 25+29**。`MIRROR-01~09`、`TASKS-*` 以及并行测试不改变主计数口径。

> 文档基线日期：2026-12-31。当前为 **v3.11.0 验收修复（已提交 `424f7e7`、已推送 `origin/release/v3.7.0`；历史基线 `36d8b15`；package 3.11.0；历史提交 `4aff96b`）**。历史摘要：v3.10.0 新增智能方法论策略（`smart`/`free`/`bind` 三策略、`update_policy` 兼容映射、live 视图修复）、v3.10.0 补丁 D-22/D-23、v3.10.1 补丁 D-24（预算严格整数校验、客户端预校验、弹窗内错误区、轮询保留错误、409 最多重试一次）；v3.9.0 的委派就绪硬门禁/429 感知调度/成员隔离与 v3.8.0 的运行时委派硬门禁 + `star_report` 原生上报工具仍保留。`424f7e7` 主干测试计数为 **66 条全部通过（regression 28 + delegation-gate 37 + finish-attribution 1）**，`npm test` 共 93 条（额外 task-mirror 9、constitution 7、constitution-ui 8、playbook-style 3 另计）；历史 54/54 口径保留；PROMPT-02 实测 7729 字符（干净 fixture 基线 9813，下降 2084 / 21.24%），`state.protocolVersion = "3.11"`。代码变更后请同步更新 PRD 第 6、8、9、12 节及对应测试用例状态。
