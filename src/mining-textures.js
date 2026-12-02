import { TOOL_SPRITES } from './tool-art.js';
import { STONE_MATERIALS, MINERALS, TOOL_DEFINITIONS } from './mining-content.js';

const shade=(hex,k)=>'#'+hex.slice(1).match(/../g).map(c=>Math.min(255,Math.round(parseInt(c,16)*k)).toString(16).padStart(2,'0')).join('');
const clear = '#00000000';
const stoneArt = {
  granite: {
    rough: ['#aa7866', '#986455', '#c9927b', '#b78470'],
    polished: ['#ad7c69', '#8e5f52', '#cf9b82', '#ba8771'],
    grain: [[0,1,3,2,2],[5,0,2,2,1],[9,2,4,2,3],[14,0,2,3,2],[3,4,5,2,3],
      [1,7,2,3,1],[6,7,4,2,2],[12,5,3,3,1],[11,10,3,2,2],[4,11,4,2,1],[0,14,3,2,3],[8,14,4,2,3],[14,13,2,2,1]],
  },
  andesite: {
    rough: ['#8a8e8e', '#747d7e', '#a5aaaa', '#969e9b'],
    polished: ['#929798', '#747c7c', '#b1b6b6', '#9ea5a4'],
    grain: [[1,1,4,2,3],[7,0,3,2,1],[13,1,3,3,2],[4,5,3,3,2],[0,6,3,2,1],[9,4,4,2,1],
      [12,7,4,3,3],[2,10,4,2,3],[7,9,3,4,2],[11,12,3,2,1],[0,14,3,2,2],[5,14,4,2,1],[14,14,2,2,2]],
  },
  diorite: {
    rough: ['#d0d1cf', '#a5a9aa', '#ecebe4', '#bbc1bf'],
    polished: ['#d4d5d2', '#aeb2b3', '#eeede7', '#c3c8c7'],
    grain: [[1,0,3,3,2],[6,1,4,2,3],[12,0,2,2,1],[3,4,3,2,1],[8,4,4,2,2],[13,4,3,2,3],
      [1,7,3,3,3],[5,8,4,2,2],[11,8,2,3,1],[13,10,3,3,2],[1,12,4,3,2],[6,12,3,3,1],[10,14,5,2,3]],
  },
};

const ingot = [
  '.....111111..', '...113444411.', '..1344444431.', '.133333333331',
  '1333333333211', '133333322211.', '.1222222111..', '..1111111....',
];
const mineralArt = {
  iron: [['#62676b', '#828c91', '#bcc5c6', '#e6ebe7'], ingot, 1, 4],
  gold: [['#955628', '#bc7f21', '#eab52d', '#ffe17a'], ingot, 1, 4],
  coal: [['#242c32', '#37434a', '#505c60', '#718081'], [
    '....11111..', '..1133331..', '.133334331.', '13333433211',
    '13333222221', '13223222321', '13222223211', '.122222211.',
    '..1112211..', '...11111...',
  ], 3, 3],
  lapis: [['#15315a', '#24468b', '#4167c4', '#7397e0'], [
    '........11.', '......11311', '....1134431', '...13443331',
    '..133332231', '.134322321.', '133323321..', '13223321...',
    '1322221....', '.11111.....',
  ], 2, 3],
  redstone: [['#761e29', '#b33237', '#db4c43', '#f2815d'], [
    '.....111.....', '...113431..1.', '..13343321131',
    '..14333333321', '.13333232111.', '1132323321...',
    '13233322211..', '12222111221..', '.1111..111...',
  ], 2, 4],
  diamond: [['#175f70', '#237e97', '#4ccbd0', '#a4f3e8'], [
    '.....111....', '...114411...', '..14444331..', '.1444333331.',
    '144333333321', '143333332221', '133333222221', '.1333222221.',
    '..13322221..', '...132221...', '....1221....', '.....11.....',
  ], 2, 2],
  emerald: [['#18563c', '#278049', '#43c56d', '#a8ed93'], [
    '....111...', '...14441..', '..1444431.', '.144433321',
    '1443333321', '1433333221', '1333333221', '1333322221',
    '.13332221.', '..132221..', '...1221...', '....11....',
  ], 3, 2],
};

const deposits = {
  coal: ['#363b3e', '#535c61', '#68747a'],
  iron: ['#946e5d', '#c5967d', '#ebbea0'],
  gold: ['#aa741e', '#e9ad32', '#ffcf63'],
  lapis: ['#344c8b', '#577cca', '#7fa0e0'],
  redstone: ['#991f29', '#d84240', '#f77057'],
  diamond: ['#2f8794', '#62d0d8', '#a2eee7'],
  emerald: ['#287e59', '#50c77b', '#93e79a'],
};
const oreVeins = [
  [[2, 2], [10, 4], [5, 8], [11, 12], [1, 13]],
  [[4, 1], [11, 3], [2, 7], [9, 9], [5, 13]],
  [[1, 3], [9, 1], [12, 7], [3, 10], [8, 13]],
];
const mineralPatches = [
  ['.55.', '5443', '.33.'], ['.5.', '443', '.34'], ['55.', '444', '33.'],
  ['.54', '443', '.3.'], ['.55', '443', '33.'],
];

