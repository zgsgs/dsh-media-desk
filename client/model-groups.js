// 助手模型的分组、命名与版本折叠。纯函数，界面和测试共用同一套规则。
export const FAMILY_ORDER = ['doubao', 'deepseek', 'kimi', 'glm', 'local', 'other']
export const FAMILY_LABELS = {
  doubao: '豆包', deepseek: 'DeepSeek', kimi: 'Kimi', glm: 'GLM',
  local: '本地', other: '其他',
}

export const CAPABILITY_ORDER = ['text', 'vision', 'speech', 'video', 'image', 'embedding', 'rerank']
export const CAPABILITY_LABELS = {
  text: '文本', vision: '视觉', speech: '语音', video: '视频',
  image: '图像', embedding: '向量', rerank: '重排',
}

const TITLE_WORDS = new Set([
  'pro', 'lite', 'mini', 'turbo', 'flash', 'character', 'evolving', 'translation',
  'router', 'smart', 'economy', 'vision', 'kimi', 'glm', 'qwen',
])

function titleWord(word) {
  if (!word) return word
  if (/^[A-Z]{2,}$/.test(word)) return word
  if (word.toLowerCase() === 'ga') return 'GA'
  if (TITLE_WORDS.has(word.toLowerCase())) return word[0].toUpperCase() + word.slice(1).toLowerCase()
  return word
}

/** 把接口里的模型 id/name 变成人能读的名字，例如 doubao-seed-2-1-pro → Doubao 2.1 Pro。 */
export function humanizeModel(name) {
  let value = String(name ?? '').replace(/\s*\((?:modlens\s+)?vision\)/i, '').trim()
  value = value
    .replace(/^doubao[-_ ]?seed[-_ ]?/i, 'Doubao ')
    .replace(/^doubao[-_ ]?/i, 'Doubao ')
    .replace(/^deepseek[-_ ]?/i, 'DeepSeek ')
    .replace(/^kimi[-_ ]?/i, 'Kimi ')
    .replace(/^glm[-_ ]?/i, 'GLM ')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  value = value
    .replace(/\b[kK]\s*(\d+)\s+(\d+)\b/g, (_, a, b) => `K${a}.${b}`)
    .replace(/\b(v|V)\s*(\d+)\s+(\d+)\b/g, (_, v, a, b) => `${v.toUpperCase()}${a}.${b}`)
    .replace(/\bv(\d+)\b/gi, (_, n) => `V${n}`)
    .replace(/\b(\d+)\s+(\d+)\s+(Pro|Lite|Mini|Turbo|Flash|Character|Evolving|Translation|Router|Economy|GA)\b/gi, (_, a, b, tail) => `${a}.${b} ${tail}`)
    .replace(/\b(\d+)\s+(\d+)\b/g, '$1.$2')
  return value.split(' ').map(titleWord).join(' ')
}

/** 从模型 id 末尾的 YYMMDD 提取版本，例如 260915 → 2026.09。 */
export function versionLabel(id) {
  const match = String(id ?? '').match(/(?:^|[-_])(\d{6})$/)
  if (!match) return ''
  const value = match[1]
  const year = `20${value.slice(0, 2)}`
  const month = value.slice(2, 4)
  return `${year}.${month}`
}

/** 同一个模型名可能来自不同接入通道；给它们一个人能看懂的来源标签。 */
export function providerLabel(name) {
  const raw = String(name ?? '').trim()
  if (/modlens|vision/i.test(raw)) {
    const base = raw.replace(/\s*\((?:modlens\s+)?vision\)/i, '').trim()
    const plain = providerLabel(base)
    return plain === '视觉' || plain === '其他' ? '视觉' : `${plain} 视觉`
  }
  if (/account/i.test(raw)) return '账号'
  if (/ollama|本地/i.test(raw)) return '本地'
  if (/deepseek.*ai\s*hub|ai\s*hub.*deepseek/i.test(raw)) return 'DeepSeek AI Hub'
  if (/火山|方舟|ark/i.test(raw) && /ai\s*hub/i.test(raw)) return '方舟 AI Hub'
  if (/火山|方舟|ark/i.test(raw)) return '方舟'
  if (/^deepseek$/i.test(raw)) return 'DeepSeek 官方'
  return raw || '其他'
}

/** 来源的短标签，放在模型行的来源胶囊里。 */
export function shortSource(label) {
  if (label === 'DeepSeek 官方') return '官方'
  if (label === 'DeepSeek AI Hub') return 'AI Hub'
  if (label === '方舟 AI Hub') return '方舟'
  if (label.endsWith(' 视觉')) {
    const base = label.slice(0, -3)
    if (base === '方舟 AI Hub') return '方舟视觉'
    if (base === 'DeepSeek AI Hub') return 'AI Hub 视觉'
    if (base === 'DeepSeek 官方') return 'DeepSeek 视觉'
    if (base === '账号') return '账号视觉'
    return `${shortSource(base)}视觉`
  }
  return label
}

/** 能力类型：按模型名与接入通道判断，不依赖固定清单。 */
export function capabilityOf(providerName, modelName) {
  const raw = `${providerName ?? ''} ${modelName ?? ''}`
  if (/modlens|vision/i.test(raw)) return 'vision'
  if (/rerank|reranker/i.test(raw)) return 'rerank'
  if (/(speech|tts|asr|voice|audio|whisper|sensevoice)/i.test(raw)) return 'speech'
  if (/(video|seedance|sora|veo|kling|hailuo)/i.test(raw)) return 'video'
  if (/(image|seedream|imagen|dall.?e|flux|midjourney|stable.?diffusion)/i.test(raw)) return 'image'
  if (/(embed|embedding|bge|gte)/i.test(raw)) return 'embedding'
  return 'text'
}

