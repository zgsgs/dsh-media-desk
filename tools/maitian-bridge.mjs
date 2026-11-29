#!/usr/bin/env node
// 发布桥：工作台自己的发布包与状态账本，不 import、不 spawn、不读麦田的任何代码或数据库。
//   check <itemId>              按本地契约体检，返回平台清单与问题
//   push <itemId> [platform]    生成发布包（成片、三比例封面、发布素材.md、publish.json），登记为「待你发」
//   mark <itemId> <platform> [url]  人工发完后标记，回填链接与发布时间
//   pull <itemId>               读本地账本，对账并算 1/3/7 复盘进度
//   status                      所有已排内容的发布状态
//   platforms                   内置平台清单（分组与封面比例）
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { COVER_FILE, coverRatios, defaultPlatforms, materialMd, publishManifest, checkItem, platformName } from '../src/publish-rules.js'
import { reconcile } from '../src/tracking.js'
import { reviewPlan } from '../src/schedules.js'

const HOME = os.homedir()
const DESK = path.join(HOME, '.dsh/media-desk/state.json')
const ASSETS = path.join(HOME, '.dsh/profiles/desktop/node_modules/dsh-media-desk/assets')
const ROOT = process.env.PUBLISH_ROOT || path.join(HOME, '.dsh/media-desk/publish')
const LEDGER = path.join(HOME, '.dsh/media-desk/publish-ledger.json')
const PLATFORMS = defaultPlatforms(null)
const slug = (s) => String(s).replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)

const loadDesk = () => JSON.parse(fs.readFileSync(DESK, 'utf8'))
const saveDesk = (s) => fs.writeFileSync(DESK, JSON.stringify(s, null, 2) + '\n')
// 首次运行把 state 里旧的分发快照搬进账本，避免升级后历史作品全变「未分发」。
function seedFromState() {
  const ledger = {}
  try {
    const desk = loadDesk()
    for (const it of desk.items || []) {
      const d = it.dispatch
      if (!d?.platforms || !d.episodeId) continue
      ledger[it.id] = {
        episodeId: d.episodeId,
        dir: null,
        schedule: it.scheduledAt || null,
        platform: Object.keys(d.platforms)[0] || 'bilibili',
        platforms: Object.fromEntries(Object.entries(d.platforms).map(([p, t]) => [p, { state: t.state || 'awaiting_user', detail: t.detail || '', url: t.url || '', publishedAt: t.state === 'published' ? (it.publishedAt || null) : null }])),
        metrics: [],
      }
    }
  } catch {}
  return ledger
}
const loadLedger = () => {
  let stored = {}
  try { stored = JSON.parse(fs.readFileSync(LEDGER, 'utf8')) } catch {}
  return { ...seedFromState(), ...stored }
}
const saveLedger = (l) => { fs.mkdirSync(path.dirname(LEDGER), { recursive: true }); fs.writeFileSync(LEDGER, JSON.stringify(l, null, 2) + '\n') }

function resolveAsset(p) {
  if (!p) return null
  const cand = [path.join(HOME, '.dsh', p), path.join(ASSETS, path.basename(p))]
  return cand.find((c) => fs.existsSync(c)) || null
}

function writeCover(poster, dir, ratio) {
  const out = COVER_FILE[ratio]
  const sizes = { '4x3': [1080, 810], '3x4': [810, 1080], '16x9': [1080, 608] }[ratio]
  if (!out || !sizes || !poster) return false
  try {
    execFileSync('sips', ['-z', String(sizes[1]), String(sizes[0]), poster, '--out', path.join(dir, '封面', out)], { stdio: 'ignore' })
    return true
  } catch { return false }
}

function itemOf(itemId, desk) {
  const item = (desk.items || []).find((x) => x.id === itemId)
  if (!item) throw new Error(`找不到素材 ${itemId}`)
  return item
}

const platformsOf = () => PLATFORMS.list.map((p) => p.id)

function check(itemId) {
  const item = itemOf(itemId, loadDesk())
  const media = resolveAsset(item.media?.src)
  const poster = resolveAsset(item.media?.poster) || media
  const platforms = platformsOf()
  return checkItem(item, platforms, coverRatios(platforms), { media, poster })
}

function push(itemId, platformArg) {
  const item = itemOf(itemId, loadDesk())
  const media = resolveAsset(item.media?.src)
  const poster = resolveAsset(item.media?.poster) || media
  if (!media) throw new Error(`素材文件不存在：${item.media?.src}`)
  const platforms = platformsOf()
  const covers = coverRatios(platforms)
  const checked = checkItem(item, platforms, covers, { media, poster })
  if (checked.blocking?.length) throw new Error(checked.blocking.join('；'))

  const episodeId = `${new Date().toISOString().slice(0, 10)}-${slug(item.title)}`
  const dir = path.join(ROOT, episodeId)
  fs.mkdirSync(path.join(dir, '封面'), { recursive: true })
  if (!fs.existsSync(path.join(dir, '成片.mp4'))) fs.copyFileSync(media, path.join(dir, '成片.mp4'))
  const coverWarnings = covers.filter((ratio) => !writeCover(poster, dir, ratio)).map((ratio) => `${ratio} 封面生成失败`)
  fs.writeFileSync(path.join(dir, '发布素材.md'), materialMd(item, platforms))
  fs.writeFileSync(path.join(dir, 'publish.json'), JSON.stringify(publishManifest(item, episodeId, platforms, covers), null, 2) + '\n')

  const ledger = loadLedger()
  const previous = ledger[itemId]
  const tasks = Object.fromEntries(platforms.map((id) => {
    const old = previous?.platforms?.[id]
    return [id, old?.state === 'published' ? old : { state: 'awaiting_user', detail: '发布包已生成，手动发布后回来标记', url: '', publishedAt: null }]
  }))
  ledger[itemId] = { episodeId, dir, schedule: item.scheduledAt || null, platform: platformArg || 'bilibili', platforms: tasks, metrics: previous?.metrics || [] }
  saveLedger(ledger)

  const desk = loadDesk()
  itemOf(itemId, desk).dispatch = { episodeId, platforms: tasks }
  saveDesk(desk)
  return { dir, episodeId, platform: platformArg || 'bilibili', platformName: platformName(platformArg || 'bilibili'), platforms, warnings: [...checked.errors, ...checked.warnings, ...coverWarnings] }
}

