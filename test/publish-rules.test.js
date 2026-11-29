// 发布契约：本地规则能独立判定，不依赖外部项目。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { checkItem, materialMd, publishManifest } from '../src/publish-rules.js'

const item = { title: '夜班巴士上写完的第一个产品', body: '城市光斑做背景，第一人称讲述。', tags: ['故事', '独立开发'] }
const files = { media: '/tmp/a.mp4', poster: '/tmp/a.jpg' }

test('checkItem：全绿时通过，标题超限按平台给出错误', () => {
  const ok = checkItem(item, ['bilibili', 'youtube'], ['4x3', '16x9'], files)
  assert.equal(ok.ok, true)
  const long = checkItem({ ...item, title: '这是一个明显超过二十个字的小红书标题用来测试长度检查' }, ['xhs'], ['3x4'], files)
  assert.equal(long.ok, false)
  assert.ok(long.errors.some((e) => e.includes('小红书')))
})

test('checkItem：缺成片、缺封面、正文为空都要拦', () => {
  const missing = checkItem({ ...item, body: '' }, ['bilibili'], ['4x3'], { media: null, poster: null })
  assert.equal(missing.ok, false)
  assert.ok(missing.errors.includes('正文为空'))
  assert.ok(missing.errors.includes('成片文件不存在'))
  assert.ok(missing.errors.some((e) => e.includes('封面')))
})

test('materialMd / publishManifest：一次生成全平台，清单字段自洽', () => {
  const md = materialMd(item, ['bilibili', 'xhs', 'channels'])
  assert.ok(md.includes('## B站（标题上限 80 字）'))
  assert.ok(md.includes('## 小红书（标题上限 20 字）'))
  assert.ok(md.includes('#故事 #独立开发'))
  const manifest = publishManifest(item, 'ep-1', ['bilibili', 'xhs'], ['4x3', '3x4'])
  assert.equal(manifest.version, 1)
  assert.equal(manifest.episodeId, 'ep-1')
  assert.deepEqual(Object.keys(manifest.platforms), ['bilibili', 'xhs'])
  assert.deepEqual(Object.keys(manifest.covers), ['4x3', '3x4'])
})

test('独立性：桥接与规则里不能出现麦田源码路径或调用', () => {
  const bridge = readFileSync(new URL('../tools/maitian-bridge.mjs', import.meta.url), 'utf8')
  const rules = readFileSync(new URL('../src/publish-rules.js', import.meta.url), 'utf8')
  for (const text of [bridge, rules]) {
    assert.equal(/mdldm-maitian|make-publish|hub\.mjs|node:sqlite/.test(text), false)
  }
})
