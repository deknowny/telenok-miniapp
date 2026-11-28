// Tab titles of the feed are plain strings: Web A's renderText (emoji images, links, mentions that
// read the global store) is not needed.
import type { TeactNode } from '../../lib/teact/teact';

export default function renderText(part: TeactNode, _filters?: unknown, _params?: unknown): TeactNode[] {
  return [part];
}
