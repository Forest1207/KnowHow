import {readerPaths} from './icons.mjs';

export function ReaderSymbol({name}) {
  return (
    <svg className="reader-symbol" aria-hidden="true" viewBox="0 0 20 20">
      <path d={readerPaths[name]} />
    </svg>
  );
}
