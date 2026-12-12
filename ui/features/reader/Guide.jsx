import {noteLineType, noteListLine} from '../notes/markdown.mjs';
import {NativeNote} from './NativeNote.jsx';
import {ReaderSymbol} from './Symbol.jsx';
import {useEffect, useEffectEvent, useLayoutEffect, useRef, useState} from 'react';

function citedSources(text, segments) {
  const refs = new Set([...text.matchAll(/\[(S\d+)\]/g)].map(m => m[1]));
  return segments.filter(segment => refs.has(segment.id));
}

// Respect the paragraph boundaries the model actually used. Keep tables, code and
// ambiguous outlines in the normal reply renderer rather than flattening their meaning.
function paragraphSteps(out, segments) {
  const steps = [];
  let heading = '',
    lines = [];
  function flush() {
    if (!lines.length) return;
    const body = lines.join('\n').replace(/\*\*([^*\n]+)\*\*/g, '$1');
    const label = !heading && body.match(/^([^：:｜\n]{1,18})[：:｜]\s*(\S[\s\S]*)$/);
    const title = heading || (label && label[1].trim()) || '第 ' + (steps.length + 1) + ' 段';
    const text = label ? label[2] : body;
    const sources = citedSources(body, segments);
    // A reading scope is useful for follow-ups but is not a claim-level citation.
    steps.push(sources.length ? {title, text, sources} : {title, text, sources: segments, unanchored: true});
    heading = '';
    lines = [];
  }
  for (const raw of out.split('\n')) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const type = noteLineType(line);
    if (!['heading', 'paragraph', 'list'].includes(type)) return null;
    const bullet =
      line.match(noteListLine) ||
      line.match(/^(?:•|[一二三四五六七八九\d]+、|（[一二三四五六七八九\d]+）)\s*/);
    if (bullet) flush();
    const content = bullet ? line.slice(bullet[0].length) : line;
    const title = content.match(/^#{1,6}\s+(.+)$/) || content.match(/^\*\*([^*]+)\*\*$/);
    if (title) {
      flush();
      if (heading) return null;
      heading = title[1].replace(/\*\*/g, '').trim();
    } else lines.push(content);
  }
  flush();
  return !heading && steps.length >= 2 && steps.length <= 8 ? steps : null;
}

export function guideSteps(out, segments) {
  if (!segments.length) return null;
  const steps = out
    .split(/\n+/)
    .filter(line => line.trim())
    .map(line => {
      const [title, ...rest] = line.split(/[｜|]/);
      return {
        title: title.replace(/^\s*[#*> -]*(?:\d+[.、]\s*)?/, '').trim() || '要点',
        text: rest.join('｜').trim(),
        sources: citedSources(line, segments)
      };
    });
  if (steps.length && steps.length <= 8 && steps.every(s => s.text && s.sources.length)) return steps;
  return paragraphSteps(out, segments);
}

export function guideLocation(step) {
  return step.unanchored ? {page: step.sources[0].page} : step.sources[0];
}

const rates = [1, 1.25, 1.5, 0.75];

function Tool({label, children, ...props}) {
  return (
    <button type="button" aria-label={label} title={label} {...props}>
      {children}
    </button>
  );
}

function StepNote({note, update, save, current}) {
  return (
    <div className="guide-notepad">
      <textarea
        aria-label="本步笔记"
        placeholder="写下你的想法…"
        maxLength={3000}
        rows={2}
        value={note.text}
        readOnly={!!note.action}
        onInput={e => update({text: e.currentTarget.value})}
        onKeyDown={e => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.nativeEvent.isComposing && !note.action) {
            e.preventDefault();
            save();
          }
        }}
      />
      {note.action ? (
        <NativeNote node={note.action} current={current} />
      ) : (
        <Tool label="保存本步笔记" onClick={save}>
          保存本步
        </Tool>
      )}
    </div>
  );
}

