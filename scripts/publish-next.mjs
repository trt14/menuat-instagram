// Publishes the next unpublished post from posts.json to Instagram.
// Runs daily from .github/workflows/publish.yml. No dependencies (Node 20+).
//
// Env:
//   IG_ACCESS_TOKEN  (secret)  long-lived Instagram token
//   IG_USER_ID                 Instagram account id, default "me" (the token's own account)
//   IG_API_BASE                default https://graph.instagram.com/v21.0
//   DAILY_LIMIT                posts of this series per Saudi day, default 1
//   DRY_RUN                    "true" = only print what would be posted
//   PUBLISH_WINDOW             Saudi-time window posts may go out in, default "19:45-23:00"
//   IGNORE_WINDOW              "true" = post now, whatever the time (manual runs only)
//   IMAGE_BASE_URL             default raw GitHub URL of this repo's main branch

import { readFile, appendFile } from 'node:fs/promises';

// Tolerate a pasted token with spaces, line breaks or quotes around it.
const TOKEN = String(process.env.IG_ACCESS_TOKEN || '').replace(/[\s"'`]/g, '');
// A Facebook Login token (EAA…) only works on graph.facebook.com, with the Instagram account id.
const FB_TOKEN = TOKEN.startsWith('EAA');
const USER = process.env.IG_USER_ID || (FB_TOKEN ? '17841461616906514' : 'me');
const API = (process.env.IG_API_BASE ||
  (FB_TOKEN ? 'https://graph.facebook.com/v21.0' : 'https://graph.instagram.com/v21.0')).replace(/\/$/, '');
const LIMIT = Number(process.env.DAILY_LIMIT || 1);
const DRY = process.env.DRY_RUN === 'true';
const WINDOW = process.env.PUBLISH_WINDOW || '19:45-23:00';
const IGNORE_WINDOW = process.env.IGNORE_WINDOW === 'true';
const IMG_BASE = (process.env.IMAGE_BASE_URL ||
  'https://raw.githubusercontent.com/trt14/menuat-instagram/main').replace(/\/$/, '');

if (!TOKEN) fail('IG_ACCESS_TOKEN must be set (repository secret).');
for (const ev of ['unhandledRejection', 'uncaughtException']) process.on(ev, (e) => fail(e?.message || String(e)));
console.log(`Token: ${TOKEN.length} chars, starts with "${TOKEN.slice(0, 4)}…"; API ${API}; account ${USER}`);

const firstLine = (s) => String(s || '').split('\n')[0].trim();
// Saudi calendar day (UTC+3, no DST)
const riyadhDay = (d) => new Date(new Date(d).getTime() + 3 * 3600e3).toISOString().slice(0, 10);

// GitHub often starts scheduled runs hours late (posts went out after midnight),
// so a run only publishes inside the evening window; runs outside it do nothing.
const toMin = (hm) => { const [h, m] = hm.trim().split(':').map(Number); return h * 60 + (m || 0); };
const [winFrom, winTo] = WINDOW.split('-').map(toMin);
const nowRiyadh = new Date(Date.now() + 3 * 3600e3);
const nowMin = nowRiyadh.getUTCHours() * 60 + nowRiyadh.getUTCMinutes();
const nowHM = nowRiyadh.toISOString().slice(11, 16);
if (!IGNORE_WINDOW && !(nowMin >= winFrom && nowMin <= winTo)) {
  await summary(`It is ${nowHM} Saudi time, outside the posting window ${WINDOW}. Nothing published.`);
  process.exit(0);
}

function fail(msg) {
  console.error('::error::' + msg);
  process.exit(1);
}

async function summary(text) {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, text + '\n');
}

async function api(path, params = {}, method = 'GET') {
  const url = new URL(path.startsWith('http') ? path : `${API}/${path}`);
  const body = new URLSearchParams({ ...params, access_token: TOKEN });
  let res;
  if (method === 'GET') {
    for (const [k, v] of body) if (!url.searchParams.has(k)) url.searchParams.set(k, v);
    res = await fetch(url);
  } else {
    res = await fetch(url, { method, body });
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const e = json.error || {};
    throw new Error(`${method} ${url.pathname}: ${res.status} ${e.message || ''} (code ${e.code ?? '-'})`);
  }
  return json;
}

async function withRetry(label, fn) {
  try {
    return await fn();
  } catch (e) {
    console.warn(`${label} failed, retrying once: ${e.message}`);
    await new Promise((r) => setTimeout(r, 5000));
    return fn();
  }
}

async function allMedia() {
  const out = [];
  let next = `${USER}/media`;
  let params = { fields: 'id,caption,timestamp,media_type', limit: '100' };
  while (next) {
    const page = await withRetry('List media', () => api(next, params));
    out.push(...(page.data || []));
    next = page.paging?.next || null;
    params = {};
  }
  return out;
}

async function waitFinished(id) {
  for (let i = 0; i < 30; i++) {
    const { status_code } = await api(id, { fields: 'status_code' });
    if (status_code === 'FINISHED') return;
    if (status_code === 'ERROR' || status_code === 'EXPIRED') throw new Error(`Container ${id}: ${status_code}`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error(`Container ${id} not ready after 90 s`);
}

const posts = JSON.parse(await readFile(new URL('../posts.json', import.meta.url), 'utf8'));
const seriesLines = new Set(posts.map((p) => firstLine(p.caption)));

const images = (await allMedia()).filter((m) => m.media_type === 'IMAGE');
const published = new Set(images.map((m) => firstLine(m.caption)));

const nextIdx = posts.findIndex((p) => !published.has(firstLine(p.caption)));
if (nextIdx === -1) {
  await summary(`All ${posts.length} posts are published. Add new ones to posts.json.`);
  process.exit(0);
}

const today = riyadhDay(Date.now());
const todayCount = images.filter(
  (m) => seriesLines.has(firstLine(m.caption)) && riyadhDay(m.timestamp) === today
).length;
if (todayCount >= LIMIT) {
  await summary(`Already ${todayCount} post(s) today (${today}, Saudi time); limit ${LIMIT}. Nothing published.`);
  process.exit(0);
}

const post = posts[nextIdx];
const imageUrl = `${IMG_BASE}/${post.image}`;
if (DRY) {
  await summary(`DRY RUN: would publish #${nextIdx + 1} (${post.image}): ${firstLine(post.caption)}`);
  process.exit(0);
}

try {
  const { id: creation } = await withRetry('Create container', () =>
    api(`${USER}/media`, { image_url: imageUrl, caption: post.caption }, 'POST')
  );
  await waitFinished(creation);
  const { id: mediaId } = await withRetry('Publish', async () => {
    // A publish that timed out may still have gone through: never post twice.
    const again = (await allMedia()).some(
      (m) => m.media_type === 'IMAGE' && firstLine(m.caption) === firstLine(post.caption)
    );
    if (again) return { id: null };
    return api(`${USER}/media_publish`, { creation_id: creation }, 'POST');
  });
  let link = '';
  if (mediaId) link = (await api(mediaId, { fields: 'permalink' }).catch(() => ({}))).permalink || '';
  await summary(`Published #${nextIdx + 1} (${post.image}): ${firstLine(post.caption)} ${link}`);
} catch (e) {
  fail(`Publishing #${nextIdx + 1} (${post.image}) failed: ${e.message}`);
}

// Keep the long-lived token alive (Instagram Login tokens last 60 days from the last refresh).
if (API.includes('graph.instagram.com')) {
  try {
    const r = await api('https://graph.instagram.com/refresh_access_token', { grant_type: 'ig_refresh_token' });
    console.log(`Token refreshed, valid for ${Math.round((r.expires_in || 0) / 86400)} more days.`);
  } catch (e) {
    console.warn('::warning::Token refresh failed: ' + e.message);
  }
}
