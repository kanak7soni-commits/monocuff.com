// The woven neck label, read from the brand's own drawing (design/brand/logo-label.svg), so the
// pictures always show the label as it is drawn there: a ground colour and the shapes woven into it.

import { readFileSync } from 'node:fs';

const svg = readFileSync(new URL('../../../design/brand/logo-label.svg', import.meta.url), 'utf8');
const attr = (tag, name) => new RegExp(` ${name}="([^"]+)"`).exec(tag)?.[1];
const [, , W, H] = attr(svg, 'viewBox').split(/\s+/).map(Number);
const ground = attr(/<rect[^>]*>/.exec(svg)[0], 'fill');
const shapes = [...svg.matchAll(/<path[^>]*>/g)].map(([tag]) => ({ colour: attr(tag, 'fill'), d: attr(tag, 'd'), transform: attr(tag, 'transform') ?? '' }));

export const NECK_LABEL = {
  ground,
  /** The label's width for its height. */
  ratio: W / H,
  /** Its shapes at (x, y), w wide, as white svg bodies with the colour each is woven in. */
  shapes: (x, y, w) =>
    shapes.map((q) => ({
      colour: q.colour,
      body: `<g transform="translate(${x} ${y}) scale(${w / W})"><path fill="#fff" transform="${q.transform}" d="${q.d}"/></g>`,
    })),
};
