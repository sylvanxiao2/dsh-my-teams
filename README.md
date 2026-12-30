# 星阵（my-teams）· v3.7 动态编队协议

星阵（英文名 Star Formation，包名/路由沿用 `my-teams`）让主 Agent 根据用户目标实时组建 AI 团队：**对话中自动启用，不需要 @ 团队、@ 成员，也不需要用户写出团队名或成员名**；通用工作宪法始终生效，按行业识别 → 标准库 → 方法论匹配 → 角色卡 → 子 Agent 派发与验收的顺序执行。v2 静态名册仅作为可选兼容能力保留。

## 核心机制

- **通用工作宪法（8 条）**：无条件写入所有子 Agent 的角色卡，自由编队同样生效，是团队最低行为契约。
- **自动启用（v3.3 新增）**：注入的系统提示最高优先级声明——主 Agent 对每次需要实际交付的请求默认直接执行动态编队，自行完成行业识别、标准匹配、方法论选择、任务拆解、成员命名与编队；不得要求用户 @ 或写出任何名字。仅当用户明确说「不需要团队 / 只要简短回答 / 不要创建子 Agent」时才跳过；简单闲聊或单步事实问答可简短直接回答。
- **可见启用标记与自动留痕（v3.3 新增）**：主 Agent 每次实际启动编队时，必须在创建第一个子 Agent 前的用户可见回复开头输出一行 `星阵已启用 · 本次编队：N 名成员（角色1 / 角色2 / …）`，不能只写在内部思考里；同时先调用 `start_run` 再调用 `log_decision` 写入编队决策，使「星阵」面板出现对应运行与日志；未创建子 Agent 的简单问答不输出该标记。
- **编程后自动只读代码审查（v3.4 新增）**：编程任务（新增或修改代码、脚本、配置、补丁）完成并验证后，主 Agent 检查自研代码审查插件 `dsh-plugin-codex-review`。未安装时先询问是否安装并用它做只读审查，用户明确同意后才安装、启用并重载；已安装且已启用时，仅当会话权限为 `danger-full-access`（完全权限）或更高才直接调用 `codex_review_start`，若为 `workspace-write`、`read-only`、其他较低权限或无法确认权限，则先询问用户是否使用该插件做只读审查，明确同意后才调用。自动调用只使用 `codex_review_start` 并轮询 `codex_review_status`，不自动修复、提交、推送、合并或跳过；发现 blocker/high 问题汇报用户并询问是否修复。
- **同一会话多次运行与运行中动态调整（v3.5 新增）**：每次需要实际交付的请求都新建一次运行；目标发生实质变化时先 `finish_run` 再 `start_run`；同一运行内目标调整或收到用户干预时，主 Agent 必须重新规划，并通过 `report_agent`（同名更新 / 新名增补 / `status:"stopped"` 缩编）与 `sync_tasks` 同步成员、模型和任务，不能只写日志。
- **强制并行委派与成员隔离（v3.6 新增）**：可并行的独立子任务必须在同一条助手消息中一次性发起全部 `subagent` 调用（至少 2 名），主 Agent 只做拆解、协调、集成、验收与沟通，不得独自包揽实现而让子 Agent 空闲；会话中历史保留的「可续接」子 Agent 默认空闲、不计入本次团队，每次运行须重新创建或明确续接并绑定；只有实际执行的成员才能上报 `running`，空闲/等待须如实上报。该约束仍是提示词级，不能强制宿主或模型执行。
- **行业识别与标准确认**：`match_standard` 先判断行业并查标准库（8 条内置工作索引 + 用户已确认标准）。库内未命中时，主 Agent 用 `web_search` / `web_fetch` 检索权威标准，先 `propose_standard` 提交草案到面板「待确认标准草案」，**用户明确确认后**才可用 `confirm_standard`（`draftId` + `confirmed: true`）入库。
- **方法论库（Playbooks）**：6 套内置方法论 + 自定义方法论，按目标关键词自动匹配；置信度不足时自由编队。`role_card` 合成宪法 + 方法论原则 + 适用标准 + 角色职责 + 交付物 + DoD。
- **实时看板**：主 Agent 通过本地 HTTP 路由上报运行、子 Agent、任务板与决策，面板展示模型档位、并发、写范围与日志。演示模式下的插话会真实改变本地演示编队；真实运行的 `intervene` 会写入待处理干预队列并在主 Agent 下一次模型请求的系统提示中注入，主 Agent 通过 `pending_interventions` 轮询、执行后调用 `ack_intervention` 确认；实际是否改变编队仍取决于主 Agent 遵循协议（详见 PRD 第 12 节 D-16）。
- **模型与预算策略弹窗修复（v3.7 新增）**：预算上限、最大子 Agent、最大并发可正常编辑保存（修复打开弹窗后轮询覆盖草稿的问题）；三档模型档位改为从 DSH 实际模型目录下拉选择（`modelController.catalog`），不再手填模型 ID。Host 启用子 Agent 模型选择时只允许 `subagentModelSelection.allowedRoutes` 白名单内的路由，校验失败禁止保存；Host 未启用时仍可查看完整目录并保存档位偏好，但提示词明确要求主 Agent 不要向 `subagent` 传 `provider/model/reasoning_effort`，子 Agent 继承父 Agent 路由。提示词按 Host 实际状态生成，避免在未启用时误导模型。角色/成员偏好、模型范围、预算护栏等原型规划项仍未落地到插件，详见 PRD D-18。
- **运行护栏**：`maxAgents` 服务端硬上限；`maxConcurrent`、`budgetK` 为提示词建议值；`bindPlaybookByDefault` 开启时 `start_run` 必须绑定 `playbookId`。`modelTiers` 在 Host 启用子 Agent 模型选择时由提示词引导主 Agent 显式传给 `subagent`，未启用时仅保存为偏好并在提示词中标注尚未生效。
- **v2 兼容**：静态名册、单队/多队激活、导入导出、`@提及` 全部保留；已激活名册只在用户显式写出 `@TeamName` / `@member-name` 时参与路由，其余请求一律走自动动态编队；`import` 导入名册时保留 v3 策略/标准/方法论/运行记录；`reset` 需 `confirm: true` 二次确认。

