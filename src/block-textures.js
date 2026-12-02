import { ARCHERY_SPRITES, SKELETON_SPRITES } from './archery-art.js';
import { EXPLOSIVE_TEXTURES } from './boomer-art.js';
import { registerExtraTextures } from './extra-textures.js';
// Original, deterministic pixel art. Logical rows run from top to bottom.
// No per-block textures, external artwork, random speckle or runtime canvases.
import { registerMiningTextures } from './mining-textures.js';
import { registerFarmTextures } from './farm-textures.js';
import { registerNetherTextures } from './nether-textures.js';
import { TRAPDOOR_SPRITES } from './oak-pine-trapdoor-art.js';
import { WILDLANDS_SPRITES } from './wildlands-art.js';
import { FLOWER_DYE_SPRITES } from './flower-dye-art.js';
import { BOAT_SPRITES } from './templecraft-boat-art.js';
import { CHEST_FACES, CHEST_PALETTE } from './chest-art.js';
export const BLOCK_TEXTURES = new Map();
function tile(id, palette, paint) {
  const indices = new Uint8Array(256);
  const rect = (x, y, w, h, color) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) indices[((j + 16) % 16) * 16 + ((i + 16) % 16)] = color;
  };
  paint(rect);
  BLOCK_TEXTURES.set(id, { size: 16, palette, indices });
}
function paintRows(rect, rows, x = 0, y = 0) {
  rows.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) {
      if (row[dx] !== '.') rect(x + dx, y + dy, 1, 1, Number(row[dx]));
    }
  });
}
tile('stone', ['#929da4', '#9da7ad', '#87939b'], r => {
  r(1, 3, 6, 2, 1); r(9, 10, 5, 3, 2); r(3, 13, 3, 1, 1); r(12, 1, 3, 1, 2);
});
tile('bedrock', ['#41474b', '#697075', '#242b30', '#535c62'], r => {
  r(1, 1, 5, 3, 1); r(3, 4, 3, 2, 2); r(8, 0, 3, 4, 2); r(11, 2, 4, 2, 3);
  r(0, 7, 4, 3, 2); r(5, 7, 6, 2, 3); r(9, 8, 4, 4, 1); r(13, 6, 3, 3, 2);
  r(1, 12, 5, 3, 3); r(6, 11, 2, 4, 2); r(10, 14, 5, 2, 2); r(12, 12, 3, 1, 3);
});
tile('cobblestone', ['#65727a', '#949fa6', '#88959e', '#a5afb4'], r => {
  r(1, 1, 6, 6, 1); r(2, 0, 4, 1, 1); r(0, 2, 1, 4, 1);
  r(9, 0, 6, 5, 2); r(10, 5, 4, 1, 2); r(8, 1, 1, 3, 2);
  r(0, 9, 5, 6, 2); r(1, 8, 3, 1, 2); r(5, 10, 1, 4, 2);
  r(7, 8, 8, 7, 1); r(8, 7, 6, 1, 1); r(8, 15, 6, 1, 1);
  r(2, 2, 4, 1, 3); r(9, 9, 5, 1, 3); r(10, 1, 3, 1, 1);
});
tile('dirt', ['#a47145', '#8f603d', '#b78351'], r => {
  r(2, 2, 4, 2, 2); r(9, 6, 5, 3, 1); r(3, 11, 3, 2, 1); r(11, 13, 3, 1, 2);
});
tile('grass.top', ['#74ba42', '#81c64a', '#68ad39'], r => {
  r(1, 2, 5, 2, 1); r(9, 7, 4, 2, 2); r(3, 12, 5, 1, 1);
});
tile('grass.side', ['#a47145', '#8f603d', '#b78351', '#74ba42', '#68ad39'], r => {
  r(2, 2, 4, 2, 2); r(9, 6, 5, 3, 1); r(3, 11, 3, 2, 1); r(11, 13, 3, 1, 2);
  r(0, 0, 16, 3, 3); r(1, 3, 4, 2, 3); r(8, 3, 5, 1, 3); r(2, 4, 2, 1, 4); r(13, 2, 3, 2, 4);
});
for (const [id,snowy,dirtColors] of [['grass.side','grass.snowy.side',3],['podzol.side','podzol.snowy.side',3]]) {
  const source=id==='grass.side'?BLOCK_TEXTURES.get(id):WILDLANDS_SPRITES[id];
  tile(snowy,[...source.palette.slice(0,dirtColors),'#f0f6fa','#d6e4eb','#becfd9'],rect=>{
    for (let y=0;y<16;y++) for (let x=0;x<16;x++) {
      const i=source.indices?.[y*16+x]??Number(source.rows[y][x]);
      rect(x,y,1,1,i<dirtColors?i:y<2?3:y<4?4:5);
    }
  });
}
tile('sand', ['#edda98', '#e5d08c', '#f4e4ac'], r => {
  r(2, 4, 5, 1, 2); r(10, 10, 4, 1, 1); r(4, 14, 3, 1, 1);
});
tile('gravel', ['#a0a09a', '#878c8a', '#b6b6aa', '#96948e'], r => {
  r(1, 1, 3, 3, 2); r(7, 2, 4, 2, 1); r(13, 0, 2, 3, 3);
  r(2, 7, 4, 3, 1); r(9, 7, 3, 3, 2); r(14, 6, 2, 4, 1);
  r(0, 13, 3, 2, 3); r(6, 12, 3, 3, 2); r(12, 13, 3, 2, 1);
});
tile('oak.bark', ['#997044', '#7c5634', '#b1844c'], r => {
  r(1, 0, 2, 16, 1); r(7, 0, 2, 16, 1); r(13, 0, 1, 16, 1);
  r(4, 0, 2, 6, 2); r(4, 9, 2, 7, 2); r(10, 3, 2, 11, 2);
});
tile('oak.end', ['#c99c61', '#ae7f48', '#dfb77b', '#997044'], r => {
  r(0, 0, 16, 1, 3); r(0, 15, 16, 1, 3); r(0, 0, 1, 16, 3); r(15, 0, 1, 16, 3);
  r(3, 3, 10, 10, 1); r(4, 4, 8, 8, 2); r(6, 6, 4, 4, 1); r(7, 7, 2, 2, 0);
});
tile('oak.planks', ['#c79456', '#9a6d3c', '#d6a466', '#bd874b'], r => {
  for (let y = 0; y < 16; y += 4) {
    r(0, y, 16, 1, 1); r(0, y + 1, 16, 1, 2); r((y * 2 + 3) % 16, y + 1, 1, 3, 1);
  }
  r(3, 6, 5, 1, 3); r(8, 14, 5, 1, 3);
});
tile('glass', ['#00000000', '#dceff4', '#b8d3dc'], r => {
  r(0, 0, 16, 1, 1); r(0, 15, 16, 1, 2); r(0, 0, 1, 16, 1); r(15, 0, 1, 16, 2);
  r(3, 3, 1, 2, 1); r(4, 3, 2, 1, 1); r(11, 10, 1, 2, 1); r(10, 12, 1, 1, 1);
});
tile('oak.leaves', ['#00000000', '#4e913c', '#63ab48', '#78bb55', '#3c7d32'], r => {
  r(0, 1, 5, 4, 1); r(1, 0, 3, 1, 2); r(1, 2, 3, 1, 3);
  r(7, 0, 5, 4, 2); r(8, 1, 3, 1, 3); r(11, 3, 4, 3, 1);
  r(14, 0, 2, 3, 1); r(0, 7, 3, 5, 2); r(1, 8, 2, 1, 3);
  r(4, 5, 6, 5, 1); r(5, 5, 4, 2, 2); r(6, 5, 2, 1, 3); r(8, 8, 3, 3, 4);
  r(12, 8, 4, 4, 2); r(13, 8, 2, 1, 3);
  r(2, 12, 6, 4, 1); r(3, 12, 4, 2, 2); r(4, 12, 2, 1, 3);
  r(10, 13, 5, 3, 1); r(11, 13, 3, 1, 2); r(0, 14, 1, 2, 2);
});
tile('pine.bark', ['#635044', '#493e36', '#7b6450', '#59473c'], r => {
  r(1, 0, 2, 16, 1); r(7, 0, 1, 16, 1); r(12, 0, 2, 16, 1);
  r(4, 1, 1, 5, 2); r(4, 9, 1, 6, 2); r(9, 4, 2, 8, 2); r(14, 7, 2, 4, 3);
});
tile('pine.end', ['#b59b72', '#88704f', '#c5ad84', '#635044'], r => {
  r(0, 0, 16, 1, 3); r(0, 15, 16, 1, 3); r(0, 0, 1, 16, 3); r(15, 0, 1, 16, 3);
  r(3, 3, 10, 10, 1); r(4, 4, 8, 8, 2); r(6, 6, 4, 4, 1); r(7, 7, 2, 2, 0);
});
tile('pine.planks', ['#80634c', '#594738', '#94765a', '#735b47'], r => {
  for (let y = 0; y < 16; y += 4) { r(0, y, 16, 1, 1); r(0, y + 1, 16, 1, 2); r((y * 2 + 5) % 16, y + 1, 1, 3, 1); }
  r(2, 7, 4, 1, 3); r(9, 14, 4, 1, 3);
});
tile('pine.leaves', ['#326b47', '#428359', '#245339', '#509163', '#00000000'], r => {
  r(0, 1, 7, 3, 1); r(2, 4, 7, 2, 2); r(9, 0, 5, 4, 2); r(10, 3, 6, 3, 1);
  r(0, 8, 5, 4, 2); r(4, 7, 7, 4, 1); r(9, 11, 7, 3, 2); r(1, 13, 7, 3, 1);
  for (const [x, y] of [[2, 2], [11, 4], [5, 8], [2, 14], [13, 12]]) r(x, y, 3, 1, 3);
  // Connected foliage with irregular binary holes across every quadrant.
  // About one fifth open: the canopy remains dense, without a green overlay.
  for (const [x, y, w, h] of [[1, 1, 2, 1], [6, 0, 1, 2], [11, 1, 2, 1], [14, 3, 1, 2],
    [3, 4, 2, 1], [8, 3, 1, 2], [0, 6, 1, 2], [5, 6, 2, 2], [11, 6, 2, 1], [15, 8, 1, 2],
    [2, 9, 2, 1], [8, 9, 1, 2], [12, 10, 2, 2], [0, 13, 2, 1], [4, 12, 1, 2], [7, 14, 2, 1],
    [11, 14, 1, 2], [14, 15, 2, 1], [6, 10, 1, 1], [10, 4, 1, 1], [3, 15, 1, 1]]) r(x, y, w, h, 4);
});
for (const half of ['lower', 'upper']) {
  tile(`oak.door.${half}`, ['#bc8f55', '#775132', '#d0a369', '#936a40'], r => {
    r(0, 0, 2, 16, 1); r(14, 0, 2, 16, 1); r(2, 0, 12, 1, 2); r(2, 15, 12, 1, 1);
    for (const x of [3, 9]) { r(x, 3, 4, 9, 1); r(x + 1, 4, 2, 7, 3); r(x + 1, 4, 2, 1, 2); }
    if (half === 'lower') r(12, 3, 1, 2, 1);
  });
}
tile('oak.door.item', ['#00000000', '#775132', '#bc8f55', '#d0a369', '#936a40'], r => {
  r(3, 1, 10, 14, 1); r(4, 2, 8, 12, 2); r(4, 2, 8, 1, 3); r(4, 7, 8, 1, 1);
  for (const y of [3, 9]) { r(5, y, 6, 4, 1); r(6, y + 1, 4, 2, 4); r(6, y, 4, 1, 3); r(8, y + 1, 1, 2, 2); }
  r(11, 8, 1, 1, 3);
});
const pineDoor = ['#765637', '#413128', '#906b45', '#584c48', '#a39c86'];
for (const half of ['lower', 'upper']) tile(`pine.door.${half}`, pineDoor, r => {
  for (const x of [0, 5, 10, 15]) r(x, 0, 1, 16, 1);
  for (const x of [1, 6, 11]) r(x, 0, 2, 16, 2);
  const strap = half === 'upper' ? 3 : 10;
  r(1, strap, 14, 2, 3);
  r(2, strap, 1, 1, 4); r(7, strap, 1, 1, 4); r(13, strap, 1, 1, 4);
  if (half === 'upper') {
    r(12, 11, 2, 3, 3); r(12, 11, 2, 1, 4); r(11, 12, 2, 1, 4);
  }
});
tile('pine.door.item', ['#00000000', ...pineDoor], r => {
  r(3, 1, 10, 14, 2); r(4, 2, 8, 12, 1);
  r(4, 2, 2, 12, 3); r(7, 2, 1, 12, 2); r(8, 2, 2, 12, 3);
  for (const y of [4, 11]) { r(4, y, 8, 1, 4); r(5, y, 1, 1, 5); r(10, y, 1, 1, 5); }
  r(10, 8, 2, 2, 4); r(10, 8, 2, 1, 5);
});
for (const face of ['side', 'top', 'front', 'lit']) tile(`furnace.${face}`, ['#909a9e', '#59646a', '#a9b1b4', '#252e34', '#ed9a3a'], r => {
  r(0, 0, 16, 1, 1); r(0, 15, 16, 1, 1); r(0, 0, 1, 16, 1); r(15, 0, 1, 16, 1);
  if (face === 'top') { r(3, 3, 10, 1, 1); r(3, 7, 10, 1, 1); r(3, 11, 10, 1, 1); }
  else if (face === 'side') { r(1, 5, 14, 1, 1); r(1, 10, 14, 1, 1); r(7, 1, 1, 4, 1); r(4, 6, 1, 4, 1); r(11, 11, 1, 4, 1); }
  else { r(3, 3, 10, 3, 3); r(3, 9, 10, 5, 3); r(4, 4, 8, 1, 1); if (face === 'lit') { r(4, 11, 8, 2, 4); r(6, 10, 1, 1, 4); r(10, 10, 1, 1, 4); } }
  r(1, 1, 14, 1, 2);
});
for (const [face, rows] of Object.entries(CHEST_FACES)) {
  tile('chest.' + face, CHEST_PALETTE, rect => paintRows(rect, rows));
}
const workbenchWood = ['#bf8d55', '#583b28', '#d8a56d', '#94633c', '#efc38a', '#775034'];
tile('crafting.top', workbenchWood, r => {
  r(0, 0, 16, 16, 1);
  r(1, 0, 14, 1, 5); r(0, 1, 1, 14, 5);
  r(1, 1, 14, 14, 3);
  // Nine equal four-pixel inlays with one-pixel grooves between them.
  for (const y of [1, 6, 11]) for (const x of [1, 6, 11]) {
    r(x, y, 4, 4, 0); r(x, y, 4, 1, 2); r(x, y + 1, 1, 2, 2);
  }
  r(2, 1, 2, 1, 4); r(12, 6, 2, 1, 4); r(7, 11, 2, 1, 4);
  r(7, 3, 2, 1, 2); r(2, 8, 2, 1, 2); r(12, 13, 2, 1, 2);
});
tile('crafting.side', [...workbenchWood, '#53696d', '#abb9b7', '#623c2b'], r => {
  r(0, 0, 16, 16, 1);
  r(1, 1, 14, 14, 3); r(1, 1, 14, 2, 2);
  r(2, 1, 5, 1, 4); r(10, 1, 4, 1, 4); r(1, 3, 14, 1, 5);
  r(2, 4, 12, 8, 0); r(2, 4, 12, 1, 2); r(2, 11, 12, 1, 3);
  r(2, 12, 12, 1, 5); r(3, 13, 10, 1, 2);
  r(1, 5, 1, 9, 5); r(14, 5, 1, 9, 5);
  // Hammer and handsaw in cool steel so their silhouettes read against wood.
  paintRows(r, ['6776', '6666', '.8..', '.8..', '.8..', '.5..'], 3, 5);
  paintRows(r, ['...88', '..8.8', '..788', '.776.', '776..', '.6...'], 8, 5);
});
tile('stick', ['#00000000', '#765237', '#ab8052', '#c69b63'], r => {
  for (let n = 0; n < 12; n++) { r(2 + n, 12 - n, 2, 2, 1); r(2 + n, 12 - n, 1, 1, 2); }
  r(12, 1, 1, 1, 3); r(4, 10, 1, 1, 3); r(8, 6, 1, 1, 3);
});
for (const cooked of [false,true]) tile(cooked ? 'cooked.porkchop' : 'raw.porkchop', cooked
  ? ['#00000000','#59382a','#965832','#c4894d','#ddb475','#74452d']
  : ['#00000000','#9e455c','#d86e86','#f397a5','#f5c6b4','#b65670'], r => {
  // A diagonal, irregular cut: broad meat and a small fat highlight, no handle.
  for(const [x,y,w] of [[9,2,4],[7,3,7],[5,4,10],[4,5,11],[3,6,12],[2,7,12],
    [2,8,11],[1,9,11],[1,10,10],[2,11,8],[3,12,5],[4,13,3]]) {
    r(x,y,w,1,1);if(w>2)r(x+1,y,w-2,1,2);
  }
  r(8,4,4,1,3);r(6,5,5,1,3);r(5,6,4,1,3);r(4,7,3,1,3);
  r(3,9,4,1,3);r(4,10,3,1,3);r(8,8,3,1,5);r(6,11,2,1,5);
  r(8,4,2,1,4);r(6,5,2,1,4);r(5,6,1,1,4);
  if(cooked){r(10,5,2,1,5);r(8,7,2,1,1);r(5,9,1,2,5);r(10,10,1,1,5);}
});
for (const [id, liquid, shine] of [
  ['bucket', '#4899dc', '#80c3ef'], ['water.bucket', '#4899dc', '#80c3ef'],
  ['lava.bucket', '#ed6927', '#ffcb55'], ['milk.bucket', '#dcded7', '#fff8e7'],
]) tile(id, ['#00000000', '#455463', '#c5d2dc', '#879ba9', '#385362', liquid, shine], r => {
  const filled = id !== 'bucket';
  r(3, 5, 10, 3, 1); r(4, 8, 8, 5, 1); r(5, 13, 6, 1, 1);
  r(4, 6, 8, 2, filled ? 5 : 4); r(5, 8, 6, 4, 3); r(6, 12, 4, 1, 3);
  r(4, 5, 8, 1, 2); r(4, 7, 1, 3, 2); r(5, 10, 1, 2, 2); r(10, 8, 1, 3, 4);
  r(4, 3, 1, 3, 1); r(11, 3, 1, 3, 1); r(5, 2, 6, 1, 1); r(5, 3, 1, 1, 2);
  if (filled) { r(5, 6, 6, 1, 6); r(7, 7, 3, 1, 5); }
});
tile('water', ['#508fd4', '#5798dc', '#4787cc'], r => {
  r(1, 3, 5, 1, 1); r(9, 1, 4, 1, 1); r(6, 7, 4, 1, 2); r(1, 12, 5, 1, 2); r(10, 13, 4, 1, 1);
});
tile('particle.critical', ['#00000000', '#e9c49e', '#fff0d1'], rect => {
  rect(7, 1, 2, 14, 1);
  rect(1, 7, 14, 2, 1);
  rect(5, 5, 6, 6, 1);
  rect(7, 4, 2, 8, 2);
  rect(4, 7, 8, 2, 2);
});
registerMiningTextures(tile, BLOCK_TEXTURES, paintRows);
registerNetherTextures(tile, paintRows);
registerFarmTextures(tile, paintRows);
registerExtraTextures(tile, paintRows);
tile('particle.bubble', ['#00000000','#71c3e7','#d3f5ff'], rect => {
  rect(4,2,8,2,1); rect(4,12,8,2,1); rect(2,4,2,8,1); rect(12,4,2,8,1);
  rect(4,4,2,4,2); rect(6,4,2,2,2);
});
tile('particle.smoke', ['#00000000', '#645e5980', '#89837dbb', '#b0a8a1cc'], rect => {
  rect(2,6,12,5,1); rect(4,3,8,10,1); rect(4,5,8,6,2); rect(6,5,4,4,3);
});
for (const [id,{palette,rows}] of Object.entries({...ARCHERY_SPRITES,...SKELETON_SPRITES,...EXPLOSIVE_TEXTURES,...WILDLANDS_SPRITES,...TRAPDOOR_SPRITES,...FLOWER_DYE_SPRITES,...BOAT_SPRITES})) {
  tile(id,palette,rect=>paintRows(rect,rows));
}
// Original 16 × 16 grain and hardware details for the six wood families.
const woodColors = {
  oak: ['#bd8c54','#996b3e','#d5a768','#795434','#c7995f'],
  pine: ['#795d47','#5f4635','#947554','#4b382c','#86694e'],
  jungle: ['#b57d56','#956045','#cd9568','#78513d','#c38960'],
  birch: ['#e9cf9b','#c4a673','#f3dfb3','#a28a60','#dfc38f'],
  acacia: ['#bb744c','#985438','#d38b5d','#783f29','#c58054'],
  'dark.oak': ['#664632','#503623','#835d40','#3c281c','#75513a'],
};


