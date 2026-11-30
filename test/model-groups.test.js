import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  collectRows, commonRows, humanizeModel, matchesQuery, providerLabel, rowsForView, shortSource, versionLabel,
} from '../client/model-groups.js'

const providers = [
  {
    provider: 'ark', name: '火山方舟（AI Hub）', models: [
      { id: 'doubao-seed-2-1-pro-260628', name: 'doubao-seed-2-1-pro' },
      { id: 'doubao-seed-2-1-pro-260915', name: 'doubao-seed-2-1-pro' },
      { id: 'deepseek-v4-1-flash-260910', name: 'deepseek-v4-1-flash' },
      { id: 'deepseek-v4-1-flash-261017', name: 'deepseek-v4-1-flash' },
    ],
  },
  { provider: 'deepseek-account', name: 'DeepSeek Account', models: [
    { id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash' },
    { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
  ] },
  { provider: 'ollama', name: 'Ollama 本地（AI Hub）', models: [
    { id: 'qwen3:8b', name: 'qwen3:8b' },
  ] },
  { provider: 'vision', name: 'DeepSeek (modlens vision)', models: [
    { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro (modlens vision)' },
  ] },
]

test('模型名变成人能读的写法', () => {
  assert.equal(humanizeModel('doubao-seed-2-1-pro'), 'Doubao 2.1 Pro')
  assert.equal(humanizeModel('deepseek-v4-1-flash'), 'DeepSeek V4.1 Flash')
  assert.equal(humanizeModel('kimi-k3-1-pro'), 'Kimi K3.1 Pro')
  assert.equal(humanizeModel('glm-5-3-flash'), 'GLM 5.3 Flash')
  assert.equal(humanizeModel('DeepSeek-v4-flash-ga'), 'DeepSeek V4 Flash GA')
  assert.equal(humanizeModel('DeepSeek-V4-Pro (modlens vision)'), 'DeepSeek V4 Pro')
})

test('视觉来源保留接入通道，账号视觉不再被吞成账号', () => {
  assert.equal(providerLabel('DeepSeek Account (modlens vision)'), '账号 视觉')
  assert.equal(shortSource(providerLabel('DeepSeek Account (modlens vision)')), '账号视觉')
  assert.equal(providerLabel('DeepSeek (modlens vision)'), 'DeepSeek 官方 视觉')
  assert.equal(providerLabel('火山方舟（AI Hub） (modlens vision)'), '方舟 AI Hub 视觉')
  assert.equal(providerLabel('DeepSeek（AI Hub） (modlens vision)'), 'DeepSeek AI Hub 视觉')
})

test('版本从 id 末尾的 YYMMDD 提取', () => {
  assert.equal(versionLabel('doubao-seed-2-1-pro-260915'), '2026.09')
  assert.equal(versionLabel('deepseek-flash'), '')
})

test('同名版本折叠成一个模型，新的版本排在前面', () => {
  const rows = collectRows(providers)
  const doubao = rows.find(row => row.name === 'Doubao 2.1 Pro')
  assert.equal(doubao.providers.length, 1)
  assert.deepEqual(doubao.providers[0].models.map(model => model.version), ['2026.09', '2026.06'])
  assert.equal(doubao.primary.model, 'doubao-seed-2-1-pro-260915')
  assert.equal(doubao.hasVersions, true)
})

test('同名模型来自多个通道时合成一行，来源可见', () => {
  const rows = collectRows(providers)
  const flash = rows.find(row => row.name === 'DeepSeek V4.1 Flash')
  assert.deepEqual(flash.sourceLabels, ['方舟', '账号'])
  assert.equal(flash.primary.provider, 'ark')
  assert.equal(flash.providers.length, 2)
})

test('常用每类只留一个代表，视觉模型不混进文字组', () => {
  const rows = collectRows(providers)
  const common = commonRows(rows)
  assert.equal(new Set(common.map(row => row.family)).size, common.length)
  assert.equal(common.some(row => row.family === 'vision'), false)
  assert.equal(rowsForView(rows, 'vision').length, 1)
  assert.equal(rowsForView(rows, 'deepseek').length, 2)
  assert.equal(rowsForView(rows, 'other').length, 0)
})

test('搜索能命中模型名和来源', () => {
  const rows = collectRows(providers)
  assert.equal(matchesQuery(rows[0], 'doubao'), true)
  assert.equal(matchesQuery(rows[0], '方舟'), true)
  assert.equal(matchesQuery(rows[0], '不存在'), false)
})
