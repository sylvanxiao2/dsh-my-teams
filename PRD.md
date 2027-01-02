# 星阵（xingzhen）产品需求文档（PRD）

| 项目 | 内容 |
| --- | --- |
| 产品名称 | 星阵（xingzhen） |
| 插件包名 | `@local/dsh-xingzhen` |
| 版本状态 | **当前实现基线：v3.12.0「超时策略」（主 Agent 主动干预 + 用户手动干预；package 3.12.0 / `PROTOCOL_VERSION '3.12'`；`npm test` 全量 **118/118** 通过（v3.12.0 时点基线；main 当前 135/135 见下）= 100 + 7 + 8 + 3，其中原 115 条基线零回归 + 新增 3 条联动用例（`TO-LINK-01`/`02`/`03`；`timeout-strategy` 18 条、`reuse` 7 条）；429 冷却与超时监控叠加、上下文超限与超时监控互斥及显式恢复重新起算已定稿落地；实现边界见 FR-18-11 / §11.12 / D-26 / §12.5）；v3.11.0「高效调度」验收修复 `424f7e7` 及以前为历史基线**；v1.24 全局视图增量已合入 main（`cb8ecb3`，2027-01-02，PR #3/#4/#5 合并；main 逐文件实跑自动化 **135/135** 通过 = 118 基线零回归 + `global-view` 5 + `global-view-ui` 6 + `session-scope` 6；GV-M01 真实多工作区手工走查待执行）：全局视图——星阵面向所有工作区对话（`view.globalView`、run 的 `workspaceId`/`workspaceName`，前端「全局视图唯一模式」；`index.js` 源码注释标注 v3.13，package 3.12.0 / `PROTOCOL_VERSION '3.12'` 不变；详见 FR-19、§9.1、§12.6） |
| 文档版本 | v1.24（2027-01-02，全局视图「星阵面向所有工作区的对话」增量同步并已合入 main（PR #3/#4/#5，`cb8ecb3`；自动化 135/135 通过）；v1.23 的 118/118 与超时策略口径保留为历史基线；v1.22 及以前版本记录保留原值并标历史） |
| 更新日期 | 2027-01-02 |
| 文档状态 | 当前实现说明（v3.12.0 已实现 + v1.24 全局视图增量已合入 main `cb8ecb3`，自动化 135/135）+ v3.11.0 及以前历史记录 |
| 适用平台 | DeepSeek Harness（DSH）桌面端 Web GUI |
| 事实来源 | `index.js`（Host 服务端）、`client.js`（客户端面板）、`prototype.html`（交互原型）、`README.md`、`~/.dsh/my-teams.json` 实际状态 |

> **v1.24 文档更新（2027-01-02，全局视图：星阵面向所有工作区的对话）**：产品定位由「按调用会话查看当前运行」升级为「面向所有工作区对话的全局编排看板」。面板默认且唯一为全局视图：跨所有工作区展示全部 `status==='running'` 的对话卡片（主代理名称/模型/状态、子 Agent 状态与当前任务、任务进度、最近日志），支持工作区筛选、对话筛选、点击卡片聚焦，以及「查看工作区内全部对话」「查看全部工作区」两种重置；任务板改为 6 列「所属对话 | 任务 | 状态 | 负责人 | 使用模型 | 依赖/写范围」；右侧决策日志每行带工作区/对话标签；顶部功能 tab 与方法论库/宪法编辑等既有交互保留。数据契约：`stateView()` / `GET /state` 新增派生增量字段 `globalView`（不受 sessionId 投影裁剪，含 `runs`/`tasks`/`agents`/`logs`/`workspaces`/`counts`）；`normalizeRun` 保留 run 的 `workspaceId`/`workspaceName`（缺省 `'default'` / `'默认工作区'`，`start_run` 时从请求/宿主上下文采集）。会话归属字段 `currentRunId`/`roster` 及写入/上报的 sessionId 隔离语义保持不变，但不再限制面板可见范围；不新增/不修改 HTTP 动作与 `star_report` 动作（仍 16 个），schema v6 不变。同步更新 §2.1 G10、§4 术语、§5.1、§5.2、FR-06-17、FR-08-18~23、FR-09-01/04、FR-12-05、FR-14-09、FR-19、§8.1、§8.2、§9.1、§9.3、§9.4、§11.13、§12.6、§12.5.14 与文末版本记录；后端 `tests/global-view.test.mjs`（GLOBAL-01~05）与前端 `tests/global-view-ui.test.mjs`（GV-01~06）均已落地并随 PR #3/#4/#5 合入 main（`cb8ecb3`，2027-01-02）：main 上 12 个测试文件逐文件实跑 **135/135 通过、0 失败**（118 基线零回归 + `global-view` 5 + `global-view-ui` 6 + `session-scope` 6），GV-01~GV-13 全部通过；GV-M01 真实多工作区手工走查待执行。
>
> **v1.23 文档更新（2027-01-01，联动策略定稿与 118/118 验收口径同步）**：用户已确认并实跑落地最后一项口径——429 冷却与超时监控叠加不互斥（冷却期间成员照常按真实时间计时、写日志与去重标记，暂缓超时告警/升级类 `pendingInterventions` 注入，用户手工 `intervene` 不受影响；冷却结束后一次性送达暂缓提示，不重复不丢失，UI 提示「429 冷却中 · 计时继续，提示冷却后送达」）；`contextExhausted`（30 分钟 TTL）与超时监控互斥并由超限接管（阶段「上下文超限 · 监控已暂停」、冻结倒计时、移出 `summary.monitored` 与待处置队列、阻止自动升级，持久化 `monitorPaused`/`contextExhausted`/`pauseReason`/`deferredInterventions`；TTL 到期不自动解除暂停，用户通过改派/延长/恢复计时等显式动作恢复时清除暂停与匹配的 `contextExhausted` 记录，以恢复时刻重置 `startedAt` 与旧窗口字段并重新起算计时）。`index.js` 保持 LF 行尾；PROMPT-02 仍 8022 字符 / 87 行（7900–8100、硬目标 8144）、`PROTOCOL_VERSION '3.12'`、静态协议文本不变；`prototype.html` 规则弹窗新增第 7 条联动口径（内存态演示，未新增原型文件）；`locale/zh.json` 与 `locale/en.json` 新增 `cooldownHint`/`pausedStage`/`pausedTime`/`pausedDetail`/`pausedNote`/`recoveryNote`/`linkageNote`。`npm test` 全量 **118/118**（100 + 7 + 8 + 3；原 115 条零回归 + `tests/timeout-strategy.test.mjs` 新增 3 条 `TO-LINK-01`/`02`/`03`，`timeout-strategy` 18 条、`reuse` 7 条）；§12.5.13 3 项口径已全部定稿、无未决策略项，TO-M01 真实浏览器手工走查另属待手工执行。
> **v1.22 文档更新（历史，2027-01-01，放开超时数值 UI 编辑与最新验收口径同步；已由 v1.23 定稿联动策略并更新 118/118，以下保留原值与当时口径）**：用户已定稿并落地：① 超时数值规则弹窗开放 UI 编辑（`client.js` 与 `prototype.html` 均支持 `timeoutMinutes` 1–120 整数分钟（默认 15）、`warningRatio` 50–95 百分比整数（默认 80，对应 0.80）、`disposeMinutes` 1–30 整数分钟（默认 2）三个可编辑输入与「保存」「恢复默认」；非法输入就地提示且不发 `timeout_config` 请求；保存成功后规则说明与当前配置文案同步，含「新配置只作用于新计时；已开始的成员沿用原计时」；恢复默认写回 15/80/2；`locale/zh.json` 与 `locale/en.json` 各 40 个 `timeout.*` 键完全对齐）；② 运行中修改参数作用于新计时（保持现状，已定稿）；③ 429 冷却与 `contextExhausted` 和超时监控的叠加/互斥策略仅给出建议、用户尚未确认实施，§12.5.13 保留为「建议（待确认）」，不得写成已实现。`npm test` 全量 **115/115**（97 + 7 + 8 + 3；原 111 条零回归 + 新增 4 条（`tests/timeout-strategy.test.mjs` 的 `TO-UI-CONFIG-01`/`02`/`03` 3 条与 `tests/reuse.test.mjs` 的 `REUSE-READABLE` 1 条；`timeout-strategy` 15 条、`reuse` 7 条））；PROMPT-02 干净态实测 **8022 字符 / 87 行**（7900–8100 区间内、硬目标 8144，较此前 7997 +25 字符；历史 7997 / 7729 保留原值），`PROTOCOL_VERSION '3.12'` 不变；只读代码审查（`scope=uncommitted`）通过，**0 blocker / 0 high**（审查器提示 diff 截断，后端一致性由 115/115 测试补足）。
> **v1.21 文档更新（历史，2027-01-01，v3.12.0「超时策略」已实现同步；已由 v1.22 放开 UI 编辑并更新 115/115 / PROMPT-02 8022，以下保留原值与当时口径）**：把 v1.20 的 v3.12.0 规划规格同步为当前实现基线（package 3.12.0 / `PROTOCOL_VERSION '3.12'`）：`npm test` 全量 **111/111** 通过（93 = regression 28 + delegation-gate 37 + finish-attribution 1 + task-mirror 9 + reuse 6 + timeout-strategy 12；另 constitution 7、constitution-ui 8、playbook-style 3；原 108 条基线零回归 + 审查修复后新增 `tests/reuse.test.mjs` 的 `REUSE-SCOPE`/`REUSE-NO-EXEC` 2 条；新增测试总数 14 = timeout-strategy 12 + reuse 2；审查阻塞项「跨会话/跨根可续接成员缓存污染 `sectionText`/`starReportText`」已修复，`TO-UI` 补强 Esc 关闭抽屉与「已处置 · 不再自动升级」队列文案一致断言、`client.js` Esc 依赖同步修复）；FR-18 各条与 §11.12 TO-00~TO-09 全部勾选为已实现/自动化通过，D-26 与 §12.5 同步事实边界。**关键口径修正**：`sectionText()` 静态协议文本仅标题 v3.11→v3.12（+1 字符），超时提示/用户干预仅动态注入 `pendingInterventions`；PROMPT-02 固定 fixture 区间 **7900–8100**、硬目标 **8144**（`floor(9813×0.83)`）、实测 **7997 字符 / 87 行**，17 条旧锚点全保留（历史 7729 / 7850 为 v3.11 历史口径，已由前序「先复用后新建」改动更新）；宿主确认仅由真实 `subagent/end` 事件或测试导出 `timeoutConfirmHost` 置 `confirmed`，HTTP 与 `star_report` 均不提供 `confirm-host`；超时数值仅后端 `timeout_config` 可配、UI 编辑未开放；`prototype.html` 的 6 个客户端演示场景未移植插件（优先真实状态）；与 429 冷却/上下文超限的叠加或互斥仍待确认（见 §12.5.13）。
> **v1.20 文档更新（历史，2027-01-01，v3.12.0「超时策略」规划规格；已由 v1.21 转为已实现）**：基于已验收的唯一原型 `prototype.html`（超时策略 CSS 481–588、区块 703–732、规则弹窗 961–978、用户干预抽屉 980–992、常量 1482–1505、逻辑 3123–3597），把「超时策略：主 Agent 主动干预，用户也可以手动干预」正式写入 PRD，规划版本 **v3.12.0**，当时实现基线仍为 v3.11.0。本版新增 FR-18、§7.6、§11.12、D-26 与 §12.5 完整规格（规则参数、状态机与流转条件、主 Agent 待处置队列与自动升级、用户事件级手动干预与优先级、停止请求与宿主确认分离、后端能力矩阵、数据字段/持久化与恢复、可观测性与日志来源、UI 入口、边界与限制、PROMPT-02 提示词与测试约束、可测验收条款与变更记录）。所有数值与文案与 `prototype.html` 一致；超时数值是否开放 UI 编辑、协议文本是否注入提示段与 PROMPT-02 基线是否调整当时列为待确认项（见 §12.5.13 的已落地/待确认分离）。
> **v1.16 文档更新（历史，2026-12-31，验收修复）**：验收修复已随提交 `36d8b15` 推送 `origin/release/v3.7.0`（package 3.11.0；当时记录为工作树，现以 v1.17 为准）：① 多会话归属：`readinessRunForSession` / `recordDelegationStart` 严格 `sessionId`、`turnGate` 统一、`pullLiveBoardTasks` 校验 readiness run、`sectionInterventionRun` / 失败 `runId` 归属、`consumeSubagentSlot` 按 `childSession` 防抢预约；新增 `GATE-17`（跨会话 readiness）、`GATE-18`（任务板镜像）、`GATE-19`（`finish_run` 本 session 清理），配合 `RUN-02/03`、`HIGH-1/LOW-1`。② 并发预约与清理：`pendingSlots` 约 2 分钟预约、同批并行不能突破上限（`GATE-16`）；active 约 30 分钟 TTL + 宿主存活保护不误伤活 child；`finish_run` 只清本 run/session；`activeCount > effectiveConcurrency` 时 `schedulingSnapshot().hint` 含待启动预约数并解释超限（`SCHED-01`）；`starReportText` 摘要去重。③ PROMPT-02 固定 fixture：干净基线 `6c5d78c` **9813 字符 / 84 行** → `1ef14e7`/当前 **7729 字符 / 87 行**，减少 **2084 = 21.24%**，硬目标 `floor(9813×0.8)=7850`；历史 live 观测 9876 不是基线。旧版本断言参数化（`PROMPT-01`/`GATE-08`/`ORCH-01`/`POLICY-01`/`POLICY-05`）并新增 `PROTOCOL-CONTRACT`。提交 `36d8b15` 主干隔离实跑 **61/61（regression 27 + delegation-gate 34）**，已推送 `origin/release/v3.7.0`；`npm test` 额外包含并行套件 `task-mirror` 9/9、`constitution` 7/7、`constitution-ui` 8/8，不计入主计数；历史提交链 `1ef14e7` 48/48、`cee5368` 50/50、`4aff96b` 54/54 保留。
> **v1.19 文档更新（历史，2026-12-31，提交 `424f7e7` 已提交并推送）**：`424f7e7`（`fix: 星阵 v3.11 收尾剩余调度风险与测试入口`）已推送 `origin/release/v3.7.0`；主口径 66/66 = regression 28 + delegation-gate 37 + finish-attribution 1（UNOWNED-01）；`npm test` 主命令 75/75（含 task-mirror 9）并额外 constitution 7/7、constitution-ui 8/8、playbook-style 3/3，总计 93/93；插件已重载，活体 `protocolVersion: 3.11`、`promptText` 7889 字符、`storage ok`。本版将 GATE-14/15 fixture 显式归属、SCHED-02 trimMap 过期优先淘汰、SESS-CONC-01/02/PANEL 进程级并发/429 冷却共享、UNOWNED-01 无归属不猜 currentRun 与 `package.json` 主测试入口全部写入当前口径；v1.18 工作树记录不再作为当前状态。历史 `1ef14e7` 48/48、`cee5368` 50/50、`4aff96b` 54/54、`36d8b15` 61/61 保留。
> **v1.18 文档更新（历史，2026-12-31，工作树阶段）**：当前工作树在已提交 `36d8b15` 之上包含未提交修复，基线 `HEAD` 仍为提交 `c7d19a3`（`36d8b15` 为已推送功能基线）。① `package.json` 的 `test` 脚本新增 `tests/finish-attribution.test.mjs`，`UNOWNED-01` 进入主 `node --test` 列表；② 隔离 `npm test` 实测 **主口径 66/66 = regression 28 + delegation-gate 37 + finish-attribution 1**（主并列命令还含 `task-mirror` 9，故主运行 75/75），额外 `constitution` 7/7、`constitution-ui` 8/8、`playbook-style` 3/3；总计 **93/93**，0 fail / 0 skipped；③ 新增/扩展：`GATE-14/15` fixture 按 `parentSessionId` 显式归属、`SCHED-02`（`trimMap` 过期优先淘汰并保护未过期 pending/active）、`SESS-CONC-01/02/PANEL`（验证插件进程级共享并发与 429 冷却、A/B 面板摘要一致但成员卡不串台）、`UNOWNED-01`（无 child/parent/readiness/成员归属的失败事件不猜全局 `currentRun`，A 会话 `finish_run` 不误清 B 会话）、`PROTOCOL-CONTRACT` 保留；④ 无归属失败仅保留进程级记录、`finish_run` 不清理其他会话或进程级无归属记录；⑤ 文档保留 `1ef14e7` 48/48、`cee5368` 50/50、`4aff96b` 54/54、`36d8b15` 61/61 历史口径，当前工作树修复尚未提交，待发布后补记提交号。
> **v1.17 文档更新（历史，2026-12-31，提交 `36d8b15` 已提交并推送）**：`36d8b15`（9 files +1381/-154，含 `index.js`/`client.js`/`package.json`/`tests`/文档/原型）已推送 `origin/release/v3.7.0`，插件已重载，活体 `protocolVersion: 3.11`、`promptText` 7889 字符（实际运行态观测，非固定 fixture）；主干自动化 **61/61**（regression 27 + delegation-gate 34），`npm test` 额外并行套件 9/7/8。本版同步多会话严格归属、`pendingSlots` 2 分钟预约、active 30 分钟 TTL + 宿主存活保护、`finish_run` 本 run/session 清理、GATE-16~19、PROMPT-02 固定 fixture 9813→7729（21.24%，≤7850）与 `PROTOCOL-CONTRACT`。v1.16 口径不再作为当前状态；历史 `1ef14e7` 48/48、`cee5368` 50/50、`4aff96b` 54/54 保留。
> **v1.15 文档更新（历史，2026-12-31，`4aff96b` 多会话运行隔离修复同步）**：`4aff96b`（`fix(v3.11): 多会话运行隔离与面板会话归属修复（task-33）`，父 `cee5368`）仅改 `index.js`/`client.js`/`tests/delegation-gate.test.mjs`/`tests/regression.test.mjs`，+488/-35：`normalizeSessionId`（trim+clip 120）写/读/比较同源、`runBelongsToSession` 兼容遗留 null/`''`、`resolveTeamRun`/`selectViewRun` 仅回落无 `sessionId` 的遗留 run、`client.js` 用 `useSessions`/`getCurrentSessionId` 与 `?sessionId=`/body `sessionId`/`runId`、`roster.currentMembers` 优先消费、`LEGACY_PROTOCOL_VERSIONS` 过滤当前版本；`SCHED-01` 提示追加。历史干净隔离 **54/54**（`cee5368` 50/50、`4aff96b` 新增 RUN-02/RUN-03/HIGH-1/LOW-1、`1ef14e7` 48/48）。
> **v1.14 文档更新（2026-12-31，宪法面板编辑与恢复默认）**：v3.11.0 基线（提交 `1ef14e7`）后新增通用工作宪法面板编辑与恢复默认（已实现并通过集成验收，2026-12-31）：新 HTTP/面板动作 `update_constitution`（body `constitution: string[]`；服务端校验：数组 1–24 条、每条 trim 非空、按首个「：」或「:」切分标题非空（格式「标题：描述」）、每条 ≤300 字符；错误文案「通用工作宪法需为字符串数组（格式：标题：描述）。」「至少保留 1 条宪法条目」「通用工作宪法最多 24 条」「第 N 条不能为空」「第 N 条缺少标题（格式：标题：描述）」「第 N 条超过 300 字上限」；合法原样保存——默认 8 条原样保存也允许且 `constitutionModified=false`——成功返回「已保存通用工作宪法。」与最新状态）与 `reset_constitution`（逐字还原默认 8 条 `CONSTITUTION`，返回「已恢复默认通用工作宪法。」）；`view()` / `GET /state` 新增派生字段 `constitutionModified`（与默认 8 条逐项严格比较）；面板「方法论库」宪法卡片新增状态 pill（默认绿/已自定义橙）、「✎ 编辑宪法」弹窗（textarea 每行一条、条目计数、前端预校验，非法不关弹窗）与「↺ 恢复默认」按钮（默认态禁用+确认弹窗）；保存/恢复后按 `res.state` 同步展示；`roleCard()` / `sectionText()` 始终使用当前 `state.constitution`，`CONSTITUTION` 常量为只读默认基线。同步更新 FR-01-03、FR-12-01、FR-16-06、§3.2 术语、§8.2、§9.3/9.4、§11.2 与测试用例 14H（`tests/constitution.test.mjs` 后端 7 条 CONST-01~07 已通过、`tests/constitution-ui.test.mjs` 前端自动化 8/8 已通过（2026-12-31））。
>
> **v1.13 文档更新（历史，2026-12-31，v3.11.0 已实现）**：v3.11.0「高效调度」由规划转为已实现（提交 `1ef14e7`，package 3.11.0）：提示段升级为 `## 星阵 · 动态编队协议（v3.11 · 自动启用）`，固定 fixture 实测 7729 字符（**v1.13 历史口径：当时以 9876 为基线，降 2147 / 21.74%、≤7900；该 9876 仅为当时 live state 观测，非固定 fixture 基线**；当前口径见 v1.15：基线 9813、降 2084 / 21.24%、≤7850；实际运行态随持久化 state 变化，本机 GUI state 只读观测约 8007 字符，非固定验收值）；`report_agent` 接受并持久化 `status:"idle"`；WorkBuddy 路由有效并发 `min(maxConcurrent, 2)`；`starReportText` 精简成功摘要；事件驱动 turn 级委派门禁、运行时并发上限、模型层 429 冷却（60 秒，额度类不记限流）、`CONTEXT_WINDOW_EXCEEDED` 标记与改派（TTL 30 分钟）及面板调度摘要均已落地并验证；事件缺失或无法关联时 fail-open。自动化在干净隔离的提交 `1ef14e7` 上实跑 **48/48**（原 39 + 新增 9：regression 23 = 基线 22 + PANEL-02；delegation-gate 25 = 基线 17 + IDLE-01、GATE-11~15、PROMPT-02、STAR-01；**v1.15 当前基线为 `4aff96b` 54/54 = regression 25 + delegation-gate 29**）。PRD v1.13 同步 §2.1 G9、§5.1、FR-01-09/11/12/13、FR-06-06/13/16、FR-08-05/17、FR-16-07、§8.2、§9.4、§10、§11.11、D-03/D-17/D-20/D-25、§12.3、§12.4 与测试用例 14G；v3.11.0 不新增配置字段，schema v6 不变。
>
> **v1.12 文档更新（历史，2026-12-31，原为规划）**：曾新增 v3.11.0「高效调度」规划规格（当时当前实现基线 v3.10.1，自动化 39 条）；该规划已由 v3.11.0 实现落地，历史目标、锚点与风险记录保留在 §12.4 与测试用例 14G.1，不代表当前仍处于规划状态。
>
> **v1.11 文档更新（2026-12-31）**：代码基线升级为 v3.10.1，同步补丁 D-24（服务端严格整数校验与不部分落库、客户端 `budgetErrorOf` 预校验、弹窗内错误区、轮询保留错误、409 最多自动重试一次并保留草稿）；新增 §11.10 验收清单与 §12.1.3 缺陷记录，FR-07-01/02/04/05、数据模型、`update_policy` API 与测试计数（`npm test` 39/39）同步更新；v1.10 及以前的 D-22/D-23 记录按历史保留。
>
> **阅读约定**：文中「已实现」「当前行为」等表述以当前 v3.12.0「超时策略」实现为准（package 3.12.0 / `PROTOCOL_VERSION '3.12'`；`npm test` 118/118；当前 PROMPT-02 基线见 §12.5.11，当前边界见 D-26，3 项已定稿口径见 §12.5.13）；v1.20 新增 FR-18、§7.6、§11.12、D-26 与 §12.5 时为 **v1.20 规划**（仅原型 `prototype.html` 已验收），已由 **v1.21 同步为 v3.12.0 已实现**、**v1.22 放开 UI 编辑、更新 115/115（历史口径）与 PROMPT-02 8022**，并由 **v1.23 定稿联动策略、更新 118/118**；v1.22 及以前版本记录保留原值并标历史；v1.19 及以前记录 `424f7e7`（v3.11.0，已推送 `origin/release/v3.7.0`）、`36d8b15`、`4aff96b`、`1ef14e7` 以及 §11.11、§12.4 中的 7729 / 7850 / 93/93 / 66/66 与 v3.11 标题均为**历史基线口径**，不代表当前能力或当前测试计数；v1.12 及以前标注「规划」「尚未实现」「待执行」的段落同属历史记录；仅原型可运行、未移植插件的交互（如 6 个客户端演示场景）标注「原型模拟」或列入 12.2 边界。

---

## 1. 背景与问题

使用 DSH 完成复杂任务时，用户需要手动决定：要不要拆给子 Agent、拆成几个、分别用什么模型、各自写哪些文件、做到什么程度算完成、过程中如何观察进度。这带来四类问题：

1. **编队靠临场发挥**：角色分工、模型档位、验收标准没有稳定方法，质量随主 Agent 状态波动。
2. **行业与合规标准缺位**：用户提出「面向欧盟用户的健康数据 App」这类目标时，主 Agent 往往不会主动核对适用的法规、国家标准或行业规范，更不会区分「模型记忆」与「权威已确认条款」。
3. **过程不可见**：原生 `subagent` 在后台运行，用户看不到当前有谁、在做什么、用什么模型、花了多少 token、卡在哪个依赖。
4. **既有静态名册割裂**：v2 版本的「固定团队 + @提及」仍有使用价值，不能在新版本中直接丢弃。

「星阵」插件由此而来：把一套**动态编队协议**注入主 Agent 的系统提示，用**方法论库、行业识别、标准库、角色卡、运行护栏**约束编队质量，用**本地状态文件 + `star_report` / HTTP 上报 + 侧栏面板**提供实时可观测性，并以**运行时委派硬门禁（v3.8）**约束主 Agent 只调度、不亲自执行具体工作，同时完整保留 v2 静态名册。

## 2. 产品目标与非目标

### 2.1 产品目标

| 编号 | 目标 | 可验证结果 |
| --- | --- | --- |
| G1 | 让所有子 Agent 遵守统一最低行为契约 | 通用工作宪法 8 条始终出现在注入提示与角色卡中，即使自由编队也生效 |
| G2 | 让编队「有方法」而非套模板 | 6 套内置方法论按目标关键词自动匹配；默认智能模式（`smart`）由主 Agent 按任务目标、复杂度与跨角色协作需要选择匹配方法论或自由编队，不牵强套用、不要求用户选择；自动匹配未命中时回退自由编队；用户可建自定义方法论 |
| G3 | 让标准「先查库、再联网、后确认」 | 识别行业并命中标准库，或给出检索词；库外标准只能以草案进入待确认区，用户明确确认后才入库并写入角色卡 |
| G4 | 让编队过程可见、可复盘 | 面板展示运行、子 Agent、任务、模型档位、token、决策日志与历史报告 |
| G5 | 让用户能干预编队 | 演示模式插话即时改变演示编队，并支持运行中快捷调整成员档位偏好（主 Agent 执行并上报实际路由）；真实运行的干预进入待处理队列，在下一模型请求注入系统提示并由主 Agent 轮询、确认与调整（依赖主 Agent 遵循协议，见 D-16） |
| G6 | 不破坏 v2 使用方式 | 静态名册、单队/多队激活、@团队/@成员复制、JSON 导入导出、恢复默认继续可用 |
| G7 | 主 Agent 只调度，不亲自执行具体工作（v3.8） | 根 Agent 调用文件写入、命令、终端/桌面、联网、代码执行、代码审查执行等工具时被运行时门禁拒绝并提示委派；子 Agent 不受限；状态上报走 `star_report` |
| G8 | 调度加固，防止 0 子 Agent 空转与 429 风暴（v3.9） | 根 Agent 的 `subagent` 必须先由本次 `start_run` 建立委派就绪；0 成员运行不能由主 Agent 结束；429 冷却期内不重复唤醒同一失败 Agent；面板区分本次/历史成员并告警 0 成员运行 |
| G9 | 高效调度与可观测（v3.11.0 验收修复，已提交 `424f7e7`） | 在不新增配置字段、不破坏既有 39 条自动化的前提下减少无效唤醒与重复上下文：提示段升级 v3.11 并压缩（固定 fixture 实测 7729 字符，较干净 fixture 基线 9813 下降 2084 字符 / 21.24%，≤9000、降幅 ≥20% 与严格目标 ≤7850 均通过，保留全部旧锚点）；`report_agent` 接受并持久化 `status:"idle"`；WorkBuddy 路由有效并发上限 `min(policy.maxConcurrent, 2)`；`starReportText` 精简成功摘要；事件驱动 turn 级门禁与运行时并发上限；pendingSlots 预约与 active 存活保护、多会话严格归属与并发清理；面板调度摘要；状态未知/事件无法关联时 fail-open。 | **已提交并推送：`424f7e7` 的自动化 66/66（regression 28 + delegation-gate 37 + finish-attribution 1）；历史 `36d8b15` 61/61、`4aff96b` 54/54**；详见 §5.1、§11.11、§12.4 与测试用例 14G |
| G10 | 星阵面向所有工作区对话的全局编排看板（v1.24 增量，v3.12.0 之上） | 面板默认且唯一为全局视图：跨所有工作区展示全部 `running` 对话及其主/子 Agent 运行情况、任务板（含「所属对话」列）与决策日志（带工作区/对话标签）；工作区筛选与对话筛选联动、点击卡片聚焦、「查看工作区内全部对话」/「查看全部工作区」重置；`currentRunId`/`roster` 仍按调用会话隔离写入/上报归属，但不再限制面板可见范围 |

### 2.2 非目标

- 不是独立的多 Agent 调度引擎：真正创建、运行、验收子 Agent 的是主 Agent 通过 DSH 原生 `subagent` / `team_task_*` 工具完成，插件不创建也不替代这些工具；v3.8 起插件仅在 Host 侧通过 `tools/pre-execute` 拦截根 Agent 的具体执行类工具（FR-01-09），不拦截子 Agent，也不替代宿主权限控制。
- 不是标准全文数据库：内置标准只是工作索引，具体条款须以官方发布版本为准。
- 不是模型路由网关：`modelTiers` 只是给主 Agent 的提示建议，实际可用路由由 `list_subagent_models` 决定；v3.7.0 已增加真实目录可用性校验与 Host 状态感知提示，模型范围与预算护栏仍为原型规划，且仍由主 Agent 执行并上报，插件不代理模型调用。
- 不提供云端同步、多用户协作或远程访问：数据只落本机 `~/.dsh/my-teams.json`，HTTP 路由只接受本机回环来源。
- 不承诺自动执行合规审查：标准命中结果不构成法律意见。

## 3. 用户与角色

| 角色 | 说明 | 主要诉求 |
| --- | --- | --- |
| 最终用户 | 在 DSH 对话中提出任务的开发者/产品/运营等 | 用自然语言获得合适的团队协作；能在侧栏看清过程并干预；能管理自己的方法论与标准 |
| 主 Agent（lead） | 当前对话的总控 Agent，插件协议的主要执行者；v3.8 起其具体执行类工具被运行时门禁拒绝，只保留调度、委派、只读检查与 `star_report` 上报 | 拿到清晰的编队流程、方法论/标准/角色卡与上报接口；知道护栏与回退策略；被拒后知道改用 `subagent` / `subagent_fork` 委派 |
| 子 Agent（teammate） | 主 Agent 通过原生 `subagent` 创建的执行者，承担具体工作，不受运行时门禁限制 | 拿到包含宪法、领域原则、适用标准、职责、交付物、DoD 的角色卡 prompt |
| 插件宿主（DSH） | 提供 `webServer`、`systemPrompt`、`slots`、`locale` 等扩展点 | 插件按扩展点约定注册路由、提示词段与面板，不破坏宿主 |

## 4. 核心概念与术语

| 术语 | 定义 |
| --- | --- |
| 通用工作宪法 | 8 条默认原则（先读后改、最小变更、严格边界、事实与推断分离、结构化汇报、阻塞即上报、可追溯与可回滚、遵循平台原生能力），存入 `state.constitution`，可在状态文件中自定义（最多 24 条、每条 300 字），面板「方法论库」提供「✎ 编辑宪法」与「↺ 恢复默认」（动作 `update_constitution` / `reset_constitution`）；`view.constitutionModified` 标识是否与默认 8 条不同 |
| 方法论（Playbook） | 一组领域原则 + 角色分工（职责/交付物/DoD/建议档位）+ 验收清单 + 触发关键词，如「软件工程」「市场调研」 |
| 自由编队 | 不绑定方法论，由主 Agent 按目标实时决定人数、分工与模型；通用宪法仍生效 |
| 方法论策略（`methodologyPolicy`） | `policy.methodologyPolicy`，默认 `smart`：`smart` 智能模式（主 Agent 智能选择匹配方法论或自由编队，`start_run` 未指定时自动匹配，命中绑定、未命中回退自由编队）；`free` 自由编队（默认不自动匹配，仅显式 `autoMatch:true` 才自动匹配，宪法生效）；`bind` 每次运行必须绑定方法论（未指定时自动匹配命中可绑定，匹配不到或 `autoMatch:false` 且无显式 `playbookId` 则拒绝并提示选择方法论/调整策略）。旧布尔字段 `bindPlaybookByDefault` 保留兼容并始终与策略同步 |
| 行业 | 由目标文本（可带工作区提示）推断出的 12 个行业之一；`general` 为兜底但不是自动推断结果 |
| 标准库 | 8 条内置标准 + 最多 40 条用户已确认/手动新增的自定义标准；内置条目标记 `origin: "builtin"`、`confirmedByUser: false`，不是用户逐条确认 |
| 待确认草案 | 主 Agent 对库外标准联网检索后提交的 `pendingStandards`，最多 20 条；用户确认前不得当作既定约束 |
| 角色卡（role card） | 由 `role_card` 动作或内部 `roleCard()` 合成的 prompt 文本：角色标题 + 通用宪法 + 方法论原则 + 适用标准 + 角色职责/交付物/DoD + 建议模型档位 |
| 运行（Run） | 一次团队编队的记录：目标、方法论、行业、标准、状态、子 Agent、任务镜像、决策日志、时间戳；最多保留 12 条 |
| 全局视图（`globalView`） | v1.24 新增：`stateView()` / `GET /state` 的派生增量字段（不落盘），汇总所有 `status==='running'` 的 run（跨所有工作区、不受 sessionId 投影裁剪），含 `runs`/`tasks`/`agents`/`logs`/`workspaces`/`counts`；面板「实时编队」默认且唯一展示模式，无「单对话视图」模式 |
| 工作区归属（`workspaceId` / `workspaceName`） | v1.24 新增：每个 run 记录来源工作区，缺省 `'default'` / `'默认工作区'`，`start_run` 时从请求或宿主上下文采集，`normalizeRun` 保留；用于全局视图工作区筛选、卡片与任务/日志归属标签 |
| 会话归属（`currentRunId` / `roster`） | 按调用会话隔离的归属语义（写入/上报不串会话，见 FR-15 / §12.4.3）；v1.24 起仅保留归属语义，不再限制面板可见范围 |
| 子 Agent 记录 | 主 Agent 上报的成员信息：名称、角色、任务、模型、推理强度、状态、token、写范围、时间；受 `maxAgents` 上限约束 |
| 运行时委派门禁 | v3.8 新增：Host `tools/pre-execute`（`tools.guard` 兜底）对根 Agent 的具体执行类工具返回 `MY_TEAMS_ROOT_DELEGATION_REQUIRED` 拒绝；子 Agent 与无法判定的调用默认放行 |
| star_report | v3.8 新增的原生状态上报工具（host `independent`），主 Agent 唯一允许的星阵状态修改通道；与 `POST /plugins/my-teams/team` 共用 `applyTeamAction`，仅开放 16 个动作 |
| 共享任务板镜像 | 用 `sync_tasks` 从 DSH 原生 `team_task_list` 快照同步来的只读任务列表（最多 80 条），唯一事实来源仍是 DSH 任务板 |
| 决策日志 | 每个运行最多保留最近 100 条，含系统日志与用户干预日志，支持受限的 `<b>` / `<code>` 富文本 |
| 模型档位 | `strong`（强推理）/ `standard`（标准）/ `economy`（经济）三档到具体模型路由的映射，默认 `deepseek-reasoner · high` / `deepseek-chat · medium` / `deepseek-chat · low` |
| 静态名册（v2） | `teams` 中固定成员列表，可激活后通过 `@TeamName` / `@member-name` 路由 |

## 5. 产品范围与整体架构

### 5.1 范围

**基线范围（v3.10.1 已实现）**

- 预算校验与错误提示修复（v3.10.1 补丁 D-24）：`update_policy` 对 `budgetK`（5–1000）/ `maxAgents`（1–32）/ `maxConcurrent`（1–8）做严格整数校验，非法返回 `ok:false` + 精确提示且不 commit、不写盘、`state`/`updatedAt` 不变、同请求不部分落库（合法 Number 整数或纯数字字符串，如 `"137"`）；`client.js` 新增 `budgetErrorOf()`，`savePolicy()` 在任何 `api()` 调用前校验预算，非法时只显示错误、0 次 POST、不关弹窗、不改草稿；预算输入增加 `step:1` 与 `aria-label`、明确范围/单位提示；弹窗内 `.mtp-modal`（desc 之后）展示 `.mt3-err.mtp-modal-err`（`role="alert"`）；`openPolicy()` 清空旧错误、`load()` 轮询在弹窗打开期间不清错误；409 仍最多自动重试一次并保留草稿；自动化 `BUDGET-04~06`，`npm test` 39/39（regression 22 + delegation-gate 17）。

- 智能模式方法论策略（v3.10.0 新增）：`policy.methodologyPolicy`（`smart` / `free` / `bind`，默认 `smart`）；旧 `bindPlaybookByDefault` 兼容映射（`true→bind`，缺失/`false→smart`）并始终同步为 `(methodologyPolicy==='bind')`；`update_policy` 接受 `methodologyPolicy`（同时传时优先于旧字段）；`start_run` 按三策略自动匹配/命中绑定/未命中回退自由编队或拒绝并提示；提示段锚点升为 `v3.10`，新增智能模式说明与「方法论策略：<中文名>；<对应指导>」护栏行；面板「默认方法论策略」下拉三选项（`smart` / `free` / `bind`）；`state.protocolVersion:"3.10"`；运行记录 `methodologyPolicy` 快照（旧运行归一化为 `null`）；自动化 `POLICY-01~05`。
- 调度加固（v3.9.0 新增）：委派就绪硬门禁（root + session + turn，TTL 30 分钟，`finish_run`/运行结束清理）、0 子 Agent 运行拒绝 `star_report finish_run`、`ops_edit_file` 等补入拒绝清单、提示词头部「委派前置指令」、`tools/result` 429 感知调度（60 秒冷却、建议并发、拒绝重复唤醒）、`runRoster` / `stateView` 新字段与面板本次/历史成员隔离及 0 成员告警。
- 运行时门禁与原生上报（v3.8.0 新增）：Host 侧 `tools/pre-execute` 拦截根 Agent 的具体执行类工具并以 `tools.guard` 单调兜底；原生工具 `star_report`（16 个动作）；系统提示新增「运行时硬门禁（主 Agent 只调度，不亲自执行）」章节并改写自动留痕、行业标准库外检索、方法论/角色卡、干预确认、代码审查收尾与状态上报段落。
- Host 侧：两条本地 HTTP 路由（状态读写 + 团队动作）、系统提示段注入、数据加载/归一化/持久化、标准与方法论匹配、角色卡合成、运行与名册动作处理。
- Client 侧：左侧栏「星阵」入口与主面板，6 个标签页（实时编队、任务板、蓝图与历史、标准库、方法论库、静态名册）、右侧决策日志与干预区、4 类弹窗（新建团队运行、模型与预算、角色卡/提示词预览、运行报告、子 Agent 详情）。
- 独立原型：`prototype.html` 用于高保真交互参考，不依赖 DSH 运行环境，不参与插件运行时。

- **P0 修复与协议（已实现）**：① `report_agent` 接受 `status:"idle"` 并原样持久化，不再静默归为 `running`；只有实际执行的子 Agent 才上报 `running`，未知状态仍归 `running`（FR-06-16 / IDLE-01）。② 提示段升级为 `## 星阵 · 动态编队协议（v3.11 · 自动启用）`，删除/收敛重复规则；固定 fixture 实测 7729 字符（较干净 fixture 基线 9813 降 2084 字符 / 21.24%，满足 ≤9000、降幅 ≥20% 与严格目标 ≤7850），保留全部 17 项旧锚点并写入高效调度规则（先拆解 DAG、同消息并行、委派简报六要素、复用空闲成员显式绑定、429 冷却降并发/调整档位、`CONTEXT_WINDOW_EXCEEDED` 改派带精简简报、单写者、上下文卫生、避免过度编队）；实际运行态 `promptText` 随持久化 state（预算/自定义内容等）变化，本机当前 GUI state 只读观测约 8007 字符，非固定验收值（FR-01-12 / PROMPT-02）。③ WorkBuddy 路由（`workbuddy` / `workbuddy-global`）有效并发 = `min(policy.maxConcurrent, 2)`，其他路由 = `policy.maxConcurrent`（1–8，默认 4；不新增配置字段）。④ `starReportText` 成功响应精简：不再拼接完整 readiness `children` 与 `scheduling.cooldowns` JSON，保留紧凑摘要（委派就绪、429 冷却数、建议并发、当前运行/成员/任务计数）及必要信息；错误/冲突关键 message 保留（STAR-01）。
- **P1 事件驱动、fail-open（已实现）**：turn 级委派门禁订阅 DSH `session/event`（`turn/start`、`tool/call`、`turn/end`，`handleSessionEvent`，源码约 L1217/L3099）关联 turn 与 callId；上一 turn 的 `start_run` 不授权本 turn，turn/end 清理，无法关联 fail-open（GATE-11）。运行时并发上限通过 `subagent/start` / `subagent/end`（`handleSubagentStart` / `handleSubagentEnd`）统计活动子 Agent，达到上限拦截新 `subagent` 并返回 `MY_TEAMS_CONCURRENCY_LIMIT`（GATE-12）。模型层 429 感知订阅 `agent/request-finish`（`handleAgentRequestFinish`）：`failure.code==="RATE_LIMIT"` 或 HTTP status 429 时按 provider/model 路由 + 成员冷却 60 秒，冷却内 `send_message` 拒绝 `MY_TEAMS_RATE_LIMIT_COOLDOWN`，新 `subagent` 放行但提示降低并发/调整档位；`ACCOUNT_QUOTA` / `QUOTA_EXCEEDED` 等额度类不记 60 秒冷却；`tools/result` 文本 429 仅兼容兜底（`observeToolOutcome`）；name 与 childId 正确配对（GATE-13）。**429/route 冷却为插件进程级全局语义，不按会话拆分**：任一主 Agent 的 429 会影响其他会话的 `effectiveConcurrency` 与 `hint`，同成员复用也受进程级冷却影响；不同 provider/model 的 `routeCooldowns` 只影响对应路由，其他路由仍可派发；会话隔离只作用于运行/成员/任务/面板视图。上下文超限识别 `failure.code==="CONTEXT_WINDOW_EXCEEDED"`，标记 `contextExhausted`，TTL 30 分钟或 `finish_run` 清除；后续 `send_message` 拒绝 `MY_TEAMS_CONTEXT_EXHAUSTED` 并提示改派新 `subagent` 与精简简报，新 `subagent` 放行；429 冷却与上下文超限互不覆盖（GATE-14、GATE-15）。
- **面板与数据模型（已实现）**：运行中 live 面板显示 `建议并发 X/Y · 429 冷却 N 项 · 上下文超限 M 项`（`mtp-sched-summary`）；成员卡显示 `idle` 空闲、运行中、429 冷却、上下文超限（不可复用）；历史成员不计入本次运行；零成员 running 且无 `scheduling` 时主控标签为「待命」并与「⚠ 本次运行尚未委派子 Agent（0 名）」告警并存、不渲染调度摘要；缺 `scheduling` 的旧 state 兼容回退不崩溃（PANEL-02）。`stateView` / 状态接口提供 `delegation.scheduling` 派生快照（`schedulingSnapshot()`；字段见 FR-16-07）。不新增 policy 字段：`budgetK`（5–1000 整数，默认 100）、`methodologyPolicy`（smart/free/bind，默认 smart，旧 `bindPlaybookByDefault` 兼容）、`maxAgents`（1–32，默认 8）、`maxConcurrent`（1–8，默认 4）与 schema v6 均不变。
- **提示段实测记录的演进（已实现，PROMPT-02）**：v1.12 规划期 2026-12-31 10:15:51 只读 GET 当时 state 观测到 `promptText.length = 9876` 字符（84 行，UTF-8 18739 bytes），该值仅为当时运行态观测（真实 HOME 含已有 teams/standards 时甚至约 7889），**不是固定 fixture 基线**。v3.11.0 历史口径（v3.12.0 当前口径见 §12.5.11）：干净 fixture 基线 `6c5d78c`（v3.10）**9813 字符** → v3.11（`1ef14e7`/`4aff96b`）**7729 字符**，减少 **2084**、降幅 **21.24%**，阈值 ≤9000、≥20%、严格目标 `floor(9813×0.8)=7850`；PROMPT-02 在测试中固定 fixture 且断言 `promptSection.text()` 与 `starReport({action:"preview"}).promptText` 相等。实际运行态会随持久化 state（预算/自定义内容等）变化，本机 GUI state 只读观测约 8007 字符，不作为固定验收值。
- **历史规划与非目标**：v1.12 曾把以上内容列为「v3.11.0 规划（尚未实现）」；v3.11.0 已全部实现：`1ef14e7` 新增 9 条自动化（48 = 原 39 + 新增 9），`cee5368` 新增 RUN-01、SCHED-01（50 条），`4aff96b` 新增 RUN-02、RUN-03、HIGH-1、LOW-1（**54 条 = regression 25 + delegation-gate 29**）。P2 可选项（如 `write_scopes` 重叠软告警）仅列入后续路线；真实浏览器/真实会话端到端仍为探索项（R0），不计为自动化通过。
- **全局视图增量（v1.24，2027-01-02，已合入 main `cb8ecb3`，PR #3/#4/#5，自动化 135/135）**：星阵定位为面向所有工作区对话的全局编排看板；`view.globalView` 汇总所有 `status==='running'` 的 run（含 `workspaceId`/`workspaceName`、tasks/agents/logs 归属、`workspaces`、`counts`），不受 sessionId 投影裁剪；面板「实时编队」为全局视图唯一模式（工作区/对话筛选、对话卡片、聚焦详情、两种重置），任务板 6 列含「所属对话」，右侧决策日志带工作区/对话标签；`currentRunId`/`roster` 及写入/上报的会话隔离语义保持不变；不新增 HTTP 动作，`star_report` 仍 16 个动作，schema v6 不变。
**后续范围**：见第 12 节。

**v3.7.0 模型策略与快捷档位干预（部分落地）**

模型与预算弹窗的插件部分（真实目录下拉、Host 白名单校验、预算可编辑、提示词按 Host 状态生成，FR-07-06/07）已在 v3.7.0 落地；下列各项仍仅在 `prototype.html` 原型实现并验证：

- 保留全局三档映射，保存前按 `list_subagent_models` 返回的实际可用路由校验；不可用路由禁止选择，校验失败不能保存。
- 按角色 / 成员的档位偏好（自动 / 经济 / 标准 / 强推理），只指定档位、不绑定精确模型 ID；成员级偏好优先于角色偏好。
- 允许 / 禁用模型范围（不限制 / 仅允许勾选 / 禁用勾选），保存时校验与三档映射不冲突。
- 预算护栏：预警阈值与超限动作（仅提示 / 暂停新增成员 / 停止运行），触发时写入决策日志并更新运行状态。
- 运行中快捷「调整档位」干预：成员卡片下拉与右侧快捷胶囊；只改档位偏好，最终由主 Agent 执行并上报实际路由，分工与任务不变。

### 5.2 架构与数据流

```
用户（对话自然语言）
   │
   ▼
主 Agent（当前会话）
   │  系统提示段：my-teams:active（order 8500，interpolate:false）
   │  动态编队协议 + 宪法 + 方法论库清单 + 标准库清单 + 上报说明 + 已激活静态名册
   │
   ├─ star_report {action:"match_standard"}  → 行业 + 标准命中/检索词
   ├─ star_report {action:"propose_standard"} → 待确认草案
   ├─ star_report {action:"match_playbook"}  → 方法论或自由编队
   ├─ star_report {action:"role_card"}       → 角色卡文本
   ├─ 原生 subagent / subagent_fork 工具创建子 Agent（星形编队，不递归；子 Agent 承担写文件/命令/检索/审查等具体工作）
   ├─ 原生 team_task_* 管理任务板
   ├─ star_report 上报 start_run / report_agent / sync_tasks / log_decision / pending_interventions / ack_intervention / finish_run
   └─ （根 Agent 调用 write / ops_bash / web_* / codex_review_start 等具体执行类工具时被 tools/pre-execute 拒绝）
                     │
                     ▼
          ~/.dsh/my-teams.json（schema v6，锁 + 临时文件原子替换）
                     │
                     ▼
   Client 面板（GET state，运行中 2.5s 轮询；动作 POST team；读取 state.globalView）
                     │
                     ▼
用户查看全局视图（所有工作区运行中对话、主/子 Agent、任务板、决策日志）/ 历史 / 标准 / 方法论 / 名册，并做配置交互
```

**关键边界**：面板与 HTTP 路由是「协议注入 + 可观测性 + 配置管理」层。面板的「启动编队」只登记一条 `running` 的运行记录并匹配方法论/标准，不会把目标发送到对话，也不会直接创建子 Agent；实际派发仍需用户在对话中向主 Agent 下达目标，由主 Agent 按协议委派子 Agent 执行并通过 `star_report` 上报。v3.8.0 起，主 Agent 的「调度/委派/只读检查/`star_report`」类工具放行，具体执行类工具在 `tools/pre-execute` 被拒绝（`MY_TEAMS_ROOT_DELEGATION_REQUIRED`）；面板、client 与子 Agent 仍可直接调用 HTTP 路由。

## 6. 功能需求

优先级定义：P0 = 核心链路，缺失则产品不成立；P1 = 重要体验/管理能力；P2 = 增强项。

### FR-01 通用工作宪法

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-01-01 | 提供 8 条默认通用工作宪法，作为所有子 Agent 的最低行为契约 | P0 | 已实现：`CONSTITUTION` 8 条写入 `seed()` 与 `normalize()` 兜底 |
| FR-01-02 | 宪法始终出现在注入主 Agent 的系统提示段中，自由编队同样生效 | P0 | 已实现：`sectionText()` 固定输出；`roleCard()` 固定输出 |
| FR-01-03 | 宪法可由状态文件自定义，空数组/缺失时回退默认；最多 24 条、每条 300 字 | P1 | 已实现于 `normalize()`；**已实现面板编辑与恢复默认（v1.14）**：「方法论库」标签宪法卡片提供「✎ 编辑宪法」弹窗（textarea 每行一条、条目计数、前端预校验，非法不关弹窗）与「↺ 恢复默认」按钮（默认态禁用+确认弹窗）；保存调用 `update_constitution`、恢复调用 `reset_constitution`（动作契约见 §9.3），非法输入服务端拒绝且状态不变 |
| FR-01-04 | 注入文本不被模板插值破坏（包含 `{`、`}`、`$` 等字符时原样保留） | P1 | 已实现：`interpolate: false` |
| FR-01-05 | **自动启用**：注入提示以最高优先级声明本协议对会话内每次请求默认生效；主 Agent 自行完成行业识别、标准匹配、方法论选择、任务拆解、成员命名与编队执行，不得要求用户 @ 团队/成员、写出任何名称或手动开启/配置；仅用户明确说「不需要团队 / 只要简短回答 / 不要创建子 Agent」时跳过，简单闲聊或单步事实问答可简短直接回答 | P0 | 已实现于 `sectionText()`「自动启用」小节（v3.3） |
| FR-01-06 | **可见启用标记与自动留痕**：每次实际启动编队（创建 ≥1 个子 Agent）时，主 Agent 必须在创建第一个子 Agent 前的第一条用户可见回复开头输出 `星阵已启用 · 本次编队：N 名成员（角色1 / 角色2 / …）`，不能只写在内部思考中；并先调用 `start_run` 再调用 `log_decision` 写入编队决策，使面板出现本次运行与日志；未创建子 Agent 的简单问答或用户跳过团队时不输出该标记 | P0 | 已实现于 `sectionText()`「自动启用」小节（v3.3） |
| FR-01-07 | **编程任务收尾自动只读代码审查（v3.4）**：编程任务（新增或修改代码、脚本、配置、补丁）完成并验证后，主 Agent 检查自研插件 `dsh-plugin-codex-review` 是否已安装、已启用且 `codex_review_start` 可用。未安装时先询问是否安装并用它做只读审查，用户明确同意后才安装启用；已安装且已启用时，仅当会话权限为 `danger-full-access`（完全权限）或更高才直接调用，若为 `workspace-write`、`read-only`、其他较低权限或无法确认权限，必须先询问用户是否使用该插件做只读审查，明确同意后才调用；只调用 `codex_review_start` 并轮询 `codex_review_status`，禁止自动修复、合并、跳过、提交或推送；blocker/high 问题汇报后询问用户是否修复 | P0 | 已实现于 `sectionText()`「编程任务收尾：自动只读代码审查（v3.4 新增）」小节；桌面配置开启 `exposeChatControls: true` 后工具已注册。v3.8.0 起主 Agent 自身的 `codex_review_start` 被运行时门禁拒绝，实际审查由子 Agent 执行，主 Agent 仅以 `codex_review_status` / `codex_review_pr_status` 只读轮询 |
| FR-01-08 | **强制并行委派与成员隔离（v3.6）**：可拆分为两个及以上独立子任务时，主 Agent 必须在同一条助手消息中一次性发起全部可并行的 `subagent` 调用（至少并行 2 名），不得串行逐个创建；主 Agent 只负责拆解、协调、集成、验收与沟通，禁止独自包揽全部实现而让子 Agent 空闲；会话中历史「可续接」子 Agent 默认空闲、不计入本次运行，每次 `start_run` 后须重新创建或明确续接并 `report_agent` 绑定；仅实际执行的成员可上报 `running`，空闲/等待须如实上报 `idle`/`waiting` | P0 | 已实现于 `sectionText()`「自动启用」小节的 v3.6 三条约束与流程第 4 步；v3.8.0 起增加运行时门禁（FR-01-09），主 Agent 亲自执行具体工作的工具会被直接拒绝；但门禁只覆盖已列出的工具名/模式，未知工具默认放行，也不能保证模型一定把任务委派完整（见 D-17） |
| FR-01-09 | **运行时委派硬门禁（v3.8）**：主 Agent（根 Agent）只做调度、拆解、委派与验收，不得亲自执行具体工作。根 Agent 调用文件写入/编辑（含 `ops_edit_file` / `ops_write_file` / `ops_apply_patch` / `ops_delete_file` / `ops_move_file` 等 `ops_*` 文件编辑工具）、shell/命令、终端/桌面控制、联网搜索/抓取、代码执行、代码审查执行、定时任务写入、插件管理（`plugin_manager`）、worktree 切换（`enter_worktree` / `exit_worktree`）、终止后台任务（`job_kill`）等具体执行或副作用类工具时，由 Host 的 `tools/pre-execute` 拒绝（`info.name = MyTeamsDelegationGateError`、`info.code = MY_TEAMS_ROOT_DELEGATION_REQUIRED`，`reason` 固定提示改用 `subagent` / `subagent_fork` 委派并写明具体任务/验收标准，状态上报走 `star_report`），并以 `tools.guard` 单调兜底；子 Agent 不受门禁限制（但子 Agent 不能调用 `star_report`，见 FR-06-15）；`exec.agent` 缺失、`subagents` 服务缺失或 `rootOf` 抛错时门禁默认放行；未知工具默认放行；纯文本问答不受影响。主 Agent 仍可调用调度/委派/只读检查工具，包括 `ops_discover_tools`、`job_output`、`job_list`、`terminal_read`、`terminal_list`、`user_terminal_read`、`user_terminal_list`、`windows_mcp_doctor`（只读诊断，不安装/不修复）；`terminal_open` / `terminal_send` / `terminal_close` / `terminal_signal` 仍拒绝。协议提示头版本锚点为 `v3.11`（v3.8 起通过运行时门禁约束，v3.10.0 升级为 v3.10，v3.11.0 升级为 v3.11）；代码审查收尾明确为「主 Agent 必须完成代码审查收尾（委派子 Agent 执行）」，可用性检查通过 `ops_discover_tools` / 只读工具确认或委派子 Agent 确认，主 Agent 不自己调用 `codex_review_start` | P0 | 已实现于 `index.js`（v3.8.0 引入，v3.9.0 加固，v3.10.0 锚点升级）：`STAR_REPORT_ACTIONS` / `ALLOWED_TOOLS` / `ALLOWED_TOOL_PATTERNS` / `DENIED_TOOLS` / `DENIED_TOOL_PATTERNS` / `classifyTool` / `isRootAgentCall` / `evaluateToolGate`；`ctx.on('tools/pre-execute', ...)` 与 `ctx.inject(['tools'], c => c.tools.guard(...))`；`sectionText()` 新增「运行时硬门禁（主 Agent 只调度，不亲自执行）」章节；自动化 `GATE-01~06`、`PROMPT-01`
| FR-01-10 | **调度加固（v3.9）**：① **委派就绪硬门禁**：`star_report start_run` 成功后按 root + session（`exec` 能取到 `turnId` 时同时绑定该 turn）记录委派就绪（TTL 30 分钟）；根 Agent 的 `subagent` / `subagent_fork` / `subagent_codex` 仅在命中有效就绪且对应运行仍为 `running` 时放行，否则拒绝并返回 `info.name = MyTeamsDelegationReadinessError`、`info.code = MY_TEAMS_START_RUN_REQUIRED`，提示先 `start_run` 再同一条消息内并行派发；跨 turn、TTL 过期、`finish_run` 后、运行被停止后均拒绝；`finish_run` 只清理对应运行的 readiness；② **0 子 Agent 运行保护**：`star_report finish_run` 对仍为 `running` 且已登记成员为 0 的运行返回失败并提示先创建并登记成员（HTTP/面板仍可中止）；③ **前置委派指令**：注入提示头部新增精简「委派前置指令（最优先，极简照做）」5 条；④ **429 感知调度**：Host `tools/result` 观察到 `subagent` / `spawn` / `send` 类工具失败且匹配 `429` / `rate limit` / `too many requests` / `quota exceeded` / `额度不足` / `请求过于频繁` 时，为目标记录 60 秒冷却、降低建议并发，冷却期内拒绝重复唤醒同一目标（`send_message` / `subagent`，`MY_TEAMS_RATE_LIMIT_COOLDOWN` / `MyTeamsRateLimitCooldownError`），其他目标仍放行；⑤ **面板成员隔离**：`state` 新增 `protocolVersion:"3.9"`、`currentRunId`、`roster`（`currentMembers` / `historyMembers`）、`delegation`（`readiness` / `scheduling`），`runs[]` 带 `isCurrent` / `memberScope` / `agentCount`；`client.js` 本次运行成员计入指标、历史成员单独列出且注明「不计入本次运行」、0 子 Agent 时显示告警，并兼容旧 `state`（无 `roster` / `currentRunId` 时回退计算） | P0 | 已实现于 `index.js` / `client.js`（v3.9.0）：`delegationReadiness` / `recordDelegationStart` / `readinessForExec` / `clearDelegationReadinessForRun` / `pruneDelegationReadiness` / `delegationReadinessSnapshot`；`delegationScheduling` / `observeToolOutcome` / `schedulingSnapshot` / `schedulingDecision` / `resetDelegationScheduling`；`runRoster` / `stateView`；自动化 `GATE-06~10`、`PANEL-01`、`PROMPT-01` |
| FR-01-11 | **智能模式方法论策略（v3.10）**：`policy.methodologyPolicy` 取值 `smart`（默认）/ `free` / `bind`（FR-07-01）；语义见 FR-06-02：`smart` 智能模式——主 Agent 依据任务目标、复杂度、跨角色协作需要智能选择匹配方法论或自由编队，`start_run` 未指定 `playbookId` 且 `autoMatch !== false` 时自动 `matchPlaybook`，命中则绑定（置信度照旧），未命中回退自由编队；不得牵强套用，也不得要求用户选择。`free` 自由编队——未指定 `playbookId` 时默认不自动匹配（除非显式 `autoMatch:true`），自由编队、宪法生效。`bind` 每次运行必须绑定方法论——未指定 `playbookId` 且 `autoMatch !== false` 时可自动匹配，匹配不到（或 `autoMatch:false` 且无显式 `playbookId`）则拒绝并提示选择方法论/调整策略。提示段在 v3.10.0 时点锚点为 `## 星阵 · 动态编队协议（v3.10 · 自动启用）`（v3.11.0 起统一升级为 v3.11，见 FR-01-12），流程第 3 步与方法论库行统一为智能模式表述，运行护栏行注明「方法论策略：<中文名>；<对应指导>」；面板策略弹窗提供三选项下拉并同步保存 `methodologyPolicy`（FR-07-04）；旧 `bindPlaybookByDefault` 兼容映射并始终同步（FR-07-02）；运行记录 `methodologyPolicy` 快照 | P0 | 已实现于 `index.js` / `client.js`（v3.10.0）：`methodologyPolicy` / `normalizePolicy` 兼容映射、`matchPlaybook` 调用与 `start_run` 分支、`update_policy` 校验、`sectionText()` 提示段与护栏行、策略弹窗三选项；自动化 `POLICY-01~05`、`PROMPT-01`、`ORCH-01`（版本锚点升级为 `v3.10`） |
| FR-01-12 | **高效调度提示段与协议收敛（v3.11 已实现）**：提示段锚点升级为 `## 星阵 · 动态编队协议（v3.11 · 自动启用）`；删除/收敛重复规则，保留全部旧锚点（见测试用例 14G.1：委派前置指令、同消息并行、0 成员不能 finish、429 调度、运行时硬门禁、历史成员不算本次团队、状态如实上报、自动只读代码审查等）；新增高效调度规则：先拆解 DAG（依赖/可并行批次/验收标准/write_scopes）、同消息并行可并行批次、委派简报六要素「具体任务 / 验收标准 / 写入范围 / 交付物 / 背景与输入（文件路径）/ 回报格式（产出、依据、未完成或风险、待确认）」、空闲成员续接须显式绑定为本次成员、429 冷却降并发/调整档位、`CONTEXT_WINDOW_EXCEEDED` 不重试同一 Agent、改派新 `subagent` 并带精简简报、单写者、上下文卫生、避免过度编队（小任务 1 名、最多 8）。固定 fixture 实测 7729 字符，较干净 fixture 基线 9813 字符下降 2084 字符（21.24%），≤9000、降幅 ≥20% 与严格目标 ≤7850 均通过；实际运行态 `promptText` 随持久化 state（预算/自定义内容等）变化，例如本机当前 GUI state 只读观测约 8007 字符，非固定验收值。 | P0 | **已实现于 v3.11.0（提交 `4aff96b`）**：`sectionText()` / `starReportText()`；自动化 `PROMPT-02`（固定 fixture 断言 7729 且 `promptSection.text()` 与 `preview.promptText` 相等）；`PROMPT-01` 回归通过 |
| FR-01-13 | **事件驱动的运行时调度与门禁加固（v3.11 已实现）**：① turn 级委派门禁：订阅 DSH `session/event`（`turn/start`、`tool/call`、`turn/end`）由 `handleSessionEvent` 关联 root、session、turn、callId；仅当前 turn 的 `start_run` 就绪才放行根 Agent 的 `subagent` 调用，上一 turn 的就绪不授权本 turn，turn/end 清理，无法关联时 fail-open；未就绪返回 `MY_TEAMS_START_RUN_REQUIRED`。② 运行时并发上限：`subagent/start`（`handleSubagentStart`）/`subagent/end`（`handleSubagentEnd`）统计活动子 Agent，达上限拦截新 `subagent` 调用并返回 `MY_TEAMS_CONCURRENCY_LIMIT`；WorkBuddy 路由（`workbuddy` / `workbuddy-global`）有效并发上限 = `min(policy.maxConcurrent, 2)`，其他路由上限 = `policy.maxConcurrent`（1–8，默认 4；不新增配置字段）；状态未知 fail-open。③ 模型层 429 感知：`agent/request-finish`（`handleAgentRequestFinish`）在 `failure.code==="RATE_LIMIT"` 或 HTTP status 429 时按 provider/model 路由 + 成员记录 60 秒冷却；冷却内对受影响成员 `send_message` 返回 `MY_TEAMS_RATE_LIMIT_COOLDOWN`（含剩余秒数）；新 `subagent` 放行但提示降低并发/调整档位；`ACCOUNT_QUOTA` / `QUOTA_EXCEEDED` 等额度类不记 60 秒冷却；`tools/result` 文本 429 仅兼容兜底（`observeToolOutcome`）；name 与 childId 正确配对避免误伤其他成员/路由。④ 上下文超限：识别 `agent/request-finish` 的 `failure.code==="CONTEXT_WINDOW_EXCEEDED"`，标记 `contextExhausted`（TTL 30 分钟或 `finish_run` 清除）；后续 `send_message` 到该 Agent 被拒并返回 `MY_TEAMS_CONTEXT_EXHAUSTED`，提示不要重试同一 Agent、改派新 `subagent` 并压缩简报；新 `subagent` 放行；429 冷却与上下文超限互不覆盖、各自 TTL 独立。⑤ 事件/字段/映射缺失或状态未知时 fail-open，不误拦既有调用。⑥ 派生调度快照 `delegation.scheduling` 与面板摘要见 FR-08-17 / FR-16-07；不新增 policy 字段、schema v6 不变；⑦ `starReportText` 精简见 §9.4 与 STAR-01；不开放新动作。⑧ 多会话运行隔离（`4aff96b`）：`normalizeSessionId`（trim+clip 120）写/读/比较同源，`runBelongsToSession` 兼容遗留 null/`''`，`resolveTeamRun`/`selectViewRun` 仅回落无 `sessionId` 的遗留 run、绝不回落到其他会话 run，`client.js` 以 `useSessions`/`getCurrentSessionId` 取当前会话并在 GET（`?sessionId=`）与 POST body 携带 `sessionId`，面板 `start_run` 带 `sessionId`/`runId`，`roster.currentMembers` 优先消费（旧格式回退 `active.agents`），`LEGACY_PROTOCOL_VERSIONS` 加入 `'3.11'`。 | P1 | **已实现于 v3.11.0（提交 `4aff96b`）**：`index.js` 事件钩子（`ctx.on('session/event')`→`handleSessionEvent` L1217/L3099、`subagent/start`→`handleSubagentStart` L1306、`subagent/end`→`handleSubagentEnd` L1368、`agent/request-finish`→`handleAgentRequestFinish` L1421、`tools/result` 兼容兜底 `observeToolOutcome`；`pushSchedulingEvent` L1203 / `pruneScheduleState` L1533 / `schedulingSnapshot` L1594 / `schedulingDecision` L1692 / `concurrencyDecision` L1741 / `evaluateToolGate` L1835 / `starReportText` L1963，均为提交 `1ef14e7` 源码行号）；自动化 `GATE-11~15` |

**验收标准**：调用 `preview` 或查看系统提示段，可见 8 条默认宪法；删除自定义宪法（置空）后仍输出默认 8 条；自由编队运行的 `roleCard` 中同样包含宪法小节；提示段首部包含「自动启用（最高优先级，无需用户触发）」小节与「不得要求用户 @ 团队或成员」约束；并包含「可见启用标记（必须执行）」「自动留痕（必须执行）」「必须并行委派（必须执行）」「历史成员不算本次团队」「状态如实上报」约束，分别要求用户可见的 `星阵已启用 · 本次编队：…` 标记、`start_run` + `log_decision` 上报、同一助手消息内一次性发起全部可并行 `subagent`、隔离历史可续接空闲成员与如实上报状态；同时包含「编程任务收尾：自动只读代码审查（v3.4 新增）」小节，明确编程任务触发、插件检查、完全权限启动（由子 Agent 执行 `codex_review_start`，主 Agent 只读轮询）与较低/未知权限先询问、只读边界与结果汇报；v3.8 起还包含「### 运行时硬门禁（主 Agent 只调度，不亲自执行）」章节，明确主 Agent 职责、禁止亲自执行清单、允许工具清单、失败/超时/429 时重新委派而非接管、状态上报只走 `star_report`，且原有协议锚点保留（自动化 PROMPT-01 验证）。v3.9 起提示段首部还包含「### 委派前置指令（最优先，极简照做）」：先 `star_report start_run`、同一条消息并行派发 `subagent`、主 Agent 只调度/拆解/验收、未先 `start_run` 的 `subagent` 被运行时拒绝（`MY_TEAMS_START_RUN_REQUIRED`）、0 名子 Agent 的运行不能 `finish_run`、429 调度（不重复唤醒同一失败 Agent，记录冷却、降低并发、顺序重试或改派）。v3.10 时点提示段版本锚点为 `v3.10`（当时替换旧 `v3.9` 锚点；v3.11.0 起统一升级为 `v3.11`，见 FR-01-12），流程第 3 步与方法论库行说明智能模式（主 Agent 依据任务目标、复杂度、跨角色协作需要先调用 `match_playbook` / `match_standard` 智能选择匹配方法论或自由编队，不得牵强套用，也不得要求用户选择），运行护栏行包含「方法论策略：智能模式（根据任务情况智能选择）」或当前策略对应的中文名与指导（自动化 `POLICY-05` / `PROMPT-01` / `ORCH-01` 验证）。v3.11.0 起提示段锚点为 `v3.11`，包含高效调度规则并保留全部旧锚点，固定 fixture 实测 7729 字符、较干净 fixture 基线 9813 降 2084 字符 / 21.24%（≤9000、降幅 ≥20%、严格目标 ≤7850；自动化 `PROMPT-02` 验证）。

### FR-02 行业识别

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-02-01 | 依据目标文本 + 可选 `workspaceHint` 推断行业，输出行业、置信度、候选列表与命中词 | P0 | 已实现：`detectIndustry()` 对 12 行业除 `general` 外做关键词打分 |
| FR-02-02 | 行业专属词优先；`ai`、`app`、`产品`、`平台`、`开发`、`系统`、`插件`、`测试` 等泛词只作兜底弱信号，避免「医疗 App」被误判为互联网/软件 | P0 | 已实现：`GENERIC_INDUSTRY_WORDS` 先跳过；无专属命中时才对泛词计数，得分仅为命中个数 |
| FR-02-03 | 英文/数字关键词按词边界匹配（避免 `ai` 命中 `email` 等）；中文按子串匹配 | P1 | 已实现：`keywordHit()` 对 `/^[a-z0-9]+$/i` 使用边界正则，其余 `includes` |
| FR-02-04 | 置信度规则：无命中 0；并列或总分 ≤1 时 0.35；否则 `min(0.98, 0.5 + score*0.05 + min(0.15, margin*0.03))`，保留两位小数 | P1 | 已实现于 `detectIndustry()` |
| FR-02-05 | `match_standard` 支持 `industryId` 显式指定行业，覆盖自动识别 | P1 | 已实现；未知 `industryId` 回退自动识别 |
| FR-02-06 | 候选列表返回得分 ≥1 的前 4 个行业（按分数降序） | P2 | 已实现；泛词兜底时 `candidates` 可能为空 |

**验收标准（已实测）**：

- 目标「做一个面向欧盟用户的健康数据 App」→ 行业 `healthcare`（医疗与健康），置信度 0.90，命中 `iso-13485`、`iso-iec-27001`、`gdpr` 共 3 项。
- 目标「做一个 AI 客服产品，包含评测与兜底方案」→ 仅泛词兜底，行业 `ai`，置信度 0.35，标准命中 3 项。
- 目标「今天天气怎么样」→ 行业为空，置信度 0。

### FR-03 标准库与标准确认流程

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-03-01 | 内置 8 条标准工作索引：GB/T 35273—2020、ISO/IEC 42001:2023、ISO/IEC 27001:2022、WCAG 2.2、GB/T 8567—2006、PCI DSS v4.0、ISO 13485:2016、EU GDPR (2016/679) | P0 | 已实现：`BUILTIN_STANDARDS`，`origin: "builtin"`、`confirmedByUser: false`、`status: "confirmed"` |
| FR-03-02 | 用户已确认/手动新增的标准存于 `customStandards`（最多 40 条），可删除；内置标准不可覆盖、不可删除 | P0 | 已实现：`add_standard`、`confirm_standard`、`delete_standard` 校验内置 id |
| FR-03-03 | 按行业 + 关键词匹配标准库：行业匹配优先，其次关键词命中数，通用标准靠后；最多返回 8 条 | P0 | 已实现：`matchStandards()`；中文关键词长度 ≥2、英文 ≥3 才计命中；行业匹配或关键词命中任一即可进入候选 |
| FR-03-04 | 命中时返回 `status:"hit"`、`standards` 与提示「具体条款以官方发布版本为准」；未命中时返回 `status:"miss"`、`searchQueries`（3 条，无行业时 1 条默认检索式）与检索提示 | P0 | 已实现；检索词由行业 `query`、行业名 + 强制标准官方发布、目标摘要 + 适用标准等拼出 |
| FR-03-05 | 对库外标准须先联网检索，再由主 Agent 调用 `propose_standard` 提交草案；草案必须有 `id`、`name`、`source` 或 `url` 之一、`principles` 或 `checklist` 之一。v3.8 起主 Agent 自身的 `web_search` / `web_fetch` 被运行时门禁拒绝，检索须委派子 Agent 执行并回报 | P0 | 已实现；`normalizeStandard()` 归一化后强制 `status:"draft"`、`confirmedByUser:false`、写 `proposedAt`；v3.8.0 起检索由子 Agent 执行，主 Agent 负责 `propose_standard` / `confirm_standard`（自动化 GATE-01/02 验证 web 工具对根 Agent 被拒、子 Agent 放行） |
| FR-03-06 | 草案进入 `pendingStandards`（最多 20 条），同 id 重复提交覆盖旧草案；与内置或已入库自定义标准同 id 时拒绝 | P0 | 已实现；新草案 `unshift` 后 `slice(0, 20)` |
| FR-03-07 | 用户明确确认后才可入库：`confirm_standard` 必须携带 `confirmed: true`、已存在的 `draftId`，且提交的 `standard`（可选）归一化后 id 必须与草案一致；确认后从待确认区移除并写入 `customStandards`，`status:"confirmed"`、`confirmedByUser:true`、`origin:"user"` | P0 | 已实现 |
| FR-03-08 | 用户可驳回草案（`reject_standard`），驳回即从待确认区删除，不进入标准库 | P1 | 已实现 |
| FR-03-09 | 面板可手动新增并确认标准（`add_standard`），直接写入 `customStandards` 并标记用户已确认；同 id 自定义标准覆盖 | P1 | 已实现；需注意手动新增视为用户直接确认，不经过待确认区 |
| FR-03-10 | `role_card` 可将指定 `standardIds` 与目标匹配命中的标准合并去重后写入角色卡 | P1 | 已实现：`selected` 在前、`goalStandards` 在后按 id 去重；显式 `standardIds` 时仍会附加目标匹配结果 |
| FR-03-11 | 注入提示中列出内置 + 自定义标准清单，并注明内置仅为工作索引；未确认草案不得当作既定约束 | P0 | 已实现于 `sectionText()` |

**验收标准**：

- 提交缺 `source`/`url` 或既无 `principles` 又无 `checklist` 的草案 → 返回失败，待确认区不变。
- `confirm_standard` 不带 `confirmed:true` → 失败，草案仍在待确认区。
- 确认有效草案 → 待确认区移除、已确认库新增且带「用户已确认」标签；`role_card` 指定该 id 时包含其原则。
- 删除内置标准 → 失败「内置标准不可删除」；删除自定义标准 → 从已确认库消失。

### FR-04 方法论库（Playbooks）

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-04-01 | 内置 6 套方法论：`software-engineering` 软件工程（5 角色）、`ai-product-design` AI 产品开发（6）、`internet-product-design` 互联网产品开发（6）、`marketing` 营销推广（5）、`market-research` 市场调研（6）、`general-writing` 通用写作与整理（4） | P0 | 已实现：`BUILTIN_PLAYBOOKS`，每套含 description/keywords/principles/roles/checklist |
| FR-04-02 | 依据目标 + `workspaceHint` 对方法论关键词打分：中文/英文关键词按 `text.includes`，长度 ≥3 加 2 分否则加 1 分 | P0 | 已实现：`matchPlaybook()` |
| FR-04-03 | 最高分 < 2 时视为未命中，回退自由编队（`playbook:null`、`confidence:0`），仍返回前 3 候选与宪法 | P0 | 已实现 |
| FR-04-04 | 命中时置信度 `min(0.98, 0.55 + score*0.05 + min(0.15, margin*0.03))`，保留两位小数 | P1 | 已实现 |
| FR-04-05 | 用户可在面板选择内置/自定义方法论或「自由编队」启动运行；策略弹窗「默认方法论策略」下拉提供 `smart` / `free` / `bind` 三选项（FR-07-04）。`smart` 时未指定 `playbookId` 自动匹配、命中绑定、未命中自由编队；`free` 默认不自动匹配（显式 `autoMatch:true` 除外）；`bind` 时未指定 `playbookId` 且自动匹配不到（或 `autoMatch:false` 无显式方法论）的 `start_run` 被拒绝并提示选择方法论/调整策略 | P0 | 已实现于 `start_run`、`normalize()` 与策略弹窗；面板新建弹窗可选自动/自由/具体方法论，不再强制用户先选方法论 |
| FR-04-06 | 支持自定义方法论：`save_playbook` 校验 id + name，最多 20 条；内置 id 不可覆盖；同 id 自定义方法论覆盖更新 | P1 | 已实现；自定义列表 `push` 后 `slice(0, 20)`，超过 20 条时后加入者被静默丢弃 |
| FR-04-07 | 自定义方法论字段归一化：id 仅保留字母数字下划线连字符，name/description 截断，keywords 小写去重前 40，principles ≤16 条每条 300，roles ≤16（tier 仅 strong/standard/economy，否则 standard），checklist ≤16 | P1 | 已实现于 `normalizePlaybook()` |
| FR-04-08 | 面板可删除自定义方法论；内置方法论不显示删除入口 | P1 | 已实现；服务端 `delete_playbook` 对内置 id 静默成功（无实际变化） |
| FR-04-09 | 面板可查看每套方法论的原则、验收清单、角色分工与档位，可预览角色卡（`role_card`） | P0 | 已实现 |
| FR-04-10 | 面板「新建自定义方法论」表单支持名称、id、描述、触发关键词、领域原则（每行一条）；新建角色列表为空 | P1 | 已实现；角色编辑不在 UI 范围，可通过 API 保存含 roles 的方法论 |

**验收标准（已实测）**：

- 「修复插件升级后加载失败的问题并补充测试」→ `software-engineering`，置信度 0.79，命中「修复、插件、测试」。
- 「调研国内 AI 编程助手市场并输出 MRD」→ `market-research`，置信度 0.81，命中「调研、市场、mrd」。
- 「今天天气怎么样」→ `playbook:null`，置信度 0。
- 「测试」→ 得分 1 < 2，自由编队。

### FR-05 角色卡合成

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-05-01 | 角色卡标题格式 `## 角色卡：<角色名或 roleName> · <方法论名或"自由编队">` | P1 | 已实现 |
| FR-05-02 | 依次输出通用宪法、领域方法论原则、适用行业标准（编号/名称/来源/链接/原则）、本角色职责、交付物、完成定义（DoD）、建议模型档位与对应路由 | P0 | 已实现于 `roleCard()`；无角色匹配时只输出前几节 |
| FR-05-03 | `role_card` 动作支持 `playbookId`、`roleName`（缺省「自由角色」）、`goal`、`workspaceHint`、`industryId`、`standardIds`；始终返回 `ok:true` 与 `roleCard` | P1 | 已实现；未知 `playbookId` 等价于不绑定方法论 |

### FR-06 运行生命周期与实时上报

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-06-01 | `start_run` 必须提供目标（去除首尾空白后非空，≤600 字）；可指定 `playbookId`、`autoMatch`（默认 true）、`workspaceHint`、`industryId` | P0 | 已实现 |
| FR-06-02 | `start_run` 按策略 `policy.methodologyPolicy` 决定自动匹配：`smart`（默认）——未指定 `playbookId` 且 `autoMatch !== false` 时自动 `matchPlaybook`，命中绑定（置信度照旧），未命中回退自由编队（`playbook:null`、`confidence:0`）；`free`——未指定 `playbookId` 时默认不自动匹配（除非显式 `autoMatch:true`），自由编队、宪法生效；`bind`——未指定 `playbookId` 且 `autoMatch !== false` 时可自动匹配，匹配不到（或 `autoMatch:false` 且无显式 `playbookId`）则拒绝并提示选择方法论或调整默认方法论策略；显式指定 `playbookId` 时三策略均放行且不做自动匹配 | P0 | 已实现于 `start_run`（v3.10.0）；`matchPlaybook(state, goal, industryId)` 算法与置信度公式不变（FR-04-03/04） |
| FR-06-03 | 运行记录行业与标准状态：标准库命中 → `library`；未命中但存在与识别行业同名的待确认草案（或草案 `industries` 含该行业 id）→ `pending_confirmation`；否则 `none`；无识别行业时任何待确认草案都算相关。`standardIds` / `standardNames` 只记录标准库命中项，不包含待确认草案 | P0 | 已实现 |
| FR-06-04 | 运行默认决策：自动匹配绑定时写匹配结论与置信度；用户显式指定方法论时写「用户指定方法论「名称」，按角色卡动态编队」且不含置信度；自由编队时说明由主 Agent 实时决定并全员遵守宪法（`smart` 自动匹配未命中 / `free` 未匹配均走此文案）；启动时写两条系统日志（创建运行 + 行业/标准结论）；运行记录 `methodologyPolicy` 快照（旧运行归一化为 `null`） | P1 | 已实现（v3.5.0 修复 D-01；v3.10.0 增策略快照）：运行记录 `playbookSource` 为 `user`/`matched`/`null`；仅 `typeof confidence === "number"` 时输出置信度，显式指定不再出现「置信度 null」 |
| FR-06-05 | 新运行插入 `runs` 头部，最多保留 12 条；每次变更更新 `updatedAt`；同一会话可多次运行，目标实质变化时主 Agent 先 `finish_run` 再 `start_run` | P1 | 已实现；**服务端不强制结束已有运行**，仍可同时存在多条 `running`（多运行选择器未实现，见 D-07） |
| FR-06-06 | `report_agent` 创建或更新子 Agent：按名称匹配；字段 name（必需）、role、task、model、effort、status、tokens、scopes、playbookId、runId；`decision` 可选更新当前决策 | P0 | 已实现；status 仅接受 planning/running/waiting/done/stopped，其余归 running；缺省 `runId` 取首个 `running` 运行；**不保存 `tier` 字段**，界面档位由 effort/model 推断（见 FR-08-05）；**v3.11.0 起（已实现）**：接受 `status:"idle"` 并原样持久化，不再归为 running，见 FR-06-16、IDLE-01 |
| FR-06-07 | 新建子 Agent 时检查数量上限 `policy.maxAgents`（硬上限，1–32，默认 8），达到上限拒绝并提示；更新已有成员不受该检查限制 | P0 | 已实现；创建/完成时写系统日志，`done` 仅在状态由非 done 变更为 done 时写完成日志 |
| FR-06-08 | 提供 `sync_tasks` 用原生 `team_task_list` 快照整体替换任务镜像（首选），以及 `report_task` 单条新增/更新（兼容） | P0 | 已实现；`sync_tasks` 忽略无效项与重复 id，最多 80 条，`title||subject`、`blocked_by[]`→dep、`write_scopes[]`→scope；`report_task` 新增时超过 80 条失败，id 必填 |
| FR-06-09 | 任务状态仅接受 pending/waiting/running/done，其余归 pending；字段截断：id/title 60/300，owner 60，model 120，dep 120，scope 160 | P1 | 已实现 |
| FR-06-10 | `log_decision` 追加系统/用户日志（`kind:"user"` 仅当显式传入），可同时更新 `decision`；`intervene` 追加 `用户插话：<text>` 用户日志并写入待处理干预队列；日志最多保留最近 100 条，单条 ≤800 字 | P0 | 已实现（v3.5.0 修复 D-02）：`intervene` 在无进行中运行时报错；成功时生成 `iv-…` 干预 id 入队（最多保留最近 20 条），返回 id 与「下一次模型请求注入」提示；v3.8.0 起 `intervene` 未对主 Agent 的 `star_report` 开放，仅由用户面板调用 |
| FR-06-11 | `finish_run` 将运行标记为 `done`（默认）或 `stopped`（`status:"stopped"`），以 `summary` 或默认文案更新决策并追加日志，同时清空该运行的待处理干预队列；无运行可结束时失败 | P0 | 已实现；缺省 `runId` 取首个 `running` 运行 |
| FR-06-14 | 待处理干预队列与动态调整协议：系统提示段每次生成时，若当前运行存在 `pendingInterventions`，必须追加「待处理的用户干预（最高优先级，必须执行）」清单（id、文本、提交时间）及「运行中动态调整」要求；提供只读 `pending_interventions` 查询与 `ack_intervention` 确认（按 id 或全部）；主 Agent 每完成一批子任务或到关键节点必须轮询，收到干预后重新规划并用 `report_agent`/`sync_tasks` 同步成员、模型与任务，完成后确认 | P0 | 已实现（v3.5.0）：`sectionText(current)` 动态读取当前运行队列；`pending_interventions` 属于只读动作不参与乐观并发冲突；`ack_intervention` 移除队列并追加「主 Agent 已确认处理用户干预」系统日志；`finish_run` 清理队列 |
| FR-06-12 | `report_agent` 的 token 为自由文本（如 `3.2k`、`11.4k`、`2m` 不计 token）；面板统计时解析 k/m/纯数字 | P1 | 已实现于客户端 `parseTokenK()`：`m`×1000、无单位且 >1000 除以 1000、否则按原数；非数字按 0 |
| FR-06-13 | 实际子 Agent 数量、并发、预算、模型路由由主 Agent 按协议遵守；插件只硬限制已上报的 `maxAgents` 与绑定策略 | P0 | 边界现状：`maxConcurrent`、`budgetK`、`modelTiers` 仅写入提示与界面，不做运行时强制（已知差距 D-03）；**v3.11.0 起（已实现）**：WorkBuddy 路由有效并发 `min(maxConcurrent, 2)`、其他路由 `maxConcurrent` 的运行时并发上限已由事件驱动门禁执行（见 FR-01-13 / §12.4）；预算仍为提示与界面估算，不做运行时强制 |
| FR-06-15 | **`star_report` 原生上报工具（v3.8）**：注册原生工具 `star_report`（host `independent`，`required: ["action"]`，`additionalProperties: true`）作为主 Agent 唯一允许的星阵状态修改通道；**仅主 Agent（根 Agent）可调用**：工具入口 `execute(args, exec)` 用 `isRootAgentCall(pluginCtx, exec?.agent)` 判定，子 Agent 或无法判定调用方（无 `agent` / 缺 `exec`）时返回固定文本「星阵上报失败：仅主 Agent 可调用 star_report；请将结果直接回报给父 Agent，不要自行修改星阵运行状态。」且不改变状态（不抛异常）；直接辅助函数 `starReport(args)` 仍可用于单测/内部逻辑；参数与 `POST /plugins/my-teams/team` 的 payload 对齐，复用 `applyTeamAction` 的校验、冲突检测与持久化，返回紧凑文本（不回传完整 `state` / `promptText`）；开放 16 个动作（`list` / `preview` / `v3` / `match_playbook` / `match_standard` / `role_card` / `propose_standard` / `confirm_standard` / `start_run` / `report_agent` / `report_task` / `sync_tasks` / `log_decision` / `finish_run` / `pending_interventions` / `ack_intervention`），未开放 `intervene`（仅用户面板）、`update_policy`、方法论/标准/名册管理、`import` / `reset` 等；`log_decision` 经 `star_report` 与直接 `starReport()` 均强制 `kind:'system'`，外部传入 `kind:'user'` 被覆盖，不能伪造用户日志；HTTP 路由保留供面板/client/子 Agent 使用并与 `star_report` 读写同一状态 | P0 | 已实现（v3.8.0）：`starReportTool` / `starReport` / `starReportText`；工具说明包含仅根 Agent、`report_task` 与 `log_decision` 忽略 `kind:'user'`；未开放动作返回 `ok:false` 并列出可用动作；自动化 `REPORT-01~05`；详见 9.4 节 |
| FR-06-16 | **`report_agent` 接受 `idle` 并持久化（v3.11 已实现）**：`report_agent` 的 `status` 接受 `idle`（空闲），原样保存到运行成员状态并持久化，不再静默归为 `running`；仅实际执行的子 Agent 才可上报 `running`，空闲/等待成员如实上报 `idle` / `waiting`；不新增 `tier` 字段（仍由 effort/model 推断档位）；未知状态仍按旧规则归 `running`；不影响任务状态（pending/waiting/running/done）；历史成员与本次成员隔离规则不变。 | P0 | **已实现于 v3.11.0（提交 `4aff96b`）**：`report_agent` 接受并持久化 `idle`（含 running/idle 往返、未知状态仍归 running）；自动化 `IDLE-01` 通过 |
| FR-06-17 | **run 工作区归属（v1.24）**：`start_run` 创建的运行记录携带 `workspaceId` / `workspaceName`（各 `clip` ≤120；采集顺序：显式 `body.workspaceId`/`workspaceName` > `body.workspaceHint`（作为名称）> 宿主上下文 `exec.agent.session` 的工作区字段（只读尝试）> 默认 `'default'` / `'默认工作区'`；仅有名称且无显式 ID 时按名称生成稳定 ID `ws-<slug>`，避免不同工作区共用 default 被合并）；`normalizeRun` 保留并对缺失/空回退默认值；仅用于全局视图的工作区归属与筛选，不改变会话归属（`sessionId`）与写入/上报隔离 | P1 | 已实现并通过自动化（main `cb8ecb3`，135/135）（`index.js` `resolveRunWorkspace` / `collectWorkspaceFromExec` / `normalizeRun`；`tests/global-view.test.mjs` GLOBAL-05 已通过） |

### FR-07 模型与预算策略

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-07-01 | 策略字段：`maxAgents`（1–32，默认 8）、`maxConcurrent`（1–8，默认 4）、`budgetK`（5–1000，默认 100）、`methodologyPolicy`（`smart` \| `free` \| `bind`，默认 `smart`；v3.10.0 新增）、`bindPlaybookByDefault`（兼容布尔字段，始终同步为 `methodologyPolicy==='bind'`）、`modelTiers.strong/standard/economy`（≤120 字） | P0 | 已实现于 `normalize()` 与 `update_policy`（v3.10.0 增 `methodologyPolicy` 与旧布尔兼容同步；v3.10.1 起 `update_policy` 对三个数值字段做严格整数校验，见 FR-07-02） |
| FR-07-02 | `update_policy` 对数值做严格整数与范围校验（v3.10.1 起）：`maxAgents` 1–32、`maxConcurrent` 1–8、`budgetK` 5–1000；数值须为 Number 整数或纯数字字符串（如 `"137"`），小数、负数、空串、布尔、对象、null、非数字字符串及越界值均返回 `ok:false` 与对应提示，不 commit/不写盘、`state` 与 `updatedAt` 不变，同一请求任一字段非法不部分落库；档位传空字符串保留旧值，超长截断 120；`methodologyPolicy` 仅接受 `smart` / `free` / `bind`，非法值保留旧值；旧布尔 `bindPlaybookByDefault` 仅 `true` 为真并兼容映射（`true→bind`，`false→smart`）；同时传 `methodologyPolicy` 与 `bindPlaybookByDefault` 时，合法的 `methodologyPolicy` 优先、旧布尔被忽略并同步；若新字段非法则忽略新字段、回退按旧布尔兼容映射处理；`normalize` 旧状态缺 `methodologyPolicy` 时 `bindPlaybookByDefault===true→bind`，否则（含旧 `false`/缺失）→`smart`；`bindPlaybookByDefault` 始终同步为 `(methodologyPolicy==='bind')` | P1 | 已实现：v3.10.0 策略归一化与兼容映射（自动化 `POLICY-04`）；v3.10.1 数值严格校验在 `commit()` 前完成（`strictInt()`；错误文案：预算「预算上限需为 5–1000 的整数（单位 k token）。」、最大子 Agent「最大子 Agent 需为 1–32 的整数。」、最大并发「最大并发需为 1–8 的整数。」；自动化 `BUDGET-04`、`POLICY-04`） |
| FR-07-03 | 策略变更实时反映到系统提示的模型档位行与运行护栏行（含「方法论策略：<中文名>；<对应指导>」，三策略中文名分别为 `智能模式（根据任务情况智能选择）`、`自由编队（不强制绑定，宪法生效）`、`每次运行必须选一套方法论`） | P0 | 已实现：`sectionText()` 每次读取当前 `state.policy`（v3.10.0 增策略护栏展示） |
| FR-07-04 | 面板顶栏「⚙ 模型与预算」弹窗可编辑上述字段并保存；弹窗内「默认方法论策略」下拉为三选项 `smart` / `free` / `bind`，选项文案自带说明（`智能模式（根据任务情况智能选择）` / `自由编队（不强制绑定，宪法生效）` / `每次运行必须选一套方法论`），保存请求携带 `methodologyPolicy` 并同步旧布尔兼容字段；「策略设置」标签不存在，策略入口仅为此弹窗与「静态名册」里的模式/重置按钮 | P1 | 已实现：`renderPolicyModal()`；v3.7.0 已删除未挂载的遗留 `renderSettings()`；v3.10.0 增三选项下拉与说明文案，`POLICY-05` 源码契约验证；v3.10.1 补丁：预算输入增加 `step:1`、`aria-label`「预算上限（单位 k token，范围 5–1000 的整数）」，提示「预算上限范围 5–1000，单位 k token（如 100 = 100k token = 100,000 token），须为整数，保存后立即生效」；弹窗 `.mtp-modal` 内（desc 之后）新增 `.mt3-err.mtp-modal-err`（`role="alert"`）展示错误；`savePolicy` 在 `api()` 前用 `budgetErrorOf(d.budgetK)` 预校验，非法只 `setError`、不发 POST、不关弹窗、不改草稿，合法仍发送 `Number(d.budgetK)`；`openPolicy()` 清空旧错误，`load()` 轮询在 `policyOpenRef.current` 为 true 时保留错误（自动化 `BUDGET-05`、`BUDGET-06`）；保存按钮 `disabled: busy || blocking`，`/models` 加载或失败不阻塞预算/护栏保存（`BUDGET-03` 源码契约）；真实浏览器走查待人工执行 |
| FR-07-05 | 面板策略草稿在轮询与保存响应下不被服务端旧值覆盖（仅成功且状态更新时同步）；`update_policy` 失败或并发冲突时不覆盖用户输入，冲突时自动用最新 `updatedAt` 重试一次，仍失败则提示并保留草稿 | P1 | 已实现并修复：`policyRevRef` + `policyOpenRef`（弹窗打开期间轮询不同步覆盖草稿，关闭后恢复同步）；`update_policy/reset/import` 成功后同步草稿。v3.10.0 补丁：`api()` 对 `update_policy` 传 `{ preserveDraft: true, retryConflict: true }`，`shouldApplyState()` 仅在 `res.ok===true` 时刷新草稿、`nextConflictRetry()` 仅在冲突且未重试过时返回最新 `state.updatedAt` 自动重试一次；失败/冲突响应不应用服务端旧策略（自动化 `BUDGET-02`、`BUDGET-03`）；v3.10.1 补丁：`savePolicy()` 预校验预算非法时不发 POST、不关弹窗、错误显示在弹窗内并保留草稿；`openPolicy()` 清空旧错误，`load()` 轮询在弹窗打开期间不 `setError('')`；409 仍最多自动重试一次（未扩大次数），重试后仍冲突在弹窗内显示「配置已在别处更新，请刷新后再操作。」并保留草稿，用户可再次点击保存（自动化 `BUDGET-05`、`BUDGET-06`） |
| FR-07-06 | 三档映射从 DSH 实际模型目录选择；Host 启用子 Agent 模型选择时保存前按 `subagentModelSelection.allowedRoutes()` 白名单做可用性校验，不可用项禁用并标注；校验失败时禁止保存、弹窗保持打开并展示原因；Host 未启用时仍展示完整目录并允许保存为偏好；记录校验来源与时间 | P0 | **v3.7.0 插件已实现（部分）**：`index.js` 新增 `buildModelCatalog()` 读取 `modelController.catalog()` + `subagentModelSelection.allowedRoutes()`，返回 `routes[]`（含 `available`）与 `selection{enabled,hasAllowedRoutes,allowedCount,availableCount,catalogCount,error}`（`allowedCount` 为白名单 provider/model 对数量，`availableCount` 为展开推理档位后的可用路由数量）；`client.js` 新增 `policyRouteIssues()`、`resolveTierValue()`，弹窗三档为分组下拉、`blocking` 时禁用保存并展示原因；显示来源与 `generatedAt` 时间。未实现原型中的独立「重新校验」按钮（改为「刷新路由」）、模型范围/角色偏好/预算护栏（仍为规划） |
| FR-07-07 | 三档映射只能从实际可用路由中选择；映射值保留 `provider/model · effort` 规范标签，不提供自由模型 ID 输入 | P1 | **v3.7.0 插件已实现（部分）**：`client.js` 弹窗为真实目录下拉（按 provider 分组），旧值用 `resolveTierValue()` 迁移到规范标签；Host 启用时白名单外禁用，Host 未启用时完整目录可选但仅作为偏好保存并在提示词标注尚未生效。仍保留旧策略文本值的兼容读取（≤120 字） |
| FR-07-08 | 增加按角色 / 成员的档位偏好：`rolePrefs[role]`、`memberPrefs[name]`，取值为 `auto` / `economy` / `standard` / `strong`；`auto` 表示沿用全局三档映射。优先级：成员偏好 > 角色偏好 > 全局映射；只指定档位，不绑定精确模型 ID | P1 | **仍未落地插件，仅原型已实现并验证**：`policy.rolePrefs`、`policy.memberPrefs`、`effectivePref()`、`resolveAgentModel()`、`applyModelPolicy()`；插件 `normalize()` 与 `report_agent` 尚未持久化偏好 |
| FR-07-09 | 增加允许 / 禁用模型范围：`modelScope.mode` 为 `all`（不限制）/ `allow`（仅允许勾选）/ `deny`（禁用勾选），`models[]` 为路由标识；保存时须校验与三档映射不冲突（被允许范围排除或落在禁用范围的档位映射不可保存）；缺省为 `all` 兼容旧状态 | P1 | **仍未落地插件，仅原型已实现并验证**：`renderScope()`、`validatePolicyRoutes()` 联动；插件 `normalize()` 尚未读取该字段 |
| FR-07-10 | 预算护栏：`budgetGuard.warnAt`（1–99，默认 80）与 `budgetGuard.action`（`warn` 仅提示 / `pause` 暂停新增成员 / `stop` 停止运行）；用量达到预警阈值写提示日志，达到 100% 按动作执行：`warn` 仅记录并提示、`pause` 置暂停扩编状态（已有成员继续）、`stop` 停止演示/运行并更新运行状态为已停止（预算超限）；状态或动作变化时重新评估 | P1 | **仍未落地插件，仅原型已实现并验证**：`policy.budgetGuard`、`budgetStats()`、`checkBudgetGuard()`、`pausedExpansion`；插件现有 `budgetK` 仅写入提示与界面，不做运行时强制（见 D-03） |
| FR-07-11 | `update_policy` 扩展接收 `modelTiers`（仍保留）、`rolePrefs`、`memberPrefs`、`modelScope`、`budgetGuard`；非法或未知键忽略并保留旧值，偏好只接受四个枚举值，未知角色/成员忽略；服务端在状态中返回归一化后的策略；保存成功后追加「主 Agent 执行并上报模型策略」系统日志 | P1 | **仍未落地插件**：`update_policy` 目前仅支持原有字段（含 `modelTiers`）；扩展字段、归一化与日志尚未实现；原型仅本地草稿保存 |

### FR-08 实时编队面板

> **v1.24 全局视图增量（2027-01-02，已合入 main，自动化已通过）**：「实时编队」改为**全局视图唯一模式**（FR-08-18~23），不提供「单对话视图」切换；`globalView` 存在时仅渲染全局视图，旧单运行/演示实时区在 DOM 中隐藏（`display:none`），仅在 `globalView` 缺失的兼容降级路径回退显示。FR-08-01~17 中仅适用于旧单运行/演示实时区的描述（演示快照、单运行横幅与指标、单运行成员卡、单运行日志）作为历史兼容行为保留；全局视图下的对话卡片、筛选、聚焦详情与日志见 FR-08-18~23 与 FR-19。

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-08-01 | 无任何运行时默认展示一段编队演示快照并明确标注「演示模式」，避免空白页；用户操作过演示或存在真实运行后不再展示自动快照 | P0 | 已实现：`demoSnapshot()` idx=6，4 个子 Agent、5 个任务（T1/T2 完成、T3 运行中、T4 待处理、T5 等待）、7 条日志；`demoTouchedRef` 控制 |
| FR-08-02 | 目标横幅展示当前目标与描述/当前决策、运行状态（执行中/已完成/已停止/未开始）；真实运行无描述时回退显示决策 | P0 | 已实现 |
| FR-08-03 | 5 项指标：存活子 Agent（已上报成员总数 / `maxAgents`）、任务进度（done 数 / 总数）、模型档位（去重档位数）、累计 Token（k tok，保留 1 位）、预算消耗（`min(100, round(totalK/budgetK*100))`%） | P0 | 已实现；注意「存活子 Agent」统计的是全部已登记成员（含已完成/已停止），不是仅活跃成员（已知差距 D-04） |
| FR-08-04 | 编队总控区展示 lead 身份、状态（编排中/已完成/已停止/待命）与当前决策；演示模式提供「播放编队演示 / 继续 / 暂停 / 重置」；真实运行中提供「结束本次」 | P0 | 已实现；真实运行时仍显示演示按钮（可播放本地演示，不影响真实状态） |
| FR-08-05 | 子 Agent 卡片展示头像字、名称、角色、状态标签（空闲/规划中/运行中/等待依赖/已完成/已停止；v3.11 另有 429 冷却、上下文超限（不可复用））、任务与进度说明、模型 + 推理强度、档位标签、token 与耗时、写范围、「查看对话」入口 | P0 | 已实现；档位推断：显式 `tier` 优先（仅当状态文件中成员自带 `tier` 时；`report_agent` 当前不保存该字段），其次 effort（high/max→strong，low/minimal→economy，medium→standard），其次 model（reasoner/opus→strong，mini/flash/haiku→economy），否则 standard；进度条 pct：显式数值优先，否则 done 100 / running 60 / planning 20 / 其他 0；v3.11.0 起 `client.js` 成员卡状态优先级包含 `idle`→「空闲」、running→「运行中」、429 冷却→「429冷却」、上下文超限→「上下文超限（不可复用）」（`agentStatusInfo` / `memberSchedInfo`，源码约 L507/L516） |
| FR-08-06 | 无子 Agent 时展示空状态与「播放编队演示」「＋ 新建团队」按钮 | P1 | 已实现；自动演示快照不为空，真实运行未上报成员时可见 |
| FR-08-07 | 「查看对话」打开子 Agent 详情弹窗：状态、角色、任务、模型、用量与耗时、写范围，以及包含该 Agent 名称的最近 6 条日志 | P1 | 已实现；日志按文本包含名称过滤，可能包含提及该名称的其他成员日志 |
| FR-08-08 | 演示可播放 7 步脚本（每 1.45 秒一步）：拆解 5 任务→创建 analyst/architect/coder→验收 T1 并增补 qa→验收 T2→全部完成；过程中更新任务状态、日志与决策；结束后状态 done 并停止播放 | P0 | 已实现于 `demoAdvance()` |
| FR-08-09 | 演示支持暂停/继续/重置；暂停保留当前步；重置在无真实运行时回到快照（paused），有真实运行时退出演示并重新加载 | P1 | 已实现 |
| FR-08-10 | 演示模式干预可被脚本响应：「经济/便宜」→ 将 qa 模型改为 `deepseek-chat · low` 并同步 T5 模型、写响应日志；「安全」→ 首次增补 security 成员与 T6 任务（重复则提示已存在）；「暂停」→ 停止播放并暂停扩编；其他文本→记录并回复将结合当前编队处理 | P1 | 已实现于 `demoIntervene()`；仅演示本地状态，不写服务端 |
| FR-08-11 | 真实运行干预：仅当存在 `running` 运行时可发送；调用 `intervene` 写入用户日志并进入待处理队列，返回干预 id 与注入说明；无运行时报错「当前没有进行中的团队运行，无法发送干预。」 | P1 | 已实现（v3.5.0 修复 D-02）；输入框禁用逻辑 `canIntervene = viewIsDemo || active.status==="running"`；主 Agent 是否实际调整编队取决于其遵循轮询与动态调整协议（残余边界见 D-16） |
| FR-08-12 | 右侧常驻「编队决策日志」：按时间展示日志，用户日志高亮，自动滚动到底部；无日志显示空提示 | P0 | 已实现；`richText()` 仅将受控 `<code>`/`<b>` 转为 React 元素，其余按文本转义渲染 |
| FR-08-13 | 状态每 2.5 秒轮询刷新；存在运行中时保持该轮询节奏（依赖运行中标志重建定时器）；请求禁用缓存 | P0 | 已实现：`fetch(ROUTE,{cache:"no-store"})`，`setInterval` 2500ms |
| FR-08-14 | 页面顶部显示操作反馈消息（成功提示 2.2 秒左右）与错误提示条；持久化失败时显示「改动仅保存在内存」警告 | P1 | 已实现：`copied` 状态、`error`、`storage.ok === false` 提示 |
| FR-08-15 | 运行中提供快捷「调整档位」干预：成员卡片提供档位下拉（自动/经济/标准/强推理）、子 Agent 详情弹窗提供同款下拉，右侧提供快捷胶囊「测试改用经济模型」「代码改用强推理档」「架构改用标准档」；输入框识别对应档位语句（如「测试改用经济模型」「代码改用强推理档」）。调整只写入档位偏好并触发主 Agent 应用模型策略与上报实际路由，不改变成员分工、任务归属或运行状态；当前已是目标档位时提示无需调整 | P1 | **v3.7.0 规划，仅原型已实现并验证**：`adjustMemberPref()`、`select[data-agent-pref]`、`#agentDetailPref`、`[data-quick]`、`intervene()` 档位分支；插件真实干预仍仅入队待处理干预（FR-08-11），不会立即改模型 |
| FR-08-16 | 面板实时反映模型策略与预算护栏结果：成员卡片与任务板展示主 Agent 上报后的模型与档位；策略保存、档位调整、预算预警/超限均写入编队决策日志；运行状态显示已停止（预算超限），暂停扩编时新建成员入口不可用或提示；预算、范围、偏好以策略服务端状态为准 | P1 | **v3.7.0 规划，仅原型已实现并验证**：`applyModelPolicy()`、`checkBudgetGuard()`、`renderAll()`；插件尚未接入 |
| FR-08-17 | **高效调度面板可见性（v3.11 已实现）**：运行中 live 面板展示调度摘要 `建议并发 X/Y · 429 冷却 N 项 · 上下文超限 M 项`；成员卡显示 `idle` 空闲、running、429 冷却、上下文超限（不可复用）；历史成员不计入本次运行；无活动显示「待命」或「—」；状态来自 `state.delegation.scheduling`（缺省/旧 state 兼容回退，不崩溃）。 | P1 | **已实现于 v3.11.0（提交 `4aff96b`）**：`client.js` 调度摘要计算约 L880、渲染约 L1160（`.mtp-note.mtp-sched-summary`）；成员卡状态优先级约 L1055；零成员 live 运行主控灰标「待命」约 L1119，与既有「⚠ 本次运行尚未委派子 Agent（0 名）」告警并存；历史成员隔离保留。`PANEL-02` 断言口径：零成员 running 且无 `scheduling` 时不渲染调度摘要，仅「待命」标签与 0 名告警并存；旧 state 缺 `delegation.scheduling` 不崩溃、无 `undefined`/`NaN`；自动化 `PANEL-02`（位于 `tests/regression.test.mjs`）通过；可选原型走查 `PROTO-15` 不纳入自动化计数 |
| FR-08-18 | **全局视图唯一模式（v1.24）**：星阵是面向所有工作区对话的全局编排看板；面板「实时编队」默认且唯一为全局视图，跨所有工作区展示全部 `status==='running'` 的对话（run）及其主代理、子 Agent、任务进度与最近日志；不提供「单对话视图」模式或切换入口；顶部 6 个功能 tab 与方法论库/宪法编辑等既有交互保留 | P0 | 已实现并通过自动化（main `cb8ecb3`，135/135）：前端消费 `state.globalView`（`client.js` `renderLiveProto()`）；`globalView` 存在时仅渲染全局视图、旧单运行实时区隐藏（`display:none`），缺失时回退既有 `currentRunId`/`active` 视图（兼容降级、不崩溃）；无「单对话视图」切换入口 |
| FR-08-19 | **全局视图控制栏与筛选联动**：展示工作区筛选（「全部工作区（N 个工作区 · M 个运行中对话）」+ 各工作区「名称（K 个运行中对话）」）、对话筛选（「全部对话（K 个运行中）」+ 当前工作区范围内的运行中对话，含工作区前缀与运行中子 Agent 数）、计数摘要「<范围> · N 个工作区 · M 个对话 · K 项任务 · J 名子 Agent」；切换工作区时对话筛选重置为「全部对话」；筛选值失效时自动回退「全部」；筛选结果同时驱动对话卡片、任务板与右侧决策日志 | P0 | 已实现并通过自动化（main `cb8ecb3`，135/135）（`client.js` `renderGlobalBar()` 与 `gvFilteredRuns` / `gvFilteredTasks` / `gvFilteredLogs`；数据源 `globalView.workspaces` / `globalView.runs`，`workspaces` 缺失时前端按 runs 派生工作区列表） |
| FR-08-20 | **运行中对话卡片**：每张卡片展示目标标题、主代理名称/模型/方法论/会话短 id 与运行状态、所属工作区、任务进度（done/total 与进度条）、子 Agent 总数与运行中数量、每个子 Agent 的名称/角色/状态（运行中/空闲/已完成）/模型/当前任务、最近一条日志；无子 Agent 时显示「尚未委派子 Agent」，无日志时最近日志显示「暂无日志」；点击卡片或「聚焦此对话」聚焦该对话（任务板与决策日志同步筛选） | P0 | 已实现并通过自动化（main `cb8ecb3`，135/135）（`client.js` `renderGlobalConversationCard()`；子 Agent 模型拼接 effort，状态 pill 运行中/空闲/已完成） |
| FR-08-21 | **聚焦对话详情**：展示主代理（名称/角色/模型/状态/当前任务）、任务列表（状态/编号/标题/负责人/模型）、子 Agent 列表与最近日志；提供「查看工作区内全部对话」（清除对话筛选、保留工作区筛选）与「查看全部工作区」（清除工作区与对话筛选）两个重置入口 | P1 | 已实现并通过自动化（main `cb8ecb3`，135/135） |
| FR-08-22 | **全局决策日志**：右侧常驻「编队决策日志」汇总当前筛选范围内所有运行中对话的日志，每条日志带单行工作区/对话标签（工作区短名 + 对话目标），随工作区/对话筛选联动；无日志时显示空态提示「暂无决策日志。当前筛选条件下没有运行中对话的决策日志。」 | P0 | 已实现并通过自动化（main `cb8ecb3`，135/135） |
| FR-08-23 | **全局视图数据来源与兼容**：数据来自 `state.globalView`（`runs`/`tasks`/`agents`/`logs`/`workspaces`/`counts`）；保留 2.5 秒轮询；`globalView` 存在但 `runs` 为空时卡片区显示空态「暂无运行中的对话任务。」；`globalView` 缺失时回退既有 `currentRunId`/`active` 视图（兼容降级、不崩溃、不显示 `undefined`/`NaN`）；不修改 `currentRunId`/`roster` 的会话归属语义，写入/上报仍按调用会话隔离 | P1 | 已实现并通过自动化（main `cb8ecb3`，135/135）（`client.js` `hasGlobalView` 判定与回退分支）；`tests/global-view-ui.test.mjs` 已落地并实跑通过（GV-05 覆盖缺失回退，已通过） |

### FR-09 任务板面板

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-09-01 | 以表格展示全局任务板（v1.24 起 6 列）：**所属对话**、任务（id · 标题）、状态标签（待处理/运行中/等待依赖/已完成）、负责人、使用模型、依赖与写范围；「所属对话」列展示工作区短名 + 对话目标（截断）+ 会话短 id，汇总当前工作区/对话筛选范围内所有运行中对话的任务 | P0 | 已实现并通过自动化（main `cb8ecb3`，135/135）（v1.24 全局视图增量；历史为「当前视图的任务」5 列） |
| FR-09-02 | 无任务时显示说明「暂无任务。启动团队运行后，主 Agent 会把共享任务板快照同步到这里。」 | P1 | 已实现 |
| FR-09-03 | 任务数据仅来自运行记录的镜像，面板不提供创建/修改/删除任务入口 | P1 | 已实现；原型中的状态筛选与关键词搜索未在插件中实现（已知差距 D-05） |
| FR-09-04 | **全局任务汇总与筛选联动（v1.24）**：任务板数据来自 `globalView.tasks`（每条附 `runId`/`sessionId`/`goal`/`workspaceId`/`workspaceName`），随工作区筛选与对话筛选联动；点击对话卡片聚焦后仅显示该对话的任务；「查看工作区内全部对话」保留工作区范围显示该工作区全部运行中对话任务，「查看全部工作区」恢复全量；无任务时显示空态说明「暂无任务。当前筛选条件下没有共享任务。」；仍为只读镜像，不提供创建/修改/删除入口 | P0 | 已实现并通过自动化（main `cb8ecb3`，135/135）（`client.js` `renderTasksProto()` 全局分支；数据契约见 §9.1） |

### FR-10 蓝图与历史

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-10-01 | 展示 6 套内置 + 自定义方法论蓝图卡片（名称、描述、前 6 个角色及档位、「使用此蓝图」）与「自由编队」卡片（卡片仅作快捷入口，不代表默认策略；默认策略由 `methodologyPolicy` 决定，默认 `smart`） | P0 | 已实现；点击「使用此蓝图」打开新建团队运行弹窗并预选对应方法论（自由编队为 `free`） |
| FR-10-02 | 展示历史运行列表：目标、子 Agent 数、任务数、总 token（k）、创建时间、方法论名或「自由编队」、状态标签、「查看报告」 | P0 | 已实现；时间取 ISO 字符串前 16 位并将 `T` 替换为空格；无历史显示空提示 |
| FR-10-03 | 「查看报告」弹窗展示运行报告：方法论/行业/时间摘要、目标与决策、子 Agent 列表（名称/角色/模型/用量/写范围/状态）、任务板（标题/负责人/模型/依赖/写范围/状态）、决策日志 | P0 | 已实现；仅只读，无导出或「沉淀为模板」动作（原型有此概念，插件未实现） |
| FR-10-04 | 历史列表按 `runs` 存储顺序（最新在前）；运行结束后可在列表查看 | P1 | 已实现 |

### FR-11 标准库面板

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-11-01 | 行业识别区：输入目标、下拉选择「自动识别行业」或具体行业，点击「识别行业 / 查标准库」调用 `match_standard` 并展示行业、置信度、命中/库内暂无、候选行业、命中标准或可复制检索词 | P0 | 已实现；目标输入与新建团队弹窗共用 `goal` 状态 |
| FR-11-02 | 待确认标准草案区：展示数量、每条草案的编号/名称、行业、来源/链接/范围、原则，提供「确认并入库」「驳回」按钮 | P0 | 已实现；确认调用 `confirm_standard {draftId, standard:s, confirmed:true}` |
| FR-11-03 | 已确认标准库区：展示内置 + 自定义全部标准、来源/链接/范围、原则；内置标「内置 · 随插件启用」，自定义标「用户已确认」且提供「删除」 | P0 | 已实现；内置不显示删除 |
| FR-11-04 | 手动新增并确认标准表单：名称、编号、id、适用行业、发布机构、来源链接、适用范围、关键原则（每行一条）；仅校验 id 与 name 非空，其余由服务端归一化 | P1 | 已实现；提交后直接入库并标记用户确认 |

### FR-12 方法论库面板

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-12-01 | 展示通用工作宪法（可编辑与恢复默认）与「自由编队同样适用」标签 | P0 | 已实现：宪法卡片状态 pill（默认绿/已自定义橙）、「✎ 编辑宪法」弹窗（textarea 每行一条、条目计数、前端预校验，非法不关弹窗）、「↺ 恢复默认」默认态 disabled+确认弹窗；保存/恢复后由 `res.state` 同步展示（已实现并通过集成验收，2026-12-31） |
| FR-12-02 | 方法论列表以胶囊切换；展示当前方法论名称、描述、关键词、领域原则、验收清单、角色分工与档位、每个角色的「角色卡」按钮、整体「预览角色卡」按钮 | P0 | 已实现；默认选中 `ai-product-design`，若不存在则回退到列表第一项 |
| FR-12-03 | 「选用此方法论」按钮目标为进入新建流程并携带当前方法论；「删除此自定义方法论」仅对非内置显示 | P1 | 已实现（v3.5.0 修复 D-06）：点击调用 `openNewTeam(currentPb.id)` 打开新建团队弹窗并预选该方法论，用户填写目标后启动；删除已实现并在成功后回退选中 `software-engineering` |
| FR-12-04 | 新建自定义方法论表单：名称、id、描述、触发关键词（逗号分隔）、领域原则（每行一条）；保存后自动选中新方法论；名称为空或 id 为空时前端提示「请填写名称与 id。」 | P1 | 已实现；角色列表为空 |
| FR-12-05 | **全局视图下的既有交互保留（v1.24）**：顶部功能 tab 与方法论库、通用工作宪法编辑/恢复默认、角色卡预览、新建自定义方法论等既有交互在全局视图唯一模式下保持可用，不受工作区/对话筛选影响 | P1 | 已实现并通过自动化（main `cb8ecb3`，135/135）（方法论库/宪法卡片沿用既有实现；全局视图改造不改变其契约） |

### FR-13 静态名册（v2 兼容）

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-13-01 | 首次使用预置 4 支团队：`dev` AI 产品开发团队（4 人）、`ops` AI 产品运营团队（3 人）、`sre` AI 产品运维团队（3 人）、`research` 市场调研团队（6 人） | P0 | 已实现于 `seed()`；成员名全局唯一 |
| FR-13-02 | 支持激活/取消激活团队；单队模式激活新团队替换原激活；多队模式激活为追加、重复激活幂等；取消激活移除 id | P0 | 已实现于 `activate` / `deactivate` |
| FR-13-03 | 支持切换单队/多队模式：`set_mode` 仅接受 `single`/`multi`；切到 `single` 时只保留第一个激活 id | P1 | 已实现 |
| FR-13-04 | 名册卡片展示颜色点、团队名、已激活标签、描述、成员 `@name` 按钮（title 含角色与描述）、「激活/取消激活」「复制 @」；已激活团队才出现在注入提示的兼容小节 | P0 | 已实现 |
| FR-13-05 | 「导出 JSON」复制 `{version, mode, teams}`（格式化 2 空格）；「导入 JSON」选择文件解析后调用 `import`，JSON 解析失败提示「JSON 解析失败：…」 | P1 | 已实现 |
| FR-13-06 | `import` 要求 `teams` 数组，先校验团队名不重复、id 不重复、成员名全局唯一、团队数 ≤40、单队成员 ≤24；导入后保留现有策略/宪法/方法论/标准/待确认/运行记录，仅替换 teams 并归一化 mode/activeTeamIds | P1 | 已实现；导入失败提示「导入失败：<原因>」 |
| FR-13-07 | `reset` 必须 `confirm:true`；恢复默认会清空自定义方法论、自定义标准、待确认草案与运行记录并回到种子状态；面板按钮弹 `window.confirm` 二次确认 | P1 | 已实现；取消确认不调用 |
| FR-13-08 | 支持 v2 API：`create_team`、`update_team`、`delete_team`（面板暂无创建/编辑团队表单，可通过 API 或导入完成） | P1 | 已实现；`create_team` 检查团队名重复与上限、id 冲突加 `-2/-3` 后缀、成员按 `name|role|description` 解析；`update_team` 经 `validateRoster` 校验；`delete_team` 同时从激活列表移除 |
| FR-13-09 | 「预览注入提示」打开弹窗展示当前 `promptText` 全文，可复制全文/关闭 | P1 | 已实现；弹窗同时用于角色卡预览，标题区分 |
| FR-13-10 | 系统提示中声明：只有用户明确写出 `@TeamName` 或 `@member-name` 时才按 v2 名册路由；其余请求一律按动态编队协议自动执行，不需要 @ 或写出任何名字 | P1 | 已实现于 `sectionText()` 可选静态名册小节（v3.3 调整为显式 @ 才路由） |

### FR-14 客户端入口、导航与交互框架

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-14-01 | 在左侧栏 `sidebar.panellist` 注册「星阵」入口（id `my-teams`，order 6，中英文文案 `panel.label`），图标使用内联 SVG data URI 渲染的 `Icon` 组件；v3.10.0 补丁起 `client.js` 的 `ICON_SVG` 为与 `icon.svg` 同源的星阵徽章（viewBox 0 0 64 64，渐变圆角底 + 白色四芒主星 + 椭圆轨道 + 两颗卫星星点），默认 18px、`alt=""`、`aria-hidden="true"` | P0 | 已实现；此前误把图标 URI 字符串当组件导致入口不可见，已修复为 React 组件；旧图标硬编码为双人剪影、仅替换 `icon.svg` 不生效，已修复（D-23、`ICON-01`），真实界面视觉走查 `ICON-M01` 待执行 |
| FR-14-02 | 在 `main` 槽位注册同 id 面板，注入 `t` 与 `backToConversation`（调用 `layout.selectPanel(null)` 返回对话） | P0 | 已实现 |
| FR-14-03 | 顶栏展示标题「星阵」、副标题「AI 动态编队 · 自动启用 · 实时可观测」、6 个标签（实时编队、任务板、蓝图与历史、标准库、方法论库、静态名册）、反馈胶囊、「⚙ 模型与预算」「＋ 新建团队」「刷新」「← 返回对话」 | P0 | 已实现（v3.3 更名与副标题更新）；`en` 仅覆盖少量导航键，主体内容为中文 |
| FR-14-04 | 样式通过 `ensureStyle()` 向 `document.head` 注入/更新 `#mt3-style`；热更新后内容变化时更新旧 style 的 `textContent`，不重复插入 | P0 | 已实现；修复了旧样式残留导致界面错乱的问题 |
| FR-14-05 | 面板加载失败显示「加载失败，请重试: <错误>」；操作失败显示服务端 `message`；操作中按钮禁用（并发请求计数） | P1 | 已实现 |
| FR-14-06 | 新建团队运行弹窗：目标 textarea、方法论下拉（自动匹配/自由编队/各方法论）、4 个快速目标、取消/启动；启动中显示「启动中…」，目标为空禁用；启动成功后关闭弹窗、清空目标与匹配结果、退出演示并切到实时编队 | P0 | 已实现；快速目标点击填充目标并重置方法论为自动 |
| FR-14-07 | 复制功能使用 `navigator.clipboard.writeText`，成功提示「已复制到剪贴板」或自定义标签，失败显示「复制失败：…」；无剪贴板权限时（如沙箱 iframe）会报错 | P1 | 已实现 |
| FR-14-08 | 删除、重置等破坏性操作需显式确认；内置方法论/标准不提供删除入口 | P1 | 重置有 `window.confirm`；删除自定义方法论/标准无二次确认（按钮直接调用 API） |
| FR-14-09 | **全局视图导航（v1.24）**：面板默认进入全局视图，不提供「单对话视图」切换；顶部 6 个功能 tab 与「⚙ 模型与预算」「＋ 新建团队」「刷新」「← 返回对话」保留；实时编队标签内新增全局视图控制栏（工作区筛选、对话筛选、计数摘要） | P0 | 已实现并通过自动化（main `cb8ecb3`，135/135）（`client.js`） |

### FR-15 Host 路由、认证与并发

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-15-01 | 注册两条 exact 路由：`/plugins/my-teams/state` 与 `/plugins/my-teams/team`，并注册系统提示段 `my-teams:active`（order 8500，`interpolate:false`） | P0 | 已实现于 `apply(ctx)` 的 `ctx.inject(['webServer','systemPrompt'])`；v3.8.0 另注册原生工具 `star_report`、`tools/pre-execute` 门禁与 `tools.guard` 兜底（FR-01-09、FR-06-15） |
| FR-15-02 | 仅允许本机来源：路由级 `auth` 函数校验 `Origin`（必须 localhost/127.0.0.1/::1）、`Sec-Fetch-Site`（不得 cross-site）、`Host`（localhost/127.0.0.1/::1）；handler 内 `trusted(req)` 二次兜底，额外允许 Host 等于本地 socket 地址 | P0 | 已实现；不满足返回 403 `{"error":"forbidden"}` |
| FR-15-03 | `state` 路由：GET 返回完整状态视图；POST 保存整份状态（可包在 `{state, baseUpdatedAt}` 或裸状态）；其他方法 405 | P0 | 已实现 |
| FR-15-04 | `team` 路由：仅 POST；动作由 `applyTeamAction` 分发；成功 HTTP 200，业务失败 HTTP 400，乐观并发冲突 HTTP 409，响应 `{ok,message,state}` 或冲突 `{ok:false,conflict:true,message,state}` | P0 | 已实现 |
| FR-15-05 | 写类动作支持 `baseUpdatedAt` 乐观并发：传入且不等于当前 `updatedAt` 时返回冲突且不改状态；只读动作 `list/preview/v3/match_playbook/match_standard/role_card` 忽略该检查；`state` POST 冲突返回 409 `{error:"conflict",...}` | P0 | 已实现 |
| FR-15-06 | 请求体限制：Content-Type 为空或 `application/json`/`text/plain` 才接受，否则 415 `unsupported content type`；体积 >2 MiB 返回 413 `payload too large`；非法 JSON 返回 400 `invalid json` | P1 | 已实现于 `readableBody()`；超限时可能先断开连接，调用方应按连接被拒绝处理并确认状态未写入 |
| FR-15-07 | 未知 action 返回 `ok:false` 与「未知 action "<action>"。」；团队动作 list 返回团队数/运行数；preview 返回 `promptText`；v3 返回状态已读取 | P1 | 已实现 |

### FR-16 数据模型、归一化与持久化

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-16-01 | 状态文件位于 `~/.dsh/my-teams.json`，schema `version: 6`；首次 `apply` 时若文件不存在则写入种子状态 | P0 | 已实现：`dataFile()`、`apply` 内 `existsSync` 判断 |
| FR-16-02 | `load()` 文件不存在、JSON 解析失败或结构不合法（无 teams 数组）时返回种子状态；旧版本或缺少自定义标准/待确认/updatedAt 字段时保存归一化结果 | P0 | 已实现；注意文件损坏时 `load` 返回 seed 但不立即覆盖损坏文件，直到下一次 commit |
| FR-16-03 | `normalize()` 对全部字段做默认值、类型、范围、长度与去重约束（见第 8 节） | P0 | 已实现 |
| FR-16-04 | `commit()` 归一化后更新单调递增的 `updatedAt`（若新时间不晚于旧值则旧值 +1ms）；写入失败记录 `lastSaveError` 并继续更新内存状态，`storage.ok=false` 与 `error` 暴露给面板 | P0 | 已实现 |
| FR-16-05 | 写入使用 `~/.dsh/my-teams.json.lock` 排他锁（最多尝试 6 次，每次失败短暂等待约 15ms，锁文件超过 10 秒视为陈旧并删除）、临时文件 `my-teams.json.tmp-<pid>-<seq>`、优先 `rename` 原子替换（失败回退直接写），finally 释放 fd/清理临时文件与锁 | P0 | 已实现；锁仍忙时抛 `data file lock busy` |
| FR-16-06 | 状态视图 `stateView()` 返回持久字段 + 派生 `playbooks`、`standards`、`industries`（仅 id/name/query）、`storage`、`promptText`、`constitutionModified`（与默认 8 条逐项严格比较） | P0 | 已实现 |
| FR-16-07 | **调度派生快照（v3.11 已实现）**：`stateView` / 状态接口在 `delegation.scheduling` 提供 `schedulingSnapshot()` 派生快照，包含 `baseConcurrency`、`effectiveConcurrency`、`concurrencyLimit`、`activeCount`、`activeSubagents`、`activeTracking`、`workbuddy`、`lastRoute`、`cooldowns`、`routeCooldowns`、`routeCooldownCount`、`contextExhausted`、`contextExhaustedCount`、`quotaNotices`、`quotaNoticeCount`、`events`、`totalRateLimits`、`lastRateLimitAt`、`hint`；缺 `scheduling` 的旧 state 兼容回退、不崩溃；不新增 policy 配置字段，`budgetK`（5–1000 整数，默认 100）、`methodologyPolicy`（smart/free/bind，默认 smart，旧 `bindPlaybookByDefault` 兼容）、`maxAgents`（1–32，默认 8）、`maxConcurrent`（1–8，默认 4）与 schema v6 不变；`starReportText` 精简成功后仍返回足够摘要信息（见 FR-01-13、STAR-01）。 | P1 | **已实现于 v3.11.0（提交 `4aff96b`）**：`schedulingSnapshot()`（字段清单见需求列）；活动子 Agent 数超过建议并发时向 `hint` 追加中文提示（当前活动 N 个、超过建议并发 M，请等待/复用/降并发），不改上限字段、不弱化门禁，既有 429/WorkBuddy/上下文/额度提示保留（`SCHED-01`）；`stateView()` 输出 `delegation.scheduling`；自动化 `GATE-12~15`、`PANEL-02`、`STAR-01` 通过 |

### FR-17 独立原型

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-17-01 | 提供可直接用浏览器打开的 `prototype.html`，不依赖 DSH 运行环境，用于视觉与交互评审 | P1 | 已实现，3600 行自包含 HTML（含 v3.12.0「超时策略」演示区块；不新建第二个原型文件） |
| FR-17-02 | 原型覆盖 6 个页面、两套可播放演示（软件开发/市场调研）、任务筛选搜索、标准确认/驳回/新增、方法论角色卡/新建/删除、名册激活/复制/导入导出/重置、弹窗等 | P1 | 已实现；原型交互多于插件（如任务筛选/搜索、两套演示、历史 3 条示例、沉淀模板概念） |
| FR-17-03 | 插件面板布局与视觉对齐原型：左侧页面区 + 右侧常驻决策日志，卡片/胶囊/表格风格一致 | P1 | 已实现；插件为真实数据驱动的子集，详见第 12 节 |
| FR-17-04 | 唯一原型 `prototype.html` 内集成「超时策略」演示：顶部「⏱ 超时策略」规则摘要弹窗、实时编队超时策略区块（倒计时/阶段标签/后端能力差异/待主 Agent 处置队列）、用户干预抽屉与 6 个演示场景（正常 / 即将超时 / 已超时待处置 / 停止请求中 / 已确认停止 / 重置超时演示） | P1 | 已实现于 `prototype.html`（唯一原型，CSS 481–588、区块 703–732、规则弹窗 961–978、抽屉 980–992、常量 1482–1505、逻辑 3123–3597）；仅原型模拟，6 个演示场景未移植插件实现（插件优先真实状态），详见 FR-18 / §12.5 |

### FR-18 超时策略（v3.12.0 已实现：主 Agent 主动干预 / 用户手动干预）

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-18-01 | 规则参数（可配置，原型默认值）：默认超时 15 分钟；已用 80%（剩余 20% = 3 分钟）进入「即将超时」；超时后 2 分钟未处置自动升级；用户干预立即生效且优先于主 Agent 自动处置。倒计时按秒更新；原型默认值，最终数值可调 | P0 | **已实现（v3.12.0）**：`TO_RULES` 默认 15 分钟 / 0.8 / 2 分钟 / 1000ms / 自定义 1–120 分钟，`timeout_config` 后端可配（1–120 分钟、0.1–0.99、1–60 分钟）并持久化；**UI 编辑已开放**：规则弹窗 3 个可编辑输入（`timeoutMinutes` 1–120 整数分钟 / `warningRatio` 50–95 百分比整数 / `disposeMinutes` 1–30 整数分钟）+「保存」「恢复默认」，非法输入就地提示且不发请求，成功后同步规则说明与当前配置文案（含「新配置只作用于新计时；已开始的成员沿用原计时」），恢复默认写回 15/80/2（TO-01/03/12/15、TO-CONFIG、TO-UI-CONFIG-01~03 自动化通过）；详见 §12.5.2 / §12.5.9 |
| FR-18-02 | 完整状态机：正常 → 即将超时（插件提示主 Agent，可延长/催促/改派）→ 已超时（进入「待主 Agent 处置」队列）→ 超时后 2 分钟未处置自动升级 → 请求停止中（「已发送停止请求，等待宿主确认」，不等于已停止）→ 宿主确认（本地 spawn「已停止」；外部后端「停止请求已处理」）/ 已取消监控（恢复不限时）；用户干预为事件级，成员恢复计时后清除优先级标记，不影响下一次自然超时 | P0 | **已实现（v3.12.0）**：`timeoutStageOf` / `timeoutRefreshRun` / `timeoutApplyOp` 与事件级优先级；TO-01/02/03/12/15~20、TO-35 自动化通过；详见 §12.5.3 |
| FR-18-03 | 主 Agent 主动干预：超时成员进入「待主 Agent 处置」队列，展示超时时长、建议动作、后端能力与距自动升级倒计时；主 Agent 选择延长 / 催促 / 改派 / 拆分重试 / 请求停止后条目移出队列并写入决策日志（来源：主 Agent）；超时后 2 分钟未处置写自动升级日志且仅升级一次 | P0 | **已实现（v3.12.0）**：`star_report timeout_action`（`channel:'star_report'` 归 `source:'lead'`）5 动作与自动升级去重；429 冷却期间暂缓告警/升级类 `pendingInterventions` 注入、冷却结束后一次性送达；TO-04/21~26、TO-LINK-01 自动化通过；详见 §12.5.4、FR-18-11 |
| FR-18-04 | 用户手动干预：成员卡片「干预」抽屉提供 +5 分钟、自定义分钟（1–120）、催促主 Agent、改派、拆分重试、请求停止、取消超时监控（恢复不限时）；写决策日志标注「来源：用户」，经 `pendingInterventions` 立即在主 Agent 下一次模型请求注入，优先于主 Agent 自动处置（事件级，恢复计时后清除优先级标记） | P0 | **已实现（v3.12.0）**：HTTP `timeout_action` 用户通道强制 `source:'user'`，写「来源：用户」日志并入 `pendingInterventions` 动态注入 `sectionText()`，用户手工 `intervene` 不受 429 冷却抑制；`star_report` 未开放 `intervene`、未开放 `confirm-host`；TO-05/27~33/35、TO-UI 自动化通过；详见 §12.5.5、FR-18-11 |
| FR-18-05 | 停止请求与宿主确认分离：发出停止后只置「请求停止中」并显示「已发送停止请求，等待宿主确认」，宿主确认后才进入确认态；严禁把状态改动或请求发出说成已杀进程 | P0 | **已实现（v3.12.0）**：宿主确认仅由真实 `subagent/end` 事件或测试导出 `timeoutConfirmHost` 置 `confirmed`，HTTP 与 `star_report` 均不提供 `confirm-host`；TO-06/26/36~38 自动化通过；详见 §12.5.6 |
| FR-18-06 | 后端能力矩阵：本地 spawn「可强制停止」，宿主确认后阶段「已停止」、详情「宿主已确认进程停止」；Codex / Claude Code 等外部后端「仅能请求停止，无法确认进程终止」，宿主确认后阶段「停止请求已处理」、详情「宿主确认停止请求已处理（未确认进程终止）」、时间位「未确认进程终止」 | P0 | **已实现（v3.12.0）**：`TO_CAP` 与 `timeoutCapOf` 对未知后端保守按 `external` 展示「停止请求已处理（未确认进程终止）」；TO-06/39~41 自动化通过；详见 §12.5.6 |
| FR-18-07 | 数据字段、状态持久化与恢复：策略参数、成员级超时计时/阶段/处置标记与确认态、运行级待处置队列与升级标记；旧 state 缺字段兼容回退，不崩溃；schema 是否升级待定 | P1 | **已实现（v3.12.0）**：`state.timeout`（config / byRun / summary）归一化与磁盘持久化，schema v6 不变；新增 `monitorPaused`/`contextExhausted`/`pauseReason`/`deferredInterventions` 持久化；旧 state 回退默认与重启追平不重复告警/升级（TO-08/45/46、TO-CONFIG 自动化通过）；是否升级 schema 版本号不属 v3.12.0 待确认项；详见 §12.5.7 |
| FR-18-08 | 可观测性与决策日志来源标注：倒计时/阶段标签/进度条/待处置队列/汇总计数同步更新；决策日志明确「来源：用户」/「来源：主 Agent」/「系统」，与右侧「编队决策日志」统一 | P1 | **已实现（v3.12.0）**：`timeoutViewOf` / `timeoutLog` 与客户端超时区块、规则弹窗、抽屉、队列字段；规则弹窗保存/恢复默认后同步规则说明与当前配置文案（含「新配置只作用于新计时；已开始的成员沿用原计时」）；TO-07/43/44、TO-UI、TO-UI-CONFIG-01~03 自动化通过；详见 §12.5.8 |
| FR-18-09 | UI 入口对齐唯一原型：顶栏「⏱ 超时策略」规则摘要弹窗、实时编队超时策略区块、成员条/卡片超时信息与「干预」抽屉、6 个演示场景；375px 无横向滚动与重叠，超时区块小字对比度 ≥4.5:1，`.btn.xs` 点击区 ≥24px | P1 | **已实现于 `prototype.html`；插件面板已落地核心入口**（顶栏规则弹窗含 3 项可编辑配置 + 保存/恢复默认、超时策略区块、成员「干预」抽屉、7 动作与队列 5 动作，`TO-UI`、`TO-UI-CONFIG-01~03` 自动化通过）；**原型 6 个客户端演示场景未移植插件（优先真实状态）**；375px/1440px 真实浏览器小字对比度与点击区手工走查 TO-M01 待执行；详见 §12.5.9 |
| FR-18-10 | 边界与提示词/测试约束：不得承诺强制终止外部后端；PROMPT-02 固定 fixture 7900–8100、硬目标 8144（`floor(9813×0.83)`）、实测 **8022 字符 / 87 行**（7900–8100 区间内），新增协议文本不得无说明击穿；文档口径与基线调整策略 | P0 | **已实现并自动化通过（v3.12.0）**：静态 `sectionText()` 仅标题 v3.11→v3.12（+1 字符），超时提示/用户干预仅动态注入 `pendingInterventions`；17 条旧锚点全保留，`npm test` 118/118（TO-09/47-49、`TO-UI-CONFIG-01~03`、`TO-LINK-01~03`、PROMPT-02、PROTOCOL-CONTRACT、`REUSE-SCOPE`/`REUSE-NO-EXEC`）；429 冷却 / `contextExhausted` 与超时监控的联动口径已定稿落地（FR-18-11，§12.5.13 无未决策略项）；事实边界见 D-26 与 §12.5.10/12.5.11 |
| FR-18-11 | 与 429 冷却 / 上下文超限的联动：429 冷却与超时监控叠加不互斥（计时/日志/去重照常，暂缓告警/升级类提示注入，冷却结束后一次性送达，用户手工干预不受抑制）；`contextExhausted` 与超时监控互斥由超限接管（暂停并冻结倒计时、移出受监控与待处置队列、阻止自动升级，TTL 到期不自动解除，显式恢复后以恢复时刻重新起算） | P0 | **已实现并定稿（v1.23）**：`timeoutTickMember` / `timeoutQueueIntervention` / `timeoutFlushDeferred` / `timeoutPauseForContextExhausted` / `timeoutResumePausedMember` 与 `timeoutApplyOp` 恢复动作集；中英文 7 个 `timeout.*` 联动文案键对齐，原型规则弹窗新增第 7 条联动口径（内存态演示，未新增原型文件）；TO-LINK-01/02/03 自动化通过（用户手工 `intervene` 不受冷却抑制另见 TO-LINK-04 与 §12.5.5）；详见 §12.5.3 / §12.5.7 / §12.5.9 / §12.5.13 |

**验收标准**：按 §11.12 与 §12.5.12 可测条款执行；原型 `prototype.html` 已完成无头 Chrome 回归（0 pageerror / 0 console error、375px/1440px 无横向滚动与重叠、状态机与用户优先级专项通过）；插件侧 TO-00~TO-09、`TO-LINK` 与 `tests/timeout-strategy.test.mjs` 18 条（含 `TO-UI-CONFIG-01~03` 3 条与 `TO-LINK-01~03` 3 条）、`tests/reuse.test.mjs` 的 `REUSE-SCOPE`/`REUSE-NO-EXEC` 2 条已全部自动化通过（`npm test` 118/118；原 115 条零回归）；超时数值 UI 编辑、运行中修改作用于新计时及 429 冷却/上下文超限联动策略均已定稿；§12.5.13 的 3 项口径已全部定稿、无未决策略项，仅余 375px/1440px 真实浏览器手工走查（TO-M01）。

### FR-19 全局视图（所有工作区对话，v1.24 增量，已实现并通过自动化）

| 编号 | 需求 | 优先级 | 当前实现 |
| --- | --- | --- | --- |
| FR-19-01 | **产品定位与唯一模式**：星阵是面向所有工作区对话的全局编排看板；面板默认且唯一为全局视图，跨所有工作区展示所有正在运行的对话及其主/子 Agent 运行情况、任务板与决策日志；无「单对话视图」模式或切换入口（交互条目见 FR-08-18~23、FR-09-01/04、FR-14-09） | P0 | 已实现并通过自动化（main `cb8ecb3`，135/135）（`client.js`；后端数据由 `globalView` 提供） |
| FR-19-02 | **`globalView` 派生字段**：`stateView()` / `GET /state`（及各动作响应 `state`）新增 `globalView`，且**不受 sessionId 投影裁剪**；仅汇总所有 `status==='running'` 的 run：`runs`（`id`、`sessionId`、`workspaceId`、`workspaceName`、`goal`、`status`、`playbookName`、`createdAt`、`updatedAt`、`agents`、`tasks`、`logs`）、`tasks` / `agents` / `logs`（各自字段 + `runId`、`sessionId`、`goal`、`workspaceId`、`workspaceName`）、`workspaces`（`[{id,name,runCount}]`）、`counts`（`{runs,tasks,agents,runningAgents,workspaces}`）；`runs[].logs` 每个运行仅保留最近 20 条（`GLOBAL_VIEW_RUN_LOG_LIMIT`）；`globalView.logs` 跨运行按 run `updatedAt` 倒序、同一运行内日志倒序取最近，最多 80 条（`GLOBAL_VIEW_LOG_LIMIT`）；`counts.runningAgents` 只统计 `status==='running'` 的子 Agent；`workspaces` 按 run 出现顺序聚合 `runCount`；`globalViewOf` 为纯函数、不修改原数组，字段缺失安全回退空数组；`index.js` 导出 `globalViewOf` | P0 | 已实现并通过自动化（main `cb8ecb3`，135/135）（`index.js` `globalViewOf()` 约 L3862、`stateView()` 的 `globalView` 字段约 L3970；`tests/global-view.test.mjs` GLOBAL-01~04 已通过） |
| FR-19-03 | **run 工作区字段**：`normalizeRun` 保留 `workspaceId` / `workspaceName`（各 `clip` ≤120，缺失/空/非字符串回退 `'default'` / `'默认工作区'`）；`start_run` 时按「显式字段 > `workspaceHint` > 宿主上下文 > 默认值」采集，仅有名称时生成稳定 ID `ws-<slug>`；旧运行缺失时归一化补默认值 | P0 | 已实现并通过自动化（main `cb8ecb3`，135/135）（`index.js` `normalizeWorkspaceId` / `normalizeWorkspaceName` / `resolveRunWorkspace`；`tests/global-view.test.mjs` GLOBAL-03/05 已通过） |
| FR-19-04 | **任务板「所属对话」列**：任务板 6 列「所属对话 | 任务 | 状态 | 负责人 | 使用模型 | 依赖/写范围」；任务汇总自 `globalView.tasks`，随工作区/对话筛选与卡片聚焦联动（FR-09-01/04） | P0 | 已实现并通过自动化（main `cb8ecb3`，135/135）（`client.js`） |
| FR-19-05 | **决策日志工作区/对话标签**：右侧决策日志每行带单行工作区/对话标签（工作区短名 + 对话目标），随筛选联动，空态提示见 FR-08-22 | P0 | 已实现并通过自动化（main `cb8ecb3`，135/135）（`client.js`） |
| FR-19-06 | **会话归属保留、不限制可见范围**：`currentRunId`、`roster`、`runBelongsToSession`、`selectViewRun`、`sessionScopedTeamView` 等按调用会话隔离的归属语义保持不变（写入/上报不串会话）；`globalView` 仅扩展面板可见范围，不改变归属判定；`globalView` 与 `currentRunId`/`roster` 在同一响应中共存 | P0 | 已实现并通过自动化（main `cb8ecb3`，135/135）（`index.js`；`tests/global-view.test.mjs` GLOBAL-02 会话投影并存已通过；新增 `tests/session-scope.test.mjs` 6 条全部通过；`regression`、`delegation-gate` 相关断言零回归已确认） |
| FR-19-07 | **空态与兼容**：无运行中对话时 `globalView.runs`/`tasks`/`agents`/`logs`/`workspaces` 为空数组、`counts` 为 0，卡片区显示「暂无运行中的对话任务。」；旧 state 缺 `globalView` 时前端回退既有 `currentRunId`/`active` 视图（兼容降级、不崩溃、不出现 `undefined`/`NaN`），缺字段的 `globalView` 安全回退空数组 | P1 | 已实现并通过自动化（main `cb8ecb3`，135/135）（`index.js` `globalViewOf` 缺字段安全回退；`client.js` `hasGlobalView` 回退；`tests/global-view.test.mjs` GLOBAL-03 与 `tests/global-view-ui.test.mjs` GV-04/GV-05 已落地并实跑通过） |
| FR-19-08 | **契约不扩张**：不新增/不修改 HTTP action 与 `star_report` 动作（仍 16 个）；schema v6、`package.json` 3.12.0、`PROTOCOL_VERSION '3.12'` 不变；既有自动化 118 条零回归 | P0 | 已实现并通过自动化（main `cb8ecb3`；既有 118 条零回归已确认） |

**验收标准**：见 §11.13 与 §12.6；`tests/global-view.test.mjs`（后端，GLOBAL-01~05）与 `tests/global-view-ui.test.mjs`（前端，GV-01~06）已随 PR #3/#4/#5 合入 main（`cb8ecb3`，2027-01-02）并逐文件实跑通过，GV-01~GV-13 全部通过（全量 135/135）；GV-M01 真实多工作区手工走查仍待执行；用例编号映射见 `测试用例.md` 第 14J 节（GV-01~GV-13、GV-M01）。

## 7. 关键用户流程

### 7.1 自然语言触发动态编队（主流程）

1. 用户在对话中直接提出目标，例如「做一个面向欧盟用户的健康数据 App」；无需 @ 星阵或任何成员，也无需写出团队名。
2. 主 Agent 按系统提示中自动启用的动态编队协议，先调用 `match_standard`：识别行业 `healthcare`，命中 `iso-13485`、`iso-iec-27001`、`gdpr`，采用并核对官方条款。
3. 若库内未命中：主 Agent 委派子 Agent 联网检索权威标准并回报（v3.8 起主 Agent 自身的 `web_search` / `web_fetch` 会被运行时门禁拒绝），主 Agent 整理草案后调用 `star_report` / HTTP 的 `propose_standard`，向用户展示并等待明确确认；用户确认后 `confirm_standard {draftId, confirmed:true}` 入库，才可写入角色卡。
4. 主 Agent 按 `methodologyPolicy` 调用 `match_playbook`（并可结合 `match_standard`）智能选择匹配方法论或自由编队：默认 `smart` 下依据任务目标、复杂度、跨角色协作需要判断，不得牵强套用，也不得要求用户选择；`start_run` 时未指定 `playbookId` 且 `autoMatch !== false` 会自动匹配，命中绑定（`playbookSource:"matched"` 且含置信度）、未命中回退自由编队；`free` 由主 Agent 自主决定、宪法生效（除非显式 `autoMatch:true`）；`bind` 必须绑定一套方法论，自动匹配不到或 `autoMatch:false` 且无显式方法论时 `start_run` 被拒绝并提示选择方法论/调整策略。
5. 主 Agent 拆解任务 DAG，调用 `star_report {action:"start_run"}` 启动本次运行并调用 `star_report {action:"log_decision"}` 写入编队决策；随后在第一条用户可见回复开头输出 `星阵已启用 · 本次编队：N 名成员（角色1 / 角色2 / …）`（不能只写在内部思考里），再为每个子 Agent 调用 `role_card` 生成 prompt（宪法 + 方法论原则 + 适用标准 + 职责/交付物/DoD），通过原生 `subagent` / `subagent_fork` 创建成员（Host 启用子 Agent 模型选择且白名单非空时显式传 `provider/model/reasoning_effort`，未启用时不要传，见 FR-07 与提示词第 4 步），并在委派中写清「具体任务 / 验收标准」。
6. 通过原生 `team_task_create/list/update` 管理共享任务板，并用 `star_report {action:"sync_tasks"}` 把快照同步到面板；关键节点通过 `star_report` 调用 `start_run` / `report_agent` / `log_decision` / `finish_run` 上报（主 Agent 不再用 `ops_bash`/curl 上报）。每完成一批子任务或到关键节点调用 `pending_interventions` 检查用户干预；若目标调整或收到干预，重新规划并通过 `report_agent`（同名更新 / 新名增补 / `status:"stopped"` 缩编）与 `sync_tasks` 同步，随后调用 `ack_intervention` 确认。
7. 用户在侧栏「星阵」实时查看编队；可在右侧输入干预：演示模式即时改变本地演示编队；真实运行调用 `intervene` 写入待处理队列，在下一次模型请求的系统提示中注入，并由主 Agent 轮询、执行与确认（残余边界见 D-16）。
8. 完成后主 Agent 汇总产出并归档；用户可在「蓝图与历史 → 查看报告」复盘。
9. 若本次为编程任务且编码与必要验证已完成，主 Agent 按「编程任务收尾」小节检查代码审查插件：未安装先询问是否安装并用它做只读审查；已安装且已启用时，仅当会话权限为完全权限（`danger-full-access`）或更高才启动只读审查，权限较低或无法确认时先询问用户是否使用该插件做只读审查，明确同意后才启动。v3.8 起主 Agent 自身的 `codex_review_start` 被运行时门禁拒绝：由主 Agent 委派子 Agent 执行 `codex_review_start`，主 Agent 只用 `codex_review_status` / `codex_review_pr_status` 只读轮询；审查完成后汇报结论与 blocker/high 问题，不自动修复、提交、推送或合并。
10. 若子 Agent 失败、超时或 429，主 Agent 应拆小任务、换子 Agent 或按路由调整模型后重新委派，不得自己接管执行；主 Agent 调用具体执行类工具被门禁拒绝时，按拒绝提示改用 `subagent` / `subagent_fork` 委派，状态上报只用 `star_report`。

### 7.2 面板启动一次运行

1. 点击顶栏「＋ 新建团队」或蓝图卡片「使用此蓝图」。
2. 填写/选择目标（可点快速目标）、选择方法论（自动匹配/自由编队/指定）；如需改变默认策略，先在「⚙ 模型与预算」中设置「默认方法论策略」下拉（`smart` 智能模式·根据任务情况智能选择 / `free` 自由编队·不强制绑定，宪法生效 / `bind` 每次运行必须选一套方法论）。
3. 点击「▶ 启动编队」→ `start_run` 登记运行，并按 `methodologyPolicy` 处理自动匹配（`smart` 命中绑定、未命中自由编队；`free` 默认不自动匹配；`bind` 必须绑定，未命中或 `autoMatch:false` 无显式方法论时提示错误）与自动匹配标准 → 关闭弹窗，切到「实时编队」。
4. 运行记录进入 `runs` 并开始被 2.5 秒轮询；等待主 Agent 上报成员与任务。**面板不会自动把目标发给主 Agent**，用户仍需在对话中向主 Agent 提出目标，或由主 Agent 在后续轮次读取状态后执行。

### 7.3 标准确认流程

```
目标 → match_standard
   ├─ hit  → 采用标准并核对官方条款 → 写入角色卡
   └─ miss → 委派子 Agent 联网检索（v3.8 起主 Agent 不得亲自 web_search/web_fetch）→ propose_standard（待确认草案）
                 → 向用户展示草案并等待明确确认
                 → 用户确认 → confirm_standard {draftId, confirmed:true} → customStandards（origin:user）
                 → 用户驳回 → reject_standard → 删除草案
```

### 7.4 静态名册使用

1. 在「静态名册」激活一支或多支团队（单队模式仅一支；多队模式可多支），切换单队/多队模式。
2. 复制 `@TeamName` 或 `@member-name` 粘贴到对话中，按 v2 名册路由。
3. 可导出 JSON 备份、导入 JSON 恢复名册（保留 v3 配置）；「恢复默认」需确认，会清空全部 v3 数据。

### 7.5 演示模式

无真实运行且用户未操作过演示时，实时编队默认展示演示快照并标注「演示模式」。点击「▶ 播放编队演示」从第 1 步开始播放 7 步脚本（每 1.45 秒一步），可暂停/继续/重置；演示期间可通过右侧输入或快捷胶囊干预，脚本按关键词响应（经济、安全、暂停）。真实运行开始后演示退出，显示真实数据。

### 7.6 超时策略：主 Agent 主动干预与用户手动干预（v3.12.0 已实现）

1. **默认监控**：运行中的子 Agent 从创建/恢复计时起按默认 15 分钟倒计时（逐秒更新）；已用 80%（剩余 20% = 3 分钟）时进入「即将超时」，阶段标签琥珀色并提示主 Agent，可延长 / 催促 / 改派。
2. **主 Agent 主动处置**：计时归零进入「已超时」，成员加入「待主 Agent 处置」队列（含超时时长、建议动作、后端能力、距自动升级倒计时）；主 Agent 选择延长 / 催促 / 改派 / 拆分重试 / 请求停止，条目移出并写「来源：主 Agent」日志；超时后 2 分钟未处置则自动升级提醒（仅一次）。
3. **用户手动干预（优先）**：用户在成员卡片/监控条点「干预」打开抽屉，可执行 +5 分钟、自定义 1–120 分钟、催促主 Agent、改派、拆分重试、请求停止、取消超时监控；操作立即生效并写「来源：用户」日志，经 `pendingInterventions` 注入主 Agent 下一次模型请求，优先于主 Agent 自动处置；用户干预为事件级，成员恢复计时后清除优先级标记，不影响下一次自然超时。
4. **停止与确认分离**：请求停止后仅显示「已发送停止请求，等待宿主确认」（阶段「请求停止中」）；宿主确认后本地 spawn 显示「已停止」、外部后端显示「停止请求已处理」（详情「宿主确认停止请求已处理（未确认进程终止）」），不把状态改动表述为已杀进程。
5. **取消监控与恢复**：取消超时监控后恢复不限时运行、不再触发告警；用户可恢复监控并重新按 15 分钟计时。

> 以上流程已在唯一原型 `prototype.html` 以 6 个演示场景（正常 / 即将超时 / 已超时待处置 / 停止请求中 / 已确认停止 / 重置超时演示）验收；插件侧主体流程已按真实状态实现并通过 `tests/timeout-strategy.test.mjs` 自动化（6 个客户端演示场景未移植，优先真实状态），详见 FR-18、§11.12 与 §12.5。

## 8. 数据模型（schema v6）

### 8.1 状态文件结构

```json
{
  "version": 6,
  "mode": "single",
  "activeTeamIds": [],
  "teams": [
    {
      "id": "dev",
      "name": "AI 产品开发团队",
      "description": "负责需求分析、架构设计、代码实现与代码评审。",
      "tags": ["产品", "研发"],
      "color": "blue",
      "instructions": "",
      "members": [{ "name": "dev-analyst", "role": "需求分析师", "description": "拆解需求、梳理验收标准。" }]
    }
  ],
  "policy": {
    "maxAgents": 8,
    "maxConcurrent": 4,
    "budgetK": 100,
    "methodologyPolicy": "smart",
    "bindPlaybookByDefault": false,
    "modelTiers": {
      "strong": "deepseek-reasoner · high",
      "standard": "deepseek-chat · medium",
      "economy": "deepseek-chat · low"
    }
  },
  "constitution": ["先读后改…（默认 8 条）"],
  "constitutionModified": false,
  "customPlaybooks": [],
  "customStandards": [],
  "pendingStandards": [],
  "runs": [
    {
      "id": "run-xxxx",
      "workspaceId": "default",
      "workspaceName": "默认工作区",
      "goal": "目标",
      "playbookId": "software-engineering",
      "playbookName": "软件工程",
      "industry": "软件与信息技术",
      "standardIds": ["gb-t-8567"],
      "standardNames": ["GB/T 8567—2006 计算机软件文档编制规范"],
      "standardStatus": "library",
      "confidence": 0.79,
      "playbookSource": "matched",
      "methodologyPolicy": "smart",
      "status": "running",
      "decision": "匹配方法论「软件工程」（置信度 0.79），按角色卡动态编队。",
      "agents": [
        {
          "name": "dev-coder", "role": "开发工程师", "task": "实现…", "model": "deepseek-reasoner",
          "effort": "high", "status": "running", "tokens": "11.4k", "scopes": "index.js, client.js",
          "playbookId": "software-engineering", "updatedAt": "20:15:00"
        }
      ],
      "tasks": [
        { "id": "T1", "title": "…", "status": "running", "owner": "dev-coder", "model": "…", "dep": "—", "scope": "index.js" }
      ],
      "logs": [{ "time": "20:15:00", "text": "创建团队运行 <b>…</b>…", "kind": "system" }],
      "createdAt": "2026-12-30T12:15:00.000Z",
      "updatedAt": "2026-12-30T12:15:00.000Z"
    }
  ],
  "updatedAt": "2026-12-30T12:15:00.000Z"
}
```

> v1.24 增量：`workspaceId` / `workspaceName` 为 run 的持久字段；`globalView`（与 `constitutionModified` 一样）属于 `stateView()` / `GET /state` 的派生视图字段，不写入状态文件，结构见 §9.1。

### 8.2 字段约束与归一化规则

| 对象 | 字段 | 约束 / 归一化 |
| --- | --- | --- |
| 顶层 | `teams` | 非数组则 `normalize` 返回 null（load 回退 seed）；最多 40 支 |
| 顶层 | `mode` | `multi`，或非 `single` 且激活数 >1 → `multi`；否则 `single`。`single` 仅保留第一个激活 id |
| 顶层 | `activeTeamIds` | 兼容旧 `activeTeamId`；去重并过滤不存在的团队 id |
| 顶层 | `runs` | 最多 12 条，新运行在前；`normalizeRun` 过滤无 id 项 |
| 团队 | `id` | ≤100 字；缺省 `team-<i>`；重复加 `-2`、`-3`… |
| 团队 | `name` | ≤80 字；缺省「未命名团队 i」；重名（不区分大小写）加 ` (2)`… |
| 团队 | `description` / `instructions` | ≤600 / ≤800 字 |
| 团队 | `tags` | 数组或逗号分隔字符串；去重（不区分大小写）≤8 个，每个 ≤24 字 |
| 团队 | `color` | 仅 `blue/violet/emerald/amber/rose/cyan`，否则按索引循环分配 |
| 团队 | `members` | ≤24 人；名称 ≤60 字全局唯一（小写比较），角色 ≤80，描述 ≤300；空名跳过；重复名丢弃 |
| 策略 | `maxAgents` | 整数 1–32，默认 8；v3.10.1 起 `update_policy` 严格校验（Number 整数或纯数字字符串，非法返回错误且不落库） |
| 策略 | `maxConcurrent` | 整数 1–8，默认 4；v3.10.1 起 `update_policy` 严格校验（Number 整数或纯数字字符串，非法返回错误且不落库） |
| 策略 | `budgetK` | 整数 5–1000，默认 100；v3.10.1 起 `update_policy` 严格校验：须为 5–1000 整数（Number 整数或纯数字字符串，如 `"137"`），小数/负数/空串/布尔/对象/null/非数字字符串/越界均返回 `ok:false` + 精确提示，不 commit、不写盘、`updatedAt` 不变、同请求不部分落库 |
| 策略 | `methodologyPolicy` | 仅 `smart` / `free` / `bind`，默认 `smart`；`normalize` 缺失时按旧 `bindPlaybookByDefault===true→bind`，否则（含旧 `false`/缺失）→`smart`；非法字符串回退默认 `smart`；`update_policy` 非法值保留旧值 |
| 策略 | `bindPlaybookByDefault` | 兼容字段，始终同步为 `methodologyPolicy==='bind'`；仅 `true` 为真；旧状态 `true→bind`、旧 `false`/缺失→`smart` |
| 运行 | `methodologyPolicy` | 创建运行时记录策略快照（`smart` / `free` / `bind`）；旧运行缺失时归一化为 `null` |
| 策略 | `modelTiers.*` | ≤120 字，空值回退默认 |
| 宪法 | `constitution` | 非空数组逐条 ≤300 字、最多 24 条；为空/缺失用默认 8 条；`update_constitution` 服务端校验（数组 1–24 条、每条 trim 非空、按首个「：」或「:」切分标题非空（格式「标题：描述」）、每条 ≤300 字符，非法返回中文错误且状态不变，见 §9.3）；`view` / `GET /state` 派生 `constitutionModified`（与默认 8 条逐项严格比较）；`reset_constitution` 逐字还原默认 8 条 |
| 自定义方法论 | `customPlaybooks` | 最多 20 条；id 必需（≤80，清洗为 `[a-zA-Z0-9_-]`）；name 必需（≤80）；roles ≤16；详见 FR-04-07 |
| 自定义标准 | `customStandards` | 最多 40 条；排除与内置同 id；id ≤80 仅 `[a-zA-Z0-9_中文-]`（连续 `-` 压缩、去首尾 `-`）；name ≤160 |
| 待确认草案 | `pendingStandards` | 最多 20 条；字段同自定义标准；`status:"draft"`、`confirmedByUser:false` |
| 运行 | `goal` | ≤600 字 |
| 运行 | `standardIds` / `standardNames` | 各 ≤12 项；id ≤80、名称 ≤160 |
| 运行 | `standardStatus` | 仅 `library` / `pending_confirmation` / `none` |
| 运行 | `status` | 仅 `running` / `done` / `stopped` |
| 运行 | `decision` | ≤500 字 |
| 运行 | `agents` / `tasks` | 数组，归一化时截断 ≤40 / ≤120；运行时新建受策略与 80 条上限约束 |
| 运行 | `logs` | 归一化保留最近 100 条；运行时追加后截断最近 100 条 |
| 运行 | `workspaceId` / `workspaceName` | v1.24 新增：归一化保留，字符串经 `clip` 截断（各 ≤120）；缺失/空/非字符串回退 `'default'` / `'默认工作区'`；`start_run` 采集顺序：显式 `body.workspaceId`/`workspaceName` > `body.workspaceHint`（作为名称）> 宿主上下文 `exec.agent.session` 工作区字段（只读尝试）> 默认值；仅有名称且无显式 ID 时按名称生成稳定 ID `ws-<slug>`（slug ≤80）；旧运行缺失时归一化补默认值；用于全局视图工作区筛选与任务/日志归属标签 |
| 视图 | `globalView`（派生，不落盘） | v1.24 新增：`stateView()` / `GET /state` 与动作响应的 `state` 均带此字段，**不受 sessionId 投影裁剪**；只汇总 `status==='running'` 的 run；结构见 §9.1（`runs`/`tasks`/`agents`/`logs`/`workspaces`/`counts`）；`tasks`/`agents`/`logs` 每条附 `runId`、`sessionId`、`goal`、`workspaceId`、`workspaceName`；`runs[].logs` 每运行最近 20 条，`logs` 跨运行最多 80 条（按 run `updatedAt` 倒序、同 run 内倒序）；`workspaces` 为 `[{id,name,runCount}]`（按 run 出现顺序聚合）；`counts` 为 `{runs,tasks,agents,runningAgents,workspaces}`（`runningAgents` 只计 `status==='running'` 的子 Agent）；无运行中对话时为空数组/0 计数，不崩溃；`globalViewOf` 为纯函数、不修改原数组 |
| 视图 | `currentRunId` / `roster`（会话归属，保留） | 仍按调用会话隔离（`runBelongsToSession` / `selectViewRun` 等既有语义不变，写入/上报不串会话）；v1.24 起仅作为归属语义，不再限制面板可见范围（面板读取 `globalView` 跨所有工作区展示） |
| 子 Agent | `name` | ≤60 字，必需；按名称匹配更新 |
| 子 Agent | `role` / `task` / `model` / `effort` / `tokens` / `scopes` | ≤80 / ≤300 / ≤120 / ≤40 / ≤40 / ≤160 字 |
| 子 Agent | `status` | v3.11.0 起接受 `idle` / `planning` / `running` / `waiting` / `done` / `stopped`：`idle` 原样持久化，不再静默归为 `running`；未知状态仍归 `running`；仅显式上报 `running` 才表示实际执行；仍不保存 `tier`；见 FR-06-16、IDLE-01 |
| 任务 | `id` / `title` | ≤60 / ≤300 字；`title` 兼容 `subject`；`sync_tasks` 去重且忽略无 id/非对象项 |
| 任务 | `owner` / `model` / `dep` / `scope` | ≤60 / ≤120 / ≤120 / ≤160 字；兼容 `blocked_by[]`、`write_scopes[]` |
| 标准 | `keywords` | ≤40 项，每项 ≤40 字小写去重；`principles` ≤12 条每项 ≤300；`checklist` ≤12 条每项 ≤200 |
| 标准 | `source` / `url` / `scope` / `code` / `industry` | ≤160 / ≤300 / ≤500 / ≤80 / ≤80 字；`industry` 等于行业名称时自动补对应行业 id |

### 8.3 内置行业目录（12）

`ai` 人工智能与大模型、`finance` 金融与支付、`healthcare` 医疗与健康、`ecommerce` 电商与零售、`education` 教育与培训、`automotive` 汽车与出行、`government` 政务与公共服务、`legal` 法务与数据合规、`manufacturing` 工业与制造、`software` 软件与信息技术、`internet` 互联网与内容服务、`general` 通用与跨行业（仅兜底，不参与自动推断）。

### 8.4 模型档位与默认路由

| 档位 | 标签 | 默认映射 | 典型用途（提示词约定） |
| --- | --- | --- | --- |
| `strong` | 强推理 | `deepseek-reasoner · high` | 规划、架构、终审、复杂推理 |
| `standard` | 标准 | `deepseek-chat · medium` | 常规分析、设计、评审、撰写 |
| `economy` | 经济 | `deepseek-chat · low` | 批量执行、资料整理、验证、文档 |

**v3.7.0 模型策略（插件已实现部分）**

- `GET /plugins/my-teams/models` 通过 `modelController.catalog()` 读取 DSH 当前完整模型目录（provider → model → reasoning efforts），并读取 `subagentModelSelection`：`enabled=false` 时返回 `routes` 全部带 `available:false`，`error` 说明 Host 未启用；`enabled=true` 时仅 `allowedRoutes()` 白名单内的 provider/model 路由 `available:true`，其余 `available:false`。`selection` 返回 `{enabled, hasAllowedRoutes, allowedCount, availableCount, catalogCount, error}`：`hasAllowedRoutes` 仅在白名单非空时为 true，`allowedCount` 统计白名单 provider/model 对，`availableCount` 统计展开推理档位后实际可用的 `routes` 数量，`routes` 每条含 `provider/model/effort/label/legacyLabel/display/available`。
- 三档映射在面板弹窗中按 provider 分组的 `<select>` 选择，不再提供自由文本输入；`resolveTierValue()` 兼容旧 `模型 · effort` 字符串并迁移为规范 `provider/model · effort` 标签。
- Host 启用且三档映射中存在不在白名单的路由时，弹窗显示具体问题并禁用保存；Host 未启用时三档选择仅作为偏好保存，提示词标注「尚未生效，子 Agent 继承父 Agent 路由」，并明确要求主 Agent 不要向 `subagent` 传 `provider/model/reasoning_effort`；Host 启用且白名单非空时提示词要求显式传入 `provider/model/reasoning_effort` 且必须来自 Host 允许路由。
- 预算上限、最大子 Agent、最大并发可正常编辑保存；打开弹窗期间轮询不再覆盖草稿。
- 角色/成员偏好（`rolePrefs/memberPrefs`）、模型范围（`modelScope`）、预算护栏（`budgetGuard`）与快捷档位干预仍为原型规划，插件 `normalize()` / `update_policy` / `report_agent` 尚未支持（见 D-18）。
- 运行时仍由主 Agent 执行并上报实际路由；插件只提供校验、提示与观测，不代理模型调用（见 D-03）。

## 9. 接口规格

所有接口仅本机可访问，返回 `Content-Type: application/json; charset=utf-8`、`Cache-Control: no-store`。

### 9.1 `GET /plugins/my-teams/state`

- 成功 `200`：返回 `stateView()`：持久字段 + `playbooks`、`standards`、`industries`、`storage`、`promptText`、`constitutionModified`、`delegation`，以及 v1.24 新增派生增量字段 **`globalView`**（`POST /state`、`POST /team` 响应的 `state` 同样携带；**不受 sessionId 投影裁剪**，而 `currentRunId` / `roster` 仍按调用会话投影）。
- `globalView` 结构（v1.24 契约；仅汇总所有 `status === 'running'` 的 run）：

```json
{
  "globalView": {
    "runs": [{ "id": "run-…", "sessionId": "…", "workspaceId": "default", "workspaceName": "默认工作区", "goal": "…", "status": "running", "playbookName": "软件工程", "createdAt": "…", "updatedAt": "…", "agents": [], "tasks": [], "logs": [] }],
    "tasks": [{ "…": "任务字段 + 归属", "runId": "run-…", "sessionId": "…", "goal": "…", "workspaceId": "default", "workspaceName": "默认工作区" }],
    "agents": [{ "…": "子 Agent 字段 + 归属", "runId": "run-…", "sessionId": "…", "goal": "…", "workspaceId": "default", "workspaceName": "默认工作区" }],
    "logs": [{ "…": "日志字段 + 归属", "runId": "run-…", "sessionId": "…", "goal": "…", "workspaceId": "default", "workspaceName": "默认工作区" }],
    "workspaces": [{ "id": "default", "name": "默认工作区", "runCount": 1 }],
    "counts": { "runs": 1, "tasks": 0, "agents": 0, "runningAgents": 0, "workspaces": 1 }
  }
}
```

- 限制：`globalView.runs[].logs` 每个运行仅保留最近 20 条（`GLOBAL_VIEW_RUN_LOG_LIMIT`）；`globalView.logs` 跨运行按 run `updatedAt` 倒序、同一运行内日志倒序取最近，最多 80 条（`GLOBAL_VIEW_LOG_LIMIT`）；`counts.runningAgents` 只统计 `status==='running'` 的子 Agent；`workspaces` 按 run 出现顺序聚合 `runCount`；`globalViewOf` 为纯函数、不修改原数组。
- 兼容：旧 state 或无运行中对话时 `globalView` 为空数组/0 计数；前端在 `globalView` 缺失时回退既有 `currentRunId`/`active` 视图；`currentRunId` / `roster` 仍按调用会话投影，不受 `globalView` 影响；不新增/不修改任何 HTTP 动作。
- 非本机来源 `403 {"error":"forbidden"}`；非 GET/POST `405 {"error":"method not allowed"}`。

### 9.2 `POST /plugins/my-teams/state`

- 请求体：裸状态对象，或 `{state:{...}, baseUpdatedAt?}`。
- `baseUpdatedAt` 存在且不等于当前 `updatedAt` → `409 {error:"conflict", message:"配置已在别处更新，请刷新后再编辑。", current: stateView()}`。
- `validateRoster(payload)` 失败 → `400 {error:"<原因>"}`；`normalize` 返回 null → `400 {error:"invalid state: teams must be an array"}`。
- 成功 `200`：返回归一化并持久化后的完整状态视图。

### 9.3 `POST /plugins/my-teams/team`

请求体 `{action, baseUpdatedAt?, ...参数}`。成功 `200 {ok:true,message,state}`；业务失败 `400 {ok:false,message,state}`；并发冲突 `409 {ok:false,conflict:true,message,state}`（冲突检查不适用于只读动作）。

> v3.8 起主 Agent 的状态上报走原生 `star_report`（见 9.4 节）；下表 HTTP action 仍保留供面板、`client.js` 与子 Agent 使用，其中 `intervene` 仅由用户面板调用。

| 分类 | action | 参数 | 主要行为 / 失败条件 |
| --- | --- | --- | --- |
| 只读 | `list` | — | 返回团队数与运行数 |
| 只读 | `preview` | — | 返回 `promptText` |
| 只读 | `v3` | — | 返回状态 |
| 匹配 | `match_playbook` | `goal`, `workspaceHint?` | 返回 `match:{playbook\|null, confidence, candidates, constitution}` |
| 匹配 | `match_standard` | `goal`, `workspaceHint?`, `industryId?` | 返回 `match:{status, industry, confidence, candidates, standards, pending, searchQueries, note}` |
| 角色卡 | `role_card` | `playbookId?`, `roleName?`, `goal?`, `workspaceHint?`, `industryId?`, `standardIds?` | 返回 `roleCard` 文本 |
| 标准 | `propose_standard` | `standard:{id,name,...}` | 缺 id/name、缺 source 且缺 url、缺 principles 且缺 checklist、id 与内置/已入库冲突 → 失败；同待确认 id 覆盖；最多 20 |
| 标准 | `confirm_standard` | `draftId`（或 `standard.id`）, `confirmed:true`, `standard?` | `confirmed` 非 true、草案不存在、提交数据 id 与草案不一致、内置冲突 → 失败；成功后移入 `customStandards` |
| 标准 | `reject_standard` | `id` | 从 `pendingStandards` 移除（不存在也成功） |
| 标准 | `add_standard` | `standard:{id,name,...}` | 需 id+name，内置 id 冲突失败；直接标记 `confirmedByUser:true` 并入库（同 id 自定义覆盖） |
| 标准 | `delete_standard` | `id` | 内置失败；否则从 `customStandards` 移除（不存在也成功） |
| 运行 | `start_run` | `goal`, `playbookId?`, `autoMatch?`, `workspaceHint?`, `industryId?` | 缺 goal 失败；按 `methodologyPolicy` 处理：`smart` 未指定且 `autoMatch!==false` 自动匹配/命中绑定/未命中自由编队，`free` 默认不自动匹配（显式 `autoMatch:true` 才匹配）、自由编队，`bind` 未指定且 `autoMatch!==false` 时可自动匹配、匹配不到（或 `autoMatch:false` 无显式）则拒绝并提示选择方法论/调整策略；显式 `playbookId` 始终放行；成功登记 `running` 运行（记录 `methodologyPolicy` 快照）并写两条日志 |
| 运行 | `report_agent` | `runId?`, `name`, `role?`, `task?`, `model?`, `effort?`, `status?`, `tokens?`, `scopes?`, `playbookId?`, `decision?` | 缺 name 或无进行中运行失败；新建超过 `maxAgents` 失败；已存在则合并更新；**v3.11.0 起（已实现）**：`status:"idle"` 原样持久化，不再归为 `running`，未知状态仍归 `running`（FR-06-16 / IDLE-01） |
| 运行 | `sync_tasks` | `runId?`, `tasks:[{id,title\|subject,status?,owner?,model?,blocked_by?\|dep?,write_scopes?\|scope?}]` | 无运行或 tasks 非数组失败；整体替换任务镜像，最多 80 条，忽略重复/无效 id |
| 运行 | `report_task` | `runId?`, `id`, `title?`, `status?`, `owner?`, `model?`, `dep?`, `scope?` | 缺 id 或无运行失败；新增超过 80 条失败；存在则合并更新 |
| 运行 | `log_decision` | `runId?`, `text`, `kind?`, `decision?` | 缺 text 或无运行失败；`kind:"user"` 才记为用户日志 |
| 运行 | `intervene` | `runId?`, `text`, `decision?` | 缺 text 失败；无进行中运行失败；写 `用户插话：text` 用户日志并写入 `pendingInterventions`（保留最近 20 条），返回干预 id；下一次 `sectionText()` 生成时注入系统提示 |
| 运行 | `pending_interventions` | `runId?` | 只读动作；返回 `{ok, message, runId, interventions, state}`；无进行中运行失败 |
| 运行 | `ack_intervention` | `runId?`, `id?` | 按 id 或全部移除待处理干预，并为每条追加「主 Agent 已确认处理用户干预：text」系统日志；id 不存在失败 |
| 运行 | `finish_run` | `runId?`, `summary?`, `status?` | 无运行失败；`status:"stopped"` 否则 done；更新 decision、追加日志并清空待处理干预队列 |
| 策略 | `update_policy` | `maxAgents?`, `maxConcurrent?`, `budgetK?`, `methodologyPolicy?`, `bindPlaybookByDefault?`, `modelTiers?`（v3.7 规划新增 `rolePrefs?`, `memberPrefs?`, `modelScope?`, `budgetGuard?`） | v3.10.1 起三个数值字段传即严格整数校验：`budgetK` 须为 5–1000 整数、`maxAgents` 1–32 整数、`maxConcurrent` 1–8 整数（Number 整数或纯数字字符串）；非法返回 `ok:false` 与对应 message（预算「预算上限需为 5–1000 的整数（单位 k token）。」、最大子 Agent「最大子 Agent 需为 1–32 的整数。」、最大并发「最大并发需为 1–8 的整数。」），不提交/不写盘、`state` 与 `updatedAt` 不变，任一非法不部分落库；合法写入并同步提示词。`methodologyPolicy` ∈ `smart`/`free`/`bind`，同时传旧布尔时以合法的 `methodologyPolicy` 为准并同步 `bindPlaybookByDefault=(methodologyPolicy==='bind')`（新字段非法时按旧布尔兼容映射），只传旧布尔时 `true→bind`、`false→smart`，非法值保留旧值；成功返回「策略已更新。」与最新状态；v3.7 规划详见 FR-07-11 |
| 宪法 | `update_constitution` | `constitution: string[]` | 校验：须为字符串数组、1–24 条、每条 trim 非空、按首个「：」或「:」切分标题非空（格式「标题：描述」）、每条 ≤300 字符；非法返回 `ok:false` 与中文错误（「通用工作宪法需为字符串数组（格式：标题：描述）。」「至少保留 1 条宪法条目」「通用工作宪法最多 24 条」「第 N 条不能为空」「第 N 条缺少标题（格式：标题：描述）」「第 N 条超过 300 字上限」）且状态不变；合法原样保存（默认 8 条原样保存也允许，`constitutionModified=false`）；成功返回「已保存通用工作宪法。」与最新状态 |
| 宪法 | `reset_constitution` | — | 恢复默认 8 条 `CONSTITUTION`（逐字还原），返回「已恢复默认通用工作宪法。」与最新状态 |
| 方法论 | `save_playbook` | `playbook:{id,name,...}` | 缺 id/name 失败；内置 id 冲突失败；同 id 自定义覆盖；最多 20 |
| 方法论 | `delete_playbook` | `id` | 从 `customPlaybooks` 移除；内置 id 无实际变化但返回成功 |
| 名册 | `create_team` | `name`, `description?`, `tags?`, `color?`, `instructions?`, `members?`（`"name\|role\|description"` 字符串数组） | 缺 name、重名、超过 40 支失败；id 由名称 slug 生成并冲突加后缀 |
| 名册 | `update_team` | `id` 或 `name`（定位）, `name?`, `description?`, `members?`, `tags?`, `color?`, `instructions?` | 找不到失败；经 `validateRoster` 校验（团队名/id/成员名冲突、成员上限） |
| 名册 | `delete_team` | `id` 或 `name` | 找不到失败；同时从 `activeTeamIds` 移除 |
| 名册 | `activate` | `id` 或 `name` | 找不到失败；单队模式替换激活，多队模式追加且幂等 |
| 名册 | `deactivate` | `id` 或 `name` | 找不到失败；从激活列表移除 |
| 名册 | `set_mode` | `mode:"single"\|"multi"` | 非法 mode 失败；single 截断为第一个激活 id |
| 名册 | `import` | `teams:[...]`, `mode?`, `activeTeamIds?` | 缺 teams 数组或校验失败失败；保留其余 v3 状态，仅替换 teams 并归一化 |
| 名册 | `reset` | `confirm:true` | 未携带 `confirm:true` 失败；成功后恢复 seed（清空 v3 数据与运行） |

> **v1.24 全局视图增量（2027-01-02，已合入 main）**：不新增、不修改 HTTP action；`start_run` 按「显式 `body.workspaceId`/`workspaceName` > `body.workspaceHint`（作为名称）> 宿主上下文（`exec.agent.session` 工作区字段，只读尝试）> 默认 `'default'` / `'默认工作区'`」采集工作区归属写入 run（各 `clip` ≤120；仅有名称时生成 `ws-<slug>` 稳定 ID）；`GET /state` 与各动作响应的 `state.globalView` 提供跨工作区全局汇总（见 §9.1）。

### 9.4 原生工具 `star_report`（v3.8.0 引入，v3.9.0 加固，v3.10.0 同步方法论策略，v3.11.0 精简与 idle）

- 工具名：`star_report`；`host: "independent"`；`parameters.required = ["action"]`；`additionalProperties: true`；输出为紧凑文本（`type: string`），不回传完整 `state` / `promptText`，失败时返回 `星阵上报失败（<action>）：<message>`（冲突时附「状态冲突：请先读取最新状态后重试」）。
- 调用方限制（仅根 Agent）：工具入口 `execute(args, exec)` 用 `isRootAgentCall(pluginCtx, exec?.agent)` 判定；子 Agent、无 `agent` 或缺少 `exec` 时直接返回固定文本「星阵上报失败：仅主 Agent 可调用 star_report；请将结果直接回报给父 Agent，不要自行修改星阵运行状态。」，不修改状态、不抛异常（自动化 `REPORT-05`）。
- 定位：主 Agent 唯一允许的星阵状态修改通道（运行时门禁会拦截主 Agent 的 `ops_bash`/curl）。同步实现 `starReport(args)` 直接复用 `applyTeamAction(body)` 的校验、冲突检测与持久化，参数与 `POST /plugins/my-teams/team` 的 payload 对齐；`starReport(args)` 辅助函数仍可供单测/内部直接调用，但原生工具 `star_report` 仅根 Agent 可调用。
- 开放动作（16 个，`STAR_REPORT_ACTIONS`）：`list`、`preview`、`v3`、`match_playbook`、`match_standard`、`role_card`、`propose_standard`、`confirm_standard`、`start_run`、`report_agent`、`report_task`、`sync_tasks`、`log_decision`、`finish_run`、`pending_interventions`、`ack_intervention`。未开放动作返回 `ok:false` 与「star_report 不支持 action "…"；可用动作：…」。`log_decision` 经 `star_report` 强制 `kind:'system'`（直接 `starReport()` 亦然），外部传入 `kind:'user'` 会被覆盖，主 Agent 不能伪造用户日志；`kind:'user'` 日志只由用户在面板发送干预产生。
- 未开放（仍仅 HTTP / 面板 / 子 Agent 可用）：`intervene`（仅用户面板）、`update_policy`、`save_playbook` / `delete_playbook`、`add_standard` / `reject_standard` / `delete_standard`、`create_team` / `update_team` / `delete_team` / `activate` / `deactivate` / `set_mode` / `import` / `reset`、`update_constitution` / `reset_constitution`（宪法编辑走 HTTP / 面板）等。
- 与 HTTP 路由的关系：两者读写同一份 `~/.dsh/my-teams.json`；HTTP 路由 `GET/POST /plugins/my-teams/state`、`POST /plugins/my-teams/team` 继续保留供面板、client 与子 Agent 使用，行为不变（自动化 `REPORT-04` 验证兼容）。
- v3.9.0 调度约束（仅 `star_report` 工具入口）：`start_run` 成功后在当前 root + session（及可用 `turnId`）记录委派就绪（TTL 30 分钟），供根 Agent 的 `subagent` 门禁放行；`finish_run` 对 `running` 且已登记成员为 0 的运行返回失败并提示先创建子 Agent 并 `report_agent` 登记（如确需中止空运行，请用户面板操作）；成功后只清理该运行的 readiness。`list` / `v3` 返回的状态含 `protocolVersion:"3.11"`（v3.11.0 起；v3.10.0 时为 `"3.10"`）、`currentRunId`、`roster`、`delegation`，并输出调度状态（委派就绪 / 429 冷却 / 建议并发）。HTTP 路径的 `finish_run` 仍可结束 0 成员运行（面板中止用）。v3.10.0 策略同步：`start_run` 按 `policy.methodologyPolicy` 处理自动匹配与拒绝分支（见 FR-06-02），`list` / `v3` / `preview` 返回的 `state.policy` 含 `methodologyPolicy` 与同步后的 `bindPlaybookByDefault`，运行快照含 `methodologyPolicy`，提示段在 v3.10.0 时点版本锚点为 `v3.10`（v3.11.0 起升级为 `v3.11`）；`star_report` 仍不开放 `update_policy`（策略修改走 HTTP / 面板）。
- **v3.11.0 高效调度与多会话隔离（已实现，提交 `4aff96b`）**：`report_agent` 接受并持久化 `status:"idle"`（不再静默归 running）；`starReportText` 成功响应精简，不再拼接完整 readiness `children` 或 `scheduling.cooldowns` JSON，保留紧凑摘要（委派就绪 是/否、429 冷却 N 项、建议并发 X/Y、当前运行与成员/任务计数）与必要信息（待处理干预、`match_*` / `role_card` 结果、错误与冲突关键 message），失败/冲突响应保留；`stateView` / 状态接口提供 `delegation.scheduling` 派生快照（字段见 FR-16-07）；事件驱动调度与错误码见 FR-01-13 / §12.4：`MY_TEAMS_START_RUN_REQUIRED`（turn 未就绪）、`MY_TEAMS_CONCURRENCY_LIMIT`（达到有效并发上限）、`MY_TEAMS_RATE_LIMIT_COOLDOWN`（模型层 429 冷却 60 秒内拒绝 `send_message`）、`MY_TEAMS_CONTEXT_EXHAUSTED`（上下文超限 TTL 30 分钟内拒绝 `send_message`）；动作开放范围仍为 16 个、不变。

| 参数 | 类型 | 适用动作 / 说明 |
| --- | --- | --- |
| `action` | string（必填） | 上列 16 个动作之一 |
| `methodologyPolicy` | string | 仅 HTTP `update_policy` 支持（`star_report` 未开放），取值 `smart` / `free` / `bind` |
| `goal` | string | `start_run` / `match_*` / `role_card` 的目标描述 |
| `playbookId` | string | 方法论 id（可选） |
| `workspaceHint` | string | 工作区提示（可选） |
| `industryId` | string | 行业 id（可选） |
| `autoMatch` | boolean | `start_run` 是否自动匹配方法论（默认 true；`smart`/`bind` 未传时自动匹配，`free` 下仅显式 `true` 才匹配，显式 `false` 时 `bind` 无显式 `playbookId` 拒绝） |
| `runId` | string | 目标运行 id（默认当前运行） |
| `name` / `role` / `task` | string | `report_agent` 的子 Agent 名称（必填）/ 角色 / 任务 |
| `model` / `effort` / `status` / `tokens` / `scopes` | string | `report_agent` 的模型 / 推理档位 / 状态 / 用量 / 写范围；`status` 也用于 `report_task` / `finish_run` |
| `decision` | string | `report_agent` / `log_decision` 的决策文本 |
| `tasks` | array | `sync_tasks` 的 `team_task_list` 完整快照数组 |
| `text` | string | `log_decision` 的决策文本；`log_decision` 始终强制记为 `kind:'system'`，`kind` 不是开放参数，传入 `kind:'user'` 会被忽略/覆盖（不能伪造用户日志） |
| `summary` | string | `finish_run` 的结果摘要 |
| `id` / `title` / `owner` / `dep` / `scope` | string | `ack_intervention` 的 id；`report_task` 的 id / 标题 / 负责人 / 依赖 / 写范围 |
| `standard` | object | `propose_standard` / `confirm_standard` 的标准草案 |
| `draftId` / `confirmed` | string / boolean | `confirm_standard` 的草案 id 与用户明确确认标记（必须 `true`） |
| `standardIds` / `roleName` | string[] / string | `role_card` 指定的标准 id 列表与角色名 |
| `baseUpdatedAt` | string | 乐观并发基线（可选） |

- v1.24 全局视图增量不改变 `star_report` 动作集合（仍 16 个）与会话归属语义；`globalView` 仅作为 `state` 视图的派生增量字段返回，主 Agent 的 `list` / `v3` 仍按调用会话归属读取。

## 10. 非功能需求

| 类别 | 需求 | 现状 |
| --- | --- | --- |
| 安全 | 仅本机回环可访问；校验 Origin / Sec-Fetch-Site / Host；拒绝跨站来源 | 已实现于 `trustedHeaders` / `trusted` / `authRule`；无额外用户鉴权，符合本机工具定位 |
| 安全 | 前端日志富文本不得执行任意 HTML/脚本 | 已实现：`richText()` 只还原受控 `<b>`、`<code>` 标签，其余文本由 React 转义；不使用 `dangerouslySetInnerHTML` |
| 安全 | 输入长度与数量限制，防止状态文件无限膨胀 | 已实现：见第 8 节；请求体上限 2 MiB |
| 安全 | 运行时委派门禁只拦截根 Agent 的具体执行类工具，不改变宿主权限模型；子 Agent 与面板不受限；未覆盖工具默认放行，不作为安全沙箱；第二轮加固新增拒绝 `plugin_manager` / `enter_worktree` / `exit_worktree` / `job_kill`，v3.9.0 补拒绝 `ops_edit_file` / `ops_write_file` / `ops_apply_patch` / `ops_delete_file` / `ops_move_file` 等文件编辑工具，新增放行只读检查工具 `ops_discover_tools` / `job_output` / `job_list` / `terminal_read` / `terminal_list` / `user_terminal_read` / `user_terminal_list` / `windows_mcp_doctor`；`star_report` 仅根 Agent 可调用，`log_decision` 强制 `system` 防伪造用户日志 | 已实现（v3.8.0 引入、v3.9.0 加固：`tools/pre-execute` + `tools.guard` + 委派就绪门禁）；残余边界见 D-17、D-20 |
| 可靠性 | 根 Agent 的 `subagent` 仅在本次 `start_run` 就绪且运行仍 `running` 时放行；跨 turn、TTL 过期、`finish_run`/停止后拒绝并清理；0 子 Agent 运行不能由主 Agent 结束 | 已实现（v3.9.0，自动化 GATE-06/07/08） |
| 可靠性 | 429 失败后记录冷却并降低建议并发，冷却期内不重复唤醒同一失败 Agent | 已实现（v3.9.0，`tools/result` 观察 + `tools/pre-execute` 拒绝，自动化 GATE-09、GATE-10）；依赖宿主回报失败文本，见 D-20 |
| 可靠性 | 事件驱动 turn 级委派门禁、运行时并发上限（WorkBuddy 有效并发 `min(maxConcurrent, 2)`、其他 `maxConcurrent`）、模型层 429 冷却与上下文超限调度；事件/状态无法关联时 fail-open | 已实现于 v3.11.0（提交 `4aff96b`，自动化 `GATE-11~15`、`RUN-01~03`、`SCHED-01`、`HIGH-1`、`LOW-1`；`scheduling` 字段见 FR-16-07）；并发计数/冷却/超限仅进程内存，重启清除（见 D-20） |
| 可用性 | live 面板调度摘要 `建议并发 X/Y · 429 冷却 N 项 · 上下文超限 M 项`；成员卡 `idle` 空闲/running/429 冷却/上下文超限（不可复用）；无活动显示「待命」或「—」；旧 state 缺 `scheduling` 兼容回退 | 已实现于 v3.11.0（`PANEL-02` 通过；零成员 running 且无 `scheduling` 时显示「待命」主控标签与「0 名子 Agent」告警，不渲染调度摘要；旧 state 缺 `scheduling` 不崩溃） |
| 可靠性 | 状态写入不因单次失败丢失内存视图；写入原子化；并发写串行化 | 已实现：锁 + 临时文件 + rename 回退；`storage` 暴露最近结果；锁失败时 `lastSaveError` 记录并显示警告 |
| 可靠性 | 其他插件更早短路 `tools/pre-execute` 时门禁仍生效 | 已实现：`tools.guard` 单调兜底（自动化 GATE-05） |
| 可靠性 | 文件损坏、旧版本、字段缺失时自动回退/迁移，不让面板崩溃 | 已实现：`load()` 回退 seed；`normalize()` 补默认值；旧版本尝试写回归一化结果 |
| 兼容性 | 兼容 v2 静态名册数据与 `@提及`；保留旧 `activeTeamId` 字段 | 已实现 |
| 兼容性 | `star_report` 与 HTTP 路由读写同一份状态，旧调用方（面板、client、子 Agent、curl）无需修改 | 已实现（v3.8.0，自动化 REPORT-04） |
| 兼容性 | 兼容旧 schema 状态文件（如 schema 5 / 早期 v3 状态） | 已实现：`load()` 归一化并写回；字段缺失回退默认；v3.10.0 起旧策略 `bindPlaybookByDefault:true` 映射为 `methodologyPolicy:"bind"`、旧 `false`/缺失映射为 `"smart"`，并兼容读取旧 `bindPlaybookByDefault`（`POLICY-04`）；v3.11.0 起旧 state 缺 `delegation.scheduling` 由面板兼容回退（`PANEL-02`） |
| 性能 | 面板轮询间隔 2.5s，无缓存；状态体量受各列表上限约束 | 已实现；未做大状态压测，按上限估算单文件远小于 2 MiB |
| 可维护性 | Host 与 Client 职责分离；`sectionText()` 为提示词唯一来源；注入提示可在面板预览 | 已实现；v3.10.0 起提示段含智能模式说明与当前策略护栏行；v3.11.0 起提示段升级为 v3.11（固定 fixture 7729 字符）并保留全部旧锚点 |
| 可维护性 | 工具分类集中在 `ALLOWED_TOOLS` / `ALLOWED_TOOL_PATTERNS` / `DENIED_TOOLS` / `DENIED_TOOL_PATTERNS`，门禁逻辑集中在 `classifyTool` / `isRootAgentCall` / `evaluateToolGate` | 已实现（v3.8.0）；新增工具名/模式需按需补充拒绝清单 |
| 可用性 | 错误提示、操作反馈、危险操作确认、演示标注、空状态引导 | 已实现（删除自定义项无二次确认） |
| 国际化 | 侧栏与导航标签支持中英文文案回退 | 部分实现：`zh`/`en` 仅覆盖少量导航键；面板主体为中文 |
| 可访问性 | 基础语义按钮/标签与可读对比度 | 未系统验收；图标 `img` 带 `aria-hidden`，大部分控件为原生 button/input/select/textarea |

## 11. 成功指标与验收口径

### 11.1 建议指标（当前未埋点，需后续建设）

| 指标 | 定义 | 目标方向 |
| --- | --- | --- |
| 动态编队启用率 | 使用「星阵」协议的会话 / 总团队协作会话 | 提升 |
| 方法论自动匹配采纳率 | 自动匹配后实际沿用该方法论的运行 / 自动匹配命中运行 | 提升 |
| 标准确认转化率 | 用户确认的草案数 / 提交草案数 | 提升（同时关注驳回原因） |
| 面板打开率与回访 | 打开侧栏面板的会话占比 / 周回访 | 提升 |
| 运行归档完整率 | 有 `start_run` 且以 `finish_run` 收尾的运行 / 全部运行 | 提升 |
| 预算偏差 | 运行上报 token / `budgetK` | 控制在约定范围 |

当前实现无遥测上报，以上仅作为产品运营建议，不影响 v3.5.0 功能验收。

### 11.2 v3.5.0 / v3.6.0 发布验收清单

- [ ] 侧栏「星阵」入口可见，点击打开面板，6 个标签与右侧日志/干预区渲染正常，样式无错乱。
- [ ] 注入提示以「自动启用（最高优先级，无需用户触发）」开头，明确要求不得让用户 @ 或写出团队/成员/方法论名称；`panel.label`、面板标题与语言包 meta 均为「星阵」/「Star Formation」，内部包名 `@local/dsh-xingzhen`、路由 `/plugins/my-teams/*`、入口 id `my-teams` 与数据文件名 `my-teams.json` 保持兼容。
- [ ] 注入提示包含「可见启用标记（必须执行）」与「自动留痕（必须执行）」：要求实际编队时在用户可见回复中输出 `星阵已启用 · 本次编队：…`，并先 `start_run` 再 `log_decision`；未创建子 Agent 时不得输出该标记。
- [ ] 注入提示包含「编程任务收尾：自动只读代码审查（v3.4 新增）」：编程任务完成并验证后检查 `dsh-plugin-codex-review`；未安装先询问安装；已安装且已启用时，完全权限或更高直接调用 `codex_review_start`，较低或未知权限先询问用户是否使用该插件做只读审查；仅只读调用，禁止自动修复、合并、跳过、提交或推送；桌面配置 `exposeChatControls: true` 后 `codex_review_*` 工具已对模型可见。
- [ ] 默认无运行时显示「演示模式」快照；播放/暂停/重置与演示干预（经济/安全/暂停）符合 FR-08-08~10。
- [ ] 通过面板新建运行（自动/自由/指定方法论）能写入 `runs` 并出现在实时编队；`bindPlaybookByDefault` 开启时无方法论被拒。
- [ ] `match_standard` 对医疗健康示例返回 `healthcare`、0.90、3 项标准；对无匹配行业返回 `miss` 与检索词。
- [ ] 草案提交、确认、驳回、删除全链路正确，内置标准不可删改，未确认草案不入库、不写入角色卡。
- [ ] 方法论自动匹配示例结果与置信度正确；自定义方法论可保存、显示、删除；角色卡包含宪法/原则/标准/职责/交付物/DoD/档位。
- [ ] 通用工作宪法编辑与恢复默认：「✎ 编辑宪法」保存调用 `update_constitution`（校验规则与错误文案见 §9.3），「↺ 恢复默认」逐字还原默认 8 条；`view` / `GET /state` 的 `constitutionModified` 默认 false、自定义后 true、恢复默认后 false；非法输入返回错误且状态不变（后端自动化 CONST-01~07 已通过 `tests/constitution.test.mjs` 7/7；前端 `tests/constitution-ui.test.mjs` 自动化已通过 8/8（2026-12-31），真实面板走查待执行）。
- [ ] 上报子 Agent 创建/更新、`maxAgents` 上限、`sync_tasks` 整体替换、`report_task` 兼容更新、日志截断与 `finish_run` 均正确。
- [ ] 显式指定方法论启动运行：决策文案为「用户指定方法论「…」，按角色卡动态编队」，不含「null」；运行记录 `playbookSource:"user"`；自动匹配时 `playbookSource:"matched"` 且含置信度。
- [ ] 真实运行干预：`intervene` 入队并返回 id；`pending_interventions` 可查询；`sectionText()` 在队列非空时包含「待处理的用户干预（最高优先级，必须执行）」与「运行中动态调整」；`ack_intervention` 后队列清空并留系统日志；`finish_run` 清空队列。
- [ ] 方法论库点击「选用此方法论」打开新建团队弹窗并预选对应方法论，填写目标后可启动运行。
- [ ] 静态名册激活/取消、单多队切换、导入导出、恢复默认（二次确认）正确，激活团队出现在注入提示。
- [ ] 非本机 Origin / cross-site / 非本机 Host 被拒 403；非法 JSON 400；错误 Content-Type 415；未知 action 400；乐观并发冲突 409 且不改状态。
- [ ] 状态文件 schema v6 正确落盘，`storage.ok` 正常；模拟写入失败时内存状态保留并显示警告。
- [ ] `README.md` 与 `PRD.md`、`测试用例.md` 描述一致，无未标注的实现差距。

### 11.3 v3.7.0 模型策略与快捷档位干预验收清单（仍未落地插件的原型阶段）

- [ ] 策略弹窗三档映射只列出 `list_subagent_models` 返回的可用路由，不可用路由禁用并标注「当前不可用」；可重新校验并显示校验时间与来源。
- [ ] 三档映射命中被禁用或未允许的模型时，保存被拒绝、弹窗保持打开、显示具体原因；修正后可保存。
- [ ] 保存角色档位偏好后，该角色成员模型与任务板模型同步变化；成员级偏好覆盖角色偏好；`auto` 回退全局映射；只改档位不改变分工、任务归属与运行状态。
- [ ] 成员卡片下拉、子 Agent 详情下拉、右侧快捷胶囊与输入框档位语句均可触发调整，日志记录「用户快捷调整档位」与「主 Agent 执行并上报模型策略」，重复设置同档提示无需调整。
- [ ] 预算达到预警阈值写提示日志；达到 100% 时 `warn` 仅提示、`pause` 暂停新增成员且已有成员继续、`stop` 停止运行并显示已停止（预算超限）；已超限后修改动作再次保存能重新评估。
- [ ] 旧策略缺少 `rolePrefs`、`memberPrefs`、`modelScope`、`budgetGuard` 时按默认值补全（`auto`/`all`/`80`/`pause`），不影响现有运行与提示词。
- [ ] 以上角色/成员偏好、模型范围、预算护栏与快捷档位干预当前仍仅在 `prototype.html` 通过自动化验证；插件侧实现完成后需补齐 `index.js`、`client.js` 与 `tests/` 的对应自动化测试。

### 11.4 v3.7.0 模型与预算弹窗（插件已实现部分）验收清单

- [x] 打开「⚙ 模型与预算」后修改预算上限/最大子 Agent/最大并发，等待 2.5 秒轮询仍保留草稿，保存后 `state.policy` 更新且提示词护栏行同步。
- [x] 三档模型档位为按 provider 分组的 `<select>` 下拉，选项来自真实模型目录（当前实测 283 条路由），不再手填模型 ID。
- [x] Host 未启用子 Agent 模型选择时，`/models` 仍返回 `ok:true` 与完整目录，`routes[].available=false`，`selection.enabled=false`；弹窗允许选择并保存为偏好，提示「尚未生效」并给出开启路径。
- [x] Host 未启用时提示词第 4 步为「不要传 `provider/model/reasoning_effort`」，并保留并行委派约束；Host 启用且白名单非空时改为「显式传入」并要求来自允许路由（自动化 `MODEL-01/03` 验证）。
- [x] Host 启用时仅白名单路由 `available:true`；三档映射不在白名单时显示具体问题并禁用保存（自动化 `MODEL-03` 与 `policyRouteIssues` 源码实现）。
- [x] 自动化回归 `node --test tests/regression.test.mjs` 8/8 通过（D-01×1、D-02×2、D-06×1、MODEL-01~03、ORCH-01；v3.7.0 时点；v3.8.0 起两文件合计 19/19，v3.9.0 起 25/25，v3.10.0 起 36/36，v3.10.1 起 39/39（regression 22 + delegation-gate 17），见 11.5、11.6、11.7、11.8、11.9、11.10）。

### 11.5 v3.8.0 运行时委派门禁与 `star_report` 验收清单

- [x] 根 Agent 调用写文件/编辑、shell/命令、终端/桌面、联网搜索/抓取、代码执行、代码审查执行、定时任务写入、插件管理（`plugin_manager`）、worktree 切换（`enter_worktree` / `exit_worktree`）、终止后台任务（`job_kill`）类工具时被 `tools/pre-execute` 拒绝：`info.name = MyTeamsDelegationGateError`、`info.code = MY_TEAMS_ROOT_DELEGATION_REQUIRED`，`reason` 含工具名与固定委派提示（`subagent` / `subagent_fork`、具体任务/验收标准、`star_report` 唯一上报通道）（自动化 `GATE-01`）。
- [x] 根 Agent 调用 `star_report`、`subagent*`、`team_task_*`、`timeline_*`、`send_message`、`wait_agent`、`list_*`、只读 `ops_*` 检查、`ops_discover_tools`、`job_output`、`job_list`、`terminal_read`、`terminal_list`、`user_terminal_read`、`user_terminal_list`、`windows_mcp_doctor`、`codex_review_status` / `codex_review_pr_status` 等调度/验收/只读工具被放行；`terminal_open` / `terminal_send` / `terminal_close` / `terminal_signal` 仍拒绝（自动化 `GATE-02`）。
- [x] 子 Agent 调用 `write` / `edit` / `apply_patch` / `ops_bash` / `web_fetch` 等被放行，不受门禁限制（自动化 `GATE-03`）。
- [x] `exec.agent` 缺失、`subagents` 服务缺失、`rootOf` 抛错、空调用、未知工具时默认放行，不误伤简单问答与只读检查（自动化 `GATE-04`）；`mcp__*` 写操作未覆盖为已知边界（D-17）。
- [x] 其他插件更早短路 `tools/pre-execute` 时，`tools.guard` 仍拒绝根 Agent 的具体执行类工具，子 Agent 与允许工具放行（自动化 `GATE-05`）。
- [x] 系统提示新增「### 运行时硬门禁（主 Agent 只调度，不亲自执行）」章节，包含主 Agent 职责、禁止亲自执行清单、必须委派并写清具体任务/验收标准/写入范围/交付物、子 Agent 失败/超时/429 时重新委派而非接管、允许工具清单、状态上报只走 `star_report`，版本锚点为 `## 星阵 · 动态编队协议（v3.8 · 自动启用）`（不含 v3.7），包含新增拒绝工具 `plugin_manager` / `enter_worktree` / `exit_worktree` / `job_kill` 与放行 `windows_mcp_doctor`，代码审查收尾措辞为「主 Agent 必须完成代码审查收尾（委派子 Agent 执行）」且确认插件已安装且已启用、子 Agent 可调用 `codex_review_start`，并保留原有协议锚点（自动化 `PROMPT-01`）。
- [x] `star_report` 注册为原生工具（`host: "independent"`、`required: ["action"]`、`additionalProperties: true`），说明强调唯一上报通道、仅主 Agent（根 Agent）可调用（子 Agent 调用会被拒绝）、`report_task`、`log_decision` 忽略 `kind:'user'` 与具体工作由子 Agent 执行（自动化 `REPORT-01`）。
- [x] `star_report` 的 `start_run` / `report_agent` / `sync_tasks` / `log_decision` / `finish_run` 等动作正常更新状态，返回紧凑文本（自动化 `REPORT-02`）。
- [x] `star_report` 复用 `applyTeamAction` 校验，未开放动作（如 `intervene`、`update_policy`、未知 action）返回失败并列出可用动作，不暴露 `intervene`（自动化 `REPORT-03`）。
- [x] `star_report` 与 HTTP 接口读写同一份状态，保持向后兼容（自动化 `REPORT-04`）。
- [x] `star_report` 仅根 Agent 可调用：子 Agent、无 `agent`、缺 `exec` 调用返回固定失败文本「星阵上报失败：仅主 Agent 可调用 star_report；请将结果直接回报给父 Agent，不要自行修改星阵运行状态。」且状态不变；根 Agent 可正常调用；根 Agent 与直接 `starReport()` 传 `kind:'user'` 均记为 `system`，运行日志不出现 `user` 类型（自动化 `REPORT-05`）。
- [x] 自动化回归 `node --test tests/regression.test.mjs tests/delegation-gate.test.mjs` 19/19 通过（原有 8 项回归 + 新增 `tests/delegation-gate.test.mjs` 11 项；v3.9.0 起为 25/25，v3.10.0 起为 36/36，v3.10.1 起为 39/39，见 11.6、11.7、11.8、11.9、11.10）。

### 11.6 v3.9.0 调度加固验收清单

- [x] 委派就绪硬门禁：未 `start_run` 的根 Agent `subagent` / `subagent_fork` / `subagent_codex` 返回 `MyTeamsDelegationReadinessError` / `MY_TEAMS_START_RUN_REQUIRED` 且提示先 `start_run`；`start_run` 后同 session 三种子 Agent 工具放行；`finish_run` 后拒绝；`ops_edit_file` 等补入拒绝清单（自动化 `GATE-06`）。
- [x] turn 级就绪与 TTL：不同 turn 的 `subagent` 拒绝；`pruneDelegationReadiness(now + TTL + 1)` 清除过期就绪并拒绝（自动化 `GATE-07`）。
- [x] 0 子 Agent 运行：`star_report finish_run` 被拒并提示先创建/登记成员；`report_agent` 登记后可结束；HTTP/面板仍可中止空运行（自动化 `REPORT-04`、`GATE-06`）。
- [x] 历史成员隔离：旧运行成员不计入本次 `roster.currentMembers` / `runs[0].agentCount`，`state` 暴露 `currentRunId`、`roster`、`runs[].isCurrent/memberScope/agentCount`、`protocolVersion:"3.9"`（v3.10.0 起升级为 `"3.10"`）、`delegation`；新运行 readiness 子列表重新计数（自动化 `GATE-08`）。
- [x] 429 感知调度：观察失败结果（`HTTP 429 Too Many Requests` 等）记录 60 秒冷却与事件；同一目标 `subagent` / `send_message` 被 `MyTeamsRateLimitCooldownError` / `MY_TEAMS_RATE_LIMIT_COOLDOWN` 拒绝，reason 含 429、不要重复唤醒、顺序重试/改派；其他目标放行；非 429（如 timeout）不冷却；`schedulingSnapshot()` 给出建议并发与提示；`state.delegation.scheduling` 暴露计数（自动化 `GATE-09`、`GATE-10`；随后的普通错误不会清除仍有效的冷却，仅成功结果或 TTL 过期后清除）。
- [x] 面板：`client.js` 实时展示本次运行成员（`currentMembers` 优先、旧 `state` 回退 `active.agents`）、历史成员单独区块注明「不计入本次运行」、0 成员运行显示告警与引导；`PANEL-01` 源码契约验证（真实浏览器走查仍待人工执行）。
- [x] 提示词：`sectionText()` 头部为 v3.9（v3.10.0 起升级为 v3.10），含「委派前置指令（最优先，极简照做）」5 条，与 README 摘录逐字一致；「失败处理 / 429 感知调度」替换旧失败重派表述（自动化 `PROMPT-01`、`ORCH-01`）。
- [x] 自动化回归 `node --test tests/regression.test.mjs tests/delegation-gate.test.mjs` 25/25 通过（regression 8 + delegation-gate 17）。
- [ ] 真实会话走查：重载/重启插件后由主 Agent 在真实对话中尝试亲自执行具体工作，确认被拒并改用 `subagent` 委派、`star_report` 上报（`GATE-M01`，待执行）。

### 11.7 v3.10.0 智能模式方法论策略验收清单

- [x] 策略字段与默认值：`state.policy.methodologyPolicy` 默认 `smart`；`bindPlaybookByDefault` 始终与策略同步为 `(methodologyPolicy==='bind')`（自动化 `POLICY-02`、`POLICY-04`）。
- [x] 旧状态兼容：缺少 `methodologyPolicy` 时 `bindPlaybookByDefault:true` → `bind`，旧 `false` 或缺失 → `smart`；`update_policy` 只传旧布尔 `true→bind`、`false→smart`；同时传 `methodologyPolicy` 与旧布尔时以新字段为准；非法策略值保留旧值（自动化 `POLICY-04`）。
- [x] `start_run` 三策略：`smart` 未指定且 `autoMatch!==false` 自动匹配，命中绑定并写 `playbookSource:"matched"`/置信度，未命中回退自由编队；`free` 默认不自动匹配（显式 `autoMatch:true` 才匹配）；`bind` 未指定时可自动匹配，匹配不到或 `autoMatch:false` 无显式方法论时拒绝并提示选择方法论/调整策略；显式 `playbookId` 三策略均放行且不做自动匹配（自动化 `POLICY-01`）。
- [x] 提示段：版本锚点为 `## 星阵 · 动态编队协议（v3.10 · 自动启用）`（不含 v3.9 旧锚点）；流程第 3 步与方法论库行统一为智能模式表述（按任务目标、复杂度、跨角色协作需要先调用 `match_playbook` / `match_standard` 智能选择匹配方法论或自由编队，不得牵强套用、不得要求用户选择）；运行护栏行含「方法论策略：」及当前策略中文名与指导；`state.protocolVersion:"3.10"`（自动化 `POLICY-05`、`PROMPT-01`、`ORCH-01`）。
- [x] 面板：`client.js` 策略弹窗「默认方法论策略」下拉渲染 `smart` / `free` / `bind` 三选项与说明文案，保存请求携带 `methodologyPolicy`（自动化 `POLICY-05`）。
- [x] 面板 live 显示修复：运行中且有成员时不再误显示「尚未启动编队」，0 成员告警与演示/无运行路径不回归（自动化 `LIVE-01`、`LIVE-02`）。
- [x] 自动化回归 `npm test` 39/39 通过（v3.10.0 时点 36/36：regression 19 + delegation-gate 17；v3.10.1 新增 BUDGET-04~06 后 regression 22 + delegation-gate 17 = 39，见 11.10）。
- [ ] 真实浏览器走查：重载插件后打开策略弹窗确认三选项与说明文案、保存后提示段护栏行与 `state.policy` 同步变化；真实会话分别以 `smart` / `free` / `bind` 触发并核对行为（`POLICY-M01`，待执行）。
- [ ] `smart` 的「智能选择」质量依赖主 Agent 对提示词的遵循；主 Agent 仍可能牵强套用或主动要求用户选择方法论（已知边界，见 D-21）。

### 11.8 v3.10.0 预算策略保存修复验收清单（BUDGET）

- [x] 预算上限保存并回读：`update_policy` 将 `budgetK` 从 100 改为 250 成功，`list` 与提示词「预算参考 250k token」同步，可改回 100（自动化 `BUDGET-01`）。
- [x] 乐观并发冲突处理：过期 `baseUpdatedAt` 返回 `ok:false, conflict:true` 且服务端策略仍为旧值（如 120）；客户端使用冲突响应中最新的 `state.updatedAt` 自动重试一次，成功后预算/护栏/策略草稿（含 `methodologyPolicy`）全部落盘并回读一致；再次失败不应用服务端旧策略覆盖草稿（自动化 `BUDGET-02`、`BUDGET-03`）。
- [x] 客户端保存链路：`update_policy` 仅在 `res.ok===true` 时刷新草稿；`shouldApplyState()` 对失败/冲突响应返回 false（其它 action 保持原行为）；`nextConflictRetry()` 仅对 `update_policy` 的 `conflict:true` 且未重试过返回最新 `updatedAt`；保存按钮 `disabled: busy || blocking`，`/models` 加载或失败不阻塞预算/护栏保存，已启用模型选择时仍校验路由白名单（自动化 `BUDGET-03`）。
- [x] 自动化回归 `npm test` 39/39 通过（v3.10.1；regression 22 + delegation-gate 17；v3.10.0 时点为 36/36 = regression 19 + gate 17，v3.10.1 新增 BUDGET-04~06）。
- [ ] 真实浏览器走查：重载插件后在「⚙ 模型与预算」将预算从 100 改为其它值保存，确认弹窗关闭、轮询后不回跳；运行中并发更新状态下保存成功并保留全部草稿（待执行）。

### 11.9 v3.10.0 左侧菜单图标修复验收清单（ICON）

- [x] `client.js` 的 `ICON_SVG` 为与 `icon.svg` 同源的星阵徽章内联 SVG：`viewBox="0 0 64 64"`，渐变圆角徽章（`xz-icon-bg`：#1e1b4b→#4338ca→#7c3aed）、发光层 `xz-icon-glow`、内描边、白色四芒主星（`xz-icon-star`，path 与 `icon.svg` 逐字符一致）、斜向椭圆轨道（rotate(-32)）与两颗卫星星点 `(50,15)`、`(14,49)` r=3.1；仅渐变 id 加 `xz-icon-` 前缀，去掉 `title`/`role`/`aria-label`/`width`/`height`（装饰性由 `img` 承担）。
- [x] 旧双人剪影特征全部移除：无 `viewBox="0 0 24 24"`、`stroke="#60708f"`、`cx="9" cy="7"` 及 `M16 21v-2…`/`M22 21v-2…`/`M16 3.13…` 路径。
- [x] `ICON_URI` 仍为 `'data:image/svg+xml,' + encodeURIComponent(ICON_SVG)`；`Icon` 组件仍以 `<img src={ICON_URI}>` 渲染，默认 18px（`props.size` 正整数可覆盖），`alt=""`、`aria-hidden="true"`、`width/height: edge`；`sidebar.panellist` 注册（id `my-teams`、order 6）仍把 `Icon` 作为渲染组件。
- [x] 自动化回归 `npm test` 39/39 通过（v3.10.1；regression 22 + delegation-gate 17；v3.10.0 时点为 36/36 = regression 19 + gate 17，v3.10.1 新增 BUDGET-04~06）。
- [x] 实现侧以真实 `ICON_URI` data URI 在 Chrome headless 中渲染 18px/36px 徽章（4x 截图），渐变圆角底、四芒主星、轨道与两颗星点在暗底/白底均清晰可辨（非真实侧栏走查）。
- [ ] 真实界面走查（`ICON-M01`）：重载插件/刷新面板后，左侧菜单「星阵」入口以 18px 显示新星阵徽章，清晰可辨且与 `icon.svg` 观感一致、无破图/控制台报错（待执行）。

### 11.10 v3.10.1 预算校验与错误提示修复验收清单（D-24，2026-12-31 补丁）

- [x] 服务端严格整数校验：`update_policy` 对 `budgetK`（5–1000）、`maxAgents`（1–32）、`maxConcurrent`（1–8）执行 `strictInt()`；非法返回 `ok:false` 与精确提示（`预算上限需为 5–1000 的整数（单位 k token）。` / `最大子 Agent 需为 1–32 的整数。` / `最大并发需为 1–8 的整数。`）；`2000/0/150.5/''/100000/'abc'/4/1001/-5/true/null` 等被拒，`state`、`updatedAt`、磁盘与提示词不变（自动化 `BUDGET-04`）。
- [x] 不部分落库：同一请求多个字段时任一非法即整体失败（如 `budgetK:200,maxAgents:0` 返回最大子 Agent 错误；`maxConcurrent:9` 返回最大并发错误），不写内存/磁盘、不改变 `updatedAt`；合法整数或纯数字字符串（如 `"137"`）正常写入并同步提示词「预算参考 137k token」；边界 5/1000 合法（自动化 `BUDGET-04`）。
- [x] 客户端预校验：`budgetErrorOf(value)` 对空值/非整数/越界返回预算提示文案（5–1000 整数，单位 k token，含示例 `100 = 100k token = 100,000 token`）；`savePolicy()` 在任何 `api()` 前校验 `budgetK`，非法只 `setError`，0 次 POST、不关闭弹窗、不修改草稿；合法仍以 `Number(d.budgetK)` 发送（自动化 `BUDGET-05`）。
- [x] 输入提示与可访问性：预算输入 `type:"number"`、`min:5`、`max:1000`、`step:1`、`aria-label:"预算上限（单位 k token，范围 5–1000 的整数）"`；提示含「预算上限范围 5–1000，单位 k token（如 100 = 100k token = 100,000 token），须为整数，保存后立即生效。」（自动化 `BUDGET-05`）。
- [x] 弹窗内错误可见与保留：`.mtp-modal` 内（desc 之后）渲染 `.mt3-err.mtp-modal-err`（`role="alert"`）显示错误；非法输入 `2000/0/150.5/''/100000/5.5` 时错误文案在弹窗内包含「5–1000」「k token」，草稿保留、保存按钮保持可用；`openPolicy()` 清空旧错误；`load()` 轮询在 `policyOpenRef.current === true` 时不再 `setError('')`；合法 `137` 保存恰好 1 次 `update_policy`（`budgetK:137`、`maxAgents:8`、`maxConcurrent:4`、`methodologyPolicy:"smart"`、`bindPlaybookByDefault:false`、`baseUpdatedAt` 为最新基线），成功后关闭弹窗、服务端与磁盘回读 137、重开弹窗回读 137（自动化 `BUDGET-05`）。
- [x] 连续 409 最多重试一次并保留草稿：连续两次冲突只发送 2 次请求（第二次携带首次冲突响应最新 `updatedAt`），仍失败弹窗不关闭、弹窗内显示「配置已在别处更新」、草稿 `555` 保留、保存按钮 `disabled===false`；`nextConflictRetry` 重试一次后返回 `null`；再次点击保存自动重试成功落库 `555` 并关闭弹窗（自动化 `BUDGET-06`）。
- [x] 自动化回归 `npm test` 39/39 通过（`tests/regression.test.mjs` 22 条 = 原 19 + BUDGET-04~06；`tests/delegation-gate.test.mjs` 17 条；逐文件实跑均为 22/22 与 17/17，2026-12-31）；`node --check index.js`、`node --check client.js` 通过。
- [ ] 真实浏览器走查（D-24）：重载插件/刷新面板后打开「⚙ 模型与预算」，输入非法预算（如 2000）确认弹窗内出现错误且不保存、输入草稿保留；改为合法 137 保存后关闭并重开确认 137；模拟冲突确认错误可见且重试一次后保留草稿（待执行）。

### 11.11 v3.11.0「高效调度」验收清单（已提交 `424f7e7`，2026-12-31 隔离实跑主口径 66/66；历史 `36d8b15` 61/61、`4aff96b` 54/54）

> 【v3.11.0 历史基线；当前 v3.12.0 验收口径见 §11.12】本节对应提交 `424f7e7`（已推送 `origin/release/v3.7.0`）与 `测试用例.md` 第 14G 节；2026-12-31 在临时隔离目录运行 `424f7e7` 的 `npm test`：`node --test tests/regression.test.mjs tests/delegation-gate.test.mjs tests/finish-attribution.test.mjs tests/task-mirror.test.mjs` 为 **75 tests / 75 pass / 0 fail / 0 skipped**（主口径 **66** = regression 28 + delegation-gate 37 + finish-attribution 1；task-mirror 9 另计）；`constitution` 7/7、`constitution-ui` 8/8、`playbook-style` 3/3（总计 93/93）。新增覆盖 GATE-14/15 fixture 归属、SCHED-02、SESS-CONC-01/02/PANEL、UNOWNED-01、PROTOCOL-CONTRACT。历史 `36d8b15` 为 61/61；`4aff96b` 54/54，`cee5368` 50/50，`1ef14e7` 48/48。真实浏览器/真实会话端到端走查属探索项（R0），不计为自动化通过；`PROTO-15` 为可选原型手工走查，不纳入自动化计数。

- [x] IDLE-01（P0）：`report_agent` 接受并持久化 `status:"idle"`，不再静默归为 `running`；仅实际执行成员报 `running`；`running`/`idle` 往返、未知状态仍归 `running`；旧状态与未知状态行为兼容（`tests/delegation-gate.test.mjs`）。
- [x] PROMPT-02（P0）：提示段锚点升级为 `## 星阵 · 动态编队协议（v3.11 · 自动启用）`；固定 fixture 实测 **7729 字符**（`preview.promptText` 同为 7729 且全文相等），较干净 fixture 基线 9813 减少 2084 字符（**21.24%**），≤9000、降幅 ≥20% 与严格目标 ≤7850 均通过；逐条保留 14G.1 全部 17 项旧锚点并写入高效调度规则；实际运行态 `promptText` 随持久化 state（预算/自定义内容等）变化，本机当前 GUI state 只读观测约 8007 字符，非固定验收值（`tests/delegation-gate.test.mjs`）。
- [x] GATE-12（P1，含 P0 常量）：WorkBuddy 路由有效并发 = `min(policy.maxConcurrent, 2)`，其他路由 = `policy.maxConcurrent`（1–8，默认 4；不新增配置字段）；`delegation.scheduling` 暴露 `baseConcurrency` / `effectiveConcurrency` / `concurrencyLimit` / `activeCount` / `activeSubagents` / `activeTracking` 等；`subagent/start` / `subagent/end` 活动计数达上限拦截新 `subagent` 并返回 `MY_TEAMS_CONCURRENCY_LIMIT`；状态未知 fail-open（`tests/delegation-gate.test.mjs`）。
- [x] STAR-01（P0）：`starReportText` 成功响应不拼接完整 readiness `children` 或 `scheduling.cooldowns` JSON，保留紧凑摘要（委派就绪、429 冷却数、建议并发、当前运行/成员/任务计数）与必要信息；错误/冲突关键 message 与各动作语义不变（`tests/delegation-gate.test.mjs`）。
- [x] GATE-11（P1）：基于 DSH `session/event`（`turn/start`、`tool/call`、`turn/end`）由 `handleSessionEvent` 关联 turn 与 callId；上一 turn 的 `start_run` 不授权本 turn；本 turn 未就绪拦截 `subagent` 并返回 `MY_TEAMS_START_RUN_REQUIRED`；turn 结束清理；无法关联 fail-open（`tests/delegation-gate.test.mjs`）。
- [x] GATE-13（P1）：模型层 `agent/request-finish`（`handleAgentRequestFinish`）识别 `RATE_LIMIT` 或 HTTP 429；按 provider/model 路由 + 成员冷却 60 秒；冷却内 `send_message` 拒绝 `MY_TEAMS_RATE_LIMIT_COOLDOWN`（含剩余秒数）；新 `subagent` 放行并提示降低并发/调整档位；`ACCOUNT_QUOTA` / `QUOTA_EXCEEDED` 等额度类不记 60 秒冷却；`tools/result` 文本 429 仅兼容兜底；name 与 childId 正确配对（`tests/delegation-gate.test.mjs`）。
- [x] GATE-14（P1）：`CONTEXT_WINDOW_EXCEEDED` 标记 `contextExhausted`（TTL 30 分钟或 `finish_run` 清除）；后续 `send_message` 拒绝 `MY_TEAMS_CONTEXT_EXHAUSTED`，提示不重试同一 Agent、改派新 `subagent` 并压缩简报；新 `subagent` 放行（`tests/delegation-gate.test.mjs`）。
- [x] GATE-15（P1）：429 冷却与上下文超限互不覆盖，各自 TTL 独立；上下文拒绝优先；清理与未知/无法配对事件 fail-open；不破坏 GATE-06/07/09/10 既有行为（`tests/delegation-gate.test.mjs`）。
- [x] GATE-16（P1）：`pendingSlots` 约 2 分钟预约在 `subagent/start` 前占位，同批并行不能突破上限；stale TTL、`finish_run` 清理且不误伤仍在运行的 child；active 约 30 分钟 TTL + 宿主存活保护（`tests/delegation-gate.test.mjs`）。
- [x] GATE-17 / GATE-18 / GATE-19（P1）：`readinessRunForSession`、`recordDelegationStart`、`turnGate`、`pullLiveBoardTasks`、`sectionInterventionRun` 与失败 `runId` 严格按 sessionId 归属；`consumeSubagentSlot` 按 childSession 防抢预约；`finish_run` 只清本 run/session，空 session 不清理其他会话 pending/active；跨会话 readiness 与双会话任务板互不串台（`tests/delegation-gate.test.mjs`）。
- [x] PANEL-02（P1）：live 面板展示调度摘要 `建议并发 X/Y · 429 冷却 N 项 · 上下文超限 M 项`；成员卡显示 `idle` 空闲、running、429 冷却、上下文超限（不可复用）；历史成员不计本次；**零成员 running 且无 `scheduling`：不渲染调度摘要，主控灰标「待命」与「⚠ 本次运行尚未委派子 Agent（0 名）」告警并存**；无活动显示「待命」或「—」；旧 state 缺 `scheduling` 兼容不崩溃、无 `undefined`/`NaN`（`tests/regression.test.mjs`）。
- [x] 配置与兼容性：不新增 policy 字段；`budgetK`（5–1000 整数，默认 100）、`methodologyPolicy`（smart/free/bind，默认 smart，旧 `bindPlaybookByDefault` 兼容映射）、`maxAgents`（1–32，默认 8）、`maxConcurrent`（1–8，默认 4）、schema v6 均不变；旧版本断言已参数化：`PROMPT-01`、`GATE-08`、`ORCH-01`、`POLICY-01`、`POLICY-05` 从 `PROTOCOL_VERSION`/`PROMPT_TITLE_RE`/`LEGACY_PROTOCOL_VERSIONS` 派生，原行为断言保留；新增 `PROTOCOL-CONTRACT` 校验 `package.json` 次版本、导出常量、提示标题与旧版本互斥；`424f7e7` 自动化 **66/66**（regression 28 + delegation-gate 37 + finish-attribution 1，含 SCHED-02、SESS-CONC-01/02/PANEL、UNOWNED-01；已提交并推送）。
- [x] 文档与实现/测试状态一致：README、PRD v1.13（FR 当前实现列、§9.4、§10、D-03/D-17/D-20/D-25、§12.3、§12.4、本清单）、测试用例 14G 与 `prototype.html` 已同步为 v3.11.0 已实现实录；v1.12 规划记录作为历史保留。

### 11.12 v3.12.0「超时策略」验收清单（已实现；`npm test` 全量 118/118 通过）

> 本节对应 v3.12.0 已实现状态与 `测试用例.md` 第 14I 节；`- [x]` 表示原型或插件侧对应条款已通过自动化验收。TO-00 为唯一原型 `prototype.html` 无头 Chrome 回归，TO-01~TO-09、规则弹窗配置编辑与联动口径已由 `tests/timeout-strategy.test.mjs` 18 条自动化覆盖并全部通过；`npm test` 全量 **118/118**（100 = regression 28 + delegation-gate 37 + finish-attribution 1 + task-mirror 9 + reuse 7 + timeout-strategy 18；另 constitution 7、constitution-ui 8、playbook-style 3；原 115 条基线零回归 + 新增 3 条联动用例 `TO-LINK-01`/`02`/`03`，历史新增 4 条 `TO-UI-CONFIG-01`/`02`/`03`（合法 payload、12 组非法值零请求、恢复默认与新计时语义）3 条 + `REUSE-READABLE` 1 条）；历史审查阻塞项跨会话成员缓存污染已修复并由 `REUSE-SCOPE`/`REUSE-NO-EXEC` 覆盖，`TO-UI` 补强 Esc 关闭抽屉与已处置队列文案一致断言；只读代码审查 `scope=uncommitted` 0 blocker / 0 high，审查器提示 diff 截断由 118/118 测试补足）。原型 6 个客户端演示场景未移植插件（优先真实状态），375px/1440px 真实浏览器走查与对比度/点击区验收 TO-M01 待手工执行；超时数值 UI 编辑、运行中修改作用于新计时与 429 冷却/上下文超限联动均已定稿（§12.5.13 3 项口径已全部定稿，无未决策略项）。

- [x] TO-00（原型，P0）：唯一原型 `prototype.html` 0 pageerror / 0 console error / 0 资源加载失败；原有 6 视图、模型与预算弹窗、协作协议弹窗、用户插话、演示播放/暂停/重置、6 个超时场景、队列 5 动作、抽屉 7 动作、停止→模拟宿主确认链路全部回归通过；375×812 与 1440×900 无横向滚动与重叠。插件面板核心 UI 契约另由 `TO-UI` 自动化验证，6 个客户端演示场景未移植插件（优先真实状态）。
- [x] TO-01（插件，P0）：默认超时 15 分钟、已用 80%（剩余 3 分钟）进入「即将超时」并提示主 Agent；超时后 2 分钟未处置自动升级且仅升级一次；倒计时逐秒更新；参数可由规则弹窗 UI 或后端 `timeout_config` 配置且默认值与原型一致（UI 编辑已开放：1–120 整数分钟 / 50–95 百分比整数 / 1–30 整数分钟 + 保存/恢复默认，非法就地提示且零请求，成功后规则说明与当前配置文案同步，运行中修改仅作用于新计时）；自动化 `TO-01/03/12/15`、`TO-CONFIG`、`TO-UI-CONFIG-01~03`（`tests/timeout-strategy.test.mjs`）。
- [x] TO-02（插件，P0）：自然倒计时跨越 warning→overdue 时初始化 `overdueSince` 与 `deadlineAt`，队列显示真实超时时长与距自动升级倒计时；到点写「自动升级」日志；不得因告警去重标记导致窗口/升级失效；自动化 `TO-02/16/17/18`（`tests/timeout-strategy.test.mjs`）。
- [x] TO-03（插件，P0）：已用百分比随倒计时递增，初始「已用 0% · 阈值 80%」、剩余 20% 时「已用 80%」；自动化 `TO-01/03/12/15`（`tests/timeout-strategy.test.mjs`）。
- [x] TO-04（插件，P0）：「待主 Agent 处置」队列列出超时成员、超时时长、建议动作、后端能力、距自动升级倒计时；延长 / 催促 / 改派 / 拆分重试 / 请求停止后条目移出并写「来源：主 Agent」日志；催促后卡片显示「已处置 · 不再自动升级」而非「等待自动升级」；自动化 `TO-04/21-26`（`tests/timeout-strategy.test.mjs`）。
- [x] TO-05（插件，P0）：用户「干预」抽屉 7 动作齐全（+5 分钟、自定义 1–120 整数、催促主 Agent、改派、拆分重试、请求停止、取消超时监控）；非法自定义分钟拒绝并提示；写「来源：用户」日志并注入 `pendingInterventions` 供主 Agent 下一次模型请求读取；用户优先级为事件级，成员恢复计时并再次自然超时仍进入队列；自动化 `TO-05/27-31/35`、`TO-UI`（`tests/timeout-strategy.test.mjs`）。
- [x] TO-06（插件，P0）：停止请求与宿主确认分离——发出后「请求停止中 / 已发送停止请求，等待宿主确认」，宿主确认后才进入确认态；宿主确认仅由真实 `subagent/end` 事件或测试导出 `timeoutConfirmHost` 置 `confirmed`，HTTP 与 `star_report` 均不提供 `confirm-host`；本地 spawn 阶段「已停止」、详情「宿主已确认进程停止」；Codex / Claude Code 及未知后端（保守按 `external`）阶段「停止请求已处理」、详情「宿主确认停止请求已处理（未确认进程终止）」、时间位「未确认进程终止」；外部后端卡片/详情/日志不出现「已确认进程停止」；自动化 `TO-06/36-41`（`tests/timeout-strategy.test.mjs`）。
- [x] TO-07（插件，P1）：成员条、卡片、待处置队列、汇总计数与 tooltip 状态一致；取消监控后「受监控 N」按实际活跃受监控数更新；关闭抽屉（含 Esc）清 `drawerId` 与自定义分钟输入，避免跨成员残留；`TO-UI` 补强 Esc 关闭抽屉与队列「已处置 · 不再自动升级」文案一致断言（`client.js` Esc 依赖同步修复）；自动化 `TO-07/43/44/TO-CONFIG` 与 `TO-UI`（`tests/timeout-strategy.test.mjs`）。
- [x] TO-08（插件，P1）：旧 state 缺超时字段兼容回退、重启恢复后计时/升级状态不重复告警、不重复升级；不因缺少宿主事件误把请求中止说成已停止；自动化 `TO-08/45/46`（`tests/timeout-strategy.test.mjs`）。
- [x] TO-09（插件与测试约束，P0）：`SUBAGENT_ACTIVE_TTL_MS` 30 分钟 + `STALE_GRACE` 60 秒清理仅清记录不终止进程、`report_agent(status:"stopped")` 仅记录状态；无 `dsh-tool-subagent-control` 不承诺强制终止外部后端；静态 `sectionText()` 仅标题 v3.11→v3.12（+1 字符），超时提示/用户干预仅动态注入 `pendingInterventions`；PROMPT-02 固定 fixture 7900–8100 / 硬目标 8144（`floor(9813×0.83)`）/ 实测 8022 字符 / 87 行（7900–8100 区间内，较此前 7997 +25 字符），17 条旧锚点全保留，`PROTOCOL_VERSION '3.12'`（基线说明见 §12.5.11）；自动化 `TO-09/47-49`、`PROMPT-02`、`PROTOCOL-CONTRACT`。
- [x] TO-LINK（插件，P0，FR-18-11）：429 冷却（60 秒）与超时监控叠加不互斥——冷却期间按真实时间继续计时、写日志与去重标记，暂缓超时告警/升级类 `pendingInterventions` 注入（用户手工 `intervene` 不受抑制），冷却结束后一次性送达暂缓提示、不重复不丢失，UI 提示「429 冷却中 · 计时继续，提示冷却后送达」；`contextExhausted`（30 分钟 TTL）与超时监控互斥由超限接管——阶段「上下文超限 · 监控已暂停」、冻结倒计时、移出 `summary.monitored` 与待处置队列、阻止自动升级并持久化 `monitorPaused`/`contextExhausted`/`pauseReason`/`deferredInterventions`，TTL 到期不自动解除暂停，用户改派/延长/恢复计时等显式动作清除暂停与匹配超限记录并以恢复时刻重置 `startedAt` 与旧窗口字段重新起算；中英文 7 个联动 locale 键与原型规则弹窗第 7 条联动口径（内存态演示）对齐；自动化 `TO-LINK-01/02/03`（`tests/timeout-strategy.test.mjs`）。

### 11.13 全局视图「星阵面向所有工作区的对话」验收清单（v1.24 增量，已实现并通过自动化 main `cb8ecb3`）

> 本节对应 2027-01-02 全局视图增量，用例编号与 `测试用例.md` 第 14J 节（GV-01~GV-13、GV-M01）一致。后端 `tests/global-view.test.mjs`（GLOBAL-01~05）与前端 `tests/global-view-ui.test.mjs`（GV-01~06，文件名内编号与 14J 编号粒度不同，映射以 14J 为准）已随 PR #3/#4/#5 合入 main（`cb8ecb3`，2027-01-02）。**main 上 12 个测试文件逐文件实跑 135/135 通过、0 失败（118 基线零回归 + global-view 5 + global-view-ui 6 + session-scope 6），GV-01~GV-13 全部勾选为已通过；真实浏览器/真实多工作区会话走查（GV-M01）仍为待执行项，不夸大。**

- [x] GV-01（P0，后端契约）：`stateView()` / `GET /state` 返回 `globalView`，汇总所有 `status==='running'` 的 run（跨所有工作区、不受 sessionId 投影裁剪），含 `runs`/`tasks`/`agents`/`logs`/`workspaces`/`counts`（`counts` 含 `runs`/`tasks`/`agents`/`runningAgents`/`workspaces`，`runningAgents` 只计 `status==='running'` 的子 Agent）；`tasks`/`agents`/`logs` 每条附 `runId`/`sessionId`/`goal`/`workspaceId`/`workspaceName`；`runs[].logs` 每运行最近 20 条、`logs` 跨运行最多 80 条；已结束/已停止 run 不进入 `globalView`（`tests/global-view.test.mjs` GLOBAL-01，已通过）。
- [x] GV-02（P0，后端契约）：会话投影不回归——`currentRunId`、`roster`、`runBelongsToSession`、`selectViewRun`、`sessionScopedTeamView` 等按会话隔离语义保持不变；`globalView` 与 `currentRunId`/`roster` 并存且不被裁剪（`tests/global-view.test.mjs` GLOBAL-02 + 既有 `tests/session-scope.test.mjs` / `regression` / `delegation-gate` 相关断言，已通过）。
- [x] GV-03（P0，后端契约）：空态与旧 state 兼容——`globalViewOf` 对缺失字段安全回退空数组/0 计数、纯函数不修改原数组；run 的 `workspaceId`/`workspaceName` 由 `normalizeRun` 保留并在缺失时回退 `'default'`/`'默认工作区'`（各 ≤120）；`start_run` 按「显式字段 > `workspaceHint` > 宿主上下文 > 默认值」采集，仅有名称时生成 `ws-<slug>`（`tests/global-view.test.mjs` GLOBAL-03/05，已通过）。
- [x] GV-04（P0，接口）：`GET /plugins/my-teams/state`（带/不带 `sessionId`）与 POST 响应均返回全量 `globalView`，与 `view()` 一致（`tests/global-view.test.mjs` GLOBAL-04，已通过）。
- [x] GV-05（P0，前端）：面板「实时编队」为全局视图唯一模式，默认跨所有工作区展示全部运行中对话卡片（主代理名称/模型/状态、所属工作区、任务进度、子 Agent 名称/角色/状态/模型/当前任务、最近日志）；无「单对话视图」切换；顶部 6 个功能 tab 与方法论库/宪法编辑等既有交互保留（`tests/global-view-ui.test.mjs` GV-01/GV-02，已通过）。
- [x] GV-06（P0，前端）：工作区筛选（全部工作区 + 各工作区运行中对话数）、对话筛选（全部对话 + 当前工作区范围运行中对话）、计数摘要；切换工作区时对话筛选重置「全部」；筛选值失效自动回退「全部」；筛选联动对话卡片、任务板与决策日志（`tests/global-view-ui.test.mjs` GV-02，已通过）。
- [x] GV-07（P0，前端）：点击卡片或「聚焦此对话」进入聚焦详情（主代理/任务/子 Agent/最近日志）；「查看工作区内全部对话」清除对话筛选、保留工作区筛选；「查看全部工作区」清除工作区与对话筛选并恢复全量（`tests/global-view-ui.test.mjs` GV-03，已通过）。
- [x] GV-08（P0，前端）：任务板 6 列「所属对话 | 任务 | 状态 | 负责人 | 使用模型 | 依赖 / 写范围」，汇总当前筛选范围内所有运行中对话任务，「所属对话」显示工作区短名 + 对话目标（截断）+ 会话短 id；无任务显示「暂无任务。当前筛选条件下没有共享任务。」（`tests/global-view-ui.test.mjs` GV-04，已通过）。
- [x] GV-09（P0，前端）：右侧决策日志汇总当前筛选范围内运行中对话日志，每条带单行工作区/对话标签（工作区短名 + 对话目标），空态提示「暂无决策日志。当前筛选条件下没有运行中对话的决策日志。」（`tests/global-view-ui.test.mjs` GV-04，已通过）。
- [x] GV-10（P0，前端兼容）：`globalView` 缺失时回退既有 `currentRunId`/`active` 视图、不崩溃、不显示全局条与全局卡片、无 `undefined`/`NaN`；`globalView.runs` 为空时显示「暂无运行中的对话任务。」（`tests/global-view-ui.test.mjs` GV-04/GV-05；注：14J 原文写「安全空态」，实际实现为兼容回退既有视图，以源码为准，已通过）。
- [x] GV-11（P0，前端）：无单对话视图切换控件（`tests/global-view-ui.test.mjs` GV-01，已通过）。
- [x] GV-12（P0，回归）：既有会话隔离与任务板用例不回归；不新增/不修改 HTTP action 与 `star_report` 动作（仍 16 个）；schema v6、`package.json` 3.12.0、`PROTOCOL_VERSION '3.12'` 不变（既有 118 条自动化 + 新增用例，已通过）。
- [x] GV-13（P0，前端）：全局视图自动化全程 0 console error / 0 page error / 0 未捕获异常；对话标题、工作区、日志、任务内容均按纯文本渲染（`tests/global-view-ui.test.mjs` GV-06，已通过）。
- [ ] GV-M01（P0，手工，待执行）：真实 DSH 打开 ≥2 个工作区并各有运行中对话，走查卡片、工作区/对话筛选、聚焦、两种重置、任务板「所属对话」列、日志标签与刷新后工作区归属保留；备份/恢复 `~/.dsh/my-teams.json`，不夸大为已通过。
## 12. 已修复缺陷、实现边界与风险

### 12.1 已修复缺陷（v3.5.0）

| 编号 | 原级别 | 原问题 | 修复方案 | 回归验证 |
| --- | --- | --- | --- | --- |
| D-01 | P1 | 显式指定 `playbookId` 启动运行时 `confidence` 为 `null`，默认决策文案拼出「置信度 null」 | `normalizeRun` 记录 `playbookSource`（`user`/`matched`）；`start_run` 区分显式指定与自动匹配，仅数值置信度才输出置信度，显式指定写「用户指定方法论「名称」，按角色卡动态编队」 | `tests/regression.test.mjs`「D-01 显式指定方法论」通过；`NEW-03`/`RUN-10` 转通过 |
| D-02 | P0（能力差距） | 真实运行中 `intervene` 仅追加用户日志，提示语「将在下一轮注入主 Agent 上下文」并未实现；面板干预不改变真实运行 | 新增 `pendingInterventions` 队列（最多 20 条）；`intervene` 入队并返回 id；`sectionText()` 动态注入「待处理的用户干预（最高优先级，必须执行）」与「运行中动态调整」；新增只读 `pending_interventions` 与 `ack_intervention`；`finish_run` 清理队列；协议要求主 Agent 在关键节点轮询并同步成员/任务 | `tests/regression.test.mjs`「D-02 干预队列」通过（入队/提示词/查询/确认/清理）；`LIVE-14`/`RUN-06` 插件侧转通过；真实对话中的编队变化依赖主 Agent 遵循程度，端到端待复核（见 D-16） |
| D-06 | P1 | 方法论库「选用此方法论」按钮只设置 `chosenPb` 并切到实时编队，不打开新建弹窗；实时编队也没有目标输入框，`startRun` 函数未被调用 | 「选用此方法论」改为调用 `openNewTeam(currentPb.id)`，打开新建团队弹窗并预选当前方法论，填写目标后启动 | `tests/regression.test.mjs`「D-06 选用方法论」源码契约通过（含 `openNewTeam` 写入 `newPb`、下拉 `value: newPb` 与选项列表）；真实界面走查 `PB-13` 待执行 |

### 12.1.1 v3.10.0 预算保存修复（2026-12-31 补丁）

| 编号 | 原级别 | 原问题 | 修复方案 | 回归验证 |
| --- | --- | --- | --- | --- |
| D-22 | P0（用户反馈：预算上限改不了） | `client.js` 的 `api()` 在 `update_policy` 返回 `ok:false`（含 409 冲突）时仍执行 `setData(res.state)` 并无条件 `setPolicy(res.state.policy)`，用服务端旧策略覆盖正在编辑的草稿，预算输入跳回 100；保存请求附带的是上次轮询快照的 `baseUpdatedAt`，运行中有 `star_report`/轮询更新状态时容易命中乐观并发冲突（`index.js` 返回「配置已在别处更新，请刷新后再操作」）随后草稿被覆盖；保存按钮 `disabled: busy || loading || blocking` 也可能被 `/models` 加载或失败阻塞 | `api()` 增加 `{ preserveDraft: true, retryConflict: true }` 选项（仅 `update_policy` 保存使用）：`shouldApplyState(action,res,opts)` 仅在 `res.ok===true` 时应用状态/刷新草稿（其它 action 保持原行为）；`nextConflictRetry()` 仅对 `update_policy` 的 `conflict:true` 且尚未重试过返回冲突响应最新 `state.updatedAt`，自动重试一次并保留全部草稿，仍失败只提示不清空输入；保存按钮 `disabled` 改为 `busy || blocking`，`/models` 加载/失败不阻塞预算与护栏保存，已启用模型选择时仍校验白名单 | `tests/regression.test.mjs` 的 `BUDGET-01~03` 通过（预算 100→250 保存并回读/提示词同步；过期 `baseUpdatedAt` 冲突后用最新 `updatedAt` 重试成功并保留草稿；客户端冲突仅自动重试一次、失败响应不覆盖草稿、`/models` 不阻塞保存/源码锚点）；两文件 35/35 通过；真实浏览器走查见 11.8 待执行；后续 D-24 在此基础上补齐服务端严格校验、客户端预校验、弹窗内错误区与轮询保留错误（见 12.1.3） |

### 12.1.2 v3.10.0 左侧菜单图标修复（D-23，2026-12-31 补丁）

| 编号 | 原级别 | 原问题 | 修复方案 | 回归验证 |
| --- | --- | --- | --- | --- |
| D-23 | P1（用户反馈：星阵左侧菜单图标仍是旧双人剪影） | 仓库 `icon.svg` 已替换为新星阵徽章，但左侧菜单图标不变：`client.js` 的 `ICON_SVG` 硬编码旧双人剪影（`viewBox="0 0 24 24"`、`stroke="#60708f"`，双人 `<circle cx="9" cy="7" r="4"/>` 与 `M16 21v-2…` 等路径），`Icon` 组件通过 `ICON_URI = 'data:image/svg+xml,' + encodeURIComponent(ICON_SVG)` 渲染，`sidebar.panellist` 注册（id `my-teams`、order 6）使用的正是 `Icon`；因此只替换 `icon.svg` 不会改变侧栏图标 | `client.js` 的 `ICON_SVG` 替换为与 `icon.svg` 同源的星阵徽章内联 SVG（viewBox 0 0 64 64；渐变圆角底 + 发光层 + 内描边 + 白色四芒主星 + -32° 椭圆轨道 + 两颗卫星星点；仅渐变 id 加 `xz-icon-` 前缀，移除 `title`/`role`/`aria-label`/`width`/`height`，装饰性由 `Icon` 的 `alt=""`、`aria-hidden="true"` 承担）。`Icon` 组件默认 18px 与 `sidebar.panellist` 注册保持不变，`icon.svg` 不改为空 | 自动化 `ICON-01`（`tests/regression.test.mjs`）：`ICON_SVG` 与 `icon.svg` 核心图形逐字符一致、不含旧剪影特征、渐变 id 唯一且引用可解析、`Icon` 仍以 `ICON_URI` 渲染 `img`（默认 18px、`alt=""`、`aria-hidden="true"`）、注册仍传 `Icon`；两文件 36/36 通过（2026-12-31 实跑）；实现侧另以 Chrome headless 用真实 `ICON_URI` data URI 在 18px/36px 下渲染（4x 截图）确认渐变底、四芒主星、轨道与两颗星点在暗底/白底均清晰可辨；真实界面刷新/重载走查 `ICON-M01` 待执行（实现落盘后需重载插件/刷新页面方生效） |

### 12.1.3 v3.10.1 预算校验与错误提示修复（D-24，2026-12-31 补丁）

| 编号 | 原级别 | 原问题 | 修复方案 | 回归验证 |
| --- | --- | --- | --- | --- |
| D-24 | P0（用户反馈：预算上限保存不生效/无提示） | ① 服务端 `update_policy` 对越界/非法数值此前静默保留旧值（如 `budgetK:2000` 返回成功但值不变），用户看不到失败原因；② 客户端无保存前预校验，非法值仍发 POST；③ 错误只在主面板展示，弹窗 `.mtp-modal` 内不可见；④ `load()` 每 2.5 秒轮询 `setError('')` 会清掉错误；⑤ 409 自动重试仍失败后缺少弹窗内可见反馈，用户误以为保存无反应（D-22 已修草稿不被覆盖） | `index.js` 新增 `strictInt(value,min,max)`：Number 须为整数且在范围，字符串仅接受 `/^\s*\d+\s*$/`（纯数字，可带首尾空白）；`update_policy` 在 `commit()` 前对传入的 `budgetK`（5–1000）、`maxAgents`（1–32）、`maxConcurrent`（1–8）逐项校验，任一非法立即 `fail()` 具体提示，不 commit、不写盘、`state`/`updatedAt` 不变、不部分落库；合法写入并同步提示词。`client.js` 新增 `budgetErrorOf(value)`（5–1000 整数，单位 k token，空值/非整数/越界返回含示例的文案）；`savePolicy()` 在 `api()` 前预校验，非法只 `setError`，不发 POST、不关弹窗、不改草稿，合法仍发送 `Number(d.budgetK)`；预算输入增加 `step:1`、`aria-label` 与明确范围/单位提示；弹窗内 desc 后新增 `.mt3-err.mtp-modal-err`（`role="alert"`）；`openPolicy()` 清空旧错误，轮询在弹窗打开期间不 `setError('')`；`api()` 保留 `shouldApplyState`/`nextConflictRetry`，409 最多自动重试 1 次、仅 `res.ok` 才 `closePolicy()` | `tests/regression.test.mjs` 新增 `BUDGET-04~06`：服务端非法输入逐项失败且状态/updatedAt/磁盘不变、混合非法不部分落库、合法 137 写内存与磁盘、提示词「预算参考 137k token」、边界 5/1000；轻量 React Hook 宿主 `createPanelHarness` 驱动真实 `client.js` Panel：非法输入 0 POST、弹窗不关、弹窗内 `.mt3-err` 含「5–1000」「k token」、草稿保留、按钮可用，合法 137 恰好 1 次 `update_policy` 并关闭/回读，连续两次 409 仅 2 次请求、弹窗内错误、草稿 555 保留、再次保存成功；`npm test` 39/39（regression 22 + delegation-gate 17，2026-12-31 实跑）；真实浏览器走查待执行 |


### 12.2 实现边界与差距（非缺陷，但需明确告知）

| 编号 | 描述 | 影响 / 现状 |
| --- | --- | --- |
| D-03 | 预算与配额护栏的剩余边界：v3.11.0 起 `maxConcurrent` 已作为运行时并发上限生效（WorkBuddy 路由有效并发 `min(maxConcurrent, 2)`、其他路由 `maxConcurrent`，见 FR-01-13），`maxAgents` 仍仅硬限制已上报成员的新建、不拦截主 Agent 直接用原生工具创建更多子 Agent；`budgetK` 与 `modelTiers` 仍主要写入提示词与界面展示，插件不做预算强制 | 调用并发受运行时门禁限制，状态未知时 fail-open；预算消耗为上报 token 的估算百分比；档位偏好、模型范围与预算护栏的运行时执行仍由主 Agent 负责，插件不代理模型调用（见 D-18）；运行时门禁仅限制根 Agent 的具体执行类工具，不保证模型一定按上限/策略执行 |
| D-04 | 「存活子 Agent」指标统计全部已登记成员（含 done/stopped），不是仅活跃成员 | 指标名称与口径存在歧义，可在文案或计算上调整 |
| D-05 | 原型中的任务状态筛选、关键词搜索、两套演示脚本、历史示例数据、沉淀模板动作在插件中未实现 | 插件任务板为只读全量表格；实时编队仅一套演示脚本；历史仅真实运行 |
| D-07 | 可同时存在多条 `running` 运行（`start_run` 不结束旧运行）；缺省 `runId` 的 `report_agent` / `sync_tasks` / `log_decision` / `finish_run` 均作用于第一条 `running` 运行 | 并发多运行时上报可能写入较早运行；面板也只显示第一条 running（或首条历史） |
| D-08 | 面板「启动编队」只登记运行，不发送对话消息、不直接派发子 Agent；实际编队依赖主 Agent 在对话中执行并上报 | 用户需在对话中同时向主 Agent 下达目标；面板定位为观测与配置台 |
| D-09 | 自定义方法论 UI 只能创建无角色方法论，不支持编辑角色/原则或修改已有方法论（API 可保存完整 roles 并覆盖同 id） | 自定义方法论能力以 API 为主 |
| D-10 | `delete_playbook` 对内置 id 返回成功但无变化；`create_team` 未像 `update_team` 那样经 `validateRoster` 校验，成员重复名会被归一化静默丢弃 | API 行为不一致，调用方需知悉 |
| D-11 | 状态文件损坏时 `load()` 回退内存 seed，但不会立即覆盖损坏文件，直到下一次 `commit` 才写回 | 损坏文件在下一次写操作前仍留在磁盘；`storage` 初始为 ok |
| D-12 | 面板 `en` 仅覆盖少量导航键，主体为中文；删除自定义项无二次确认 | 非功能与代码整洁度待优化（v3.7.0 已删除未挂载的 `renderSettings()` 遗留函数） |
| D-13 | `report_agent` 的 `tokens` 为自由文本，面板按 `k/m/纯数字` 粗解析，非标准格式（如 `3,200 tokens`、`2m 05s`）可能解析为 0 或误计；`agentTime` 实际读取 `time` 或 `updatedAt`，而服务端仅写 `updatedAt` 为 `HH:MM:SS`，因此耗时通常显示 `—`；`report_agent` 不保存 `tier`，无法通过上报显式指定档位 | 统计仅供估算，不是精确计费数据；档位只能由 effort/model 推断 |
| D-14 | `role_card` 显式 `standardIds` 时仍会附加 `goal` 自动匹配命中的标准；无法仅用指定标准 | 可能引入用户未预期的标准条目，调用方可省略 `goal` 规避 |
| D-15 | 原型中的「恢复默认」会重置整个状态（含标准/方法论/运行），面板确认文案已说明 | 数据丢失风险，测试与使用前应备份 `~/.dsh/my-teams.json` |
| D-16 | 真实干预链路仍依赖主 Agent 遵循协议：插件已把干预注入系统提示段并提供轮询/确认动作，但 DSH 宿主是否在运行中的下一次模型请求重新生成动态提示段、以及主 Agent 是否按协议轮询并真正调整成员/任务，未做端到端强验证 | 若主 Agent 未轮询，干预可能延迟到下一轮用户消息才生效；面板显示「待处理」不等于已改变编队。后续可考虑宿主侧主动唤醒/推送机制 |
| D-17 | DSH 原生任务管理会保留会话中历史「可续接」子 Agent 并把它们与本次成员一起列为空闲；星阵 v3.6 在系统提示段增加强制并行委派、历史成员隔离与状态如实上报约束；v3.8.0 起增加运行时委派硬门禁（`tools/pre-execute` 拒绝根 Agent 的写文件/编辑、shell/命令、终端/桌面、联网搜索/抓取、代码执行、代码审查执行、定时任务写入等具体执行类工具，`tools.guard` 单调兜底）。但门禁只覆盖已列出的工具名/模式：未知工具默认放行，`mcp__*` 写操作未覆盖（可按需在 `DENIED_TOOL_PATTERNS` 补充）；`exec.agent` 缺失、`subagents` 服务缺失或 `rootOf` 抛错时放行；子 Agent 的具体执行工具不受限（但子 Agent 不能调用 `star_report`）；不拦截宿主展示，也不保证模型每次遵守或把任务委派完整。第二轮加固补充拒绝 `plugin_manager`、`enter_worktree`、`exit_worktree`、`job_kill`（插件管理、worktree 切换、终止后台任务属具体执行或副作用）；新增放行只读检查工具 `ops_discover_tools`、`job_output`、`job_list`、`terminal_read`、`terminal_list`、`user_terminal_read`、`user_terminal_list`、`windows_mcp_doctor`（只读诊断，不安装/不修复），`terminal_open` / `terminal_send` / `terminal_close` / `terminal_signal` 仍拒绝；`star_report` 工具入口仅根 Agent 可调用，`log_decision` 强制 `kind:'system'`（主 Agent 不能伪造用户日志）；`mcp__*` 写操作仍未覆盖，未知工具默认放行 | v3.8.0 起主 Agent 调用 `write` / `edit` / `ops_bash` / `web_search` / `codex_review_start` 等会被直接拒绝并返回委派提示（`MY_TEAMS_ROOT_DELEGATION_REQUIRED`），需重载/重启插件后生效；主 Agent 仍可只读检查结果并使用调度/验收工具，纯文本问答不受影响。已创建多个子 Agent 但只有主 Agent 干活的现象可能由两类原因叠加：本轮开始时协议/门禁尚未加载，或主 Agent 未按协议并行派发。遇到时先确认插件已重载、工具名是否在拒绝清单内，再在对话中明确要求主 Agent 立即并行派发独立子任务，或开启新一轮让最新协议生效；协议提示头版本锚点为 `v3.11`（v3.10.0 时为 `v3.10`，v3.9.0 时为 `v3.9`）。v3.9.0 追加：委派就绪门禁只信任当前 root + session（及可用 turn）的 `start_run`，且只清理对应运行；但 `exec` 无法取到 turn 标识时退化为 root+session 级；就绪 TTL 30 分钟，长运行需重新 `start_run`（或新一轮）；`subagent` 之外的调度工具（`send_message` 等）仅在 429 冷却时被拦；`finish_run` 0 成员保护只在 `star_report` 入口生效，HTTP/面板仍可中止空运行；v3.11.0 起委派就绪增加 turn 级事件约束（`session/event`），运行时并发/模型层 429/上下文超限以事件驱动为主，事件或关联缺失时 fail-open（见 D-20、FR-01-13） |
| D-20 | 运行时调度与门禁的剩余边界：v3.11.0 起以事件驱动为主（`session/event` 的 turn 级委派就绪、`subagent/start` / `subagent/end` 并发计数、`agent/request-finish` 的模型层 429 与 `CONTEXT_WINDOW_EXCEEDED`），`tools/result` 文本 429 仅兼容兜底；并发计数、冷却与 `contextExhausted` 只保存在插件进程内存，重启即清空；模型层事件缺失、字段不完整或 root/session/turn/callId 无法关联时 fail-open；不拦截已有子 Agent 内部的模型请求/重试，长任务无法中途取消 | 若宿主未发出对应事件或字段不匹配，门禁/冷却不会生效；`send_message` 的冷却或上下文拒绝依赖事件被正确记录；新 `subagent` 在 429 冷却时仍放行，只提示降并发/调档；WorkBuddy 有效并发 `min(maxConcurrent, 2)` 可能改变既有配额语义；核心规避仍依赖主 Agent 遵循协议，真实会话端到端走查（GATE-M01、GATE-M03、R0）不计为自动化通过 |
| D-18 | v3.7.0 模型策略在插件中仅部分落地：已实现真实模型目录读取、三档下拉、Host 白名单校验、预算可编辑与提示词按 Host 状态生成；角色/成员偏好、模型范围、预算护栏、快捷档位干预与 `update_policy` 扩展字段仍只在 `prototype.html` 原型实现并验证 | 文档中的 FR-07-08~11、FR-08-15~16 仍属规划，不代表 v3.7.0 插件已具备；真实运行中调整档位需主 Agent 轮询并执行（同 D-16）；Host 未启用子 Agent 模型选择时（当前桌面环境实测 `selection.enabled=false`，283 条目录路由全部 `available:false`）档位只作为偏好保存，不传给子 Agent；原型 `ROUTE_CATALOG` 为模拟数据，插件已改为实时读取实际目录 |
| D-19 | `star_report` 仅开放 16 个协议所需动作，未开放 `intervene`（仅用户面板）、`update_policy`、方法论/标准/名册管理（`save_playbook` / `delete_playbook` / `add_standard` / `reject_standard` / `delete_standard` / `create_team` / `update_team` / `delete_team` / `activate` / `deactivate` / `set_mode`）与 `import` / `reset`；返回为紧凑文本，不回传完整 `state` / `promptText`；仅根 Agent 可调用（子 Agent、无 `agent`、缺 `exec` 返回固定失败文本且状态不变）；`log_decision` 强制 `kind:'system'`，主 Agent 不能伪造用户日志 | 这些动作仍通过 HTTP 路由由面板、`client.js` 或（经主 Agent 委派的）子 Agent 调用；主 Agent 需要完整状态时可使用 `list` / `preview` / `v3` 动作或只读 `GET /plugins/my-teams/state`（由子 Agent 执行）。主 Agent 若调用未开放动作会收到失败提示与可用动作列表；子 Agent 应把结果以普通回复回报给父 Agent，而不是自行调用 `star_report` 修改运行状态 |

| D-21 | v3.10.0 智能模式策略的「智能选择」只通过提示段引导主 Agent（依据任务目标、复杂度、跨角色协作需要先 `match_playbook` / `match_standard`），插件在 `start_run` 侧按策略自动匹配/回退/拒绝，但不会校验主 Agent 是否真的按所选方法论执行，也无法强制其「不牵强套用、不要求用户选择」；`free` 下主 Agent 仍可自行调用 `match_playbook` 参考；`smart` 自动匹配未命中时静默回退自由编队，用户可能不知道未绑定方法论；`bind` 拒绝提示依赖 `exec` 调用方能拿到错误回执（HTTP/`star_report` 均返回 `ok:false`）；`bind` 拒绝文案沿用了旧称「在『策略设置』中调整默认方法论策略」，而面板实际入口为「⚙ 模型与预算」弹窗（无「策略设置」标签），属文案不一致，待实现侧统一 | 真实会话中主 Agent 的行为质量需人工走查（`POLICY-M01`）；若希望强制提示未命中，可在面板或 `state.runs[].playbookSource` 查看；策略修改仍走 HTTP/面板，`star_report` 未开放 `update_policy` |
| D-25 | **v3.11.0「高效调度」台账（2026-12-31 已提交 `424f7e7`，已推送 `origin/release/v3.7.0`）**：v1.12 时点为规划目标；`424f7e7` 实现会话严格归属、并发预约与清理、进程级并发/冷却共享、无归属记录保守处理、PROMPT-02 固定 fixture 与 PROTOCOL-CONTRACT；**自动化 66/66 = regression 28 + delegation-gate 37 + finish-attribution 1**（隔离实跑主口径 66 pass / 0 fail）；历史 `36d8b15` 61/61、`4aff96b` 54/54、`cee5368` 50/50、`1ef14e7` 48/48 保留。PRD v1.19 与测试用例 14G 已同步为已提交实录；`PROTO-15` 为可选原型手工走查，不纳入自动化计数 |
| D-26 | **v3.12.0「超时策略」实现边界与事实台账（2027-01-01 已实现；package 3.12.0 / `PROTOCOL_VERSION '3.12'`）**：①【事实】`TO_RULES` 默认 15 分钟 / 80% / 2 分钟 / 1000ms，后端 `timeout_config` 可配默认超时 1–120 分钟、预警比例 0.1–0.99、处置窗口 1–60 分钟；**UI 编辑已开放**：`client.js` 与 `prototype.html` 规则弹窗提供 `timeoutMinutes` 1–120 整数分钟（默认 15）、`warningRatio` 50–95 百分比整数（默认 80，对应 0.80）、`disposeMinutes` 1–30 整数分钟（默认 2）三个可编辑输入与「保存」「恢复默认」，非法输入就地提示且不发请求，保存经 `timeout_config` 通道并同步规则说明与当前配置文案（含「新配置只作用于新计时；已开始的成员沿用原计时」），恢复默认写回 15/80/2，`locale/zh.json` 与 `locale/en.json` 各 40 个 `timeout.*` 键对齐；运行中修改作用于新计时（已定稿）；②【事实】静态 `sectionText()` 仅标题 v3.11→v3.12（+1 字符），其余静态协议文本零增删，超时提示/用户干预仅动态注入 `pendingInterventions`，固定 fixture 7900–8100 / 硬目标 8144（`floor(9813×0.83)`）/ 实测 8022 字符 / 87 行（7900–8100 区间内，较此前 7997 +25 字符），17 条旧锚点全保留；③【事实】宿主确认仅由真实 `subagent/end` 事件或测试导出 `timeoutConfirmHost` 置 `confirmed`，HTTP `timeout_action` 与 `star_report` 均不提供 `confirm-host`，用户/主 Agent 不得伪造宿主确认；④【事实】`SUBAGENT_ACTIVE_TTL_MS = 30 * 60 * 1000` 与 `SUBAGENT_STALE_GRACE_MS = 60 * 1000` 只清理 active/预约记录，`report_agent(status:"stopped")` 仅写状态，均不终止进程；本机未安装 `dsh-tool-subagent-control`，未知后端保守按 `external` 展示「停止请求已处理（未确认进程终止）」；⑤【事实】`prototype.html` 的 6 个客户端演示场景未移植插件（优先真实状态），375px/1440px 真实浏览器对比度/点击区走查 TO-M01 待执行；⑥【已实现并定稿（v1.23）】429 冷却（60 秒）与超时监控叠加不互斥：冷却期间照常按真实时间计时、写日志与去重标记，仅暂缓超时告警/升级类 `pendingInterventions` 注入（用户手工 `intervene` 不受抑制），冷却结束后一次性送达暂缓提示、不重复不丢失，UI 提示「429 冷却中 · 计时继续，提示冷却后送达」；`contextExhausted`（30 分钟 TTL）与超时监控互斥由超限接管：阶段「上下文超限 · 监控已暂停」、冻结倒计时、移出 `summary.monitored` 与待处置队列、阻止自动升级，持久化 `monitorPaused`/`contextExhausted`/`pauseReason`/`deferredInterventions`，TTL 到期不自动解除暂停，用户改派/延长/恢复计时等显式动作恢复时清除暂停与匹配超限记录并以恢复时刻重置 `startedAt` 与旧窗口字段重新起算（TO-LINK-01/02/03 自动化通过，TO-LINK-04 为用户手工 `intervene` 不受冷却抑制的组合场景）；`index.js` 保持 LF、PROMPT-02 8022 字符 / 87 行、`PROTOCOL_VERSION '3.12'` 与静态协议文本不变，中英文新增 7 个联动 `timeout.*` 键，原型规则弹窗第 7 条联动口径为内存态演示（未新增原型文件）；3 项口径已全部定稿、无未决策略项（§12.5.13）。严禁把状态改动、停止请求发出或 TTL 清理表述成「已杀进程」；外部后端确认后仅可写「停止请求已处理（未确认进程终止）」 | 插件侧实现可观测计时、待处置队列、决策日志、干预注入与 UI 抽屉；真正的进程终止依赖宿主能力，本地 spawn 亦需宿主确认后才显示「已停止」。当前 PROMPT-02 基线见 §12.5.11，已定稿口径见 §12.5.13（无未决策略项） |

### 12.3 后续路线建议

| 优先级 | 事项 |
| --- | --- |
| —（验收修复已提交 `424f7e7`，已推送） | **v3.11.0「高效调度」与多会话隔离验收修复（package 3.11.0；主干 66/66 = regression 28 + delegation-gate 37 + finish-attribution 1；历史 `36d8b15` 61/61、`4aff96b` 54/54）**：`idle` 持久化、提示段 v3.11 压缩（固定 fixture 7729 字符 / 较基线 9813 降 21.24%）、WorkBuddy 有效并发上限、`pendingSlots` 2 分钟预约、active 30 分钟宿主存活保护、`finish_run` 本 run/session 清理、`starReportText` 精简去重、事件驱动 turn 门禁与严格会话归属、模型层 429 冷却/上下文超限、面板调度摘要与旧 state 兼容均已实现并验证；剩余后续项为真实浏览器/真实会话端到端走查（R0）、P2 `write_scopes` 重叠软告警与 D-20 所列运行时内存/事件边界 |
| P0 | 为 `index.js` 扩充纯函数单元测试与 HTTP 集成测试（`424f7e7` 已有 `tests/regression.test.mjs` 28 条 + `tests/delegation-gate.test.mjs` 37 条 + `tests/finish-attribution.test.mjs` 1 条，共 66 条；2026-12-31 隔离实跑全部通过；已提交并推送；历史 `36d8b15` 61 条、`4aff96b` 54 条），纳入 CI |
| P1 | 验证并加固真实干预的端到端链路（D-16）：宿主运行中提示段刷新/主动唤醒，主 Agent 轮询执行与确认；运行中「结束本次」与多运行选择器 |
| P1 | v3.7.0 剩余模型策略与快捷档位干预落地：`update_policy` 扩展（`rolePrefs/memberPrefs/modelScope/budgetGuard`），`client.js` 接入成员卡片/详情下拉、快捷胶囊与预算护栏，并补充 `tests/` 回归；详见 FR-07-08~11、FR-08-15~16（FR-07-06/07 的插件部分已在 v3.7.0 实现） |
| P1 | 护栏硬化：保存时校验已落地（D-24：`budgetK`/`maxAgents`/`maxConcurrent` 非法拒绝并提示）；v3.11.0 起 `maxConcurrent` 已有运行时并发上限（见 FR-01-13）；`budgetK` 超限提示/阻断仍待实现；上报 token 统一格式 |
| P1 | 智能模式策略真实会话走查（`POLICY-M01`）与规则完善：如 `smart` 自动匹配未命中时是否提示用户、主 Agent 牵强套用的纠正机制；评估策略切换是否需要运行中提示或日志留痕 |
| P1 | 门禁硬化：按需把 `mcp__*` 写操作与更多具体执行类工具名/模式补充到 `DENIED_TOOL_PATTERNS`；评估「子 Agent 失败/超时/429 必须重新委派」的运行时强制（v3.11.0 已实现模型层 429 冷却、上下文超限与工具文本兼容兜底，仍不拦截子 Agent 内部请求与重试，D-20）；补充真实会话门禁走查 `GATE-M01` 与 429 走查 `GATE-M03` |
| P1 | 自定义方法论角色编辑 UI；静态名册创建/编辑表单；删除二次确认与国际化补全 |
| P2 | 运行报告导出/沉淀为模板；任务板筛选与搜索；多演示脚本；埋点与指标看板 |
| P2 | 标准条款版本管理、来源可信度分级与到期复核提醒 |


### 12.4 v3.11.0「高效调度」实现记录（2026-12-31 验收修复已提交 `424f7e7`；原 v1.12 规划已关闭）

> **状态声明**：v3.11.0 的基础实现已由提交链 `1ef14e7` → `a50efa0` → `cee5368` → `4aff96b` 完成并推送到 `origin/release/v3.7.0`，package 3.11.0；**2026-12-31 收尾修复已提交 `424f7e7` 并推送：GATE-14/15 fixture 显式归属、SCHED-02 trimMap 过期优先淘汰、SESS-CONC-01/02/PANEL 进程级并发/冷却共享、UNOWNED-01 无归属不猜 currentRun；基线 `36d8b15` 已提交**。本节保留 v1.12 的规划目标、事件契约与风险作为历史设计记录，并逐项标明当前实现与实测结果；当前状态以本节、FR 当前实现列、§11.11 与测试用例 14G 为准。

#### 12.4.1 目标、优先级与结果

- **P0（均已实现）**：① `report_agent` 接受并持久化 `status:"idle"`，不再静默归为 `running`，仅实际执行成员报 `running`，未知状态仍归 `running`；② 提示段升级为 `## 星阵 · 动态编队协议（v3.11 · 自动启用）` 并压缩（固定 fixture 实测 7729 字符，较干净 fixture 基线 9813 降 2084 字符 / 21.24%，≤9000、降幅 ≥20% 与严格目标 ≤7850 均通过；保留全部旧锚点并写入高效调度规则）；③ WorkBuddy 路由（`workbuddy` / `workbuddy-global`）有效并发为 `min(policy.maxConcurrent, 2)`，其他路由为 `policy.maxConcurrent`（1–8，默认 4；不新增配置字段）；④ `starReportText` 成功摘要精简，不再拼接完整 readiness `children` / `scheduling.cooldowns` JSON，保留紧凑摘要（委派就绪、429 冷却数、建议并发、当前运行/成员/任务计数）及错误/冲突关键 message。
- **P1（均已实现，事件驱动、fail-open）**：turn 级委派门禁（`GATE-11`）；运行时并发上限（`subagent/start` / `subagent/end`、`pendingSlots` 2 分钟预约、active 30 分钟 + 宿主存活保护；`GATE-12`、`GATE-16`）；模型层 429 冷却与路由隔离（`GATE-13`）；`CONTEXT_WINDOW_EXCEEDED` 标记与改派（`GATE-14/15`，fixture 显式 `parentSessionId`）；多会话严格归属（`GATE-17/18/19`、`RUN-02/03`、`HIGH-1/LOW-1`）；进程级并发/冷却语义与共享摘要（`SESS-CONC-01/02/PANEL`）；`trimMap` 过期优先淘汰保护未过期预约（`SCHED-02`）；无归属失败事件仅保留进程级、不猜 `currentRun`、A `finish_run` 不误清 B（`UNOWNED-01`）；面板调度摘要与旧 state 兼容（`PANEL-02`，可选原型 `PROTO-15`）。事件缺失、字段不完整或 root/session/turn/callId 关联不确定时 fail-open，不误拦既有调用。
- **非目标（保持）**：P2 可选项（如 `write_scopes` 重叠软告警）仅列后续路线；真实浏览器/真实会话端到端仍为探索项（`R0`），不计为自动化通过；不引入新配置字段，`budgetK`（5–1000 整数，默认 100）、`maxAgents`（1–32，默认 8）、`maxConcurrent`（1–8，默认 4）、`methodologyPolicy`（smart/free/bind，默认 smart；旧 `bindPlaybookByDefault` 兼容映射）默认值/范围/校验规则与 schema v6 均不变。
- **兼容性（已验证）**：`star_report` 动作开放范围仍为 16 个；HTTP 路径行为兼容；旧运行/旧 state 缺失 `scheduling` 时回退不崩溃（`PANEL-02`）；多会话隔离（`RUN-01`~`RUN-03`、`GATE-17~19`、`HIGH-1`、`LOW-1`）与调度提示（`SCHED-01`、`SCHED-02`）已补齐；进程级共享语义（`SESS-CONC-01/02/PANEL`）与无归属失败保护（`UNOWNED-01`）已验证；版本断言常量化，`PROTOCOL-CONTRACT` 校验 `package.json` 次版本、导出常量与标题一致；`424f7e7` 总自动化 **66/66**（regression 28 + delegation-gate 37 + finish-attribution 1；已提交并推送）。

#### 12.4.2 提示段实测、锚点与基线（PROMPT-02）

- **历史基线（只读实测，规划期；仅为历史观测，非固定 fixture 基线）**：2026-12-31 10:15:51 Asia/Shanghai 当时只读 `GET /plugins/my-teams/state` 观测到 `promptText.length = 9876` 字符（84 行，UTF-8 18739 bytes；真实 HOME 含已有 teams/standards 时甚至约 7889），该 9876 仅为当时运行态观测，**不是 PROMPT-02 的固定 fixture 基线**；当前固定 fixture 基线为干净提交 `6c5d78c`（v3.10）的 **9813 字符**。
- **验收实测（`6c5d78c` → `1ef14e7`/`36d8b15`，隔离目录）**：用 `git archive` 导出 BEFORE/AFTER，固定最小 fixture + 临时 `USERPROFILE`/`HOME`；BEFORE **9813 字符 / 84 行**，AFTER **7729 字符 / 87 行**，减少 **2084 字符（21.24%）**，满足 ≤9000、降幅 ≥20% 与严格目标 `floor(9813 × 0.8) = 7850`。`promptSection.text()` 与 `preview.promptText` 全文相等；标题为 `## 星阵 · 动态编队协议（v3.11 · 自动启用）`，不含 v3.10/v3.9/v3.8/v3.7 旧标题；保留 14G.1 全部 17 项旧锚点；旧版本断言已参数化并通过 `PROTOCOL-CONTRACT`。
- **实际运行态提示长度非固定值**：`promptText` 会随持久化 state（预算、模型档位/选择状态、标准、任务板、自定义内容等）变化；本机当前 GUI state 只读观测约 8007 字符，仅为观测值，不是固定验收值（官方自动化口径取固定 fixture 7729 / 21.24%，基线 9813）。
- **新增高效调度规范（已写入 v3.11 提示段）**：先拆解 DAG（依赖 / 可并行批次 / 验收标准 / write_scopes）；同消息并行可并行批次；委派简报六要素「具体任务 / 验收标准 / 写入范围 / 交付物 / 背景与输入（文件路径）/ 回报格式（产出、依据、未完成或风险、待确认）」；复用空闲成员须显式绑定为本次成员并 `report_agent` 绑定；429 冷却时降低并发/调整档位（`MY_TEAMS_RATE_LIMIT_COOLDOWN`）；`CONTEXT_WINDOW_EXCEEDED` 不重试同一 Agent、改派新 `subagent` 并带精简简报；单写者（同文件同一时间仅一个写入者，`write_scopes` 重叠须串行或拆分）；上下文卫生（路径引用、不粘贴大段日志、简报紧凑）；避免过度编队（小任务 1 名、最多 8）。

#### 12.4.3 事件驱动状态契约（已实现）

| 事件 / 来源 | 实现处理 | 派生状态 | fail-open 规则 |
| --- | --- | --- | --- |
| DSH `session/event`：`turn/start`、`tool/call`、`turn/end` | `ctx.on('session/event')`→`handleSessionEvent`（提交 `4aff96b` 约 L1217/L3099）；关联 root + session + turn + callId；仅本 turn 的 `start_run` 就绪才放行根 Agent 的 `subagent` 调用，未就绪返回 `MY_TEAMS_START_RUN_REQUIRED`；turn/end 清理本 turn 就绪 | `delegation.readiness`（按 turn） | 事件缺失或无法关联 turn/callId 时放行（保留可用就绪语义） |
| `subagent/start`、`subagent/end` | `handleSubagentStart` / `handleSubagentEnd`；活动子 Agent 计数；`pendingSlots` 约 2 分钟预约占位、same-batch 不能突破上限；active 约 30 分钟 TTL + 宿主存活保护不误伤活 child；达到上限拦截新 `subagent` 并返回 `MY_TEAMS_CONCURRENCY_LIMIT`；WorkBuddy 路由有效并发 `min(maxConcurrent, 2)`；`finish_run` 只清本 run/session；`consumeSubagentSlot` 按 `childSession` 防抢预约 | `delegation.scheduling.activeCount`、`activeSubagents`、`pendingSlots`、`pendingCount`、`activeTracking`、`baseConcurrency`、`effectiveConcurrency`、`concurrencyLimit`、`hint` | 计数/状态未知时 fail-open；不拦截已有子 Agent 内部执行 |
| `session/event` + 运行结束 | `readinessRunForSession` / `recordDelegationStart` 严格 sessionId；`turnGate` 统一；`pullLiveBoardTasks` 校验 readiness run；`sectionInterventionRun` 与失败 `runId` 归属；空 session 不清理其他会话 pending/active | 当前 run/session、readiness、任务板镜像、intervention 归属 | 事件无法关联仍 fail-open（`GATE-17/18/19`、`RUN-02/03`） |
| `agent/request-finish`：`failure.code === "RATE_LIMIT"` 或 HTTP status 429 | `handleAgentRequestFinish` L1421；按 provider/model 路由 + 成员冷却 60 秒；冷却内 `send_message` 返回 `MY_TEAMS_RATE_LIMIT_COOLDOWN`（含剩余秒数）；新 `subagent` 放行但提示降并发/调档；`ACCOUNT_QUOTA` / `QUOTA_EXCEEDED` 等额度类不记 60 秒冷却（另记 `quotaNotices`） | `delegation.scheduling.cooldowns`、`routeCooldowns`、`lastRoute`、`totalRateLimits`、`quotaNotices` 等 | 事件缺失/映射不确定时不误伤；`tools/result` 文本 429 仅兼容兜底（`observeToolOutcome`） |
| `agent/request-finish`：`failure.code === "CONTEXT_WINDOW_EXCEEDED"` | 标记 `contextExhausted`，TTL 30 分钟或 `finish_run` 清除；后续 `send_message` 返回 `MY_TEAMS_CONTEXT_EXHAUSTED`，提示不重试同一 Agent、改派新 `subagent` 并压缩简报；新 `subagent` 放行；与 429 冷却互不覆盖 | `delegation.scheduling.contextExhausted`、`contextExhaustedCount` | 事件缺失/字段不完整时不误伤；仍依赖宿主实际上报事件 |

#### 12.4.4 面板、提示段与原生上报影响（已实现）

- `report_agent` 接受并持久化 `status:"idle"`（空闲），不再静默归为 `running`；未知状态仍归 `running`；不新增 `tier` 字段，不改变任务状态（`IDLE-01`）。
- `starReportText` 成功响应不再拼接完整 readiness `children` 或 `scheduling.cooldowns` JSON；保留紧凑摘要与必要信息（待处理干预、`match_*` / `role_card` 结果、错误/冲突关键 message）；不改变各动作语义；失败/冲突响应保留关键原因（`STAR-01`）。
- `schedulingSnapshot()`（提交 `4aff96b`，约 L1594；`SCHED-01` 提示追加于 L1863-1864 附近）输出字段：`baseConcurrency`、`effectiveConcurrency`、`concurrencyLimit`、`activeCount`、`activeSubagents`、`activeTracking`、`workbuddy`、`lastRoute`、`cooldowns`、`routeCooldowns`、`routeCooldownCount`、`contextExhausted`、`contextExhaustedCount`、`quotaNotices`、`quotaNoticeCount`、`events`、`totalRateLimits`、`lastRateLimitAt`、`hint`；`stateView` / 状态接口通过 `delegation.scheduling` 暴露；缺省/旧 state 兼容回退不崩溃。
- 运行中 live 面板显示调度摘要 `建议并发 X/Y · 429 冷却 N 项 · 上下文超限 M 项`；成员卡显示 `idle` 空闲、running、429 冷却、上下文超限（不可复用）；历史成员不计入本次运行；面板接口 `PANEL-02`（位于 `tests/regression.test.mjs`）的断言口径为：零成员 running 且无 `scheduling` 时不渲染调度摘要，主控灰标「待命」与「⚠ 本次运行尚未委派子 Agent（0 名）」告警并存；旧 state 缺 `delegation.scheduling` 兼容不崩溃。原型仅演示数据，不消费真实 `scheduling`，`PROTO-15` 为可选手工走查。

#### 12.4.5 验收与测试映射（已执行）

| 需求 | 优先级 | 用例（测试用例.md 14G / 现有回归） | 结果 |
| --- | --- | --- | --- |
| `report_agent status:"idle"` 持久化 | P0 | IDLE-01 | 已通过（`tests/delegation-gate.test.mjs`） |
| 提示段 v3.11 压缩与旧锚点保留 | P0 | PROMPT-02 | 已通过（`tests/delegation-gate.test.mjs`；固定 fixture 7729 字符 / 21.24%，基线 9813，严格目标 ≤7850） |
| WorkBuddy 有效并发常量与运行时并发上限 | P0（常量）/ P1（事件驱动限制） | GATE-12 | 已通过（`tests/delegation-gate.test.mjs`） |
| `starReportText` 成功摘要精简 | P0 | STAR-01 | 已通过（`tests/delegation-gate.test.mjs`） |
| turn 级委派门禁（事件驱动、fail-open） | P1 | GATE-11 | 已通过（`tests/delegation-gate.test.mjs`） |
| 模型层 429 冷却、路由隔离与额度区分 | P1 | GATE-13 | 已通过（`tests/delegation-gate.test.mjs`） |
| `CONTEXT_WINDOW_EXCEEDED` 标记与改派 | P1 | GATE-14、GATE-15 | 已通过（`tests/delegation-gate.test.mjs`） |
| 429 与上下文超限互不覆盖、清理与 fail-open | P1 | GATE-15 | 已通过（`tests/delegation-gate.test.mjs`） |
| 面板调度摘要、idle、旧 state 兼容 | P1 | PANEL-02（可选原型 PROTO-15） | 已通过（`tests/regression.test.mjs`）；PROTO-15 为可选手工走查，不计自动化 |
| GATE-16 并发预约与清理、GATE-17/18/19 跨会话归属 | P1 | GATE-16、GATE-17、GATE-18、GATE-19 | 已通过（`tests/delegation-gate.test.mjs`；`pendingSlots` 2 分钟、active 30 分钟、`finish_run` 只清本 run/session；`424f7e7` 66/66；历史 `36d8b15` 61/61） |
| GATE-14/15 fixture 归属、SCHED-02 trimMap 过期优先淘汰 | P1 | GATE-14、GATE-15、SCHED-02 | 已通过（`tests/delegation-gate.test.mjs`；`424f7e7` 66/66） |
| 进程级并发与 429 冷却跨会话共享、A/B 面板共享摘要 | P1 | SESS-CONC-01、SESS-CONC-02、SESS-CONC-PANEL | 已通过（delegation-gate / regression；`424f7e7` 66/66） |
| 无归属失败不猜 currentRun、A finish 不误清 B | P1 | UNOWNED-01 | 已通过（`tests/finish-attribution.test.mjs`；`package.json` 主测试入口已纳入） |
| 既有 39 条回归兼容 | P0 | `npm test` 两文件 + finish-attribution（`424f7e7` regression 28 + delegation-gate 37 + finish-attribution 1；历史 `36d8b15` 27+34、`4aff96b` 25+29） | 旧 39 条在 AFTER 上因旧 v3.10 字面量 34/39；旧版本断言参数化并新增 `PROTOCOL-CONTRACT` 后，`424f7e7` **66/66**（主运行 75/75 含 task-mirror 9；历史 `36d8b15` 61/61、`4aff96b` 54/54） |

#### 12.4.6 剩余边界与待确认项

- **进程级、跨会话共享语义（2026-12-31 task-8 补充，保留现状不改为会话隔离）**：`delegationScheduling` 为插件进程内唯一实例，`active`、`pendingSlots`、`activeEventsSeen`、`cooldowns`、`routeCooldowns`、`contextExhausted` 均不按 `sessionId` 拆分。`policy.maxConcurrent` 是所有会话共享的全局并发额度（WorkBuddy 路由共享上限仍为 `min(maxConcurrent, 2)`）；并发门禁（`concurrencyDecision`）与派生 `schedulingSnapshot()`/`hint` 只读取全局计数，hint 在 `activeCount > effectiveConcurrency` 时给出中文超限/等待/复用提示，面板摘要与 hint 使用同一份 global `delegation.scheduling`。因此 A、B 两个会话各 1 个活动子 Agent 时在 `maxConcurrent=2` 下为 2/2 满载，第三个跨会话调用返回 `MY_TEAMS_CONCURRENCY_LIMIT`（`SESS-CONC-01`、`SESS-CONC-PANEL`）。模型层 429 冷却 60 秒与路由冷却同样进程级共享，A 会话成员触发 429 后，B 会话对同名成员复用也被 `MY_TEAMS_RATE_LIMIT_COOLDOWN` 拒绝，其他成员/路由仍放行（`SESS-CONC-02`）；会话隔离只保证 run/roster/readiness/任务板归属，不隔离进程级并发额度、429 冷却或进程级无归属失败记录。任务板跨会话任务不串台由 `GATE-18` 保证，面板 session GET 只返回本会话 currentRun/roster，但 `delegation.scheduling` 为进程级聚合值，故 A/B 面板调度摘要相同。`finish_run` 只清理本 run/session 归属的 active/pending/contextExhausted，不清理其他会话或进程级无归属记录（`GATE-19`、`UNOWNED-01`）。
- **R0 探索项**：真实浏览器与真实会话端到端走查不计为自动化通过；`状态接口` 只读观测值与固定 fixture 验收值不同，文档不得混用。
- **R1 宿主事件契约**：实现依赖 `session/event`（`turn/start`、`tool/call`、`turn/end`）、`subagent/start` / `subagent/end`、`agent/request-finish` 与兼容 `tools/result` 的事件；事件缺失、字段不完整或 root/session/turn/callId 无法关联时 fail-open，不误拦；真实宿主端到端验证为待确认探索项。
- **R2 提示段长度受动态 state 影响（v3.11.0 历史口径，当前见 §12.5.11）**：v3.11.0 PROMPT-02 官方口径曾为固定 fixture **7729 字符**（干净 fixture 基线 9813，下降 2084 字符 / 21.24%，严格目标 ≤7850；历史 9876 仅当时 live 观测）；v3.12.0 当前口径为 7900–8100 / 硬目标 8144 / 干净态实测 8022 字符 / 87 行（历史 7997 字符为 v1.21 口径）。实际运行态 `promptText` 随持久化 state 变化（历史本机 GUI state 只读观测约 8007 字符），不是固定验收值。
- **R3 提示段压缩未损失约束**：PROMPT-02 断言保留 14G.1 全部 17 项旧锚点与新增高效规范；v3.11 标题不含旧版本字样。
- **R4 运行时调度只在插件进程内存生效**：并发计数、60 秒 429 冷却、路由冷却与 `contextExhausted`（TTL 30 分钟）重启即清除；不拦截已有子 Agent 内部模型请求/重试，长任务无法中途取消；新 `subagent` 在 429 冷却时放行并提示降低并发/调整档位。
- **R5 范围与原型边界**：原型 `prototype.html` 不消费真实 `scheduling`，`PROTO-15` 为可选手工走查；P2 的 `write_scopes` 重叠软告警仅列后续路线，不纳入本次 P0/P1。
- **R6 计数口径**：`424f7e7` v3.11.0 自动化 **66 条 = regression 28 + delegation-gate 37 + finish-attribution 1（UNOWNED-01）**（2026-12-31 隔离实跑；已提交并推送 `origin/release/v3.7.0`）；`npm test` 主运行 75/75（另含 `task-mirror` 9/9），额外 `constitution` 7/7、`constitution-ui` 8/8、`playbook-style` 3/3 另计（合计 93 条），不混入 66 条主计数。历史口径保留：`36d8b15` 61/61、`1ef14e7` 48/48、`cee5368` 50/50、`4aff96b` 54/54；`TASKS-01/02`、`MIRROR-01~09` 等并行内容不改变主计数。

### 12.5 v3.12.0「超时策略」实现规格与事实台账（v1.22 同步；基于唯一原型 `prototype.html`）

> **状态声明（事实 / 待确认分离）**：本节为 **v3.12.0 已实现规格**（v1.20 时为规划规格，已由 v1.21 同步为已实现基线，v1.22（历史口径 115/115）放开 UI 编辑并同步 115/115 / 8022 口径，v1.23 定稿联动策略并同步 118/118 口径）。唯一原型 `prototype.html`（3600 行，超时策略 CSS 481–588、区块 703–732、规则弹窗 961–978、用户干预抽屉 980–992、常量 1482–1505、逻辑 3123–3597）已通过无头 Chrome 回归验收；插件侧已实现并通过 `tests/timeout-strategy.test.mjs` 18 条（含 `TO-LINK-01~03`）与 `tests/reuse.test.mjs` 的 `REUSE-SCOPE`/`REUSE-NO-EXEC` 2 条自动化（`npm test` 118/118，v1.23/v3.12.0 时点历史口径；当前全量 135/135 见头表与 §11.13）。文中【事实】指当前代码/原型/实跑可验证的事实；3 项口径已全部定稿、无【待确认】策略项（见 §12.5.13），TO-M01 另属待手工执行；原型的 6 个客户端演示场景未移植插件。

#### 12.5.1 目标与范围

- **功能定位**：「超时策略：主 Agent 主动干预，用户也可以手动干预」。在 v3.11.0「高效调度」基线上新增，已实现版本 **v3.12.0**（package 3.12.0 / `PROTOCOL_VERSION '3.12'`）。
- **目标**：让长时间运行或卡住的子 Agent 可被及时观测与处置；主 Agent 对超时成员主动兜底，用户可随时手动干预且立即生效；停止请求与宿主确认分离，如实反映后端能力边界，不把状态改动说成已杀进程。
- **范围**：运行中本次成员的超时计时、阶段展示、主 Agent 待处置队列与自动升级、用户手动干预、停止请求/宿主确认流程、后端能力矩阵、决策日志来源标注与面板 UI。不覆盖宿主进程级强制终止能力建设、不新增 `dsh-tool-subagent-control` 依赖、不改动原 106 条自动化语义（原 115 条基线零回归 + 联动新增 3 条（`TO-LINK-01~03`），历史新增 4 条（`TO-UI-CONFIG-01~03` 3 条 + `REUSE-READABLE` 1 条）；`timeout-strategy` 18 条、`reuse` 7 条，全量 118/118）；`prototype.html` 的 6 个客户端演示场景未移植插件（优先真实状态）。
- **唯一原型约束**：所有交互收敛在 `prototype.html`，不新建第二个/第三个原型文件；原型内存态演示，不连接插件、不发网络请求。

#### 12.5.2 规则参数（可配置，原型默认值）

| 参数 | 原型默认值 | 原型常量 | 语义 | 状态 |
| --- | --- | --- | --- | --- |
| 默认超时 | 15 分钟（900000 ms） | `TO_RULES.defaultTimeoutMs` | 子 Agent 从创建/恢复计时起算；延长后 `timeoutMs` 与 `remainingMs` 同时追加 | 【事实】插件与原型默认一致；后端 `timeout_config` 可配（1–120 整数分钟）；**UI 可编辑**（1–120 整数分钟，默认 15） |
| 即将超时阈值 | 80%（已用 80% / 剩余 20% = 3 分钟） | `TO_RULES.warningRatio = 0.8` | `remainingMs <= timeoutMs * (1 - 0.8)` 进入「即将超时」；提示主 Agent，可延长 / 催促 / 改派 | 【事实】插件默认，后端 `timeout_config` 可配（0.1–0.99）；**UI 可编辑**（50–95 百分比整数，默认 80，对应 0.80） |
| 处置窗口 / 自动升级 | 超时后 2 分钟未处置自动升级 | `TO_RULES.disposeMinutes = 2` | 超时时初始化 `overdueSince` 与 `deadlineAt = now + 2min`；到点未处置写一次「自动升级」日志；用户干预或主 Agent 已处置则不再升级 | 【事实】插件默认，后端 `timeout_config` 可配（1–60 整数分钟）；**UI 可编辑**（1–30 整数分钟，默认 2）；文案随当前配置统一「超时后 <N> 分钟未处置自动升级」 |
| 倒计时粒度 | 1000 ms | `TO_RULES.tickMs` | 逐秒更新倒计时、逾期时长、升级倒计时 | 【事实】原型 |
| 自定义延长范围 | 1–120 整数分钟 | `TO_RULES.customMinutesMin=1` / `customMinutesMax=120` | 非整数/越界/空值拒绝并提示「请输入 1–120 的整数分钟」 | 【事实】插件与客户端抽屉已实现并自动化（TO-05/12/29/30、TO-UI） |
| 「+5 分钟」快捷延长 | 5 分钟 | `timeoutApplyOp(..., 'extend')` | 追加 5 分钟；若追加后仍逾期且来源为用户，保留用户优先级 | 【事实】插件与客户端抽屉已实现并自动化（TO-05/23/28） |

> **口径说明**：以上均为「原型默认值，最终数值可调」。插件以 `TO_RULES` 为默认值、经后端 `timeout_config` 可配并持久化；**UI 编辑已开放**（规则弹窗 3 输入 + 保存/恢复默认，非法输入就地提示且不发请求，恢复默认写回 15/80/2；运行中修改参数仅作用于新计时、已开始的成员沿用原计时，已定稿，见 §12.5.9 / §12.5.13）。

#### 12.5.3 完整状态机与流转条件

| 阶段（pill） | 判定条件 | 触发动作 / 退出条件 | 样式与文案 |
| --- | --- | --- | --- |
| 正常 | `!cancelled`、`requestStatus==='none'`、`remainingMs > timeoutMs * 0.2` | 倒计时递减；跨过 20% 剩余进入「即将超时」 | 灰/蓝；「已用 X% · 阈值 80%」（初始 0%）；正常灰/蓝边框 |
| 即将超时 | `remainingMs <= timeoutMs * 0.2` 且 `> 0` | 插件提示主 Agent；可延长 / 催促 / 改派；归零进入「已超时」 | 琥珀色 `.state-warning`；「即将超时」；进度条琥珀 |
| 已超时 | `remainingMs <= 0` 且未处置/未请求停止 | 进入「待主 Agent 处置」队列；2 分钟未处置自动升级；任一处置动作移出队列 | 红色 `.state-overdue`；「已超时 MM:SS」；「主 Agent 处置窗口 · 距升级 MM:SS」 |
| 待处置（队列态，非独立阶段） | `toIsLive && stage==='overdue' && !disposedByLead && !userPriority` | 主 Agent 选择延长 / 催促 / 改派 / 拆分重试 / 请求停止 → 移出并写「来源：主 Agent」；到点写自动升级日志（仅一次，`escalated`） | 队列含超时时长、建议动作、后端能力、距自动升级倒计时 |
| 请求停止中 | `requestStatus==='requesting'` | 发出停止请求只置此态；宿主确认后进入确认态 | 蓝色 `.state-requesting`；「请求停止中」；倒计时位「等待确认」；详情「已发送停止请求，等待宿主确认」 |
| 已停止（仅本地 spawn） | `backend==='spawn' && requestStatus==='confirmed'` | 宿主确认进程退出；超时计时结束，不再受监控 | 绿色 `.state-stopped`；pill/倒计时/禁用按钮「已停止」；详情「宿主已确认进程停止」 |
| 停止请求已处理（外部后端） | `backend!=='spawn' && requestStatus==='confirmed'` | 宿主确认停止请求已处理，但**未确认进程终止**；超时计时结束 | 绿色 `.state-stopped`；pill/禁用按钮「停止请求已处理」；倒计时位与详情「宿主确认停止请求已处理（未确认进程终止）」 |
| 监控已取消 | `cancelled === true` | 用户取消超时监控，恢复不限时；用户可「恢复超时监控」重新按 15 分钟计时 | 灰/绿 `.state-screen`；「监控已取消」；倒计时位「不限时」；详情「超时监控已取消 · 恢复不限时运行」 |
| 上下文超限 · 监控已暂停 | `monitorPaused === true` 或 `contextExhausted === true`（`CONTEXT_WINDOW_EXCEEDED` 触发，30 分钟 TTL 到期不自动解除） | 由超限接管并互斥于超时监控：冻结倒计时、清除 `overdueSince`/`deadlineAt`、移出 `summary.monitored` 与待处置队列、阻止自动升级；仅用户改派/延长/拆分重试/取消或恢复监控等显式动作解除暂停并以恢复时刻重置 `startedAt` 与旧窗口字段重新起算 | 紫/灰 `.state-paused`；阶段「上下文超限 · 监控已暂停」、时间「已暂停」、详情「上下文超限 · 监控已暂停，恢复后重新计时」（TO-LINK-02/03 自动化通过） |

- **用户干预事件级优先级（已实现）**：用户干预设置 `userPriority=true` 仅保护当前超时事件（移出主 Agent 队列、阻止自动升级）；当成员恢复计时（stage 回到 normal/warning、延长后 `remainingMs>0`、改派、拆分重试、取消/恢复监控）时清除 `userPriority` 与 `disposedByLead`，**不影响成员下一次自然超时进入队列**（`index.js` `timeoutApplyOp` / `timeoutRefreshRun` 已实现，TO-05/19/31/35 自动化通过）。
- **自动升级去重（已实现）**：独立标志 `overdueNotified` 控制「超时告警」日志去重，`escalated` 控制「自动升级」日志仅一次；窗口初始化与告警解耦，防止自然倒计时跨越阈值时因通知标记导致 `deadlineAt` 缺失（TO-02/16/17/18 自动化通过）。
- **与 429 冷却 / 上下文超限联动（已实现并定稿，FR-18-11，TO-LINK-01~04）**：429 冷却（60 秒）与超时监控叠加不互斥——冷却期间按真实时间继续计时、写日志与去重标记，仅暂缓超时告警/升级类 `pendingInterventions` 注入，冷却结束后一次性按事件送达（不重复不丢失），UI 提示「429 冷却中 · 计时继续，提示冷却后送达」；用户手工 `intervene` 走直连注入路径，不受冷却抑制。`contextExhausted` 与超时监控互斥并由超限接管，规则见上表「上下文超限 · 监控已暂停」行；持久化字段与恢复语义见 §12.5.7。

#### 12.5.4 主 Agent 主动干预流程

1. 主 Agent 接收「即将超时」插件提示，可提前延长 / 催促 / 改派（插件 `timeoutRefreshRun` warning 分支写「来源：系统」日志，TO-01/16 自动化通过）。
2. 成员超时后进入「待主 Agent 处置」队列；队列每条展示：成员名、后端徽章、已超时时长（逐秒更新）、建议动作（本地 spawn「延长 +5 分钟或催促」；外部后端「改派给新 Agent 或拆分重试」）、后端能力说明、处置窗口「距自动升级 MM:SS（超时后 2 分钟未处置自动升级）」。
3. 主 Agent 可选 5 个动作：延长 / 催促 / 改派 / 拆分重试 / 请求停止；执行后条目移出队列并写决策日志「来源：主 Agent」。
   - 催促用于已超时成员时置 `disposedByLead=true`、清 `deadlineAt`，卡片详情显示「已处置 · 不再自动升级」，不再显示「等待自动升级」。
   - 请求停止只置 `requestStatus='requesting'`，不直接显示「已停止」（见 §12.5.6）。
4. 超时后 2 分钟未处置且无用户优先/已处置标记时写「自动升级」日志（仅一次）；自动升级后条目仍保留在队列，主 Agent 仍可处置。
5. 处置动作与日志对齐 `star_report timeout_action`（`channel:'star_report'` 归 `source:'lead'`，写「来源：主 Agent」日志并同步成员状态），避免「队列已处置但日志缺失」；TO-04/21~26 自动化通过。

#### 12.5.5 用户手动干预流程与优先级

- **入口**：成员卡片「干预」按钮、超时监控条「干预」按钮（均打开 `#toDrawerMask` 抽屉；`.mask.open` 风格与既有弹窗一致），关闭方式含 ×、Esc、点击露出遮罩；移动端留 14px 可点遮罩。
- **7 个动作**：
  1. `+5 分钟`：追加 5 分钟（快捷延长）。
  2. 自定义分钟：输入框 1–120 整数校验，非法拒绝并提示，合法追加。
  3. 催促主 Agent：写「来源：用户」日志，当前超时条目移出队列；不改变计时。
  4. 改派给新 Agent：保留后端，超时按默认 15 分钟重新计时。
  5. 拆分重试：拆为 2 个子任务并重试，超时重新计时 15 分钟。
  6. 请求停止：仅发停止请求，等待宿主确认（见 §12.5.6）。
  7. 取消超时监控（恢复不限时）：`cancelled=true`，不再触发告警；可「恢复超时监控」重新计时。
- **优先级与注入（已实现）**：用户干预立即生效、优先于主 Agent 自动处置；写决策日志「来源：用户」。【事实】HTTP `timeout_action` 的非 `star_report` 通道强制 `source:'user'`（不可由 `body.source` 伪造），写入 `run.pendingInterventions`（保留最近 20 条，`kind:'timeout-user-action'`）并在 `sectionText()` 动态注入「### 待处理的超时策略提示与用户干预（最高优先级，必须执行）」；`star_report` 未开放 `intervene` 与 `confirm-host`，开放 `timeout_action`（`channel:'star_report'` 归 `lead`）；`ack_intervention` / `finish_run` 清理队列；TO-05/27~33/35/TO-UI/TO-09 自动化通过。
- **事件级清理**：恢复计时类动作与 stage 离开 overdue 时清除 `userPriority`/`disposedByLead`，保证下一次自然超时仍可被主 Agent 队列接管。
- **与 429 冷却联动（已实现并定稿，TO-LINK-01/04）**：用户手工 `intervene` 与 HTTP `timeout_action` 用户通道直接调用 `timeoutPushIntervention` 入 `pendingInterventions`，不受 429 冷却抑制；只有插件超时告警/自动升级类提示在冷却期间经 `timeoutQueueIntervention` 暂缓，冷却结束后由 `timeoutFlushDeferred` 一次性送达。

#### 12.5.6 停止请求与宿主确认分离、后端能力矩阵

【已实现】停止流程分两段：① 发出停止请求 → `requestStatus='requesting'`，显示「请求停止中 / 已发送停止请求，等待宿主确认」，**不等于已停止**；② 宿主确认 → `requestStatus='confirmed'` 才进入确认态并结束超时计时。【事实】宿主确认仅由真实 `subagent/end` 事件（`timeoutHandleSubagentEnd`）或测试导出 `timeoutConfirmHost` 触发，HTTP `timeout_action` 与 `star_report` 均不提供 `confirm-host`；原型「模拟宿主确认停止」按钮未移植插件；未知后端保守按 `external` 展示「停止请求已处理（未确认进程终止）」（TO-06/36~41 自动化通过）。

| 后端 | 能力提示 | 请求中阶段/详情 | 宿主确认后阶段 | 宿主确认后详情 / 倒计时位 | 约束 |
| --- | --- | --- | --- | --- | --- |
| 本地 spawn | 「可强制停止」 | 「请求停止中」/「已发送停止请求，等待宿主确认」 | 「已停止」 | 「宿主已确认进程停止」/「已停止」 | 需宿主确认退出后才显示「已停止」；按钮文案「请求停止（本地 spawn 可强制终止）」 |
| Codex / Claude Code 等外部后端 | 「仅能请求停止，无法确认进程终止」 | 「请求停止中」/「已发送停止请求，等待宿主确认」 | 「停止请求已处理」 | 「宿主确认停止请求已处理（未确认进程终止）」/「未确认进程终止」 | 严禁写「已确认进程停止」或暗示已杀进程；`toStage` 仍返回 `stopped`、样式类 `state-stopped`、按钮禁用语义不变 |

- **一致性要求**：阶段 pill、成员条、成员卡片、tooltip、详情与决策日志对同一成员同一时刻必须口径一致；外部后端确认态全文不出现「已确认进程停止」。

#### 12.5.7 数据字段、状态持久化与恢复

- 【事实】策略参数持久化于 `state.timeout.config`：`timeoutMinutes`（默认 15）、`warningRatio`（默认 0.8）、`disposeMinutes`（默认 2）、`tickMs`（1000）、`customMinutesMin`（1）/`customMinutesMax`（120）；后端 `timeout_config` 合法值保存并持久化，非法值拒绝；UI 保存经 `timeout_config` 写入，恢复默认写回 15/0.8/2，运行中修改仅作用于新计时、不回填已开始成员的 `timeoutMs`/阈值（已定稿；TO-CONFIG、TO-UI-CONFIG-01~03 自动化通过）。
- 【事实】成员级超时状态位于 `state.timeout.byRun[runId].members[name]`：`startedAt` / `timeoutMs` / `remainingMs` / `overdueSince` / `deadlineAt` / `stage` / `requestStatus`（`none` / `requesting` / `confirmed`）/ `backend` / `monitorCanceled` / `disposedByLead` / `userPriority` / `overdueNotified` / `escalated` / `manualNote`。
- 【事实】运行级待处置队列与汇总计数由 `timeoutRefreshRun` 派生于 `state.timeout.byRun[runId]`，用户干预队列复用 `run.pendingInterventions`。
- 【事实】schema v6 不变，是否升级版本号不属 v3.12.0 待确认项；3 项口径已全部定稿、无未决策略项（§12.5.13）。
- 【事实】联动扩展持久化字段：`monitorPaused` / `contextExhausted` / `pauseReason` / `deferredInterventions`（最多保留最近 20 条暂缓提示，按 `kind` 去重），均随 `state.timeout` 落盘；`contextExhausted` 30 分钟 TTL 到期仅清除调度侧超限标记，**不会自动解除成员监控暂停**；用户通过 `extend` / `extend-custom` / `reassign` / `split` / `restore-monitor` / `cancel-monitor` 等显式恢复动作解除暂停时，清除暂停与匹配的 `contextExhausted` 记录，以恢复时刻重置 `startedAt`、`remainingMs` 与旧窗口字段（`overdueSince`/`deadlineAt`/`overdueNotified`/`userPriority`），重新起算一个全新计时周期（TO-LINK-02/03 自动化通过）。
- **恢复语义**：旧 state 缺字段时按默认规则回退、不崩溃；宿主重启或插件重载后从持久化时间重算倒计时，不重复发「超时告警」与「自动升级」；进程内存态的宿主确认等待需如实恢复为「请求停止中」而非臆断「已停止」。

#### 12.5.8 可观测性与决策日志来源标注

- 逐秒更新倒计时、已用百分比、逾期时长、距自动升级倒计时、进度条与阶段 pill；状态色：正常灰/蓝、即将超时琥珀、已超时红、请求停止中蓝、已停止/已取消监控绿灰。
- 决策日志统一写入右侧「编队决策日志」，明确标注来源：`来源：用户`（用户干预）、`来源：主 Agent`（主 Agent 处置）、`系统`（插件提示 / 超时告警 / 自动升级 / 宿主确认）。
- 【事实】汇总计数「共 N 名 · 受监控 M · 待处置 K」按实际活跃受监控数（`!monitorCanceled && requestStatus==='none'`）统计，取消监控/停止确认后实时更新；TO-07/43/44、TO-UI 自动化通过。
- 成员条 tooltip 与成员卡片 title/tooltip 随倒计时同步阶段文案，消除同阶段内滞后。

#### 12.5.9 UI 入口与交互（对齐 `prototype.html`）

| 入口 | 位置 | 交互 |
| --- | --- | --- |
| 「⏱ 超时策略」按钮 | 顶部工具条，与「⚙ 模型与预算」「📜 协作协议」同风格 | 【事实】插件与原型规则弹窗均已落地 7 条规则（第 7 条为 429 冷却/上下文超限联动口径；原型为内存态演示，未新增原型文件）+「原型默认值，最终数值可调」+ **3 个可编辑输入**（`timeoutMinutes` 1–120 整数分钟 / `warningRatio` 50–95 百分比整数 / `disposeMinutes` 1–30 整数分钟）与「保存」「恢复默认」：非法输入就地提示且不发请求，保存经 `timeout_config` 通道并同步规则说明与当前配置文案（含「新配置只作用于新计时；已开始的成员沿用原计时」），恢复默认写回 15/80/2；`locale/zh.json` 与 `locale/en.json` 各 40 个 `timeout.*` 键完全对齐；`TO-UI`、`TO-UI-CONFIG-01~03` 自动化验证入口、配置编辑与关闭交互 |
| 超时策略区块 | 实时编队视图「编队总控」与「子 Agent 实时状态」之间 | 【事实】插件已落地子 Agent 超时监控条、待主 Agent 处置队列、汇总计数、后端能力差异提示与当前配置文案（「当前 15 分钟超时 · 80% 即将超时 · 超时后 2 分钟未处置自动升级」「新配置只作用于新计时；已开始的成员沿用原计时」，保存/恢复默认后同步，`TO-UI`、`TO-UI-CONFIG-01~03` 自动化通过）；**原型 6 个演示场景按钮未移植插件（优先真实状态）** |
| 成员条 / 成员卡片 | 本次成员条、子 Agent 实时状态卡片 | 【事实】阶段标签、倒计时、进度条、后端能力提示与「干预」入口已落地；**原型「模拟宿主确认停止」按钮未移植插件**；宿主确认仅由真实 `subagent/end` 事件触发；冷却期成员卡显示 `cooldownHint`「429 冷却中 · 计时继续，提示冷却后送达」，超限暂停态显示阶段「上下文超限 · 监控已暂停」、时间「已暂停」与详情「上下文超限 · 监控已暂停，恢复后重新计时」，中英文 `cooldownHint`/`pausedStage`/`pausedTime`/`pausedDetail`/`pausedNote`/`recoveryNote`/`linkageNote` 7 键对齐（TO-LINK-02 客户端渲染断言通过） |
| 用户干预抽屉 | 点击成员条/卡片「干预」 | 【事实】7 个动作分区与非法自定义分钟校验已落地；关闭清 `drawerId` 与自定义分钟输入（`TO-UI` 自动化通过） |
| 视觉与响应式 | 超时区块局部 `--text-3:var(--text-2)`、`.btn.xs` `min-height:24px` | 【事实】375px `.to-head` 竖排 CSS 契约由 `TO-UI` 自动化断言；375px/1440px 真实浏览器无横向滚动/叠字、小字对比度 ≥4.5:1 与 `.btn.xs` 点击区 ≥24px 仍待手工走查（TO-M01） |

#### 12.5.10 边界与限制（事实）

- 【事实】`SUBAGENT_ACTIVE_TTL_MS = 30 * 60 * 1000` + `SUBAGENT_STALE_GRACE_MS = 60 * 1000`（`index.js` 约 L1702/L1704）只清理 active/预约记录，**不终止仍在运行的子 Agent**。
- 【事实】`report_agent(status:"stopped")` 仅把状态写入运行成员记录，不向宿主发送终止指令；状态上报不能代替进程终止。
- 【事实】用户面板 `intervene` 走 `pendingInterventions`（约 L3414 / L2766），`star_report` 未开放 `intervene`。
- 【事实】本机未安装 `dsh-tool-subagent-control`，插件不能承诺强制终止外部后端，也不得把请求/状态更新表述为已杀进程。
- 【事实】原型 `prototype.html` 内存态演示，不消费真实 `delegation.scheduling`、不连接插件、不发网络请求；其倒计时与「模拟宿主确认停止」仅用于交互评审。
- 【事实】v3.12.0 插件侧以宿主事件/确认能力为准（`subagent/end` 或测试导出 `timeoutConfirmHost`），事件缺失或无法关联时保持 `requesting`，不臆断停止结果；原型 6 个演示场景与「模拟宿主确认停止」仅用于交互评审，未移植插件。

#### 12.5.11 提示词与测试约束（PROMPT-02）

- 【事实】当前 `PROMPT-02` 固定干净 fixture（`tests/delegation-gate.test.mjs`）：`BASE_LEN = 9813`、`HARD_TARGET = floor(9813×0.83) = 8144`、区间 **7900–8100 字符**、**87 行**、干净态实测 **8022 字符 / 87 行**（7900–8100 区间内，降幅 ≥17%、≤9000、≤8144 均通过；较此前文档 7997 字符 +25 字符，7997 / 7729 均为历史实测值）；`promptSection.text()` 与 `starReport({action:"preview"}).promptText` 全文相等；逐项保留 14G.1 的 **17 条旧锚点**并校验「先复用后新建」关键词（`/先复用后新建|优先复用空闲/`、`list_agents`、`send_message`）。**历史 7729 / 7850 口径已由前序「先复用后新建」协议改动更新，属 v3.11 历史口径**（见 v1.16–v1.19 历史记录）；实际运行态 `promptText` 随持久化 state 变化，非固定验收值。
- 【事实】v3.12.0 `sectionText()` 静态协议文本仅标题 `v3.11 · 自动启用` → `v3.12 · 自动启用`（**+1 字符**），其余静态协议文本零增删；超时提示/用户干预不写入静态段，仅在 `pendingInterventions` 存在时动态注入「### 待处理的超时策略提示与用户干预（最高优先级，必须执行）」，`ack_intervention` / `finish_run` 后移出；`PROTOCOL-CONTRACT` 校验 `package.json` 次版本、`PROTOCOL_VERSION = '3.12'`、标题与旧版本互斥；`TO-09/47-49`（`tests/timeout-strategy.test.mjs`）与 `PROMPT-02`/`PROTOCOL-CONTRACT`（`tests/delegation-gate.test.mjs`）均通过；联动策略落地后 PROMPT-02 8022 字符 / 87 行、静态协议文本与 `PROTOCOL_VERSION '3.12'` 均不变（`index.js` 保持 LF）。
- 【事实】`npm test` 全量 **118/118 通过**（v1.23 / v3.12.0 历史基线，当前全量见头表 135/135）：主 `node --test` 100 条 = regression 28 + delegation-gate 37 + finish-attribution 1 + task-mirror 9 + reuse 7 + timeout-strategy 18；另 `constitution` 7/7、`constitution-ui` 8/8、`playbook-style` 3/3；原 115 条基线零回归 + 联动新增 3 条（`tests/timeout-strategy.test.mjs` 的 `TO-LINK-01`/`02`/`03`，覆盖 429 冷却叠加与暂缓送达、上下文超限互斥暂停与移出队列、显式恢复重新起算）与历史新增 4 条（`tests/timeout-strategy.test.mjs` 的 `TO-UI-CONFIG-01`/`02`/`03` 3 条（合法 payload、12 组非法值零请求、恢复默认与新计时语义）与 `tests/reuse.test.mjs` 的 `REUSE-READABLE` 1 条；历史审查阻塞项跨会话/跨根可续接成员缓存污染 `sectionText`/`starReportText` 已修复，`reuse` 共 7 条含 `REUSE-SCOPE`/`REUSE-NO-EXEC` 2 条；`TO-UI` 补强 Esc 关闭抽屉与已处置队列文案一致断言、`client.js` Esc 依赖同步修复，合计新增 7 条；`timeout-strategy` 共 18 条；历史 v3.11.0 93/93、v1.21 111/111 与 v1.22 115/115 见 §11.11 与本表历史记录）。只读代码审查（`scope=uncommitted`）通过，**0 blocker / 0 high**；审查器提示 diff 截断，后端一致性由 118/118 全量测试补足。

#### 12.5.12 验收标准（可测条款）

可测条款见 §11.12（TO-00~TO-09 与 TO-LINK 全部 `- [x]`）与 `tests/timeout-strategy.test.mjs` 18 条（含 `TO-UI-CONFIG-01~03`、`TO-LINK-01~03`）及 `tests/reuse.test.mjs` 的 `REUSE-SCOPE`/`REUSE-NO-EXEC` 2 条（全量 `npm test` 118/118，v1.23 历史基线；当前全量 135/135），核心已验证项包括：
1. 自然倒计时跨越 80% 与 15 分钟阈值时正确初始化 `overdueSince`/`deadlineAt`，写告警与自动升级日志且仅一次；已用百分比初始 0%、剩余 20% 时 80%。
2. 主 Agent 队列 5 动作执行后移出并写「来源：主 Agent」；催促后显示「已处置 · 不再自动升级」。
3. 用户抽屉 7 动作执行后写「来源：用户」并经 `pendingInterventions` 注入；用户优先级事件级，恢复计时后下一次自然超时仍入队。
4. 停止请求 → 宿主确认分离；本地 spawn「已停止」/「宿主已确认进程停止」，外部后端「停止请求已处理」/「宿主确认停止请求已处理（未确认进程终止）」，不出现「已确认进程停止」越界措辞。
5. 状态汇总、tooltip、决策日志同步；静态 PROMPT-02 基线 7900–8100 / 硬目标 8144 / 干净态实测 8022 字符 / 87 行不击穿；375px/1440px CSS 契约由 `TO-UI` 自动化验证，真实浏览器响应式、对比度 ≥4.5:1 与 `.btn.xs` ≥24px 走查（TO-M01）待手工执行。
6. 规则弹窗 UI 配置编辑：`TO-UI-CONFIG-01` 验证 3 输入与合法 payload（百分比转小数比例）、规则说明与当前配置文案同步；`TO-UI-CONFIG-02` 验证 12 组非法值就地提示且零 `timeout_config` 请求；`TO-UI-CONFIG-03` 验证恢复默认写回 15/80/2 且不改写已开始成员的 `timeoutMs`/`remainingMs`（新配置只作用于新计时）。
7. 429 冷却 / 上下文超限联动（TO-LINK-01~03，TO-LINK-04 为用户手工干预不受冷却抑制的组合场景）：冷却期间计时/日志/去重照常、告警/升级提示暂缓并在冷却结束后一次性送达、不重复不丢失；超限暂停冻结倒计时、移出受监控与待处置队列、阻止自动升级且 TTL 到期不自动解除；显式恢复以恢复时刻重置 `startedAt` 与旧窗口字段重新起算；中英文 7 个联动文案键与原型规则弹窗第 7 条联动口径（内存态演示）对齐。

#### 12.5.13 口径定稿状态（原待确认项已清空）

**3 项口径已全部定稿，无未决策略项**（v1.23，2027-01-01 实跑落地）：

| 项 | 定稿口径与实现状态 |
| --- | --- |
| 超时数值 UI 编辑 | **已定稿并落地（v1.22，原值保留）**：规则弹窗 3 输入 + 保存/恢复默认，非法零请求，运行中修改仅作用于新计时 |
| 运行中修改参数生效时机 | **已定稿并落地（v1.22，原值保留）**：新配置只作用于新计时；已开始的成员沿用原计时 |
| 429 冷却 / `contextExhausted` 与超时监控的叠加或互斥 | **已定稿并落地（v1.23）**：429 冷却（60 秒）叠加不互斥——冷却期间按真实时间计时、写日志与去重标记，仅暂缓超时告警/升级类 `pendingInterventions` 注入（用户手工 `intervene` 不受影响），冷却结束后一次性送达暂缓提示、不重复不丢失，UI 提示「429 冷却中 · 计时继续，提示冷却后送达」；`contextExhausted`（30 分钟 TTL）互斥由超限接管——阶段「上下文超限 · 监控已暂停」、冻结倒计时、移出 `summary.monitored` 与待处置队列、阻止自动升级并持久化 `monitorPaused`/`contextExhausted`/`pauseReason`/`deferredInterventions`，TTL 到期不自动解除暂停，用户改派/延长/恢复计时等显式动作恢复时清除暂停与匹配超限记录，以恢复时刻重置 `startedAt` 与旧窗口字段重新起算（TO-LINK-01/02/03 自动化通过，TO-LINK-04 组合场景见 14I）。 |

> **已落地 / 已定稿、不再列为待确认**：超时数值 UI 编辑已开放（`client.js` 与 `prototype.html` 规则弹窗 3 输入 + 保存/恢复默认、范围校验、非法零请求、规则说明与当前配置文案同步、恢复默认 15/80/2、locale 各 40 键对齐；TO-UI-CONFIG-01~03）、运行中修改参数仅作用于新计时（已定稿，已开始的成员沿用原计时）；协议文本注入策略（仅标题 +1 字符，超时提示/用户干预动态注入 `pendingInterventions`，PROMPT-02 7900–8100 / 8144 / 干净态实测 8022）；持久化字段与恢复口径（`state.timeout`，schema v6 不变，重启追平不重复告警/升级）；宿主确认能力（仅真实 `subagent/end` 事件或测试导出 `timeoutConfirmHost`，HTTP 与 `star_report` 均无 `confirm-host`，未知后端保守按 `external` 展示「停止请求已处理（未确认进程终止）」）。联动口径落地同步新增中英文 7 个 `timeout.*` 键与原型规则弹窗第 7 条（内存态演示，未新增原型文件），`index.js` 保持 LF，PROMPT-02 8022 字符 / 87 行、静态协议文本与 `PROTOCOL_VERSION '3.12'` 不变；另 375px/1440px 真实浏览器响应式、对比度与点击区属待手工执行（TO-M01），非待确认口径。

#### 12.5.14 版本与变更记录

| 文档版本 | 日期 | 变更摘要 | 对应实现/原型 |
| --- | --- | --- | --- |
| v1.24 | 2027-01-02 | 新增全局视图增量（星阵面向所有工作区对话）：G10、§4 全局视图/工作区归属/会话归属术语、§5.1/§5.2、FR-06-17、FR-08-18~23、FR-09-01/04、FR-12-05、FR-14-09、FR-19、§8.1/§8.2（run `workspaceId`/`workspaceName`、`globalView`）、§9.1（`globalView` 结构）、§9.3/§9.4 说明、§11.13 验收清单、§12.6 实现记录；`currentRunId`/`roster` 会话归属语义保留，不再限制面板可见范围；不新增动作，schema v6 不变 | 已合入 main（`cb8ecb3`，2027-01-02，PR #3 全局视图主提交 / PR #4 GV-01 首修 + codex-review 增强 / PR #5 mainModelOf 边界修复）；`tests/global-view.test.mjs` GLOBAL-01~05 与 `tests/global-view-ui.test.mjs` GV-01~06 已实跑通过（GV-01~GV-13 全部通过，main 逐文件 135/135）；GV-M01 待执行；用例映射见 `测试用例.md` §14J |
| v1.23 | 2027-01-01 | 定稿最后一项联动口径并同步 118/118：429 冷却与超时监控叠加不互斥（计时/日志照记、提示暂缓并冷却后一次性送达，用户手工 intervene 不受抑制）、`contextExhausted` 互斥暂停并移出队列（TTL 到期不自动解除，显式恢复以恢复时刻重新起算）；新增 FR-18-11、§11.12 TO-LINK、D-26 ⑥ 与 §12.5.3/7/9/12/13 定稿表述，§12.5.13「3 项口径已全部定稿，无未决策略项」；`npm test` 118/118（timeout-strategy 18，新增 TO-LINK-01/02/03；原 115 条零回归），PROMPT-02 8022 / 87 行、`PROTOCOL_VERSION '3.12'` 与静态协议文本不变，`index.js` LF；locale 中英文新增 7 键，原型规则弹窗新增第 7 条联动口径（内存态演示） | v3.12.0 已实现（package 3.12.0 / `PROTOCOL_VERSION '3.12'` 不变） |
| v1.22（历史，保留原值） | 2027-01-01 | 放开超时数值 UI 编辑并同步最新验收口径：`client.js` / `prototype.html` 规则弹窗 3 输入 + 保存/恢复默认（1–120 整数分钟 / 50–95 百分比整数 / 1–30 整数分钟；非法零请求；规则说明与当前配置文案同步；恢复默认 15/80/2；locale 各 40 键对齐）；运行中修改作用于新计时已定稿；§12.5.13 仅余「建议（待确认，未实现）」1 项；`npm test` 115/115（timeout-strategy 15，新增 TO-UI-CONFIG-01~03）、PROMPT-02 干净态实测 8022 字符 / 87 行；只读审查 0 blocker / 0 high | v3.12.0 已实现（package 3.12.0 / `PROTOCOL_VERSION '3.12'` 不变；原 111 条零回归） |
| v1.21（历史，保留原值） | 2027-01-01 | 把 v3.12.0「超时策略」同步为已实现：文档头/阅读约定、FR-18 各条状态与边界、§7.6、§11.12 TO-00~TO-09 全部勾选、D-26 事实台账、§12.5 全节落地与 PROMPT-02 当前基线（7900–8100 / 8144 / 实测 7997，仅标题 +1 字符、动态注入 pendingInterventions）；`npm test` 111/111（含审查修复后新增 `REUSE-SCOPE`/`REUSE-NO-EXEC` 2 条） | v3.12.0 已实现（package 3.12.0 / `PROTOCOL_VERSION '3.12'`；`tests/timeout-strategy.test.mjs` 12 条 + `tests/reuse.test.mjs` 2 条） |
| v1.20 | 2027-01-01 | 新增 v3.12.0「超时策略」规划规格：版本状态、FR-18、§7.6、§11.12、D-26、§12.5；参数/状态机/主 Agent 队列/用户干预/停止与确认/后端矩阵/数据字段/可观测性/UI/边界/PROMPT-02/验收/待确认；同步 FR-17-01 原型行数与 FR-17-04 | 唯一原型 `prototype.html` 已验收（3600 行）；插件实现待 v3.12.0 |
| v1.19 | 2026-12-31 | 同步 `424f7e7` 已提交并推送；P0 PROMPT-02 固定 fixture 9813→7729、GATE-14/15、SCHED-02、SESS-CONC-01/02/PANEL、UNOWNED-01；主口径 66/66 | v3.11.0 已实现 |
| v1.13–v1.18 | 2026-12-31 | v3.11.0「高效调度」从规划到实现与验收修复记录 | v3.11.0 已实现（历史版本记录保留） |

### 12.6 全局视图增量实现记录（2027-01-02；已合入 main `cb8ecb3`，PR #3/#4/#5）

- **定位**：星阵是面向所有工作区对话的全局编排看板；面板默认且唯一为全局视图，跨所有工作区展示所有 `running` 对话及其主/子 Agent、任务板与决策日志，不再提供「单对话视图」模式。
- **数据契约（`index.js`，已落地）**：`view()` / `stateView()` / `GET /state` 新增派生增量字段 `globalView`（不受 sessionId 投影裁剪，`globalViewOf()` 约 L3862，`stateView()` 的 `globalView` 字段约 L3970）：`runs`（所有 `status==='running'` 的 run：`id`、`sessionId`、`workspaceId`、`workspaceName`、`goal`、`status`、`playbookName`、`createdAt`、`updatedAt`、`agents`、`tasks`、`logs`（每运行最近 20 条，`GLOBAL_VIEW_RUN_LOG_LIMIT`））、`tasks`/`agents`/`logs`（各自字段 + `runId`、`sessionId`、`goal`、`workspaceId`、`workspaceName`）、`workspaces`（`[{id,name,runCount}]`，按 run 出现顺序聚合）、`counts`（`{runs,tasks,agents,runningAgents,workspaces}`，`runningAgents` 只计 `status==='running'` 的子 Agent）；`logs` 跨运行按 run `updatedAt` 倒序、同一运行内倒序取最近，最多 80 条（`GLOBAL_VIEW_LOG_LIMIT`）；`normalizeRun` 保留 `workspaceId`/`workspaceName`（各 `clip` ≤120，默认 `'default'` / `'默认工作区'`；`start_run` 按「显式字段 > `workspaceHint` > 宿主上下文 `exec.agent.session`（只读尝试）> 默认值」采集，仅有名称时生成 `ws-<slug>` 稳定 ID；`resolveRunWorkspace` / `collectWorkspaceFromExec` 约 L554-582）；`globalViewOf` 为纯函数、不修改原数组并已导出。
- **前端（`client.js`，已落地）**：全局视图唯一模式（`renderLiveProto()` 在 `hasGlobalView` 时仅渲染全局视图、旧单运行实时区 `display:none`，`globalView` 缺失时回退既有 `currentRunId`/`active` 视图）；对话卡片（`renderGlobalConversationCard()`）、工作区/对话筛选（`renderGlobalBar()`）、卡片聚焦与「查看工作区内全部对话」「查看全部工作区」重置、聚焦详情；任务板 6 列「所属对话 | 任务 | 状态 | 负责人 | 使用模型 | 依赖 / 写范围」（`renderTasksProto()` 全局分支，约 L2462）；右侧决策日志单行工作区/对话标签（`renderInspector()`，约 L2593）；保留顶部功能 tab 与方法论库/宪法编辑等既有交互。
- **不变量**：`currentRunId` / `roster` / `selectViewRun` / `sessionScopedTeamView` 等会话归属与写入/上报隔离语义不变，锁死既有断言；`star_report` 动作仍 16 个；HTTP 动作不新增；schema v6 与 `package.json` 3.12.0 不变。
- **验收状态**：`tests/global-view.test.mjs`（后端，GLOBAL-01~05）与 `tests/global-view-ui.test.mjs`（前端，GV-01~06）均已落地并合入 main（`cb8ecb3`，2027-01-02，PR #3/#4/#5）。main 上 12 个测试文件逐文件实跑 **135/135 通过、0 失败**（118 基线零回归 + `global-view` 5 + `global-view-ui` 6 + `session-scope` 6），GV-01~GV-13 全部通过（见 §11.13 与 `测试用例.md` 第 14J 节 GV-* 用例）；GV-M01 真实多工作区手工走查待执行。
- **剩余边界/待确认**：`index.js` 源码注释标注「v3.13 全局视图」，而 `package.json` 仍为 3.12.0、`PROTOCOL_VERSION '3.12'`，版本号口径待确认；真实多工作区端到端走查（GV-M01）待执行；工作区归属从宿主上下文采集的具体字段（`session.workspaceId` / `workspace.{id,name}` / `agent.workspaceId` 等）为只读尝试、缺失回退默认值；`测试用例.md` 第 14J 节 GV-01~GV-13 编号与 `tests/global-view-ui.test.mjs` 文件名内 GV-01~06 粒度不同，映射以 14J 为准（自动化已全部通过）。

*v1.24（2027-01-02）同步全局视图增量（星阵面向所有工作区对话）：§2.1 G10、§4 术语、§5.1/§5.2、FR-06-17、FR-08-18~23、FR-09-01/04、FR-12-05、FR-14-09、FR-19、§8.1/§8.2、§9.1、§9.3/§9.4、§11.13、§12.6、§12.5.14 与文末版本记录已更新；该增量已合入 main（`cb8ecb3`，2027-01-02，PR #3 全局视图主提交 / PR #4 GV-01 首修 + codex-review 增强 / PR #5 mainModelOf 边界修复），main 逐文件实跑自动化 **135/135 通过、0 失败**（118 基线零回归 + `global-view` 5 + `global-view-ui` 6 + `session-scope` 6）；GV-M01 真实多工作区手工走查待执行。*

*本文档当前基于 v3.12.0「超时策略」+ v1.24 全局视图增量已合入 main（`cb8ecb3`，2027-01-02，PR #3/#4/#5）的已实现状态（package 3.12.0 / `PROTOCOL_VERSION '3.12'`；全量自动化 **135/135** 通过、0 失败（main 逐文件实跑，2027-01-02）= v3.12.0 基线 118/118（主 `node --test` 100 = 28 + 37 + 1 + 9 + 7 + 18；另 7 + 8 + 3）零回归 + 新增 `global-view` 5 + `global-view-ui` 6 + `session-scope` 6；v3.12.0 时点 118/118 的组成（原 115 条零回归 + 联动新增 3 条 `TO-LINK-01~03`，历史新增 4 条 `TO-UI-CONFIG-01~03` 3 条 + `REUSE-READABLE` 1 条与 `REUSE-SCOPE`/`REUSE-NO-EXEC` 2 条保留）为历史基线；GV-M01 真实多工作区手工走查待执行）；PROMPT-02 固定 fixture 7900–8100 / 硬目标 8144 / 干净态实测 8022 字符 / 87 行，17 条旧锚点全保留，静态 `sectionText()` 仅标题 +1 字符且超时提示/用户干预仅动态注入 `pendingInterventions`，`index.js` 保持 LF；超时数值 UI 编辑、运行中修改仅作用于新计时与 429 冷却 / `contextExhausted` 和超时监控联动策略均已定稿落地（3 项口径已全部定稿，无未决策略项；仅 TO-M01 待手工执行）；原型 6 个演示场景未移植插件，原型规则弹窗新增第 7 条联动口径（内存态演示，未新增原型文件））编写；以下为历史版本记录：2026-12-31 的 v3.11.0 提交 `424f7e7`（`36d8b15` 后续收尾修复，已推送 `origin/release/v3.7.0`）与原型实测状态（历史基线）；v1.19 记录 `424f7e7` 已提交推送、主口径 **66/66**（regression 28 + delegation-gate 37 + finish-attribution 1）、`npm test` 75+7+8+3（93/93）、活体 `protocolVersion: 3.11`、`promptText: 7889`、`storage ok`；v1.18 记录工作树阶段的 GATE-14/15 fixture 归属、SCHED-02、SESS-CONC-01/02/PANEL、UNOWNED-01、PROMPT-02 固定 fixture 与进程级并发/冷却语义；历史 v1.17 记录 `36d8b15` 已提交推送、`protocolVersion: 3.11`、活体 `promptText: 7889`（实际运行态）；v1.16 记录多会话严格归属、并发预约与清理、GATE-16~19、PROMPT-02 固定 fixture 9813→7729（减 2084 / 21.24%，≤7850）与旧版本断言参数化；历史 61/61 口径保留；历史 [v1.15] 同步 `4aff96b` 多会话运行隔离（RUN-01~03、HIGH-1、LOW-1）与 SCHED-01、54/54（regression 25 + delegation-gate 29）口径保留；v1.14 记录宪法面板编辑与恢复默认（新动作 `update_constitution` / `reset_constitution`、`view.constitutionModified` 派生字段、面板「方法论库」编辑弹窗与恢复默认按钮；FR-01-03/FR-12-01/FR-16-06、§3.2、§8.2、§9.3/9.4、§11.2 与测试用例 14H 同步更新；后端自动化 `tests/constitution.test.mjs` 7 条（CONST-01~07）已通过，前端 `tests/constitution-ui.test.mjs` 8 条（CONST-UI-01~08）已通过（8/8，2026-12-31），真实面板手工走查待执行）。v1.13 将 v3.11.0「高效调度」从规划同步为已实现：§2.1 G9、§5.1、FR-01-09/11/12/13、FR-06-06/13/16、FR-07-04、FR-08-05/17、FR-16-07、§8.2、§9.4、§10、§11.11、D-03/D-17/D-20/D-25、§12.3、§12.4 与测试用例 14G 均已更新；v1.13 时自动化在隔离提交 `1ef14e7` 实跑 48/48（历史口径）；`36d8b15` 为 **61/61**，历史 `4aff96b` 为 **54/54**（regression 25 + delegation-gate 29）；PROMPT-02 固定 fixture 实测 7729 字符，较干净 fixture 基线 9813 降 2084 字符 / 21.24%（≤9000、降幅 ≥20%、≤7850 均通过），实际运行态 `promptText` 随持久化 state 变化（本机当前 GUI state 只读观测约 8007 字符，非固定验收值）；工作区其他并行任务（TASKS-01/02、MIRROR-01~09）不属于本版计数。v1.12 记录当日较早的规划状态（当时实现基线 v3.10.1、39 条自动化；提示段只读基线 9876 字符、目标 ≤7900/≤9000），该规划已实现，历史规划记录与目标保留在 §12.4 与测试用例 14G.1。v1.11 记录 v3.10.1 预算校验与错误提示修复（D-24：服务端 `strictInt()` 严格校验 `budgetK`/`maxAgents`/`maxConcurrent`，非法返回精确错误且不提交/不写盘/不部分落库；客户端 `budgetErrorOf()` 预校验、0 次 POST；输入 `step:1`/`aria-label` 与范围/单位提示；弹窗内 `.mt3-err.mtp-modal-err`（`role="alert"`）错误区；`openPolicy()` 清空旧错误、轮询保留错误；409 最多自动重试一次并保留草稿；当时自动化 `BUDGET-04~06`、两文件 39/39 通过；真实浏览器走查待执行）。v1.10 记录 v3.10.0 左侧菜单图标修复（FR-14-01、D-23）；v1.9 记录 v3.10.0 预算策略保存修复（FR-07-04/05、D-22）；v1.8 记录 v3.10.0 智能模式方法论策略（`methodologyPolicy` 三策略、旧 `bindPlaybookByDefault` 兼容映射与同步、`update_policy` / `start_run` 行为、提示段 v3.10 锚点与三策略说明、面板三选项下拉、`protocolVersion:"3.10"`、运行策略快照）；v1.7 记录 v3.9.0 调度加固（委派就绪硬门禁、前置委派指令、429 感知调度、面板成员隔离与 0 子 Agent 告警）；v1.6 记录 v3.8.0 运行时委派硬门禁与 `star_report` 原生上报工具（16 个动作）；v1.5 记录 v3.7.0 模型与预算策略弹窗插件落地部分。门禁只覆盖已列出的工具名/模式，未知工具与 `mcp__*` 写操作默认放行；运行时调度剩余边界见 D-20；预算修复见 D-24；智能模式行为边界见 D-21；v3.11.0 原规划台账 D-25 已关闭（保留历史）。v1.20（2027-01-01，历史规划）新增 v3.12.0「超时策略」规划规格（FR-18、§7.6、§11.12、D-26、§12.5），基于已验收的唯一原型 `prototype.html`，当时全部标注「规划」、实现基线仍为 v3.11.0；**v1.21（历史，2027-01-01）已把该规划同步为 v3.12.0 已实现并同步口径至《测试用例.md》14I 与 PRD v1.21（当时 111/111、实测 7997）**；**v1.22（历史，2027-01-01）放开超时数值 UI 编辑并同步 115/115、PROMPT-02 8022 与当时 §12.5.13 仅余 1 项建议（待确认，未实现）**；**v1.23（2027-01-01）定稿最后一项联动口径、同步 118/118 与 §12.5.13「3 项口径已全部定稿，无未决策略项」**。代码变更后应同步更新第 6、8、9、12 节及对应测试用例。*
