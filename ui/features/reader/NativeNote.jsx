import {useLayoutEffect, useRef} from 'react';

export function NativeNote({node, current}) {
  const host = useRef(null);
  useLayoutEffect(() => {
    if (!node) return;
    host.current.append(node);
    return () => node.remove();
  }, [node]);
  return (
    <span
      style={{display: 'contents'}}
      ref={host}
      onClickCapture={e => {
        if (!current()) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    />
  );
}
