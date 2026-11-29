// 发布台：生成发布包、登记状态、回采对账。全部由本地桥完成，不依赖外部项目。
// 路由名沿用 maitian/* 作为历史兼容，实现已与麦田解耦。
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const BRIDGE = join(HERE, '..', 'tools', 'maitian-bridge.mjs')

export function maitianDir() {
  return process.env.PUBLISH_ROOT || join(homedir(), '.dsh', 'media-desk', 'publish')
}

export function parseBridgeOutput(stdout) {
  // 桥接可能先打日志、再输出单行或多行 JSON；必须取完整 JSON 段，不能只看最后一行。
  const text = String(stdout || '').trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end < start) throw new Error(`桥接返回不是 JSON：${text.slice(0, 160)}`)
  return JSON.parse(text.slice(start, end + 1))
}
const TAIL = parseBridgeOutput

let cache = { at: 0, data: null }
let platformCache = { at: 0, data: null }
const JOBS = new Map()

/** 所有已排内容的发布状态（读本地账本）。 */
export async function maitianStatus() {
  if (cache.data && Date.now() - cache.at < 3000) return cache.data
  try {
    const { stdout } = await run(process.execPath, [BRIDGE, 'status'], { timeout: 20000 })
    cache = { at: Date.now(), data: { ok: true, map: TAIL(stdout) } }
  } catch (error) {
    cache = { at: Date.now(), data: { ok: false, error: String(error.message || error).split('\n')[0] } }
  }
  return cache.data
}

/** 平台清单：内置注册表，不读外部配置。 */
export async function maitianPlatforms() {
  if (platformCache.data && Date.now() - platformCache.at < 30000) return platformCache.data
  try {
    const { stdout } = await run(process.execPath, [BRIDGE, 'platforms'], { timeout: 20000 })
    platformCache = { at: Date.now(), data: { ok: true, ...TAIL(stdout) } }
  } catch (error) {
    platformCache = { at: Date.now(), data: { ok: false, error: String(error.message || error).split('\n')[0] } }
  }
  return platformCache.data
}

/** 素材体检：本地契约，不调用外部脚本。 */
export async function maitianCheck(itemId) {
  const { stdout } = await run(process.execPath, [BRIDGE, 'check', itemId], { timeout: 60000, maxBuffer: 10_000_000 })
  return TAIL(stdout)
}

export function maitianJob(id) {
  return JOBS.get(id) ?? null
}

/** 排进发布台：体检 → 生成发布包 → 登记「待你发」，不再驱动任何浏览器。 */
export function maitianDispatch(itemId, platformArg) {
  const platform = String(platformArg || '')
  const id = `mj_${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`
  const job = { id, itemId, platform: platform || 'bilibili', state: 'running', step: '体检发布素材', log: [], check: null, startedAt: new Date().toISOString() }
  JOBS.set(id, job)
  ;(async () => {
    try {
      const checked = TAIL((await run(process.execPath, [BRIDGE, 'check', itemId], { timeout: 60000, maxBuffer: 10_000_000 })).stdout)
      job.check = checked
      if ((checked.blocking || []).length) {
        job.state = 'failed'
        job.step = '素材缺少必要文件，先补齐'
        job.log.push(...checked.blocking.slice(0, 4))
        return
      }
      const notes = [...(checked.errors || []), ...(checked.warnings || [])].slice(0, 4)
      if (notes.length) job.log.push(...notes.map((x) => `注意：${x}`))
      const args = [BRIDGE, 'push', itemId]
      if (platform) args.push(platform)
      const pushed = TAIL((await run(process.execPath, args, { timeout: 120000 })).stdout)
      job.dir = pushed.dir
      job.platform = pushed.platform || job.platform
      job.state = 'done'
      job.step = '发布包已生成，等你手动发'
      job.log.push(`发布包：${pushed.dir}`)
    } catch (error) {
      job.state = 'failed'
      job.step = '失败'
      job.log.push(String(error.message || error).split('\n').slice(-3).join(' '))
    } finally {
      cache.at = 0
    }
  })()
  if (JOBS.size > 20) JOBS.delete(JOBS.keys().next().value)
  return job
}

/** 人工发完后标记：回填链接与发布时间。 */
export async function maitianMark(itemId, platform, url) {
  if (!itemId || !platform) throw new Error('缺少素材或平台')
  const { stdout } = await run(process.execPath, [BRIDGE, 'mark', itemId, platform, url || ''], { timeout: 20000 })
  cache.at = 0
  return TAIL(stdout)
}

/** 回采：读本地账本，写回 state.json，并按计划时间对账。 */
export async function maitianPull(itemId) {
  const { stdout } = await run(process.execPath, [BRIDGE, 'pull', itemId], { timeout: 20000 })
  cache.at = 0
  return TAIL(stdout)
}
