// Original Block By Block pixel art. Rows run from top to bottom.
const clear = '#00000000';
const bowPalette = [
  clear, '#462b26', '#774632', '#ad7043', '#dba061',
  '#f0dfbb', '#a98255', '#c3d0d1', '#e9e8d9', '#684837',
];

function trace(from, to, paint) {
  let [x, y] = from;
  const [endX, endY] = to;
  const dx = Math.abs(endX - x), dy = -Math.abs(endY - y);
  const stepX = x < endX ? 1 : -1, stepY = y < endY ? 1 : -1;
  let error = dx + dy;
  while (true) {
    paint(x, y);
    if (x === endX && y === endY) break;
    const twice = 2 * error;
    if (twice >= dy) { error += dy; x += stepX; }
    if (twice <= dx) { error += dx; y += stepY; }
  }
}

function sprite(palette, draw) {
  const grid = Array.from({ length: 16 }, () => Array(16).fill(0));
  const pixel = (x, y, color) => {
    if (x >= 0 && x < 16 && y >= 0 && y < 16) grid[y][x] = color;
  };
  const rect = (x, y, width, height, color) => {
    for (let yy = y; yy < y + height; yy++) {
      for (let xx = x; xx < x + width; xx++) pixel(xx, yy, color);
    }
  };
  const line = (from, to, color) => trace(from, to, (x, y) => pixel(x, y, color));
  draw(pixel, rect, line);
  return { palette, rows: grid.map(row => row.join('')) };
}

const limbPaths = [
  [[2,13],[2,10],[3,7],[5,5],[8,3],[11,2],[13,2]],
  [[3,13],[2,10],[3,7],[5,5],[8,3],[11,2],[13,3]],
  [[4,14],[3,11],[3,8],[5,5],[8,3],[11,3],[14,4]],
  [[5,14],[3,12],[3,8],[5,5],[8,3],[12,3],[14,5]],
];
const nocks = [[8,8],[10,9],[12,11]];
const points = [[1,2],[3,2],[5,4]];

function bowFrame(frame) {
  return sprite(bowPalette, (pixel, rect, line) => {
    const limbs = limbPaths[frame];
    const start = limbs[0], end = limbs.at(-1);
    const nock = nocks[frame - 1];
    if (nock) {
      line(start, nock, 5);
      line(nock, end, 5);
    } else {
      line(start, end, 5);
    }
    for (let i = 1; i < limbs.length; i++) {
      trace(limbs[i - 1], limbs[i], (x, y) => {
        pixel(x, y, 1);
        pixel(x + 1, y + 1, 1);
      });
    }
    for (let i = 1; i < limbs.length; i++) {
      trace(limbs[i - 1], limbs[i], (x, y) => {
        pixel(x, y, 3);
        pixel(x + 1, y + 1, 2);
      });
    }
    line([3,7], [5,5], 4);
    line([8,3], [10,3], 4);
    rect(5, 5, 2, 2, 9);
    pixel(5, 5, 4);
    pixel(...start, 4);
    pixel(...end, 4);
    if (nock) {
      const tip = points[frame - 1];
      line(tip, nock, 6);
      rect(tip[0], tip[1], 2, 2, 7);
      pixel(tip[0] + 2, tip[1] + 1, 7);
      pixel(nock[0] - 1, nock[1], 8);
      pixel(nock[0], nock[1] - 1, 8);
      pixel(...nock, 5);
    }
  });
}

export const ARCHERY_SPRITES = {
  bow: bowFrame(0),
  'bow.pull.0': bowFrame(1),
  'bow.pull.1': bowFrame(2),
  'bow.pull.2': bowFrame(3),
  arrow: sprite([clear, '#564134', '#a37c54', '#8d9ca0', '#d5ddda', '#aba78d', '#f0e8cf'],
    (pixel, rect, line) => {
      line([2,13], [13,2], 1);
      line([3,12], [12,3], 2);
      rect(11, 2, 3, 2, 3); rect(12, 2, 2, 1, 4); pixel(13, 4, 3);
      rect(2, 10, 2, 3, 5); line([2,10], [3,11], 6);
      rect(3, 12, 3, 2, 5); line([4,12], [5,12], 6);
      pixel(2, 13, 1);
    }),
  string: sprite([clear, '#847d7b', '#bab4a9', '#ede1c8'],
    (pixel, rect, line) => {
      for (const [from, to] of [
        [[3,11],[5,13]], [[5,13],[9,13]], [[9,13],[12,10]], [[12,10],[12,7]],
        [[12,7],[10,5]], [[10,5],[7,5]], [[7,5],[5,7]], [[5,7],[5,9]],
        [[5,9],[7,10]], [[7,10],[9,9]], [[9,9],[10,7]], [[10,7],[13,3]],
      ]) line(from, to, 1);
      line([4,11], [6,12], 3); line([6,12], [9,12], 2);
      line([6,7], [8,5], 3); line([9,9], [11,6], 2); pixel(13, 3, 3);
    }),
  feather: sprite([clear, '#777d81', '#b7bdba', '#eeeadc', '#faf3e6'],
    (pixel, rect, line) => {
      line([2,14], [13,3], 1);
      const vanes = [
        [11,2,3],[10,3,4],[8,4,6],[7,5,6],[6,6,6],
        [5,7,6],[4,8,6],[4,9,5],[3,10,5],[3,11,3],[3,12,2],
      ];
      for (const [x, y, width] of vanes) {
        rect(x, y, width, 1, 2);
        rect(x, y, Math.max(1, width - 2), 1, 3);
      }
      line([5,10], [12,3], 4);
      pixel(3, 13, 1);
    }),
};

const bonePalette = ['#d1c8b5','#a39886','#f0e6d1','#c0b39c','#504a46','#302f37','#e2d7c2'];
export const SKELETON_SPRITES = {
  'skeleton.bone': sprite(bonePalette, (pixel, rect) => {
    rect(0, 0, 2, 16, 3); rect(14, 0, 2, 16, 1);
    rect(4, 1, 6, 2, 2); rect(5, 3, 2, 6, 6); rect(3, 12, 7, 1, 6);
    rect(1, 15, 13, 1, 3); rect(11, 7, 2, 7, 3);
  }),
  'skeleton.skull.side': sprite(bonePalette, (pixel, rect) => {
    rect(0, 0, 16, 2, 6); rect(2, 2, 10, 2, 2);
    rect(11, 5, 4, 5, 3); rect(12, 10, 4, 3, 1);
    rect(0, 13, 16, 3, 3); rect(4, 11, 5, 1, 6); rect(9, 4, 1, 3, 6);
  }),
  'skeleton.skull.front': sprite(bonePalette, (pixel, rect) => {
    rect(0, 0, 16, 2, 6);
    rect(2, 2, 9, 2, 2); rect(1, 4, 5, 1, 6); rect(10, 4, 5, 1, 6);
    rect(0, 10, 3, 4, 3); rect(13, 10, 3, 4, 3);
    rect(2, 6, 5, 3, 5); rect(9, 6, 5, 3, 5);
    rect(2, 6, 1, 3, 4); rect(13, 6, 1, 3, 4);
    rect(3, 9, 3, 1, 1); rect(10, 9, 3, 1, 1);
    rect(7, 9, 2, 2, 4); pixel(8, 10, 5);
    rect(3, 12, 10, 2, 4); rect(4, 12, 8, 2, 6);
    for (const x of [5, 8, 11]) pixel(x, 13, 3);
    rect(3, 14, 10, 1, 3); rect(0, 15, 16, 1, 3);
  }),
};
