import {searchTerms} from '../../core/search.mjs';
import {searchResults, resultId, resultKey} from './model.js';
import {mountSearchResults} from './Results.jsx';

export function createSearchController(host) {
  let index = 0,
    results = [],
    scope = '',
    composing = false;
  const dialog = host.$('#searchDialog'),
    input = host.$('#searchInput');
  const currentScope = () => `${host.session.epoch}:${host.session.user?.id}:${host.session.expired}`;
  function openResult(result) {
    if (scope !== currentScope() || host.session.expired || !host.workspace.data) return;
    // Recheck existence when a document was removed while the search window was open.
    const fresh = searchResults(
      input.value,
      host.liveItems(),
      host.workspace.data.topics,
      host.workspace.data.notes
    );
    if (!fresh.some(item => resultKey(item) === resultKey(result))) {
      render();
      return;
    }
    dialog.close();
    if (result.kind === 'topic') host.openTopic(result.id);
    else if (result.kind === 'note') host.openNote(result.id);
    else host.openItem(result.id);
  }
  function render(refresh = true) {
    if (refresh)
      results =
        host.workspace.data && !host.session.expired
          ? searchResults(
              input.value,
              host.liveItems(),
              host.workspace.data.topics,
              host.workspace.data.notes
            )
          : [];
    index = Math.max(0, Math.min(index, results.length - 1));
    if (results[index]) input.setAttribute('aria-activedescendant', resultId(results[index]));
    else input.removeAttribute('aria-activedescendant');
    mountSearchResults(host.$('#searchResults'), {
      results,
      index,
      terms: searchTerms(input.value),
      recent: !input.value.trim(),
      icons: host.icons,
      onOpen: openResult
    });
  }
  function open() {
    if (!host.workspace.data || host.session.expired) return;
    scope = currentScope();
    input.value = '';
    index = 0;
    composing = false;
    render();
    if (!dialog.open) dialog.showModal();
    input.setAttribute('aria-expanded', 'true');
    input.focus();
  }
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-controls', 'searchResults');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.oninput = () => {
    index = 0;
    render();
  };
  input.addEventListener('compositionstart', () => {
    composing = true;
  });
  input.addEventListener('compositionend', () => {
    composing = false;
  });
  input.addEventListener('keydown', event => {
    if (composing || event.isComposing || event.keyCode === 229) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!results.length) return;
      index = (index + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
      render(false);
    } else if (event.key === 'Enter' && results[index]) {
      event.preventDefault();
      openResult(results[index]);
    }
  });
  dialog.addEventListener('close', () => {
    input.setAttribute('aria-expanded', 'false');
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  host.$('#quickSearch').onclick = open;
  return {open};
}
