/* global window, document */
window.__ModuleLoader__.load({
  id: '@local/dsh-xingzhen',
  factory (require) {
    const React = require('react')
    const h = React.createElement
    const useState = React.useState
    const useEffect = React.useEffect
    const useRef = React.useRef

    const PANEL_ID = 'my-teams'
    const ROUTE = '/plugins/my-teams/state'
    const ROUTE_TEAM = '/plugins/my-teams/team'
    const ROUTE_MODELS = '/plugins/my-teams/models'
    const NS = 'my-teams'

    /**
     * 左侧菜单「星阵」徽章：图形与仓库 icon.svg 保持一致（viewBox 0 0 64 64、
     * 深靛蓝→紫罗兰渐变圆角徽章 + 发光层 + 白色四芒主星 + 斜向椭圆轨道 + 两颗白色卫星星点）。
     * 17-18px 尺寸下徽章/主星/轨道/星点经渲染确认清晰可辨。
     * 唯一改动：渐变 id 加 xz-icon- 前缀，即使被内联到页面也不会与其它元素 id 冲突；
     * 装饰性由 Icon 组件负责（alt="" + aria-hidden="true"），SVG 内不再重复 role/label。
     */
    const ICON_SVG =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
      '<defs>' +
      '<linearGradient id="xz-icon-bg" x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">' +
      '<stop offset="0" stop-color="#1e1b4b"/>' +
      '<stop offset="0.52" stop-color="#4338ca"/>' +
      '<stop offset="1" stop-color="#7c3aed"/>' +
      '</linearGradient>' +
      '<radialGradient id="xz-icon-glow" cx="32" cy="32" r="24" gradientUnits="userSpaceOnUse">' +
      '<stop offset="0" stop-color="#c4b5fd" stop-opacity="0.55"/>' +
      '<stop offset="0.6" stop-color="#8b5cf6" stop-opacity="0.16"/>' +
      '<stop offset="1" stop-color="#8b5cf6" stop-opacity="0"/>' +
      '</radialGradient>' +
      '<linearGradient id="xz-icon-star" x1="32" y1="12" x2="32" y2="52" gradientUnits="userSpaceOnUse">' +
      '<stop offset="0" stop-color="#ffffff"/>' +
      '<stop offset="0.55" stop-color="#e0e7ff"/>' +
      '<stop offset="1" stop-color="#a5b4fc"/>' +
      '</linearGradient>' +
      '</defs>' +
      '<rect x="4" y="4" width="56" height="56" rx="14" fill="url(#xz-icon-bg)"/>' +
      '<rect x="4" y="4" width="56" height="56" rx="14" fill="url(#xz-icon-glow)"/>' +
      '<rect x="5" y="5" width="54" height="54" rx="13" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="1.5"/>' +
      '<ellipse cx="32" cy="32" rx="26.5" ry="13" transform="rotate(-32 32 32)" fill="none" stroke="#e0e7ff" stroke-width="1.75" stroke-opacity="0.34"/>' +
      '<path d="M32 12.5 Q34.6 29.4 49.5 32 Q34.6 34.6 32 51.5 Q29.4 34.6 14.5 32 Q29.4 29.4 32 12.5 Z" fill="url(#xz-icon-star)"/>' +
      '<g fill="#ffffff">' +
      '<circle cx="50" cy="15" r="3.1"/>' +
      '<circle cx="14" cy="49" r="3.1"/>' +
      '</g>' +
      '</svg>'
    const ICON_URI = 'data:image/svg+xml,' + encodeURIComponent(ICON_SVG)

    /** 演示/自动演示的 view 优先；真实运行（view 为空）时回落到当前运行 active。 */
    function deriveLiveView (view, active) {
      return view ? null : (active || null)
    }

    /** 视图状态：演示视图用 view.status；真实运行用 active.status；都没有则 idle。 */
    function deriveViewStatus (view, liveRun) {
      return view ? (view.status || 'idle') : (liveRun ? (liveRun.status || 'idle') : 'idle')
    }

    /* ---------- 全局视图（data.globalView）纯展示 helper ---------- */
    function gvTruncate (text, max) {
      const s = String(text == null ? '' : text)
      const n = Math.max(1, Number(max) || 16)
      return s.length > n ? s.slice(0, n - 1) + '…' : s
    }
    function gvShortSession (sessionId) {
      const s = String(sessionId || '')
      return s.length > 12 ? s.slice(0, 12) + '…' : s
    }
    function gvShortWorkspace (name) {
      const s = String(name || '默认工作区')
      return s.replace(/工作区$/, '') || '默认'
    }
    function gvPlainText (text) {
      return String(text == null ? '' : text).replace(/<[^>]*>/g, '')
    }
    function gvAgentStatusInfo (status) {
      switch (status) {
        case 'running': return { cls: 'blue', text: '运行中', pulse: true }
        case 'idle': return { cls: 'gray', text: '空闲', pulse: false }
        case 'done': return { cls: 'green', text: '已完成', pulse: false }
        case 'waiting': return { cls: 'amber', text: '等待依赖', pulse: false }
        case 'stopped': return { cls: 'gray', text: '已停止', pulse: false }
        case 'cooldown': return { cls: 'amber', text: '429 冷却', pulse: false }
        case 'context': return { cls: 'red', text: '上下文超限', pulse: false }
        default: return { cls: 'gray', text: status || '未知', pulse: false }
      }
    }

    /** 默认方法论策略：从 methodologyPolicy 推导，缺失时 bind→bind，否则 smart。 */
    function policyValueOf (d) {
      const v = d && d.methodologyPolicy
      if (v === 'smart' || v === 'free' || v === 'bind') return v
      return d && d.bindPlaybookByDefault === true ? 'bind' : 'smart'
    }

    /**
     * 预算上限校验：必须为 5–1000 的整数（单位 k token）。
     * 返回 '' 表示合法，否则返回弹窗内展示的错误文案（不静默回退旧值）。
     */
    function budgetErrorOf (value) {
      const msg = '预算上限需为 5–1000 的整数（单位 k token，如 100 = 100k token = 100,000 token）。'
      if (value === '' || value == null) return msg
      const n = typeof value === 'number' ? value : Number(String(value).trim())
      return Number.isInteger(n) && n >= 5 && n <= 1000 ? '' : msg
    }

    /** v3.12 超时策略：纯展示helper（文案与 prototype.html 一致，按真实时间追平倒计时）。 */
    const TO3_DEFAULT = { timeoutMinutes: 15, warningRatio: 0.8, disposeMinutes: 2, customMinutesMin: 1, customMinutesMax: 120 }
    const TO3_CONFIG_DEFAULT = { timeoutMinutes: 15, warningRatioPct: 80, disposeMinutes: 2 }
    function to3Int (raw, min, max) {
      const s = String(raw == null ? '' : raw).trim()
      if (!/^\d+$/.test(s)) return null
      const n = Number(s)
      return Number.isSafeInteger(n) && n >= min && n <= max ? n : null
    }
    function to3DraftOf (config) {
      const rawPct = Math.round((config && config.warningRatio != null ? config.warningRatio : TO3_CONFIG_DEFAULT.warningRatioPct / 100) * 100)
      const pct = Number.isFinite(rawPct) ? Math.max(50, Math.min(95, rawPct)) : TO3_CONFIG_DEFAULT.warningRatioPct
      return {
        timeoutMinutes: String(config && config.timeoutMinutes != null ? config.timeoutMinutes : TO3_CONFIG_DEFAULT.timeoutMinutes),
        warningRatio: String(pct),
        disposeMinutes: String(config && config.disposeMinutes != null ? config.disposeMinutes : TO3_CONFIG_DEFAULT.disposeMinutes)
      }
    }
    function to3ConfigErrorOf (d, t) {
      if (to3Int(d.timeoutMinutes, 1, 120) == null) return t('timeout.invalidTimeoutMinutes')
      if (to3Int(d.warningRatio, 50, 95) == null) return t('timeout.invalidWarningRatio')
      if (to3Int(d.disposeMinutes, 1, 30) == null) return t('timeout.invalidDisposeMinutes')
      return ''
    }
    const TO3_CAP = {
      spawn:    { label: '本地 spawn',  short: '可强制停止',   detail: '本地 spawn 进程，可强制停止并确认退出', strong: true },
      codex:    { label: 'Codex',       short: '仅能请求停止', detail: 'Codex 外部后端，仅能请求停止，无法确认进程终止', strong: false },
      claude:   { label: 'Claude Code', short: '仅能请求停止', detail: 'Claude Code 外部后端，仅能请求停止，无法确认进程终止', strong: false },
      external: { label: '外部后端',    short: '仅能请求停止', detail: '外部后端，仅能请求停止，无法确认进程终止', strong: false }
    }
    const TO3_STAGE = {
      normal:     { label: '正常',       cls: 'normal',     pill: 'gray' },
      warning:    { label: '即将超时',   cls: 'warning',    pill: 'amber' },
      overdue:    { label: '已超时',     cls: 'overdue',    pill: 'red' },
      requesting: { label: '请求停止中', cls: 'requesting', pill: 'blue' },
      stopped:    { label: '已停止',     cls: 'stopped',    pill: 'green' },
      screen:     { label: '监控已取消', cls: 'screen',     pill: 'gray' }
      ,paused:    { label: '上下文超限 · 监控已暂停', cls: 'paused', pill: 'gray' }
    }
    function to3LocaleText (t, key, fallback) {
      const v = typeof t === 'function' ? t(key) : ''
      return v && v !== key ? v : fallback
    }
    function to3Fmt (ms) {
      const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000))
      return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0')
    }
    function to3Stage (m, config, elapsed) {
      if (m.monitorPaused || m.contextExhausted) return 'paused'
      if (m.monitorCanceled) return 'screen'
      if (m.requestStatus === 'requesting') return 'requesting'
      if (m.requestStatus === 'confirmed') return 'stopped'
      const remain = (Number(m.remainingMs) || 0) - elapsed
      if (remain <= 0) return 'overdue'
      if (remain <= Math.round((Number(m.timeoutMs) || 0) * (1 - (config && config.warningRatio || 0.8)))) return 'warning'
      return 'normal'
    }
    function to3MemberView (m, config, elapsed, serverNow, t) {
      const cap = TO3_CAP[m.backend] || TO3_CAP.external
      const st = to3Stage(m, config, elapsed)
      const meta = TO3_STAGE[st]
      const remain = (Number(m.remainingMs) || 0) - elapsed
      const overdueMs = Math.max(0, -remain)
      // 与队列共用同一服务端基准时钟 serverNow（serverAt + 单调增量 elapsed）
      const disposeLeftMs = Math.max(0, m.deadlineAt == null ? 0 : m.deadlineAt - (Number(serverNow) || 0))
      const usedPct = m.timeoutMs ? Math.max(0, Math.min(100, Math.round((1 - remain / m.timeoutMs) * 100))) : 0
      const stageLabel = st === 'paused'
        ? to3LocaleText(t, 'timeout.pausedStage', '上下文超限 · 监控已暂停')
        : st === 'stopped' && m.backend !== 'spawn' ? '停止请求已处理' : meta.label
      const cooldownHint = m.inCooldown
        ? to3LocaleText(t, 'timeout.cooldownHint', '429 冷却中 · 计时继续，提示冷却后送达')
        : ''
      let timeText, detail, barWidth
      if (st === 'paused') {
        timeText = to3LocaleText(t, 'timeout.pausedTime', '已暂停')
        detail = to3LocaleText(t, 'timeout.pausedDetail', '上下文超限 · 监控已暂停，恢复后重新计时')
        barWidth = Math.max(0, Math.min(100, remain / (m.timeoutMs || 1) * 100))
      } else if (st === 'screen') { timeText = '不限时'; detail = '超时监控已取消 · 恢复不限时运行'; barWidth = 100 }
      else if (st === 'requesting') { timeText = '等待确认'; detail = '已发送停止请求，等待宿主确认'; barWidth = 100 }
      else if (st === 'stopped') {
        timeText = m.backend === 'spawn' ? '已停止' : '未确认进程终止'
        detail = m.backend === 'spawn' ? '宿主已确认进程停止' : '宿主确认停止请求已处理（未确认进程终止）'
        barWidth = 100
      } else if (st === 'overdue') {
        timeText = '已超时 ' + to3Fmt(overdueMs)
        detail = (m.disposedByLead || m.userPriority)
          ? '已处置 · 不再自动升级'
          : '主 Agent 处置窗口 · ' + (disposeLeftMs <= 0 ? '等待自动升级' : '距升级 ' + to3Fmt(disposeLeftMs))
        barWidth = Math.max(0, Math.min(100, disposeLeftMs / ((config && config.disposeMinutes || 2) * 60000) * 100))
      } else {
        timeText = '剩余 ' + to3Fmt(remain)
        detail = '已用 ' + usedPct + '% · 阈值 ' + Math.round((config && config.warningRatio || 0.8) * 100) + '%'
        barWidth = Math.max(0, Math.min(100, remain / (m.timeoutMs || 1) * 100))
      }
      const disabled = !!m.monitorCanceled || (m.requestStatus || 'none') !== 'none'
      return Object.assign({}, m, {
        stage: st, stageLabel, stageCls: meta.cls, stagePill: meta.pill,
        timeText, detail, barWidth, usedPct, overdueMs, disposeLeftMs,
        cooldownHint,
        capLabel: cap.label, capShort: cap.short, capDetail: cap.detail, capStrong: cap.strong,
        suggest: cap.strong ? '建议：延长 +5 分钟或催促' : '建议：改派给新 Agent 或拆分重试',
        disabled,
        note: m.manualNote || (st === 'paused'
          ? to3LocaleText(t, 'timeout.pausedNote', '上下文超限 · 监控已暂停；改派 / 延长 / 恢复计时后从恢复时刻重新起算')
          : cooldownHint || (st === 'overdue' ? '等待主 Agent 处置' : st === 'warning' ? '主 Agent 可延长、催促或改派' : st === 'requesting' ? '已发送停止请求，等待宿主确认' : st === 'stopped' ? (m.backend === 'spawn' ? '宿主已确认进程停止' : '宿主确认停止请求已处理（未确认进程终止）') : st === 'screen' ? '已取消超时监控，恢复不限时运行' : (cap.strong ? '超时后可强制停止并确认退出' : '仅能请求停止，无法确认进程终止')))
      })
    }

    /**
     * 通用工作宪法编辑草稿解析与前端预校验（与后端/原型规则一致，仅作预校验，非法不发请求）：
     * 按换行拆分、trim、丢弃纯空行；1–24 条；每条按首个「：」或「:」切分，标题 trim 后非空；
     * 每条 trim 后总长不超过 300 字符。返回 { lines } 或 { error }。
     */
    function parseConstitutionLines (raw) {
      const lines = String(raw == null ? '' : raw).split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
      if (!lines.length) return { error: '至少保留 1 条宪法条目' }
      if (lines.length > 24) return { error: '通用工作宪法最多 24 条' }
      const out = []
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]
        const cn = line.indexOf('：')
        const en = line.indexOf(':')
        let idx = -1
        if (cn >= 0 && en >= 0) idx = Math.min(cn, en)
        else idx = cn >= 0 ? cn : en
        if (idx < 0) return { error: `第 ${i + 1} 条缺少标题（格式：标题：描述）` }
        const title = line.slice(0, idx).trim()
        const desc = line.slice(idx + 1).trim()
        if (!title) return { error: `第 ${i + 1} 条缺少标题（格式：标题：描述）` }
        if (line.length > 300) return { error: `第 ${i + 1} 条超过 300 字上限` }
        out.push(title + '：' + desc)
      }
      return { lines: out }
    }

    /**
     * update_policy 仅在成功（res.ok===true）时用服务端 state 刷新数据与弹窗草稿；
     * 失败或并发冲突（res.ok===false）时必须保留用户正在编辑的草稿，不能用旧策略覆盖。
     * update_constitution / reset_constitution 同样仅在成功时应用服务端 state。
     * 其它 action 保持原有响应处理不变。
     */
    function shouldApplyState (action, res) {
      if (!res || !res.state) return false
      if (action === 'update_policy') return res.ok === true
      if (action === 'update_constitution' || action === 'reset_constitution') return res.ok === true
      return true
    }

    /**
     * update_policy 保存遇到乐观并发冲突时，返回用响应中最新 state.updatedAt 重试的基线；
     * 仅自动重试一次（retried===true 后返回 null），其它错误/其它 action 不重试。
     */
    function nextConflictRetry (action, res, opts, retried) {
      if (action !== 'update_policy' || !opts || opts.retryConflict !== true || retried) return null
      if (!res || res.ok !== false || res.conflict !== true) return null
      return (res.state && res.state.updatedAt) || null
    }

    function Icon (props) {
      const edge = typeof props.size === 'number' && props.size > 0 ? props.size : 18
      return h('img', {
        src: ICON_URI,
        alt: '',
        width: edge,
        height: edge,
        'aria-hidden': 'true',
        style: { display: 'block', width: edge, height: edge }
      })
    }

    const zh = {
      'panel.label': '星阵',
      'nav.timeout': '⏱ 超时策略',
      'nav.live': '实时编队',
      'nav.tasks': '任务板',
      'nav.blueprints': '蓝图与历史',
      'nav.standards': '标准库',
      'nav.playbooks': '方法论库',
      'nav.roster': '静态名册',
      'nav.settings': '策略设置',
      'nav.policy': '⚙ 模型与预算',
      'nav.newTeam': '＋ 新建团队',
      'back': '返回对话',
      'refresh': '刷新',
      'error': '加载失败，请重试',
      'timeout.configFormTitle': '策略参数配置（来源：用户）',
      'timeout.configFormHint': '编辑后点「保存」写入当前策略；新配置只作用于新计时；已开始的成员沿用原计时。',
      'timeout.fieldTimeoutMinutes': '超时时长（1–120 整数分钟）',
      'timeout.fieldWarningRatio': '即将超时阈值（50–95 百分比整数，已用占比）',
      'timeout.fieldDisposeMinutes': '处置窗口（1–30 整数分钟）',
      'timeout.unitMinutes': '分钟',
      'timeout.unitPercent': '%',
      'timeout.save': '保存',
      'timeout.resetDefault': '恢复默认',
      'timeout.invalidTimeoutMinutes': '超时时长需为 1–120 的整数分钟',
      'timeout.invalidWarningRatio': '即将超时阈值需为 50–95 的百分比整数（如 80 表示已用 80% 即剩余 20% 进入预警）',
      'timeout.invalidDisposeMinutes': '处置窗口需为 1–30 的整数分钟',
      'timeout.configSaved': '来源：用户 · 超时策略参数已保存（新配置只作用于新计时）',
      'timeout.configSaveFailed': '保存超时策略参数失败，请重试。',
      'timeout.newOnlyNote': '新配置只作用于新计时；已开始的成员沿用原计时。',
      'timeout.recoveryNote': '当前成员处于上下文超限暂停态：执行改派 / 延长 / 恢复计时将解除暂停并从当前时刻重新起算一个全新的计时周期。',
      'timeout.linkageNote': '429 冷却与超时监控叠加（冷却中计时继续、状态日志照记，催促/升级提示冷却结束后一次性送达）；上下文超限与超时监控互斥（超限成员暂停监控并移出受监控与待处置队列，用户改派 / 延长 / 恢复计时后从恢复时刻重新起算）。'
    }
    const en = {
      'panel.label': 'Star Formation',
      'nav.timeout': '⏱ Timeout Policy',
      'nav.live': 'Live Formation',
      'nav.tasks': 'Task Board',
      'nav.blueprints': 'Blueprints & History',
      'nav.standards': 'Standards',
      'nav.playbooks': 'Playbooks',
      'nav.roster': 'Static Roster',
      'nav.settings': 'Policy',
      'nav.policy': '⚙ Model & Budget',
      'nav.newTeam': '＋ New Team',
      'back': 'Back to chat',
      'refresh': 'Refresh',
      'error': 'Failed to load, please retry',
      'timeout.configFormTitle': 'Policy parameters (source: User)',
      'timeout.configFormHint': 'Edit and click Save to apply; new settings apply to new timers only; running members keep their original timers.',
      'timeout.fieldTimeoutMinutes': 'Timeout duration (integer 1–120 min)',
      'timeout.fieldWarningRatio': 'Warning threshold (integer 50–95%, used share)',
      'timeout.fieldDisposeMinutes': 'Disposal window (integer 1–30 min)',
      'timeout.unitMinutes': 'min',
      'timeout.unitPercent': '%',
      'timeout.save': 'Save',
      'timeout.resetDefault': 'Restore defaults',
      'timeout.invalidTimeoutMinutes': 'Timeout must be an integer from 1 to 120 minutes',
      'timeout.invalidWarningRatio': 'Warning threshold must be an integer percentage from 50 to 95 (e.g. 80 means warning at 80% used / 20% remaining)',
      'timeout.invalidDisposeMinutes': 'Disposal window must be an integer from 1 to 30 minutes',
      'timeout.configSaved': 'Source: User · Timeout policy saved (applies to new timers only)',
      'timeout.configSaveFailed': 'Failed to save timeout policy parameters, please retry.',
      'timeout.newOnlyNote': 'New settings apply to new timers only; running members keep their original timers.',
      'timeout.recoveryNote': 'This member is paused due to context exhaustion: reassign / extend / restore clears the pause and starts a fresh timer from now.',
      'timeout.linkageNote': '429 cooldown adds to timeout monitoring (timer continues and logs are kept; urge/escalation prompts are delivered once after cooldown); context exhaustion takes over timeout monitoring (paused member leaves monitored and pending queues, and reassign / extend / restore restarts the timer from recovery time).'
    }

    const CSS = `
.mt3-wrap{--mt3-line:rgba(128,140,165,.22);--mt3-soft:rgba(128,140,165,.08);--mt3-soft2:rgba(128,140,165,.14);
  --mt3-blue:#4a86e8;--mt3-violet:#8b6cf0;--mt3-green:#12a67a;--mt3-amber:#e5a028;--mt3-rose:#e5687c;
  box-sizing:border-box;height:100%;overflow:hidden;padding:0;display:flex;flex-direction:column;color:var(--text-primary,#1f2937);
  font:13px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
.mt3-wrap *{box-sizing:border-box}
.mt3-wrap h1{font-size:21px;font-weight:700;letter-spacing:-.02em;margin:0 0 5px}
.mt3-wrap h2{font-size:14px;font-weight:650;margin:0 0 10px}
.mt3-wrap h3{font-size:12.5px;font-weight:650;margin:0 0 6px}
.mt3-wrap p{margin:0}
.mt3-top{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:18px}
.mt3-sub{color:var(--text-secondary,#6b7280);font-size:12px}
.mt3-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.mt3-tabs{display:flex;gap:4px;border-bottom:1px solid var(--mt3-line);margin-bottom:18px}
.mt3-tab{border:0;background:transparent;padding:9px 14px;cursor:pointer;font-size:12.5px;font-weight:600;
  color:var(--text-secondary,#6b7280);border-bottom:2px solid transparent;margin-bottom:-1px}
.mt3-tab.on{color:var(--mt3-blue);border-bottom-color:var(--mt3-blue)}
.mt3-card{background:var(--mt3-soft);border:1px solid var(--mt3-line);border-radius:12px;padding:16px;margin-bottom:14px}
.mt3-card.flat{background:transparent}
.mt3-btn{border:1px solid var(--mt3-line);background:var(--mt3-soft2);color:inherit;border-radius:8px;
  padding:7px 12px;font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:6px}
.mt3-btn:hover{filter:brightness(1.06)}
.mt3-btn:disabled{opacity:.5;cursor:not-allowed}
.mt3-btn.primary{background:var(--mt3-blue);border-color:var(--mt3-blue);color:#fff}
.mt3-btn.ghost{background:transparent}
.mt3-btn.sm{padding:4px 9px;font-size:11px;border-radius:6px}
.mt3-btn.danger{color:var(--mt3-rose);border-color:rgba(229,104,124,.35)}
.mt3-input,.mt3-textarea,.mt3-select{width:100%;border:1px solid var(--mt3-line);border-radius:8px;
  background:var(--surface-1,rgba(128,140,165,.06));color:inherit;padding:8px 10px;font:inherit;font-size:12.5px;outline:none}
.mt3-input:focus,.mt3-textarea:focus,.mt3-select:focus{border-color:var(--mt3-blue)}
.mt3-textarea{resize:vertical;min-height:62px}
.mt3-grid{display:grid;grid-template-columns:1.45fr 1fr;gap:14px;align-items:start}
@media(max-width:1080px){.mt3-grid{grid-template-columns:1fr}}
.mt3-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:14px}
.mt3-kpi{background:var(--mt3-soft);border:1px solid var(--mt3-line);border-radius:10px;padding:10px 12px}
.mt3-kpi b{display:block;font-size:18px;line-height:1.2;margin-bottom:2px}
.mt3-kpi span{font-size:11px;color:var(--text-secondary,#6b7280)}
.mt3-lead{border:1px solid var(--mt3-line);border-radius:10px;padding:11px 13px;background:var(--mt3-soft2);margin-bottom:12px}
.mt3-lead .mt3-tag{background:var(--mt3-blue);color:#fff}
.mt3-agents{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px}
.mt3-agent{border:1px solid var(--mt3-line);border-radius:10px;padding:11px 12px;background:var(--mt3-soft)}
.mt3-agent .mt3-head{display:flex;align-items:center;gap:7px;margin-bottom:6px}
.mt3-dot{width:8px;height:8px;border-radius:50%;flex:none}
.mt3-name{font-weight:650;font-size:12.5px}
.mt3-role{font-size:11px;color:var(--text-secondary,#6b7280)}
.mt3-task{font-size:12px;margin:6px 0 8px;line-height:1.45}
.mt3-chips{display:flex;flex-wrap:wrap;gap:5px}
.mt3-tag{font-size:10.5px;font-weight:600;padding:2px 7px;border-radius:5px;background:var(--mt3-soft2);white-space:nowrap}
.mt3-tag.green{background:rgba(18,166,122,.15);color:var(--mt3-green)}
.mt3-tag.amber{background:rgba(229,160,40,.16);color:var(--mt3-amber)}
.mt3-tag.rose{background:rgba(229,104,124,.16);color:var(--mt3-rose)}
.mt3-tag.violet{background:rgba(139,108,240,.15);color:var(--mt3-violet)}
.mt3-log{display:flex;flex-direction:column;gap:8px;max-height:260px;overflow:auto}
.mt3-log-item{display:flex;gap:9px;font-size:12px;align-items:flex-start}
.mt3-log-time{color:var(--text-secondary,#6b7280);font-size:10.5px;font-variant-numeric:tabular-nums;flex:none;padding-top:2px}
.mt3-log-dot{width:7px;height:7px;border-radius:50%;background:var(--mt3-blue);flex:none;margin-top:6px}
.mt3-log-item.user .mt3-log-dot{background:var(--mt3-amber)}
.mt3-log-item code{background:var(--mt3-soft2);padding:1px 4px;border-radius:4px;font-size:11px}
.mt3-board{display:flex;flex-direction:column;gap:7px}
.mt3-taskrow{border:1px solid var(--mt3-line);border-radius:8px;padding:8px 10px;background:var(--mt3-soft)}
.mt3-taskrow .mt3-row{display:flex;justify-content:space-between;gap:8px;align-items:center}
.mt3-taskrow .mt3-meta{font-size:10.5px;color:var(--text-secondary,#6b7280);margin-top:4px}
.mt3-quick{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.mt3-quick button{border:1px solid var(--mt3-line);background:var(--mt3-soft);border-radius:999px;padding:4px 10px;
  font-size:11px;cursor:pointer;color:inherit}
.mt3-quick button:hover{border-color:var(--mt3-blue)}
.mt3-pills{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
.mt3-pill{border:1px solid var(--mt3-line);border-radius:999px;padding:5px 11px;font-size:11.5px;cursor:pointer;
  background:var(--mt3-soft);color:inherit;font-weight:600}
.mt3-pill.on{background:var(--mt3-blue);color:#fff;border-color:var(--mt3-blue)}
.mt3-list{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:6px}
.mt3-list li{font-size:12px;line-height:1.5;padding-left:14px;position:relative}
.mt3-list li:before{content:"";position:absolute;left:2px;top:7px;width:5px;height:5px;border-radius:50%;background:var(--mt3-blue)}
.mt3-roleline{border-top:1px solid var(--mt3-line);padding:10px 0}
.mt3-roleline:first-of-type{border-top:0}
.mt3-note{font-size:11px;color:var(--text-secondary,#6b7280);margin-top:8px}
.mt3-modal{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:9999;padding:20px}
.mt3-modal-box{background:var(--surface-1,#fff);border:1px solid var(--mt3-line);border-radius:14px;max-width:640px;width:100%;
  max-height:82vh;overflow:auto;padding:18px 20px;color:var(--text-primary,#1f2937)}
.mt3-pre{white-space:pre-wrap;word-break:break-word;font:11.5px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;
  background:var(--mt3-soft);border:1px solid var(--mt3-line);border-radius:8px;padding:12px;max-height:360px;overflow:auto}
.mt3-err{background:rgba(229,104,124,.12);border:1px solid rgba(229,104,124,.3);color:var(--mt3-rose);
  border-radius:8px;padding:8px 12px;font-size:12px;margin-bottom:12px}
.mt3-form{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.mt3-form .full{grid-column:1/-1}
.mt3-label{display:block;font-size:11px;font-weight:600;color:var(--text-secondary,#6b7280);margin-bottom:4px}
.mt3-swatches{display:flex;gap:6px}
.mt3-swatch{width:20px;height:20px;border-radius:50%;cursor:pointer;border:2px solid transparent}
.mt3-swatch.on{border-color:var(--text-primary,#1f2937)}

/* ---------- prototype layout (mtp-*) ---------- */
.mt3-wrap{--mtp-bg:var(--surface-1,#fff);--mtp-line:var(--mt3-line);--mtp-text:var(--text-primary,#1f2937);
  --mtp-text2:var(--text-secondary,#6b7280);--mtp-gray-soft:var(--mt3-soft2);--mtp-accent:#10a37f;
  --mtp-blue:#2563eb;--mtp-amber:#d97706;--mtp-purple:#7c3aed;--mtp-red:#dc2626;
  --mtp-text3:var(--text-tertiary,#8b94a3);
  --mtp-green-soft:rgba(16,163,127,.14);--mtp-blue-soft:rgba(37,99,235,.11);--mtp-amber-soft:rgba(217,119,6,.13);
  --mtp-purple-soft:rgba(124,58,237,.12);--mtp-red-soft:rgba(220,38,38,.11)}
.mtp-spacer{flex:1}
.mtp-top{display:flex;align-items:center;gap:10px;padding:12px 22px;border-bottom:1px solid var(--mtp-line);
  background:var(--mtp-bg);flex-wrap:wrap;flex:0 0 auto}
.mtp-top h1{font-size:16px;font-weight:650;margin:0;letter-spacing:-.2px}
.mtp-sub{font-size:12px;color:var(--mtp-text2)}
.mtp-tabs{display:flex;gap:4px;background:var(--mtp-gray-soft);padding:3px;border-radius:9px;flex-wrap:wrap}
.mtp-tab{border:0;background:transparent;color:var(--mtp-text2);padding:5px 11px;border-radius:6px;font-size:12px;cursor:pointer;font-weight:600;white-space:nowrap}
.mtp-tab.on{background:var(--mtp-bg);color:var(--mtp-text);box-shadow:0 1px 2px rgba(0,0,0,.08)}
.mtp-top .mt3-btn{padding:5px 10px;font-size:11.5px;border-radius:7px}
.mtp-main{flex:1;display:flex;min-height:0;overflow:hidden}
.mtp-stage{flex:1;min-width:0;overflow:auto;padding:20px 24px 32px}
.mtp-inspector{width:328px;flex:0 0 328px;background:var(--mtp-bg);border-left:1px solid var(--mtp-line);
  display:flex;flex-direction:column;min-height:0}
.mtp-inspector-head{padding:14px 16px;border-bottom:1px solid var(--mtp-line);display:flex;align-items:center;justify-content:space-between;gap:8px}
.mtp-inspector-head strong{font-size:13px}
.mtp-timeline{flex:1;overflow:auto;padding:14px 16px;display:flex;flex-direction:column;gap:12px}
.mtp-log{position:relative;padding-left:18px}
.mtp-log:before{content:"";position:absolute;left:5px;top:8px;bottom:-12px;width:1px;background:var(--mtp-line)}
.mtp-log:last-child:before{display:none}
.mtp-log:after{content:"";position:absolute;left:1px;top:4px;width:9px;height:9px;border-radius:50%;
  background:var(--mtp-accent);border:2px solid var(--mtp-bg);box-shadow:0 0 0 1px var(--mtp-accent)}
.mtp-log.user:after{background:var(--mtp-blue);box-shadow:0 0 0 1px var(--mtp-blue)}
.mtp-log.warn:after{background:var(--mtp-amber);box-shadow:0 0 0 1px var(--mtp-amber)}
.mtp-log time{font-size:10px;color:var(--mtp-text2);margin-right:6px;font-variant-numeric:tabular-nums}
.mtp-log .txt{font-size:12px;line-height:1.55;color:var(--mtp-text2);word-break:break-word}
.mtp-log .txt b{color:var(--mtp-text);font-weight:600}
.mtp-log .txt code{background:var(--mtp-gray-soft);border-radius:4px;padding:1px 4px;font-size:11px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
.mtp-intervene{border-top:1px solid var(--mtp-line);padding:12px 14px}
.mtp-intervene .label{font-size:11px;color:var(--mtp-text2);margin-bottom:7px}
.mtp-intervene-box{display:flex;gap:6px}
.mtp-intervene input{flex:1;min-width:0;border:1px solid var(--mtp-line);border-radius:7px;padding:7px 9px;font:inherit;
  font-size:12px;outline:none;background:transparent;color:inherit}
.mtp-intervene input:focus{border-color:var(--mtp-blue);box-shadow:0 0 0 3px var(--mtp-blue-soft)}
.mtp-quick{margin-top:8px;display:flex;gap:6px;flex-wrap:wrap}
.mtp-chip{font-size:11px;color:var(--mtp-text2);background:var(--mtp-gray-soft);border:1px solid transparent;border-radius:20px;
  padding:3px 9px;cursor:pointer}
.mtp-chip:hover:not(:disabled){background:var(--mtp-blue-soft);border-color:rgba(37,99,235,.3);color:var(--mtp-blue)}
.mtp-chip:disabled,.mtp-intervene input:disabled{opacity:.5;cursor:not-allowed}
.mtp-goal{background:linear-gradient(135deg,var(--mtp-bg) 0%,rgba(16,163,127,.09) 100%);border:1px solid rgba(16,163,127,.28);
  border-radius:12px;padding:16px 18px;margin-bottom:16px}
.mtp-goal-top{display:flex;align-items:flex-start;gap:12px}
.mtp-goal-icon{width:32px;height:32px;flex:0 0 32px;border-radius:9px;background:var(--mtp-accent);color:#fff;
  display:grid;place-items:center;font-size:15px}
.mtp-goal-title{font-size:14px;font-weight:650;margin:0 0 4px;line-height:1.45;word-break:break-word}
.mtp-goal-desc{color:var(--mtp-text2);font-size:12px;line-height:1.6;word-break:break-word}
.mtp-pill{display:inline-flex;align-items:center;gap:5px;font-size:11px;padding:2px 8px;border-radius:20px;font-weight:600;
  white-space:nowrap;background:var(--mtp-gray-soft);color:var(--mtp-text2)}
.mtp-pill.green{background:var(--mtp-green-soft);color:var(--mtp-accent)}
.mtp-pill.blue{background:var(--mtp-blue-soft);color:var(--mtp-blue)}
.mtp-pill.amber{background:var(--mtp-amber-soft);color:var(--mtp-amber)}
.mtp-pill.purple{background:var(--mtp-purple-soft);color:var(--mtp-purple)}
.mtp-pill.red{background:var(--mtp-red-soft);color:var(--mtp-red)}
.mtp-pill.gray{background:var(--mtp-gray-soft);color:var(--mtp-text2)}
.mtp-dot{width:6px;height:6px;border-radius:50%;background:currentColor;display:inline-block;flex:none}
.mtp-dot.pulse{animation:mtpPulse 1.4s infinite}
@keyframes mtpPulse{0%,100%{opacity:1}50%{opacity:.25}}
.mtp-metrics{display:grid;grid-template-columns:repeat(5,1fr);gap:10px;margin-bottom:16px}
.mtp-metric{background:var(--mtp-bg);border:1px solid var(--mtp-line);border-radius:10px;padding:11px 14px}
.mtp-metric .k{font-size:11px;color:var(--mtp-text2);margin-bottom:5px}
.mtp-metric .v{font-size:18px;font-weight:700;letter-spacing:-.4px;font-variant-numeric:tabular-nums;line-height:1.25}
.mtp-metric .v small{font-size:11px;color:var(--mtp-text2);font-weight:500;margin-left:3px}
.mtp-metric .bar{height:3px;background:var(--mtp-gray-soft);border-radius:3px;margin-top:7px;overflow:hidden}
.mtp-metric .bar i{display:block;height:100%;background:var(--mtp-blue);border-radius:3px}
.mtp-sec{display:flex;align-items:center;gap:8px;margin:18px 0 10px;flex-wrap:wrap}
.mtp-sec h2{font-size:13px;margin:0;font-weight:650}
.mtp-note{font-size:11px;color:var(--mtp-text2);line-height:1.5}
.mtp-lead{background:var(--mtp-bg);border:1px solid rgba(37,99,235,.3);border-radius:12px;padding:14px 16px;
  box-shadow:0 1px 2px rgba(16,24,40,.04),0 4px 16px rgba(16,24,40,.04);margin-bottom:12px}
.mtp-lead-row{display:flex;align-items:center;gap:11px;flex-wrap:wrap}
.mtp-lead-avatar{width:34px;height:34px;border-radius:10px;background:var(--mtp-blue);color:#fff;display:grid;place-items:center;
  font-size:14px;font-weight:700;flex:none}
.mtp-lead-name{font-weight:650;font-size:13px}
.mtp-lead-role{font-size:11px;color:var(--mtp-text2);margin-top:2px}
.mtp-lead-decision{margin-top:11px;padding:9px 12px;background:var(--mtp-blue-soft);border-radius:8px;font-size:12px;
  color:var(--mtp-text);line-height:1.55;word-break:break-word}
.mtp-lead-decision b{font-weight:650}
.mtp-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.mtp-agent{background:var(--mtp-bg);border:1px solid var(--mtp-line);border-radius:12px;padding:14px 15px;
  box-shadow:0 1px 2px rgba(16,24,40,.04),0 4px 16px rgba(16,24,40,.04);transition:.18s;min-width:0}
.mtp-agent:hover{border-color:rgba(37,99,235,.35);box-shadow:0 4px 18px rgba(16,24,40,.08)}
.mtp-agent-top{display:flex;align-items:center;gap:10px}
.mtp-avatar{width:32px;height:32px;flex:0 0 32px;border-radius:9px;display:grid;place-items:center;font-size:13px;font-weight:700;color:#fff}
.mtp-agent-name{font-weight:650;font-size:13px;word-break:break-all}
.mtp-agent-role{font-size:11px;color:var(--mtp-text2);margin-top:2px}
.mtp-agent-task{margin:11px 0;background:var(--mtp-gray-soft);border-radius:8px;padding:8px 10px}
.mtp-agent-task .l{display:flex;justify-content:space-between;gap:8px;font-size:10.5px;color:var(--mtp-text2);margin-bottom:3px}
.mtp-agent-task .t{font-size:12px;font-weight:600;line-height:1.45;word-break:break-word}
.mtp-agent-meta{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.mtp-model{display:inline-flex;align-items:center;gap:5px;font-size:11px;color:var(--mtp-text2);word-break:break-all}
.mtp-tier{font-size:10px;font-weight:700;padding:1px 5px;border-radius:4px;background:var(--mtp-gray-soft);color:var(--mtp-text2);white-space:nowrap}
.mtp-tier.strong{background:var(--mtp-purple-soft);color:var(--mtp-purple)}
.mtp-tier.standard{background:var(--mtp-blue-soft);color:var(--mtp-blue)}
.mtp-tier.economy{background:var(--mtp-green-soft);color:var(--mtp-accent)}
.mtp-progress{height:4px;background:var(--mtp-gray-soft);border-radius:4px;overflow:hidden;margin:10px 0 8px}
.mtp-progress i{display:block;height:100%;border-radius:4px;background:var(--mtp-blue);transition:width .4s}
.mtp-progress i.green{background:var(--mtp-accent)}
.mtp-progress i.amber{background:var(--mtp-amber)}
.mtp-progress i.gray{background:var(--mtp-text2)}
.mtp-agent-foot{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--mtp-text2);flex-wrap:wrap}
.mtp-agent-foot code{background:var(--mtp-gray-soft);padding:1px 5px;border-radius:4px;font-size:10.5px;word-break:break-all}
.mtp-link{border:0;background:transparent;color:var(--mtp-blue);font-size:11px;cursor:pointer;font-weight:600;padding:0;margin-left:auto}
.mtp-empty{grid-column:1/-1;text-align:center;padding:30px 16px;border:1px dashed var(--mtp-line);border-radius:12px;color:var(--mtp-text2);font-size:12px}
.mtp-empty .big{font-size:24px;margin-bottom:6px}
.mtp-alert{display:flex;align-items:flex-start;gap:10px;background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.45);color:var(--mtp-text);border-radius:10px;padding:11px 14px;margin-bottom:14px;font-size:12px;line-height:1.55}
.mtp-alert b{color:var(--mtp-amber);white-space:nowrap}
.mtp-history-members{display:flex;flex-wrap:wrap;gap:8px}
.mtp-history-member{display:flex;align-items:center;gap:8px;background:var(--mtp-bg);border:1px solid var(--mtp-line);border-radius:9px;padding:8px 11px;font-size:11.5px;color:var(--mtp-text2)}
.mtp-history-member b{color:var(--mtp-text)}
.mtp-history-member .meta{font-size:10.5px;color:var(--mtp-text2)}
.mtp-panel{background:var(--mtp-bg);border:1px solid var(--mtp-line);border-radius:12px;overflow:auto}
.mtp-table{width:100%;border-collapse:collapse;font-size:12px}
.mtp-table th{text-align:left;font-size:11px;color:var(--mtp-text2);font-weight:600;padding:10px 14px;border-bottom:1px solid var(--mtp-line);
  background:var(--mtp-gray-soft);white-space:nowrap}
.mtp-table td{padding:10px 14px;border-bottom:1px solid var(--mtp-line);vertical-align:top;line-height:1.5}
.mtp-table tr:last-child td{border-bottom:0}
.mtp-table code{background:var(--mtp-gray-soft);padding:1px 5px;border-radius:4px;font-size:11px;word-break:break-all}
.mtp-blueprints{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}
.mtp-bp{background:var(--mtp-bg);border:1px solid var(--mtp-line);border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:8px;min-width:0}
.mtp-bp h3{font-size:13px;margin:0;font-weight:650}
.mtp-bp p{font-size:12px;color:var(--mtp-text2);line-height:1.55;margin:0}
.mtp-roles{display:flex;flex-wrap:wrap;gap:5px}
.mtp-role{font-size:10.5px;background:var(--mtp-gray-soft);border-radius:5px;padding:2px 6px;color:var(--mtp-text2)}
.mtp-bp .mt3-btn{align-self:flex-start;margin-top:auto}
.mtp-history-row{display:flex;align-items:center;gap:12px;padding:12px 16px;border-bottom:1px solid var(--mtp-line);flex-wrap:wrap}
.mtp-history-row:last-child{border-bottom:0}
.mtp-history-row .title{font-size:12.5px;font-weight:650;line-height:1.45;word-break:break-word}
.mtp-history-row .meta{font-size:11px;color:var(--mtp-text2);margin-top:3px}
.mtp-modal-mask{position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;z-index:9999;padding:20px}
.mtp-modal{background:var(--mtp-bg);border:1px solid var(--mtp-line);border-radius:14px;max-width:680px;width:100%;max-height:86vh;overflow:auto;
  padding:18px 20px;color:var(--mtp-text);box-shadow:0 20px 50px rgba(0,0,0,.25)}
.mtp-modal h3{font-size:15px;margin:0 0 4px;font-weight:650}
.mtp-modal .desc{font-size:12px;color:var(--mtp-text2);margin:0 0 14px;line-height:1.55}
.mtp-field{margin-bottom:14px}
.mtp-field>label{display:block;font-size:11px;font-weight:650;color:var(--mtp-text2);margin-bottom:6px}
.mtp-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;line-height:1.6}
.mtp-row input[type=number],.mtp-row input[type=text]{border:1px solid var(--mtp-line);border-radius:7px;padding:6px 8px;font:inherit;
  font-size:12px;background:transparent;color:inherit;outline:none;width:78px}
.mtp-row input:focus{border-color:var(--mtp-blue)}
.mtp-hint{font-size:11px;color:var(--mtp-text2);margin-top:6px;line-height:1.5}
.mtp-tier-row{display:flex;align-items:center;gap:10px;margin-bottom:8px}
.mtp-tier-row .name{width:72px;font-size:12px;color:var(--mtp-text2);flex:none}
.mtp-tier-row input{flex:1;min-width:0;border:1px solid var(--mtp-line);border-radius:7px;padding:7px 9px;font:inherit;font-size:12px;
  background:transparent;color:inherit;outline:none}
.mtp-tier-row input:focus{border-color:var(--mtp-blue)}
.mtp-tier-row select{flex:1;min-width:0;border:1px solid var(--mtp-line);border-radius:7px;padding:7px 9px;font:inherit;font-size:12px;
  background:transparent;color:inherit;outline:none}
.mtp-tier-row select:focus{border-color:var(--mtp-blue)}
.mtp-tier-row select:disabled{opacity:.6;cursor:not-allowed}
.mtp-route-check{border:1px solid var(--mtp-line);border-radius:8px;padding:8px 10px;font-size:11.5px;line-height:1.55;margin-top:4px}
.mtp-route-check.ok{border-color:var(--mtp-green,#16a34a);background:rgba(22,163,74,.08);color:var(--mtp-green,#15803d)}
.mtp-route-check.warn{border-color:var(--mtp-amber,#d97706);background:rgba(217,119,6,.08);color:var(--mtp-amber,#b45309)}
.mtp-route-check b{display:block;margin-bottom:2px}
.mtp-route-check ul{margin:4px 0 0;padding-left:18px}
.mtp-route-check small{display:block;margin-top:4px;opacity:.8}
.mtp-tier-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px}
.mtp-tier-head label{margin:0}
.mtp-modal-foot{display:flex;justify-content:flex-end;gap:8px;margin-top:18px;flex-wrap:wrap}
.mtp-kv{display:flex;gap:8px;font-size:12px;line-height:1.7;padding:3px 0;flex-wrap:wrap}
.mtp-kv .k{color:var(--mtp-text2);flex:0 0 72px}
.mtp-kv .v{flex:1;min-width:0;word-break:break-word}

/* ---------- 方法论库：pill 切换 + 两栏卡片化详情（对齐 prototype.html） ---------- */
.mt3-wrap .pb-tabs{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:12px}
.mt3-wrap .pb-tab{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--mtp-line);
  background:var(--mtp-bg);color:var(--mtp-text2);border-radius:20px;padding:5px 11px;font-size:12px;
  line-height:1.5;transition:.15s}
.mt3-wrap .pb-tab::before{content:attr(data-icon);font-size:13px;line-height:1}
.mt3-wrap .pb-tab:hover{border-color:#b8e6d8;color:var(--mtp-text);background:#f4fbf8}
.mt3-wrap .pb-tab.on{background:var(--mtp-accent);border-color:var(--mtp-accent);color:#fff;font-weight:650;
  box-shadow:0 2px 8px rgba(16,163,127,.26)}
.mt3-wrap .pb-tab.on:hover{background:var(--mtp-accent);border-color:var(--mtp-accent);color:#fff}
.mt3-wrap .pb-tab-n,.mt3-wrap .pb-tab-flag{display:inline-flex;align-items:center;justify-content:center;
  font-weight:600;line-height:16px;border-radius:10px;font-variant-numeric:tabular-nums}
.mt3-wrap .pb-tab-n{font-size:10px;min-width:18px;padding:0 5px;background:var(--mtp-gray-soft);color:var(--mtp-text2)}
.mt3-wrap .pb-tab-n::before{content:attr(data-n)}
.mt3-wrap .pb-tab.on .pb-tab-n{background:rgba(255,255,255,.24);color:#fff}
.mt3-wrap .pb-tab-flag{font-size:9px;line-height:15px;padding:0 5px;border-radius:8px;
  background:var(--mtp-purple-soft);color:var(--mtp-purple)}
.mt3-wrap .pb-tab-flag::before{content:attr(data-flag)}
.mt3-wrap .pb-tab.on .pb-tab-flag{background:rgba(255,255,255,.24);color:#fff}
.mt3-wrap .pb-detail{background:var(--mtp-bg);border:1px solid var(--mtp-line);border-radius:14px;
  box-shadow:0 1px 2px rgba(16,24,40,.04),0 4px 16px rgba(16,24,40,.04);padding:16px 18px 18px}
.mt3-wrap .pb-head{display:flex;align-items:flex-start;gap:11px;flex-wrap:wrap}
.mt3-wrap .pb-icon{width:40px;height:40px;flex:none;border-radius:11px;display:grid;place-items:center;
  font-size:19px;line-height:1;background:linear-gradient(135deg,var(--mtp-green-soft) 0%,var(--mtp-blue-soft) 100%)}
.mt3-wrap .pb-head-main{flex:1;min-width:180px}
.mt3-wrap .pb-name{margin:0;font-size:16px;font-weight:650;line-height:1.4;display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.mt3-wrap .pb-route{font-size:12px;color:var(--mtp-text2);margin-top:3px;line-height:1.5}
.mt3-wrap .pb-arrow{color:var(--mtp-accent);font-weight:600;margin:0 2px}
.mt3-wrap .pb-actions{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-left:auto;padding-top:2px}
.mt3-wrap .pb-actions .mt3-btn.sm{padding:5px 11px;font-size:12px}
.mt3-wrap .pb-del{color:var(--mtp-red);border-color:rgba(220,38,38,.35);background:#fff}
.mt3-wrap .pb-del:hover:not(:disabled){background:var(--mtp-red-soft);border-color:#eaa9a9}
.mt3-wrap .pb-desc{margin:10px 0 9px;font-size:12px;color:var(--mtp-text2);line-height:1.65}
.mt3-wrap .pb-kw{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px}
.mt3-wrap .pb-kw .tag{font-size:11px;border-radius:20px;padding:2px 9px;background:var(--mtp-gray-soft);
  border:1px solid var(--mtp-line);color:var(--mtp-text2)}
.mt3-wrap .pb-kw .tag::before{content:"#";color:var(--mtp-accent);font-weight:600;margin-right:1px}
.mt3-wrap .pb-grid{display:grid;grid-template-columns:minmax(250px,38%) minmax(0,1fr);gap:14px;align-items:start}
.mt3-wrap .pb-side{display:flex;flex-direction:column;gap:10px;min-width:0}
.mt3-wrap .pb-box{background:var(--mtp-gray-soft);border:1px solid var(--mtp-line);border-radius:10px;padding:11px 12px}
.mt3-wrap .pb-box-h{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:650;color:var(--mtp-text);margin-bottom:8px;line-height:1.4}
.mt3-wrap .pb-box-ic{width:18px;height:18px;flex:none;border-radius:5px;display:grid;place-items:center;
  font-size:10px;font-weight:700;background:var(--mtp-green-soft);color:var(--mtp-accent)}
.mt3-wrap .pb-box-ic.blue{background:var(--mtp-blue-soft);color:var(--mtp-blue)}
.mt3-wrap .pb-box-ic.amber{background:var(--mtp-amber-soft);color:var(--mtp-amber)}
.mt3-wrap .pb-count{margin-left:auto;font-size:10px;font-weight:600;color:var(--mtp-text3);background:var(--mtp-bg);
  border:1px solid var(--mtp-line);border-radius:10px;padding:0 7px;line-height:16px;white-space:nowrap;font-variant-numeric:tabular-nums}
.mt3-wrap .pb-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:7px}
.mt3-wrap .pb-list li{position:relative;font-size:12px;color:var(--mtp-text2);line-height:1.6;padding-left:20px}
.mt3-wrap .pb-list li b{color:var(--mtp-text);font-weight:600}
.mt3-wrap .pb-num{counter-reset:pbp}
.mt3-wrap .pb-num li{counter-increment:pbp}
.mt3-wrap .pb-num li::before{content:counter(pbp);position:absolute;left:0;top:2px;width:15px;height:15px;
  border-radius:50%;background:var(--mtp-green-soft);color:var(--mtp-accent);font-size:9px;font-weight:700;display:grid;place-items:center}
.mt3-wrap .pb-check li::before{content:"✓";position:absolute;left:0;top:1px;width:15px;height:15px;
  border-radius:4px;background:var(--mtp-blue-soft);color:var(--mtp-blue);font-size:9px;font-weight:700;display:grid;place-items:center}
.mt3-wrap .pb-std{display:flex;gap:5px;flex-wrap:wrap}
.mt3-wrap .pb-std .tag{font-size:10.5px;background:var(--mtp-bg);border:1px solid var(--mtp-line);
  color:var(--mtp-text2);padding:2px 7px;line-height:1.5}
.mt3-wrap .pb-roles{display:flex;flex-direction:column;gap:8px;min-width:0}
.mt3-wrap .pb-col-h{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:650;color:var(--mtp-text);line-height:1.4;padding:1px 2px}
.mt3-wrap .pb-role{background:var(--mtp-gray-soft);border:1px solid var(--mtp-line);border-radius:10px;
  padding:9px 11px 10px;transition:border-color .15s,background .15s,box-shadow .15s}
.mt3-wrap .pb-role:hover{border-color:#b8e6d8;background:#f5fbf9;box-shadow:0 2px 10px rgba(16,163,127,.08)}
.mt3-wrap .pb-role-top{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.mt3-wrap .pb-role-name{font-size:12.5px;font-weight:650;color:var(--mtp-text);line-height:1.4}
.mt3-wrap .pb-role-id{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:10px;color:var(--mtp-text3);
  background:var(--mtp-bg);border:1px solid var(--mtp-line);border-radius:5px;padding:0 5px;line-height:16px}
.mt3-wrap .pb-role-top .mtp-pill{font-size:10px;padding:1px 7px}
.mt3-wrap .pb-role-btn{margin-left:auto;background:var(--mtp-bg);border:1px solid var(--mtp-line);
  color:var(--mtp-text2);border-radius:6px;padding:2px 8px;font-size:10px;line-height:1.5;cursor:pointer;transition:.15s}
.mt3-wrap .pb-role-btn:hover{background:var(--mtp-blue-soft);border-color:#c7dbff;color:var(--mtp-blue)}
.mt3-wrap .pb-role-rows{display:flex;flex-direction:column;gap:4px;margin-top:7px}
.mt3-wrap .pb-row{display:flex;align-items:flex-start;gap:7px}
.mt3-wrap .pb-row-k{flex:none;font-size:10px;font-weight:600;line-height:16px;padding:0 5px;border-radius:4px;min-width:32px;text-align:center}
.mt3-wrap .pb-row-k.k-duty{background:var(--mtp-green-soft);color:var(--mtp-accent)}
.mt3-wrap .pb-row-k.k-deliv{background:var(--mtp-blue-soft);color:var(--mtp-blue)}
.mt3-wrap .pb-row-k.k-dod{background:var(--mtp-amber-soft);color:var(--mtp-amber)}
.mt3-wrap .pb-row-v{flex:1;min-width:0;font-size:11.5px;color:var(--mtp-text2);line-height:1.6;word-break:break-word}

/* ---------- v3.12 超时策略：对齐 prototype.html（小字使用 --mtp-text2 保证对比度） ---------- */
.mt3-wrap .to3-card{--mtp-text3:var(--mtp-text2);background:var(--mtp-bg);border:1px solid var(--mtp-line);border-radius:12px;
  box-shadow:0 1px 2px rgba(16,24,40,.04),0 4px 16px rgba(16,24,40,.04);padding:14px 15px;margin-bottom:16px;min-width:0}
.mt3-wrap .to3-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.mt3-wrap .to3-title{display:flex;align-items:center;gap:9px;min-width:0;flex:1}
.mt3-wrap .to3-ic{width:30px;height:30px;flex:none;border-radius:8px;background:var(--mtp-amber-soft);color:#92400e;
  display:grid;place-items:center;font-size:15px}
.mt3-wrap .to3-title strong{font-size:13px;line-height:1.45;color:var(--mtp-text)}
.mt3-wrap .to3-sub{font-size:11px;color:var(--mtp-text2);line-height:1.5;margin-top:2px;overflow-wrap:anywhere}
.mt3-wrap .to3-note{font-size:11px;color:var(--mtp-text2);line-height:1.5;overflow-wrap:anywhere}
.mt3-wrap .to3-grid{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:12px;margin-top:12px;align-items:start}
.mt3-wrap .to3-main,.mt3-wrap .to3-queue{min-width:0}
.mt3-wrap .to3-subhead{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-bottom:8px}
.mt3-wrap .to3-subhead strong{font-size:12px;font-weight:650;color:var(--mtp-text)}
.mt3-wrap .to3-member-list,.mt3-wrap .to3-queue-list{display:flex;flex-direction:column;gap:8px}
.mt3-wrap .to3-member{border:1px solid var(--mtp-line);border-radius:10px;padding:9px 11px;background:var(--mtp-bg);min-width:0}
.mt3-wrap .to3-member.state-warning{border-color:#f0cf9a;background:linear-gradient(180deg,#fffdf9 0%,var(--mtp-bg) 60%)}
.mt3-wrap .to3-member.state-overdue{border-color:#f0a2a2;background:linear-gradient(180deg,#fffafa 0%,var(--mtp-bg) 60%)}
.mt3-wrap .to3-member.state-requesting{border-color:#c7dbff;background:linear-gradient(180deg,#f8fbff 0%,var(--mtp-bg) 60%)}
.mt3-wrap .to3-member.state-stopped{border-color:#b8e6d8;background:linear-gradient(180deg,#f7fdfb 0%,var(--mtp-bg) 60%)}
.mt3-wrap .to3-member.state-screen{border-color:var(--mtp-line);background:var(--mtp-gray-soft)}
.mt3-wrap .to3-member.state-paused{border-color:var(--mtp-line);background:var(--mtp-gray-soft)}
.mt3-wrap .to3-cooldown-hint{color:#92400e;font-weight:600}
.mt3-wrap .to3-member-top{display:flex;align-items:center;gap:7px;flex-wrap:wrap;min-width:0}
.mt3-wrap .to3-member-top b{font-size:12px;font-weight:650}
.mt3-wrap .to3-member-top .to3-stage{margin-left:auto}
.mt3-wrap .to3-member-cap{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:5px;color:var(--mtp-text2);font-size:10.5px;line-height:1.5;overflow-wrap:anywhere}
.mt3-wrap .to3-member-cap b{color:var(--mtp-text);font-weight:600}
.mt3-wrap .to3-timer{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:7px;font-size:11px;color:var(--mtp-text2)}
.mt3-wrap .to3-time{font-size:12.5px;font-weight:700;color:var(--mtp-text);font-variant-numeric:tabular-nums;white-space:nowrap}
.mt3-wrap .to3-member.state-warning .to3-time{color:var(--mtp-amber)}
.mt3-wrap .to3-member.state-overdue .to3-time{color:var(--mtp-red)}
.mt3-wrap .to3-member.state-requesting .to3-time{color:var(--mtp-blue)}
.mt3-wrap .to3-member.state-stopped .to3-time,.mt3-wrap .to3-member.state-screen .to3-time{color:#0b8062}
.mt3-wrap .to3-bar{height:4px;margin-top:6px;border-radius:4px;background:var(--mtp-gray-soft);overflow:hidden}
.mt3-wrap .to3-bar i{display:block;height:100%;border-radius:4px;background:var(--mtp-blue);transition:width .35s linear}
.mt3-wrap .to3-member.state-warning .to3-bar i{background:var(--mtp-amber)}
.mt3-wrap .to3-member.state-overdue .to3-bar i{background:var(--mtp-red)}
.mt3-wrap .to3-member.state-stopped .to3-bar i{background:var(--mtp-accent)}
.mt3-wrap .to3-member.state-screen .to3-bar i{background:var(--mtp-text2)}
.mt3-wrap .to3-member-note{margin-top:7px;color:var(--mtp-text);font-size:11px;line-height:1.5;overflow-wrap:anywhere}
.mt3-wrap .to3-member-note.warn{color:#92400e}
.mt3-wrap .to3-member-note.danger{color:var(--mtp-red)}
.mt3-wrap .to3-member-note.info{color:var(--mtp-blue)}
.mt3-wrap .to3-member-actions{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:8px}
.mt3-wrap .to3-cap-note{margin-top:9px;padding:8px 10px;border:1px solid var(--mtp-line);border-radius:8px;background:var(--mtp-gray-soft);
  color:var(--mtp-text);font-size:10.5px;line-height:1.6;overflow-wrap:anywhere}
.mt3-wrap .to3-cap-note b{color:var(--mtp-text);font-weight:600}
.mt3-wrap .to3-queue-item{border:1px solid #f0cf9a;border-radius:9px;padding:9px 10px;background:#fffaf2;min-width:0}
.mt3-wrap .to3-queue-top{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.mt3-wrap .to3-queue-top b{font-size:12px;font-weight:650;color:var(--mtp-text)}
.mt3-wrap .to3-queue-elapsed{margin-left:auto;color:var(--mtp-red);font-size:11px;font-weight:650;font-variant-numeric:tabular-nums;white-space:nowrap}
.mt3-wrap .to3-queue-item p{margin:5px 0 0;color:var(--mtp-text);font-size:11px;line-height:1.55;overflow-wrap:anywhere}
.mt3-wrap .to3-queue-item .suggest{color:#92400e;font-weight:600}
.mt3-wrap .to3-queue-actions{display:flex;gap:5px;flex-wrap:wrap;margin-top:8px}
.mt3-wrap .to3-empty{padding:16px 10px;border:1px dashed var(--mtp-line);border-radius:9px;color:var(--mtp-text2);text-align:center;font-size:11px;line-height:1.6}
.mt3-wrap .to3-priority{margin-top:9px;padding:8px 10px;border:1px solid #c7dbff;border-radius:8px;background:var(--mtp-blue-soft);
  color:#1e40af;font-size:10.5px;line-height:1.6}
.mt3-wrap .to3-rule-list{margin:0;padding-left:20px;font-size:12px;color:var(--mtp-text);line-height:1.75}
.mt3-wrap .to3-rule-list li{margin-bottom:7px}
.mt3-wrap .to3-rule-list b{color:var(--mtp-text);font-weight:650}
.mt3-wrap .to3-rule-note{margin-top:12px;padding:9px 11px;border:1px solid #f0cf9a;border-radius:8px;background:#fffaf2;color:#92400e;font-size:11px;line-height:1.65}
.mt3-wrap .to3-config-form{margin-top:12px;padding:10px 11px;border:1px solid var(--mtp-line);border-radius:9px;background:var(--mtp-gray-soft);min-width:0}
.mt3-wrap .to3-config-title{font-size:12px;font-weight:650;color:var(--mtp-text);margin-bottom:3px}
.mt3-wrap .to3-config-hint{margin-bottom:9px}
.mt3-wrap .to3-config-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:7px;font-size:11.5px;color:var(--mtp-text)}
.mt3-wrap .to3-config-row label{flex:1;min-width:130px;overflow-wrap:anywhere}
.mt3-wrap .to3-config-row input.to3-input{width:82px;padding:5px 8px;border:1px solid var(--mtp-line);border-radius:7px;font-size:12px;background:var(--mtp-bg);color:var(--mtp-text);outline:none}
.mt3-wrap .to3-config-row input.to3-input:focus{border-color:var(--mtp-blue)}
.mt3-wrap .to3-config-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:11px}
.mt3-wrap .to3-config-notice{margin-top:9px;padding:7px 9px;border:1px solid #b8e6d8;border-radius:7px;background:#f2fbf8;color:#0b8062;font-size:11px;line-height:1.55;overflow-wrap:anywhere}
.mt3-wrap .to3-drawer-mask{justify-content:flex-end;padding:0}
.mt3-wrap .to3-drawer{width:min(390px,100%);height:100%;max-height:100vh;border-radius:0;margin:0;padding:18px 18px 24px;
  display:flex;flex-direction:column;overflow:auto}
.mt3-wrap .to3-drawer-head{display:flex;align-items:flex-start;gap:8px;padding-bottom:12px;border-bottom:1px solid var(--mtp-line)}
.mt3-wrap .to3-drawer-body{overflow:auto;flex:1;padding-top:12px}
.mt3-wrap .to3-drawer-sec{margin-top:10px;padding:10px 11px;border:1px solid var(--mtp-line);border-radius:9px;background:var(--mtp-gray-soft)}
.mt3-wrap .to3-drawer-sec h4{margin:0 0 4px;font-size:12px;font-weight:650;color:var(--mtp-text)}
.mt3-wrap .to3-drawer-sec p{margin:0 0 8px;font-size:11px;color:var(--mtp-text2);line-height:1.55}
.mt3-wrap .to3-drawer-sec .row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.mt3-wrap .to3-drawer-sec input.to3-input{width:86px;padding:5px 8px;border:1px solid var(--mtp-line);border-radius:7px;font-size:12px;background:var(--mtp-bg);color:var(--mtp-text);outline:none}
.mt3-wrap .to3-card .mt3-btn.sm,.mt3-wrap .to3-drawer .mt3-btn.sm{min-height:24px;padding:3px 8px}
/* 全局视图（所有工作区的运行中对话） */
.mtp-gv-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:9px 22px;background:var(--mtp-bg);border-bottom:1px solid var(--mtp-line);flex:0 0 auto}
.mtp-gv-bar-title{display:flex;align-items:center;gap:7px;font-size:12px;color:var(--mtp-text2);min-width:0}
.mtp-gv-bar-title strong{font-size:12.5px;color:var(--mtp-text);font-weight:650;white-space:nowrap}
.mtp-gv-muted{font-size:11px;color:var(--mtp-text2);line-height:1.55}
.mtp-gv-dot{width:7px;height:7px;border-radius:50%;background:var(--mtp-accent);box-shadow:0 0 0 3px var(--mtp-green-soft);flex:none;display:inline-block}
.mtp-gv-dot.pulse{animation:pulse 1.4s infinite}
.mtp-gv-filter-label{font-size:11px;color:var(--mtp-text2);white-space:nowrap}
.mtp-gv-select{max-width:310px;border:1px solid var(--mtp-line);border-radius:7px;padding:5px 8px;font:inherit;font-size:11.5px;background:var(--mtp-bg);color:var(--mtp-text);outline:none}
.mtp-gv-select:focus{border-color:var(--mtp-accent);box-shadow:0 0 0 3px var(--mtp-green-soft)}
.mtp-gv-count{display:inline-flex;align-items:center;gap:5px;font-size:10.5px;padding:2px 9px;border-radius:20px;background:var(--mtp-green-soft);color:#0b8062;font-weight:600;white-space:nowrap}
.mtp-gv-section{margin-bottom:16px}
.mtp-gv-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:12px}
.mtp-gv-card{background:var(--mtp-bg);border:1px solid var(--mtp-line);border-radius:12px;padding:13px 14px;box-shadow:0 1px 2px rgba(16,24,40,.04),0 4px 16px rgba(16,24,40,.04);cursor:pointer;transition:.15s;min-width:0;display:flex;flex-direction:column;gap:9px}
.mtp-gv-card:hover{border-color:#b8e6d8;box-shadow:0 4px 18px rgba(16,163,127,.12);transform:translateY(-1px)}
.mtp-gv-card.focused{border-color:var(--mtp-accent);box-shadow:0 0 0 2px var(--mtp-green-soft),0 4px 16px rgba(16,24,40,.04)}
.mtp-gv-card-head{display:flex;align-items:flex-start;gap:9px;flex-wrap:wrap}
.mtp-gv-avatar{width:32px;height:32px;flex:none;border-radius:9px;background:linear-gradient(135deg,var(--mtp-accent) 0%,var(--mtp-blue) 100%);color:#fff;display:grid;place-items:center;font-size:12px;font-weight:700}
.mtp-gv-title-wrap{flex:1;min-width:150px}
.mtp-gv-title{font-size:13px;font-weight:650;line-height:1.45;color:var(--mtp-text);overflow-wrap:anywhere}
.mtp-gv-sub{font-size:11px;color:var(--mtp-text2);line-height:1.55;margin-top:2px;overflow-wrap:anywhere}
.mtp-gv-pill{display:inline-flex;align-items:center;gap:4px;font-size:10px;padding:1px 7px;border-radius:20px;font-weight:600;white-space:nowrap}
.mtp-gv-pill.green{background:var(--mtp-green-soft);color:#0b8062}
.mtp-gv-pill.blue{background:var(--mtp-blue-soft);color:var(--mtp-blue)}
.mtp-gv-pill.amber{background:var(--mtp-amber-soft);color:var(--mtp-amber)}
.mtp-gv-pill.purple{background:var(--mtp-purple-soft);color:var(--mtp-purple)}
.mtp-gv-pill.gray{background:var(--mtp-gray-soft);color:var(--mtp-text2)}
.mtp-gv-pill.red{background:var(--mtp-red-soft);color:var(--mtp-red)}
.mtp-gv-card-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.mtp-gv-badge{margin-left:auto;font-size:10.5px;font-weight:600;color:#0b8062;background:var(--mtp-green-soft);border-radius:10px;padding:1px 8px;white-space:nowrap}
.mtp-gv-progress{height:5px;border-radius:4px;background:var(--mtp-gray-soft);overflow:hidden}
.mtp-gv-progress i{display:block;height:100%;background:var(--mtp-accent);border-radius:4px}
.mtp-gv-agents{display:flex;flex-direction:column;gap:5px}
.mtp-gv-agent{display:grid;grid-template-columns:auto auto auto minmax(0,1fr);align-items:center;gap:5px 7px;padding:5px 7px;border:1px solid var(--mtp-line);border-radius:7px;background:var(--mtp-gray-soft);font-size:11px;min-width:0}
.mtp-gv-agent-name{font-weight:650;color:var(--mtp-text);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:10.5px;overflow-wrap:anywhere}
.mtp-gv-agent-role{color:var(--mtp-text2);white-space:nowrap}
.mtp-gv-agent-model{color:var(--mtp-text2);font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mtp-gv-agent-task{grid-column:1/-1;color:var(--mtp-text2);line-height:1.5;overflow-wrap:anywhere}
.mtp-gv-lastlog{display:flex;align-items:flex-start;gap:6px;padding:7px 9px;border:1px dashed var(--mtp-line);border-radius:8px;background:var(--mtp-gray-soft);font-size:11px;line-height:1.55;color:var(--mtp-text2);min-width:0}
.mtp-gv-lastlog b{flex:none;color:var(--mtp-text);font-weight:650;font-size:10.5px}
.mtp-gv-lastlog span{overflow-wrap:anywhere}
.mtp-gv-card-foot{display:flex;align-items:center;gap:8px;margin-top:auto;padding-top:2px}
.mtp-gv-card-foot .mtp-gv-muted{font-size:10px}
.mtp-gv-empty{padding:18px;text-align:center;color:var(--mtp-text2);font-size:12px;border:1px dashed var(--mtp-line);border-radius:10px;background:var(--mtp-gray-soft)}
.mtp-gv-detail{margin-top:14px;background:var(--mtp-bg);border:1px solid var(--mtp-line);border-radius:12px;padding:14px 15px;box-shadow:0 1px 2px rgba(16,24,40,.04),0 4px 16px rgba(16,24,40,.04)}
.mtp-gv-detail-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;align-items:start}
.mtp-gv-detail-col{display:flex;flex-direction:column;gap:10px;min-width:0}
.mtp-gv-detail-card{background:var(--mtp-gray-soft);border:1px solid var(--mtp-line);border-radius:10px;padding:11px 12px;min-width:0}
.mtp-gv-detail-title{font-size:12px;font-weight:650;color:var(--mtp-text);margin-bottom:8px;line-height:1.4}
.mtp-gv-detail-main{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
.mtp-gv-detail-task{font-size:12px;color:var(--mtp-text2);line-height:1.6;margin:9px 0 7px;overflow-wrap:anywhere}
.mtp-gv-detail-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.mtp-gv-detail-list li{display:flex;align-items:flex-start;gap:7px;font-size:11.5px;color:var(--mtp-text2);line-height:1.55;overflow-wrap:anywhere}
.mtp-gv-detail-list li .mtp-pill{flex:none}
.mtp-gv-detail-list li b{color:var(--mtp-text)}
.mtp-gv-detail-log{display:flex;align-items:flex-start;gap:6px;font-size:11.5px;color:var(--mtp-text2);line-height:1.6;padding:5px 0;border-bottom:1px dashed var(--mtp-line);overflow-wrap:anywhere}
.mtp-gv-detail-log:last-child{border-bottom:0}
.mtp-gv-detail-log time{flex:none;font-size:10px;color:var(--mtp-text2);font-variant-numeric:tabular-nums;padding-top:2px}
.mtp-gv-task-conv{display:flex;flex-direction:column;gap:1px;min-width:0}
.mtp-gv-task-ws{font-size:10px;font-weight:600;color:var(--mtp-purple);line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mtp-gv-task-name{font-weight:600;color:var(--mtp-text);font-size:11.5px;line-height:1.45;overflow-wrap:anywhere}
.mtp-gv-task-sess{font-size:10px;color:var(--mtp-text2);font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
.mtp-gv-log-meta{display:flex;align-items:center;gap:4px;flex-wrap:nowrap;margin-bottom:3px;max-width:100%;min-width:0}
.mtp-gv-ws{flex:none;display:inline-block;font-size:10px;font-weight:600;color:var(--mtp-text2);background:var(--mtp-gray-soft);border-radius:10px;padding:1px 7px;line-height:1.5;white-space:nowrap}
.mtp-gv-conv{flex:0 1 auto;min-width:0;display:inline-block;font-size:10px;font-weight:600;color:#0b8062;background:var(--mtp-green-soft);border-radius:10px;padding:1px 7px;line-height:1.5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@media(max-width:760px){.mtp-gv-detail-grid{grid-template-columns:1fr}.mtp-gv-grid{grid-template-columns:1fr}.mtp-gv-select{max-width:100%}}
@media(max-width:1180px){.mtp-metrics{grid-template-columns:repeat(3,1fr)}}
@media(max-width:1060px){.mt3-wrap .pb-grid{grid-template-columns:1fr}}
@media(max-width:760px){.mt3-wrap .pb-actions{margin-left:0}}
@media(max-width:980px){
  .mtp-main{flex-direction:column}
  .mtp-inspector{width:auto;flex:0 0 auto;max-height:320px;border-left:0;border-top:1px solid var(--mtp-line)}
  .mtp-grid{grid-template-columns:1fr}
}
@media(max-width:680px){.mtp-metrics{grid-template-columns:repeat(2,1fr)}}
@media(max-width:1100px){.mt3-wrap .to3-grid{grid-template-columns:1fr}}
@media(max-width:460px){
  .mt3-wrap .to3-card{padding:11px 10px}
  .mt3-wrap .to3-head{flex-direction:column;align-items:stretch}
  .mt3-wrap .to3-title{width:100%;flex:none}
  .mt3-wrap .to3-head .mtp-pill,.mt3-wrap .to3-head .mt3-btn{align-self:flex-start}
  .mt3-wrap .to3-member{padding:8px 9px}
  .mt3-wrap .to3-member-top .to3-stage{margin-left:0}
  .mt3-wrap .to3-drawer{width:calc(100% - 14px);padding:14px 12px 20px}
  .mt3-wrap .to3-rule-list{font-size:11.5px}
}
`

    function ensureStyle () {
      if (typeof document === 'undefined' || !document.head) return
      let el = document.getElementById('mt3-style')
      if (!el) {
        el = document.createElement('style')
        el.id = 'mt3-style'
        document.head.appendChild(el)
      }
      if (el.textContent !== CSS) el.textContent = CSS
    }

    const ACCENTS = {
      blue: '#4a86e8', violet: '#8b6cf0', emerald: '#12a67a',
      amber: '#e5a028', rose: '#e5687c', cyan: '#28b6c8'
    }
    const COLORS = Object.keys(ACCENTS)
    const QUICK = [
      '做一个面向欧盟用户的健康数据 App，识别适用标准并动态编队',
      '做一个 AI 客服产品，包含评测与兜底方案',
      '修复插件升级后加载失败的问题并补充测试',
      '调研国内 AI 编程助手市场并输出 MRD'
    ]
    const STATUS_LABEL = {
      planning: '规划中', running: '进行中', waiting: '等待依赖', done: '已完成', stopped: '已停止'
    }
    const TASK_LABEL = { pending: '待开始', waiting: '等待', running: '进行中', done: '已完成' }
    const TIER_LABEL = { strong: '强推理', standard: '标准', economy: '经济' }
    const AGENT_COLORS = ['#10a37f', '#7c3aed', '#2563eb', '#d97706', '#dc2626', '#0891b2', '#db2777', '#65a30d']

    function nowTime () {
      const d = new Date()
      return d.toTimeString().slice(0, 8)
    }

    function parseTokenK (tokens) {
      const s = String(tokens == null ? '' : tokens).trim().toLowerCase().replace(/,/g, '')
      if (!s) return 0
      const m = s.match(/([\d.]+)\s*(k|m)?/)
      if (!m) return 0
      let n = parseFloat(m[1]) || 0
      if (m[2] === 'm') n *= 1000
      else if (!m[2] && n > 1000) n = n / 1000
      return n
    }

    function formatTokens (tokens) {
      const s = String(tokens == null ? '' : tokens).trim()
      if (!s) return '0 tok'
      return /tok/i.test(s) ? s : s + ' tok'
    }

    function agentTime (a) {
      if (a && a.time) return a.time
      if (a && a.updatedAt) return String(a.updatedAt).slice(11, 19) || '—'
      return '—'
    }

    function tierOf (a) {
      if (a && ['strong', 'standard', 'economy'].includes(a.tier)) return a.tier
      const eff = String((a && a.effort) || '').toLowerCase()
      if (eff.includes('high') || eff.includes('max')) return 'strong'
      if (eff.includes('low') || eff.includes('minimal')) return 'economy'
      if (eff.includes('medium')) return 'standard'
      const m = String((a && a.model) || '').toLowerCase()
      if (m.includes('reasoner') || m.includes('opus')) return 'strong'
      if (m.includes('mini') || m.includes('flash') || m.includes('haiku')) return 'economy'
      return 'standard'
    }

    function agentIcon (a) {
      if (a && a.icon) return a.icon
      const role = String((a && a.role) || '')
      const table = [
        ['安全', '安'], ['需求', '需'], ['分析', '析'], ['架构', '架'], ['设计', '设'], ['代码', '码'], ['实现', '码'],
        ['开发', '码'], ['测试', '测'], ['验收', '验'], ['调研', '研'], ['评审', '评'], ['文档', '文'], ['运营', '运'],
        ['数据', '数'], ['发布', '发'], ['监控', '监'], ['故障', '故'], ['增长', '增'], ['内容', '内'], ['用户', '用']
      ]
      for (const [k, v] of table) if (role.includes(k)) return v
      const name = String((a && a.name) || 'A').trim()
      return name ? name[0].toUpperCase() : 'A'
    }

    function pctOf (a) {
      if (a && typeof a.pct === 'number') return Math.max(0, Math.min(100, a.pct))
      const st = a && a.status
      if (st === 'done') return 100
      if (st === 'running') return 60
      if (st === 'planning') return 20
      return 0
    }

    function agentStatusInfo (status) {
      switch (status) {
        case 'done': return { cls: 'green', text: '✓ 已完成', pulse: false }
        case 'running': return { cls: 'blue', text: '运行中', pulse: true }
        case 'idle': return { cls: 'gray', text: '空闲', pulse: false }
        case 'waiting': return { cls: 'amber', text: '等待依赖', pulse: false }
        case 'planning': return { cls: 'purple', text: '规划中', pulse: true }
        case 'stopped': return { cls: 'gray', text: '已停止', pulse: false }
        default: return { cls: 'gray', text: status || '未知', pulse: false }
      }
    }

    /** v3.11 实时调度：成员卡的 429 冷却 / 上下文超限状态（优先于原始 status 展示）。 */
    function memberSchedInfo (a, sched) {
      if (!a || !sched || typeof sched !== 'object') return null
      const name = String(a.name || '').trim()
      if (!name) return null
      const ctx = Array.isArray(sched.contextExhausted) ? sched.contextExhausted : []
      if (ctx.some((ce) => ce && (ce.agent === name || ce.name === name || ce.member === name))) {
        return { cls: 'amber', text: '上下文超限（不可复用）', pulse: false }
      }
      const cool = Array.isArray(sched.cooldowns) ? sched.cooldowns : []
      if (cool.some((cd) => cd && (cd.agent === name || cd.name === name || cd.member === name))) {
        return { cls: 'amber', text: '429 冷却', pulse: false }
      }
      return null
    }

    function taskStatusPill (status) {
      const map = {
        done: ['green', '已完成', false],
        running: ['blue', '运行中', true],
        pending: ['gray', '待处理', false],
        waiting: ['amber', '等待依赖', false]
      }
      const info = map[status] || ['gray', status || '未知', false]
      return h('span', { className: 'mtp-pill ' + info[0] },
        info[2] && h('span', { className: 'mtp-dot pulse' }),
        info[1]
      )
    }

    function runStatusPill (status) {
      const map = {
        running: ['green', '执行中', true],
        done: ['green', '✓ 已完成', false],
        stopped: ['amber', '已停止', false]
      }
      const info = map[status] || ['gray', status || '未知', false]
      return h('span', { className: 'mtp-pill ' + info[0] },
        info[2] && h('span', { className: 'mtp-dot pulse' }),
        info[1]
      )
    }

    function formatDateTime (iso) {
      if (!iso) return '—'
      return String(iso).slice(0, 16).replace('T', ' ')
    }

    function totalTokensK (agents) {
      return (Array.isArray(agents) ? agents : []).reduce((s, a) => s + parseTokenK(a && a.tokens), 0)
    }

    const DEMO_AGENTS = {
      analyst: { name: 'analyst', role: '需求梳理', task: 'T1 · 梳理验收标准与边界条件', model: 'deepseek-chat', effort: 'low', status: 'done', tokens: '3.2k', time: '42s', scopes: '—', icon: '需', pct: 100 },
      architect: { name: 'architect', role: '架构设计', task: 'T2 · 设计编排层、投影契约与插件结构', model: 'deepseek-reasoner', effort: 'high', status: 'done', tokens: '6.8k', time: '1m 18s', scopes: '—', icon: '架', pct: 100 },
      coder: { name: 'coder', role: '代码实现', task: 'T3 · 实现 Host 编排服务与 Client 实时面板', model: 'deepseek-reasoner', effort: 'high', status: 'running', tokens: '11.4k', time: '2m 05s', scopes: 'index.js, client.js', icon: '码', pct: 68 },
      qa: { name: 'qa', role: '测试验收', task: 'T5 · 联调与自动化回归测试', model: 'deepseek-chat', effort: 'medium', status: 'waiting', tokens: '0', time: '—', scopes: 'tests/*', icon: '测', pct: 0 }
    }

    const DEMO_TASKS = [
      { id: 'T1', title: '梳理验收标准与边界条件', status: 'pending', owner: 'analyst', model: 'deepseek-chat · low', dep: '—', scope: '—' },
      { id: 'T2', title: '设计编排层、投影契约与插件结构', status: 'pending', owner: 'architect', model: 'deepseek-reasoner · high', dep: 'T1', scope: '—' },
      { id: 'T3', title: '实现 Host 编排服务与 Client 实时面板', status: 'pending', owner: 'coder', model: 'deepseek-reasoner · high', dep: 'T2', scope: 'index.js, client.js' },
      { id: 'T4', title: '策略注入与共享任务板打通', status: 'pending', owner: 'coder', model: 'deepseek-reasoner · high', dep: 'T2', scope: 'index.js' },
      { id: 'T5', title: '联调与自动化回归测试', status: 'waiting', owner: 'qa', model: 'deepseek-chat · medium', dep: 'T3, T4', scope: 'tests/*' }
    ]

    const DEMO_STEPS = [
      { log: '主 Agent 拆解目标为 5 项任务，决定采用 <b>星形编队</b>（最多 4 个并行子 Agent）。', decision: '拆解出 5 项任务，准备按依赖与任务类型实时创建子 Agent。' },
      { log: '实时创建 <code>analyst</code>（需求梳理）→ 分配 <b>deepseek-chat · low</b> 经济档。', add: 'analyst', decision: '需求梳理无需强推理，创建 analyst 并使用经济档模型。' },
      { log: '实时创建 <code>architect</code>（架构设计）→ 分配 <b>deepseek-reasoner · high</b> 强推理档。', add: 'architect', decision: '架构决策影响全局，创建 architect 并分配强推理档。' },
      { log: '实时创建 <code>coder</code>（Host/Client 实现）→ 分配 <b>deepseek-reasoner · high</b>；限定写范围 <code>index.js, client.js</code>。', add: 'coder', decision: '创建 coder 承担实现，通过 write_scopes 避免与其他成员写冲突。' },
      { log: '<code>analyst</code> 完成任务 T1，主 Agent 验收通过；创建 <code>qa</code>（联调验收）依赖 coder。', add: 'qa', done: 'analyst', decision: '验收 T1 后增补 qa，等待 coder 产出后开始联调。' },
      { log: '<code>architect</code> 完成任务 T2，输出编队策略与投影契约；<code>coder</code> 进入执行。', done: 'architect', decision: '架构已定稿，主 Agent 将契约同步给 coder，进入实现阶段。' },
      { log: '全部任务完成，主 Agent 汇总产出并归档本次编队决策与用量。', finish: true, decision: '5/5 任务已验收，运行报告已归档为可复用模板。', decisionLabel: '编队完成' }
    ]

    const DEMO_GOAL = '重新设计「星阵」插件，并给出可运行版本'
    const DEMO_DESC = '主 Agent 已拆解为 5 项任务，按任务并行度实时创建子 Agent；规划与实现使用强推理档位，验证与文档使用经济档位。'

    function demoBaseTasks () {
      return DEMO_TASKS.map((t) => Object.assign({}, t))
    }

    function demoStart () {
      return {
        goal: DEMO_GOAL,
        desc: DEMO_DESC,
        status: 'running',
        decision: '等待开始演示。点击「播放编队演示」，观察主 Agent 如何按任务动态创建子 Agent 并分配模型。',
        decisionLabel: '当前决策',
        agents: {},
        tasks: demoBaseTasks(),
        logs: [{ time: nowTime(), text: '创建团队运行 <b>「重新设计星阵插件」</b>，Team 模式已开启。', kind: 'system' }],
        idx: 0,
        playing: false,
        paused: false,
        snapshot: false
      }
    }

    function demoSnapshot () {
      const agents = {}
      Object.keys(DEMO_AGENTS).forEach((k) => { agents[k] = Object.assign({}, DEMO_AGENTS[k]) })
      const tasks = demoBaseTasks()
      tasks[0].status = 'done'
      tasks[1].status = 'done'
      tasks[2].status = 'running'
      const logs = [{ time: nowTime(), text: '创建团队运行 <b>「重新设计星阵插件」</b>，Team 模式已开启。', kind: 'system' }]
      for (let i = 0; i < 6; i++) logs.push({ time: nowTime(), text: DEMO_STEPS[i].log, kind: 'system' })
      return {
        goal: DEMO_GOAL,
        desc: DEMO_DESC,
        status: 'running',
        decision: DEMO_STEPS[5].decision,
        decisionLabel: '当前决策',
        agents,
        tasks,
        logs,
        idx: 6,
        playing: false,
        paused: true,
        snapshot: true
      }
    }

    function demoAdvance (prev) {
      if (!prev || prev.idx >= DEMO_STEPS.length) return prev ? Object.assign({}, prev, { playing: false, paused: true }) : prev
      const s = DEMO_STEPS[prev.idx]
      const agents = {}
      Object.keys(prev.agents || {}).forEach((k) => { agents[k] = Object.assign({}, prev.agents[k]) })
      const tasks = (prev.tasks || []).map((t) => Object.assign({}, t))
      const setTask = (id, patch) => { const t = tasks.find((x) => x.id === id); if (t) Object.assign(t, patch) }
      if (s.add && !agents[s.add] && DEMO_AGENTS[s.add]) {
        const base = Object.assign({}, DEMO_AGENTS[s.add])
        if (s.add === 'analyst') { base.status = 'running'; base.pct = 30; base.tokens = '1.1k'; base.time = '12s'; setTask('T1', { status: 'running' }) }
        else if (s.add === 'architect') { base.status = 'running'; base.pct = 20; base.tokens = '2.4k'; base.time = '35s'; setTask('T2', { status: 'running' }) }
        else if (s.add === 'coder') { base.status = 'running'; base.pct = 20; base.tokens = '4.6k'; base.time = '1m 02s'; setTask('T3', { status: 'running' }) }
        else if (s.add === 'qa') { base.status = 'waiting'; base.pct = 0; base.tokens = '0'; base.time = '—' }
        agents[s.add] = base
      }
      if (s.done && agents[s.done]) {
        agents[s.done] = Object.assign({}, agents[s.done], { status: 'done', pct: 100 })
        if (s.done === 'analyst') setTask('T1', { status: 'done' })
        if (s.done === 'architect') {
          setTask('T2', { status: 'done' })
          if (agents.coder) agents.coder = Object.assign({}, agents.coder, { status: 'running', pct: 68, tokens: '11.4k', time: '2m 05s' })
        }
      }
      if (s.finish) {
        Object.keys(agents).forEach((k) => { agents[k] = Object.assign({}, agents[k], { status: 'done', pct: 100 }) })
        tasks.forEach((t) => { t.status = 'done' })
      }
      const logs = (prev.logs || []).concat([{ time: nowTime(), text: s.log, kind: 'system' }])
      return Object.assign({}, prev, {
        idx: prev.idx + 1,
        agents,
        tasks,
        logs,
        decision: s.decision,
        decisionLabel: s.decisionLabel || '当前决策',
        status: s.finish ? 'done' : prev.status,
        playing: s.finish ? false : prev.playing,
        paused: s.finish ? true : prev.paused,
        snapshot: false
      })
    }

    function demoIntervene (prev, text) {
      if (!prev || !String(text || '').trim()) return prev
      const t = String(text).trim()
      const logs = (prev.logs || []).concat([{ time: nowTime(), text: '用户插话：' + t, kind: 'user' }])
      const agents = {}
      Object.keys(prev.agents || {}).forEach((k) => { agents[k] = Object.assign({}, prev.agents[k]) })
      const tasks = (prev.tasks || []).map((x) => Object.assign({}, x))
      const push = (txt) => logs.push({ time: nowTime(), text: txt, kind: 'system' })
      const setTask = (id, patch) => { const x = tasks.find((y) => y.id === id); if (x) Object.assign(x, patch) }
      let decision = prev.decision
      let decisionLabel = prev.decisionLabel || '当前决策'
      let playing = prev.playing
      let paused = prev.paused
      if (t.includes('经济') || t.includes('便宜')) {
        if (agents.qa) agents.qa = Object.assign({}, agents.qa, { model: 'deepseek-chat', effort: 'low' })
        setTask('T5', { model: 'deepseek-chat · low' })
        push('主 Agent 响应：将 <code>qa</code> 的模型调整为 <b>deepseek-chat · low</b>（经济档），任务 T5 同步更新。')
        decision = '已按用户要求将 qa 切换为经济档模型，其余编队不变。'
      } else if (t.includes('安全')) {
        if (!agents.security) {
          agents.security = { name: 'security', role: '安全审查', task: 'T6 · 审查插件权限与输入安全', model: 'deepseek-reasoner', effort: 'high', status: 'running', tokens: '1.4k', time: '18s', scopes: 'index.js', icon: '安', pct: 25 }
          tasks.push({ id: 'T6', title: '审查插件权限与输入安全', status: 'running', owner: 'security', model: 'deepseek-reasoner · high', dep: 'T3', scope: 'index.js' })
          push('主 Agent 响应：实时增补 <code>security</code>（安全审查），分配 <b>deepseek-reasoner · high</b> 与新任务 T6。')
          decision = '响应用户插话，实时扩编 1 名安全审查 Agent。'
        } else push('主 Agent 响应：安全审查 Agent 已在编队中，无需重复创建。')
      } else if (t.includes('暂停')) {
        playing = false
        paused = true
        push('主 Agent 响应：暂停新增子 Agent，现有成员继续执行。')
        decision = '已暂停扩编，现有成员继续执行。'
      } else {
        push('主 Agent 已收到插话，将结合当前编队状态在下一步决策中处理。')
      }
      return Object.assign({}, prev, { agents, tasks, logs, decision, decisionLabel, playing, paused, snapshot: false })
    }

    function statusTag (status) {
      const cls = status === 'done' ? 'green' : status === 'running' ? '' : status === 'waiting' ? 'amber' : status === 'stopped' ? 'rose' : 'violet'
      return h('span', { className: 'mt3-tag ' + cls }, STATUS_LABEL[status] || status || '进行中')
    }

    // 仅把受控的 <code>…</code> / <b>…</b> 标签还原为 React 元素，其余一律按纯文本渲染，避免 innerHTML 注入。
    function richText (text) {
      const src = String(text || '')
      const out = []
      const re = /<code>([\s\S]*?)<\/code>|<b>([\s\S]*?)<\/b>/g
      let last = 0
      let m
      let k = 0
      while ((m = re.exec(src)) !== null) {
        if (m.index > last) out.push(src.slice(last, m.index))
        if (m[1] !== undefined) out.push(h('code', { key: 'c' + k++ }, m[1]))
        else out.push(h('b', { key: 'b' + k++ }, m[2]))
        last = re.lastIndex
      }
      if (last < src.length) out.push(src.slice(last))
      return out.length ? out : src
    }

    function Panel (props) {
      const t = props.t || ((k) => zh[k] || k)
      const backToConversation = props.backToConversation || (() => {})
      // v3.11 会话归属：main 槽位是 root scope，宿主通过全局标准 prop `useSessions` 暴露当前选中会话
      // （ui-layout 的 DocumentTitle 与 ui-workspace 的 mainView retainedBy 同源）；旧宿主可用注入的
      // getCurrentSessionId 回退读取 uiSession.adapter.current。两者都拿不到时会话为空，请求保持旧全局兼容行为。
      let sessionId = ''
      try {
        if (typeof props.useSessions === 'function') {
          sessionId = props.useSessions((state) => {
            const byId = state && state.byId && typeof state.byId === 'object' ? state.byId : {}
            const rows = Object.keys(byId).map((k) => byId[k]).filter(Boolean)
            const current = rows.find((row) => row.retainedBy && (row.retainedBy.mainView ?? 0) > 0)
            if (!current || !current.id) return ''
            // mainView 停留在 subagent / side 子会话时，子会话 id 不对应任何运行；
            // 与宿主 currentRowSessionId 一致：沿 parentId 上溯到根会话（seen 防环，父缺失则停在本行）。
            let root = current
            const seen = new Set()
            while (root && (root.origin === 'subagent' || root.origin === 'side') && root.parentId) {
              if (seen.has(root.id)) break
              seen.add(root.id)
              const parent = byId[root.parentId]
              if (!parent || !parent.id) break
              root = parent
            }
            return root && root.id ? String(root.id) : ''
          })
        }
      } catch (e) { sessionId = '' }
      if (!sessionId && typeof props.getCurrentSessionId === 'function') {
        try { sessionId = props.getCurrentSessionId() || '' } catch (e) { sessionId = '' }
      }
      sessionId = String(sessionId || '').trim()
      const [data, setData] = useState(null)
      const [tab, setTab] = useState('live')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [goal, setGoal] = useState('')
      const [match, setMatch] = useState(null)
      const [standardMatch, setStandardMatch] = useState(null)
      const [standardIndustry, setStandardIndustry] = useState('')
      const [chosenPb, setChosenPb] = useState(null)
      const [intervene, setIntervene] = useState('')
      const [pbId, setPbId] = useState('ai-product-design')
      const [modal, setModal] = useState(null)
      const [policy, setPolicy] = useState(null)
      const [showConstitution, setShowConstitution] = useState(true)
      const [copied, setCopied] = useState('')
      const [rosterEditor, setRosterEditor] = useState(null)
      const [demo, setDemo] = useState(null)
      const [newTeamOpen, setNewTeamOpen] = useState(false)
      const [newPb, setNewPb] = useState('auto')
      const [policyOpen, setPolicyOpen] = useState(false)
      const [models, setModels] = useState(null)
      const [modelsLoading, setModelsLoading] = useState(false)
      const [reportRun, setReportRun] = useState(null)
      const [agentModal, setAgentModal] = useState(null)
      const [constitutionDraft, setConstitutionDraft] = useState(null)
      const [constitutionError, setConstitutionError] = useState('')
      const [constitutionBusy, setConstitutionBusy] = useState(false)
      const [constitutionResetOpen, setConstitutionResetOpen] = useState(false)
      const [constitutionResetError, setConstitutionResetError] = useState('')
      const [timeoutRulesOpen, setTimeoutRulesOpen] = useState(false)
      const [toConfigDraft, setToConfigDraft] = useState(null)
      const [toConfigError, setToConfigError] = useState('')
      const [toConfigNotice, setToConfigNotice] = useState('')
      const [toConfigBusy, setToConfigBusy] = useState(false)
      const [toDrawer, setToDrawer] = useState(null)
      const [toCustomMinutes, setToCustomMinutes] = useState('10')
      const [toError, setToError] = useState('')
      const [clock, setClock] = useState(0)
      const [gvWorkspaceFilter, setGvWorkspaceFilter] = useState('all')
      const [gvRunFilter, setGvRunFilter] = useState('all')
      const clockAnchorRef = useRef({ serverAt: 0, localAt: 0 })
      const importRef = useRef(null)
      const pendingRef = useRef(0)
      const policyRevRef = useRef('')
      const policyOpenRef = useRef(false)
      const demoTouchedRef = useRef(false)
      const autoDemoRef = useRef(null)
      const timelineRef = useRef(null)
      if (!autoDemoRef.current) autoDemoRef.current = demoSnapshot()

      useEffect(() => { ensureStyle() }, [])

      // 超时监控进行中时每 1 秒刷新展示时钟：以服务端快照为基准、本地单调增量插值。
      useEffect(() => {
        if (!data || !data.timeout || !data.timeout.summary || data.timeout.summary.monitored < 1) return undefined
        setClock((prev) => Math.max(prev, Date.now()))
        const timer = setInterval(() => setClock((prev) => Math.max(prev, Date.now())), 1000)
        return () => clearInterval(timer)
      }, [!!(data && data.timeout && data.timeout.summary && data.timeout.summary.monitored > 0)])

      // 新服务端快照到达时重置本地锚点，避免 serverAt 前进与本地增量重复累加。
      useEffect(() => {
        setClock((prev) => Math.max(prev, Date.now()))
      }, [data && data.timeout && data.timeout.serverAt])

      // 宪法编辑 / 恢复默认弹窗支持 Esc 取消（忙碌提交中不响应；与点击遮罩一致）。
      useEffect(() => {
        if (typeof document.addEventListener !== 'function') return undefined
        const onKey = (e) => {
          if (!e || e.key !== 'Escape' || constitutionBusy) return
          if (constitutionDraft != null) { setConstitutionDraft(null); setConstitutionError('') }
          if (constitutionResetOpen) { setConstitutionResetOpen(false); setConstitutionResetError('') }
          if (toDrawer != null) closeToDrawer()
        }
        document.addEventListener('keydown', onKey)
        return () => { document.removeEventListener('keydown', onKey) }
        }, [constitutionDraft != null, constitutionResetOpen, constitutionBusy, toDrawer != null])

      function load () {
        const url = sessionId ? ROUTE + '?sessionId=' + encodeURIComponent(sessionId) : ROUTE
        return fetch(url, { cache: 'no-store' })
          .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json() })
          .then((d) => {
            setData(d)
            if (d.updatedAt !== policyRevRef.current) {
              policyRevRef.current = d.updatedAt
              // 轮询只同步服务端新版本；策略弹窗打开时保留用户正在编辑的草稿，不能每 2.5 秒覆盖。
              if (!policyOpenRef.current) setPolicy(d.policy)
            }
            // 策略弹窗打开期间保留弹窗内的校验/保存错误，避免 2.5 秒轮询把错误提示清掉。
            if (!policyOpenRef.current) setError('')
            return d
          })
          .catch((e) => setError(t('error') + ': ' + e.message))
      }

      function loadModels () {
        setModelsLoading(true)
        return fetch(ROUTE_MODELS, { cache: 'no-store' })
          .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json() })
          .then((d) => { setModels(d); return d })
          .catch((e) => {
            const failed = { ok: false, error: '读取模型目录失败：' + e.message, routes: [], groups: [], selection: { enabled: false } }
            setModels(failed)
            return failed
          })
          .finally(() => setModelsLoading(false))
      }

      useEffect(() => {
        load()
        const timer = setInterval(() => {
          load()
        }, 2500)
        return () => clearInterval(timer)
      }, [sessionId, !!(data && data.runs && data.runs.some((r) => r.status === 'running'))])

      function api (action, extra, options) {
        const opts = options || {}
        pendingRef.current += 1
        setBusy(true)
        setError('')
        const send = (baseUpdatedAt, retried) => fetch(ROUTE_TEAM, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(Object.assign({ action, baseUpdatedAt }, sessionId ? { sessionId } : {}, extra || {}))
        }).then((r) => r.json()).then((res) => {
          const retryBase = nextConflictRetry(action, res, opts, retried)
          if (retryBase) return send(retryBase, true)
          if (shouldApplyState(action, res, opts)) {
            setData(res.state)
            if (action === 'update_policy' || action === 'reset' || action === 'import') {
              policyRevRef.current = res.state.updatedAt
              setPolicy(res.state.policy)
            }
          }
          if (res && !res.ok) setError(res.message || '操作失败')
          else if (res && res.message) setCopied(res.message)
          return res
        })
        return send(data && data.updatedAt, false)
          .catch((e) => { setError('请求失败: ' + e.message); return null })
          .finally(() => {
            pendingRef.current = Math.max(0, pendingRef.current - 1)
            setBusy(pendingRef.current > 0)
          })
      }

      function copy (text, label) {
        return Promise.resolve(navigator.clipboard && navigator.clipboard.writeText(text))
          .then(() => {
          setCopied(label || '已复制到剪贴板')
          setTimeout(() => setCopied(''), 2200)
          })
          .catch((e) => setError('复制失败：' + e.message))
      }

      const playbooks = (data && data.playbooks) || []
      const constitution = (data && data.constitution) || []
      const constitutionModified = !!(data && data.constitutionModified)
      const runs = (data && data.runs) || []
      const roster = (data && data.roster) || null
      // 服务端已按当前会话/所选 run 统一给出 currentRunId 与 roster。显式 currentRunId=null
      // （例如本会话尚无运行、或本会话运行已结束且其他会话在跑）不得回落到全局 running/runs[0]；
      // 仅旧 state 缺少 currentRunId 字段时才做兼容回退。
      const hasDataCurrentRun = !!(data && Object.prototype.hasOwnProperty.call(data, 'currentRunId'))
      const hasRosterCurrentRun = !!(roster && Object.prototype.hasOwnProperty.call(roster, 'currentRunId'))
      const explicitCurrentRun = hasDataCurrentRun || hasRosterCurrentRun
      const currentRunId = explicitCurrentRun
        ? (((data && data.currentRunId) || (roster && roster.currentRunId)) || null)
        : null
      const active = explicitCurrentRun
        ? (currentRunId ? (runs.find((r) => r && r.id === currentRunId) || null) : null)
        : (runs.find((r) => r && r.status === 'running') || runs[0] || null)
      const liveActive = !!(active && active.status === 'running')
      // 优先消费服务端 roster.currentMembers/historyMembers（选中本会话已结束 run 时其成员仍在 currentMembers）；
      // 旧格式缺失 roster.currentMembers 时回退到 active.agents。
      const currentMembers = roster && Array.isArray(roster.currentMembers)
        ? roster.currentMembers
        : (active && Array.isArray(active.agents) ? active.agents : [])
      const historyMembers = Array.isArray(roster && roster.historyMembers)
        ? roster.historyMembers
        : runs.filter((r) => r && (!active || r.id !== active.id) && r.status !== 'running').flatMap((r) => (Array.isArray(r.agents) ? r.agents : []).map((a) => Object.assign({}, a, { runId: r.id, role: a.role, runStatus: r.status, goal: r.goal || '' })))
      // 服务端 reusableMembers 已过滤 429 冷却/上下文超限成员；按名字建立可续接索引，
      // 历史成员区优先列出可续接成员及其名字，便于主 Agent 直接 send_message 续接。
      const reusableMembers = Array.isArray(data && data.reusableMembers) ? data.reusableMembers : []
      const reusableByName = new Map(reusableMembers.filter((m) => m && m.name).map((m) => [String(m.name), m]))
      const historyShown = [
        ...reusableMembers.map((m) => ({
          name: m.name,
          role: m.role || '子 Agent',
          runStatus: m.status || 'idle',
          goal: '',
          reusable: true
        })),
        ...historyMembers.filter((a) => !a || !a.name || !reusableByName.has(String(a.name))).map((a) =>
          Object.assign({}, a, { reusable: false })
        )
      ]
      const p = (data && data.policy) || policy || { maxAgents: 8, maxConcurrent: 4, budgetK: 100, modelTiers: {} }
      const currentPb = playbooks.find((x) => x.id === pbId) || playbooks[0]
      const viewIsDemo = !!demo || (!runs.length && !demoTouchedRef.current)
      const view = demo || (runs.length ? null : autoDemoRef.current)
      const liveRun = deriveLiveView(view, active)
      const sched = (!view && data && data.delegation && data.delegation.scheduling && typeof data.delegation.scheduling === 'object') ? data.delegation.scheduling : null
      const schedNum = (v, d) => (typeof v === 'number' && Number.isFinite(v)) ? v : d
      const schedBase = sched ? Math.max(1, schedNum(sched.baseConcurrency, Number(p.maxConcurrent) || 4)) : (Number(p.maxConcurrent) || 4)
      const schedEff = sched ? Math.max(1, schedNum(sched.effectiveConcurrency, schedBase)) : schedBase
      const schedCool = sched ? (Array.isArray(sched.cooldowns) ? sched.cooldowns.length : 0) : 0
      const schedCtx = sched ? (Array.isArray(sched.contextExhausted) ? sched.contextExhausted.length : 0) : 0
      const schedActive = sched ? Math.max(0, schedNum(sched.activeCount, 0)) : 0
      const schedLine = '建议并发 ' + schedEff + '/' + schedBase +
        (schedActive > 0 ? ' · 活动子 Agent ' + schedActive + ' 个' : '') +
        ' · 429 冷却 ' + schedCool + ' 项 · 上下文超限 ' + schedCtx + ' 项' +
        (schedActive > schedEff ? ' · 当前活动超过建议并发，请等待活动成员或先 list_agents 查空闲可续接成员并 send_message 续接，无匹配再新建' : '')
      const agentList = view ? (viewIsDemo ? Object.values(view.agents || {}) : (view.agents || [])) : []
      const taskList = view ? (view.tasks || []) : (active && Array.isArray(active.tasks) ? active.tasks : [])
      const logList = view ? (view.logs || []) : (active && Array.isArray(active.logs) ? active.logs : [])
      // 全局视图（跨所有工作区的全部运行中对话）：仅在 data.globalView 存在时启用；
      // 缺失时 live/tasks/logs 均回退既有 currentRunId / active 行为（不改会话归属逻辑）。
      const globalView = (data && data.globalView && typeof data.globalView === 'object') ? data.globalView : null
      const hasGlobalView = !!globalView
      const gvRunsRaw = hasGlobalView && Array.isArray(globalView.runs) ? globalView.runs.filter((r) => r && typeof r === 'object') : []
      const gvRunById = new Map(gvRunsRaw.map((r) => [String(r.id), r]))
      const gvAgentSource = hasGlobalView && Array.isArray(globalView.agents)
        ? globalView.agents.filter((a) => a && typeof a === 'object')
        : gvRunsRaw.flatMap((r) => (Array.isArray(r.agents) ? r.agents : []).filter(Boolean).map((a) => Object.assign({}, a, { runId: a.runId || r.id, sessionId: a.sessionId || r.sessionId, goal: a.goal || r.goal, workspaceId: a.workspaceId || r.workspaceId, workspaceName: a.workspaceName || r.workspaceName })))
      const gvTaskSource = hasGlobalView && Array.isArray(globalView.tasks)
        ? globalView.tasks.filter((t) => t && typeof t === 'object')
        : gvRunsRaw.flatMap((r) => (Array.isArray(r.tasks) ? r.tasks : []).filter(Boolean).map((t) => Object.assign({}, t, { runId: t.runId || r.id, sessionId: t.sessionId || r.sessionId, goal: t.goal || r.goal, workspaceId: t.workspaceId || r.workspaceId, workspaceName: t.workspaceName || r.workspaceName })))
      const gvLogSource = hasGlobalView && Array.isArray(globalView.logs)
        ? globalView.logs.filter((l) => l && typeof l === 'object')
        : gvRunsRaw.flatMap((r) => (Array.isArray(r.logs) ? r.logs : []).filter(Boolean).map((l) => Object.assign({}, l, { runId: l.runId || r.id, sessionId: l.sessionId || r.sessionId, goal: l.goal || r.goal, workspaceId: l.workspaceId || r.workspaceId, workspaceName: l.workspaceName || r.workspaceName })))
      const gvMetaOf = (item) => {
        const obj = (item && typeof item === 'object') ? item : {}
        const runKey = obj.runId != null ? obj.runId : obj.id
        const run = runKey != null ? gvRunById.get(String(runKey)) : null
        const src = run || {}
        return {
          runId: String(obj.runId != null ? obj.runId : (src.id != null ? src.id : '')),
          goal: String(obj.goal || src.goal || ''),
          workspaceId: String(obj.workspaceId || src.workspaceId || 'default'),
          workspaceName: String(obj.workspaceName || src.workspaceName || '默认工作区'),
          sessionId: String(obj.sessionId || src.sessionId || '')
        }
      }
      const gvWorkspaceList = (() => {
        if (!hasGlobalView) return []
        const derived = () => {
          const map = new Map()
          gvRunsRaw.forEach((r) => {
            const m = gvMetaOf(r)
            if (!map.has(m.workspaceId)) map.set(m.workspaceId, { id: m.workspaceId, name: m.workspaceName, runCount: 0 })
            map.get(m.workspaceId).runCount += 1
          })
          return Array.from(map.values())
        }
        if (Array.isArray(globalView.workspaces) && globalView.workspaces.length) {
          const list = globalView.workspaces.filter((w) => w && typeof w === 'object').map((w) => ({
            id: String(w.id || 'default'),
            name: String(w.name || '默认工作区'),
            runCount: typeof w.runCount === 'number' && Number.isFinite(w.runCount) ? w.runCount : gvRunsRaw.filter((r) => gvMetaOf(r).workspaceId === String(w.id || 'default')).length
          }))
          if (list.length) return list
        }
        return derived()
      })()
      const gvWorkspaceId = gvWorkspaceList.some((w) => w.id === gvWorkspaceFilter) ? gvWorkspaceFilter : 'all'
      const gvRunsInWorkspace = gvWorkspaceId === 'all' ? gvRunsRaw : gvRunsRaw.filter((r) => gvMetaOf(r).workspaceId === gvWorkspaceId)
      const gvRunId = gvRunsInWorkspace.some((r) => String(r.id) === gvRunFilter) ? gvRunFilter : 'all'
      const gvFilteredRuns = gvRunId === 'all' ? gvRunsInWorkspace : gvRunsInWorkspace.filter((r) => String(r.id) === gvRunId)
      const gvSelectedRun = gvRunId !== 'all' ? (gvFilteredRuns[0] || null) : null
      const gvSelectedWorkspace = gvWorkspaceId !== 'all' ? (gvWorkspaceList.find((w) => w.id === gvWorkspaceId) || null) : null
      const gvMatchFilter = (item) => {
        const m = gvMetaOf(item)
        if (gvWorkspaceId !== 'all' && m.workspaceId !== gvWorkspaceId) return false
        if (gvRunId !== 'all' && m.runId !== gvRunId) return false
        return true
      }
      const gvFilteredTasks = gvTaskSource.filter(gvMatchFilter)
      const gvFilteredLogs = gvLogSource.filter(gvMatchFilter)
      const gvAgentsOfRun = (run) => {
        const list = Array.isArray(run && run.agents) ? run.agents.filter(Boolean) : []
        if (list.length) return list
        return gvAgentSource.filter((a) => String(a && a.runId) === String(run && run.id))
      }
      const gvTasksOfRun = (run) => {
        const list = Array.isArray(run && run.tasks) ? run.tasks.filter(Boolean) : []
        if (list.length) return list
        return gvTaskSource.filter((t) => String(t && t.runId) === String(run && run.id))
      }
      const gvLogsOfRun = (run) => {
        const list = Array.isArray(run && run.logs) ? run.logs.filter(Boolean) : []
        if (list.length) return list
        return gvLogSource.filter((l) => String(l && l.runId) === String(run && run.id))
      }
      const gvMainOf = (run) => {
        const main = (run && run.mainAgent && typeof run.mainAgent === 'object') ? run.mainAgent : {}
        const tiers = (p && p.modelTiers && typeof p.modelTiers === 'object') ? p.modelTiers : {}
        const tierLabel = [tiers.strong, tiers.standard, tiers.economy].map((v) => (typeof v === 'string' ? v : (v && typeof v.label === 'string' ? v.label : ''))).find(Boolean) || '—'
        return {
          name: main.name || (run && run.mainName) || 'lead（主代理）',
          role: main.role || '主代理',
          model: main.model || (run && run.model) || tierLabel,
          statusText: main.statusText || (run && run.statusText) || ((run && run.status) === 'running' ? '运行中·正在调用工具' : ((run && run.status) || '未知')),
          currentTask: main.currentTask || (run && run.currentTask) || (run && run.goal) || '—'
        }
      }
      const gvWsCount = gvWorkspaceId !== 'all' ? 1 : new Set(gvFilteredRuns.map((r) => gvMetaOf(r).workspaceId)).size
      const gvConvCount = gvFilteredRuns.length
      const gvTaskCount = gvFilteredTasks.length
      const gvAgentCount = gvFilteredRuns.reduce((s, r) => s + gvAgentsOfRun(r).length, 0)
      const viewStatus = deriveViewStatus(view, liveRun)
      const doneTasks = taskList.filter((x) => x.status === 'done').length
      const totalK = agentList.reduce((s, a) => s + parseTokenK(a && a.tokens), 0)
      const budgetK = Math.max(1, Number(p.budgetK) || 100)
      const budgetPct = Math.min(100, Math.round(totalK / budgetK * 100))
      const tierCount = new Set(agentList.map((a) => tierOf(a))).size
      const canIntervene = viewIsDemo || !!(active && active.status === 'running')

      useEffect(() => {
        if (!demo || !demo.playing) return undefined
        const timer = setInterval(() => {
          setDemo((prev) => (prev && prev.playing ? demoAdvance(prev) : prev))
        }, 1450)
        return () => clearInterval(timer)
      }, [demo && demo.playing])

      useEffect(() => {
        const el = timelineRef.current
        if (el) el.scrollTop = el.scrollHeight
      }, [logList.length, viewIsDemo])

      function playDemo () {
        demoTouchedRef.current = true
        setDemo((prev) => {
          if (prev && !prev.snapshot && prev.idx < DEMO_STEPS.length && !prev.playing) {
            return Object.assign({}, prev, { playing: true, paused: false })
          }
          return Object.assign({}, demoStart(), { playing: true, paused: false })
        })
      }

      function pauseDemo () {
        demoTouchedRef.current = true
        setDemo((prev) => (prev ? Object.assign({}, prev, { playing: false, paused: true, snapshot: false }) : prev))
      }

      function resetDemo () {
        setError('')
        setIntervene('')
        if (runs.length) {
          setDemo(null)
          load()
        } else {
          setDemo(Object.assign({}, demoSnapshot(), { paused: true, playing: false }))
        }
      }

      function doIntervene (textArg) {
        const text = String(textArg !== undefined ? textArg : intervene).trim()
        if (!text) return
        if (viewIsDemo) {
          const base = demo || autoDemoRef.current
          setDemo(demoIntervene(base, text))
          setIntervene('')
          return
        }
        if (!active || active.status !== 'running') {
          setError('当前没有进行中的团队运行，无法发送干预。')
          return
        }
        api('intervene', { text, runId: active.id }).then((r) => { if (r && r.ok) setIntervene('') })
      }

      function openNewTeam (playbookId) {
        setNewPb(playbookId || 'auto')
        setNewTeamOpen(true)
      }

      function startRunFromModal () {
        const g = goal.trim()
        if (!g) return
        const payload = { goal: g }
        if (newPb === 'free') payload.autoMatch = false
        else if (newPb !== 'auto') payload.playbookId = newPb
        else payload.autoMatch = true
        api('start_run', payload).then((res) => {
          if (res && res.ok) {
            demoTouchedRef.current = true
            setDemo(null)
            setNewTeamOpen(false)
            setTab('live')
            setGoal('')
            setMatch(null)
            setStandardMatch(null)
          }
        })
      }

      function openPolicy () {
        setError('')
        setPolicy(Object.assign({}, p, { methodologyPolicy: policyValueOf(p), modelTiers: Object.assign({}, p.modelTiers || {}) }))
        policyOpenRef.current = true
        setPolicyOpen(true)
        setModels(null)
        loadModels()
      }

      function closePolicy () {
        policyOpenRef.current = false
        setPolicyOpen(false)
      }

      function savePolicy () {
        const d = policy || p
        const budgetErr = budgetErrorOf(d.budgetK)
        if (budgetErr) { setError(budgetErr); return }
        const policyValue = policyValueOf(d)
        const catalogReady = !!(models && models.ok && Array.isArray(models.routes) && models.routes.length)
        api('update_policy', {
          maxAgents: Number(d.maxAgents),
          maxConcurrent: Number(d.maxConcurrent),
          budgetK: Number(d.budgetK),
          methodologyPolicy: policyValue,
          bindPlaybookByDefault: policyValue === 'bind',
          modelTiers: catalogReady
            ? {
                strong: resolveTierValue((d.modelTiers || {}).strong, models),
                standard: resolveTierValue((d.modelTiers || {}).standard, models),
                economy: resolveTierValue((d.modelTiers || {}).economy, models)
              }
            : (d.modelTiers || {})
        }, { preserveDraft: true, retryConflict: true }).then((res) => {
          if (res && res.ok) closePolicy()
        }).catch((e) => { setError('请求失败: ' + e.message) })
      }

      /* ---------- 通用工作宪法：编辑 / 恢复默认 ---------- */
      function openConstitutionEditor () {
        setConstitutionError('')
        setConstitutionDraft(constitution.join('\n'))
      }

      function closeConstitutionEditor () {
        if (constitutionBusy) return
        setConstitutionDraft(null)
        setConstitutionError('')
      }

      function saveConstitution () {
        if (constitutionBusy || constitutionDraft == null) return
        const parsed = parseConstitutionLines(constitutionDraft)
        if (parsed.error) { setConstitutionError(parsed.error); return }
        setConstitutionError('')
        setConstitutionBusy(true)
        api('update_constitution', { constitution: parsed.lines }).then((res) => {
          if (res && res.ok) {
            setConstitutionDraft(null)
            setConstitutionError('')
          } else {
            setConstitutionError((res && res.message) || '保存通用工作宪法失败，请重试。')
          }
        }).catch((e) => {
          setConstitutionError('请求失败: ' + ((e && e.message) || String(e)))
        }).finally(() => { setConstitutionBusy(false) })
      }

      function openConstitutionReset () {
        if (!constitutionModified) return
        setConstitutionResetError('')
        setConstitutionResetOpen(true)
      }

      function closeConstitutionReset () {
        if (constitutionBusy) return
        setConstitutionResetOpen(false)
        setConstitutionResetError('')
      }

      function confirmConstitutionReset () {
        if (constitutionBusy) return
        setConstitutionResetError('')
        setConstitutionBusy(true)
        api('reset_constitution', {}).then((res) => {
          if (res && res.ok) {
            setConstitutionResetOpen(false)
            setConstitutionResetError('')
          } else {
            setConstitutionResetError((res && res.message) || '恢复默认通用工作宪法失败，请重试。')
          }
        }).catch((e) => {
          setConstitutionResetError('请求失败: ' + ((e && e.message) || String(e)))
        }).finally(() => { setConstitutionBusy(false) })
      }

      function startRun (playbookId) {
        const free = chosenPb === 'free'
        api('start_run', {
          goal,
          playbookId: free ? undefined : (playbookId || chosenPb || undefined),
          autoMatch: !free && !chosenPb
        })
          .then((res) => { if (res && res.ok) { setChosenPb(null); setMatch(null); setTab('live') } })
      }

      function doMatch () {
        if (!goal.trim()) return
        api('match_playbook', { goal }).then((res) => {
          if (res && res.ok) {
            setMatch(res.match)
            setChosenPb(res.match.playbook ? res.match.playbook.id : 'free')
          }
        })
        api('match_standard', { goal }).then((res) => {
          if (res && res.ok) setStandardMatch(res.match)
        })
      }

      function openRoleCard (pb, roleName) {
        const activeRun = active || runs.find((r) => r.status === 'running') || runs[0]
        api('role_card', {
          playbookId: pb ? pb.id : undefined,
          roleName,
          goal: goal || undefined,
          standardIds: activeRun && activeRun.standardIds
        }).then((res) => {
          if (res && res.ok) setModal({ title: '角色卡 · ' + (pb ? pb.name : '自由编队'), text: res.roleCard })
        })
      }

      function previewPrompt () {
        api('preview').then((res) => {
          if (res && res.ok) setModal({ title: '当前注入主 Agent 的提示词', text: res.promptText })
        })
      }

      /* ---------- v3.12 超时策略：真实状态、规则摘要与用户干预抽屉 ---------- */
      const timeoutData = (data && data.timeout) || { config: TO3_DEFAULT, members: {}, queue: [], summary: { total: 0, monitored: 0, pending: 0 }, serverAt: 0 }
      const timeoutConfig = timeoutData.config || TO3_DEFAULT
      const timeoutServerAt = Number.isFinite(timeoutData.serverAt) && timeoutData.serverAt > 0 ? timeoutData.serverAt : 0
      if (clockAnchorRef.current.serverAt !== timeoutServerAt) {
        clockAnchorRef.current = { serverAt: timeoutServerAt, localAt: Date.now() }
      }
      const timeoutElapsed = Math.max(0, (Number(clock) || 0) - clockAnchorRef.current.localAt)
      const timeoutNow = (clockAnchorRef.current.serverAt || clockAnchorRef.current.localAt) + timeoutElapsed
      const timeoutMembers = Object.keys(timeoutData.members || {}).map((k) => to3MemberView(timeoutData.members[k], timeoutConfig, timeoutElapsed, timeoutNow, t))
      const timeoutQueue = (timeoutData.queue || []).map((q) => Object.assign({}, q, {
        overdueText: '已超时 ' + to3Fmt(Math.max(0, (q.overdueMs || 0) + timeoutElapsed)),
        disposeText: (q.disposedByLead || q.userPriority)
          ? '已处置 · 不再自动升级'
          : ((q.disposeLeftMs || 0) - timeoutElapsed <= 0
            ? '等待自动升级'
            : '距自动升级 ' + to3Fmt(Math.max(0, (q.disposeLeftMs || 0) - timeoutElapsed)))
      }))
      const timeoutSummary = timeoutData.summary || { total: 0, monitored: 0, pending: 0 }
      const toDrawerMember = toDrawer ? timeoutMembers.find((m) => m.name === toDrawer) || null : null

      function closeToDrawer () {
        setToDrawer(null)
        setToCustomMinutes('10')
        setToError('')
      }

      function openToDrawer (name) {
        setToError('')
        setToCustomMinutes('10')
        setToDrawer(name)
      }

      function to3Act (name, op, extra) {
        if (!active || active.status !== 'running') {
          setError('当前没有进行中的团队运行，无法执行超时干预。')
          return
        }
        const payload = Object.assign({ runId: active.id, name, op }, extra || {})
        api('timeout_action', payload).then((res) => {
          if (res && res.ok) {
            if (op === 'cancel-monitor' || op === 'restore-monitor') closeToDrawer()
            return
          }
          const msg = (res && res.message) || '超时干预失败，请稍后重试'
          setToError(msg)
          setError(msg)
        }).catch((e) => {
          const msg = '超时干预失败: ' + ((e && e.message) || '请求异常')
          setToError(msg)
          setError(msg)
        })
      }

      function to3Custom (name) {
        const raw = String(toCustomMinutes == null ? '' : toCustomMinutes).trim()
        const n = Number(raw)
        if (!raw || !Number.isFinite(n) || Math.floor(n) !== n || n < 1 || n > 120) {
          setToError('请输入 1–120 的整数分钟')
          return
        }
        setToError('')
        to3Act(name, 'extend-custom', { minutes: n })
      }

      function openTimeoutRules () {
        const rawPct = Math.round((timeoutConfig && timeoutConfig.warningRatio != null ? timeoutConfig.warningRatio : TO3_CONFIG_DEFAULT.warningRatioPct / 100) * 100)
        setToConfigDraft(to3DraftOf(timeoutConfig))
        setToConfigError(Number.isFinite(rawPct) && (rawPct < 50 || rawPct > 95)
          ? t('timeout.invalidWarningRatio') + '（当前后端值 ' + rawPct + '%，已夹取到 50–95 以便保存）'
          : '')
        setToConfigNotice('')
        setTimeoutRulesOpen(true)
      }

      function closeTimeoutRules () {
        setTimeoutRulesOpen(false)
        setToConfigError('')
        setToConfigNotice('')
      }

      function setToConfigField (k, v) {
        setToConfigDraft(Object.assign({}, toConfigDraft || to3DraftOf(timeoutConfig), { [k]: v }))
        setToConfigError('')
        setToConfigNotice('')
      }

      function saveTo3Config (restoreDefault) {
        if (toConfigBusy) return
        const d = restoreDefault
          ? { timeoutMinutes: String(TO3_CONFIG_DEFAULT.timeoutMinutes), warningRatio: String(TO3_CONFIG_DEFAULT.warningRatioPct), disposeMinutes: String(TO3_CONFIG_DEFAULT.disposeMinutes) }
          : (toConfigDraft || to3DraftOf(timeoutConfig))
        const err = to3ConfigErrorOf(d, t)
        if (err) { setToConfigError(err); setToConfigNotice(''); return }
        const parsed = {
          timeoutMinutes: to3Int(d.timeoutMinutes, 1, 120),
          warningRatio: to3Int(d.warningRatio, 50, 95) / 100,
          disposeMinutes: to3Int(d.disposeMinutes, 1, 30)
        }
        setToConfigError('')
        setToConfigBusy(true)
        api('timeout_config', parsed).then((res) => {
          if (res && res.ok) {
            const notice = t('timeout.configSaved')
            setToConfigNotice(notice)
            setCopied(notice)
            setToConfigDraft(to3DraftOf(Object.assign({}, timeoutConfig, parsed)))
          } else {
            setToConfigNotice('')
            setToConfigError((res && res.message) || t('timeout.configSaveFailed'))
          }
        }).catch((e) => {
          setToConfigNotice('')
          setToConfigError(t('timeout.configSaveFailed') + ' ' + ((e && e.message) || ''))
        }).finally(() => { setToConfigBusy(false) })
      }

      function renderTimeoutSection () {
        const pill = '共 ' + timeoutSummary.total + ' 名 · 受监控 ' + timeoutSummary.monitored + ' · 待处置 ' + timeoutSummary.pending
        return h('div', { className: 'to3-card', 'data-role': 'timeout-section', 'aria-label': '超时策略' },
          h('div', { className: 'to3-head' },
            h('div', { className: 'to3-title' },
              h('span', { className: 'to3-ic', 'aria-hidden': 'true' }, '⏱'),
              h('div', null,
                h('strong', null, '超时策略 · 主 Agent 主动干预 / 用户手动干预'),
                h('div', { className: 'to3-sub', 'data-role': 'timeout-subtitle' }, '当前 ' + timeoutConfig.timeoutMinutes + ' 分钟超时 · ' + Math.round(timeoutConfig.warningRatio * 100) + '% 即将超时 · 超时后 ' + timeoutConfig.disposeMinutes + ' 分钟未处置自动升级 · 用户干预立即生效（' + t('timeout.newOnlyNote') + '）')
              )
            ),
            h('span', { className: 'mtp-pill gray', 'data-role': 'timeout-summary' }, pill),
            h('button', { className: 'mt3-btn sm', type: 'button', onClick: openTimeoutRules }, '规则摘要')
          ),
          h('div', { className: 'to3-grid' },
            h('div', { className: 'to3-main' },
              h('div', { className: 'to3-subhead' },
                h('strong', null, '子 Agent 超时监控'),
                h('span', { className: 'to3-note' }, '阶段标签 · 倒计时 · 后端能力差异')
              ),
              h('div', { className: 'to3-member-list' },
                timeoutMembers.length
                  ? timeoutMembers.map((m) => h('div', { key: m.name, className: 'to3-member state-' + m.stageCls, title: '超时监控：' + m.stageLabel + ' · ' + m.timeText },
                      h('div', { className: 'to3-member-top' },
                        h('b', null, m.name),
                        m.role && h('span', { className: 'to3-note' }, m.role),
                        h('span', { className: 'mtp-pill ' + m.stagePill + ' to3-stage' },
                          (m.stage === 'overdue' || m.stage === 'warning') && h('span', { className: 'mtp-dot pulse' }),
                          ' ', m.stageLabel
                        )
                      ),
                      h('div', { className: 'to3-member-cap' },
                        h('b', null, m.capLabel), '· ', m.capShort, '· ', m.capDetail,
                        m.cooldownHint && h('span', { className: 'to3-cooldown-hint', 'data-role': 'timeout-cooldown-hint' }, ' · ', m.cooldownHint)
                      ),
                      h('div', { className: 'to3-timer' },
                        h('span', null, '超时倒计时'),
                        h('span', { className: 'to3-time', 'data-role': 'timeout-time' }, m.timeText),
                        h('span', null, m.detail)
                      ),
                      h('div', { className: 'to3-bar' }, h('i', { style: { width: m.barWidth + '%' } })),
                      h('div', { className: 'to3-member-note ' + (m.stage === 'overdue' ? 'danger' : m.stage === 'warning' ? 'warn' : m.stage === 'requesting' ? 'info' : '') }, m.note),
                      h('div', { className: 'to3-member-actions' },
                        h('span', { className: 'to3-note' }, '用户干预优先于主 Agent'),
                        m.stage === 'stopped'
                          ? h('button', { className: 'mt3-btn sm', type: 'button', disabled: true }, m.stageLabel)
                          : m.monitorCanceled
                            ? h('button', { className: 'mt3-btn sm', type: 'button', onClick: () => to3Act(m.name, 'restore-monitor') }, '恢复超时监控')
                            : m.requestStatus === 'requesting'
                              ? h('span', { className: 'mtp-pill blue' }, '已发送停止请求，等待宿主确认')
                              : h('button', { className: 'mt3-btn sm', type: 'button', 'data-role': 'timeout-intervene', onClick: () => openToDrawer(m.name) }, '干预')
                      )
                    ))
                  : h('div', { className: 'to3-empty' }, '本次运行尚未登记受监控的子 Agent；成员由主 Agent 通过 star_report report_agent 登记后自动开始计时。')
              ),
              h('div', { className: 'to3-cap-note' },
                h('b', null, '后端能力差异：'),
                '本地 spawn「可强制停止」，宿主确认后显示「已停止」；Codex / Claude Code 等外部后端「仅能请求停止，无法确认进程终止」，请求中显示「请求停止中」，宿主确认后显示「停止请求已处理」。'
              )
            ),
            h('div', { className: 'to3-queue' },
              h('div', { className: 'to3-subhead' },
                h('strong', null, '待主 Agent 处置'),
                h('span', { className: 'mtp-pill amber', 'data-role': 'timeout-queue-count' }, timeoutQueue.length + ' 条')
              ),
              h('div', { className: 'to3-queue-list' },
                timeoutQueue.length
                  ? timeoutQueue.map((q) => h('div', { key: q.name, className: 'to3-queue-item' },
                      h('div', { className: 'to3-queue-top' },
                        h('b', null, q.name),
                        h('span', { className: 'mtp-pill ' + (q.capStrong ? 'green' : 'amber') }, q.backendLabel),
                        h('span', { className: 'to3-queue-elapsed' }, q.overdueText)
                      ),
                      h('p', null, q.role, ' · ', h('span', { className: 'suggest' }, q.suggest)),
                      h('p', null, q.capDetail),
                      h('p', null, '处置窗口：', q.disposeText, '（超时后 ' + timeoutConfig.disposeMinutes + ' 分钟未处置自动升级）'),
                      h('div', { className: 'to3-queue-actions' },
                        h('button', { className: 'mt3-btn sm primary', type: 'button', onClick: () => to3Act(q.name, 'extend') }, '延长'),
                        h('button', { className: 'mt3-btn sm', type: 'button', onClick: () => to3Act(q.name, 'urge') }, '催促'),
                        h('button', { className: 'mt3-btn sm', type: 'button', onClick: () => to3Act(q.name, 'reassign') }, '改派'),
                        h('button', { className: 'mt3-btn sm', type: 'button', onClick: () => to3Act(q.name, 'split') }, '拆分重试'),
                        h('button', { className: 'mt3-btn sm danger', type: 'button', onClick: () => to3Act(q.name, 'stop') }, '请求停止')
                      )
                    ))
                  : h('div', { className: 'to3-empty' }, '当前没有待处置的超时成员。')
              ),
              h('div', { className: 'to3-priority' }, '用户干预立即生效且优先于主 Agent 自动处置；处置项移出队列并写入决策日志（标注「来源：主 Agent」/「来源：用户」）。')
            )
          )
        )
      }

      function renderTimeoutRulesModal () {
        const d = toConfigDraft || to3DraftOf(timeoutConfig)
        const warnPct = Math.round(timeoutConfig.warningRatio * 100)
        const remainPct = 100 - warnPct
        return h('div', { className: 'mtp-modal-mask', onClick: () => setTimeoutRulesOpen(false), 'data-role': 'timeout-rules-mask' },
          h('div', { className: 'mtp-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '超时策略 · 规则摘要', onClick: (e) => e.stopPropagation(), 'data-role': 'timeout-rules-modal' },
            h('h3', null, '⏱ 超时策略 · 规则摘要'),
            h('p', { className: 'desc' }, '主 Agent 主动干预与用户手动干预并行；以下规则显示当前配置值，可在下方编辑（来源：用户）。'),
            h('ol', { className: 'to3-rule-list' },
              h('li', null, h('b', null, '当前 ' + timeoutConfig.timeoutMinutes + ' 分钟超时'), '（可配置，1–120 整数分钟）：子 Agent 从运行开始计时，使用当前配置值或用户自定义时长。'),
              h('li', null, h('b', null, warnPct + '% 即将超时阈值'), '：剩余时间低于 ' + remainPct + '% 时标记「即将超时」（琥珀色），插件提示主 Agent，可延长、催促或改派。'),
              h('li', null, h('b', null, '超时后 ' + timeoutConfig.disposeMinutes + ' 分钟未处置自动升级'), '：超时后进入「待主 Agent 处置」队列；主 Agent 选择延长 / 催促 / 改派 / 拆分重试 / 请求停止后条目移出并写入决策日志（来源：主 Agent）；超过 ' + timeoutConfig.disposeMinutes + ' 分钟未处置则自动升级提醒。'),
              h('li', null, h('b', null, '用户干预立即生效'), '且优先于主 Agent 自动处置：成员卡片或监控条「干预」入口支持 +5 分钟、自定义分钟数、催促主 Agent、改派、拆分重试、请求停止、取消超时监控（恢复不限时），写入决策日志并标注「来源：用户」。'),
              h('li', null, h('b', null, '后端能力差异：'), '本地 spawn「可强制停止」并可由宿主确认退出；Codex / Claude Code 等外部后端「仅能请求停止，无法确认进程终止」。'),
              h('li', null, h('b', null, '停止请求与宿主确认分开：'), '发出停止后显示「已发送停止请求，等待宿主确认」；宿主确认停止事件后，本地 spawn 显示「已停止」，外部后端显示「停止请求已处理」（未确认进程终止）。'),
              h('li', null, h('b', null, '联动口径：'), t('timeout.linkageNote'))
            ),
            h('div', { className: 'to3-rule-note', 'data-role': 'timeout-rules-note' }, '当前配置：超时 ' + timeoutConfig.timeoutMinutes + ' 分钟、预警阈值 ' + warnPct + '%（剩余 ' + remainPct + '%）、处置窗口 ' + timeoutConfig.disposeMinutes + ' 分钟；' + t('timeout.newOnlyNote')),
            h('div', { className: 'to3-config-form', 'data-role': 'timeout-config-form' },
              h('div', { className: 'to3-config-title' }, t('timeout.configFormTitle')),
              h('div', { className: 'to3-config-hint to3-note' }, t('timeout.configFormHint')),
              h('div', { className: 'to3-config-row' },
                h('label', { htmlFor: 'mt3-to3-timeout-minutes' }, t('timeout.fieldTimeoutMinutes')),
                h('input', { id: 'mt3-to3-timeout-minutes', className: 'to3-input', type: 'number', min: '1', max: '120', step: '1', value: d.timeoutMinutes, 'aria-label': t('timeout.fieldTimeoutMinutes'), 'data-role': 'to3-config-timeout', disabled: toConfigBusy, onChange: (e) => setToConfigField('timeoutMinutes', e.target.value) }),
                h('span', null, t('timeout.unitMinutes'))
              ),
              h('div', { className: 'to3-config-row' },
                h('label', { htmlFor: 'mt3-to3-warning-ratio' }, t('timeout.fieldWarningRatio')),
                h('input', { id: 'mt3-to3-warning-ratio', className: 'to3-input', type: 'number', min: '50', max: '95', step: '1', value: d.warningRatio, 'aria-label': t('timeout.fieldWarningRatio'), 'data-role': 'to3-config-warning', disabled: toConfigBusy, onChange: (e) => setToConfigField('warningRatio', e.target.value) }),
                h('span', null, t('timeout.unitPercent'))
              ),
              h('div', { className: 'to3-config-row' },
                h('label', { htmlFor: 'mt3-to3-dispose-minutes' }, t('timeout.fieldDisposeMinutes')),
                h('input', { id: 'mt3-to3-dispose-minutes', className: 'to3-input', type: 'number', min: '1', max: '30', step: '1', value: d.disposeMinutes, 'aria-label': t('timeout.fieldDisposeMinutes'), 'data-role': 'to3-config-dispose', disabled: toConfigBusy, onChange: (e) => setToConfigField('disposeMinutes', e.target.value) }),
                h('span', null, t('timeout.unitMinutes'))
              ),
              toConfigError && h('div', { className: 'mt3-err mtp-modal-err', role: 'alert', 'data-role': 'to3-config-error' }, toConfigError),
              toConfigNotice && h('div', { className: 'to3-config-notice', 'data-role': 'to3-config-notice' }, toConfigNotice),
              h('div', { className: 'to3-config-actions' },
                h('button', { className: 'mt3-btn primary', type: 'button', 'data-role': 'to3-config-save', disabled: toConfigBusy, onClick: () => saveTo3Config(false) }, t('timeout.save')),
                h('button', { className: 'mt3-btn', type: 'button', 'data-role': 'to3-config-reset', disabled: toConfigBusy, onClick: () => saveTo3Config(true) }, t('timeout.resetDefault'))
              )
            ),
            h('div', { className: 'mtp-modal-foot' },
              h('button', { className: 'mt3-btn primary', type: 'button', onClick: closeTimeoutRules }, '知道了')
            )
          )
        )
      }

      function renderToDrawer () {
        const m = toDrawerMember
        if (!m) return null
        const dis = !!m.disabled
        return h('div', { className: 'mtp-modal-mask to3-drawer-mask', onClick: closeToDrawer, 'data-role': 'timeout-drawer-mask' },
          h('div', { className: 'mtp-modal to3-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': '干预 · ' + m.name, onClick: (e) => e.stopPropagation(), 'data-role': 'timeout-drawer' },
            h('div', { className: 'to3-drawer-head' },
              h('div', { style: { minWidth: 0, flex: 1 } },
                h('h3', null, '干预 · ' + m.name),
                h('div', { className: 'to3-note' }, (m.role || '子 Agent') + ' · 用户手动干预 · ' + m.capLabel)
              ),
              h('button', { className: 'mt3-btn sm ghost', type: 'button', 'aria-label': '关闭干预面板', onClick: closeToDrawer }, '×')
            ),
            h('div', { className: 'to3-drawer-body' },
              h('div', { className: 'to3-priority' }, '用户干预立即生效且优先于主 Agent 自动处置；所有操作写入右侧决策日志并标注「来源：用户」。'),
              (m.stage === 'paused' || m.monitorPaused) && h('div', { className: 'to3-priority', 'data-role': 'timeout-recovery-note' }, t('timeout.recoveryNote')),
              h('div', { className: 'to3-drawer-sec' },
                h('h4', null, '延长超时'),
                h('p', null, '在当前剩余时间上追加；已超时成员延长后回到正常监控。'),
                h('div', { className: 'row' },
                  h('button', { className: 'mt3-btn sm primary', type: 'button', disabled: dis, onClick: () => to3Act(m.name, 'extend') }, '+5 分钟'),
                  h('input', { className: 'to3-input', type: 'number', min: '1', max: '120', step: '1', value: toCustomMinutes, 'aria-label': '自定义延长分钟数', 'data-role': 'to3-custom-minutes', disabled: dis, onChange: (e) => { setToCustomMinutes(e.target.value); setToError('') } }),
                  h('button', { className: 'mt3-btn sm', type: 'button', disabled: dis, onClick: () => to3Custom(m.name) }, '自定义延长')
                ),
                toError && h('div', { className: 'mt3-err mtp-modal-err', role: 'alert', 'data-role': 'to3-error' }, toError)
              ),
              h('div', { className: 'to3-drawer-sec' },
                h('h4', null, '催促主 Agent 处置'),
                h('p', null, '立即提醒主 Agent 并写入用户来源日志；超时待处置条目移出队列。'),
                h('button', { className: 'mt3-btn sm', type: 'button', disabled: dis, onClick: () => to3Act(m.name, 'urge') }, '催促主 Agent')
              ),
              h('div', { className: 'to3-drawer-sec' },
                h('h4', null, '改派给新 Agent'),
                h('p', null, '新 Agent 接手任务，按默认 15 分钟重新计时，保留原后端。'),
                h('button', { className: 'mt3-btn sm', type: 'button', disabled: dis, onClick: () => to3Act(m.name, 'reassign') }, '改派')
              ),
              h('div', { className: 'to3-drawer-sec' },
                h('h4', null, '拆分重试'),
                h('p', null, '拆成 2 个子任务并重试，超时重新计时 15 分钟。'),
                h('button', { className: 'mt3-btn sm', type: 'button', disabled: dis, onClick: () => to3Act(m.name, 'split') }, '拆分重试')
              ),
              h('div', { className: 'to3-drawer-sec' },
                h('h4', null, '请求停止'),
                h('p', null, m.capDetail + '；发出后先显示「已发送停止请求，等待宿主确认」，宿主确认停止事件后才更新阶段标签。'),
                h('button', { className: 'mt3-btn sm danger', type: 'button', disabled: dis, onClick: () => to3Act(m.name, 'stop') }, m.capStrong ? '请求停止（本地 spawn 可强制终止）' : '仅请求停止')
              ),
              h('div', { className: 'to3-drawer-sec' },
                h('h4', null, '取消超时监控'),
                h('p', null, '恢复不限时运行，不再触发即将超时与超时告警。'),
                h('button', { className: 'mt3-btn sm', type: 'button', disabled: dis, onClick: () => to3Act(m.name, 'cancel-monitor') }, m.monitorCanceled ? '已取消监控' : '取消超时监控（恢复不限时）')
              ),
              h('div', { className: 'to3-priority', style: { marginTop: 10 } }, '当前阶段：' + m.stageLabel + ' · ' + m.timeText)
            )
          )
        )
      }

      /* ---------- Live Formation (prototype layout) ---------- */
      function renderAgentCard (a, i) {
        const tier = tierOf(a)
        const pct = pctOf(a)
        const info = memberSchedInfo(a, view ? null : sched) || agentStatusInfo(a.status)
        const modelLabel = [a.model, a.effort].filter(Boolean).join(' · ') || '未指定模型'
        const barCls = a.status === 'done' ? 'green' : a.status === 'waiting' ? 'amber' : a.status === 'stopped' ? 'gray' : ''
        return h('div', { className: 'mtp-agent', key: (a.name || 'agent') + i },
          h('div', { className: 'mtp-agent-top' },
            h('div', { className: 'mtp-avatar', style: { background: AGENT_COLORS[i % AGENT_COLORS.length] } }, agentIcon(a)),
            h('div', { style: { minWidth: 0 } },
              h('div', { className: 'mtp-agent-name' }, a.name || 'agent'),
              h('div', { className: 'mtp-agent-role' }, (a.role || '子 Agent') + ' · 主 Agent 派发')
            ),
            h('span', { className: 'mtp-spacer' }),
            h('span', { className: 'mtp-pill ' + info.cls },
              info.pulse && h('span', { className: 'mtp-dot pulse' }),
              info.text
            )
          ),
          h('div', { className: 'mtp-agent-task' },
            h('div', { className: 'l' },
              h('span', null, '分配任务'),
              h('span', null, a.status === 'done' ? '已验收' : a.status === 'waiting' ? '阻塞中' : a.status === 'stopped' ? '已停止' : a.status === 'idle' ? '空闲' : '执行中')
            ),
            h('div', { className: 't' }, a.task || '等待派发任务…')
          ),
          h('div', { className: 'mtp-agent-meta' },
            h('span', { className: 'mtp-model' },
              h('span', { className: 'mtp-tier ' + (TIER_LABEL[tier] ? tier : 'standard') }, TIER_LABEL[tier] || '标准'),
              modelLabel
            ),
            h('span', { className: 'mtp-note' }, formatTokens(a.tokens) + ' · ' + agentTime(a))
          ),
          h('div', { className: 'mtp-progress' }, h('i', { className: barCls, style: { width: pct + '%' } })),
          h('div', { className: 'mtp-agent-foot' },
            h('span', null, '写范围'),
            h('code', null, a.scopes || '—'),
            h('span', { className: 'mtp-spacer' }),
            h('button', {
              className: 'mtp-link',
              onClick: () => setAgentModal({ agent: a, logs: logList.filter((l) => String(l.text || '').includes(a.name)).slice(-6) })
            }, '查看对话 ↗')
          )
        )
      }

      function renderGlobalBar () {
        if (!hasGlobalView) return null
        const wsOptions = [h('option', { key: 'all', value: 'all' }, '全部工作区（' + gvWorkspaceList.length + ' 个工作区 · ' + gvRunsRaw.length + ' 个运行中对话）')]
          .concat(gvWorkspaceList.map((w) => h('option', { key: w.id, value: w.id }, w.name + '（' + w.runCount + ' 个运行中对话）')))
        const runOptions = [h('option', { key: 'all', value: 'all' }, '全部对话（' + gvRunsInWorkspace.length + ' 个运行中）')]
          .concat(gvRunsInWorkspace.map((run) => {
            const meta = gvMetaOf(run)
            const running = gvAgentsOfRun(run).filter((a) => a && a.status === 'running').length
            const prefix = gvWorkspaceId === 'all' ? '[' + meta.workspaceName + '] ' : ''
            return h('option', { key: String(run.id), value: String(run.id) }, prefix + (run.goal || '未命名对话') + ' · 运行中 ' + running + ' 个子 Agent')
          }))
        const scopeLabel = gvSelectedWorkspace ? '工作区 ' + gvSelectedWorkspace.name : '全部工作区'
        return h('div', { className: 'mtp-gv-bar', 'data-role': 'global-bar' },
          h('div', { className: 'mtp-gv-bar-title' },
            h('span', { className: 'mtp-gv-dot', 'aria-hidden': 'true' }),
            h('strong', null, '对话任务全局看板'),
            h('span', { className: 'mtp-gv-muted' }, '星阵面向所有工作区的对话 · 跨工作区查看全部运行中对话及其主 / 子 Agent 运行情况')
          ),
          h('label', { className: 'mtp-gv-filter-label', htmlFor: 'mt3-global-workspace' }, '工作区筛选'),
          h('select', {
            id: 'mt3-global-workspace', className: 'mtp-gv-select', 'data-role': 'global-workspace-filter',
            value: gvWorkspaceId,
            onChange: (e) => { setGvWorkspaceFilter(e.target.value || 'all'); setGvRunFilter('all') }
          }, wsOptions),
          h('label', { className: 'mtp-gv-filter-label', htmlFor: 'mt3-global-run' }, '对话筛选'),
          h('select', {
            id: 'mt3-global-run', className: 'mtp-gv-select', 'data-role': 'global-run-filter',
            value: gvRunId,
            onChange: (e) => setGvRunFilter(e.target.value || 'all')
          }, runOptions),
          h('span', { className: 'mtp-gv-count', 'data-role': 'global-counts' },
            scopeLabel + ' · ' + gvWsCount + ' 个工作区 · ' + gvConvCount + ' 个对话 · ' + gvTaskCount + ' 项任务 · ' + gvAgentCount + ' 名子 Agent')
        )
      }

      function renderGlobalAgentRow (a, i) {
        const info = gvAgentStatusInfo(a && a.status)
        const rawModel = a && a.model
        const modelText = typeof rawModel === 'string' ? rawModel : (rawModel && typeof rawModel.label === 'string' ? rawModel.label : '')
        const modelLabel = [modelText, a && a.effort].filter(Boolean).join(' · ') || '—'
        return h('div', {
          className: 'mtp-gv-agent', key: ((a && a.name) || 'agent') + ':' + i,
          'data-role': 'global-agent', 'data-status': (a && a.status) || ''
        },
          h('span', { className: 'mtp-gv-agent-name' }, (a && a.name) || 'agent'),
          h('span', { className: 'mtp-gv-agent-role' }, (a && a.role) || '子 Agent'),
          h('span', { className: 'mtp-gv-pill ' + info.cls }, info.pulse && h('span', { className: 'mtp-gv-dot pulse' }), info.text),
          h('span', { className: 'mtp-gv-agent-model', title: modelLabel }, modelLabel),
          h('span', { className: 'mtp-gv-agent-task' }, (a && a.task) || '等待派发任务…')
        )
      }

      function renderGlobalConversationCard (run) {
        const meta = gvMetaOf(run)
        const agents = gvAgentsOfRun(run)
        const tasks = gvTasksOfRun(run)
        const logs = gvLogsOfRun(run)
        const done = tasks.filter((t) => t && t.status === 'done').length
        const total = tasks.length
        const pct = total ? Math.round(done / total * 100) : 0
        const runningAgents = agents.filter((a) => a && a.status === 'running').length
        const focused = gvRunId === String(run.id)
        const main = gvMainOf(run)
        const lastLog = logs.length ? logs[logs.length - 1] : null
        const running = (run.status || 'running') === 'running'
        return h('article', {
          className: 'mtp-gv-card' + (focused ? ' focused' : ''),
          key: String(run.id),
          'data-role': 'global-conversation-card',
          'data-run-id': String(run.id),
          tabIndex: 0,
          role: 'button',
          onClick: () => setGvRunFilter(String(run.id)),
          onKeyDown: (e) => { if (e && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setGvRunFilter(String(run.id)) } }
        },
          h('div', { className: 'mtp-gv-card-head' },
            h('div', { className: 'mtp-gv-avatar', 'aria-hidden': 'true' }, '主'),
            h('div', { className: 'mtp-gv-title-wrap' },
              h('div', { className: 'mtp-gv-title' }, run.goal || '未命名对话'),
              h('div', { className: 'mtp-gv-sub' }, '主代理 ' + main.name + ' · ' + main.model + ' · ' + (run.playbookName || '自由编队') + ' · 会话 ' + gvShortSession(meta.sessionId))
            ),
            h('span', { className: 'mtp-gv-pill ' + (running ? 'green' : 'gray') },
              running && h('span', { className: 'mtp-gv-dot pulse' }), main.statusText)
          ),
          h('div', { className: 'mtp-gv-card-meta' },
            h('span', { className: 'mtp-gv-pill gray', 'data-role': 'global-ws-tag' }, '▤ ' + meta.workspaceName),
            h('span', { className: 'mtp-gv-pill blue' }, '任务进度 ' + done + '/' + total),
            h('span', { className: 'mtp-gv-pill purple' }, '子 Agent ' + agents.length + ' 名 · 运行中 ' + runningAgents),
            h('span', { className: 'mtp-gv-badge' }, total + ' 项任务')
          ),
          h('div', { className: 'mtp-gv-progress', 'aria-hidden': 'true' }, h('i', { style: { width: pct + '%' } })),
          h('div', { className: 'mtp-gv-agents' },
            agents.length ? agents.map((a, i) => renderGlobalAgentRow(a, i)) : h('div', { className: 'mtp-gv-muted' }, '尚未委派子 Agent')
          ),
          h('div', { className: 'mtp-gv-lastlog' },
            h('b', null, '最近日志'),
            h('span', null, lastLog ? ((lastLog.time || '') + ' · ' + gvTruncate(gvPlainText(lastLog.text), 48)) : '暂无日志')
          ),
          h('div', { className: 'mtp-gv-card-foot' },
            h('span', { className: 'mtp-gv-muted' }, focused ? '已聚焦该对话：任务板与决策日志已同步筛选' : '点击卡片聚焦该对话（任务板与决策日志联动）'),
            h('span', { className: 'mtp-spacer' }),
            h('button', {
              className: 'mt3-btn xs', 'data-role': 'global-focus',
              onClick: (e) => { if (e && e.stopPropagation) e.stopPropagation(); setGvRunFilter(String(run.id)) }
            }, focused ? '已聚焦' : '聚焦此对话')
          )
        )
      }

      function renderGlobalConversationDetail (run) {
        const meta = gvMetaOf(run)
        const agents = gvAgentsOfRun(run)
        const tasks = gvTasksOfRun(run)
        const logs = gvLogsOfRun(run)
        const done = tasks.filter((t) => t && t.status === 'done').length
        const total = tasks.length
        const pct = total ? Math.round(done / total * 100) : 0
        const runningAgents = agents.filter((a) => a && a.status === 'running').length
        const main = gvMainOf(run)
        return h('div', { className: 'mtp-gv-detail', 'data-role': 'global-detail', 'data-run-id': String(run.id) },
          h('div', { className: 'mtp-sec' },
            h('h2', null, '聚焦对话详情 · ' + (run.goal || '未命名对话')),
            h('span', { className: 'mtp-note' }, '▤ ' + meta.workspaceName + ' · 主代理与子 Agent 运行情况、任务进度与最近日志'),
            h('span', { className: 'mtp-spacer' }),
            h('button', { className: 'mt3-btn xs', 'data-role': 'global-run-reset', onClick: () => setGvRunFilter('all') }, '查看工作区内全部对话'),
            h('button', { className: 'mt3-btn xs', 'data-role': 'global-all-reset', onClick: () => { setGvWorkspaceFilter('all'); setGvRunFilter('all') } }, '查看全部工作区')
          ),
          h('div', { className: 'mtp-gv-detail-grid' },
            h('div', { className: 'mtp-gv-detail-col' },
              h('div', { className: 'mtp-gv-detail-card' },
                h('div', { className: 'mtp-gv-detail-title' }, '主代理'),
                h('div', { className: 'mtp-gv-detail-main' },
                  h('span', { className: 'mtp-gv-avatar', 'aria-hidden': 'true' }, '主'),
                  h('div', null,
                    h('b', null, main.name), ' ',
                    h('span', { className: 'mtp-gv-muted' }, main.role + ' · ' + main.model),
                    h('div', { className: 'mtp-gv-muted' }, main.statusText)
                  )
                ),
                h('div', { className: 'mtp-gv-detail-task' }, '当前任务：' + main.currentTask),
                h('div', { className: 'mtp-gv-progress', 'aria-hidden': 'true' }, h('i', { style: { width: pct + '%' } })),
                h('div', { className: 'mtp-gv-muted' }, '任务进度 ' + done + '/' + total + ' · 子 Agent ' + agents.length + ' 名（运行中 ' + runningAgents + ' 名）')
              ),
              h('div', { className: 'mtp-gv-detail-card' },
                h('div', { className: 'mtp-gv-detail-title' }, '任务（' + total + ' 项）'),
                h('ul', { className: 'mtp-gv-detail-list' },
                  tasks.length ? tasks.map((t, i) => h('li', { key: String((t && t.id) || i) + ':' + i },
                    taskStatusPill(t && t.status),
                    h('span', null,
                      h('b', null, (t && t.id) || ''), ' · ' + ((t && (t.title || t.subject)) || ''), ' ',
                      h('span', { className: 'mtp-gv-muted' }, '· ' + ((t && t.owner) || '未分配') + ' · ' + ((t && t.model) || '—'))
                    )
                  )) : h('li', null, '暂无任务')
                )
              )
            ),
            h('div', { className: 'mtp-gv-detail-col' },
              h('div', { className: 'mtp-gv-detail-card' },
                h('div', { className: 'mtp-gv-detail-title' }, '子 Agent（' + agents.length + ' 名）'),
                h('div', { className: 'mtp-gv-agents' },
                  agents.length ? agents.map((a, i) => renderGlobalAgentRow(a, i)) : h('div', { className: 'mtp-gv-muted' }, '尚未委派子 Agent')
                )
              ),
              h('div', { className: 'mtp-gv-detail-card' },
                h('div', { className: 'mtp-gv-detail-title' }, '最近日志（' + logs.length + ' 条）'),
                logs.length ? logs.map((l, i) => h('div', { className: 'mtp-gv-detail-log', key: i },
                  h('time', null, (l && l.time) || ''),
                  h('span', null, gvPlainText(l && l.text))
                )) : h('div', { className: 'mtp-gv-muted' }, '暂无日志')
              )
            )
          )
        )
      }

      function renderGlobalLiveSection () {
        if (!hasGlobalView) return null
        const runs = gvFilteredRuns
        const selected = gvSelectedRun
        const ws = gvSelectedWorkspace
        const runningSub = runs.reduce((s, r) => s + gvAgentsOfRun(r).filter((a) => a && a.status === 'running').length, 0)
        return h('div', { className: 'mtp-gv-section', 'data-role': 'global-live' },
          h('div', { className: 'mtp-sec' },
            h('h2', null, '所有工作区的运行中对话'),
            h('span', { className: 'mtp-note' }, '星阵面向所有工作区的对话 · 跨工作区、跨对话展示主代理、子 Agent、任务进度与最近日志；点击卡片或「聚焦此对话」切换对话'),
            h('span', { className: 'mtp-spacer' }),
            ws ? h('span', { className: 'mtp-pill purple' }, '▤ 工作区：' + ws.name) : h('span', { className: 'mtp-pill gray' }, '▤ ' + gvWorkspaceList.length + ' 个工作区'),
            selected ? h('span', { className: 'mtp-pill blue' }, '已聚焦：' + gvTruncate(selected.goal || '', 20)) : null,
            selected ? h('button', { className: 'mt3-btn xs', 'data-role': 'global-run-reset', onClick: () => setGvRunFilter('all') }, '查看工作区内全部对话') : null,
            (selected || ws) ? h('button', { className: 'mt3-btn xs', 'data-role': 'global-all-reset', onClick: () => { setGvWorkspaceFilter('all'); setGvRunFilter('all') } }, '查看全部工作区') : null,
            (!selected && !ws) ? h('span', { className: 'mtp-gv-pill green' }, h('span', { className: 'mtp-gv-dot pulse' }), gvRunsRaw.length + ' 个运行中对话 · 显示 ' + runs.length + ' 个 · 运行中子 Agent ' + runningSub + ' 名') : null
          ),
          h('div', { className: 'mtp-gv-grid', 'data-role': 'global-cards' },
            runs.length ? runs.map((run) => renderGlobalConversationCard(run)) : h('div', { className: 'mtp-gv-empty' }, '暂无运行中的对话任务。')
          ),
          selected ? renderGlobalConversationDetail(selected) : null
        )
      }

      function renderLiveProto () {
        const maxAgents = Number(p.maxAgents) || 8
        const shownAgents = view ? agentList : currentMembers
        const protoTasks = taskList
        const protoDoneTasks = protoTasks.filter((x) => x && x.status === 'done').length
        const protoTotalK = shownAgents.reduce((s, a) => s + parseTokenK(a && a.tokens), 0)
        const protoTierCount = new Set(shownAgents.map((a) => tierOf(a))).size
        const showZeroAlert = !view && liveActive && currentMembers.length === 0
        const showHistory = !view && historyShown.length > 0
        const runInfo = viewStatus === 'done'
          ? { cls: 'green', text: '✓ 已完成', pulse: false }
          : viewStatus === 'stopped'
            ? { cls: 'amber', text: '已停止', pulse: false }
            : viewStatus === 'running'
              ? { cls: 'green', text: '执行中', pulse: true }
              : { cls: 'gray', text: '未开始', pulse: false }
        const leadInfo = viewStatus === 'done'
          ? { cls: 'green', text: '已完成' }
          : viewStatus === 'stopped'
            ? { cls: 'gray', text: '已停止' }
            : viewStatus === 'running'
              ? (!view && liveActive && currentMembers.length === 0 ? { cls: 'gray', text: '待命' } : { cls: 'blue', text: '编排中' })
              : { cls: 'gray', text: '待命' }
        const metric = (label, value, small, pct, color) => h('div', { className: 'mtp-metric', key: label },
          h('div', { className: 'k' }, label),
          h('div', { className: 'v' }, String(value), h('small', null, small)),
          typeof pct === 'number' && h('div', { className: 'bar' },
            h('i', { style: { width: Math.max(0, Math.min(100, pct)) + '%', background: color || undefined } })
          )
        )
        const playLabel = demo && demo.playing
          ? '▶ 演示中…'
          : demo && demo.paused && !demo.snapshot && demo.idx < DEMO_STEPS.length
            ? '▶ 继续'
            : '▶ 播放编队演示'
        const legacyLive = h('div', null,
          h('div', { className: 'mtp-goal' },
            h('div', { className: 'mtp-goal-top' },
              h('div', { className: 'mtp-goal-icon' }, '◈'),
              h('div', { style: { flex: 1, minWidth: 0 } },
                h('div', { className: 'mtp-goal-title' }, view ? '目标：' + view.goal : liveRun ? '目标：' + (liveRun.goal || '') : '尚未启动编队'),
                h('div', { className: 'mtp-goal-desc' },
                  view
                    ? richText(view.desc || view.decision || '主 Agent 正在规划…')
                    : liveRun
                      ? richText(liveRun.desc || liveRun.decision || '主 Agent 正在规划…')
                      : '点击「＋ 新建团队」描述目标，主 Agent 会实时拆解任务、创建子 Agent 并分配模型；也可以先播放编队演示了解完整流程。'
                )
              ),
              h('span', { className: 'mtp-pill ' + runInfo.cls },
                runInfo.pulse && h('span', { className: 'mtp-dot pulse' }),
                runInfo.text
              )
            )
          ),
          h('div', { className: 'mtp-metrics' },
            metric('本次运行成员', shownAgents.length, '/ ' + maxAgents, shownAgents.length / maxAgents * 100, 'var(--mtp-blue)'),
            metric('任务进度', protoDoneTasks, '/ ' + protoTasks.length, protoTasks.length ? protoDoneTasks / protoTasks.length * 100 : 0, 'var(--mtp-blue)'),
            metric('模型档位', protoTierCount, '档', undefined, undefined),
            metric('累计 Token', protoTotalK.toFixed(1), 'k tok', undefined, undefined),
            metric('预算消耗', budgetPct, '%', budgetPct, 'var(--mtp-amber)')
          ),
          !view && sched && h('div', { className: 'mtp-note mtp-sched-summary', role: 'status' }, schedLine),
          h('div', { className: 'mtp-sec' },
            h('h2', null, '编队总控'),
            h('span', { className: 'mtp-pill blue' }, '主 Agent = 当前会话'),
            viewIsDemo && h('span', { className: 'mtp-pill amber' }, '演示模式'),
            h('span', { className: 'mtp-spacer' }),
            h('button', { className: 'mt3-btn sm', onClick: playDemo }, playLabel),
            h('button', { className: 'mt3-btn sm', onClick: pauseDemo }, '⏸ 暂停'),
            h('button', { className: 'mt3-btn sm', onClick: resetDemo }, '↺ 重置'),
            !viewIsDemo && active && active.status === 'running' && h('button', {
              className: 'mt3-btn sm ghost', disabled: busy,
              onClick: () => api('finish_run', { runId: active.id, summary: '主 Agent 已结束本次编队。' })
            }, '结束本次')
          ),
          h('div', { className: 'mtp-lead' },
            h('div', { className: 'mtp-lead-row' },
              h('div', { className: 'mtp-lead-avatar' }, '主'),
              h('div', null,
                h('div', { className: 'mtp-lead-name' }, 'lead（总控 Agent）'),
                h('div', { className: 'mtp-lead-role' }, '拆解目标 · 实时决定子 Agent 数量、分工、模型与验收 · 向用户汇报')
              ),
              h('span', { className: 'mtp-spacer' }),
              h('span', { className: 'mtp-pill ' + leadInfo.cls },
                viewStatus === 'running' && h('span', { className: 'mtp-dot pulse' }),
                leadInfo.text
              )
            ),
            h('div', { className: 'mtp-lead-decision' },
              h('b', null, (view ? (view.decisionLabel || '当前决策') : '当前决策') + '：'),
              view
                ? richText(view.decision || '等待主 Agent 决策…')
                : liveRun
                  ? richText(liveRun.decision || '主 Agent 正在规划…')
                  : '尚未启动编队。点击「＋ 新建团队」开始，或播放编队演示。'
            )
          ),
          renderTimeoutSection(),
          h('div', { className: 'mtp-sec' },
            h('h2', null, '子 Agent 实时状态'),
            h('span', { className: 'mtp-note' }, '状态 · 分配任务 · 模型与推理强度 · 用量（数据由宿主投影实时推送，无需刷新）')
          ),
          showZeroAlert && h('div', { className: 'mtp-alert', role: 'alert' },
            h('b', null, '⚠ 本次运行尚未委派子 Agent（0 名）'),
            h('span', null, '主 Agent 需先 star_report start_run，再按「先复用后新建」委派：先 list_agents 查空闲可续接成员，用 send_message 续接，无匹配或冷却中才新建 subagent；0 名子 Agent 的运行不能由主 Agent 直接 finish_run，历史成员不算本次团队。')
          ),
          h('div', { className: 'mtp-grid' },
            shownAgents.length
              ? shownAgents.map((a, i) => renderAgentCard(a, i))
              : h('div', { className: 'mtp-empty' },
                h('div', { className: 'big' }, '◈'),
                h('b', null, view ? '尚未创建子 Agent' : '本次运行尚未委派子 Agent'),
                h('div', { style: { marginTop: 6 } }, view ? '主 Agent 将在拆解目标后优先复用空闲可续接成员，再按需派发子 Agent 并分配分工与模型。' : '主 Agent 先 star_report start_run，再先 list_agents 查空闲可续接成员，用 send_message 续接，无匹配或冷却中才新建 subagent；历史成员不算本次团队，但可优先复用。'),
                (view || !liveActive) && h('div', { style: { marginTop: 12, display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' } },
                  h('button', { className: 'mt3-btn sm primary', onClick: playDemo }, '▶ 播放编队演示'),
                  h('button', { className: 'mt3-btn sm', onClick: () => openNewTeam('auto') }, '＋ 新建团队')
                )
              )
          ),
          showHistory && h('div', { className: 'mtp-sec', style: { marginTop: 22 } },
            h('h2', null, '历史成员'),
            h('span', { className: 'mtp-note' }, '历史成员不算本次团队，但可优先复用：先 list_agents 查空闲可续接成员，用 send_message 续接，无匹配或冷却中才新建 subagent · 历史成员（不计入本次运行）')
          ),
          showHistory && h('div', { className: 'mtp-history-members' },
            historyShown.map((a, i) => h('div', { className: 'mtp-history-member', key: (a.runId || 'history') + ':' + (a.name || i) + ':' + i },
              h('b', null, a.name || 'agent'),
              a.reusable && h('span', { className: 'mtp-pill green' }, '空闲可续接'),
              h('span', null, (a.role || '子 Agent') + ' · ' + (a.reusable ? '空闲可续接' : a.runStatus === 'done' ? '已完成' : a.runStatus === 'stopped' ? '已停止' : '历史运行')),
              a.goal && h('span', { className: 'meta' }, '· ' + a.goal)
            ))
          )
        )
        return hasGlobalView
          ? h('div', null,
              renderGlobalLiveSection(),
              h('div', { className: 'mtp-legacy-live', style: { display: 'none' }, 'aria-hidden': 'true' }, legacyLive)
            )
          : legacyLive
      }

      function renderTasksProto () {
        if (hasGlobalView) {
          return h('div', null,
            h('div', { className: 'mtp-sec' },
              h('h2', null, '共享任务板'),
              h('span', { className: 'mtp-note' }, '所有工作区运行中对话的共享任务板汇总 · 受工作区 / 对话筛选联动')
            ),
            h('div', { className: 'mtp-panel' },
              gvFilteredTasks.length
                ? h('table', { className: 'mtp-table mtp-gv-table', 'data-role': 'global-tasks' },
                  h('thead', null, h('tr', null,
                    h('th', { style: { width: '19%' } }, '所属对话'),
                    h('th', { style: { width: '30%' } }, '任务'),
                    h('th', null, '状态'),
                    h('th', null, '负责人'),
                    h('th', null, '使用模型'),
                    h('th', null, '依赖 / 写范围')
                  )),
                  h('tbody', null, gvFilteredTasks.map((tk, idx) => {
                    const meta = gvMetaOf(tk)
                    return h('tr', { key: meta.runId + ':' + ((tk && tk.id) || idx), 'data-role': 'global-task-row', 'data-run-id': meta.runId },
                      h('td', null,
                        h('div', { className: 'mtp-gv-task-conv' },
                          h('span', { className: 'mtp-gv-task-ws' }, '▤ ' + meta.workspaceName),
                          h('span', { className: 'mtp-gv-task-name', title: meta.goal }, gvTruncate(meta.goal, 14)),
                          h('span', { className: 'mtp-gv-task-sess' }, gvShortSession(meta.sessionId))
                        )
                      ),
                      h('td', null, h('b', null, (tk && tk.id) || ''), ' · ', (tk && (tk.title || tk.subject)) || ''),
                      h('td', null, taskStatusPill(tk && tk.status)),
                      h('td', null, h('b', null, (tk && tk.owner) || '未分配')),
                      h('td', null, h('code', null, (tk && tk.model) || '—')),
                      h('td', null, '依赖 ' + ((tk && tk.dep) || '—') + ' · ', h('code', null, (tk && tk.scope) || '—'))
                    )
                  }))
                )
                : h('div', { style: { padding: '28px 16px', textAlign: 'center' } },
                    h('p', { className: 'mtp-note' }, '暂无任务。当前筛选条件下没有共享任务。')
                  )
            )
          )
        }
        return h('div', null,
          h('div', { className: 'mtp-sec' },
            h('h2', null, '共享任务板'),
            h('span', { className: 'mtp-note' }, '复用 DSH Team 任务板，主 Agent 创建与分配，成员认领执行')
          ),
          h('div', { className: 'mtp-panel' },
            taskList.length
              ? h('table', { className: 'mtp-table' },
                h('thead', null, h('tr', null,
                  h('th', { style: { width: '42%' } }, '任务'),
                  h('th', null, '状态'),
                  h('th', null, '负责人'),
                  h('th', null, '使用模型'),
                  h('th', null, '依赖 / 写范围')
                )),
                h('tbody', null, taskList.map((tk) => h('tr', { key: tk.id },
                  h('td', null, h('b', null, tk.id), ' · ', tk.title),
                  h('td', null, taskStatusPill(tk.status)),
                  h('td', null, h('b', null, tk.owner || '未分配')),
                  h('td', null, h('code', null, tk.model || '—')),
                  h('td', null, '依赖 ' + (tk.dep || '—') + ' · ', h('code', null, tk.scope || '—'))
                )))
              )
              : h('div', { style: { padding: '28px 16px', textAlign: 'center' } },
                h('p', { className: 'mtp-note' }, '暂无任务。启动团队运行后，主 Agent 会把共享任务板快照同步到这里。')
              )
          )
        )
      }

      function renderBlueprintsProto () {
        return h('div', null,
          h('div', { className: 'mtp-sec' },
            h('h2', null, '可选蓝图（主 Agent 可参考，不强制）'),
            h('span', { className: 'mtp-note' }, '纯自由编队同样可用；蓝图只提供分工与模型档位经验')
          ),
          h('div', { className: 'mtp-blueprints' },
            playbooks.map((pb) => h('div', { className: 'mtp-bp', key: pb.id },
              h('h3', null, pb.name + (pb.builtin ? '' : ' · 自定义')),
              h('p', null, pb.description || '—'),
              h('div', { className: 'mtp-roles' },
                (pb.roles || []).slice(0, 6).map((r) => h('span', { key: r.name, className: 'mtp-role' },
                  (r.role || r.name) + ' · ' + (TIER_LABEL[r.tier] || r.tier || '标准')
                ))
              ),
              h('button', { className: 'mt3-btn sm', onClick: () => openNewTeam(pb.id) }, '使用此蓝图')
            )),
            h('div', { className: 'mtp-bp' },
              h('h3', null, '⚡ 自由编队（默认）'),
              h('p', null, '不预设任何角色，完全由主 Agent 根据目标实时决定人数、分工与模型。'),
              h('div', { className: 'mtp-roles' },
                h('span', { className: 'mtp-role' }, '无预设角色'),
                h('span', { className: 'mtp-role' }, '仅受预算与并发护栏约束')
              ),
              h('button', { className: 'mt3-btn sm', onClick: () => openNewTeam('free') }, '使用此蓝图')
            )
          ),
          h('div', { className: 'mtp-sec', style: { marginTop: 22 } },
            h('h2', null, '历史团队运行'),
            h('span', { className: 'mtp-note' }, '可复盘编队决策、模型用量与结果，并沉淀为模板')
          ),
          h('div', { className: 'mtp-panel' },
            runs.length
              ? runs.map((r) => h('div', { className: 'mtp-history-row', key: r.id },
                h('div', { style: { flex: 1, minWidth: 0 } },
                  h('div', { className: 'title' }, r.goal),
                  h('div', { className: 'meta' },
                    (r.agents || []).length + ' 个子 Agent · ' + (r.tasks || []).length + ' 项任务 · ' +
                    totalTokensK(r.agents).toFixed(1) + 'k token · ' + formatDateTime(r.createdAt) +
                    (r.playbookName ? ' · ' + r.playbookName : ' · 自由编队')
                  )
                ),
                runStatusPill(r.status),
                h('span', { className: 'mtp-spacer' }),
                h('button', { className: 'mt3-btn sm', onClick: () => setReportRun(r) }, '查看报告')
              ))
              : h('div', { style: { padding: '24px 16px', textAlign: 'center' } },
                h('p', { className: 'mtp-note' }, '暂无历史运行。新建团队并完成一次编队后，可在这里复盘。')
              )
          )
        )
      }

      function renderInspector () {
        return h('aside', { className: 'mtp-inspector' },
          h('div', { className: 'mtp-inspector-head' },
            h('strong', null, '编队决策日志'),
            h('span', { className: 'mtp-note' }, '主 Agent 实时动作')
          ),
          h('div', { className: 'mtp-timeline', ref: timelineRef },
            hasGlobalView
              ? (gvFilteredLogs.length
                  ? gvFilteredLogs.map((l, i) => {
                    const meta = gvMetaOf(l)
                    return h('div', {
                      key: meta.runId + ':' + i,
                      className: 'mtp-log mtp-gv-log ' + (l.kind === 'user' ? 'user' : l.kind === 'warn' ? 'warn' : ''),
                      'data-role': 'global-log-row',
                      'data-run-id': meta.runId
                    },
                      h('div', { className: 'mtp-gv-log-meta' },
                        h('span', { className: 'mtp-gv-ws' }, '▤ ' + gvShortWorkspace(meta.workspaceName)),
                        h('span', { className: 'mtp-gv-conv', title: meta.goal }, meta.goal)
                      ),
                      h('time', null, l.time || ''),
                      h('div', { className: 'txt' }, richText(l.text))
                    )
                  })
                  : h('p', { className: 'mtp-note' }, '暂无决策日志。当前筛选条件下没有运行中对话的决策日志。'))
              : (logList.length
                  ? logList.map((l, i) => h('div', {
                    key: i,
                    className: 'mtp-log ' + (l.kind === 'user' ? 'user' : l.kind === 'warn' ? 'warn' : '')
                  },
                    h('time', null, l.time || ''),
                    h('div', { className: 'txt' }, richText(l.text))
                  ))
                  : h('p', { className: 'mtp-note' }, '暂无决策日志。启动团队运行或播放演示后，主 Agent 的编队动作会实时出现在这里。'))
          ),
          h('div', { className: 'mtp-intervene' },
            h('div', { className: 'label' }, viewIsDemo ? '向团队插话 / 干预编队（演示）' : '向团队插话 / 干预编队'),
            h('div', { className: 'mtp-intervene-box' },
              h('input', {
                value: intervene,
                placeholder: '例如：测试改用经济模型',
                disabled: !canIntervene,
                onChange: (e) => setIntervene(e.target.value),
                onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); doIntervene() } }
              }),
              h('button', {
                className: 'mt3-btn primary sm',
                disabled: !canIntervene || !intervene.trim(),
                onClick: () => doIntervene()
              }, '发送')
            ),
            h('div', { className: 'mtp-quick' },
              ['测试改用经济模型', '再加一个安全审查 Agent', '暂停新增 Agent'].map((q) =>
                h('button', { key: q, className: 'mtp-chip', disabled: !canIntervene, onClick: () => doIntervene(q) }, q)
              )
            )
          )
        )
      }

      function renderNewTeamModal () {
        return h('div', { className: 'mtp-modal-mask', onClick: () => setNewTeamOpen(false) },
          h('div', { className: 'mtp-modal', onClick: (e) => e.stopPropagation() },
            h('h3', null, '新建团队运行'),
            h('p', { className: 'desc' }, '描述要让 AI 团队完成的目标。主 Agent 会拆解任务、按需创建子 Agent 并分配模型；方法论与行业标准会自动匹配。'),
            h('div', { className: 'mtp-field' },
              h('label', null, '目标'),
              h('textarea', {
                className: 'mt3-textarea', value: goal, autoFocus: true,
                placeholder: '例如：重新设计「星阵」插件，并给出可运行版本',
                onChange: (e) => setGoal(e.target.value)
              })
            ),
            h('div', { className: 'mtp-field' },
              h('label', null, '方法论'),
              h('select', { className: 'mt3-select', value: newPb, onChange: (e) => setNewPb(e.target.value) },
                h('option', { value: 'auto' }, '自动匹配（推荐）'),
                h('option', { value: 'free' }, '自由编队（不绑定方法论）'),
                playbooks.map((pb) => h('option', { key: pb.id, value: pb.id }, pb.name + (pb.builtin ? '' : ' · 自定义')))
              ),
              h('div', { className: 'mtp-hint' },
                newPb === 'auto'
                  ? '将根据目标自动匹配方法论与行业标准；未命中时自由编队，通用工作宪法始终生效。'
                  : newPb === 'free'
                    ? '不预设角色，由主 Agent 按目标实时决定分工与模型，通用工作宪法始终生效。'
                    : '使用所选方法论的角色分工与模型档位建议，主 Agent 仍可按需实时增删子 Agent。'
              )
            ),
            h('div', { className: 'mtp-field' },
              h('label', null, '快速目标'),
              h('div', { className: 'mtp-quick', style: { marginTop: 0 } },
                QUICK.map((q) => h('button', { key: q, className: 'mtp-chip', onClick: () => { setGoal(q); setNewPb('auto') } }, q))
              )
            ),
            h('div', { className: 'mtp-modal-foot' },
              h('button', { className: 'mt3-btn', onClick: () => setNewTeamOpen(false) }, '取消'),
              h('button', { className: 'mt3-btn primary', disabled: busy || !goal.trim(), onClick: startRunFromModal }, busy ? '启动中…' : '▶ 启动编队')
            )
          )
        )
      }

      function resolveTierValue (value, catalog) {
        const raw = String(value == null ? '' : value)
        if (!raw || !catalog || !Array.isArray(catalog.routes)) return raw
        if (catalog.routes.some((r) => r.label === raw)) return raw
        // 兼容旧版本保存的「模型 · 推理强度」字符串（不含 provider），迁移到 Host 返回的规范路由标签。
        const legacy = catalog.routes.find((r) => r.legacyLabel === raw)
        if (legacy) return legacy.label
        const byModel = catalog.routes.find((r) => `${r.provider}/${r.model}` === raw)
        if (byModel) return byModel.label
        return raw
      }

      function policyRouteIssues (d, catalog) {
        // Host 未启用子 Agent 模型选择时，档位只能保存为偏好，不阻塞保存；此时也不能要求路由在白名单内。
        if (!catalog || !catalog.ok) return []
        if (!catalog.selection || catalog.selection.enabled !== true) return []
        const routes = (Array.isArray(catalog.routes) ? catalog.routes : []).filter((r) => r.available !== false)
        if (!routes.length) return [catalog.error || '当前没有可用子 Agent 模型路由']
        const issues = []
        ;['strong', 'standard', 'economy'].forEach((k) => {
          const raw = String((d.modelTiers || {})[k] || '')
          const tierName = (TIER_LABEL[k] || k) + '档'
          if (!raw) { issues.push(tierName + '尚未选择模型路由'); return }
          const value = resolveTierValue(raw, catalog)
          if (!routes.some((r) => r.label === value)) {
            issues.push(`${tierName}映射「${raw}」不在当前可用路由中，请重新选择`)
          }
        })
        return issues
      }

      function renderPolicyModal () {
        const d = policy || p
        const setField = (k, v) => setPolicy(Object.assign({}, d, { [k]: v }))
        const setTier = (k, v) => setPolicy(Object.assign({}, d, { modelTiers: Object.assign({}, d.modelTiers || {}, { [k]: v }) }))
        const loading = modelsLoading || !models
        const enabled = !!(models && models.ok && models.selection && models.selection.enabled === true)
        const routes = (models && Array.isArray(models.routes)) ? models.routes : []
        const allowedRoutes = routes.filter((r) => r.available !== false)
        const selectable = !!(models && models.ok && routes.length > 0)
        const issues = policyRouteIssues(d, models)
        const blocking = enabled && issues.length > 0
        const byProvider = new Map()
        routes.forEach((r) => {
          if (!byProvider.has(r.provider)) byProvider.set(r.provider, { name: r.providerName || r.provider, routes: [] })
          byProvider.get(r.provider).routes.push(r)
        })
        const routeStatus = loading
          ? h('div', { className: 'mtp-route-check' }, '正在读取 DSH 模型目录…')
          : !models || !models.ok
            ? h('div', { className: 'mtp-route-check warn' },
                h('b', null, '无法读取模型目录'),
                h('span', null, (models && models.error) || '模型目录读取失败'),
                h('small', null, '预算与运行护栏仍可保存；模型档位保持原值，稍后可点「刷新路由」重试。')
              )
            : !enabled
              ? h('div', { className: 'mtp-route-check warn' },
                  h('b', null, 'Host 未启用子 Agent 模型选择'),
                  h('span', null, models.error || '子 Agent 当前只能继承父 Agent 的路由。'),
                  h('small', null, '档位仍可从 DSH 模型目录中选择并保存为偏好，但当前不会传给子 Agent。开启方法：DSH 侧栏「插件」→ 官方分组「子智能体」→「模型选择」，开启权限并勾选允许的路由。')
                )
              : blocking
                ? h('div', { className: 'mtp-route-check warn' },
                    h('b', null, '校验未通过，无法保存'),
                    h('ul', null, issues.map((x, i) => h('li', { key: i }, x))),
                    h('small', null, '来源：modelController.catalog + subagentModelSelection.allowedRoutes · ' + (models.generatedAt || ''))
                  )
                : h('div', { className: 'mtp-route-check ok' },
                    h('b', null, '✓ 可用性校验通过'),
                    h('span', null, `三档映射均来自 Host 允许的子 Agent 路由（${allowedRoutes.length} / ${routes.length} 条）。`),
                    h('small', null, '来源：modelController.catalog + subagentModelSelection.allowedRoutes · ' + (models.generatedAt || ''))
                  )
        return h('div', { className: 'mtp-modal-mask', onClick: closePolicy },
          h('div', { className: 'mtp-modal', onClick: (e) => e.stopPropagation() },
            h('h3', null, '模型与预算策略'),
            h('p', { className: 'desc' }, '主 Agent 在白名单内自主选择模型；三档映射从 DSH 实际模型目录中选择。Host 启用子 Agent 模型选择时按白名单校验，未启用时仅保存为偏好。'),
            error && h('div', { className: 'mt3-err mtp-modal-err', role: 'alert' }, error),
            h('div', { className: 'mtp-field' },
              h('label', null, '运行护栏'),
              h('div', { className: 'mtp-row' },
                '最大子 Agent', h('input', { type: 'number', min: 1, max: 32, value: d.maxAgents, onChange: (e) => setField('maxAgents', e.target.value) }),
                '最大并发', h('input', { type: 'number', min: 1, max: 8, value: d.maxConcurrent, onChange: (e) => setField('maxConcurrent', e.target.value) }),
                '预算上限', h('input', { type: 'number', min: 5, max: 1000, step: 1, 'aria-label': '预算上限（单位 k token，范围 5–1000 的整数）', value: d.budgetK, onChange: (e) => setField('budgetK', e.target.value) }), 'k token'
              ),
              h('div', { className: 'mtp-hint' }, '预算上限范围 5–1000，单位 k token（如 100 = 100k token = 100,000 token），须为整数，保存后立即生效。受 DSH 原生限制：默认最大活跃子 Agent 8、最大递归深度 1（星形编队）。')
            ),
            h('div', { className: 'mtp-field' },
              h('div', { className: 'mtp-tier-head' },
                h('label', null, '模型档位映射（从实际可用路由选择）'),
                h('button', { className: 'mt3-btn sm', disabled: modelsLoading, onClick: loadModels }, modelsLoading ? '读取中…' : '刷新路由')
              ),
              ['strong', 'standard', 'economy'].map((k) => {
                const raw = String((d.modelTiers || {})[k] || '')
                const value = selectable ? resolveTierValue(raw, models) : raw
                const unavailable = selectable && enabled && value && !allowedRoutes.some((r) => r.label === value)
                const options = []
                if (!selectable) {
                  options.push(h('option', { key: 'raw', value: raw }, raw ? raw + (loading ? '（读取中）' : '（当前无法选择）') : (loading ? '正在读取模型目录…' : '未配置（继承父 Agent）')))
                } else {
                  if (!value) options.push(h('option', { key: 'empty', value: '' }, '请选择模型路由'))
                  else if (unavailable) options.push(h('option', { key: 'bad', value, disabled: true }, value + '（不在 Host 允许列表，请重选）'))
                  else if (!routes.some((r) => r.label === value)) options.push(h('option', { key: 'legacy', value, disabled: true }, value + '（旧格式，建议重选）'))
                  Array.from(byProvider.entries()).forEach(([pid, group]) => {
                    options.push(h('optgroup', { key: 'g-' + pid, label: group.name },
                      group.routes
                        .filter((r) => !(unavailable && r.label === value))
                        .map((r) => {
                          const dis = enabled && r.available === false
                          return h('option', { key: r.label, value: r.label, disabled: dis }, `${r.model} · ${r.effortName}` + (dis ? '（Host 未允许）' : ''))
                        })
                    ))
                  })
                }
                return h('div', { className: 'mtp-tier-row', key: k },
                  h('span', { className: 'name' }, TIER_LABEL[k] + '档'),
                  h('select', {
                    value: selectable ? (value || '') : raw,
                    disabled: loading || !selectable,
                    onChange: (e) => setTier(k, e.target.value)
                  }, options)
                )
              }),
              routeStatus,
              h('div', { className: 'mtp-hint' }, `下拉选项来自 DSH 当前模型目录（${routes.length} 条路由）。Host 启用子 Agent 模型选择后，仅 subagentModelSelection 白名单内的路由可用；未启用时选择只作为偏好保存。`)
            ),
            h('div', { className: 'mtp-field' },
              h('label', null, '默认方法论策略'),
              h('select', {
                className: 'mt3-select', value: policyValueOf(d),
                onChange: (e) => setPolicy(Object.assign({}, d, { methodologyPolicy: e.target.value, bindPlaybookByDefault: e.target.value === 'bind' }))
              },
                h('option', { value: 'smart' }, '智能模式（根据任务情况智能选择）'),
                h('option', { value: 'free' }, '自由编队（不强制绑定，宪法生效）'),
                h('option', { value: 'bind' }, '每次运行必须选一套方法论')
              )
            ),
            h('div', { className: 'mtp-modal-foot' },
              h('button', { className: 'mt3-btn', onClick: closePolicy }, '取消'),
              h('button', { className: 'mt3-btn primary', disabled: busy || blocking, onClick: savePolicy }, busy ? '保存中…' : '保存策略')
            )
          )
        )
      }

      function renderAgentModal () {
        const a = agentModal.agent
        const info = agentStatusInfo(a.status)
        const kv = (k, v) => h('div', { className: 'mtp-kv' }, h('span', { className: 'k' }, k), h('span', { className: 'v' }, v))
        return h('div', { className: 'mtp-modal-mask', onClick: () => setAgentModal(null) },
          h('div', { className: 'mtp-modal', onClick: (e) => e.stopPropagation() },
            h('h3', null, '子 Agent · ' + a.name),
            h('p', { className: 'desc' }, '该成员由主 Agent 在运行中实时创建；以下是编队档案与相关决策日志。'),
            h('div', { className: 'mt3-card' },
              kv('状态', h('span', { className: 'mtp-pill ' + info.cls }, info.text)),
              kv('角色', a.role || '—'),
              kv('分配任务', a.task || '—'),
              kv('模型', [a.model, a.effort].filter(Boolean).join(' · ') || '—'),
              kv('用量', formatTokens(a.tokens) + ' · ' + agentTime(a)),
              kv('写范围', a.scopes || '—')
            ),
            agentModal.logs.length > 0 && h('div', { className: 'mt3-card' },
              h('h2', null, '相关决策日志'),
              agentModal.logs.map((l, i) => h('div', { key: i, className: 'mtp-log', style: { marginBottom: 10 } },
                h('time', null, l.time || ''),
                h('div', { className: 'txt' }, richText(l.text))
              ))
            ),
            h('div', { className: 'mtp-modal-foot' },
              h('button', { className: 'mt3-btn', onClick: () => setAgentModal(null) }, '关闭')
            )
          )
        )
      }

      function renderReportModal () {
        const r = reportRun
        const ra = r.agents || []
        const rt = r.tasks || []
        const rl = r.logs || []
        return h('div', { className: 'mtp-modal-mask', onClick: () => setReportRun(null) },
          h('div', { className: 'mtp-modal', onClick: (e) => e.stopPropagation() },
            h('h3', null, '运行报告'),
            h('p', { className: 'desc' }, [r.playbookName || '自由编队', r.industry || '未识别行业', formatDateTime(r.createdAt)].join(' · ')),
            h('div', { className: 'mt3-card' },
              h('h2', null, '目标与决策'),
              h('p', { style: { fontSize: 12.5, lineHeight: 1.6 } }, r.goal),
              h('p', { style: { marginTop: 8, fontSize: 12, lineHeight: 1.6 } }, richText(r.decision || '—'))
            ),
            h('div', { className: 'mt3-card' },
              h('h2', null, '子 Agent（' + ra.length + '）'),
              ra.length
                ? ra.map((a, i) => {
                  const ai = agentStatusInfo(a.status)
                  return h('div', { key: i, className: 'mtp-history-row', style: { padding: '8px 0' } },
                    h('div', { style: { flex: 1, minWidth: 0 } },
                      h('div', { className: 'title' }, (a.name || 'agent') + ' · ' + (a.role || '子 Agent')),
                      h('div', { className: 'meta' }, [a.model ? a.model + (a.effort ? ' · ' + a.effort : '') : '', formatTokens(a.tokens), a.scopes ? '写范围 ' + a.scopes : ''].filter(Boolean).join(' · '))
                    ),
                    h('span', { className: 'mtp-pill ' + ai.cls }, ai.text)
                  )
                })
                : h('p', { className: 'mt3-note' }, '无子 Agent 记录。')
            ),
            h('div', { className: 'mt3-card' },
              h('h2', null, '任务板（' + rt.length + '）'),
              rt.length
                ? rt.map((tk) => h('div', { key: tk.id, className: 'mtp-history-row', style: { padding: '8px 0' } },
                  h('div', { style: { flex: 1, minWidth: 0 } },
                    h('div', { className: 'title' }, tk.id + ' · ' + tk.title),
                    h('div', { className: 'meta' }, [tk.owner ? '@' + tk.owner : '未分配', tk.model || '', tk.dep ? '依赖 ' + tk.dep : '', tk.scope ? '写范围 ' + tk.scope : ''].filter(Boolean).join(' · '))
                  ),
                  taskStatusPill(tk.status)
                ))
                : h('p', { className: 'mt3-note' }, '无任务记录。')
            ),
            h('div', { className: 'mt3-card' },
              h('h2', null, '决策日志（' + rl.length + '）'),
              rl.length
                ? rl.map((l, i) => h('div', { key: i, className: 'mtp-log', style: { marginBottom: 10 } },
                  h('time', null, l.time || ''),
                  h('div', { className: 'txt' }, richText(l.text))
                ))
                : h('p', { className: 'mt3-note' }, '无日志。')
            ),
            h('div', { className: 'mtp-modal-foot' },
              h('button', { className: 'mt3-btn', onClick: () => setReportRun(null) }, '关闭')
            )
          )
        )
      }

      /* ---------- Playbooks Tab ---------- */
      function renderPlaybooks () {
        return h('div', null,
          h('div', { className: 'mt3-card' },
            h('div', { className: 'mt3-bar', style: { justifyContent: 'space-between', marginBottom: 6 } },
              h('div', { className: 'mt3-bar' },
                h('h2', { style: { margin: 0 } }, '通用工作宪法 · 始终生效'),
                h('span', { className: 'mt3-tag green' }, '自由编队同样适用'),
                h('span', {
                  className: 'mt3-tag ' + (constitutionModified ? 'amber' : 'green'),
                  'data-role': 'constitution-state',
                  title: constitutionModified ? '当前内容与默认的 8 条不同' : '当前为最初的 8 条默认宪法'
                }, constitutionModified ? '已自定义' : '默认')
              ),
              h('div', { className: 'mt3-bar' },
                h('button', {
                  id: 'mt3-constitution-edit', className: 'mt3-btn sm', disabled: busy || constitutionBusy,
                  title: '编辑通用工作宪法', onClick: openConstitutionEditor
                }, '✎ 编辑宪法'),
                h('button', {
                  id: 'mt3-constitution-reset', className: 'mt3-btn sm', disabled: busy || constitutionBusy || !constitutionModified,
                  title: constitutionModified ? '还原为最初的 8 条默认宪法' : '当前已是默认内容',
                  onClick: openConstitutionReset
                }, '↺ 恢复默认')
              )
            ),
            h('p', { className: 'mt3-sub' }, '无论是否绑定方法论，所有子 Agent 的 prompt 都无条件包含以下原则；它是自由编队的最低行为契约。'),
            h('p', { className: 'mt3-note', style: { marginTop: 4 } }, '修改保存到本机插件状态，对所有会话生效；可随时「恢复默认」逐字还原最初的 8 条默认宪法。'),
            h('ul', { className: 'mt3-list', style: { marginTop: 10 } }, constitution.map((c, i) => h('li', { key: i }, c)))
          ),
          h('div', { className: 'mt3-card' },
            h('h2', null, '方法论库（Playbooks）'),
            h('p', { className: 'mt3-sub' }, '主 Agent 根据目标自动匹配；未命中时自由编队。也可手动选用或生成角色卡查看注入内容。'),
            h('div', { className: 'pb-tabs', role: 'tablist', style: { marginTop: 12 } }, playbooks.map((pb) => {
              const on = !!(currentPb && currentPb.id === pb.id)
              return h('button', {
                key: pb.id, type: 'button', role: 'tab', 'aria-selected': on,
                className: 'pb-tab' + (on ? ' on' : ''),
                'data-icon': pb.icon || '🧩',
                title: pb.description || pb.name,
                onClick: () => setPbId(pb.id)
              },
                h('span', null, pb.name),
                h('span', { className: 'pb-tab-n', title: '推荐角色数', 'data-n': (pb.roles || []).length }),
                !pb.builtin && h('span', { className: 'pb-tab-flag', 'data-flag': '自定义' })
              )
            })),
            currentPb && (() => { const pb = currentPb
              const roles = pb.roles || []
              const principles = pb.principles || []
              const checklist = (pb.checklist && pb.checklist.length)
                ? pb.checklist
                : roles.map((r) => (r.doD || []).join('；')).filter(Boolean)
              const standards = (pb.standards && pb.standards.length) ? pb.standards : ['通用工作宪法']
              const asList = (v, sep) => Array.isArray(v) ? v.join(sep) : (v ? String(v) : '')
              const pbTierClass = (tier) => tier === 'strong' ? 'purple' : (tier === 'economy' ? 'green' : 'blue')
              return h('div', { className: 'pb-detail', role: 'tabpanel', 'aria-label': pb.name + ' 详情' },
                h('div', { className: 'pb-head' },
                  h('div', { className: 'pb-icon', 'aria-hidden': 'true' }, pb.icon || '◈'),
                  h('div', { className: 'pb-head-main' },
                    h('h3', { className: 'pb-name' }, pb.name,
                      h('span', { className: 'mtp-pill ' + (pb.builtin ? 'gray' : 'purple') }, pb.builtin ? '内置' : '自定义')
                    ),
                    pb.description && h('div', { className: 'pb-route' }, pb.description.split('→').map((s, i, arr) =>
                      i === 0 ? s : [h('span', { className: 'pb-arrow', 'aria-hidden': 'true' }, '→'), s]
                    ))
                  ),
                  h('div', { className: 'pb-actions' },
                    !pb.builtin && h('button', {
                      className: 'mt3-btn sm pb-del', disabled: busy,
                      onClick: () => api('delete_playbook', { id: pb.id }).then(() => setPbId('software-engineering'))
                    }, '删除此自定义方法论'),
                    h('button', {
                      className: 'mt3-btn sm ghost',
                      onClick: () => openRoleCard(pb, roles[0] && roles[0].name)
                    }, '预览角色卡'),
                    h('button', {
                      className: 'mt3-btn sm primary', disabled: busy,
                      onClick: () => { setChosenPb(currentPb.id); openNewTeam(currentPb.id) }
                    }, '选用此方法论')
                  )
                ),
                h('p', { className: 'pb-desc' }, pb.description || ''),
                h('div', { className: 'pb-kw' }, (pb.keywords || []).slice(0, 12).map((k) =>
                  h('span', { key: k, className: 'tag' }, k)
                )),
                h('div', { className: 'pb-grid' },
                  h('div', { className: 'pb-side' },
                    h('section', { className: 'pb-box', 'data-pb': 'principles' },
                      h('div', { className: 'pb-box-h' },
                        h('span', { className: 'pb-box-ic', 'aria-hidden': 'true' }, '◆'), '领域原则',
                        h('span', { className: 'pb-count' }, principles.length + ' 条')
                      ),
                      h('ol', { className: 'pb-list pb-num' }, principles.length
                        ? principles.map((x, i) => h('li', { key: i }, x))
                        : h('li', null, '遵循通用工作宪法。'))
                    ),
                    h('section', { className: 'pb-box', 'data-pb': 'checklist' },
                      h('div', { className: 'pb-box-h' },
                        h('span', { className: 'pb-box-ic blue', 'aria-hidden': 'true' }, '✓'), '验收清单',
                        h('span', { className: 'pb-count' }, checklist.length + ' 项')
                      ),
                      h('ul', { className: 'pb-list pb-check' }, checklist.length
                        ? checklist.map((x, i) => h('li', { key: i }, x))
                        : h('li', null, '交付物经主 Agent 验收通过。'))
                    ),
                    h('section', { className: 'pb-box', 'data-pb': 'standards' },
                      h('div', { className: 'pb-box-h' },
                        h('span', { className: 'pb-box-ic amber', 'aria-hidden': 'true' }, '§'), '适用标准',
                        h('span', { className: 'pb-count' }, standards.length + ' 条')
                      ),
                      h('div', { className: 'pb-std' }, standards.map((s, i) =>
                        h('span', { key: i, className: 'tag' }, s)
                      ))
                    )
                  ),
                  h('div', { className: 'pb-roles' },
                    h('div', { className: 'pb-col-h' }, '角色分工与模型档位',
                      h('span', { className: 'pb-count' }, roles.length + ' 个角色')
                    ),
                    roles.map((r, ri) => h('article', { key: r.name, className: 'pb-role', 'data-pb-role': ri },
                      h('div', { className: 'pb-role-top' },
                        h('b', { className: 'pb-role-name' }, r.role || r.name),
                        h('span', { className: 'pb-role-id' }, r.name),
                        h('span', { className: 'mtp-pill ' + pbTierClass(r.tier) }, (TIER_LABEL[r.tier] || r.tier || '标准') + '档'),
                        h('button', {
                          type: 'button', className: 'pb-role-btn',
                          title: '查看 ' + r.name + ' 的角色卡',
                          onClick: () => openRoleCard(pb, r.name)
                        }, '角色卡 →')
                      ),
                      h('div', { className: 'pb-role-rows' },
                        h('div', { className: 'pb-row' },
                          h('span', { className: 'pb-row-k k-duty' }, '职责'),
                          h('span', { className: 'pb-row-v' }, asList(r.responsibilities, '；') || (r.role || ''))
                        ),
                        h('div', { className: 'pb-row' },
                          h('span', { className: 'pb-row-k k-deliv' }, '交付'),
                          h('span', { className: 'pb-row-v' }, asList(r.deliverables, ' / ') || '按职责提交可验收产出')
                        ),
                        h('div', { className: 'pb-row' },
                          h('span', { className: 'pb-row-k k-dod' }, 'DoD'),
                          h('span', { className: 'pb-row-v' }, asList(r.doD, '；') || '交付物经主 Agent 验收通过')
                        )
                      )
                    ))
                  )
                )
              )
            })()
          ),
          h('div', { className: 'mt3-card' },
            h('h2', null, '新建自定义方法论'),
            h('div', { className: 'mt3-form', style: { marginTop: 10 } },
              h('div', null, h('label', { className: 'mt3-label' }, '名称'), h('input', { className: 'mt3-input', id: 'mt3-pb-name', placeholder: '如：法务合规审查' })),
              h('div', null, h('label', { className: 'mt3-label' }, 'id（英文）'), h('input', { className: 'mt3-input', id: 'mt3-pb-id', placeholder: 'legal-review' })),
              h('div', { className: 'full' }, h('label', { className: 'mt3-label' }, '描述'), h('input', { className: 'mt3-input', id: 'mt3-pb-desc', placeholder: '适用什么任务、产出什么' })),
              h('div', { className: 'full' }, h('label', { className: 'mt3-label' }, '触发关键词（逗号分隔）'), h('input', { className: 'mt3-input', id: 'mt3-pb-kw', placeholder: '合同, 合规, 法务, 风险' })),
              h('div', { className: 'full' }, h('label', { className: 'mt3-label' }, '领域原则（每行一条）'), h('textarea', { className: 'mt3-textarea', id: 'mt3-pb-pr', placeholder: '先确认适用法域与生效版本\n逐条标注依据，不臆造法条' })),
              h('div', { className: 'full' },
                h('button', { className: 'mt3-btn primary', disabled: busy, onClick: () => {
                  const val = (id) => { const el = document.getElementById(id); return el ? el.value.trim() : '' }
                  const pb = {
                    id: val('mt3-pb-id'), name: val('mt3-pb-name'), description: val('mt3-pb-desc'),
                    keywords: val('mt3-pb-kw').split(/[,，]/).map((x) => x.trim()).filter(Boolean),
                    principles: val('mt3-pb-pr').split('\n').map((x) => x.trim()).filter(Boolean),
                    roles: []
                  }
                  if (!pb.id || !pb.name) { setError('请填写名称与 id。'); return }
                  api('save_playbook', { playbook: pb }).then((r) => { if (r && r.ok) setPbId(pb.id) })
                } }, '保存自定义方法论')
              )
            )
          )
        )
      }

      /* ---------- Static Roster (v2 compatible) ---------- */
      function renderStandards () {
        const standards = (data && data.standards) || []
        const pending = (data && data.pendingStandards) || []
        const industries = (data && data.industries) || []
        const matchStd = standardMatch
        return h('div', null,
          h('div', { className: 'mt3-card' },
            h('h2', null, '行业识别 → 标准库 → 联网检索 → 用户确认'),
            h('p', { className: 'mt3-sub' }, '按用户目标自动识别行业并优先读标准库；库内没有时主 Agent 用 web_search 检索权威标准，整理草案后经你确认才入库并写入角色卡。'),
            h('div', { className: 'mt3-bar', style: { marginTop: 10 } },
              h('input', { className: 'mt3-input', style: { flex: 1 }, value: goal, placeholder: '输入目标，如：做一个面向欧盟用户的健康数据 App…', onChange: (e) => { setGoal(e.target.value); setStandardMatch(null) } }),
              h('select', { className: 'mt3-select', style: { width: 160 }, value: standardIndustry, onChange: (e) => setStandardIndustry(e.target.value) },
                h('option', { value: '' }, '自动识别行业'),
                industries.map((ind) => h('option', { key: ind.id, value: ind.id }, ind.name))
              ),
              h('button', { className: 'mt3-btn primary', disabled: busy || !goal.trim(), onClick: () => api('match_standard', { goal, industryId: standardIndustry || undefined }).then((r) => { if (r && r.ok) setStandardMatch(r.match) }) }, '识别行业 / 查标准库')
            ),
            matchStd && h('div', { style: { marginTop: 12, padding: '10px 12px', border: '1px solid var(--mt3-line)', borderRadius: 9, background: 'var(--mt3-soft2)' } },
              h('div', { className: 'mt3-bar' },
                h('b', null, '行业：' + (matchStd.industry ? matchStd.industry.name : '未确定')),
                matchStd.industry && h('span', { className: 'mt3-tag violet' }, '置信度 ' + matchStd.confidence),
                h('span', { className: 'mt3-tag ' + (matchStd.status === 'hit' ? 'green' : 'amber') }, matchStd.status === 'hit' ? '命中 ' + matchStd.standards.length + ' 项' : '库内暂无')
              ),
              matchStd.candidates && matchStd.candidates.length > 1 && h('div', { className: 'mt3-chips', style: { marginTop: 6 } },
                matchStd.candidates.map((c) => h('span', { key: c.id, className: 'mt3-tag' }, c.name + ' ' + c.score))
              ),
              matchStd.status === 'hit'
                ? h('ul', { className: 'mt3-list', style: { marginTop: 8 } }, matchStd.standards.map((s) =>
                  h('li', { key: s.id }, (s.code ? s.code + ' ' : '') + s.name + (s.source ? '（' + s.source + '）' : '') + '：' + (s.scope || ''))
                ))
                : h('div', null,
                  h('p', { className: 'mt3-note', style: { marginTop: 8 } }, matchStd.note),
                  h('div', { className: 'mt3-chips', style: { marginTop: 6 } }, (matchStd.searchQueries || []).map((q) =>
                    h('button', { key: q, className: 'mt3-btn sm ghost', onClick: () => copy(q, '检索词已复制') }, '复制检索词：' + q)
                  ))
                )
            )
          ),

          h('div', { className: 'mt3-card' },
            h('div', { className: 'mt3-bar', style: { justifyContent: 'space-between' } },
              h('h2', { style: { margin: 0 } }, '待确认标准草案（' + pending.length + '）'),
              h('span', { className: 'mt3-tag amber' }, '须用户明确确认')
            ),
            pending.length
              ? h('div', { className: 'mt3-board', style: { marginTop: 10 } }, pending.map((s) =>
                h('div', { className: 'mt3-taskrow', key: s.id },
                  h('div', { className: 'mt3-row' },
                    h('b', null, (s.code ? s.code + ' ' : '') + s.name),
                    h('span', { className: 'mt3-tag amber' }, s.industry || '未分类')
                  ),
                  h('p', { className: 'mt3-note' }, [s.source, s.url, s.scope].filter(Boolean).join(' · ')),
                  (s.principles || []).length > 0 && h('ul', { className: 'mt3-list' }, s.principles.map((x, i) => h('li', { key: i }, x))),
                  h('div', { className: 'mt3-bar', style: { marginTop: 8 } },
                    h('button', { className: 'mt3-btn sm primary', disabled: busy, onClick: () => api('confirm_standard', { draftId: s.id, standard: s, confirmed: true }) }, '确认并入库'),
                    h('button', { className: 'mt3-btn sm danger', disabled: busy, onClick: () => api('reject_standard', { id: s.id }) }, '驳回')
                  )
                )
              ))
              : h('p', { className: 'mt3-note', style: { marginTop: 8 } }, '暂无待确认草案。库内没有对应标准时，主 Agent 联网检索后会把结果提交到这里等你确认。')
          ),

          h('div', { className: 'mt3-card' },
            h('h2', null, '已确认标准库（' + standards.length + '）'),
            h('p', { className: 'mt3-sub' }, '优先从此库读取；内置条目为工作索引，具体条款以官方发布版本为准。'),
            h('div', { className: 'mt3-board', style: { marginTop: 10 } }, standards.map((s) =>
              h('div', { className: 'mt3-taskrow', key: s.id },
                h('div', { className: 'mt3-row' },
                  h('b', null, (s.code ? s.code + ' ' : '') + s.name),
                  h('div', { className: 'mt3-bar' },
                    h('span', { className: 'mt3-tag ' + (s.builtin ? '' : 'green') }, s.builtin ? '内置 · 随插件启用' : '用户已确认'),
                    s.industry && h('span', { className: 'mt3-tag violet' }, s.industry),
                    !s.builtin && h('button', { className: 'mt3-btn sm danger', disabled: busy, onClick: () => api('delete_standard', { id: s.id }) }, '删除')
                  )
                ),
                h('p', { className: 'mt3-note' }, [s.source, s.url, s.scope].filter(Boolean).join(' · ')),
                (s.principles || []).length > 0 && h('ul', { className: 'mt3-list' }, s.principles.map((x, i) => h('li', { key: i }, x)))
              )
            ))
          ),

          h('div', { className: 'mt3-card' },
            h('h2', null, '手动新增并确认标准'),
            h('div', { className: 'mt3-form', style: { marginTop: 10 } },
              h('div', null, h('label', { className: 'mt3-label' }, '标准名称'), h('input', { className: 'mt3-input', id: 'mt3-std-name', placeholder: '如：XX 行业数据安全规范' })),
              h('div', null, h('label', { className: 'mt3-label' }, '编号'), h('input', { className: 'mt3-input', id: 'mt3-std-code', placeholder: 'GB/T XXXXX—2026' })),
              h('div', null, h('label', { className: 'mt3-label' }, 'id（英文）'), h('input', { className: 'mt3-input', id: 'mt3-std-id', placeholder: 'my-industry-std' })),
              h('div', null, h('label', { className: 'mt3-label' }, '适用行业'), h('input', { className: 'mt3-input', id: 'mt3-std-ind', placeholder: '如：医疗与健康' })),
              h('div', null, h('label', { className: 'mt3-label' }, '发布机构'), h('input', { className: 'mt3-input', id: 'mt3-std-src', placeholder: '如：国家标准化管理委员会' })),
              h('div', null, h('label', { className: 'mt3-label' }, '来源链接'), h('input', { className: 'mt3-input', id: 'mt3-std-url', placeholder: 'https://…' })),
              h('div', { className: 'full' }, h('label', { className: 'mt3-label' }, '适用范围'), h('input', { className: 'mt3-input', id: 'mt3-std-scope', placeholder: '适用于什么产品/业务' })),
              h('div', { className: 'full' }, h('label', { className: 'mt3-label' }, '关键原则（每行一条）'), h('textarea', { className: 'mt3-textarea', id: 'mt3-std-pr', placeholder: '逐条核对官方条款，不臆造要求' })),
              h('div', { className: 'full' },
                h('button', { className: 'mt3-btn primary', disabled: busy, onClick: () => {
                  const val = (id) => { const el = document.getElementById(id); return el ? el.value.trim() : '' }
                  const std = {
                    id: val('mt3-std-id'), name: val('mt3-std-name'), code: val('mt3-std-code'),
                    industry: val('mt3-std-ind'), source: val('mt3-std-src'), url: val('mt3-std-url'),
                    scope: val('mt3-std-scope'),
                    principles: val('mt3-std-pr').split('\n').map((x) => x.trim()).filter(Boolean)
                  }
                  if (!std.id || !std.name) { setError('请填写标准名称与 id。'); return }
                  api('add_standard', { standard: std })
                } }, '确认并加入标准库')
              )
            )
          )
        )
      }

      /* ---------- Static Roster (v2 compatible) ---------- */
      function renderRoster () {
        const teams = (data && data.teams) || []
        const activeIds = new Set((data && data.activeTeamIds) || [])
        return h('div', null,
          h('div', { className: 'mt3-card' },
            h('div', { className: 'mt3-bar', style: { justifyContent: 'space-between' } },
              h('div', null,
                h('h2', { style: { margin: 0 } }, '静态名册（v2 兼容）'),
                h('p', { className: 'mt3-sub' }, '已激活团队仍支持 @TeamName / @member-name 提及；未提及时走动态编队。')
              ),
              h('div', { className: 'mt3-bar' },
                h('button', { className: 'mt3-btn sm', disabled: busy, onClick: () => api('set_mode', { mode: data.mode === 'multi' ? 'single' : 'multi' }) }, data.mode === 'multi' ? '多队协同' : '单队模式'),
                h('button', { className: 'mt3-btn sm ghost', onClick: previewPrompt }, '预览注入提示'),
                h('button', { className: 'mt3-btn sm ghost', disabled: busy, onClick: () => { if (window.confirm('恢复默认会清空标准库、方法论库与运行记录，确定继续？')) api('reset', { confirm: true }) } }, '恢复默认')
              )
            )
          ),
          h('div', { className: 'mt3-grid' },
            h('div', null, teams.map((team, i) =>
              h('div', { className: 'mt3-card', key: team.id },
                h('div', { className: 'mt3-bar', style: { justifyContent: 'space-between' } },
                  h('div', { className: 'mt3-bar' },
                    h('span', { className: 'mt3-dot', style: { background: ACCENTS[team.color] || ACCENTS.blue } }),
                    h('b', null, team.name),
                    activeIds.has(team.id) && h('span', { className: 'mt3-tag green' }, '已激活')
                  ),
                  h('div', { className: 'mt3-bar' },
                    h('button', { className: 'mt3-btn sm', disabled: busy, onClick: () => api(activeIds.has(team.id) ? 'deactivate' : 'activate', { id: team.id }) }, activeIds.has(team.id) ? '取消激活' : '激活'),
                    h('button', { className: 'mt3-btn sm ghost', onClick: () => copy('@' + team.name, '已复制 @' + team.name) }, '复制 @')
                  )
                ),
                h('p', { className: 'mt3-note', style: { marginTop: 6 } }, team.description),
                h('div', { className: 'mt3-chips', style: { marginTop: 8 } }, team.members.map((m) =>
                  h('button', { key: m.name, className: 'mt3-tag', style: { border: '0', cursor: 'pointer' }, title: m.role + (m.description ? '：' + m.description : ''), onClick: () => copy('@' + m.name, '已复制 @' + m.name) }, '@' + m.name)
                ))
              )
            )),
            h('div', null,
              h('div', { className: 'mt3-card' },
                h('h2', null, '导入 / 导出名册'),
                h('div', { className: 'mt3-bar' },
                  h('button', { className: 'mt3-btn sm', onClick: () => copy(JSON.stringify({ version: data.version, mode: data.mode, teams: data.teams }, null, 2), '已复制 JSON') }, '导出 JSON'),
                  h('button', { className: 'mt3-btn sm', disabled: busy, onClick: () => importRef.current && importRef.current.click() }, '导入 JSON')
                ),
                h('input', { ref: importRef, type: 'file', accept: '.json,application/json', style: { display: 'none' }, onChange: (e) => {
                  const file = e.target.files && e.target.files[0]
                  if (!file) return
                  file.text().then((txt) => {
                    try { api('import', JSON.parse(txt)) } catch (err) { setError('JSON 解析失败：' + err.message) }
                  })
                } })
              )
            )
          )
        )
      }

      function renderConstitutionEditor () {
        const draft = constitutionDraft == null ? '' : constitutionDraft
        const count = draft.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).length
        return h('div', { className: 'mtp-modal-mask', 'data-role': 'constitution-editor-mask', onClick: closeConstitutionEditor },
          h('div', { className: 'mtp-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '编辑通用工作宪法', 'data-role': 'constitution-editor', onClick: (e) => e.stopPropagation() },
            h('h3', null, '编辑通用工作宪法'),
            h('p', { className: 'desc' }, '每行一条，格式：标题：描述；1–24 条，每条不超过 300 字。保存后立即作用于通用宪法列表、角色卡预览与所有会话的提示词；可随时「恢复默认」逐字还原最初的 8 条。'),
            constitutionError && h('div', { className: 'mt3-err mtp-modal-err', role: 'alert', 'data-role': 'constitution-error' }, constitutionError),
            h('div', { className: 'mtp-field' },
              h('label', { htmlFor: 'mt3-constitution-input' }, '宪法条目（每行一条）'),
              h('textarea', {
                id: 'mt3-constitution-input', 'data-role': 'constitution-input', className: 'mt3-textarea', rows: 12,
                style: { minHeight: 220, lineHeight: 1.7, fontFamily: 'inherit' },
                value: draft, disabled: constitutionBusy,
                placeholder: '先读后改：改前先读现状与约定，不凭猜测覆盖。\n最小变更：只做范围内必要改动，不擅自扩大或引入无关依赖。',
                onChange: (e) => {
                  setConstitutionDraft(e.target.value)
                  if (constitutionError) setConstitutionError('')
                }
              }),
              h('div', { className: 'mtp-hint', 'data-role': 'constitution-count' }, `当前 ${count} 条（1–24 条，每条不超过 300 字）`)
            ),
            h('div', { className: 'mtp-modal-foot' },
              h('button', { id: 'mt3-constitution-cancel', className: 'mt3-btn', disabled: constitutionBusy, onClick: closeConstitutionEditor }, '取消'),
              h('button', { id: 'mt3-constitution-save', className: 'mt3-btn primary', disabled: constitutionBusy, onClick: saveConstitution }, constitutionBusy ? '保存中…' : '保存宪法')
            )
          )
        )
      }

      function renderConstitutionResetModal () {
        return h('div', { className: 'mtp-modal-mask', 'data-role': 'constitution-reset-mask', onClick: closeConstitutionReset },
          h('div', { className: 'mtp-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '恢复默认通用工作宪法', 'data-role': 'constitution-reset-modal', onClick: (e) => e.stopPropagation() },
            h('h3', null, '恢复默认通用工作宪法？'),
            h('p', { className: 'desc' }, '将把通用工作宪法逐字还原为最初的 8 条默认内容，当前自定义的内容会被覆盖，且无法撤销。'),
            constitutionResetError && h('div', { className: 'mt3-err mtp-modal-err', role: 'alert', 'data-role': 'constitution-reset-error' }, constitutionResetError),
            h('div', { className: 'mtp-modal-foot' },
              h('button', { id: 'mt3-constitution-reset-cancel', className: 'mt3-btn', disabled: constitutionBusy, onClick: closeConstitutionReset }, '取消'),
              h('button', { id: 'mt3-constitution-reset-confirm', className: 'mt3-btn danger', disabled: constitutionBusy, onClick: confirmConstitutionReset }, constitutionBusy ? '恢复中…' : '恢复默认')
            )
          )
        )
      }

      return h('div', { className: 'mt3-wrap' },
        h('div', { className: 'mtp-top' },
          h('div', { className: 'mtp-brand' },
            h('h1', null, '星阵'),
            h('p', { className: 'mtp-sub' }, 'AI 动态编队 · 自动启用 · 实时可观测')
          ),
          h('div', { className: 'mtp-tabs' }, [
            ['live', '实时编队'], ['tasks', '任务板'], ['blueprints', '蓝图与历史'],
            ['standards', '标准库'], ['playbooks', '方法论库'], ['roster', '静态名册']
          ].map(([id, label]) =>
            h('button', { key: id, className: 'mtp-tab ' + (tab === id ? 'on' : ''), onClick: () => setTab(id) }, label)
          )),
          h('span', { className: 'mtp-spacer' }),
          copied && h('span', { className: 'mtp-pill green' }, copied),
          h('button', { className: 'mt3-btn sm', onClick: openPolicy }, '⚙ 模型与预算'),
          h('button', { className: 'mt3-btn sm', onClick: openTimeoutRules }, t('nav.timeout')),
          h('button', { className: 'mt3-btn sm primary', onClick: () => openNewTeam('auto') }, '＋ 新建团队'),
          h('button', { className: 'mt3-btn sm ghost', onClick: load }, t('refresh')),
          h('button', { className: 'mt3-btn sm ghost', onClick: backToConversation }, '← ' + t('back'))
        ),
        hasGlobalView && renderGlobalBar(),
        h('div', { className: 'mtp-main' },
          h('div', { className: 'mtp-stage' },
            error && h('div', { className: 'mt3-err' }, error),
            data && data.storage && data.storage.ok === false && h('div', { className: 'mt3-err' }, '持久化写入失败，改动仅保存在内存：' + (data.storage.error || '未知错误')),
            tab === 'live' && renderLiveProto(),
            tab === 'tasks' && renderTasksProto(),
            tab === 'blueprints' && renderBlueprintsProto(),
            tab === 'standards' && renderStandards(),
            tab === 'playbooks' && renderPlaybooks(),
            tab === 'roster' && renderRoster()
          ),
          renderInspector()
        ),
        modal && h('div', { className: 'mt3-modal', onClick: () => setModal(null) },
          h('div', { className: 'mt3-modal-box', onClick: (e) => e.stopPropagation() },
            h('div', { className: 'mt3-bar', style: { justifyContent: 'space-between', marginBottom: 12 } },
              h('h2', { style: { margin: 0 } }, modal.title),
              h('div', { className: 'mt3-bar' },
                h('button', { className: 'mt3-btn sm primary', onClick: () => copy(modal.text, '已复制') }, '复制全文'),
                h('button', { className: 'mt3-btn sm ghost', onClick: () => setModal(null) }, '关闭')
              )
            ),
            h('pre', { className: 'mt3-pre' }, modal.text)
          )
        ),
        newTeamOpen && renderNewTeamModal(),
        policyOpen && renderPolicyModal(),
        timeoutRulesOpen && renderTimeoutRulesModal(),
        toDrawerMember && renderToDrawer(),
        reportRun && renderReportModal(),
        agentModal && renderAgentModal(),
        constitutionDraft != null && renderConstitutionEditor(),
        constitutionResetOpen && renderConstitutionResetModal()
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply (ctx) {
        try { ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'my-teams: locale') } catch (e) { console.error('[my-teams] locale failed:', e) }
        const bound = ctx.locale.bind(NS)
        const t = (key) => {
          try {
            const v = bound(key)
            if (typeof v === 'string' && v.trim() !== '' && v !== key) return v
          } catch (e) {}
          return zh[key] || en[key] || key
        }
        const softGet = (n) => ctx.get(n)
        const backToConversation = () => {
          const layout = softGet('layout')
          if (layout && typeof layout.selectPanel === 'function') layout.selectPanel(null)
        }
        try {
          ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
            name: 'sidebar.panellist', id: PANEL_ID, order: 6,
            label: () => t('panel.label') || '星阵',
            inject: () => ({})
          }, Icon))
        } catch (e) { console.error('[my-teams] sidebar row failed:', e) }
        try {
          ctx.slots.inject('main', () => ctx.slots.register({
            name: 'main', key: PANEL_ID,
            inject: () => ({
              t,
              backToConversation,
              getCurrentSessionId: () => {
                try {
                  const uiSession = softGet('uiSession')
                  const source = uiSession && uiSession.adapter && uiSession.adapter.current
                  const binding = source && typeof source.getSnapshot === 'function' ? source.getSnapshot() : null
                  return binding && binding.key ? String(binding.key) : ''
                } catch (e) { return '' }
              }
            })
          }, Panel))
        } catch (e) { console.error('[my-teams] main panel failed:', e) }
      }
    }
  }
})
