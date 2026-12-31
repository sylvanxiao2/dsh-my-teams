import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import http from 'node:http'

// 隔离数据文件：导入 index.js 会读写 ~/.dsh/my-teams.json，这里重定向到临时目录。
const tmp = mkdtempSync(join(tmpdir(), 'my-teams-constitution-test-'))
process.env.USERPROFILE = tmp
process.env.HOME = tmp

const mod = await import('../index.js')
const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
const STATE_FILE = join(tmp, '.dsh', 'my-teams.json')

/* ---------- 默认基线（不可变）：与 index.js 中 CONSTITUTION 逐字一致 ---------- */
const DEFAULT_CONSTITUTION = [
  '先读后改：改前先读现状与约定，不凭猜测覆盖。',
  '最小变更：只做范围内必要改动，不擅自扩大或引入无关依赖。',
  '严格边界：只在指定 write_scopes 内写；跨范围先回报。',
  '事实与推断分离：结论可溯源，不确定标「待验证」，不臆造。',
  '结构化汇报：交付给「产出 / 依据 / 未完成或风险 / 待确认项」。',
  '阻塞即上报：权限/依赖/信息缺失立即回报，不静默硬编。',
  '可追溯可回滚：决策与改动留痕；高风险先确认、可回退。',
  '遵循平台原生能力：复用 subagent、共享任务板与投影，不重复造调度器。'
]

/* ---------- 假宿主：无需真实端口服务，只注册 HTTP 路由 ---------- */
const services = {}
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

function readPersisted () {
  return JSON.parse(readFileSync(STATE_FILE, 'utf8'))
}

async function roleCardOf (roleName = 'coder', playbookId = 'software-engineering') {
  const res = await postTeam({ action: 'role_card', roleName, playbookId })
  assert.equal(res.ok, true, `role_card 应成功：${res.message}`)
  return res.roleCard
}

/* ---------- 1. 默认状态 ---------- */

test('CONST-01: 默认初始宪法为 8 条且 constitutionModified=false', async () => {
  const state = await getState()
  assert.equal(Array.isArray(state.constitution), true)
  assert.equal(state.constitution.length, 8)
  assert.deepEqual(state.constitution, DEFAULT_CONSTITUTION)
  assert.equal(state.constitutionModified, false)
  for (const line of DEFAULT_CONSTITUTION) assert.ok(state.promptText.includes(`- ${line}`), `提示段应含默认宪法条目：${line}`)
  const card = await roleCardOf()
  for (const line of DEFAULT_CONSTITUTION) assert.ok(card.includes(`- ${line}`), `角色卡应含默认宪法条目：${line}`)
})

