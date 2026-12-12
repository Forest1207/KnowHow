import {useLayoutEffect, useRef} from 'react';
import {mountReact} from '../../core/react-mount.jsx';
import {searchHitRanges} from '../../core/search.mjs';
import {resultId, resultKey} from './model.js';

function Highlight({value, terms, className}) {
  const text = String(value ?? ''),
    parts = [];
  let end = 0;
  for (const [start, next] of searchHitRanges(text, terms)) {
    parts.push(
      text.slice(end, start),
      <mark className="search-hit" key={start}>
        {text.slice(start, next)}
      </mark>
    );
    end = next;
  }
  return (
    <span className={className}>
      {parts}
      {text.slice(end)}
    </span>
  );
}
function Results({results, index, terms, recent, icons, onOpen}) {
  const active = useRef(null);
  useLayoutEffect(() => {
    active.current?.scrollIntoView?.({block: 'nearest'});
  }, [index, results]);
  return (
    <>
      {recent && results.length > 0 && (
        <div className="search-section" role="presentation">
          最近
        </div>
      )}
      {!results.length && (
        <p className="search-empty" role="status">
          {recent ? '暂无资料' : '没有找到匹配内容'}
        </p>
      )}
      {results.map((result, i) => (
        <button
          type="button"
          key={resultKey(result)}
          id={resultId(result)}
          ref={i === index ? active : null}
          className={'search-row' + (i === index ? ' active' : '')}
          role="option"
          aria-selected={i === index}
          tabIndex={-1}
          onClick={() => onOpen(result)}
        >
          <span
            className="row-icon"
            aria-hidden="true"
            dangerouslySetInnerHTML={{
              __html:
                icons[result.kind === 'topic' ? 'topics' : result.kind === 'note' ? 'notes' : 'library'] || ''
            }}
          />
          <span className="search-text">
            <Highlight className="search-title" value={result.title} terms={terms} />
            {result.meta && <Highlight className="search-meta" value={result.meta} terms={terms} />}
            {result.hit && <Highlight className="search-hit-context" value={result.hit} terms={terms} />}
          </span>
        </button>
      ))}
    </>
  );
}
export function mountSearchResults(container, props) {
  return mountReact(container, <Results {...props} />);
}
