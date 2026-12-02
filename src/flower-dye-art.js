// Original 16 × 16 art for Block By Block. Palette indices run left to right, top to bottom.
const clear = '#00000000';

export const DYE_COLORS = {
  white: '#ece7d9', red: '#bd4b48', orange: '#d98745', yellow: '#e3bb53',
  'light.blue': '#74b6d5', blue: '#526db0', purple: '#8356a6', pink: '#db8fa9',
  magenta: '#bf5d9d', green: '#547d48', lime: '#8fbc53', cyan: '#438f96',
  'light.gray': '#a5aaa7', gray: '#666e74', black: '#333039', brown: '#795337',
};

// Flower IDs, names, one-flower dye yields, and each plant's distinct silhouette.
const flowers = [
  ['cloud.daisy', 'Cloud Daisy', 'white', 5, 3, 7, ['..55..','.5555.','554455','554455','.5555.','..55..'], ['f9f0db','fff8ea','c4bca8','d9a34b']],
  ['ember.poppy', 'Ember Poppy', 'red', 4, 4, 8, ['.55..55.','55555555','56544565','55544555','.555555.','..6666..'], ['bd4749','ee6b5d','8d3b48','50313b']],
  ['honey.cup', 'Honeycup', 'yellow', 4, 5, 7, ['6......6','65....56','65555556','.565566.','..6666..','...77...'], ['f1c758','ffdc72','cb8a37','975735']],
  ['copper.lantern', 'Copper Lantern', 'orange', 5, 2, 8, ['..66..','.6556.','655556','655556','.6556.','.6776.','..77..'], ['e89449','f7b15b','b8643e','733f3e']],
  ['sky.bells', 'Skybells', 'light.blue', 4, 4, 7, ['.566....','.556..6.','..66.556','....5556','...5566.','...66...'], ['8dc7e6','bbdff0','539abc','4f7193']],
  ['blue.star', 'Blue Star', 'blue', 3, 3, 7, ['....5....','....5....','.6.555.6.','..55455..','555444555','..55455..','.6.555.6.','....6....'], ['617bcc','8299e1','465a98','f4ce72']],
  ['violet.spire', 'Violet Spire', 'purple', 5, 1, 7, ['..5..','..66.','.556.','56566','.566.','65566','..76.','..77.'], ['9d68be','bf91d5','774e97','59416e']],
  ['rose.clover', 'Rose Clover', 'pink', 4, 5, 7, ['..66.66.','.6556556','.5555556','..55666.','...777..'], ['e998ae','ffc5c7','be668d','934f70']],
  ['magenta.aster', 'Magenta Aster', 'magenta', 3, 3, 8, ['.6..5..6.','..5.5.5..','...565...','555444555','...545...','..5.6.5..','.6.....6.'], ['cb5ca8','ee89c6','9f4487','ffd982']],
  ['ink.thistle', 'Ink Thistle', 'black', 4, 2, 8, ['.5.5.5.5','65556556','.556556.','..6666..','..7667..','...77...'], ['51485f','787084','382f43','625863']],
  ['rust.yarrow', 'Rust Yarrow', 'brown', 2, 3, 7, ['...55.....','..556.55..','55.6.55655','556..6.556','.6.65.6.6.','...556....','....6.....'], ['ac754a','d0a46e','84563c','6e4938']],
  ['moss.bloom', 'Moss Bloom', 'green', 3, 5, 8, ['..55.55..','.566.566.','555666655','.6666666.','..67776..','...777...'], ['7caa5c','b6cb77','587f54','41634a']],
];

export const FLOWER_DYES = flowers.map(([id, name, dye]) => ({ id, name, dye: dye + '.dye' }));

function tile(palette, draw) {
  const pixels = Array.from({ length: 16 }, () => Array(16).fill(0));
  const rect = (x,y,w,h,index) => {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) pixels[yy][xx] = index;
    }
  };
  const rows = (x,y,pattern) => pattern.forEach((row,dy) => {
    [...row].forEach((pixel,dx) => { if (pixel !== '.') rect(x + dx,y + dy,1,1,Number(pixel)); });
  });
  draw(rect, rows);
  return { palette, rows: pixels.map(row => row.join('')) };
}

