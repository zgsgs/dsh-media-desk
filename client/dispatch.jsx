// 分发：机器填表，最后一下由你点。队列按素材分组，条内按平台显示状态。
// 平台清单来自麦田配置（batches / manual / auto），这里不写死任何一个平台。
import React from 'react'
import { autoFillMaitian, checkMaitian, dispatchToMaitian, loadMaitian, loadPlatforms, markMaitian, openItem, openPlatformLogin, pullMaitian, useDesk } from './desk.js'
import { t, useLang } from './i18n.js'
import { displayItem, posterOf } from './util.js'

const STATE = {
  awaiting_user: ['待你点发布', 'is-awaiting'],
  awaiting_confirm: ['待确认发布', 'is-awaiting'],
  filling: ['自动填表中', 'is-running'],
  filled: ['已填写', 'is-awaiting'],
  running: ['正在填写', 'is-running'],
  failed: ['异常', 'is-failed'],
  not_logged_in: ['未登录', 'is-failed'],
  published: ['已发布', 'is-live'],
}

// 一条素材可能有多个平台任务：行状态取最需要人管的那一个。
const RANK = { failed: 7, not_logged_in: 6, awaiting_user: 5, awaiting_confirm: 4, filling: 4, filled: 3, running: 3, published: 1 }

function tasksOf(map, id) {
  return map?.[id]?.tasks ?? []
}

function toneOf(tasks) {
  if (!tasks.length) return 'is-idle'
  const worst = tasks.slice().sort((a, b) => (RANK[b.state] ?? 0) - (RANK[a.state] ?? 0))[0]
  return (STATE[worst.state] ?? ['', ''])[1] || 'is-idle'
}

function Thumb({ item }) {
  const poster = posterOf(displayItem(item))
  return poster ? <img className="md-dispatch-thumb" src={poster} alt="" draggable={false} /> : <span className="md-dispatch-thumb is-empty" />
}

function Chips({ tasks, platforms }) {
  if (!tasks.length) return <span className="md-plat-row"><i className="md-plat is-idle">{t('未分发')}</i></span>
  return (
    <span className="md-plat-row">
      {tasks.map((task) => {
        const meta = platforms.find((p) => p.id === task.platform)
        const [, tone] = STATE[task.state] ?? [task.state, '']
        return (
          <i key={task.platform} className={`md-plat ${tone}`} title={task.detail || ''}>
            {meta?.name ?? task.platform}
            {meta && !meta.manual ? <em>{t('自动')}</em> : null}
          </i>
        )
      })}
    </span>
  )
}

function Pick({ item, platforms, tasks, busy }) {
  // 四个手动平台始终可见；已经排过的置灰标「已排」，不再从列表里消失。
  const manual = platforms.filter((p) => p.manual)
  const taken = new Set(tasks.map((x) => x.platform))
  const available = manual.filter((p) => !taken.has(p.id))
  const [platform, setPlatform] = React.useState(available[0]?.id ?? '')
  const usable = item.kind === 'video' && item.media?.src
  if (!usable || !manual.length) return null
  const allDone = available.length === 0
  if (allDone) return null
  const value = available.some((p) => p.id === platform) ? platform : available[0]?.id ?? ''
  return (
    <span className="md-dispatch-pick">
      <select className="md-dispatch-select" value={value} onChange={(e) => setPlatform(e.target.value)} disabled={busy || allDone} aria-label={t('平台')}>
        {allDone ? <option value="">{t('全部平台已排')}</option> : null}
        {manual.map((p) => (
          <option key={p.id} value={p.id} disabled={taken.has(p.id)}>
            {taken.has(p.id) ? t('{name}（已排）', { name: p.name }) : p.name}
          </option>
        ))}
      </select>
      <button type="button" className="md-btn is-small is-primary" disabled={busy || allDone} onClick={() => value && dispatchToMaitian(item.id, value)}>
        {t('排进发布台')}
      </button>
    </span>
  )
}

