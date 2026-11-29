// 发布素材体检结果：麦田 make-publish 打印的 ⚠️ / ❌ 行，解析成结构化列表。
// 只做解析，不做平台规则——长度、禁引流等细则仍然归麦田的插件校验。

const ITEM = /^[⚠❌✅]\ufe0f?\s*/u

const clean = (line) => line.replace(ITEM, '').replace(/\s+/g, ' ').trim()

/** @returns {{ errors: string[], warnings: string[], passed: boolean }} */
export function parseCheckOutput(text) {
  const errors = []
  const warnings = []
  let passed = false
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('⚠')) { warnings.push(clean(line)); continue }
    if (line.startsWith('❌')) { errors.push(clean(line)); continue }
    if (line.startsWith('✅')) { if (/校验通过/.test(line)) passed = true; continue }
    if (/校验未通过/.test(line)) passed = false
  }
  return { errors, warnings, passed: passed && !errors.length }
}
