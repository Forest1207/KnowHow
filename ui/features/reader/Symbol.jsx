import {createElement} from 'react';
import {readerIcons} from './icons.mjs';

export function ReaderSymbol({name}) {
  return (
    <svg className="reader-symbol" aria-hidden="true" viewBox="0 0 24 24">
      {readerIcons[name].map(([tag, attrs], key) => createElement(tag, {...attrs, key}))}
    </svg>
  );
}
