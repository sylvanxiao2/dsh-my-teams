import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tmp = mkdtempSync(join(tmpdir(), 'my-teams-finish-attr-test-'))
process.env.USERPROFILE = tmp
process.env.HOME = tmp

const mod = await import('../index.js')
const handlers = { pre: [], finish: [] }
const tools = new Map()
const services = {
  subagents: {
    rootOf (agent) {
      if (!agent || typeof agent !== 'object') throw new Error('agent required')
      return agent.root || agent
    }
  }
}
const ctx = {
  get (name) { return services[name] },
  on (event, handler) {
    if (event === 'tools/pre-execute') handlers.pre.push(handler)
    if (event === 'agent/request-finish') handlers.finish.push(handler)
  },
  inject (_deps, cb) {
    cb({
      effect (fn) { return fn() },
      webServer: { register () {} },
      systemPrompt: { section () {} },
      tools: {
        register (definition) { tools.set(definition.name, definition) },
        guard () { return () => {} }
      }
    })
  }
}
mod.apply(ctx)

const rootA = { id: 'unowned-root-A', session: { id: 'unowned-session-A' } }
const rootB = { id: 'unowned-root-B', session: { id: 'unowned-session-B' } }
const runTool = (agent, args) => tools.get('star_report').execute(args, { agent })
const finish = (payload) => handlers.finish.map((h) => h(payload))

test('UNOWNED-01: 无 child/parent/readiness/成员归属的失败事件不猜全局 currentRun，A finish 不误清 B', async () => {
  mod.resetDelegationScheduling()
  mod.resetTurnTracking()
  mod.resetActiveSubagents()
  mod.pruneDelegationReadiness(0)
  try {
    assert.match(await runTool(rootA, { action: 'start_run', goal: 'UNOWNED-01 A 运行' }), /星阵上报成功（start_run）/)
    mod.handleSubagentStart(ctx, { id: 'unowned-a-child', parentSessionId: 'unowned-session-A', name: 'unowned-a-member' })
    mod.handleSubagentEnd(ctx, { id: 'unowned-a-child' })
    assert.match(await runTool(rootA, { action: 'report_agent', name: 'unowned-a-member', role: 'coder', status: 'done' }), /星阵上报成功（report_agent）/)
    assert.match(await runTool(rootB, { action: 'start_run', goal: 'UNOWNED-01 B 运行' }), /星阵上报成功（start_run）/)
    mod.handleSubagentStart(ctx, { id: 'unowned-b-child', parentSessionId: 'unowned-session-B', name: 'unowned-b-member' })
    mod.handleSubagentEnd(ctx, { id: 'unowned-b-child' })
    assert.match(await runTool(rootB, { action: 'report_agent', name: 'unowned-b-member', role: 'qa', status: 'done' }), /星阵上报成功（report_agent）/)
    const runs = mod.starReport({ action: 'list' }).state.runs
    const runA = runs.find((r) => r.goal === 'UNOWNED-01 A 运行')
    const runB = runs.find((r) => r.goal === 'UNOWNED-01 B 运行')
    assert.ok(runA && runB && runA.id !== runB.id)
    // 先让 B 有一条确属 B 的上下文记录；A 的无归属事件不得挂到它，也不得被 A finish 清掉。
    const ownedB = finish({ agentId: 'unowned-b-child', parentSessionId: 'unowned-session-B', failure: { code: 'CONTEXT_WINDOW_EXCEEDED' } })
    assert.ok(ownedB.length >= 1)
    const before = mod.schedulingSnapshot()
    assert.ok(before.contextExhausted.some((x) => x.runId === runB.id), 'B 自身事件应归到 B run')
    const unownedContext = finish({ failure: { code: 'CONTEXT_WINDOW_EXCEEDED', message: 'anonymous context failure' } })
    const unownedRate = finish({ failure: { code: 'RATE_LIMIT', message: 'anonymous 429 failure' } })
    assert.ok(unownedContext.length >= 1)
    assert.ok(unownedRate.length >= 1)
    const afterUnowned = mod.schedulingSnapshot()
    const anonymousContext = afterUnowned.contextExhausted.filter((x) => !x.agent && !x.childId)
    assert.ok(anonymousContext.length >= 1, '无归属 context 仅保留进程级记录')
    assert.equal(anonymousContext.every((x) => !x.runId), true, '无归属失败不得挂到任何会话 run')
    assert.ok(afterUnowned.cooldowns.length >= 1, '无归属 429 仍记录进程级冷却')
    // A 结束只能清 A；B 的 owned context 记录必须保留。
    const finishA = await runTool(rootA, { action: 'finish_run', summary: 'UNOWNED-01 A 完成' })
    assert.match(finishA, /星阵上报成功（finish_run）/)
    const afterFinishA = mod.schedulingSnapshot()
    assert.ok(afterFinishA.contextExhausted.some((x) => x.runId === runB.id), 'A finish 不得清理 B 的 contextExhausted')
    const finishB = await runTool(rootB, { action: 'finish_run', summary: 'UNOWNED-01 B 完成' })
    assert.match(finishB, /星阵上报成功（finish_run）/)
  } finally {
    mod.resetDelegationScheduling()
    mod.resetTurnTracking()
    mod.resetActiveSubagents()
    rmSync(tmp, { recursive: true, force: true })
  }
})
