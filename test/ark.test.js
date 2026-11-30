import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { generateImage } from '../src/images.js'
import { Settings } from '../src/settings.js'

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
const KEY = 'ark-secret-9876'
const ARK = {
  protocol: 'ark',
  baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
  model: 'doubao-seedream-5-5-261028',
  apiKey: KEY,
  size: '1536x1024',
  quality: 'high',
  extra: '{"watermark":false}',
}

test('火山方舟：走 /api/v3/images/generations，不带 n/quality，保留方舟参数', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push([String(url), init])
    return new Response(JSON.stringify({ data: [{ b64_json: PNG.toString('base64') }] }), { status: 200 })
  }
  const result = await generateImage(ARK, '一只纸船', { fetchImpl })
  assert.equal(result.ext, '.png')
  assert.equal(calls[0][0], 'https://ark.cn-beijing.volces.com/api/v3/images/generations')
  assert.equal(calls[0][1].headers.authorization, `Bearer ${KEY}`)
  const body = JSON.parse(calls[0][1].body)
  assert.equal(body.model, 'doubao-seedream-5-5-261028')
  assert.equal(body.prompt, '一只纸船')
  assert.equal(body.size, '1536x1024')
  assert.equal(body.watermark, false)
  assert.equal('n' in body, false)
  assert.equal('quality' in body, false)
})

test('火山方舟：402/403 给出可读错误，且不泄露密钥', async () => {
  const denied = async () => new Response(JSON.stringify({ error: { message: `no permission ${KEY}` } }), { status: 403 })
  await assert.rejects(generateImage(ARK, 'p', { fetchImpl: denied }), err => /密钥无效|权限/.test(err.message) && !err.message.includes(KEY))
})

test('火山方舟：模型未开通/端点关闭/用量上限给控制台可执行的提示', async () => {
  const cases = [
    [404, { error: { code: 'InvalidEndpointOrModel.NotFound', message: 'The model or endpoint does not exist' } }, /没有开通权限/],
    [400, { error: { code: 'InvalidEndpoint.ClosedEndpoint', message: 'The endpoint is closed' } }, /开通管理/],
    [429, { error: { code: 'SetLimitExceeded', message: 'Usage limit reached' } }, /调高上限/],
  ]
  for (const [status, body, expected] of cases) {
    const fetchImpl = async () => new Response(JSON.stringify(body), { status })
    await assert.rejects(generateImage(ARK, 'p', { fetchImpl }), err => expected.test(err.message) && err.status === status)
  }
})

test('设置接受 ark 协议并归一化完整端点', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'media-desk-ark-'))
  try {
    const settings = new Settings(dir)
    const saved = await settings.update({ image: { ...ARK, baseUrl: 'https://ark.cn-beijing.volces.com/api/v3/images/generations/' } })
    assert.equal(saved.image.protocol, 'ark')
    assert.equal(saved.image.baseUrl, 'https://ark.cn-beijing.volces.com/api/v3')
    assert.equal(saved.image.model, 'doubao-seedream-5-5-261028')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