Object.entries(woodColors).forEach(([wood, colors], index) => {
  const palette = [...colors, '#434540', '#b0aa87'];
  tile(`${wood}.planks`, palette, rect => {
    for (const [board,y] of [0,4,8,12].entries()) {
      const joint = 3 + (board*5 + index*3) % 10;
      rect(0,y,16,1,1);
      rect(0,y+1,16,1,4);
      rect(joint,y+1,1,3,1);
      rect(joint+1,y+1,1,2,2);
      rect((index + board*2) % 9,y+2,4+(board%2),1,4);
      rect(9 - board,y+3,3,1,4);
    }
    rect(8 + index,6,2,1,1);
  });
  tile(`${wood}.stripped.bark`, palette, rect => {
    rect(0,0,1,16,1); rect(1,0,1,16,2);
    rect(5,1+index%3,2,9,4); rect(7,0,1,16,4);
    rect(10,4,1,9,1); rect(11,5-index%4,1,9,2);
    rect(14,0,1,16,4); rect(3+index%3,11,2,3,4);
  });
  tile(`${wood}.stripped.end`, palette, rect => {
    rect(0,0,16,16,1); rect(1,1,14,14,4);
    rect(2,2,12,12,0); rect(3,3,10,10,2);
    rect(4,4,8,8,1); rect(5,5,6,6,4);
    rect(6,6,4,4,0); rect(7,7,2,2,2);
  });
  tile(`${wood}.fence.gate`, palette, rect => {
    for (const y of [1,7]) {
      rect(0,y,16,1,2); rect(0,y+2,16,1,1);
      rect(3+index%2,y+1,3,1,4); rect(10,y+1,3,1,4);
    }
    for (const x of [0,14]) {
      rect(x,0,1,12,1); rect(x+1,0,1,12,4);
      rect(x,0,2,1,2); rect(x,4,2,2,5); rect(x+1,4,1,1,6);
      rect(x,9,2,1,5);
    }
    rect(6,2,1,8,1); rect(9,2,1,8,2);
    rect(7,5,2,3,5); rect(7,5,1,1,6);
  });
  tile(`${wood}.sign.board`, palette, rect => {
    for (const y of [2,6,10,14]) { rect(0,y,16,1,1); rect(0,y+1,16,1,4); }
    rect(1,4,4,1,4); rect(11,8,4,1,4); rect(3+index,12,4,1,4);
  });
  for (const hanging of [false,true]) {
    const id = `${wood}.${hanging ? 'hanging.sign' : 'sign'}.item`;
    tile(id, ['#00000000', ...palette], rect => {
      const y = hanging ? 6 : 3;
      if (hanging) {
        for (const x of [4,11]) { rect(x,2,1,4,6); rect(x,3,1,1,7); }
      } else {
        rect(7,9,2,6,2); rect(7,10,1,5,5);
      }
      rect(2,y,12,7,4); rect(3,y+1,10,5,1);
      rect(3,y,10,1,3); rect(3,y+5,10,1,2);
      rect(4,y+2,5,1,2); rect(4,y+3,7,1,2);
    });
  }
});

