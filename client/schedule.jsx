// 排期：发布排期和灵感日历是同一张日历。每天一张灵感邮票，发布的内容从右边拖上来。
import React from 'react'
import { dispatchOps, openItem, useDesk } from './desk.js'
import { lang, t, useLang } from './i18n.js'
import { Stamp, useDayMap } from './stamps.jsx'
import { IconButton } from './ui.jsx'
import { STATUS_LABEL, computeStreak, dayKey, displayItem, fmtDate, fmtTime, posterOf, relativeDay, unit } from './util.js'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
// 中文原文，显示时再翻译
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const TYPE = 'text/media-desk-item'

function startDrag(event, id) {
  event.dataTransfer.setData(TYPE, id)
  event.dataTransfer.effectAllowed = 'move'
}

function moveTo(items, id, date) {
  const item = items.find(i => i.id === id)
  if (!item) return
  const target = new Date(date)
  const previous = item.scheduledAt ? new Date(item.scheduledAt) : null
  target.setHours(previous?.getHours() ?? 20, previous?.getMinutes() ?? 0, 0, 0)
  dispatchOps([{ op: 'schedule_item', id, scheduledAt: target.toISOString() }], { label: t('修改排期') })
}

function Thumb({ item }) {
  const shown = displayItem(item)
  const poster = posterOf(shown)
  return <span className="md-cal-thumb">{poster ? <img src={poster} alt="" draggable={false} loading="lazy" /> : null}</span>
}

// 麦田的分发状态：条目左侧一根 3px 竖条，日程格右上角给「待点 / 失败」的数字，不新增状态色
const TASK_KIND = {
  failed: 'failed',
  not_logged_in: 'failed',
  awaiting_user: 'await',
  filled: 'await',
  running: 'running',
  published: 'live',
}
const KIND_LABEL = { await: '待点发布', running: '填写中', failed: '填写失败', live: '已发布' }
const KIND_ORDER = ['failed', 'running', 'await', 'live']

/** 一条内容在所有平台任务里的合并状态：异常优先，其次填写中、待点、已发布。 */
export function taskKind(maitian, id) {
  const tasks = maitian?.map?.[id]?.tasks ?? []
  if (!tasks.length) return null
  const kinds = new Set(tasks.map(task => TASK_KIND[task.state]).filter(Boolean))
  const kind = KIND_ORDER.find(k => kinds.has(k)) ?? null
  return kind ? { kind, total: tasks.length, live: tasks.filter(task => TASK_KIND[task.state] === 'live').length } : null
}

function Chip({ item, maitian }) {
  const shown = displayItem(item)
  const state = taskKind(maitian, item.id)
  const hint = state ? ` · ${KIND_LABEL[state.kind]}${state.total > 1 ? ` ${state.live}/${state.total}` : ''}` : ''
  return (
    <button type="button" className={`md-cal-chip status-${item.status}${state ? ` has-${state.kind}` : ''}`} draggable title={`${fmtTime(item.scheduledAt)} ${shown.title}${hint}`} onDragStart={event => startDrag(event, item.id)} onClick={() => openItem(item.id)}>
      <Thumb item={item} />
      <span className="md-cal-chip-text"><time>{fmtTime(item.scheduledAt)}</time><span>{shown.title}</span></span>
    </button>
  )
}

