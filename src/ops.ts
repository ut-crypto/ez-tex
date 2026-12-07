// 文書を書き換える純粋関数（元のオブジェクトは変更せず、新しい文書を返す）
import { cloneBlock, type Block, type BoxBlock, type Doc, type InnerBlock } from './model';

export interface Loc { boxId: string | null; index: number }

export function locate(doc: Doc, id: string): Loc | null {
  for (let i = 0; i < doc.blocks.length; i++) {
    const b = doc.blocks[i];
    if (b.id === id) return { boxId: null, index: i };
    if (b.type === 'box') {
      const j = b.children.findIndex((c) => c.id === id);
      if (j >= 0) return { boxId: b.id, index: j };
    }
  }
  return null;
}

export function findBlock(doc: Doc, id: string): Block | null {
  for (const b of doc.blocks) {
    if (b.id === id) return b;
    if (b.type === 'box') for (const c of b.children) if (c.id === id) return c;
  }
  return null;
}

export function isInnerType(b: Block): b is InnerBlock {
  return b.type !== 'box' && b.type !== 'pagebreak' && b.type !== 'colbreak';
}

export function updateBlock(doc: Doc, id: string, fn: (b: Block) => Block): Doc {
  let changed = false;
  const blocks = doc.blocks.map((b) => {
    if (b.id === id) { changed = true; return fn(b); }
    if (b.type === 'box' && b.children.some((c) => c.id === id)) {
      changed = true;
      return { ...b, children: b.children.map((c) => (c.id === id ? (fn(c) as InnerBlock) : c)) };
    }
    return b;
  });
  return changed ? { ...doc, blocks } : doc;
}

/** ref の直後に挿入。ref が枠の中なら同じ枠の中に入れる（入れられない種類なら枠の後ろ） */
export function insertAfter(doc: Doc, refId: string | null, block: Block): Doc {
  if (refId) {
    const loc = locate(doc, refId);
    if (loc && loc.boxId && isInnerType(block)) {
      return mapBox(doc, loc.boxId, (box) => {
        const children = [...box.children];
        children.splice(loc.index + 1, 0, block);
        return { ...box, children };
      });
    }
    if (loc) {
      const topIndex = loc.boxId ? doc.blocks.findIndex((b) => b.id === loc.boxId) : loc.index;
      const blocks = [...doc.blocks];
      blocks.splice(topIndex + 1, 0, block);
      return { ...doc, blocks };
    }
  }
  return { ...doc, blocks: [...doc.blocks, block] };
}

/** 枠の中の末尾に追加 */
export function appendToBox(doc: Doc, boxId: string, block: InnerBlock): Doc {
  return mapBox(doc, boxId, (box) => ({ ...box, children: [...box.children, block] }));
}

function mapBox(doc: Doc, boxId: string, fn: (b: BoxBlock) => BoxBlock): Doc {
  return { ...doc, blocks: doc.blocks.map((b) => (b.id === boxId && b.type === 'box' ? fn(b) : b)) };
}

export function removeBlock(doc: Doc, id: string): Doc {
  const loc = locate(doc, id);
  if (!loc) return doc;
  if (loc.boxId) return mapBox(doc, loc.boxId, (box) => ({ ...box, children: box.children.filter((c) => c.id !== id) }));
  return { ...doc, blocks: doc.blocks.filter((b) => b.id !== id) };
}

export function duplicateBlock(doc: Doc, id: string): { doc: Doc; newId: string | null } {
  const b = findBlock(doc, id);
  if (!b) return { doc, newId: null };
  const c = cloneBlock(b);
  return { doc: insertAfter(doc, id, c), newId: c.id };
}

/**
 * 上下に移動。枠の中の先頭・末尾からさらに動かすと枠の外に出る。
 * 枠の外のブロックは枠を飛び越えて動く（枠に入れるときは枠の「＋」から追加する）。
 */
export function moveBlock(doc: Doc, id: string, dir: -1 | 1): Doc {
  const loc = locate(doc, id);
  if (!loc) return doc;
  if (loc.boxId) {
    const boxIndex = doc.blocks.findIndex((b) => b.id === loc.boxId);
    const box = doc.blocks[boxIndex] as BoxBlock;
    const j = loc.index + dir;
    if (j >= 0 && j < box.children.length) {
      const children = [...box.children];
      [children[loc.index], children[j]] = [children[j], children[loc.index]];
      return mapBox(doc, box.id, (bx) => ({ ...bx, children }));
    }
    // 枠の外へ
    const item = box.children[loc.index];
    const blocks = [...doc.blocks];
    blocks[boxIndex] = { ...box, children: box.children.filter((c) => c.id !== id) };
    blocks.splice(dir < 0 ? boxIndex : boxIndex + 1, 0, item);
    return { ...doc, blocks };
  }
  const j = loc.index + dir;
  if (j < 0 || j >= doc.blocks.length) return doc;
  const blocks = [...doc.blocks];
  [blocks[loc.index], blocks[j]] = [blocks[j], blocks[loc.index]];
  return { ...doc, blocks };
}

/** 文章を入力できる場所を文書の順に並べたもの（前後のブロックへカーソルを移すのに使う） */
export function editableKeys(doc: Doc): string[] {
  const keys: string[] = [];
  const visit = (b: Block) => {
    switch (b.type) {
      case 'heading': case 'para': keys.push(b.id); break;
      case 'list': b.items.forEach((_, i) => keys.push(`${b.id}:${i}`)); break;
      case 'table': b.rows.forEach((r, i) => r.forEach((_, j) => keys.push(`${b.id}:${i}:${j}`))); break;
      case 'box':
        if (b.style === 'titled' || b.style === 'problem' || b.style === 'legend') keys.push(`${b.id}:title`);
        if (b.style === 'problem') keys.push(`${b.id}:sub`);
        b.children.forEach(visit);
        break;
      case 'image': keys.push(`${b.id}:cap`); break;
      default: break;
    }
  };
  doc.blocks.forEach(visit);
  return keys;
}