export function Guide({model, actions, current, children, presenting}) {
  const [index, select] = useState(0);
  const [voice, setVoice] = useState(null);
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(0);
  const [drafts, setDrafts] = useState({});
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState('');
  const root = useRef(null);
  const steps = model.steps,
    step = steps[index];
  const note = drafts[index] || {text: ''};
  const plain = step.text.replace(/\[S\d+\]/g, '').trim();
  const synth = window.speechSynthesis;
  const captions = voice === 'captions';
  const canSpeak = !!(synth && window.SpeechSynthesisUtterance);
  const playing = voice && !paused;
  const speechLabel = captions
    ? paused
      ? '继续播放字幕'
      : '暂停播放字幕'
    : playing
      ? '暂停朗读'
      : paused
        ? '继续朗读'
        : canSpeak
          ? '朗读'
          : '播放字幕';
  const focusLabel = presenting ? '退出专注讲解' : '专注讲解';

  useEffect(() => {
    synth?.getVoices();
  }, [synth]);

  function updateNote(value) {
    setDrafts(previous => ({...previous, [index]: value}));
  }
  function save() {
    if (!current() || note.action) return;
    const action = actions.noteStep(step, note.text);
    if (!action) return;
    updateNote({...note, action});
    action.click();
  }
  function move(i) {
    if (!current() || !steps[i]) return;
    if (i !== index) {
      setWriting(false);
      setPaused(false);
      select(i);
    }
    actions.locate(guideLocation(steps[i]));
  }
  function toggleFocus() {
    if (!current()) return;
    move(index);
    actions.present(presenting ? null : model);
    root.current.querySelector('.guide-focus')?.focus({preventScroll: true});
  }
  function toggleNote() {
    if (!current()) return;
    if (playing) toggleSpeech();
    setWriting(!writing);
  }
  useLayoutEffect(() => {
    if (writing) root.current.querySelector('textarea')?.focus();
  }, [writing]);

  function toggleSpeech() {
    if (!current()) return;
    if (voice) {
      if (!captions) {
        if (paused) synth.resume();
        else synth.pause();
      }
      if (paused) setWriting(false);
      setPaused(!paused);
      return;
    }
    const localVoice =
      canSpeak && synth.getVoices().find(v => v.localService && /^zh(?:-|_|$)/i.test(v.lang));
    root.current.closest('.reader-assist').dispatchEvent(new window.Event('reader-stop'));
    setError('');
    move(index);
    setWriting(false);
    setVoice(localVoice || 'captions');
  }

  const advance = useEffectEvent(() => {
    if (!current() || root.current.closest('.reader-assist').hidden || index === steps.length - 1) {
      setVoice(null);
      setPaused(false);
      return;
    }
    move(index + 1);
  });

  useEffect(() => {
    if (!voice) return;
    const panel = root.current.closest('.reader-assist');
    const stop = () => {
      setVoice(null);
      setPaused(false);
    };
    panel.addEventListener('reader-stop', stop);
    return () => panel.removeEventListener('reader-stop', stop);
  }, [voice]);

  // Devices without an offline Chinese voice still have paced, source-synced captions.
  useEffect(() => {
    if (!captions || paused) return;
    const duration = Math.max(3200, (step.title.length + plain.length) * 240) / rates[speed];
    const timer = setTimeout(() => advance(), duration);
    return () => clearTimeout(timer);
  }, [captions, paused, step, plain, speed]);

  useEffect(() => {
    if (!voice || captions) return;
    const speech = new window.SpeechSynthesisUtterance(step.title + '。' + plain);
    speech.voice = voice;
    speech.lang = voice.lang;
    speech.rate = rates[speed];
    speech.onend = () => advance();
    speech.onerror = () => {
      setError('语音不可用，已切换为字幕。');
      setVoice('captions');
    };
    synth.speak(speech);
    return () => {
      speech.onend = speech.onerror = null;
      synth.cancel();
      if (synth.paused) synth.resume();
    };
  }, [voice, captions, step, plain, synth, speed]);

  return (
    <section
      ref={root}
      className={'reader-guide' + (presenting ? ' is-presenting' : '')}
      aria-label="分步讲解"
      onKeyDown={e => {
        if (e.target.closest('textarea') || e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing)
          return;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          move(index + (e.key === 'ArrowLeft' ? -1 : 1));
        }
      }}
    >
      <div className="guide-track" role="group" aria-label="讲解步骤">
        {steps.map((s, i) => (
          <Tool
            key={i}
            label={'第 ' + (i + 1) + ' 步 ' + s.title}
            aria-current={i === index ? 'step' : undefined}
            className={i < index ? 'guide-past' : undefined}
            onClick={() => move(i)}
          >
            {steps.length <= 4 ? s.title : i + 1}
          </Tool>
        ))}
      </div>
      <div key={index} className="guide-body">
        <strong>{step.title}</strong>
        <p>{plain}</p>
        {step.unanchored ? (
          <button type="button" className="guide-source" onClick={() => actions.locate(guideLocation(step))}>
            <b>
              {actions.pageLabel(step.sources[0].page)} <ReaderSymbol name="jump" />
            </b>
          </button>
        ) : (
          step.sources.map(s => (
            <button type="button" className="guide-source" key={s.id} onClick={() => actions.locate(s)}>
              <b>
                {actions.pageLabel(s.page)}
                {step.sources.length > 1 && ' · ' + s.id} <ReaderSymbol name="jump" />
              </b>
              {!presenting && <span>{s.text}</span>}
            </button>
          ))
        )}
      </div>
      <div className="guide-row">
        <div className="guide-view">
          <Tool label={focusLabel} className="guide-focus" onClick={toggleFocus}>
            <ReaderSymbol name={presenting ? 'collapse' : 'focus'} />
            <span>{presenting ? '退出' : '专注'}</span>
          </Tool>
          {presenting && (
            <Tool label="追问这一步" className="guide-ask" onClick={() => actions.follow(step)}>
              <ReaderSymbol name="ask" />
            </Tool>
          )}
        </div>
        <div className="guide-transport">
          <Tool label="上一步" disabled={!index} onClick={() => move(index - 1)}>
            <ReaderSymbol name="left" />
          </Tool>
          <Tool label={speechLabel} className="guide-play" onClick={toggleSpeech}>
            <svg aria-hidden="true" viewBox="0 0 16 16">
              <path
                d={playing ? 'M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z' : 'M4 2.5 13 8l-9 5.5z'}
                fill="currentColor"
                stroke="none"
              />
            </svg>
            <span className="sr-only">{speechLabel}</span>
          </Tool>
          <Tool label="下一步" disabled={index === steps.length - 1} onClick={() => move(index + 1)}>
            <ReaderSymbol name="right" />
          </Tool>
        </div>
        <div className="guide-options">
          <Tool
            disabled={paused}
            className="guide-speed"
            label={'播放速度 ' + rates[speed] + ' 倍'}
            onClick={() => {
              setSpeed((speed + 1) % rates.length);
            }}
          >
            {rates[speed]}×
          </Tool>
          {model.note && (
            <Tool label="记录这一步" aria-expanded={writing} className="guide-write" onClick={toggleNote}>
              <ReaderSymbol name="note" />
            </Tool>
          )}
        </div>
      </div>
      {error && <p role="status">{error}</p>}
      {writing && <StepNote note={note} update={updateNote} save={save} current={current} />}
      <div className="guide-actions">
        {children}
        <button type="button" className="reader-primary" onClick={() => actions.follow(step)}>
          追问这一步
        </button>
      </div>
    </section>
  );
}