function Check({ item, busy }) {
  const [result, setResult] = React.useState(null)
  const [loading, setLoading] = React.useState(false)
  const run = async () => {
    setLoading(true)
    const data = await checkMaitian(item.id)
    setLoading(false)
    if (data) setResult(data)
  }
  const usable = item.kind === 'video' && item.media?.src
  if (!usable) return null
  const blocking = (result?.blocking || []).length
  const badge = result
    ? result.ok
      ? <i className="md-dispatch-check is-ok" title={result.warnings.join('\n')}>{t('{n} 平台 · 通过', { n: (result.platforms || []).length })}</i>
      : <i className={`md-dispatch-check ${blocking ? 'is-bad' : 'is-warn'}`} title={result.errors.join('\n')}>
          {blocking ? t('{n} 处待补', { n: blocking }) : t('{n} 处超限', { n: (result.errors || []).length })}
        </i>
    : <i className="md-dispatch-check is-idle">{t('未体检')}</i>
  return (
    <span className="md-dispatch-checkwrap">
      {badge}
      <button type="button" className="md-btn is-small" disabled={busy || loading} onClick={run}>{loading ? t('体检中…') : t('体检')}</button>
    </span>
  )
}

function Row({ item, maitian, platforms, busy }) {
  const tasks = tasksOf(maitian.map, item.id)
  const metric = (maitian.map?.[item.id]?.metrics ?? []).slice(-1)[0]
  const tone = toneOf(tasks)
  const worst = tasks.slice().sort((a, b) => (RANK[b.state] ?? 0) - (RANK[a.state] ?? 0))[0]
  const label = tasks.length
    ? t('{n} 个平台', { n: tasks.length })
    : item.status === 'published' ? t('已发布 · 未接入') : t('未分发')
  const link = tasks.find((x) => x.url)?.url
  const tracking = maitian.tracking?.[item.id]
  const alert = tracking?.reconcile?.alerts?.[0]
  const drift = alert
    ? t('对账：{name} 偏 {n} 分', { name: platforms.find((p) => p.id === alert.platform)?.name ?? alert.platform, n: alert.driftMinutes })
    : null
  const reviewDone = (tracking?.plan ?? []).filter((m) => m.state === 'done').length
  const awaiting = tasks.find((x) => x.state === 'awaiting_user' || x.state === 'awaiting_confirm')
  const bil = tasks.find((x) => x.platform === 'bilibili')
  const needsLogin = bil && /登录/.test(bil.detail || '')
  return (
    <li className={`md-dispatch-row ${tone}`}>
      <Thumb item={item} />
      <button type="button" className="md-dispatch-main" onClick={() => openItem(item.id)}>
        <strong>{item.title}</strong>
        <span>
          <i className={`md-dispatch-dot ${tone}`} />
          {label}
          {worst?.detail ? <em>{worst.detail}</em> : null}
          {drift ? <em className="is-drift">{drift}</em> : null}
          {tracking?.plan?.length ? <em>{t('复盘 {done}/3', { done: reviewDone })}</em> : null}
          {metric ? <em>{metric.views} {t('播放')} · {metric.likes} {t('赞')}</em> : null}
        </span>
        <Chips tasks={tasks} platforms={platforms} />
      </button>
      <div className="md-dispatch-acts">
        {link ? <a className="md-btn is-small" href={link} target="_blank" rel="noreferrer">{t('看作品')}</a> : null}
        <Check item={item} busy={busy} />
        <Pick item={item} platforms={platforms} tasks={tasks} busy={busy} />
        {bil && ['awaiting_user', 'failed'].includes(bil.state) ? <button type="button" className="md-btn is-small" disabled={busy} onClick={() => autoFillMaitian(item.id, 'bilibili')}>{t('自动填表')}</button> : null}
        {needsLogin ? <button type="button" className="md-btn is-small" onClick={() => openPlatformLogin('bilibili')}>{t('打开B站')}</button> : null}
        {awaiting ? <button type="button" className="md-btn is-small" disabled={busy} onClick={() => markMaitian(item.id, awaiting.platform)}>{t('标记已发')}</button> : null}
        {tasks.length ? <button type="button" className="md-btn is-small" disabled={busy} onClick={() => pullMaitian(item.id)}>{t('同步')}</button> : null}
      </div>
    </li>
  )
}

