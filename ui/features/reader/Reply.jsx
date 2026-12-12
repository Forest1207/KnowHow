import {noteBlocks, noteFenceEnd, noteFenceStart, noteLineType, noteListLine} from '../notes/markdown.mjs';

// Reuse the note block grammar, but never turn model output into HTML, links or external images.
function cells(line) {
  const values = [];
  const row = line.trim().replace(/^\||(?<!\\)\|$/g, '');
  let start = 0;
  for (const match of row.matchAll(/`[^`]*`|\\\||\|/g)) {
    if (match[0] !== '|') continue;
    values.push(row.slice(start, match.index).trim());
    start = match.index + 1;
  }
  values.push(row.slice(start).trim());
  return values.map(value => value.replace(/\\\|/g, '|'));
}

function table(lines, inline, key) {
  if (!lines[1]?.includes('|') || !lines[0].includes('|')) return null;
  const [head, rule, ...rows] = lines.map(cells);
  if (head.length !== rule.length || !rule.every(cell => /^:?-+:?$/.test(cell))) return null;
  if (rows.some(row => row.length !== head.length)) return null;
  return (
    <div key={key} className="reader-reply-table">
      <table>
        <thead>
          <tr>
            {head.map((cell, i) => (
              <th key={i} scope="col">
                {inline(cell)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j}>{inline(cell)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function list(lines, inline, key) {
  const groups = [];
  for (const line of lines) {
    const match = line.match(noteListLine);
    if (!match) {
      const items = groups.at(-1).items;
      items[items.length - 1] += '\n' + line.trim();
      continue;
    }
    const start = Number.parseInt(match[2], 10);
    const tag = Number.isInteger(start) ? 'ol' : 'ul';
    if (groups.at(-1)?.tag !== tag) groups.push({tag, start, items: []});
    groups.at(-1).items.push((match[3] || '') + line.slice(match[0].length));
  }
  return groups.map(({tag: Tag, start, items}, index) => (
    <Tag key={key + '-' + index} start={Tag === 'ol' ? start : undefined}>
      {items.map((item, i) => (
        <li key={i}>{inline(item)}</li>
      ))}
    </Tag>
  ));
}

export function Reply({model, actions, current}) {
  const sources = new Map(model.segments.map(source => [source.id, source]));
  const pages = new Set(model.segments.map(source => source.page));
  function inline(text) {
    return text
      .split(/(`[^`\n]+`|\*\*[^*\n]+\*\*|\*(?=\S)[^*\n]+\*|\[S[1-9]\d{0,2}\]|第\s*[1-9]\d{0,5}\s*页|\n)/g)
      .map((token, i) => {
        if (i % 2 === 0) return token;
        if (token === '\n') return <br key={i} />;
        if (token.startsWith('`')) return <code key={i}>{token.slice(1, -1)}</code>;
        if (token.startsWith('**')) return <strong key={i}>{inline(token.slice(2, -2))}</strong>;
        if (token.startsWith('*')) return <em key={i}>{inline(token.slice(1, -1))}</em>;

        // A page number identifies the page, not a particular passage from it.
        const page = token.startsWith('第') ? Number(token.slice(1, -1)) : null;
        const source = page && pages.has(page) ? {page} : sources.get(token.slice(1, -1));
        if (!source) return token;
        const label = (page ? '跳转至' : '定位证据：') + actions.pageLabel(source.page);
        return (
          <button
            type="button"
            key={i}
            className="reader-citation"
            aria-label={label}
            title={label}
            onClick={() => {
              if (current()) actions.locate(source);
            }}
          >
            {token}
          </button>
        );
      });
  }

  function block(content, i) {
    const lines = content.split('\n');
    const first = lines[0];
    switch (noteLineType(first)) {
      case 'code': {
        const closed = lines.length > 1 && noteFenceEnd(lines.at(-1), noteFenceStart(first));
        return (
          <pre key={i}>
            <code>{lines.slice(1, closed ? -1 : undefined).join('\n')}</code>
          </pre>
        );
      }
      case 'math':
        return <pre key={i}>{content}</pre>;
      case 'heading': {
        const depth = first.match(/^#+/)[0].length;
        const Heading = 'h' + Math.min(6, depth + 2);
        return <Heading key={i}>{inline(first.slice(depth).trim())}</Heading>;
      }
      case 'hr':
        return <hr key={i} />;
      case 'quote':
        return <blockquote key={i}>{inline(content.replace(/^\s*> ?/gm, ''))}</blockquote>;
      case 'list':
        return list(lines, inline, i);
      default:
        return table(lines, inline, i) || <p key={i}>{inline(content)}</p>;
    }
  }
  return <div className="reader-reply">{noteBlocks(model.out).map(block)}</div>;
}
