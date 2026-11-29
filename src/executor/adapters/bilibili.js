// B站适配器：只填表，不点发布。选择器来自本地 selectors/bilibili.json。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'url'
import { focusPage, pick, shot } from '../driver.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const RULES = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'selectors', 'bilibili.json'), 'utf8'))

const err = (code, message) => Object.assign(new Error(message), { code })

export const meta = { id: 'bilibili', name: 'B站', loginUrl: RULES.uploadUrl, uploadUrl: RULES.uploadUrl }

async function isLoginWall(page) {
  try {
    const url = new URL(page.url())
    if (RULES.loginHosts.some((host) => url.hostname.includes(host))) return true
  } catch {}
  // 有时 URL 还停在投稿页，内容却是登录框：再按可见的登录控件兜底。
  for (const selector of RULES.loginWall || []) {
    if (await page.locator(selector).first().isVisible().catch(() => false)) return true
  }
  return false
}

async function waitUpload(page, onStep) {
  onStep?.('等待视频上传')
  const deadline = Date.now() + 8 * 60 * 1000
  while (Date.now() < deadline) {
    for (const sel of RULES.uploadDone) {
      if (await page.locator(sel).first().isVisible().catch(() => false)) return true
    }
    await page.waitForTimeout(2000)
  }
  return false
}

/** 打开投稿页，登录后停留，供用户扫码。复用同站点页面，不额外留空白标签。 */
export async function openLogin(ctx) {
  const page = await focusPage(ctx, 'bilibili.com')
  await page.goto(meta.loginUrl, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForTimeout(1200)
  return { page, url: page.url() }
}

/**
 * 填表：上传成片 → 标题 → 简介 → 话题，最后停在「发布」按钮前。
 * 返回 { ok, screenshot, url, warnings }；失败抛带 code 的错误。
 */
export async function fill(ctx, pkg, { screenshotPath, onStep } = {}) {
  // 复用 B站页面；没有才新开。成功后页面必须留着，用户要在这里核对并点发布。
  const page = await focusPage(ctx, 'bilibili.com')
  try {
    onStep?.('打开 B 站投稿页')
    await page.goto(meta.loginUrl, { waitUntil: 'domcontentloaded', timeout: 60000 })
    // 上传组件是异步挂载的；太早点上传，input 还没绑定 onChange，文件会被静默丢掉。
    await page.waitForSelector('input[type=file]', { state: 'attached', timeout: 15000 }).catch(() => {})
    await page.waitForTimeout(4000)
    if (await isLoginWall(page)) {
      await shot(page, screenshotPath)
      throw err('not_logged_in', 'B站还没登录：先点「打开 B站」扫码，再回来自动填表')
    }

    onStep?.('选择成片')
    // B站真正的上传 input 是隐藏的，可见的那个反而不会触发上传，所以不能按「可见」挑。
    const inputs = page.locator('input[type=file]')
    let chosen = null
    for (let i = 0; i < await inputs.count().catch(() => 0); i++) {
      const accept = await inputs.nth(i).getAttribute('accept').catch(() => null)
      if (!accept || !/mp4|video|mov/i.test(accept)) continue
      chosen = inputs.nth(i)
      break
    }
    if (!chosen) throw err('selector_missing', '找不到视频上传入口，B站投稿页可能改版了（已截图）')
    await chosen.setInputFiles(pkg.media)

    const uploaded = await waitUpload(page, onStep)
    onStep?.('填写标题、简介、话题')

    const warnings = []
    const titleBox = await pick(page, RULES.title) || page.getByPlaceholder(/标题/).first()
    if (await titleBox.count().catch(() => 0)) await titleBox.fill(pkg.title.slice(0, 80))
    else warnings.push('没找到标题输入框，请人工补标题')

    const descBox = await pick(page, RULES.desc) || page.getByPlaceholder(/简介/).first()
    if (await descBox.count().catch(() => 0)) {
      await descBox.click().catch(() => {})
      await descBox.fill(pkg.body).catch(async () => { await descBox.type(pkg.body, { delay: 20 }) })
    } else warnings.push('没找到简介输入框，请人工补简介')

    const tagBox = await pick(page, RULES.tags)
    if (tagBox) {
      for (const tag of (pkg.tags || []).slice(0, 12)) {
        await tagBox.fill(tag).catch(() => {})
        await tagBox.press('Enter').catch(() => {})
        await page.waitForTimeout(600)
      }
    } else warnings.push('没找到话题输入框，请人工补话题')

    // 点「存草稿」而不是「立即投稿」：让内容落到后台草稿箱，用户之后自己打开草稿发布。
    let draftSaved = false
    const draftBox = await pick(page, RULES.saveDraft)
    if (draftBox) {
      await draftBox.click().catch(() => {})
      await page.waitForTimeout(2500)
      draftSaved = true
    } else {
      warnings.push('没找到「存草稿」按钮，内容只在当前页面，关掉浏览器就会丢')
    }
    await shot(page, screenshotPath)
    if (!uploaded) warnings.push('没看到「上传完成」，视频可能还在传，请看一眼截图')
    return { ok: true, screenshot: screenshotPath, url: page.url(), warnings, title: pkg.title, draftSaved }
  } catch (error) {
    // 失败也把页面留着：登录墙要让用户直接扫码，选择器缺失要让人看现场。
    await shot(page, screenshotPath).catch(() => {})
    throw error
  }
}