/** 厂商分组：模型名优先，接入通道只用于判断本地。 */
export function familyOf(providerName, modelName) {
  const p = String(providerName ?? '')
  const m = String(modelName ?? '')
  if (/ollama|本地/i.test(p)) return 'local'
  if (/kimi/i.test(m)) return 'kimi'
  if (/glm/i.test(m)) return 'glm'
  if (/doubao|豆包/i.test(m)) return 'doubao'
  if (/deepseek/i.test(m)) return 'deepseek'
  return 'other'
}

function sourceRank(name) {
  // 工作台的文本默认走方舟免费额度，所以同名模型优先选方舟 AI Hub，
  // 其次是 DeepSeek AI Hub，再往后才是账号 / 官方。
  if (/火山|方舟|ark/i.test(name) && /ai\s*hub/i.test(name)) return 0
  if (/deepseek.*ai\s*hub|ai\s*hub.*deepseek/i.test(name)) return 1
  if (/^deepseek$/i.test(name)) return 2
  if (/account/i.test(name)) return 3
  if (/火山|方舟|ark/i.test(name)) return 4
  if (/ollama|本地/i.test(name)) return 5
  if (/modlens|vision/i.test(name)) return 6
  return 7
}

function nameRank(name) {
  if (/^Doubao 2\.1 Pro$/i.test(name)) return 0
  if (/^Doubao 2\.1 Turbo$/i.test(name)) return 1
  if (/^Doubao 2\.1 Lite$/i.test(name)) return 2
  if (/^DeepSeek V4\.1 Flash$/i.test(name)) return 10
  if (/^DeepSeek V4 Pro$/i.test(name)) return 11
  if (/^DeepSeek V4\.1 Flash Economy$/i.test(name)) return 12
  if (/^Qwen/i.test(name)) return 20
  if (/^DeepSeek/i.test(name)) return 13
  if (/^Doubao/i.test(name)) return 3
  return 30
}

function compareVersion(a, b) {
  const av = Number(String(a?.id ?? '').match(/(\d{6})$/)?.[1] ?? 0)
  const bv = Number(String(b?.id ?? '').match(/(\d{6})$/)?.[1] ?? 0)
  return bv - av
}

/** 把同一来源里的同名版本合并成一个模型行，版本留在 row.providers[].models 里。 */
export function collectRows(providers) {
  const rows = new Map()
  for (const p of providers ?? []) {
    for (const m of p.models ?? []) {
      const capability = capabilityOf(p.name, m.name)
      const family = familyOf(p.name, m.name)
      const name = humanizeModel(m.name) || humanizeModel(m.id)
      const key = `${capability}|${family}|${name.toLowerCase()}`
      let row = rows.get(key)
      if (!row) {
        row = { key, capability, family, name, providers: new Map() }
        rows.set(key, row)
      }
      let source = row.providers.get(p.provider)
      if (!source) {
        source = { provider: p.provider, name: p.name ?? '', label: providerLabel(p.name), models: [] }
        row.providers.set(p.provider, source)
      }
      if (!source.models.some(model => model.id === m.id)) {
        source.models.push({ id: m.id, name: m.name ?? '', version: versionLabel(m.id) })
      }
    }
  }

  const result = [...rows.values()].map(row => {
    const sources = [...row.providers.values()]
      .sort((a, b) => sourceRank(a.name) - sourceRank(b.name) || a.label.localeCompare(b.label))
      .map(source => ({ ...source, models: source.models.slice().sort(compareVersion) }))
    return {
      ...row,
      providers: sources,
      primary: sources[0]?.models[0] ? { provider: sources[0].provider, model: sources[0].models[0].id } : null,
      hasVersions: sources.some(source => source.models.length > 1),
      sourceLabels: sources.map(source => shortSource(source.label)),
    }
  }).filter(row => row.primary !== null)

  return result.sort((a, b) => {
    const family = FAMILY_ORDER.indexOf(a.family) - FAMILY_ORDER.indexOf(b.family)
    if (family !== 0) return family
    const rank = nameRank(a.name) - nameRank(b.name)
    if (rank !== 0) return rank
    return a.name.localeCompare(b.name, 'zh-Hans-CN')
  })
}

/** 常用：只在文本模型里，每个厂商留一个代表。 */
export function commonRows(rows) {
  const picked = []
  // 视觉模型不进常用：同名文字版与视觉版并排，看起来像重复。
  for (const family of ['doubao', 'deepseek', 'local', 'kimi', 'glm', 'other']) {
    const row = rows.find(item => item.family === family && item.capability === 'text')
    if (row) picked.push(row)
  }
  return picked.slice(0, 4)
}

/** 左侧厂商分类 + 顶部能力分类对应的模型行。 */
export function rowsForView(rows, view, capability = 'all') {
  const scoped = capability && capability !== 'all'
    ? rows.filter(row => row.capability === capability)
    : rows
  if (view === 'common') return commonRows(scoped)
  if (view === 'all') return scoped
  if (view === 'other') return scoped.filter(row => row.family === 'other')
  return scoped.filter(row => row.family === view)
}

/** 搜索：模型名、来源、厂商、能力都能命中。 */
export function matchesQuery(row, query) {
  const q = String(query ?? '').trim().toLowerCase()
  if (!q) return true
  return [
    row.name,
    row.family,
    FAMILY_LABELS[row.family] ?? '',
    CAPABILITY_LABELS[row.capability] ?? '',
    ...row.providers.map(source => `${source.name} ${source.label}`),
  ].join(' ').toLowerCase().includes(q)
}