## 管理面板

左侧栏点击「星阵」进入（面板标题「星阵」，副标题「AI 动态编队 · 自动启用 · 实时可观测」），顶栏与页面布局对齐 `prototype.html`：左侧为页面区，右侧常驻「编队决策日志」与干预输入框。

| 标签 | 内容 |
| --- | --- |
| 实时编队 | 目标横幅、5 项指标（存活子 Agent / 任务进度 / 模型档位 / 累计 Token / 预算消耗）、编队总控、子 Agent 卡片（状态/任务/模型档位/用量/写范围）；内置「播放编队演示」「暂停」「重置」，支持向团队插话干预（演示与真实运行均可） |
| 任务板 | 共享任务板表格：任务、状态、负责人、使用模型、依赖与写范围 |
| 蓝图与历史 | 6 套内置方法论 + 自由编队的可选蓝图卡片；历史团队运行列表与「运行报告」弹窗（目标、决策、子 Agent、任务板、日志） |
| 标准库 | 行业识别（可手动指定行业）、待确认标准草案（确认/驳回）、已确认标准库、手动新增标准 |
| 方法论库 | 查看宪法、浏览内置与自定义方法论、预览角色卡、新建/删除自定义方法论 |
| 静态名册 | v2 团队激活/停用、@提及复制、JSON 导入导出、恢复默认（二次确认） |

顶栏右侧提供「⚙ 模型与预算」弹窗（`maxAgents`、`maxConcurrent`、`budgetK`、默认方法论策略、三档模型路由）与「＋ 新建团队」弹窗（目标输入、方法论选择、快速目标、启动编队）。

## 原型预览

`prototype.html` 是独立的高保真交互原型，直接用 Chrome / Edge 打开即可（不依赖 DSH 运行环境）。它包含完整 6 个页面与弹窗、两套可播放的演示脚本（软件开发 / 市场调研）以及可点击的筛选、搜索、确认、导入导出、插话干预等交互：

- 实时编队：目标横幅、5 项指标、子 Agent 卡片、详情弹窗、演示播放 / 暂停 / 重置、插话干预（切换经济档、增补安全审查、暂停 / 恢复扩编）。
- 任务板：状态筛选、关键词搜索、任务表格。
- 蓝图与历史：7 张可选蓝图、3 条历史运行与运行报告弹窗。
- 标准库：行业识别与手动切换、草案确认 / 驳回、已确认标准移除、手动新增。
- 方法论库：通用工作宪法、6 套内置 + 自定义方法论、角色卡预览、新建 / 删除自定义方法论。
- 静态名册：激活开关、@ 团队 / 成员复制、JSON 导入导出、恢复默认（二次确认）。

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

`GET /plugins/my-teams/state` 另外返回 `playbooks`、`standards`、`industries` 与 `promptText`（当前注入的系统提示全文）。

## 本地 HTTP 路由

仅允许本机来源（`localhost` / `127.0.0.1` / `::1` / 本地 socket 地址）访问：路由级 `auth` 采用函数型 `WebAuthenticationRule`（校验 Origin/Host/Sec-Fetch-Site），handler 内 `trusted()` 再兜底一次。写类动作支持 `baseUpdatedAt` 乐观并发检查，冲突返回 409；持久化使用文件锁 + 临时文件原子重命名，状态中的 `storage` 字段反馈最近一次落盘结果。

### `GET /plugins/my-teams/state`

返回完整状态、派生视图与 `promptText`。

### `POST /plugins/my-teams/state`

保存整份状态，请求体 `{ "state": {...}, "baseUpdatedAt": "..." }`（兼容裸状态对象）。

### `POST /plugins/my-teams/team`

返回 `{ ok, message, state }`。主要 `action`：

