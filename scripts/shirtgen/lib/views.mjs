// Camera framing for the four product views. Every whole-garment view in the range uses the
// same scale and puts the collar top at the same height, so a short boxy Cuban shirt and a long
// curved-hem shirt compare honestly (imagery brief: "every shirt at the same scale").

export const VIEWS = ['front', 'back', 'collar', 'cuff'];

// px per cm at a 1600 px wide master. 16.3 keeps the widest shirt (about 81 cm across the
// sleeves) inside the centre 1333 px, so a 2:3 crop of the 4:5 master never cuts a sleeve.
export const DEFAULT_SCALE = 16.3;

export function poseFor(viewName, style = {}) {
  if (viewName === 'back') return 'back';
  // a long sleeve's cuff is shown on its own (the home-hero composition); a short sleeve's
  // hem is shown on the shirt, with the armhole and the body beside it
  if (viewName === 'cuff') return style.sleeve === 'half' || style.garment === 't-shirt' ? 'front' : 'cuff';
  return 'front';
}

export function frameFor(scene, viewName, W, H, o = {}) {
  const k = W / 1600;
  if (viewName === 'front' || viewName === 'back') {
    const s = (o.scale ?? DEFAULT_SCALE) * k;
    // collar top at 16.5% of the frame height; a T-shirt is shorter than a shirt, so it starts a
    // little lower and lies in the middle of the frame as the shirts do
    const top = (o.collarTop ?? 0.165) + (scene.style.garment === 't-shirt' ? 0.022 : 0);
    // the shirts' collars reach 2 cm above the shoulder; a T-shirt says where its rib ends
    return { W, H, s, ox: -W / 2 / s, oy: (scene.anchors.top ?? -2.0) - (top * H) / s };
  }
  if (viewName === 'collar') {
    const b = scene.anchors.collar;
    const bw = b.x1 - b.x0;
    const s = Math.min(66, (0.8 * 1600) / bw) * k * (o.zoom ?? 1);
    const cy = (b.y0 + b.y1) / 2;
    return { W, H, s, ox: -W / 2 / s, oy: cy - (0.44 * H) / s };
  }
  if (viewName === 'cuff') {
    const a = scene.anchors;
    if (a.cuff) {
      // the home-hero composition: cuff button on the lower third, left of centre
      const s = 68 * k * (o.zoom ?? 1);
      const [bx, by] = a.cuff.button;
      return { W, H, s, ox: bx - (0.42 * W) / s, oy: by - (0.667 * H) / s };
    }
    const g = scene.sleeves.R;
    // a T-shirt's crop is a little closer, to show the two rows of its twin-needle hem
    const s = (scene.style.garment === 't-shirt' ? 56 : 46) * k * (o.zoom ?? 1);
    const mid = [(g.T[0] + g.B[0]) / 2, (g.T[1] + g.B[1]) / 2];
    const c = [(mid[0] + scene.m.A[0]) / 2 + 0.5, (mid[1] + scene.m.A[1]) / 2 + 1.5];
    return { W, H, s, ox: c[0] - (0.5 * W) / s, oy: c[1] - (0.5 * H) / s };
  }
  throw new Error(`Unknown view "${viewName}" (expected ${VIEWS.join(' | ')})`);
}