test('CONST-02: validateConstitutionInput 纯函数校验与错误文案', () => {
  const v = mod.validateConstitutionInput
  assert.equal(typeof v, 'function')

  // 合法：trim 后保留「标题：描述」原样；中文/英文冒号均可；空描述允许（只要求标题非空）
  const ok1 = v(['  先读后改：改前先读现状与约定。  ', 'Review: 先评审再合并', '仅标题：'])
  assert.equal(ok1.ok, true)
  assert.deepEqual(ok1.list, ['先读后改：改前先读现状与约定。', 'Review: 先评审再合并', '仅标题：'])

  // 24 条上限边界
  const ok24 = v(Array.from({ length: 24 }, (_, i) => `标题${i + 1}：描述`))
  assert.equal(ok24.ok, true)
  assert.equal(ok24.list.length, 24)

  // 非数组
  for (const bad of [undefined, null, '先读后改：x', 123, { length: 1 }]) {
    const r = v(bad)
    assert.equal(r.ok, false)
    assert.ok(r.message && /宪法/.test(r.message))
  }

  // 空数组 / 超过 24 条
  assert.deepEqual(v([]), { ok: false, message: '至少保留 1 条宪法条目' })
  const r25 = v(Array.from({ length: 25 }, (_, i) => `标题${i + 1}：描述`))
  assert.deepEqual(r25, { ok: false, message: '通用工作宪法最多 24 条' })

  // 空字符串 / 纯空白 / 非字符串条目
  assert.deepEqual(v(['']), { ok: false, message: '第 1 条不能为空' })
  assert.deepEqual(v(['合法：描述', '   ']), { ok: false, message: '第 2 条不能为空' })
  assert.deepEqual(v(['合法：描述', '合法2：描述', 42]), { ok: false, message: '第 3 条不能为空' })

  // 无冒号 / 空标题
  assert.deepEqual(v(['没有冒号的条目']), { ok: false, message: '第 1 条缺少标题（格式：标题：描述）' })
  assert.deepEqual(v(['：只有描述']), { ok: false, message: '第 1 条缺少标题（格式：标题：描述）' })
  assert.deepEqual(v(['合法：描述', '   ：全角空标题']), { ok: false, message: '第 2 条缺少标题（格式：标题：描述）' })
  assert.deepEqual(v(['  : 英文空标题']), { ok: false, message: '第 1 条缺少标题（格式：标题：描述）' })

  // 单条长度：恰好 300 字通过（标题 2 字 + 全角冒号 1 字 + 描述 297 字），301 字失败
  const exact = '标题：' + '字'.repeat(297)
  assert.equal(exact.length, 300)
  assert.equal(v([exact]).ok, true)
  const tooLong = '标题：' + '字'.repeat(298)
  assert.equal(tooLong.length, 301)
  assert.deepEqual(v([tooLong]), { ok: false, message: '第 1 条超过 300 字上限' })
  assert.deepEqual(v(['合法：描述', tooLong]), { ok: false, message: '第 2 条超过 300 字上限' })

  // 首个冒号切分：标题取首个冒号前内容
  assert.equal(v(['A:B:C']).ok, true)
})

/* ---------- 2. update_constitution ---------- */

test('CONST-03: update_constitution 保存自定义宪法（修改/新增/删除）并持久化、同步角色卡与提示段', async () => {
  const custom = [
    '先读后改：改前先读现状与约定，不凭猜测覆盖。',
    '安全第一：任何写入前先确认回滚路径。',
    '小步交付：每次只提交可验证的最小变更。'
  ]
  const res = await postTeam({ action: 'update_constitution', constitution: custom })
  assert.equal(res.ok, true, `应保存成功：${res.message}`)
  assert.equal(res.message, '已保存通用工作宪法。')
  assert.deepEqual(res.state.constitution, custom)
  assert.equal(res.state.constitutionModified, true)

  // GET /state 与持久化文件一致
  const state = await getState()
  assert.deepEqual(state.constitution, custom)
  assert.equal(state.constitutionModified, true)
  const persisted = readPersisted()
  assert.deepEqual(persisted.constitution, custom)
  // 重新 normalize（模拟重新加载）后保留自定义宪法
  const reloaded = mod.normalize(persisted)
  assert.deepEqual(reloaded.constitution, custom)
  assert.equal(mod.constitutionModifiedOf(reloaded.constitution), true)

  // 角色卡与提示段（preview + state.promptText）同步为新宪法
  const card = await roleCardOf()
  for (const line of custom) assert.ok(card.includes(`- ${line}`), `角色卡应含新宪法条目：${line}`)
  assert.equal(card.includes('遵循平台原生能力'), false, '被删除的默认条目不应出现在角色卡')
  assert.equal(card.includes('可追溯可回滚'), false, '被删除的默认条目不应出现在角色卡')

  const preview = await postTeam({ action: 'preview' })
  assert.equal(preview.ok, true)
  for (const line of custom) assert.ok(preview.promptText.includes(`- ${line}`), `提示段应含新宪法条目：${line}`)
  assert.equal(preview.promptText.includes('遵循平台原生能力'), false, '被删除的默认条目不应出现在提示段')
  for (const line of custom) assert.ok(state.promptText.includes(`- ${line}`), 'GET /state 的 promptText 应含新宪法条目')

  // 输入两端空白被 trim 后保存
  const trimmed = await postTeam({ action: 'update_constitution', constitution: ['  边界清晰：范围外先回报。  ', '  Review: 先评审再合并  '] })
  assert.equal(trimmed.ok, true)
  assert.deepEqual(trimmed.state.constitution, ['边界清晰：范围外先回报。', 'Review: 先评审再合并'])
  assert.deepEqual(readPersisted().constitution, ['边界清晰：范围外先回报。', 'Review: 先评审再合并'])

  // 24 条合法保存
  const many = Array.from({ length: 24 }, (_, i) => `条目${i + 1}：描述${i + 1}`)
  const res24 = await postTeam({ action: 'update_constitution', constitution: many })
  assert.equal(res24.ok, true)
  assert.equal(res24.state.constitution.length, 24)
  assert.deepEqual(res24.state.constitution, many)
  assert.equal(res24.state.constitutionModified, true)
  assert.deepEqual(readPersisted().constitution, many)
})