tile('sign.chain.link', ['#51565a','#353b42','#798281'], rect => {
  for (const y of [0,4,8,12]) { rect(0,y,16,1,1); rect(0,y+1,16,1,2); }
});

tile('cocoa.beans', ['#00000000','#643923','#a6673a','#d5995d','#81492d'], rect => {
  paintRows(rect, ['..111....','..1221...','.123321..','.12321...','..121....','...1..11.','.....1331','....12321',
    '..11.1221','..132411.','.12321...','.1241....','..11.....'], 3, 2);
});
for (const [age,palette] of [
  ['#6d9640','#426531','#8eae57'], ['#a5a54a','#6e7533','#c3b562'], ['#bc783d','#885029','#d79955'],
].entries()) {
  tile('cocoa.pod.'+age,palette,rect => {
    for (const x of [0,5,11,15]) rect(x,0,1,16,1);
    for (const x of [2,7,13]) rect(x,1,1,13,2);
    rect(0,15,16,1,1);
  });
}
const ladderPalette = ['#00000000','#795332','#b48a4d','#d9b675','#966d3d'];
tile('ladder.item',ladderPalette,rect => {
  for (const y of [2,6,10,14]) { rect(3,y,10,2,2); rect(3,y,10,1,3); }
  for (const x of [2,11]) {
    rect(x,0,3,16,1); rect(x,0,2,16,2); rect(x,0,1,16,3);
    for (const y of [2,6,10,14]) rect(x+1,y,1,1,4);
  }
});
tile('ladder.wood',ladderPalette.slice(1),rect => {
  rect(0,0,16,16,1);
  for (const x of [2,8,14]) { rect(x,0,1,16,2); rect(x+1,0,1,16,3); }
  for (const y of [0,4,8,12]) rect(3,y,3,1,3);
});

