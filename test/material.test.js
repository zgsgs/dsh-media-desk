// 体检输出解析：把麦田 make-publish 的 ⚠️/❌/✅ 行变成结构化结果。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseCheckOutput } from '../src/material.js'

test('parseCheckOutput：区分错误与警告，通过时不带错误', () => {
  const out = [
    '已写入 /tmp/x/publish.json',
    '平台：bilibili、xhs、douyin；封面：3x4 / 4x3；定时：无',
    '⚠️  Instagram：成片 1.2GB，超过网页上传 1GB 上限',
    '❌ 小红书：title 22 字，超过上限 20',
    '❌ 视频号：shortTitle 22 字，超过上限 16',
    '校验未通过：2 个问题',
  ].join('\n')
  const parsed = parseCheckOutput(out)
  assert.equal(parsed.errors.length, 2)
  assert.equal(parsed.warnings.length, 1)
  assert.equal(parsed.passed, false)
  assert.ok(parsed.errors[0].startsWith('小红书'))
})

test('parseCheckOutput：✅ 校验通过 才算通过，空输出不算', () => {
  assert.equal(parseCheckOutput('✅ 校验通过').passed, true)
  assert.equal(parseCheckOutput('').passed, false)
  assert.equal(parseCheckOutput('已写入 publish.json').passed, false)
})
