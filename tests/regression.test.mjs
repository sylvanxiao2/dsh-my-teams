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
const fakeCtx = {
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

test.after(() => {
  server.close()
  rmSync(tmp, { recursive: true, force: true })
})