const grassPalette = ['#00000000','#3d6835','#55893c','#76a74c','#a1ba60'];
const grassBlades = [[1,6,13,2],[4,7,23,3],[8,8,27,4],[12,10,22,3],[15,10,16,2],[2,6,19,3],[13,9,25,2]];
function paintTallGrass(rect, offset, step) {
  for (const [tip,root,height,color] of grassBlades) for (let row=0;row<16;row++) {
    const above = offset + (15-row)*step;
    if (above >= height) continue;
    const x = Math.round(root+(tip-root)*above/height);
    rect(x,row,1,1,color);
    if (above < height-4 && x < 15) rect(x+1,row,1,1,1);
  }
}
tile('tall.grass.lower',grassPalette,rect => paintTallGrass(rect,0,1));
tile('tall.grass.upper',grassPalette,rect => paintTallGrass(rect,16,1));
tile('tall.grass.item',grassPalette,rect => paintTallGrass(rect,0,2));

export const paletteAlpha = color => color.length === 9 ? parseInt(color.slice(7), 16) : 255;
export const textureHasAlpha = id => Boolean(BLOCK_TEXTURES.get(id)?.palette.some(color => paletteAlpha(color) < 255));
export function texturePixels(id) {
  const tile = BLOCK_TEXTURES.get(id); if (!tile) return null;
  if (!tile.pixels) {
    tile.pixels = new Uint8Array(16 * 16 * 4);
    tile.indices.forEach((index, n) => {
      const color = tile.palette[index];
      tile.pixels.set([...color.slice(1, 7).match(/../g).map(c => parseInt(c, 16)), paletteAlpha(color)], n * 4);
    });
  }
  return tile.pixels;
}
