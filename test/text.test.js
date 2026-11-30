import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { callModel, setTextConfig } from '../src/ai.js'
import { publicSettings, Settings, textReady } from '../src/settings.js'

const ARK = 'https://ark.cn-beijing.volces.com/api/v3'

test('文本走方舟：复用生图 Key，公开设置不泄露密钥', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'media-desk-text-'))
  try {
    const settings = new Settings(dir)
    const saved = await settings.update({
      image: { protocol: 'ark', baseUrl: ARK, model: 'doubao-seedream-5-5-261028', apiKey: 'ark-secret-9876' },
      text: { source: 'http', protocol: 'ark', baseUrl: `${ARK}/chat/completions`, model: 'doubao-seed-2-1-pro-260915' },
    })
    assert.equal(saved.text.baseUrl, ARK)
    assert.equal(textReady(saved), true)
    const open = publicSettings(saved)
    assert.equal(open.text.hasKey, true)
    assert.equal(open.text.keyHint, '9876')
    assert.equal(open.text.ready, true)
    assert.ok(!JSON.stringify(open).includes('ark-secret-9876'))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('文本模型可切回跟随 DSH', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'media-desk-text-'))
  try {
    const settings = new Settings(dir)
    await settings.update({ text: { source: 'http', model: 'doubao-seed-2-1-turbo-260628' } })
    assert.equal((await settings.read()).text.source, 'http')
    await settings.update({ text: { source: 'dsh' } })
    assert.equal((await settings.read()).text.source, 'dsh')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('方舟文本：流式返回正文，请求带 system/user 和 max_tokens', async () => {
  setTextConfig({ text: { source: 'http', protocol: 'ark', baseUrl: ARK, model: 'doubao-seed-2-1-pro-260915' }, image: { protocol: 'ark', apiKey: 'ark-test-key' } })
  const calls = []
  const oldFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    calls.push([String(url), init])
    const chunks = [
      'data: {"choices":[{"delta":{"content":"你"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"好"}}]}\n\n',
      'data: [DONE]\n\n',
    ]
    return new Response(new ReadableStream({
      start(controller) {
        const encoder = new TextEncoder()
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
        controller.close()
      },
    }), { status: 200, headers: { 'content-type': 'text/event-stream' } })
  }
  try {
    const deltas = []
    const out = await callModel({ get: () => null }, { system: '系统', user: '用户', maxTokens: 120, onText: d => deltas.push(d) })
    assert.equal(out.text, '你好')
    assert.equal(out.model, 'doubao-seed-2-1-pro-260915')
    assert.deepEqual(deltas, ['你', '好'])
    assert.equal(calls[0][0], `${ARK}/chat/completions`)
    assert.equal(calls[0][1].headers.authorization, 'Bearer ark-test-key')
    const body = JSON.parse(calls[0][1].body)
    assert.equal(body.stream, true)
    assert.equal(body.max_tokens, 120)
    assert.deepEqual(body.messages.map(m => m.role), ['system', 'user'])
  } finally {
    globalThis.fetch = oldFetch
    setTextConfig({ text: { source: 'dsh' } })
  }
})
