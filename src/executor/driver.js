// 浏览器底座：可见 Chrome + 固定用户目录，一次登录，后续复用登录态。
// 只用 Playwright 的公开 API，不依赖任何平台的脚本或选择器包。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const contexts = new Map()

export function profileDir(platform) {
  return path.join(os.homedir(), '.dsh', 'media-desk', 'browser', platform)
}

export function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ].filter(Boolean)
  return candidates.find((p) => fs.existsSync(p)) || null
}

/** 打开（或复用）某个平台的可见浏览器。用户在里面登录，窗口保持开着。 */
export async function openBrowser(platform, { headless = false } = {}) {
  const existing = contexts.get(platform)
  if (existing) return existing
  const executablePath = chromePath()
  if (!executablePath) throw Object.assign(new Error('没找到 Chrome，可设置 CHROME_PATH 指过去'), { code: 'no_chrome' })
  const dir = profileDir(platform)
  fs.mkdirSync(dir, { recursive: true })
  const ctx = await chromium.launchPersistentContext(dir, {
    executablePath,
    headless,
    viewport: { width: 1440, height: 900 },
    args: ['--no-first-run', '--no-default-browser-check', '--disable-blink-features=AutomationControlled'],
    // macOS 上 Playwright 默认塞的 --no-sandbox 会让 Chrome 顶部弹「不受支持的标记」，
    // 这里去掉；Linux 容器里仍保留，避免起不来。
    ignoreDefaultArgs: process.platform === 'darwin' ? ['--no-sandbox'] : [],
  })
  contexts.set(platform, ctx)
  ctx.on('close', () => contexts.delete(platform))
  return ctx
}

export async function closeBrowser(platform) {
  const ctx = contexts.get(platform)
  if (ctx) await ctx.close().catch(() => {})
  contexts.delete(platform)
}

export async function closeAll() {
  for (const platform of [...contexts.keys()]) await closeBrowser(platform)
}

export async function shot(page, target) {
  fs.mkdirSync(path.dirname(target), { recursive: true })
  await page.screenshot({ path: target, fullPage: true }).catch(() => {})
  return target
}

/** 页面上一组候选选择器，取第一个可见的。页面改版只改 JSON 里的候选。 */
export async function pick(page, candidates) {
  for (const selector of candidates || []) {
    const locator = page.locator(selector).first()
    const count = await locator.count().catch(() => 0)
    if (count && await locator.isVisible().catch(() => false)) return locator
  }
  return null
}
