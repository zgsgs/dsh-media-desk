// 执行队列：持久化到磁盘，进程重启后还能看到「填到哪一步、为什么失败」。
// 只做状态机与读写，不碰浏览器。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const JOB_FILE = path.join(os.homedir(), '.dsh', 'media-desk', 'executor-jobs.json')
export const STEPS = ['queued', 'opening', 'filling', 'awaiting_confirm', 'published', 'failed']

const empty = () => ({ jobs: [] })

export function readJobs(file = JOB_FILE) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    return Array.isArray(data.jobs) ? data : empty()
  } catch { return empty() }
}

export function writeJobs(data, file = JOB_FILE) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ jobs: data.jobs.slice(0, 50) }, null, 2) + '\n')
}

export function newJobId(now = Date.now()) {
  return `ex_${now.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`
}

export function createJob({ itemId, platform, step = 'queued', detail = '' }, file = JOB_FILE) {
  const data = readJobs(file)
  const job = { id: newJobId(), itemId, platform, step, detail, log: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
  data.jobs.unshift(job)
  writeJobs(data, file)
  return job
}

export function updateJob(id, patch, file = JOB_FILE) {
  const data = readJobs(file)
  const job = data.jobs.find((j) => j.id === id)
  if (!job) return null
  Object.assign(job, patch, { updatedAt: new Date().toISOString() })
  if (patch.logLine) {
    job.log = [...(job.log || []), patch.logLine].slice(-20)
    delete job.logLine
  }
  writeJobs(data, file)
  return job
}

export function findJob(id, file = JOB_FILE) {
  return readJobs(file).jobs.find((j) => j.id === id) ?? null
}
