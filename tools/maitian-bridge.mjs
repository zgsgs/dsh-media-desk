#!/usr/bin/env node
// 工作台 ↔ 麦田 桥接
//   push <itemId> [platform]  生成/刷新这一期的工程目录与发布素材（所有平台一次写全），
//                             调 make-publish 生成 publish.json 并校验；platform 只决定这次跑哪个平台
//   check <itemId>            只体检：在临时目录按同一份契约生成素材并校验，不落 NAS、不碰浏览器
//   pull <itemId>             从麦田 hub.db 回读这一期的全部平台状态、链接与指标，写回 state.json
//   status                    所有已分发素材的执行状态
//   platforms                 麦田 config.json 里的平台清单（batches / auto / manual）
//
// 设计原则：工作台只做「创作层」，不碰浏览器；发布与采集全部交给麦田。
// 平台清单、谁要人点、封面比例都来自 src/platforms.js，不在这里写死。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { listPlatforms, defaultPlatform, PLATFORM_META } from '../src/platforms.js';
import { parseCheckOutput } from '../src/material.js';
import { reconcile } from '../src/tracking.js';
import { reviewPlan } from '../src/schedules.js';

const HOME = os.homedir();
const DESK = path.join(HOME, '.dsh/media-desk/state.json');
const ASSETS = path.join(HOME, '.dsh/profiles/desktop/node_modules/dsh-media-desk/assets');
const MAITIAN = process.env.MAITIAN_DIR || path.join(HOME, 'Documents/AI/mdldm-maitian');
const cfg = JSON.parse(fs.readFileSync(path.join(MAITIAN, 'config.json'), 'utf8'));
const ROOT = cfg.rootPath.replace(/^~/, HOME);
const META = path.join(HOME, '.dsh/media-desk/maitian-links.json'); // itemId → { episodeId, platform }
const PLATFORMS = listPlatforms(cfg);
const COVER_RATIO = { '4x3': 'cover-4x3.png', '3x4': 'cover-3x4.png', '16x9': 'cover-16x9.jpg' };

const slug = (s) => String(s).replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const platformName = (id) => PLATFORMS.list.find((p) => p.id === id)?.name ?? PLATFORM_META[id]?.name ?? id;
const isPlatform = (id) => Boolean(PLATFORM_META[id] || PLATFORMS.list.some((p) => p.id === id));

function loadDesk() { return JSON.parse(fs.readFileSync(DESK, 'utf8')); }
function saveDesk(s) { fs.writeFileSync(DESK, JSON.stringify(s, null, 2) + '\n'); }
function links() {
  try { return JSON.parse(fs.readFileSync(META, 'utf8')); } catch { return {}; }
}
// 兼容旧格式：links[itemId] 曾经直接是期目录名字符串（等同于 bilibili）。
function entryOf(value) {
  if (!value) return null;
  if (typeof value === 'string') return { episodeId: value, platform: 'bilibili' };
  if (value.episodeId) return { episodeId: value.episodeId, platform: value.platform || 'bilibili' };
  return null;
}

// —— 发布素材：每个平台一段，一次写全，publish.json 由麦田生成 ——

const HEADERS = {
  bilibili: '三、B站',
  xhs: '四、小红书',
  douyin: '五、抖音',
  channels: '六、视频号',
  kuaishou: '快手',
  youtube: '七、YouTube',
  x: '八、X',
  instagram: '九、Instagram',
  threads: '十一、Threads',
}

// 契约：同一份素材里，每个平台都要有标题/正文/话题，话题至少一个，标题不为空。
// 这些是本地的「有没有」检查；长度、禁引流等平台细则交给麦田的插件 validate。
const hashTags = (tags) => (tags || []).map((t) => `#${t}`).join(' ');

function sectionOf(platform, it) {
  const title = String(it.title || '').trim();
  const body = String(it.body || '').trim();
  const tags = hashTags(it.tags);
  const head = HEADERS[platform] || platform;
  const sub = (mark) => `## ${head}\n\n${mark}`;
  switch (platform) {
    case 'bilibili':
      return sub(`**标题：**\n${title}\n\n**简介：**\n${body}\n\n**标签：**\n${tags}`);
    case 'xhs':
      return sub(`**标题：**\n${title}\n\n**正文：**\n${body}\n\n${tags}`);
    case 'douyin':
    case 'kuaishou':
      return sub(`**标题：**\n${title}\n\n**正文：**\n${body}\n\n${tags}`);
    case 'channels':
      return sub(`**短标题：**\n${title}\n\n**描述：**\n${body}\n\n${tags}`);
    case 'youtube':
      return sub(`**标题：**\n${title}\n\n**简介：**\n${body}\n\n**标签：**\n${(it.tags || []).join(', ')}`);
    case 'x':
    case 'instagram':
    case 'threads':
      return sub(`${title}\n\n${body}`.trim());
    default:
      return sub(`**标题：**\n${title}\n\n**正文：**\n${body}\n\n${tags}`);
  }
}

