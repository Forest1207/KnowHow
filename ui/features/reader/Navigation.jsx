import {ReaderSymbol} from './Symbol.jsx';
import {flushSync} from 'react-dom';
import {mountReact} from '../../core/react-mount.jsx';
function Outline({entries, actions}) {
  return entries.map(entry => (
    <div key={entry.key} className="reader-outline-entry">
      {entry.dest ? (
        <button
          type="button"
          title={'跳转 ' + entry.title}
          aria-label={'跳转 ' + entry.title}
          onClick={() => actions.outline(entry)}
        >
          {entry.title}
        </button>
      ) : (
        <span>{entry.title}</span>
      )}
      {entry.items.length > 0 && <Outline entries={entry.items} actions={actions} />}
    </div>
  ));
}
function Navigation({state, actions}) {
  return (
    <>
      <div className="reader-searchbar">
        <input
          type="search"
          placeholder="搜索全文"
          aria-label="搜索 PDF 文本"
          value={state.query}
          onInput={e => actions.input(e.currentTarget.value)}
          onCompositionStart={() => actions.composition(true)}
          onCompositionEnd={e => actions.composition(false, e.currentTarget.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229 && !state.composing) {
              e.preventDefault();
              actions.enter(e.shiftKey);
            }
          }}
        />
        <button
          type="button"
          title="上一个搜索结果"
          aria-label="上一个搜索结果"
          disabled={!state.hits.length}
          onClick={() => actions.jump(-1)}
        >
          <ReaderSymbol name="up" />
        </button>
        <button
          type="button"
          title="下一个搜索结果"
          aria-label="下一个搜索结果"
          disabled={!state.hits.length}
          onClick={() => actions.jump(1)}
        >
          <ReaderSymbol name="down" />
        </button>
      </div>
      <p className="reader-hint" role="status">
        {state.status}
      </p>
      <div className="reader-hit-list">
        {state.hits.map((hit, i) => (
          <button
            type="button"
            key={hit.page + ':' + i}
            aria-label="跳转搜索结果"
            title="跳转搜索结果"
            aria-current={String(i === state.hitIndex)}
            onClick={() => actions.choose(i, hit)}
          >
            {actions.pageLabel(hit.page) + ' · ' + hit.preview.slice(0, hit.previewOffset)}
            <mark className="reader-search-hit">
              {hit.preview.slice(hit.previewOffset, hit.previewOffset + hit.previewLength)}
            </mark>
            {hit.preview.slice(hit.previewOffset + hit.previewLength)}
          </button>
        ))}
      </div>
      <strong>目录</strong>
      <div className="reader-outline">
        {state.outlineStatus && <p className="reader-hint">{state.outlineStatus}</p>}
        <Outline entries={state.outline} actions={actions} />
      </div>
    </>
  );
}
export function createReaderNavigation(host, actions, current) {
  let unmount = null;
  const guarded = Object.fromEntries(
    Object.entries(actions).map(([key, fn]) => [key, (...args) => (current() ? fn(...args) : undefined)])
  );
  return {
    paint(state) {
      flushSync(() => {
        unmount = mountReact(host, <Navigation state={state} actions={guarded} />);
      });
    },
    dispose() {
      unmount?.();
      unmount = null;
    }
  };
}
