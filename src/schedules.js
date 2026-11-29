// 复盘节奏：发布后第 1/3/7 天各回采一次，以及「什么时候该跑」的计算。
// 规则模型照抄麦田 schedules.mjs 的严格校验（间隔分钟或每日固定时刻），
// 但工作台只关心一件事：这一期还有没有到点没采的快照。

export const MILESTONES = [1, 3, 7]
const MINUTE = 60 * 1000

export function normalizeSchedule(value) {
  if (value?.mode === 'interval') {
    const minutes = Number(value.minutes)
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw new Error('间隔需为 1–1440 的整数分钟')
    return { mode: 'interval', minutes }
  }
  if (value?.mode === 'daily') {
    const times = Array.isArray(value.times) ? [...value.times] : []
    if (!times.length || times.length > 24) throw new Error('每日时刻需 1–24 个')
    if (!times.every((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))) throw new Error('时刻格式需为 HH:MM')
    if (new Set(times).size !== times.length) throw new Error('时刻不能重复')
    return { mode: 'daily', times: times.sort() }
  }
  return { mode: 'interval', minutes: 30 }
}

/** 从 from 起，下一次该跑的时间；daily 按本地时区。 */
export function nextRun(schedule, from = Date.now()) {
  const rule = normalizeSchedule(schedule)
  if (rule.mode === 'interval') return from + rule.minutes * MINUTE
  const d = new Date(from)
  for (let i = 0; i < 8; i++) {
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i)
    for (const time of rule.times) {
      const [h, m] = time.split(':').map(Number)
      const at = day.getTime() + h * 3600e3 + m * MINUTE
      if (at > from) return at
    }
  }
  return from + 24 * 3600e3
}

/** 已发布素材离第 1/3/7 天还差多久，以及哪些节点已经到点。 */
export function reviewPlan(publishedAt, reviews = {}, now = Date.now()) {
  const t0 = Date.parse(publishedAt || '') || null
  if (!t0) return []
  return MILESTONES.map((day) => {
    const at = t0 + day * 24 * 3600e3
    const done = reviews?.[`d${day}`]
    return {
      day,
      at: new Date(at).toISOString(),
      state: done ? 'done' : at <= now ? 'due' : 'wait',
      views: done?.views ?? null,
    }
  })
}

/** 到点且还没采过的节点（调度器只跑这些）。 */
export function dueMilestones(publishedAt, reviews = {}, now = Date.now()) {
  return reviewPlan(publishedAt, reviews, now).filter((m) => m.state === 'due').map((m) => m.day)
}
