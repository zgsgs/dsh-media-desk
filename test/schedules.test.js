// 复盘节奏与对账：规则可算、节点不重复、偏差能报警。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dueMilestones, nextRun, normalizeSchedule, reviewPlan } from '../src/schedules.js'
import { reconcile, summarizeDrift } from '../src/tracking.js'

const HOUR = 3600e3

test('normalizeSchedule：只认合法的间隔/每日时刻，缺省退回 30 分钟', () => {
  assert.deepEqual(normalizeSchedule({ mode: 'interval', minutes: 15 }), { mode: 'interval', minutes: 15 })
  assert.deepEqual(normalizeSchedule({ mode: 'daily', times: ['18:00', '09:00'] }), { mode: 'daily', times: ['09:00', '18:00'] })
  assert.deepEqual(normalizeSchedule(null), { mode: 'interval', minutes: 30 })
  assert.throws(() => normalizeSchedule({ mode: 'interval', minutes: 0 }))
  assert.throws(() => normalizeSchedule({ mode: 'daily', times: ['9:00'] }))
  assert.throws(() => normalizeSchedule({ mode: 'daily', times: ['09:00', '09:00'] }))
})

test('nextRun：间隔直接加分钟，每日时刻取下一个整点', () => {
  const from = new Date('2026-11-29T10:07:00+08:00').getTime()
  assert.equal(nextRun({ mode: 'interval', minutes: 30 }, from), from + 30 * 60e3)
  const next = nextRun({ mode: 'daily', times: ['09:00', '18:00'] }, from)
  assert.equal(new Date(next).getHours(), 18)
  assert.equal(new Date(next).getMinutes(), 0)
})

test('reviewPlan：发布后 1/3/7 天，分别在 wait / due / done', () => {
  const t0 = new Date('2026-11-29T10:00:00+08:00').getTime()
  const at = (days, reviews, now) => reviewPlan(new Date(t0).toISOString(), reviews, now).map((m) => `${m.day}:${m.state}`)
  assert.deepEqual(at(0, {}, t0 + 2 * HOUR), ['1:wait', '3:wait', '7:wait'])
  assert.deepEqual(at(0, {}, t0 + 25 * HOUR), ['1:due', '3:wait', '7:wait'])
  assert.deepEqual(at(0, { d1: { views: 120 } }, t0 + 25 * HOUR), ['1:done', '3:wait', '7:wait'])
  assert.deepEqual(dueMilestones(new Date(t0).toISOString(), {}, t0 + 8 * 24 * HOUR), [1, 3, 7])
})

test('reconcile：偏差超过 15 分钟才报警，没发布时间的平台不算', () => {
  const expected = '2026-11-28T10:00:00Z'
  const ok = reconcile(expected, [{ platform: 'bilibili', published_at: '2026-11-28T10:06:00Z' }])
  assert.equal(ok.ok, true)
  assert.equal(ok.alerts.length, 0)
  const bad = reconcile(expected, [
    { platform: 'channels', published_at: '2026-11-28T10:41:00Z' },
    { platform: 'xhs', published_at: '2026-11-28T10:02:00Z' },
    { platform: 'douyin', published_at: null },
  ])
  assert.equal(bad.ok, false)
  assert.deepEqual(bad.alerts.map((a) => [a.platform, a.driftMinutes]), [['channels', 41]])
  assert.equal(summarizeDrift(bad.alerts).platform, 'channels')
  assert.equal(reconcile(null, []).ok, true)
})
