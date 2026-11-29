// 执行器 P0：队列可持久化、状态可查；适配器只填表不提交。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createJob, findJob, readJobs, updateJob } from '../src/executor/queue.js'

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'md-exec-')), 'jobs.json')

test('队列：创建、更新、按 id 查回，重启后还在', () => {
  const file = tmpFile()
  const job = createJob({ itemId: 'seed_3', platform: 'bilibili', detail: '已排队' }, file)
  assert.match(job.id, /^ex_/)
  const updated = updateJob(job.id, { step: 'filling', detail: '上传中', logLine: '选择成片' }, file)
  assert.equal(updated.step, 'filling')
  assert.equal(updated.log.at(-1), '选择成片')
  assert.equal(findJob(job.id, file).detail, '上传中')
  assert.equal(readJobs(file).jobs.length, 1)
})

test('队列：最多保留 50 条，新的在前', () => {
  const file = tmpFile()
  for (let i = 0; i < 55; i += 1) createJob({ itemId: `seed_${i}`, platform: 'bilibili' }, file)
  const jobs = readJobs(file).jobs
  assert.equal(jobs.length, 50)
  assert.equal(jobs[0].itemId, 'seed_54')
})

test('B站选择器清单：关键字段齐全，页面改版只改配置', () => {
  const rules = JSON.parse(fs.readFileSync(new URL('../src/executor/selectors/bilibili.json', import.meta.url), 'utf8'))
  for (const key of ['uploadUrl', 'fileInput', 'title', 'desc', 'tags', 'loginHosts']) assert.ok(rules[key], key)
  assert.ok(rules.fileInput.length >= 2)
})

test('适配器边界：有上传与字段填充，没有提交动作', () => {
  const src = fs.readFileSync(new URL('../src/executor/adapters/bilibili.js', import.meta.url), 'utf8')
  assert.ok(src.includes('setInputFiles'))
  assert.ok(src.includes('getByPlaceholder'))
  assert.equal(/getByText\(['"]发布['"]\)\s*\.click/.test(src), false)
  assert.equal(/locator\([^\n]*发布[^\n]*\)\s*\.click/.test(src), false)
})
