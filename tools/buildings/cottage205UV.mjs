import layout from './cottage205Charts.json' with { type: 'json' };

// Local art coordinates run from the upper left to the lower right. The
// baker supplies matched gutters. Split repeating faces at integer UVs.
export function cottageUV(name, u, v) {
  const chart = layout.charts[name];
  if (!chart) throw new Error('Unknown cottage material ' + name);
  const [x, y, width, height] = chart;
  return [(x + u * width) / layout.width, 1 - (y + v * height) / layout.height];
}
