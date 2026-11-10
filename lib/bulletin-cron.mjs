import {validate, createLinkedAttachment} from './pkm.mjs';
import {latestTopJournalArticles} from './top-journals.mjs';
import {fetchWechatFeed} from './wechat-feed.mjs';
import {importWechatArticle} from './wechat-article.mjs';
import {beginWorkspaceOperation,endWorkspaceOperation} from './workspace-operations.mjs';
import {readWorkspace,writeWorkspace} from './workspace-store.mjs';

const MAX_OWNERS = 10;

function topItem(candidate, label, now) {
 return {
  id: crypto.randomUUID(), title: candidate.title || '未命名文献', authors: String(candidate.authors || ''),
  date: String(candidate.date || ''), type: 'journal-article', doi: String(candidate.doi || ''),
  url: String(candidate.url || ''), abstract: String(candidate.abstract || ''), journal: String(candidate.journal || ''),
  note: '', tags: label ? [label] : [], collectionIds: [], links: [], attachments: [], versions: [],
  provenance: {source: 'top-journal', retrievedAt: now}, ai: {status: 'not_connected'}
 };
}
function wechatItem(article, label, now) {
 return {
  id: crypto.randomUUID(), title: article.title, authors: article.account, date: article.date, type: 'webpage',
  doi: '', url: article.url, abstract: String(article.summary || article.content || '').slice(0, 300),
  note: String(article.content || '').slice(0, 100000), journal: '',
  tags: label ? [label] : [], collectionIds: [], links: [],
  attachments: [createLinkedAttachment({url: article.url, name: '公众号原文', createdAt: now})],
  versions: [], provenance: {source: 'wechat', retrievedAt: now}, ai: {status: 'not_connected'}
 }
}

export async function runBulletinCron(db, {fetchImpl = fetch, maxOwners = MAX_OWNERS} = {}) {
 const rows = (await db.prepare('SELECT owner FROM workspaces ORDER BY updated_at DESC LIMIT ?').bind(maxOwners).all()).results || [];
 const summary = {owners: 0, updated: 0, added: 0, skipped: 0, details: []};
 for (const row of rows) {
  let operation;
  try { operation = await beginWorkspaceOperation(db, row.owner); }
  catch (error) {
   if (error.status !== 409) throw error;
   summary.skipped++; summary.details.push({owner: row.owner, added: 0, conflict: true}); continue;
  }
  try {
   let current;
   try { current = await readWorkspace(db, row.owner); } catch { summary.skipped++; continue; }
   const {state, revision} = current;
   const config = state?.autoBulletin;
   if (!config || config.enabled === false || !Array.isArray(state.items)) { summary.skipped++; continue; }
   summary.owners++;
   const now = new Date().toISOString();
   const existingDois = new Set(state.items.map(item => String(item.doi || '').toLowerCase()).filter(Boolean));
   const existingUrls = new Set(state.items.map(item => String(item.url || '')).filter(Boolean));
   const additions = [];
   let label = '';
   try {
    const result = await latestTopJournalArticles(config.field, {days: config.days, rows: 5, fetchImpl});
    label = result.label || config.field;
    for (const candidate of (result.items || []).slice(0, 30)) {
     const doi = String(candidate.doi || '').toLowerCase();
     if (!doi || existingDois.has(doi) || existingUrls.has(candidate.url)) continue;
     existingDois.add(doi); existingUrls.add(candidate.url); additions.push(topItem(candidate, label, now));
    }
   } catch {}
   label = label || config.field || '';
   for (const feed of (Array.isArray(config.feeds) ? config.feeds : []).slice(0, 3)) {
    if (!feed?.url) continue;
    try {
     const parsed = await fetchWechatFeed(feed.url, {fetchImpl});
     for (const entry of (parsed.items || []).slice(0, 2)) {
      if (!entry.url || existingUrls.has(entry.url)) continue;
      try {
       const article = await importWechatArticle(entry.url, {fetchImpl});
       if (existingUrls.has(article.url)) continue;
       existingUrls.add(article.url); additions.push(wechatItem(article, label, now));
      } catch {}
     }
    } catch {}
   }
   if (!additions.length) { summary.skipped++; summary.details.push({owner: row.owner, added: 0}); continue; }
   const next = {...state, autoBulletin: {...config, lastRun: now.slice(0, 10)}, items: [...additions, ...state.items]};
   try { validate(next); } catch { summary.skipped++; continue; }
   try { await writeWorkspace(db, row.owner, next, revision, operation); }
   catch (error) {
    if (error.status !== 409) throw error;
    summary.skipped++; summary.details.push({owner: row.owner, added: 0, conflict: true}); continue;
   }
   summary.updated++; summary.added += additions.length; summary.details.push({owner: row.owner, added: additions.length});
  } finally { await endWorkspaceOperation(db, operation); }
 }
 return summary;
}