function registerStoneVariants(tile) {
  for (const [id, { rough, polished, grain }] of Object.entries(stoneArt)) {
    tile(id, rough, r => {
      for (const [x, y, w, h, color] of grain) {
        r(x, y, w, h, color);
        r(x + 1, y + h, 1, 1, color);
      }
    });
    tile('polished.' + id, polished, r => {
      r(0, 0, 16, 1, 2); r(0, 1, 1, 14, 2);
      r(0, 15, 16, 1, 1); r(15, 1, 1, 14, 1);
      for (const [x, y, color] of [[4, 4, 2], [11, 5, 3], [7, 9, 1], [10, 12, 3]]) r(x, y, 1, 1, color);
    });
  }
}

function registerMineralArt(tile, stone, paintRows) {
  for (const [id, [palette, rows, x, y]] of Object.entries(mineralArt)) {
    const item = MINERALS.find(record => record[0] === id)[5];
    tile(item, [clear, ...palette], r => paintRows(r, rows, x, y));
  }

  Object.entries(deposits).forEach(([id, colors], index) => {
    tile(id + '.ore', [...stone.palette, ...colors], r => {
      stone.indices.forEach((color, pixel) => r(pixel % 16, Math.floor(pixel / 16), 1, 1, color));
      oreVeins[index % oreVeins.length].forEach(([x, y], vein) =>
        paintRows(r, mineralPatches[(vein + index) % mineralPatches.length], x, y));
    });
    const [edge, shadow, base, shine] = mineralArt[id][0];
    tile(id + '.block', [base, edge, shadow, shine], r => {
      r(0, 0, 16, 1, 3); r(0, 1, 1, 14, 3);
      r(1, 14, 14, 1, 2); r(14, 1, 1, 13, 2); r(0, 15, 16, 1, 1); r(15, 1, 1, 14, 1);
      if (id === 'coal' || id === 'lapis' || id === 'redstone') {
        r(3, 4, 4, 3, 2); r(8, 8, 5, 3, 2); r(5, 11, 3, 2, 2);
        r(4, 4, 3, 1, 3); r(9, 8, 3, 1, 3);
      } else {
        r(3, 3, 9, 1, 3); r(3, 4, 1, 7, 3);
        r(4, 11, 8, 1, 2); r(11, 4, 1, 7, 2);
      }
    });
  });
}

export function registerMiningTextures(tile, tiles, paintRows) {
  registerStoneVariants(tile);
  registerMineralArt(tile, tiles.get('stone'), paintRows);
  for(const [id,, ,color] of STONE_MATERIALS)if(!tiles.has(id)) {
    const mossy=id.startsWith('mossy.'),palette=[color,shade(color,.72),shade(color,1.12),shade(color,.9), '#4d7540','#78944f'];
    tile(id,palette,r=>{
      if(id.includes('bricks')) {
        for(const y of [0,8]){r(0,y,16,1,1);r(0,y+1,16,1,2);r(y?8:2,y,1,8,1);}
        r(4,4,6,1,3);r(10,12,4,1,3);
        if(id.startsWith('cracked'))for(const [x,y] of [[5,1],[6,2],[6,3],[7,4],[7,5],[11,9],[10,10],[10,11],[9,12]])r(x,y,1,2,1);
        if(id.startsWith('chiseled')) {r(2,2,12,12,1);r(3,3,10,10,2);r(4,4,8,8,0);r(6,6,4,4,1);r(7,7,2,2,3);}
      } else if(id.includes('cobblestone')) {
        r(0,0,16,16,1);for(const [x,y,w,h] of [[1,1,6,6],[9,1,6,4],[1,9,4,6],[7,8,8,7]]){r(x,y,w,h,0);r(x,y,w-1,1,2);}
      } else {
        for(let y=1;y<16;y+=4)for(let x=1;x<16;x+=4) {const n=(x*7+y*3)%3+1;r(x,y,2+(x+y)%2,2,n);}
      }
      if(mossy)for(const [x,y] of [[1,5],[2,6],[10,2],[11,3],[6,11],[7,12],[13,13]]){r(x,y,2,2,4);r(x,y,1,1,5);}
    });
  }
  for(const id of TOOL_DEFINITIONS.keys()) {
    const art=TOOL_SPRITES[id];
    tile(id,art.palette,r=>art.rows.forEach((row,y)=>[...row].forEach((color,x)=>r(x,y,1,1,parseInt(color,36)))));
  }
  for(const wet of [false,true])tile(wet?'farmland.wet':'farmland.dry',wet?['#69472f','#3f3023','#805638']:['#a47145','#765035','#b38251'],r=>{
    for(let z=1;z<16;z+=4){r(0,z,16,2,1);r(0,z-1,16,1,2);}r(3,5,2,1,0);r(11,13,2,1,0);
  });
}