function Calendar({ items, maitian }) {
  const [cursor, setCursor] = React.useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const [over, setOver] = React.useState(null)
  // 计划：只看「哪天发什么」；实况：叠上麦田任务状态。两种渲染共用一个日历与月份，不拆页面。
  const [mode, setMode] = React.useState('live')
  const live = mode === 'live'
  const days = useDayMap()
  const y = cursor.getFullYear()
  const m = cursor.getMonth()
  const first = new Date(y, m, 1).getDay()
  const cells = []
  for (let i = 0; i < 42; i += 1) cells.push(new Date(y, m, i - first + 1))
  // 2 月 1 日正好是周日时只需要 4 行，多数月份 5 行，少数 6 行
  const rows = cells[28].getMonth() !== m ? cells.slice(0, 28) : cells[35].getMonth() === m ? cells : cells.slice(0, 35)
  const byDay = React.useMemo(() => {
    const map = new Map()
    for (const item of items) {
      if (!item.scheduledAt || item.parentId) continue
      const key = dayKey(item.scheduledAt)
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(item)
    }
    for (const list of map.values()) list.sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))
    return map
  }, [items])
  const today = dayKey(new Date())
  const prefix = `${y}-${String(m + 1).padStart(2, '0')}`
  const monthIdeas = [...days.entries()].filter(([key]) => key.startsWith(prefix)).reduce((sum, [, list]) => sum + list.length, 0)
  const monthPosts = [...byDay.keys()].filter(key => key.startsWith(prefix)).reduce((sum, key) => sum + byDay.get(key).length, 0)
  const streak = computeStreak(items)
  // 待你点按「仍有点击任务」算，不能用合并状态：一条内容可能一个平台失败、另一个平台还等着点。
  const awaitingMonth = items.filter((item) => {
    if (!item.scheduledAt || !dayKey(item.scheduledAt).startsWith(prefix)) return false
    return (maitian?.map?.[item.id]?.tasks ?? []).some(task => task.state === 'awaiting_user' || task.state === 'filled')
  }).length
  return (
    <section className="md-tile md-cal-tile">
      <header className="md-cal-head">
        <div className="md-cal-num">{String(m + 1).padStart(2, '0')}</div>
        <div className="md-cal-month"><span>{y}</span><em>{MONTHS[m]}</em></div>
        <dl className="md-cal-stats">
          <div><dt>{t('连续记录')}</dt><dd>{streak}<small>{unit(streak, '天')}</small></dd></div>
          <div><dt>{t('本月灵感')}</dt><dd>{monthIdeas}<small>{t('条')}</small></dd></div>
          <div><dt>{t('本月发布')}</dt><dd>{monthPosts}<small>{t('条')}</small></dd></div>
          {live && awaitingMonth ? <div className="is-alert"><dt>{t('待你点')}</dt><dd>{awaitingMonth}<small>{t('条')}</small></dd></div> : null}
        </dl>
        <span className="md-grow" />
        <div className="md-seg is-cal" role="tablist">
          <button type="button" role="tab" aria-selected={!live} className={!live ? 'is-on' : ''} onClick={() => setMode('plan')}>{t('计划')}</button>
          <button type="button" role="tab" aria-selected={live} className={live ? 'is-on' : ''} onClick={() => setMode('live')}>{t('实况')}</button>
        </div>
        <IconButton icon="chevL" label={t('上个月')} onClick={() => setCursor(new Date(y, m - 1, 1))} />
        <button type="button" className="md-pill is-small" onClick={() => setCursor(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>{t('今天')}</button>
        <IconButton icon="chevR" label={t('下个月')} onClick={() => setCursor(new Date(y, m + 1, 1))} />
      </header>
      <div className="md-cal-weeks">{WEEK.map(w => <span key={w}>{t(w)}</span>)}</div>
      <div className={`md-cal-grid is-${mode}`} role="grid" style={{ '--rows': rows.length / 7 }}>
        {rows.map((date) => {
          const key = dayKey(date)
          const posts = byDay.get(key) ?? []
          // 按平台任务数，不按内容合并状态：同一条可能一个平台失败、另一个平台还等人点。
          const dayTasks = live ? posts.flatMap(item => maitian?.map?.[item.id]?.tasks ?? []) : []
          const awaiting = dayTasks.filter(task => task.state === 'awaiting_user' || task.state === 'filled').length
          const failed = dayTasks.filter(task => task.state === 'failed' || task.state === 'not_logged_in').length
          const ideas = days.get(key)
          const isToday = key === today
          return (
            <div
              key={key}
              role="gridcell"
              className={`md-cal-cell ${date.getMonth() !== m ? 'is-outside' : ''} ${isToday ? 'is-today' : ''} ${over === key ? 'is-over' : ''}`}
              onDragOver={(event) => { event.preventDefault(); setOver(key) }}
              onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(o => (o === key ? null : o)) }}
              onDrop={(event) => {
                event.preventDefault()
                setOver(null)
                const id = event.dataTransfer.getData(TYPE)
                if (id) moveTo(items, id, date)
              }}
            >
              <div className="md-cal-cell-top">
                <span className="md-cal-date-wrap">
                  <span className="md-cal-date">{date.getDate()}</span>
                  {awaiting ? <span className="md-cal-flag is-await">{t('待点 {n}', { n: awaiting })}</span> : null}
                  {failed ? <span className="md-cal-flag is-failed">{t('失败 {n}', { n: failed })}</span> : null}
                </span>
                {ideas?.length || isToday ? <div className="md-cal-stamp"><Stamp list={ideas} today={isToday} label={t('{date}的灵感', { date: fmtDate(date) })} onOpen={() => openItem(ideas[0].id)} /></div> : null}
              </div>
              <div className="md-cal-posts">
                {posts.slice(0, 2).map(item => <Chip key={item.id} item={item} maitian={maitian} live={live} />)}
                {posts.length > 2 ? <span className="md-cal-more">{t('还有 {n} 条', { n: posts.length - 2 })}</span> : null}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function TrayCard({ item }) {
  const shown = displayItem(item)
  const poster = posterOf(shown)
  return (
    <button type="button" draggable className="md-tray-card" onDragStart={event => startDrag(event, item.id)} onClick={() => openItem(item.id)}>
      <span className={`md-tray-cover ${poster ? '' : 'is-type'}`}>
        {poster ? <img src={poster} alt="" loading="lazy" draggable={false} /> : <b>{item.production?.coverText ?? shown.title}</b>}
      </span>
      <span className="md-tray-title">{shown.title}</span>
    </button>
  )
}

function Rail({ items }) {
  const [over, setOver] = React.useState(false)
  const upcoming = items.filter(i => i.scheduledAt && i.status !== 'published' && new Date(i.scheduledAt) >= new Date()).sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))
  const next = upcoming[0]
  const waiting = items.filter(i => !i.scheduledAt && !i.parentId && i.status !== 'published')
  const ready = waiting.filter(i => i.production?.status === 'done').sort((a, b) => Date.parse(b.production.finishedAt ?? b.createdAt) - Date.parse(a.production.finishedAt ?? a.createdAt))
  const ideas = waiting.filter(i => i.production?.status !== 'done')
  return (
    <aside className="md-rail-col">
      {next ? (
        <button type="button" className="md-next" onClick={() => openItem(next.id)}>
          <span className="md-next-top"><span>{t('下一条')}</span><span>{relativeDay(next.scheduledAt)}</span></span>
          <b>{fmtTime(next.scheduledAt)}</b>
          <p>{displayItem(next).title}</p>
          <span className="md-next-foot">{next.platform ? `${t(next.platform)} · ` : ''}{t(STATUS_LABEL[next.status])} · {fmtDate(next.scheduledAt)}</span>
        </button>
      ) : null}
      <section
        className={`md-tile md-tray ${over ? 'is-over' : ''}`}
        aria-label={t('待排期')}
        onDragOver={(event) => { event.preventDefault(); setOver(true) }}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(false) }}
        onDrop={(event) => {
          event.preventDefault()
          setOver(false)
          const id = event.dataTransfer.getData(TYPE)
          if (id && items.find(i => i.id === id)?.scheduledAt) dispatchOps([{ op: 'schedule_item', id, scheduledAt: null }], { label: t('取消排期') })
        }}
      >
        <header className="md-tile-head"><h2>{t('待排期')}</h2><span className="md-tile-meta">{t('拖到日历上')}</span></header>
        <div className="md-tray-scroll">
          {ready.length ? (
            <>
              <h3>{t('已成稿')} <span>{ready.length}</span></h3>
              <div className="md-tray-grid">{ready.map(item => <TrayCard key={item.id} item={item} />)}</div>
            </>
          ) : null}
          <h3>{lang() === 'en' ? t('灵感（导航）') : '灵感'} <span>{ideas.length}</span></h3>
          {!ready.length && !ideas.length ? <p className="md-tray-empty">{t('记下灵感或做好稿子后，从这里拖到日历上。')}</p> : null}
          <div className="md-tray-list">
            {ideas.map(item => (
              <button type="button" key={item.id} draggable className="md-tray-item" onDragStart={event => startDrag(event, item.id)} onClick={() => openItem(item.id)}>
                <Thumb item={item} />
                <span>{item.title}</span>
              </button>
            ))}
          </div>
        </div>
      </section>
    </aside>
  )
}

export function ScheduleView() {
  useLang()
  const items = useDesk(s => s.state.items)
  const maitian = useDesk(s => s.maitian)
  return (
    <div className="md-board-page">
      <div className="md-schedule">
        <Calendar items={items} maitian={maitian} />
        <Rail items={items} />
      </div>
    </div>
  )
}

