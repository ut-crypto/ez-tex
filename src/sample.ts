// 「サンプルを開く」で作るノート。できることがひと通り分かるようにしている。
import { uid, type Block, type Doc, type InnerBlock, DEFAULT_SETTINGS } from './model';
import { escapeHtml } from './math';
import { mathChip } from './rich';

/** "$...$" を文中数式にし、**...** を太字、__...__ を下線、~~...~~ を波線にする（サンプル作成用） */
function t(s: string): string {
  return s.split(/(\$[^$]+\$)/).map((part) => {
    if (part.startsWith('$') && part.endsWith('$') && part.length > 1) return mathChip(part.slice(1, -1));
    return escapeHtml(part)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/__(.+?)__/g, '<u>$1</u>')
      .replace(/~~(.+?)~~/g, '<span class="wavy">$1</span>');
  }).join('');
}

const h = (level: 'title' | 'section' | 'sub', s: string): Block => ({ id: uid(), type: 'heading', level, numbered: level === 'section', html: t(s) });
const p = (s: string, variant: 'body' | 'plain' | 'center' | 'note' = 'body'): InnerBlock => ({ id: uid(), type: 'para', variant, html: t(s) });
const m = (tex: string, tag: 'none' | 'auto' = 'none'): InnerBlock => ({ id: uid(), type: 'math', tex, tag, tagText: '', align: 'center' });

export function sampleDoc(): Doc {
  const now = Date.now();
  const blocks: Block[] = [
    h('title', '極座標と二次曲線'),
    h('section', '極座標と直交座標'),
    p('点 P の直交座標 $(x,\\,y)$ と極座標 $(r,\\,\\theta)$ の間には、次の関係がある。'),
    m('\\begin{cases}x=r\\cos\\theta\\\\y=r\\sin\\theta\\end{cases}\\qquad\\begin{cases}r=\\sqrt{x^{2}+y^{2}}\\\\\\cos\\theta=\\dfrac{x}{r},\\ \\sin\\theta=\\dfrac{y}{r}\\end{cases}'),
    h('section', '直線と円の極方程式'),
    {
      id: uid(), type: 'box', style: 'titled', title: t('直線の極方程式'), children: [
        { id: uid(), type: 'list', style: 'roman', items: [t('極を通る直線　$\\theta=\\alpha$'), t('極を通らない直線　$r\\cos(\\theta-\\alpha)=p$')] },
      ],
    },
    {
      id: uid(), type: 'box', style: 'titled', title: t('円の極方程式'), children: [
        p('中心の極座標が $(p,\\,\\alpha)$、半径が $R$ の円の極方程式は', 'plain'),
        m('r^{2}+p^{2}-2pr\\cos(\\theta-\\alpha)=R^{2}'),
      ],
    },
    p('極方程式を考えるときには、$r$ に負の値も許すことが多い。', 'note'),
    h('section', '二次曲線の極方程式'),
    p('定直線 $l$ と、$l$ 上にない定点 O を考える。O までの距離と $l$ までの距離の比が $e:1$ である点の軌跡を、O を極とする極座標で表すと'),
    m('r=\\dfrac{k}{1-e\\cos\\theta}', 'auto'),
    p('となる（$k$ は 0 でない定数、$e$ は正の定数）。この $e$ を__離心率__という。二次曲線は、~~焦点を極とする極方程式~~を使うと、①の形でまとめて表せる。'),
    {
      id: uid(), type: 'box', style: 'titled', title: t('離心率による分類'), children: [
        { id: uid(), type: 'list', style: 'bullet', items: [t('$0<e<1$ のとき　楕円'), t('$e=1$ のとき　放物線'), t('$e>1$ のとき　双曲線')] },
      ],
    },
    h('sub', '二次曲線のまとめ'),
    {
      id: uid(), type: 'table', headerRow: true, headerCol: true, rows: [
        ['', t('楕円'), t('放物線'), t('双曲線')],
        [t('方程式'), t('$\\dfrac{x^{2}}{a^{2}}+\\dfrac{y^{2}}{b^{2}}=1$'), t('$y^{2}=4px$'), t('$\\dfrac{x^{2}}{a^{2}}-\\dfrac{y^{2}}{b^{2}}=1$')],
        [t('離心率'), t('$0<e<1$'), t('$e=1$'), t('$e>1$')],
      ],
    },
    h('section', '極方程式と面積'),
    p('曲線 $r=f(\\theta)$ と 2 本の半直線 $\\theta=\\alpha$, $\\theta=\\beta$ で囲まれた部分の面積 $S$ は、中心角 $\\Delta\\theta$ の小さな扇形の面積 $\\dfrac{1}{2}r^{2}\\Delta\\theta$ を集めると考えて'),
    m('S=\\dfrac{1}{2}\\int_{\\alpha}^{\\beta}r^{2}\\,d\\theta', 'auto'),
    p('となる。'),
    { id: uid(), type: 'box', style: 'shaded', title: '', children: [p('**極方程式の面積** ＝ 小さな扇形を集めたもの', 'center')] },
    h('sub', '練習'),
    p('極方程式 $r=2\\cos\\theta$ で表される曲線を、直交座標の方程式で表せ。', 'plain'),
    { id: uid(), type: 'space', lines: 5, style: 'box', label: '解答欄' },
  ];
  return {
    id: uid(),
    title: 'サンプル：極座標と二次曲線',
    createdAt: now,
    updatedAt: now,
    settings: { ...DEFAULT_SETTINGS, columns: 2, headerLeft: '数学 C', headerRight: '平面上の曲線' },
    blocks,
  };
}
