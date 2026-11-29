// 发布契约：工作台自己的规则，不依赖麦田。
// 只做「能不能发」的硬检查（标题/正文长度、话题、封面、成片），不涉及任何平台自动化。
import { PLATFORM_META, listPlatforms } from './platforms.js'

// 各平台公开的文案上限。数值集中在这里，改平台规则只改这张表。
export const RULES = {
  bilibili: { title: 80, body: 2000, tags: 12, short: null },
  xhs: { title: 20, body: 1000, tags: 10, short: null },
  douyin: { title: 55, body: 1000, tags: 5, short: null },
  channels: { title: 16, body: 1000, tags: 10, short: 16 },
  kuaishou: { title: 30, body: 1000, tags: 5, short: null },
  youtube: { title: 100, body: 5000, tags: 15, short: null },
  x: { title: 280, body: 280, tags: 3, short: null },
  instagram: { title: 2200, body: 2200, tags: 30, short: null },
  threads: { title: 500, body: 500, tags: 5, short: null },
}

export const COVER_FILE = { '4x3': 'cover-4x3.png', '3x4': 'cover-3x4.png', '16x9': 'cover-16x9.jpg' }

export function platformName(id) {
  return PLATFORM_META[id]?.name || id
}

export function coverRatios(platforms) {
  return [...new Set(platforms.map((id) => PLATFORM_META[id]?.cover).filter(Boolean))]
}

const len = (s) => [...String(s || '').trim()].length
const tagsOf = (item) => (Array.isArray(item.tags) ? item.tags : []).filter(Boolean)

/** 单条内容的体检：返回 {ok, platforms, covers, errors, warnings}。 */
export function checkItem(item, platforms, covers, files) {
  const errors = []
  const blocking = []
  const warnings = []
  const title = String(item?.title || '').trim()
  const body = String(item?.body || '').trim()
  const tags = tagsOf(item)
  if (!title) { errors.push('标题为空'); blocking.push('标题为空') }
  if (!body) { errors.push('正文为空'); blocking.push('正文为空') }
  if (!files?.media) { errors.push('成片文件不存在'); blocking.push('成片文件不存在') }
  if (!files?.poster && !files?.media) { errors.push('封面/海报不存在'); blocking.push('封面/海报不存在') }
  for (const id of platforms) {
    const rule = RULES[id]
    if (!rule) continue
    const name = platformName(id)
    const limit = rule.short ?? rule.title
    if (len(title) > limit) errors.push(`${name}：标题 ${len(title)} 字，超过上限 ${limit}`)
    if (len(body) > rule.body) errors.push(`${name}：正文 ${len(body)} 字，超过上限 ${rule.body}`)
    if (tags.length > rule.tags) warnings.push(`${name}：话题 ${tags.length} 个，建议不超过 ${rule.tags}`)
    if (!tags.length && id !== 'youtube') warnings.push(`${name}：没有话题`)
    if (len(title) < 6) warnings.push(`${name}：标题偏短，容易被判低质`)
  }
  for (const ratio of covers) if (!COVER_FILE[ratio]) { errors.push(`缺少 ${ratio} 封面比例`); blocking.push(`缺少 ${ratio} 封面比例`) }
  return { ok: errors.length === 0, blocking, platforms: [...platforms], covers: [...covers], errors, warnings }
}

export function defaultPlatforms(config = null) {
  const list = listPlatforms(config)
  return { list: list.list, batches: list.batches, auto: list.auto, manual: list.manual }
}

/** 发布素材.md：所有平台一次写全，人工复制粘贴用。 */
export function materialMd(item, platforms) {
  const title = String(item?.title || '').trim()
  const body = String(item?.body || '').trim()
  const tags = tagsOf(item)
  const blocks = platforms.map((id) => {
    const name = platformName(id)
    const rule = RULES[id]
    const limit = rule?.short ?? rule?.title
    const head = `## ${name}（标题上限 ${limit} 字）`
    if (id === 'youtube') return `${head}\n\n**标题**\n${title}\n\n**简介**\n${body}\n\n**标签**\n${tags.join(', ')}`
    if (id === 'x' || id === 'instagram' || id === 'threads') return `${head}\n\n${title}\n\n${body}\n\n${tags.map((t) => `#${t}`).join(' ')}`
    return `${head}\n\n**标题**\n${title}\n\n**正文**\n${body}\n\n**话题**\n${tags.map((t) => `#${t}`).join(' ')}`
  })
  return `# ${title}\n\n> 序号：1\n\n${blocks.join('\n\n')}\n`
}

/** publish.json：工作台自己的发布清单，不依赖任何外部工具的 schema。 */
export function publishManifest(item, episodeId, platforms, covers) {
  const title = String(item?.title || '').trim()
  const body = String(item?.body || '').trim()
  return {
    version: 1,
    episodeId,
    title,
    schedule: item?.scheduledAt || null,
    createdAt: new Date().toISOString(),
    platforms: Object.fromEntries(platforms.map((id) => [id, { title, body, tags: tagsOf(item) }])),
    covers: Object.fromEntries(covers.map((ratio) => [ratio, COVER_FILE[ratio]])),
    media: item?.media?.src || null,
  }
}