function mark(itemId, platform, url) {
  if (!platform) throw new Error('要标记哪个平台')
  const ledger = loadLedger()
  const entry = ledger[itemId]
  if (!entry) throw new Error(`没有 ${itemId} 的发布包，先 push`)
  entry.platforms = entry.platforms || {}
  entry.platforms[platform] = { state: 'published', detail: '已手动发布', url: String(url || ''), publishedAt: new Date().toISOString() }
  saveLedger(ledger)

  const desk = loadDesk()
  const it = itemOf(itemId, desk)
  it.dispatch = { episodeId: entry.episodeId, platforms: entry.platforms }
  const published = Object.entries(entry.platforms).filter(([, t]) => t.state === 'published')
  if (published.length) {
    it.status = 'published'
    if (!it.publishedAt) it.publishedAt = published.map(([, t]) => t.publishedAt).sort()[0]
    const withUrl = published.find(([, t]) => t.url)
    if (withUrl) { it.url = withUrl[1].url; it.platform = platformName(withUrl[0]) }
  }
  it.reconcile = reconcile(entry.schedule || it.scheduledAt, Object.entries(entry.platforms).map(([p, t]) => ({ platform: p, published_at: t.publishedAt })))
  saveDesk(desk)
  return { ok: true, platform, url: String(url || ''), state: it.status }
}

function pull(itemId) {
  const entry = loadLedger()[itemId]
  if (!entry) throw new Error(`没有 ${itemId} 的发布包，先 push`)
  let manifest = null
  try { manifest = JSON.parse(fs.readFileSync(path.join(entry.dir || path.join(ROOT, entry.episodeId), 'publish.json'), 'utf8')) } catch {}
  const expected = manifest?.schedule || entry.schedule || null
  const tasks = Object.entries(entry.platforms || {}).map(([platform, t]) => ({ platform, state: t.state, detail: t.detail || '', url: t.url || '', published_at: t.publishedAt || null }))
  const rec = reconcile(expected, tasks)

  const desk = loadDesk()
  const it = itemOf(itemId, desk)
  const published = tasks.filter((t) => t.state === 'published')
  it.dispatch = { episodeId: entry.episodeId, platforms: Object.fromEntries(tasks.map((t) => [t.platform, { state: t.state, detail: t.detail, url: t.url }])) }
  if (published.length) {
    it.status = 'published'
    if (!it.publishedAt) it.publishedAt = published.map((t) => t.published_at).sort()[0]
    const withUrl = published.find((t) => t.url)
    if (withUrl) { it.url = withUrl.url; it.platform = platformName(withUrl.platform) }
  }
  it.reconcile = rec
  desk.metrics = (desk.metrics || []).filter((m) => m.itemId !== itemId)
  for (const row of entry.metrics || []) {
    desk.metrics.push({ id: `own_${itemId}_${row.platform}_${row.day}`, itemId, platform: platformName(row.platform), date: `${row.day}T00:00:00.000Z`, views: row.views || 0, likes: row.likes || 0, comments: row.comments || 0, shares: row.shares || 0, saves: row.saves || 0 })
  }
  saveDesk(desk)
  return { episodeId: entry.episodeId, tasks, metrics: (entry.metrics || []).slice(-1)[0] || null, reconcile: rec, plan: reviewPlan(it.publishedAt, it.reviews) }
}

function statusAll() {
  const out = {}
  for (const [itemId, entry] of Object.entries(loadLedger())) {
    out[itemId] = {
      episodeId: entry.episodeId,
      platform: entry.platform,
      tasks: Object.entries(entry.platforms || {}).map(([platform, t]) => ({ platform, state: t.state, detail: t.detail || '', url: t.url || '', published_at: t.publishedAt || null })),
      metrics: entry.metrics || [],
    }
  }
  return out
}

const [cmd, id, platformArg, urlArg] = process.argv.slice(2)
try {
  if (cmd === 'push') console.log(JSON.stringify(push(id, platformArg), null, 2))
  else if (cmd === 'check') console.log(JSON.stringify(check(id), null, 2))
  else if (cmd === 'pull') console.log(JSON.stringify(pull(id), null, 2))
  else if (cmd === 'mark') console.log(JSON.stringify(mark(id, platformArg, urlArg), null, 2))
  else if (cmd === 'status') console.log(JSON.stringify(statusAll()))
  else if (cmd === 'platforms') console.log(JSON.stringify(PLATFORMS))
  else { console.error('用法：node tools/maitian-bridge.mjs push|check|pull|mark|status|platforms <itemId> [platform] [url]'); process.exit(2) }
} catch (e) { console.error('❌ ' + e.message); process.exit(1) }