export function DispatchView() {
  useLang()
  const items = useDesk(s => s.state.items)
  const maitian = useDesk(s => s.maitian)
  const platforms = useDesk(s => s.platforms.list)
  const job = useDesk(s => s.dispatchJob)
  const busy = job?.state === 'running'
  const map = maitian?.map ?? {}

  const rows = React.useMemo(() => {
    return items
      .filter((item) => !item.parentId)
      .filter((item) => map[item.id] || (item.kind === 'video' && ['ready', 'published'].includes(item.status)))
      .sort((a, b) => Number(Boolean(map[b.id])) - Number(Boolean(map[a.id])))
  }, [items, map])

  // 一条素材要所有平台都发完才算「已发布」；还有平台在等，就仍在途。
  const allLive = (item) => (map[item.id]?.tasks ?? []).every((x) => x.state === 'published')
  const queue = rows.filter((item) => !map[item.id] && item.status === 'ready')
  const live = rows.filter((item) => map[item.id] && !allLive(item))
  const done = rows.filter((item) => (map[item.id] ? allLive(item) : item.status === 'published'))

  return (
    <div className="md-page md-dispatch">
      <header className="md-dispatch-head">
        <div>
          <h1>{t('分发')}</h1>
          <p>{t('包由工作台生成，发布由你完成。')}</p>
        </div>
        <div className="md-dispatch-tools">
          {maitian?.ok === false ? <span className="md-dispatch-warn">{t('发布台没响应：{error}', { error: maitian.error || '' })}</span> : null}
          <button type="button" className="md-btn is-small" onClick={() => { loadMaitian(); loadPlatforms() }}>{t('刷新')}</button>
        </div>
      </header>

      {job ? (
        <div className={`md-dispatch-job ${job.state}`}>
          <i className="md-dispatch-dot is-running" />
          <b>{job.itemId === rows[0]?.id ? rows[0]?.title ?? '' : ''}</b>
          <span>{job.platform ? t('{name} · {step}', { name: platforms.find((p) => p.id === job.platform)?.name ?? job.platform, step: job.step }) : job.step}</span>
          {job.log?.length ? <small>{job.log[job.log.length - 1]}</small> : null}
        </div>
      ) : null}

      <section className="md-dispatch-sec">
        <h2>{t('待分发')} <span>{queue.length}</span></h2>
        {queue.length ? <ul className="md-dispatch-list">{queue.map((item) => <Row key={item.id} item={item} maitian={maitian} platforms={platforms} busy={busy} />)}</ul> : <p className="md-muted">{t('没有待分发的成稿。先把视频做成稿、排上期，再回到这里。')}</p>}
      </section>

      <section className="md-dispatch-sec">
        <h2>{t('在途')} <span>{live.length}</span></h2>
        {live.length ? <ul className="md-dispatch-list">{live.map((item) => <Row key={item.id} item={item} maitian={maitian} platforms={platforms} busy={busy} />)}</ul> : <p className="md-muted">{t('没有在途的。')}</p>}
      </section>

      <section className="md-dispatch-sec">
        <h2>{t('已发布')} <span>{done.length}</span></h2>
        {done.length ? <ul className="md-dispatch-list">{done.map((item) => <Row key={item.id} item={item} maitian={maitian} platforms={platforms} busy={busy} />)}</ul> : <p className="md-muted">{t('还没有已发布的作品。')}</p>}
      </section>
    </div>
  )
}
