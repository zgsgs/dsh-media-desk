// 发布后对账：平台实际发布时间 vs 发布素材里的计划时间。
// 视频号偶尔会把定时改成别的时间，这里把它变成一条能看见的偏差，而不是等人去平台翻。

export const DRIFT_LIMIT_MINUTES = 15

export function reconcile(expected, tasks = [], limit = DRIFT_LIMIT_MINUTES) {
  const want = Date.parse(expected || '')
  if (!want) return { expected: null, alerts: [], ok: true }
  const alerts = []
  for (const task of tasks) {
    const actual = Date.parse(task.published_at || '')
    if (!actual) continue
    const driftMinutes = Math.round((actual - want) / 60000)
    if (Math.abs(driftMinutes) >= limit) {
      alerts.push({ platform: task.platform, publishedAt: new Date(actual).toISOString(), driftMinutes })
    }
  }
  return { expected: new Date(want).toISOString(), alerts, ok: alerts.length === 0 }
}

export function summarizeDrift(alerts = []) {
  if (!alerts.length) return null
  const worst = alerts.slice().sort((a, b) => Math.abs(b.driftMinutes) - Math.abs(a.driftMinutes))[0]
  return { ...worst, count: alerts.length }
}
