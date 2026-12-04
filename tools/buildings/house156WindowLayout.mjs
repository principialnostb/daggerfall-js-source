// Native ARCH3D 156 uses 112:3 once on the street and twice on the rear.
// The climate-correct 012:3 pane spans 48 of the 64 horizontal texels on
// a 1.6 m wall bay, and rows 36..70 of a 128-texel, 3.225 m high wall.
export const HOUSE156_WINDOW = {centre:2.4, halfWidth:.60, sill:1.4613, spring:1.755, rise:.563};
export const house156Windows = [
  {wall:'street', centre:HOUSE156_WINDOW.centre},
  {wall:'rear', centre:-.8},
  {wall:'rear', centre:.8},
];
