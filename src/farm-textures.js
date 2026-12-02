const clear = '#00000000';
const wheatHeights = [
  [0, 2, 0, 3, 1], [2, 4, 1, 4, 2], [3, 5, 3, 6, 3], [5, 7, 4, 8, 5],
  [6, 9, 6, 10, 7], [8, 11, 8, 12, 9], [10, 13, 10, 14, 11], [11, 15, 12, 14, 13],
];
const potatoShoots = [
  [[7, 3, -1], [9, 2, 1]],
  [[6, 5, -1], [10, 4, 1], [8, 6, 1]],
  [[4, 7, -1], [7, 10, 1], [10, 8, -1], [12, 5, 1]],
  [[3, 7, 1], [6, 11, -1], [8, 13, 1], [11, 10, 1], [13, 6, -1]],
];

function registerCropArt(tile, paintRows) {
  wheatHeights.forEach((heights, stage) => {
    const ripe = stage >= 5;
    const palette = ripe
      ? [clear, '#826034', '#bf903c', '#e1ad4b', '#f5d373']
      : [clear, '#385c35', '#619540', '#8abc50', '#b9cd60'];
    tile('wheat.stage.' + stage, palette, r => {
      heights.forEach((height, index) => {
        if (!height) return;
        const x = 2 + index * 3, top = 16 - height;
        const lean = index % 2 === 0 ? -1 : 1;
        r(x, top, 1, height, 1);
        if (height < 4) {
          r(x, top, 1, 1, 3);
          return;
        }
        r(x, top + 2, 1, height - 3, 2);
        r(x + lean, 13 - index % 2, 1, 2, 2);
        if (ripe) {
          r(x, top, 1, 1, 4);
          r(x - 1, top + 1, 3, 4, 3);
          r(x - 1, top + 1, 1, 2, 4); r(x + 1, top + 3, 1, 2, 2);
          r(x, top + 5, 1, 1, 3);
        } else {
          r(x + lean, top, 1, 2, 3);
          if (height > 6) r(x - lean, top + 3, 1, 2, 3);
        }
      });
    });
  });
  potatoShoots.forEach((shoots, stage) => tile('potato.stage.' + stage,
    [clear, '#365e36', '#4e8439', '#73a846', '#9bc75c'], r => {
      for (const [x, height, lean] of shoots) {
        const top = 16 - height;
        r(x, top + 1, 1, height - 1, 1);
        r(x + lean, top, 2, 2, 3);
        if (height < 4) continue;
        r(x - 1, top + 2, 3, 2, 2);
        if (height < 7) continue;
        r(x - 2, top + 3, 4, 2, 2); r(x - 2, top + 3, 2, 1, 4);
        r(x, top + 5, 3, 2, 2); r(x + 1, top + 5, 2, 1, 3);
        if (height > 8) {
          r(x - 2, top + 7, 3, 2, 1); r(x - 2, top + 7, 2, 1, 3);
        }
      }
    }));
  tile('short.grass', [clear, '#407b35', '#5c9c40', '#81b94a', '#a4c85c'], r => {
    paintRows(r, [
      '......3......', '......3....4.', '.4....32...3.', '.33...32..33.',
      '..32..32..32.', '..322.32.322.', '...322322321.', '.3..3223221..',
      '..323223221..', '...32223221..', '....3223221..', '....122221...',
    ], 1, 4);
  });
  tile('wheat.seeds', [clear, '#34682e', '#6da23d', '#a5c75b'], r => {
    for (const [x, y] of [[8, 3], [4, 6], [11, 7], [2, 10], [7, 11], [11, 12]]) {
      r(x, y, 2, 2, 1); r(x, y, 2, 1, 2); r(x, y, 1, 1, 3);
    }
  });
  tile('wheat', [clear, '#76562e', '#b78b3d', '#d8ab4e', '#f4d67c'], r => {
    paintRows(r, [
      '........41..', '.....4.343..', '.....4433.4.', '....2344343.',
      '....3443443.', '...3234443..', '...233433...', '..133343....',
      '..23431.....', '.22413......', '.3412.......', '1342........',
      '123.........',
    ], 2, 1);
  });
}

export function registerFarmTextures(tile, paintRows) {
  registerCropArt(tile, paintRows);
  tile('carrot', ['#00000000', '#a74729', '#ed822b', '#ffc464', '#3f743c', '#73a34a'], rect => {
    paintRows(rect, [
      '...........5..', '........4.55.5', '........544554',
      '.......134454.', '.....1332314..', '....1332221...',
      '...1322221....', '..1322211.....', '..13221.......',
      '.1321.........', '.121..........', '121...........', '11............',
    ], 1, 1);
  });
  tile('bone', ['#00000000', '#a39482', '#e7dbc8', '#fff3dd'], rect => {
    for (let step = 0; step < 8; step++) {
      rect(4 + step, 11 - step, 2, 2, 1);
      rect(4 + step, 11 - step, 1, 1, 2);
    }
    rect(2, 10, 3, 3, 2); rect(4, 12, 3, 3, 2); rect(2, 10, 2, 1, 3);
    rect(10, 2, 3, 4, 2); rect(12, 4, 3, 3, 2); rect(10, 2, 2, 1, 3);
  });
  tile('bone.meal', ['#00000000', '#958690', '#c8bdb5', '#f8ead5'], rect => {
    for (const [x,y,w] of [[7,6,2],[6,7,5],[5,8,6],[4,9,8],[3,10,10],[3,11,11],[4,12,9],[6,13,5]]) {
      rect(x,y,w,1, y < 10 ? 3 : y < 12 ? 2 : 1);
    }
    rect(5,10,4,1,3); rect(10,9,2,1,2); rect(1,12,1,1,2); rect(13,8,1,1,3); rect(14,13,1,1,2);
  });
  for (let stage = 0; stage < 4; stage++) tile('carrot.stage.' + stage, ['#00000000', '#3b693b', '#699a47', '#94b85c', '#e58b39'], rect => {
    const height = 4 + stage * 2;
    for (const [x, length] of [[4, height - 1], [8, height], [12, height - 2]]) {
      rect(x, 16 - length, 1, length, 1);
      rect(x - 1, 16 - length, 2, 2, 2);
      rect(x + 1, 17 - length, 2, 1, 3);
      if (stage >= 2) { rect(x - 2, 19 - length, 3, 2, 2); rect(x + 1, 20 - length, 2, 2, 2); }
      if (stage === 3) rect(x - 1, 14, 2, 2, 4);
    }
  });
  tile('particle.heart', ['#00000000', '#bc4c58', '#f4727b', '#ffb6ab'], rect => {
    rect(2, 3, 5, 5, 1); rect(9, 3, 5, 5, 1); rect(3, 4, 10, 6, 2);
    rect(4, 9, 8, 2, 2); rect(6, 11, 4, 2, 1); rect(7, 13, 2, 1, 1);
    rect(4, 5, 2, 2, 3);
  });
  tile('particle.fertile', ['#00000000', '#83b958', '#d8efa0'], rect => {
    rect(7, 2, 2, 12, 1); rect(2, 7, 12, 2, 1); rect(6, 6, 4, 4, 2);
  });
}