| 分类 | `action` | 参数 |
| --- | --- | --- |
| 只读 | `list` / `preview` / `v3` | — |
| 匹配 | `match_playbook` / `match_standard` | `goal`, `workspaceHint`, `industryId` |
| 标准 | `propose_standard` | `standard`（需 `id`, `name`, `source`/`url`, `principles`/`checklist`） |
| 标准 | `confirm_standard` | `draftId`, `confirmed: true`（须已存在待确认草案） |
| 标准 | `add_standard` | `standard`（面板手动新增，用户直接确认） |
| 标准 | `reject_standard` / `delete_standard` | `id` |
| 角色卡 | `role_card` | `playbookId`, `roleName`, `goal`, `standardIds` |
| 运行 | `start_run` | `goal`, `playbookId`, `autoMatch`, `industryId` |
| 运行 | `report_agent` | `runId`, `name`, `role`, `task`, `model`, `effort`, `status`, `tokens`, `scopes` |
| 运行 | `sync_tasks` | `runId`, `tasks`（`team_task_list` 快照数组，作为任务板镜像的首选同步方式） |
| 运行 | `report_task` | `runId`, `id`, `title`, `status`, `owner`, `model`, `dep`, `scope`（兼容单条更新） |
| 运行 | `log_decision` / `intervene` / `finish_run` | `runId`, `text` / `summary` |
| 运行 | `pending_interventions` | `runId?`（只读；返回待处理干预队列） |
| 运行 | `ack_intervention` | `runId?`, `id?`（缺省确认全部待处理干预） |
| 方法论 | `save_playbook` / `delete_playbook` | `playbook` / `id` |
| 策略 | `update_policy` | 策略对象 |
| v2 名册 | `create_team` / `update_team` / `delete_team` / `activate` / `deactivate` / `set_mode` / `import` / `reset` | 见 v2 名册约定；`reset` 需 `confirm: true` |

调用示例（`<GUI端口>` 取本场对话已知的 GUI 地址端口）：

```bash
curl -s -X POST http://127.0.0.1:<GUI端口>/plugins/my-teams/team \
  -H "content-type: application/json" \
  -d '{"action":"match_standard","goal":"做一个面向欧盟用户的健康数据 App"}'
```

## 技术实现

- `index.js`：`apply(ctx)` 在 `ctx.inject(['webServer', 'systemPrompt'])` 中注册两条 exact 路由与 `systemPrompt.section`；`sectionText()` 是注入文本与 UI 预览的唯一来源。
- `client.js`：`window.__ModuleLoader__.load` 客户端包，通过 `ctx.slots.inject('sidebar.panellist', ...)` 与 `ctx.slots.inject('main', ...)` 注册面板，内置中英文兜底文案。
- `locale/zh.json`、`locale/en.json`：插件管理器展示元数据。
- `package.json`、`cordis.patch.yml`：声明扩展点与客户端入口。

## 产品文档

- [`PRD.md`](./PRD.md)：产品需求文档 v1.5（基线 v3.7.0 / schema v6），包含用户与场景、FR-01~FR-17 功能需求与验收标准、数据模型、HTTP 接口规格、非功能需求、发布验收清单，以及第 12 节「已修复缺陷、实现边界与风险」（D-01/D-02/D-06 已修复；D-16 说明真实干预链路的残余边界，D-17 说明并行委派协议只能提示词约束，D-18 说明 v3.7.0 模型策略在插件中已落地的部分与仍仅在原型验证的规划项）。
- [`测试用例.md`](./测试用例.md)：与 PRD 功能编号一一对应的测试用例基线，覆盖界面入口、只读匹配、实时编队与演示、任务板、历史、标准确认、方法论、静态名册、策略、上报、接口安全与并发、持久化；`tests/regression.test.mjs` 提供 8 条自动化回归用例（D-01/D-02/D-06/ORCH-01 与 MODEL-01~03），并保留 POL-08~13、PROTO-10~13 的原型验证与 v3.7.0 未落地项待办，未执行用例仍标「待执行」。

## 自动化回归测试

```bash
node --test tests/regression.test.mjs
```

测试使用临时 `USERPROFILE`/`HOME` 与假 `ctx`（捕获路由、系统提示段与假模型服务）在本地 HTTP 服务上运行，不会读写真实 `~/.dsh/my-teams.json`。覆盖：显式方法论启动决策不含「置信度 null」；`intervene` 入队、提示词注入、`pending_interventions` 查询、`ack_intervention` 确认与 `finish_run` 清理；方法论库「选用此方法论」的源码契约（调用 `openNewTeam(currentPb.id)` 打开弹窗、写入 `newPb` 且下拉 `value: newPb`；真实界面走查另见测试用例 `PB-13`）；Host 未启用模型选择时 `/models` 仍返回完整目录且提示词要求不要传模型参数；未启用时预算与模型档位偏好仍可保存；Host 启用时仅白名单路由可用且提示词要求显式传模型参数。

> 文档基线日期：2026-12-30。v3.7.0 已落地插件侧「预算可编辑 + 模型档位真实目录下拉/白名单校验 + 提示词按 Host 状态生成」；角色/成员偏好、模型范围、预算护栏与快捷档位干预仍仅在 `prototype.html` 原型验证（详见 PRD D-18）。代码变更后请同步更新 PRD 第 6、8、9、12 节及对应测试用例状态。
