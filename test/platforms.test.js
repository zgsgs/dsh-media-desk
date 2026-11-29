// 平台注册表：不写死平台，顺序和「谁要人点」跟随麦田配置。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaultPlatform, listPlatforms } from '../src/platforms.js'

test('listPlatforms：按 manual → auto → 其余批次排序，并标出手动平台', () => {
  const result = listPlatforms({
    batches: [['bilibili', 'douyin'], ['xhs', 'channels'], ['kuaishou']],
    auto: ['youtube', 'x'],
    manual: ['bilibili', 'douyin', 'xhs', 'channels', 'kuaishou'],
  })
  assert.deepEqual(result.list.map((p) => p.id), ['bilibili', 'douyin', 'xhs', 'channels', 'kuaishou', 'youtube', 'x'])
  assert.equal(result.list.find((p) => p.id === 'xhs').name, '小红书')
  assert.equal(result.list.find((p) => p.id === 'xhs').cover, '3x4')
  assert.equal(result.list.find((p) => p.id === 'bilibili').manual, true)
  assert.equal(result.list.find((p) => p.id === 'youtube').manual, false)
  assert.equal(defaultPlatform(result.list), 'bilibili')
})

test('listPlatforms：配置缺失时退回内置默认，未知平台保留 id 当名字', () => {
  const result = listPlatforms(null)
  assert.deepEqual(result.list.map((p) => p.id), ['bilibili', 'douyin', 'xhs', 'channels', 'youtube', 'x'])
  const extra = listPlatforms({ batches: [['foo']], auto: [], manual: [] })
  assert.deepEqual(extra.list.map((p) => p.name), ['foo'])
  assert.equal(extra.list[0].manual, false)
})

test('listPlatforms：batches 里的新平台自动进入清单，不重复', () => {
  const result = listPlatforms({ batches: [['bilibili', 'kuaishou'], ['bilibili']], auto: [], manual: ['bilibili'] })
  assert.deepEqual(result.list.map((p) => p.id), ['bilibili', 'kuaishou'])
  assert.equal(result.list.find((p) => p.id === 'kuaishou').name, '快手')
})
