import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { renderRich, sanitize, textToRich } from '../rich';
import { activeEditable, caretAtStart, extractAfterCaret, register, unregister, updateMathChip } from '../editables';
import { openMath } from '../state';

interface Props {
  k: string;
  html: string;
  onChange: (html: string) => void;
  placeholder?: string;
  class?: string;
  singleLine?: boolean;
  /** Enter が押されたとき：カーソルの前（残す側）と後ろ（新しく作る側）の中身 */
  onEnter?: (before: string, after: string) => void;
  /** 先頭で Backspace が押されたとき：この欄の中身 */
  onBackspaceAtStart?: (html: string) => void;
  onFocus?: () => void;
  /** Tab（字下げ）／Shift+Tab（戻す）。指定がなければ Tab は通常どおり */
  onTab?: (shift: boolean) => void;
  style?: Record<string, string>;
}

export function RichText(p: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef<string | null>(null);
  const props = useRef(p);
  props.current = p;
  // 空かどうか（案内文を出すため）。class を直接書き換えると、見出しの種類を変えたときに
  // Preact が class を付け直して消えてしまうので、状態として持つ
  const [empty, setEmpty] = useState(!p.html);

  // 外から中身が変わったとき（元に戻す・結合など）だけ DOM を書き換える
  useLayoutEffect(() => {
    const el = ref.current!;
    if (last.current !== p.html) {
      el.innerHTML = renderRich(p.html, true);
      last.current = p.html;
      setEmpty(!p.html);
    }
  }, [p.html]);

  useEffect(() => {
    const el = ref.current!;
    register(p.k, el);
    return () => unregister(p.k, el);
  }, [p.k]);

  const emit = () => {
    const el = ref.current;
    if (!el || !el.isConnected) return; // 消えたブロック（結合・削除の直後）
    const html = sanitize(el.innerHTML);
    setEmpty(!html);
    if (html !== last.current) {
      last.current = html;
      props.current.onChange(html);
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const el = ref.current!;
    if (e.isComposing || e.keyCode === 229) return; // 日本語変換中
    if (e.key === 'Enter') {
      if (props.current.singleLine) { e.preventDefault(); return; }
      if (props.current.onEnter && !e.shiftKey) {
        e.preventDefault();
        const after = sanitize(extractAfterCaret(el));
        const before = sanitize(el.innerHTML);
        last.current = before;
        setEmpty(!before);
        props.current.onEnter(before, after);
        return;
      }
      e.preventDefault();
      document.execCommand('insertLineBreak') || document.execCommand('insertHTML', false, '<br>');
      return;
    }
    if (e.key === 'Tab' && props.current.onTab) {
      e.preventDefault();
      props.current.onTab(e.shiftKey);
      return;
    }
    if (e.key === 'Backspace' && props.current.onBackspaceAtStart && caretAtStart(el)) {
      e.preventDefault();
      props.current.onBackspaceAtStart(sanitize(el.innerHTML));
    }
  };

  const onPaste = (e: ClipboardEvent) => {
    e.preventDefault();
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (!text) return;
    const html = props.current.singleLine ? textToRich(text.replace(/\s*\n\s*/g, ' ')) : textToRich(text);
    document.execCommand('insertHTML', false, html);
  };

  const onClick = (e: MouseEvent) => {
    const chip = (e.target as HTMLElement).closest<HTMLElement>('span.m');
    const el = ref.current!;
    if (!chip || !el.contains(chip)) return;
    e.preventDefault();
    openMath({
      tex: chip.getAttribute('data-tex') ?? '',
      mode: 'inline',
      onDone: (tex) => updateMathChip(el, chip, tex),
    });
  };

  return (
    <div
      ref={ref}
      class={`rt ${p.class ?? ''}${empty ? ' empty' : ''}`}
      style={p.style}
      contentEditable
      role="textbox"
      aria-multiline={!p.singleLine}
      data-ph={p.placeholder ?? ''}
      spellcheck={false}
      onInput={emit}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onClick={onClick}
      onFocus={() => { activeEditable.set(p.k); props.current.onFocus?.(); }}
      onBlur={() => {
        emit();
        // 書式バーのボタンを押した瞬間に消えないよう、少し待ってから判定する
        setTimeout(() => {
          if (activeEditable.get() === p.k && document.activeElement !== ref.current) activeEditable.set(null);
        }, 150);
      }}
    />
  );
}
