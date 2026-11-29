#!/usr/bin/env node
// 工作台 ↔ 麦田 桥接
//   push <itemId> [platform]  从 ~/.dsh/media-desk/state.json 取一条素材，生成/追加麦田工程目录与发布素材，
//                             再调 make-publish 生成 publish.json 并校验（平台默认取麦田 manual 的第一个）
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

const HOME = os.homedir();
const DESK = path.join(HOME, '.dsh/media-desk/state.json');
const ASSETS = path.join(HOME, '.dsh/profiles/desktop/node_modules/dsh-media-desk/assets');
const MAITIAN = process.env.MAITIAN_DIR || path.join(HOME, 'Documents/AI/mdldm-maitian');
const cfg = JSON.parse(fs.readFileSync(path.join(MAITIAN, 'config.json'), 'utf8'));
const ROOT = cfg.rootPath.replace(/^~/, HOME);
const META = path.join(HOME, '.dsh/media-desk/maitian-links.json'); // itemId → { episodeId, platform }
const PLATFORMS = listPlatforms(cfg);

const slug = (s) => String(s).replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const platformName = (id) => PLATFORMS.list.find((p) => p.id === id)?.name ?? PLATFORM_META[id]?.name ?? id;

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

// —— 发布素材：每个平台一段，追加写进同一份 md，publish.json 由麦田生成 ——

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
  zsz: '自有站点',
}

const hashTags = (tags) => (tags || []).map((t) => `#${t}`).join(' ');

function sectionOf(platform, it) {
  const title = it.title || '';
  const body = it.body || '';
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
    case 'zsz':
      return sub(`${title}\n\n${body}`.trim());
    default:
      return sub(`**标题：**\n${title}\n\n**正文：**\n${body}\n\n${tags}`);
  }
}

/** 把某个平台的段落插进 md：同名段落替换，没有就追加。 */
function upsertSection(md, platform, section) {
  const head = HEADERS[platform] || platform;
  const chunks = md.split(/\n(?=## )/);
  const keep = [];
  let replaced = false;
  for (const chunk of chunks) {
    const m = chunk.match(/^## (?:[一二三四五六七八九十〇]+、)?(.+)\n?/);
    if (m && (m[1].trim() === head || m[1].trim() === platform)) {
      if (!replaced) { keep.push(section); replaced = true; }
      continue;
    }
    keep.push(chunk);
  }
  if (!replaced) keep.push(section);
  return keep.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

function writeCover(poster, dir, ratio) {
  const out = { '4x3': 'cover-4x3.png', '3x4': 'cover-3x4.png', '16x9': 'cover-16x9.jpg' }[ratio];
  if (!out) return;
  const tmp = path.join(dir, `_crop-${ratio}.png`);
  const size = { '4x3': ['405', '540', '810', '1080'], '3x4': ['720', '540', '1080', '810'], '16x9': ['304', '540', '1080', '608'] }[ratio];
  execFileSync('sips', ['-c', size[0], size[1], poster, '--out', tmp], { stdio: 'ignore' });
  if (ratio === '16x9') execFileSync('sips', ['-z', size[3], size[2], '-s', 'format', 'jpeg', tmp, '--out', path.join(dir, '封面', out)], { stdio: 'ignore' });
  else execFileSync('sips', ['-z', size[3], size[2], tmp, '--out', path.join(dir, '封面', out)], { stdio: 'ignore' });
  fs.rmSync(tmp, { force: true });
}

function push(itemId, platformArg) {
  const s = loadDesk();
  const it = s.items.find((x) => x.id === itemId);
  if (!it) throw new Error(`找不到素材 ${itemId}`);
  const platform = platformArg && PLATFORM_META[platformArg] ? platformArg : defaultPlatform(PLATFORMS.list);

  const resolve = (p) => {
    const cand = [path.join(HOME, '.dsh', p || ''), path.join(ASSETS, path.basename(p || ''))];
    return cand.find((c) => fs.existsSync(c));
  };
  const src = resolve(it.media?.src);
  if (!src) throw new Error(`素材文件不存在：${it.media?.src}`);

  const L = links();
  const old = entryOf(L[itemId]);
  const date = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  const episodeId = old?.episodeId || `${date}-${slug(it.title)}`;
  const dir = path.join(ROOT, episodeId);
  fs.mkdirSync(path.join(dir, '封面'), { recursive: true });

  if (!fs.existsSync(path.join(dir, '成片.mp4'))) fs.copyFileSync(src, path.join(dir, '成片.mp4'));

  const poster = resolve(it.media?.poster) || resolve(it.media?.src);
  if (!poster) throw new Error('封面海报不存在');
  const ratio = PLATFORMS.list.find((p) => p.id === platform)?.cover || PLATFORM_META[platform]?.cover || '4x3';
  writeCover(poster, dir, ratio);

  const mdPath = path.join(dir, '发布素材.md');
  const head = `# ${it.title}\n\n> 序号：1\n\n`;
  const base = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, 'utf8') : head;
  fs.writeFileSync(mdPath, upsertSection(base, platform, sectionOf(platform, it)));

  const out = execFileSync('node', [path.join(MAITIAN, 'src/make-publish.mjs'), mdPath, dir], { encoding: 'utf8' });
  const ok = /✅ 校验通过/.test(out);
  L[itemId] = { episodeId, platform };
  fs.mkdirSync(path.dirname(META), { recursive: true });
  fs.writeFileSync(META, JSON.stringify(L, null, 2) + '\n');
  if (!ok) throw new Error(out);
  return { dir, episodeId, platform, platformName: platformName(platform), out };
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
  return { episodeId: entry.episodeId, task: byPlatform[entry.platform] || tasks[0], tasks, metrics: rows.slice(-1)[0] || null };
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
  else if (cmd === 'pull') console.log(JSON.stringify(pull(id), null, 2));
  else if (cmd === 'status') console.log(JSON.stringify(statusAll()));
  else if (cmd === 'platforms') console.log(JSON.stringify(PLATFORMS));
  else { console.error('用法：node tools/maitian-bridge.mjs push|pull|status|platforms <itemId> [platform]'); process.exit(2); }
} catch (e) { console.error('❌ ' + e.message); process.exit(1); }