test('CONST-04: update_constitution 非法输入均 fail、文案中文清晰、state 与持久化文件不变', async () => {
  const baseline = ['基线：保持现状不被破坏。']
  const seeded = await postTeam({ action: 'update_constitution', constitution: baseline })
  assert.equal(seeded.ok, true)
  const before = await getState()
  const beforePersisted = readFileSync(STATE_FILE, 'utf8')

  const cases = [
    { body: { action: 'update_constitution', constitution: [] }, message: '至少保留 1 条宪法条目' },
    { body: { action: 'update_constitution', constitution: Array.from({ length: 25 }, (_, i) => `条目${i + 1}：描述`) }, message: '通用工作宪法最多 24 条' },
    { body: { action: 'update_constitution', constitution: ['合法：描述', ''] }, message: '第 2 条不能为空' },
    { body: { action: 'update_constitution', constitution: ['合法：描述', '   '] }, message: '第 2 条不能为空' },
    { body: { action: 'update_constitution', constitution: ['合法：描述', '无冒号条目'] }, message: '第 2 条缺少标题（格式：标题：描述）' },
    { body: { action: 'update_constitution', constitution: ['：描述', '合法：描述'] }, message: '第 1 条缺少标题（格式：标题：描述）' },
    { body: { action: 'update_constitution', constitution: ['合法：描述', '标题：' + '字'.repeat(298)] }, message: '第 2 条超过 300 字上限' },
    { body: { action: 'update_constitution' }, message: '通用工作宪法需为字符串数组（格式：标题：描述）。' },
    { body: { action: 'update_constitution', constitution: '先读后改：x' }, message: '通用工作宪法需为字符串数组（格式：标题：描述）。' }
  ]
  for (const c of cases) {
    const res = await postTeam(c.body)
    assert.equal(res.ok, false, `应被拒绝：${JSON.stringify(c.body).slice(0, 80)}`)
    assert.equal(res.message, c.message)
    assert.equal(res.state.constitutionModified, true)
  }

  const after = await getState()
  assert.deepEqual(after.constitution, baseline)
  assert.equal(after.updatedAt, before.updatedAt, '非法输入不得触发 commit（updatedAt 不变）')
  assert.equal(readFileSync(STATE_FILE, 'utf8'), beforePersisted, '非法输入不得写盘')
})

test('CONST-05: 原样保存默认 8 条 → ok 且 constitutionModified=false', async () => {
  const res = await postTeam({ action: 'update_constitution', constitution: [...DEFAULT_CONSTITUTION] })
  assert.equal(res.ok, true)
  assert.equal(res.message, '已保存通用工作宪法。')
  assert.deepEqual(res.state.constitution, DEFAULT_CONSTITUTION)
  assert.equal(res.state.constitutionModified, false)
  assert.deepEqual(readPersisted().constitution, DEFAULT_CONSTITUTION)
})

/* ---------- 3. reset_constitution ---------- */

