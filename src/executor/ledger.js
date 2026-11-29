// 执行器只改账本里的任务状态，不改发布包本身。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const LEDGER = path.join(os.homedir(), '.dsh', 'media-desk', 'publish-ledger.json')

export function readLedger() {
  try { return JSON.parse(fs.readFileSync(LEDGER, 'utf8')) } catch { return {} }
}

export function writeLedger(data) {
  fs.mkdirSync(path.dirname(LEDGER), { recursive: true })
  fs.writeFileSync(LEDGER, JSON.stringify(data, null, 2) + '\n')
}

export function setTask(itemId, platform, patch) {
  const ledger = readLedger()
  const entry = ledger[itemId]
  if (!entry) throw new Error(`没有 ${itemId} 的发布包，先 push`)
  entry.platforms = entry.platforms || {}
  entry.platforms[platform] = { ...(entry.platforms[platform] || {}), ...patch }
  writeLedger(ledger)
  return entry.platforms[platform]
}
