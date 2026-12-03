const text = value => String(value ?? '').trim();
const doiKey = value => text(value).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '').toLowerCase();

export function findReference(items, reference, {includeDeleted = false} = {}) {
  const doi = doiKey(reference.doi), pmid = text(reference.pmid), title = text(reference.title).toLowerCase();
  const matches = (items || []).filter(item => {
    if (doi) return doiKey(item.doi) === doi;
    if (pmid) return text(item.pmid) === pmid;
    return title && text(item.title).toLowerCase() === title;
  });
  return matches.find(item => !item.deletedAt) || (includeDeleted ? matches[0] : undefined);
}

export function referencesRIS(references) {
  const lines = [], clean = value => text(value).replace(/[\r\n]+/g, ' ');
  for (const ref of references || []) {
    lines.push('TY  - JOUR');
    const field = (tag, value) => { if (clean(value)) lines.push(tag + '  - ' + clean(value)); };
    field('TI', ref.title);
    const authors = text(ref.authors);
    const names = authors.includes(';') ? authors.split(/\s*;\s*/) : text(ref.id).startsWith('crossref-') ? [authors] : authors.split(/,\s*/);
    for (const author of names) field('AU', author);
    for (const [tag, key] of [['T2','journal'],['PY','year'],['VL','volume'],['IS','issue'],['SP','pages'],['DO','doi'],['UR','url']]) field(tag, ref[key]);
    lines.push('ER  - ', '');
  }
  return lines.join('\r\n');
}

export function createReferenceActions(runtime) {
  let pending = false;
  async function importReferenceToLibrary(reference, detail) {
    const {session, workspace} = runtime;
    if (pending || workspace.busy || session.expired || !workspace.data) return false;
    const data = {...reference};
    for (const [key, value] of Object.entries(detail || {})) {
      if (value != null && (typeof value !== 'string' || value.trim())) data[key] = value;
    }
    const duplicate = findReference(workspace.data.items, data, {includeDeleted:true});
    if (duplicate) {
      runtime.revealLibraryItem(duplicate.id);
      runtime.notify(duplicate.deletedAt ? '文献已在回收站中，可恢复后使用' : '文献已在文库中');
      return true;
    }
    const doi = doiKey(data.doi), pmid = text(data.pmid);
    const url = text(data.url) || (doi ? 'https://doi.org/' + doi : pmid ? 'https://pubmed.ncbi.nlm.nih.gov/' + pmid + '/' : '');
    if (!url) { runtime.notify('该参考文献缺少原文链接，无法加入', true); return false; }
    const owner = session.user?.id, epoch = session.epoch, navigation = runtime.libraryNavigationKey();
    const collection = runtime.route.collection;
    const item = {
      id:runtime.uid(), title:text(data.title) || '未命名文献', authors:text(data.authors), date:text(data.year),
      type:'journal-article', doi, url, abstract:text(data.abstract), journal:text(data.journal), pmid,
      note:'', tags:[], collectionIds:workspace.data.collections.some(entry => entry.id === collection) ? [collection] : [],
      links:[], attachments:[], versions:[], provenance:{source:'reference', retrievedAt:new Date().toISOString()}, ai:{status:'not_connected'}
    };
    const next = runtime.clone(workspace.data);
    next.items.unshift(item);
    pending = true;
    try {
      const saved = await runtime.mutate(next, '已加入文库');
      if (!saved || session.expired || session.user?.id !== owner || session.epoch !== epoch) return false;
      if (navigation === runtime.libraryNavigationKey()) runtime.revealLibraryItem(item.id);
      return true;
    } finally { pending = false; }
  }
  function exportReferencesRIS(references, item) {
    const content = referencesRIS(references);
    if (!content) return;
    const url = URL.createObjectURL(new Blob([content], {type:'text/plain;charset=utf-8'}));
    const anchor = runtime.el('a');
    anchor.href = url;
    anchor.download = (text(item?.title) || 'references').replace(/[\\/:*?"<>|]/g, '_').slice(0,80) + '.ris';
    try { document.body.append(anchor); anchor.click(); }
    finally { anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  return {importReferenceToLibrary, exportReferencesRIS};
}
