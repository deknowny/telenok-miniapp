// Text with entities (UTF-16 offsets) as Teact nodes, in the markup and classes of Web A's messages:
// <strong>, <em>, <ins>, <del>, `text-entity-link`, `text-entity-code`, Web A's quote and spoiler.
// Entities may nest; an overlapping one is cut at the boundary and reopened.

import type { TeactNode } from '../../lib/teact/teact';

import type { FeedEntity } from './types';

import { safeUrl } from './helpers';

import quoteStyles from '../common/quote/Blockquote.module.scss';
import spoilerStyles from '../common/spoiler/Spoiler.module.scss';

type Range = FeedEntity & { end: number; index: number };
type Tree = { entity?: Range; children: (Tree | string)[] };

function wrap(entity: Range, text: string, children: TeactNode[], onSpoiler: (e: React.MouseEvent) => void) {
  const part = text.slice(entity.offset, entity.end);
  switch (entity.kind) {
    case 'bold':
      return <strong>{children}</strong>;
    case 'italic':
      return <em>{children}</em>;
    case 'underline':
      return <ins>{children}</ins>;
    case 'strike':
      return <del>{children}</del>;
    case 'code':
      return <code className="text-entity-code">{children}</code>;
    case 'pre':
      return <pre className="text-entity-pre">{children}</pre>;
    case 'spoiler':
      return (
        <span className={`${spoilerStyles.concealed} feed-spoiler`} onClick={onSpoiler} role="button" tabIndex={0}>
          {children}
        </span>
      );
    case 'blockquote':
      return (
        <span className={quoteStyles.root}>
          <blockquote className={quoteStyles.blockquote}>
            <div className={quoteStyles.gradientContainer}>{children}</div>
          </blockquote>
        </span>
      );
    case 'url':
    case 'text_url': {
      const href = safeUrl(entity.kind === 'url' ? part : entity.url);
      return href
        ? (
          <a className="text-entity-link" href={href} data-feed-link target="_blank" rel="noopener noreferrer">
            {children}
          </a>
        )
        : <>{children}</>;
    }
    case 'mention': {
      const name = part.replace(/^@/, '');
      return /^[A-Za-z0-9_]{3,}$/.test(name)
        ? <a className="text-entity-link" href={`https://t.me/${name}`} data-feed-link>{children}</a>
        : <>{children}</>;
    }
    case 'email':
      return <a className="text-entity-link" href={`mailto:${part}`}>{children}</a>;
    case 'phone':
      return <a className="text-entity-link" href={`tel:${part.replace(/[^0-9+]/g, '')}`}>{children}</a>;
    case 'hashtag':
    case 'cashtag':
      return <span className="text-entity-link">{children}</span>;
    default:
      return <>{children}</>;
  }
}

function revealSpoiler(e: React.MouseEvent) {
  const el = e.currentTarget as HTMLElement;
  if (el.classList.contains('feed-spoiler-shown')) return;
  e.preventDefault();
  e.stopPropagation();
  el.classList.add('feed-spoiler-shown');
  el.classList.remove(spoilerStyles.concealed);
}

export default function renderEntities(rawText: string, entities: FeedEntity[] = []): TeactNode[] {
  const text = String(rawText || '');
  const list: Range[] = entities
    .filter((e) => e.length > 0 && e.offset >= 0 && e.offset < text.length)
    .map((e, index) => ({ ...e, end: Math.min(text.length, e.offset + e.length), index }))
    .sort((a, b) => a.offset - b.offset || b.end - a.end || a.index - b.index);

  const cuts = new Set([0, text.length]);
  list.forEach((e) => {
    cuts.add(e.offset);
    cuts.add(e.end);
  });
  const points = [...cuts].sort((a, b) => a - b);

  const root: Tree = { children: [] };
  let stack: Tree[] = [root];
  for (let p = 0; p + 1 < points.length; p++) {
    const from = points[p];
    const to = points[p + 1];
    const active = list.filter((e) => e.offset <= from && e.end >= to);
    let keep = 1;
    while (keep < stack.length && keep - 1 < active.length && stack[keep].entity === active[keep - 1]) keep++;
    stack = stack.slice(0, keep);
    active.slice(keep - 1).forEach((entity) => {
      const node: Tree = { entity, children: [] };
      stack[stack.length - 1].children.push(node);
      stack.push(node);
    });
    let chunk = text.slice(from, to);
    // A block (quote, code) already breaks the line
    const parent = stack[stack.length - 1];
    const prev = parent.children[parent.children.length - 1];
    if (typeof prev === 'object' && (prev.entity?.kind === 'blockquote' || prev.entity?.kind === 'pre')) {
      chunk = chunk.replace(/^\n/, '');
    }
    if (chunk) parent.children.push(chunk);
  }

  const build = (tree: Tree): TeactNode[] => tree.children.map((child) => {
    if (typeof child === 'string') return child;
    return wrap(child.entity!, text, build(child), revealSpoiler);
  });
  return build(root);
}
