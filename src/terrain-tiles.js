import { BLOCK_TYPES } from './block-types.js';
import { BLOCK_TEXTURES, textureHasAlpha } from './block-textures.js';
import { tintTexture } from './biome-terrain.js';

const layers=new Map([...BLOCK_TEXTURES.keys()].map((id,i)=>[id,i]));
const tiles=new Map();
const isPlant=id=>/^(carrot|wheat|potato)\.stage\.|\.stem\.|\.sapling$|^short\.grass$|^tall\.grass\.|^sugar\.cane$|^vine$/.test(id)
  || BLOCK_TYPES.get(id)?.tags.includes('small.flowers');

export function terrainTile(id) {
  let tile=tiles.get(id);
  if(!tile){
    const pass=BLOCK_TYPES.get(id)?.renderMode==='blend'?'blend':textureHasAlpha(id)?'cutout':'opaque';
    const flags=isPlant(id)?3:id==='fire'?4:id.endsWith('.leaves')?1:id==='glass'?2:0;
    tile={pass,attributes:[layers.get(id)??layers.get('dirt'),tintTexture(id)?(id==='grass.side'?2:1):0,
      flags,Number(BLOCK_TYPES.get(id)?.lightEmission===15||['torch.placed','pumpkin.lit.front','fire'].includes(id))]};
    tiles.set(id,tile);
  }
  return tile;
}
