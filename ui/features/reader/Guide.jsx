import { useEffect, useRef, useState } from 'react';

export const guidePrompt =
  '请用中文带我分步理解原文。只用原文中的信息，依次说明核心问题、关键依据和结论或局限。每步单独一行，格式为「短标题｜一句解释 [S1]」，引用实际片段编号。不要编造缺失的步骤，不要添加序言。';

export function guideSteps(out, segments) {
  const steps = out
    .split(/\n+/)
    .filter((line) => line.trim())
    .map((line) => {
      const [title, ...rest] = line.split(/[｜|]/);
      const refs = new Set([...line.matchAll(/\[(S\d+)\]/g)].map((m) => m[1]));
      return {
        title:
          title.replace(/^\s*[#*> -]*(?:\d+[.、]\s*)?/, '').trim() || '要点',
        text: rest.join('｜').trim(),
        sources: segments.filter((segment) => refs.has(segment.id)),
      };
    });
  // Keep a provider's free-form response intact when it does not follow the outline.
  return steps.length &&
    steps.length <= 8 &&
    steps.every((s) => s.text && s.sources.length)
    ? steps
    : null;
}

export function Guide({ model, actions, current, children }) {
  const [index, select] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');
  const root = useRef(null);
  const steps = model.steps,
    step = steps[index];
  const plain = step.text.replace(/\[S\d+\]/g, '').trim();
  const synth = window.speechSynthesis;
  useEffect(() => {
    synth?.getVoices();
  }, [synth]);

  function move(i) {
    if (!current()) return;
    select(i);
    actions.locate(steps[i].sources[0]);
  }
  useEffect(() => {
    if (!playing) return;
    const panel = root.current.closest('.reader-assist');
    const stop = () => setPlaying(false);
    panel.addEventListener('reader-stop', stop);
    const voice = synth
      .getVoices()
      .find((v) => v.localService && /^zh(?:-|_|$)/i.test(v.lang));
    if (!voice) {
      setError('未找到本机中文语音，请安装中文语音后重试。');
      stop();
      return () => panel.removeEventListener('reader-stop', stop);
    }
    const speech = new window.SpeechSynthesisUtterance(
      step.title + '。' + plain,
    );
    speech.voice = voice;
    speech.lang = voice.lang;
    speech.onend = () => {
      if (!current() || panel.hidden || index === steps.length - 1) stop();
      else move(index + 1);
    };
    speech.onerror = () => {
      setError('无法朗读，请检查设备的中文语音。');
      stop();
    };
    synth.speak(speech);
    return () => {
      panel.removeEventListener('reader-stop', stop);
      speech.onend = speech.onerror = null;
      synth.cancel();
    };
  }, [playing, index]);

  return (
    <section ref={root} className="reader-guide" aria-label="分步讲解">
      <div className="guide-track" role="group" aria-label="讲解步骤">
        {steps.map((s, i) => (
          <button
            key={i}
            title={s.title}
            type="button"
            aria-label={'第 ' + (i + 1) + ' 步 ' + s.title}
            aria-current={i === index ? 'step' : undefined}
            onClick={() => move(i)}
          >
            {steps.length <= 4 ? s.title : i + 1}
          </button>
        ))}
      </div>
      <div key={index} className="guide-body">
        <strong>{step.title}</strong>
        <p>{plain}</p>
        {step.sources.map((s) => (
          <button
            type="button"
            className="guide-source"
            key={s.id}
            onClick={() => actions.locate(s)}
          >
            <b>
              {actions.pageLabel(s.page)} · {s.id} ↗
            </b>
            <span>{s.text}</span>
          </button>
        ))}
      </div>
      <div className="guide-row">
        <button type="button" disabled={!index} onClick={() => move(index - 1)}>
          <svg aria-hidden="true" viewBox="0 0 16 16">
            <path d="M10 3 5 8l5 5" />
          </svg>
          上一步
        </button>
        {synth && window.SpeechSynthesisUtterance && (
          <button
            type="button"
            onClick={() => {
              if (!playing) {
                root.current
                  .closest('.reader-assist')
                  .dispatchEvent(new window.Event('reader-stop'));
                setError('');
                move(index);
              }
              setPlaying(!playing);
            }}
          >
            <svg aria-hidden="true" viewBox="0 0 16 16">
              <path
                d={playing ? 'M4 4h8v8H4z' : 'M4 2.5 13 8l-9 5.5z'}
                fill="currentColor"
                stroke="none"
              />
            </svg>
            {playing ? '停止朗读' : '朗读'}
          </button>
        )}
        <button
          type="button"
          disabled={index === steps.length - 1}
          onClick={() => move(index + 1)}
        >
          下一步
          <svg aria-hidden="true" viewBox="0 0 16 16">
            <path d="m6 3 5 5-5 5" />
          </svg>
        </button>
      </div>
      {error && <p role="status">{error}</p>}
      <div className="guide-actions">
        {children}
        <button
          type="button"
          className="reader-primary"
          onClick={() => {
            setPlaying(false);
            actions.follow(step);
          }}
        >
          追问这一步
        </button>
      </div>
    </section>
  );
}
