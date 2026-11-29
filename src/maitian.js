// 麦田桥：只读状态、发起分发、回采数据。
// 麦田是独立进程（CLI + 专用 Chrome + 插件），这里只 spawn，不 import 它的源码，
// 这样上游发版时我们只 rebase 工具脚本，不动工作台。
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { listPlatforms, defaultPlatform } from './platforms.js'

const run = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const BRIDGE = join(HERE, '..', 'tools', 'maitian-bridge.mjs')

export function maitianDir() {
  return process.env.MAITIAN_DIR || join(homedir(), 'Documents/AI/mdldm-maitian')
}

const TAIL = (stdout) => {
  const text = String(stdout || '').trim().split('\n').filter(Boolean)
  const last = text[text.length - 1] || '{}'
  const start = last.indexOf('{')
  return JSON.parse(start >= 0 ? last.slice(start) : last)
}

let cache = { at: 0, data: null }
let platformCache = { at: 0, data: null }
const JOBS = new Map()

/** 所有已分发素材的执行状态（读麦田 hub.db，只读）。 */
export async function maitianStatus() {
  if (cache.data && Date.now() - cache.at < 3000) return cache.data
  try {
    const { stdout } = await run(process.execPath, [BRIDGE, 'status'], { cwd: maitianDir(), timeout: 20000 })
    cache = { at: Date.now(), data: { ok: true, map: TAIL(stdout) } }
  } catch (error) {
    cache = { at: Date.now(), data: { ok: false, error: String(error.message || error).split('\n')[0] } }
  }
  return cache.data
}

/** 麦田配置里的平台清单：谁要人点、哪些自动发。读不到时退回内置默认。 */
export async function maitianPlatforms() {
  if (platformCache.data && Date.now() - platformCache.at < 30000) return platformCache.data
  try {
    const { stdout } = await run(process.execPath, [BRIDGE, 'platforms'], { cwd: maitianDir(), timeout: 20000 })
    platformCache = { at: Date.now(), data: { ok: true, ...TAIL(stdout) } }
  } catch (error) {
    const fallback = listPlatforms(null)
    platformCache = { at: Date.now(), data: { ok: false, ...fallback, error: String(error.message || error).split('\n')[0] } }
  }
  return platformCache.data
}

/** 素材体检：在临时目录按发布契约生成一遍并校验，返回平台清单与问题。 */
export async function maitianCheck(itemId) {
  const { stdout } = await run(process.execPath, [BRIDGE, 'check', itemId], { cwd: maitianDir(), timeout: 120000, maxBuffer: 10_000_000 })
  return TAIL(stdout)
}

export function maitianJob(id) {
  return JOBS.get(id) ?? null
}

/** 排进麦田：生成工程目录 → 驱动指定平台填表（人到「待你点发布」这一步）。 */
export function maitianDispatch(itemId, platformArg) {
  const platform = String(platformArg || '')
  const id = `mj_${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`
  const job = { id, itemId, platform: platform || defaultPlatform(listPlatforms(null).list), state: 'running', step: '体检发布素材', log: [], check: null, startedAt: new Date().toISOString() }
  JOBS.set(id, job)
  ;(async () => {
    try {
      const checked = TAIL((await run(process.execPath, [BRIDGE, 'check', itemId], { cwd: maitianDir(), timeout: 120000, maxBuffer: 10_000_000 })).stdout)
      job.check = checked
      if (!checked.ok) {
        job.state = 'failed'
        job.step = '素材没过体检，先补内容'
        job.log.push(...(checked.errors || []).slice(0, 4))
        return
      }
      const args = [BRIDGE, 'push', itemId]
      if (platform) args.push(platform)
      const pushed = TAIL((await run(process.execPath, args, { cwd: maitianDir(), timeout: 180000 })).stdout)
      job.dir = pushed.dir
      job.platform = pushed.platform || job.platform
      job.step = '打开投稿页并填写'
      job.log.push(`工程目录：${pushed.dir}`)
      const { stdout } = await run(process.execPath, [join(maitianDir(), 'src/hub.mjs'), 'run', pushed.dir, '--only', job.platform], { cwd: maitianDir(), timeout: 600000, maxBuffer: 20_000_000 })
      job.log.push(...String(stdout).split('\n').filter((line) => line.includes('[飞书]')))
      job.state = 'done'
      job.step = '已到「待你点发布」'
    } catch (error) {
      job.state = 'failed'
      job.step = '失败'
      job.log.push(String(error.message || error).split('\n').slice(-3).join(' '))
    } finally {
      cache.at = 0
    }
  })()
  // 只保留最近 20 个任务
  if (JOBS.size > 20) JOBS.delete(JOBS.keys().next().value)
  return job
}

/** 回采：把麦田的链接与指标写回 state.json，返回刷新后的状态。 */
export async function maitianPull(itemId) {
  const { stdout } = await run(process.execPath, [BRIDGE, 'pull', itemId], { cwd: maitianDir(), timeout: 60000 })
  cache.at = 0
  return TAIL(stdout)
}