function blend(a, b, ratio) {
  const rgb = [1,3,5].map(offset => {
    const n = parseInt(a.slice(offset,offset + 2),16);
    const m = parseInt(b.slice(offset,offset + 2),16);
    return Math.round(n + (m - n) * ratio).toString(16).padStart(2,'0');
  });
  return '#' + rgb.join('');
}

const bloomSprites = Object.fromEntries(flowers.map(([id,, ,x,y,stem,pattern,[petal,high,shade,center]], index) => {
  const palette = [clear,'#36583c','#517c4c','#78a75d','#' + center,'#' + petal,'#' + shade,'#' + high];
  const lean = (index % 3) - 1;
  const leavesY = 10 + (index % 2);
  return [id,tile(palette,(rect,rows) => {
    rect(stem, y + 3, 1, 12 - y, 2);
    rect(stem + 1, y + 4, 1, 11 - y, 1);
    rows(stem - 4, leavesY, ['32....','2332..','..221.','...12.']);
    rows(stem, leavesY - 2 + lean, ['....3','..332','12321','.21..']);
    rect(stem,13,1,3,2);
    rect(stem+1,13,1,2,1);
    rows(x,y,pattern);
  })];
}));

export const FLOWER_DYE_SPRITES = { ...bloomSprites };
const art = FLOWER_DYE_SPRITES;
for (const [color, base] of Object.entries(DYE_COLORS)) {
  const shadow = blend(base,'#211d2c',.38);
  const shade = blend(base,'#211d2c',.19);
  const highlight = blend(base,'#fff3d1',.21);
  const glint = blend(base,'#fff8e9',.43);

  art[color + '.dye'] = tile([clear,shadow,base,highlight,glint], (_,rows) => {
    rows(3,4,['....44....','...4334...','..433223..','.33222321.','3332322221','3222222211','.21111111.','...1111...']);
    rows(10,6,['.3','.2']);
  });

  art[color + '.wool'] = tile([base,shade,highlight,glint],(rect,rows) => {
    rows(0,0,['.......1........','..222.1...2.....','.22..1...223....','..1.12......11..','2.....11....2...','22.2.....1...222','....2...........','......222..1....','1......3..11.22.','.....1.....22..3','..222...2....1..','....3.1...2...1.','2....12..222....','..2......1...111','...1..2.......2.','...1.3.........2']);
    rect(6,2,1,1,2);
  });

  art[color + '.bed.blanket'] = tile([base,shade,highlight,glint,shadow],(rect,rows) => {
    rect(0,0,16,1,4); rect(0,15,16,1,4);
    rect(0,1,1,14,1); rect(15,1,1,14,1);
    rect(2,2,12,1,2); rect(2,13,12,1,1);
    rows(3,4,['22........','.2...11...','..........','...22.....','...2......','......11..','......1...','..11......']);
    rect(13,3,1,10,2);
  });

  art[color + '.bed.item'] = tile([clear,'#6f4d36','#9f744d',shade,base,highlight,'#f1e7d1','#cbbca8'],(_,rows) => {
    rows(1,2,['.........667..','.......666677.','.....557666773','...55544777333','..554444433333','.5444444333311','5444444333312.','3444443333112.','1333333311.1..','.11111112..1..','..12..1.......','..1...1.......']);
  });

  // The transparent center stays tinted. Alpha follows RRGGBBAA.
  art[color + '.stained.glass'] = tile([base + '31', shade + '99', highlight + 'c8', glint + '88'],(rect,rows) => {
    rect(0,0,16,1,2); rect(15,0,1,16,1);
    rect(0,15,16,1,1); rect(0,0,1,16,2);
    rows(2,2,['..33','..3.','.3..','3...']);
    rows(10,10,['..3.','.3..','3...']);
  });
}

const chop = [
  '.........12..','........1222.','.......122321','......1223321','....12223331.','...12233331..',
  '..122433331..','.522443331...','552443331....','55233331.....','.553331......','..1111.......',
];
art['raw.mutton'] = tile([clear,'#914956','#cd7880','#e98c95','#b75f69','#efd2b5'],(_,rows) => rows(1,2,chop));
art['cooked.mutton'] = tile([clear,'#603d34','#a46548','#c28657','#774c3e','#d7b999'],(_,rows) => rows(1,2,chop));