test('CONST-06: reset_constitution 逐字还原默认 8 条、constitutionModified=false、持久化并同步角色卡与提示段', async () => {
  // 先改成自定义，确保恢复确实发生
  const custom = ['自定义：仅此一条。']
  const saved = await postTeam({ action: 'update_constitution', constitution: custom })
  assert.equal(saved.ok, true)
  assert.equal(saved.state.constitutionModified, true)
  let card = await roleCardOf()
  assert.ok(card.includes('- 自定义：仅此一条。'))

  // 请求体附带的多余 constitution 字段被忽略
  const res = await postTeam({ action: 'reset_constitution', constitution: custom })
  assert.equal(res.ok, true)
  assert.equal(res.message, '已恢复默认通用工作宪法。')
  assert.deepEqual(res.state.constitution, DEFAULT_CONSTITUTION)
  assert.equal(res.state.constitutionModified, false)

  const state = await getState()
  assert.deepEqual(state.constitution, DEFAULT_CONSTITUTION)
  assert.equal(state.constitutionModified, false)
  const persisted = readPersisted()
  assert.deepEqual(persisted.constitution, DEFAULT_CONSTITUTION)
  const reloaded = mod.normalize(persisted)
  assert.deepEqual(reloaded.constitution, DEFAULT_CONSTITUTION)
  assert.equal(mod.constitutionModifiedOf(reloaded.constitution), false)

  // 角色卡与提示段恢复默认 8 条，且不含自定义条目
  card = await roleCardOf()
  for (const line of DEFAULT_CONSTITUTION) assert.ok(card.includes(`- ${line}`), `角色卡应恢复默认条目：${line}`)
  assert.equal(card.includes('自定义：仅此一条。'), false)
  const preview = await postTeam({ action: 'preview' })
  for (const line of DEFAULT_CONSTITUTION) assert.ok(preview.promptText.includes(`- ${line}`), `提示段应恢复默认条目：${line}`)
  assert.equal(preview.promptText.includes('自定义：仅此一条。'), false)
  assert.equal(preview.state.constitutionModified, false)

  // 空请求体也允许
  const res2 = await postTeam({ action: 'reset_constitution' })
  assert.equal(res2.ok, true)
  assert.deepEqual(res2.state.constitution, DEFAULT_CONSTITUTION)
})

/* ---------- 4. 源码契约与基线不可变 ---------- */

test('CONST-07: 源码契约（动作分发 / 只读基线 / roleCard 与 sectionText 使用当前 state.constitution）', () => {
  assert.match(source, /const CONSTITUTION = \[/, 'CONSTITUTION 必须为 const 常量')
  assert.equal(/CONSTITUTION\.(push|pop|shift|unshift|splice|sort|reverse)\(/.test(source), false, '不得就地修改 CONSTITUTION')
  assert.equal(/CONSTITUTION\s*\[[^\]]+\]\s*=/.test(source), false, '不得对 CONSTITUTION 元素赋值')
  assert.equal(/CONSTITUTION\s*=\s*[^=]/.test(source.replace(/const CONSTITUTION\s*=\s*\[/, '')), false, '不得重新赋值 CONSTITUTION')

  assert.match(source, /case 'update_constitution': \{[\s\S]{0,400}?validateConstitutionInput\(body\.constitution\)/, 'update_constitution 必须调用 validateConstitutionInput 做服务端校验')
  assert.match(source, /case 'update_constitution': \{[\s\S]{0,600}?commit\(\{ \.\.\.state, constitution: checked\.list \}\)/, 'update_constitution 必须 commit 校验后的列表')
  assert.match(source, /return ok\('已保存通用工作宪法。', view\(next\)\)/)
  assert.match(source, /case 'reset_constitution': \{[\s\S]{0,300}?commit\(\{ \.\.\.state, constitution: \[\.\.\.CONSTITUTION\] \}\)/, 'reset_constitution 必须从不可变基线复制还原')
  assert.match(source, /return ok\('已恢复默认通用工作宪法。', view\(next\)\)/)
  assert.match(source, /constitutionModified: constitutionModifiedOf\(current\.constitution\)/, 'stateView 必须返回 constitutionModified')

  // roleCard 与 sectionText 读取 state 当前宪法而非 CONSTITUTION 常量
  assert.match(source, /for \(const c of current\.constitution\) lines\.push\(`- \$\{c\}`\)/)
  assert.match(source, /\.\.\.current\.constitution\.map\(\(c\) => `- \$\{c\}`\)/)

  // normalize 对缺失/空数组回退默认（默认基线可还原），并保留自定义
  assert.match(source, /constitution: \(Array\.isArray\(raw\.constitution\) && raw\.constitution\.length/)
  assert.match(source, /: \[\.\.\.CONSTITUTION\]\)\.slice\(0, 24\)/)
})