/** 素材 md：标题 + 序号 + 所有平台段落（自有站点 zsz 不进本仓库默认清单）。 */
function materialMd(it, platforms) {
  const head = `# ${String(it.title || '').trim()}\n\n> 序号：1\n\n`;
  return head + platforms.map((id) => sectionOf(id, it)).join('\n\n') + '\n';
}

function coverRatios(platforms) {
  return [...new Set(platforms.map((id) => PLATFORMS.list.find((p) => p.id === id)?.cover || PLATFORM_META[id]?.cover).filter(Boolean))];
}

function writeCover(poster, dir, ratio) {
  const out = COVER_RATIO[ratio];
  if (!out) return;
  const tmp = path.join(dir, `_crop-${ratio}.png`);
  const size = { '4x3': ['405', '540', '810', '1080'], '3x4': ['720', '540', '1080', '810'], '16x9': ['304', '540', '1080', '608'] }[ratio];
  execFileSync('sips', ['-c', size[0], size[1], poster, '--out', tmp], { stdio: 'ignore' });
  if (ratio === '16x9') execFileSync('sips', ['-z', size[3], size[2], '-s', 'format', 'jpeg', tmp, '--out', path.join(dir, '封面', out)], { stdio: 'ignore' });
  else execFileSync('sips', ['-z', size[3], size[2], tmp, '--out', path.join(dir, '封面', out)], { stdio: 'ignore' });
  fs.rmSync(tmp, { force: true });
}

function resolveAsset(p) {
  const cand = [path.join(HOME, '.dsh', p || ''), path.join(ASSETS, path.basename(p || ''))];
  return cand.find((c) => fs.existsSync(c));
}

