// 平台注册表：中文名、谁要人点、封面比例都收在这里。
// 顺序与「谁要人点」跟随麦田 config.json 的 batches / auto / manual；
// 读不到配置时退回内置默认，界面不再出现写死的单一平台。

export const PLATFORM_META = {
  bilibili: { name: 'B站', cover: '4x3' },
  douyin: { name: '抖音', cover: '4x3' },
  xhs: { name: '小红书', cover: '3x4' },
  channels: { name: '视频号', cover: '4x3' },
  kuaishou: { name: '快手', cover: '4x3' },
  youtube: { name: 'YouTube', cover: '16x9' },
  x: { name: 'X', cover: null },
  instagram: { name: 'Instagram', cover: '16x9' },
  threads: { name: 'Threads', cover: null },
  zsz: { name: '自有站点', cover: null },
}

export const DEFAULT_PLATFORMS = {
  batches: [['bilibili', 'douyin'], ['xhs', 'channels']],
  auto: ['youtube', 'x'],
  manual: ['bilibili', 'douyin', 'xhs', 'channels'],
}

const asArray = (value) => (Array.isArray(value) ? value : [])
const ids = (value) => asArray(value).map((x) => String(x)).filter(Boolean)

/** 把麦田配置里的平台声明整理成界面能直接用的列表。 */
export function listPlatforms(config) {
  const batches = asArray(config?.batches).map(ids).filter((batch) => batch.length)
  const auto = ids(config?.auto)
  const manual = ids(config?.manual)
  const fallback = !batches.length && !auto.length && !manual.length ? DEFAULT_PLATFORMS : null
  const source = fallback ?? { batches, auto, manual }
  const ordered = [...new Set([
    ...(fallback ? ids(fallback.manual) : manual),
    ...(fallback ? ids(fallback.auto) : auto),
    ...source.batches.flat(),
  ])]
  const manualSet = new Set(fallback ? ids(fallback.manual) : manual)
  const list = ordered.map((id) => ({
    id,
    name: PLATFORM_META[id]?.name ?? id,
    cover: PLATFORM_META[id]?.cover ?? null,
    manual: manualSet.has(id),
  }))
  return { list, batches: source.batches, auto: source.auto, manual: manualSet.size ? [...manualSet] : [] }
}

/** 默认下手动排第一个平台（麦田没配 manual 时退回列表首个）。 */
export function defaultPlatform(list) {
  return list.find((p) => p.manual)?.id ?? list[0]?.id ?? 'bilibili'
}
