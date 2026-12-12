import {ReaderSymbol} from './Symbol.jsx';
import {Guide} from './Guide.jsx';
import {useLayoutEffect, useRef, useState} from 'react';
import {flushSync} from 'react-dom';
import {mountReact} from '../../core/react-mount.jsx';
function Button({label, children, ...props}) {
  return (
    <button type="button" aria-label={label} title={label} {...props}>
      {children}
    </button>
  );
}
function NativeNote({node, current}) {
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
function Answer({model, actions, current}) {
  if (!model) return null;
  if (model.kind === 'stopped')
    return (
      <p className="reader-hint" role="status">
        已停止，可重新提问或翻译。
      </p>
    );
  if (model.kind === 'loading')
    return (
      <>
        <p className="reader-hint" role="status">
          处理中…
        </p>
        <Button
          label="取消本次阅读请求"
          onClick={() => {
            if (current()) actions.cancel();
          }}
        >
          取消
        </Button>
      </>
    );
  if (model.kind === 'error')
    return (
      <>
        <p className="reader-hint reader-assist-error" role="alert">
          {model.message}
        </p>
        <Button
          label="重新发送本次阅读请求"
          onClick={() => {
            if (current()) model.retry();
          }}
        >
          重试
        </Button>
      </>
    );
  if (model.kind === 'note') return <NativeNote node={model.note} current={current} />;
  if (model.kind === 'translation')
    return (
      <>
        <Button
          label="定位译文原文"
          onClick={() => {
            if (current()) actions.locate(model.location);
          }}
        >
          {actions.pageLabel(model.location.page)}
        </Button>
        {model.partial && <p className="reader-hint">本页文字较多，只翻译了可传入的前段</p>}
        <div className="reader-bilingual">
          {[
            [model.partial ? '本页原文节选' : model.all ? '本页原文' : '选文原文', model.text],
            ['译文', model.out]
          ].map(([title, text]) => (
            <section key={title}>
              <strong>{title}</strong>
              <p>{text}</p>
            </section>
          ))}
        </div>
        <NativeNote node={model.note} current={current} />
      </>
    );
  if (model.steps)
    return (
      <>
        {model.partial && <p className="reader-hint">本页文字较多，仅讲解前段</p>}
        <Guide model={model} actions={actions} current={current}>
          <NativeNote node={model.note} current={current} />
        </Guide>
      </>
    );
  const parts = [];
  let last = 0;
  for (const match of model.out.matchAll(/\[(S[1-9]\d{0,2})\]/g)) {
    parts.push(model.out.slice(last, match.index));
    const source = model.segments.find(s => s.id === match[1]);
    parts.push(
      source ? (
        <Button
          key={match.index}
          className="reader-citation"
          label={'定位证据：' + actions.pageLabel(source.page)}
          onClick={() => {
            if (current()) actions.locate(source);
          }}
        >
          {'[' + source.id + ']'}
        </Button>
      ) : (
        match[0]
      )
    );
    last = match.index + match[0].length;
  }
  parts.push(model.out.slice(last));
  return (
    <>
      {model.partial && <p className="reader-hint">本页文字较多，回答仅依据前段</p>}
      <div className="reader-reply">{parts}</div>
      {!model.cited && <p className="reader-hint">回答未标注可定位的原文片段</p>}
      <NativeNote node={model.note} current={current} />
    </>
  );
}
function Assistant({state, actions, current}) {
  const control = state.controls,
    conversation = useRef(null),
    panel = useRef(null),
    composing = useRef(false),
    [width, setWidth] = useState(380);
  const last = state.entries.at(-1),
    nearBottom = useRef(true),
    previous = useRef(null);
  useLayoutEffect(() => {
    const el = conversation.current;
    if (!el) return;
    const fresh = previous.current !== last?.id;
    if (fresh || nearBottom.current) {
      if (last?.model?.steps) el.scrollTop = el.lastElementChild.offsetTop - el.offsetTop;
      else el.scrollTop = el.scrollHeight;
    }
    previous.current = last?.id;
  }, [last?.id, last?.model]);
  const resize = value => {
    const available = panel.current?.parentElement?.parentElement?.clientWidth || 640;
    setWidth(Math.round(Math.max(300, Math.min(value, 640, available * 0.6))));
  };
  useLayoutEffect(() => {
    panel.current?.parentElement?.style.setProperty('--reader-assist-width', width + 'px');
  }, [width]);
  return (
    <>
      <div ref={panel} className="reader-assist-heading">
        <strong>阅读助手</strong>
        <Button
          className="reader-guide-start"
          label="生成分步讲解"
          disabled={!control.guide}
          onClick={actions.guide}
        >
          <svg
            aria-hidden="true"
            width="15"
            height="15"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          >
            <path d="M2 8v4m4-8v12m4-14v16m4-13v10m4-7v4" />
          </svg>
          {control.selection ? '讲解选文' : '讲解本页'}
        </Button>
        <Button label="关闭阅读助手" onClick={actions.close}>
          ×
        </Button>
      </div>
      <div
        className="reader-assist-resize"
        role="separator"
        tabIndex={0}
        aria-label="调整阅读助手宽度"
        aria-orientation="vertical"
        aria-valuemin={300}
        aria-valuemax={640}
        aria-valuenow={width}
        onKeyDown={e => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            resize(width + (e.key === 'ArrowLeft' ? 20 : -20));
          }
        }}
        onPointerDown={e => {
          if (e.button === 0) {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
          }
        }}
        onPointerMove={e => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            resize(e.currentTarget.parentElement.getBoundingClientRect().right - e.clientX);
        }}
        onPointerUp={e => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            e.currentTarget.releasePointerCapture(e.pointerId);
        }}
      />
      {control.selection && (
        <details className="reader-assist-source">
          <summary className="reader-assist-heading">
            {state.sourceLabel}
            <ReaderSymbol name="right" />
          </summary>
          <p className="reader-hint">{state.selectionMessage}</p>
          <Button label="清除选文，改用本页" onClick={actions.clear}>
            清除选文
          </Button>
        </details>
      )}
      <div
        ref={conversation}
        onScroll={e => {
          const el = e.currentTarget;
          nearBottom.current = el.scrollHeight - el.clientHeight - el.scrollTop < 40;
        }}
        className="reader-assist-conversation"
        role="region"
        aria-label="阅读问答记录"
        tabIndex={0}
      >
        {state.entries.map(entry => (
          <article key={entry.id} className="reader-assist-entry">
            {!entry.model?.steps && <div className="reader-chat-question">{entry.title}</div>}
            {!entry.model?.steps && entry.model?.kind !== 'translation' && (
              <span className={entry.page === state.page ? 'sr-only' : 'reader-history-page'}>
                {actions.pageLabel(entry.page)}
              </span>
            )}
            <div className="reader-assist-result" aria-live="polite">
              <Answer
                model={entry.model}
                actions={actions}
                current={() => current() && actions.resultCurrent(entry.model)}
              />
            </div>
          </article>
        ))}
      </div>
      <div className="reader-assist-footer">
        <div className="reader-chat-tools">
          <details className="reader-assist-section">
            <summary>
              <ReaderSymbol name="right" />
              翻译
            </summary>
            <div className="reader-assist-actions">
              <select
                aria-label="译文语言"
                value={state.language.value}
                onChange={e => actions.language(e.currentTarget.value)}
              >
                <option value="zh">简体中文</option>
                <option value="en">English</option>
              </select>
              <Button
                label="翻译选中文字"
                disabled={!control.translate}
                onClick={() => actions.translate(false)}
              >
                翻译选文
              </Button>
              <Button
                label="显示本页双语"
                disabled={!control.bilingual}
                onClick={() => actions.translate(true)}
              >
                翻译本页
              </Button>
            </div>
          </details>
          <details data-excerpts="true" className="reader-assist-section">
            <summary>
              <ReaderSymbol name="right" />
              摘录与引用
            </summary>
            <div className="reader-assist-actions">
              <Button label="保留原文与页码" disabled={!control.note} onClick={actions.note}>
                保存摘录笔记
              </Button>
              <Button label="将选文关联到研究问题" disabled={!control.evidence} onClick={actions.evidence}>
                保存为项目证据
              </Button>
              {control.tooLong && <span className="reader-hint">项目证据最多 2000 字，请缩短选文。</span>}
              <Button label="复制选中文字" disabled={!control.selection} onClick={actions.copy}>
                复制原文
              </Button>
              <Button label="复制原文出处" disabled={!control.selection} onClick={actions.quote}>
                复制引文
              </Button>
            </div>
          </details>
        </div>
        <section className="reader-assist-section reader-chat-composer">
          {state.follow && (
            <Button className="guide-context" label="取消本步追问" onClick={actions.resetFollow}>
              第 {state.follow.sources[0].page} 页 · {state.follow.title} ×
            </Button>
          )}
          <textarea
            rows={2}
            maxLength={1000}
            placeholder={state.follow ? '追问…' : control.selection ? '询问选文…' : '提问…'}
            aria-label="阅读问题"
            value={state.question.value}
            onInput={e => actions.question(e.currentTarget.value)}
            onCompositionStart={() => {
              composing.current = true;
              actions.composition(true);
            }}
            onCompositionEnd={() => {
              composing.current = false;
              actions.composition(false);
            }}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !composing.current) {
                e.preventDefault();
                if (control.ask) actions.ask();
              }
            }}
          />
          <div className="reader-chat-send-row">
            <Button
              label="基于选文或本页提问"
              className="reader-primary"
              disabled={!control.ask}
              onClick={actions.ask}
            >
              <ReaderSymbol name="send" />
            </Button>
          </div>
        </section>
      </div>
    </>
  );
}
export function createReaderAssistant(host, actions, current) {
  let unmount = null;
  host.setAttribute('aria-label', '阅读助手');
  const escape = e => {
    if (e.key === 'Escape' && current()) {
      e.preventDefault();
      e.stopPropagation();
      actions.close();
    }
  };
  host.addEventListener('keydown', escape);
  const guarded = Object.fromEntries(
    Object.entries(actions).map(([key, fn]) => [key, (...args) => (current() ? fn(...args) : undefined)])
  );
  return {
    paint(state) {
      flushSync(() => {
        unmount = mountReact(host, <Assistant state={state} actions={guarded} current={current} />);
      });
    },
    dispose() {
      host.removeEventListener('keydown', escape);
      unmount?.();
      unmount = null;
    }
  };
}
