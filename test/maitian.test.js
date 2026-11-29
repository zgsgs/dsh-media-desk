import assert from 'node:assert/strict'
import test from 'node:test'
import { parseBridgeOutput } from '../src/maitian.js'

test('桥接输出：多行缩进 JSON 必须整体解析，不能只取最后一行', () => {
  const stdout = '准备发布包\n{\n  "ok": false,\n  "blocking": [],\n  "errors": [\n    "视频号：标题超限"\n  ]\n}\n'
  const data = parseBridgeOutput(stdout)
  assert.equal(data.ok, false)
  assert.deepEqual(data.blocking, [])
  assert.equal(data.errors[0], '视频号：标题超限')
})

test('桥接输出：单行 JSON 与日志前缀都兼容', () => {
  const data = parseBridgeOutput('log line\n{"list":[{"id":"bilibili"}]}\n')
  assert.equal(data.list[0].id, 'bilibili')
})

test('桥接输出：没有 JSON 时给出可读错误', () => {
  assert.throws(() => parseBridgeOutput('boom'), /不是 JSON/)
})
