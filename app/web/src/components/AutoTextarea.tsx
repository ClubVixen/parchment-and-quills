import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

type Props = Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value'> & {
  value: string;
  onChange: (v: string) => void;
};

function fit(el: HTMLTextAreaElement) {
  if (!el.clientWidth) return; // hidden or not laid out yet: measuring now would give a huge height
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + 2}px`;
}

/** Textarea that grows with its content, and re-fits when its width changes (resize, panels, fonts). */
export const AutoTextarea = forwardRef<HTMLTextAreaElement, Props>(function AutoTextarea({ value, onChange, ...rest }, outer) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(outer, () => ref.current!);
  useEffect(() => { if (ref.current) fit(ref.current); }, [value]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return; // only width matters; ignore our own height changes
      width = el.clientWidth;
      fit(el);
    });
    ro.observe(el);
    document.fonts?.ready.then(() => fit(el));
    return () => ro.disconnect();
  }, []);
  return <textarea ref={ref} rows={1} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />;
});