/** 素材体检：把契约写进临时目录跑一遍麦田的 make-publish，拿真实的 errors / warnings。 */
function check(itemId) {
  const s = loadDesk();
  const it = s.items.find((x) => x.id === itemId);
  if (!it) throw new Error(`找不到素材 ${itemId}`);
  const src = resolveAsset(it.media?.src);
  const poster = resolveAsset(it.media?.poster) || src;
  if (!src) throw new Error(`素材文件不存在：${it.media?.src}`);
  if (!poster) throw new Error('封面海报不存在');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-check-'));
  try {
    fs.mkdirSync(path.join(dir, '封面'), { recursive: true });
    fs.symlinkSync(src, path.join(dir, '成片.mp4'));
    for (const ratio of coverRatios(PLATFORMS.list.map((p) => p.id))) writeCover(poster, dir, ratio);
    const mdPath = path.join(dir, '发布素材.md');
    fs.writeFileSync(mdPath, materialMd(it, PLATFORMS.list.map((p) => p.id)));
    let out = '';
    let code = 0;
    try {
      out = execFileSync('node', [path.join(MAITIAN, 'src/make-publish.mjs'), mdPath, dir], { encoding: 'utf8' });
    } catch (error) {
      out = String(error.stdout || '') + String(error.stderr || '');
      code = Number(error.status || 1);
    }
    const parsed = parseCheckOutput(out);
    let publish = null;
    try { publish = JSON.parse(fs.readFileSync(path.join(dir, 'publish.json'), 'utf8')); } catch {}
    return {
      ok: code === 0 && parsed.errors.length === 0,
      code,
      platforms: publish ? Object.keys(publish.platforms || {}) : [],
      covers: publish ? Object.keys(publish.covers || {}) : [],
      schedule: publish?.schedule || null,
      errors: parsed.errors,
      warnings: parsed.warnings,
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function push(itemId, platformArg) {
  const s = loadDesk();
  const it = s.items.find((x) => x.id === itemId);
  if (!it) throw new Error(`找不到素材 ${itemId}`);
  const platform = platformArg && isPlatform(platformArg) ? platformArg : defaultPlatform(PLATFORMS.list);

  const src = resolveAsset(it.media?.src);
  if (!src) throw new Error(`素材文件不存在：${it.media?.src}`);
  const poster = resolveAsset(it.media?.poster) || src;
  if (!poster) throw new Error('封面海报不存在');

  const L = links();
  const old = entryOf(L[itemId]);
  const date = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  const episodeId = old?.episodeId || `${date}-${slug(it.title)}`;
  const dir = path.join(ROOT, episodeId);
  fs.mkdirSync(path.join(dir, '封面'), { recursive: true });

  if (!fs.existsSync(path.join(dir, '成片.mp4'))) fs.copyFileSync(src, path.join(dir, '成片.mp4'));
  for (const ratio of coverRatios(PLATFORMS.list.map((p) => p.id))) {
    const name = COVER_RATIO[ratio];
    if (name && !fs.existsSync(path.join(dir, '封面', name))) writeCover(poster, dir, ratio);
  }

  const mdPath = path.join(dir, '发布素材.md');
  fs.writeFileSync(mdPath, materialMd(it, PLATFORMS.list.map((p) => p.id)));

  let out = '';
  let code = 0;
  try {
    out = execFileSync('node', [path.join(MAITIAN, 'src/make-publish.mjs'), mdPath, dir], { encoding: 'utf8' });
  } catch (error) {
    out = String(error.stdout || '') + String(error.stderr || '');
    code = Number(error.status || 1);
  }
  const parsed = parseCheckOutput(out);
  L[itemId] = { episodeId, platform };
  fs.mkdirSync(path.dirname(META), { recursive: true });
  fs.writeFileSync(META, JSON.stringify(L, null, 2) + '\n');
  if (code !== 0 || parsed.errors.length) throw new Error(out);
  return { dir, episodeId, platform, platformName: platformName(platform), platforms: PLATFORMS.list.map((p) => p.id), warnings: parsed.warnings, out };
}

function openDb() {
  return new DatabaseSync(path.join(MAITIAN, 'data/hub.db'));
}

function pull(itemId) {
  const entry = entryOf(links()[itemId]);
  if (!entry) throw new Error(`没有 ${itemId} 的发布记录，先 push`);
  const db = openDb();
  let tasks = [];
  let rows = [];
  try { tasks = db.prepare('select platform,state,detail,url,published_at from tasks where episode_id=?').all(entry.episodeId); } catch {}
  try { rows = db.prepare('select day,platform,views,likes,comments,favorites,shares from metrics where episode_id=? order by day').all(entry.episodeId); } catch {}
  if (!tasks.length) throw new Error(`麦田没有 ${entry.episodeId} 的任务记录`);

  const s = loadDesk();
  const it = s.items.find((x) => x.id === itemId);
  const byPlatform = Object.fromEntries(tasks.map((t) => [t.platform, t]));
  // 任一平台已发布就算这条已发布；否则取最靠前的「要人动手/异常」状态
  const rank = ['failed', 'not_logged_in', 'awaiting_user', 'filled', 'running', 'published'];
  const worst = tasks.map((t) => t.state).sort((a, b) => rank.indexOf(b) - rank.indexOf(a))[0];
  it.dispatch = { episodeId: entry.episodeId, platforms: Object.fromEntries(tasks.map((t) => [t.platform, { state: t.state, detail: t.detail || '', url: t.url || '' }])) };
  if (tasks.some((t) => t.state === 'published')) it.status = 'published';
  else if (worst) it.status = worst;
  it.url = tasks.find((t) => t.url)?.url || it.url;
  it.platform = tasks.filter((t) => t.url).map((t) => platformName(t.platform)).join('、') || platformName(entry.platform);
  const published = tasks.find((t) => t.published_at);
  if (published && !it.publishedAt) it.publishedAt = published.published_at;

  // 对账：计划时间取 publish.json 的 schedule，没有就用工作台排队时间
  let pj = null;
  try { pj = JSON.parse(fs.readFileSync(path.join(ROOT, entry.episodeId, 'publish.json'), 'utf8')); } catch {}
  const expected = pj?.schedule || it.scheduledAt || published?.published_at || null;
  it.reconcile = reconcile(expected, tasks);

  s.metrics = (s.metrics || []).filter((m) => m.itemId !== itemId);
  for (const row of rows) {
    s.metrics.push({
      id: `mt_${itemId}_${row.platform}_${row.day}`,
      itemId,
      platform: platformName(row.platform),
      date: `${row.day}T00:00:00.000Z`,
      views: row.views || 0,
      likes: row.likes || 0,
      comments: row.comments || 0,
      shares: row.shares || 0,
      saves: row.favorites || 0,
    });
  }
  saveDesk(s);
  return {
    episodeId: entry.episodeId,
    task: byPlatform[entry.platform] || tasks[0],
    tasks,
    metrics: rows.slice(-1)[0] || null,
    reconcile: it.reconcile,
    plan: reviewPlan(it.publishedAt, it.reviews),
  };
}

function statusAll() {
  const L = links();
  const db = openDb();
  const out = {};
  for (const [itemId, value] of Object.entries(L)) {
    const entry = entryOf(value);
    if (!entry) continue;
    let tasks = [];
    let metrics = [];
    try { tasks = db.prepare('select platform,state,detail,url,published_at from tasks where episode_id=?').all(entry.episodeId); } catch {}
    try { metrics = db.prepare('select day,platform,views,likes,comments,favorites,shares from metrics where episode_id=? order by day').all(entry.episodeId); } catch {}
    out[itemId] = { episodeId: entry.episodeId, platform: entry.platform, tasks, metrics };
  }
  return out;
}

const [cmd, id, platformArg] = process.argv.slice(2);
try {
  if (cmd === 'push') console.log(JSON.stringify(push(id, platformArg), null, 2));
  else if (cmd === 'check') console.log(JSON.stringify(check(id), null, 2));
  else if (cmd === 'pull') console.log(JSON.stringify(pull(id), null, 2));
  else if (cmd === 'status') console.log(JSON.stringify(statusAll()));
  else if (cmd === 'platforms') console.log(JSON.stringify(PLATFORMS));
  else { console.error('用法：node tools/maitian-bridge.mjs push|check|pull|status|platforms <itemId> [platform]'); process.exit(2); }
} catch (e) { console.error('❌ ' + e.message); process.exit(1); }
