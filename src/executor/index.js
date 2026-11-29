// 执行器入口：登录、自动填表。P0 只接 B站，只填不提交。
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createJob, findJob, readJobs, updateJob } from './queue.js'
import { openBrowser } from './driver.js'
import * as bilibili from './adapters/bilibili.js'
import { readLedger, setTask } from './ledger.js'

const ADAPTERS = { bilibili }
const BRIDGE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../tools/maitian-bridge.mjs')

function runBridge(args, timeout = 120000) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [BRIDGE, ...args], { timeout, maxBuffer: 10_000_000 }, (error, stdout) => {
      if (error) reject(new Error(String(stdout || error.message).trim().split('\n').slice(-3).join(' ')))
      else resolve(String(stdout || ''))
    })
  })
}

/** 打开平台让用户登录；窗口保持开着，登录态存在固定 profile。 */
export async function openLogin(platform) {
  const adapter = ADAPTERS[platform]
  if (!adapter) throw Object.assign(new Error(`暂不支持 ${platform}`), { code: 'unsupported' })
  const ctx = await openBrowser(platform)
  const page = ctx.pages().slice(-1)[0] || await ctx.newPage()
  await page.goto(adapter.meta.loginUrl, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {})
  return { ok: true, platform, url: page.url() }
}

/**
 * 启动自动填表（异步）：立刻返回 job，进度用 job 查询。
 * 只上传与填写，停在发布按钮前；是否点发布由人决定。
 */
export function startFill(itemId, platform = 'bilibili') {
  const adapter = ADAPTERS[platform]
  if (!adapter) throw Object.assign(new Error(`暂不支持 ${platform}`), { code: 'unsupported' })
  const job = createJob({ itemId, platform, step: 'queued', detail: '已排队' })
  ;(async () => {
    try {
      updateJob(job.id, { step: 'opening', detail: '打开浏览器' })
      let entry = readLedger()[itemId]
      if (!entry?.dir) {
        // 还没有发布包：就地生成，避免用户被卡在「先排进发布台」的死路。
        updateJob(job.id, { step: 'packing', detail: '正在生成发布包', logLine: '没有发布包，先自动生成' })
        await runBridge(['push', itemId, platform])
        entry = readLedger()[itemId]
        if (!entry?.dir) throw Object.assign(new Error('发布包生成后仍找不到，先点「排进发布台」'), { code: 'no_package' })
        updateJob(job.id, { step: 'opening', detail: '打开浏览器', logLine: '发布包已生成' })
      }
      const manifest = JSON.parse(fs.readFileSync(path.join(entry.dir, 'publish.json'), 'utf8'))
      const media = path.join(entry.dir, '成片.mp4')
      if (!fs.existsSync(media)) throw Object.assign(new Error('发布包里没有成片'), { code: 'no_media' })
      const pkg = {
        media,
        title: manifest.title || manifest.platforms?.[platform]?.title || '',
        body: manifest.platforms?.[platform]?.body || '',
        tags: manifest.platforms?.[platform]?.tags || [],
      }
      setTask(itemId, platform, { state: 'filling', detail: '正在自动填表' })
      const ctx = await openBrowser(platform)
      const screenshotPath = path.join(entry.dir, `自动填表-${platform}.png`)
      const result = await adapter.fill(ctx, pkg, {
        screenshotPath,
        onStep: (detail) => updateJob(job.id, { step: 'filling', detail, logLine: detail }),
      })
      const detail = result.draftSaved ? '已存入草稿箱，去稿件管理打开草稿发布' : '已填好，去浏览器点发布'
      updateJob(job.id, { step: 'awaiting_confirm', detail, result: { screenshot: result.screenshot, warnings: result.warnings, url: result.url, draftSaved: Boolean(result.draftSaved) }, logLine: result.draftSaved ? '已填入并存草稿' : `已填好：${result.warnings.join('；') || '无警告'}` })
      setTask(itemId, platform, { state: 'awaiting_confirm', detail: `${detail}，发完回来标记` })
    } catch (error) {
      const message = String(error.message || error)
      updateJob(job.id, { step: 'failed', detail: message, error: error.code || 'error', logLine: `失败：${message}` })
      try { setTask(itemId, platform, { state: 'failed', detail: message }) } catch {}
    }
  })()
  return job
}

export function getJob(id) {
  return findJob(id)
}

export function listJobs() {
  return readJobs().jobs
}
