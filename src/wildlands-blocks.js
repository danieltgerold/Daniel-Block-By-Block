import { carrotGrowthSpeed } from './block-behaviors.js';
import { DIRECTIONS } from './block-shapes.js';
import { sturdyFace } from './fire-system.js';
import { hasGrowingLight } from './world-light.js';

const sides = [[1,0],[-1,0],[0,1],[0,-1]];
const dirtSoil = ['dirt','grass.block','podzol'];
export const fruitSoil = id => id === 'farmland' || dirtSoil.includes(id);
const liquid = id => id === 'water' || id === 'lava';
export function cactusSupported(world,{x,y,z}) {
  return ['sand','cactus'].includes(world.blockIdAt(x,y-1,z)) && !liquid(world.blockIdAt(x,y+1,z))
    && sides.every(([dx,dz]) => {
      const b = world.blockAt(x+dx,y,z+dz);
      return !b?.definition.solid && b?.id !== 'lava';
    });
}
export function caneSupported(world,{x,y,z}) {
  const below = world.blockIdAt(x,y-1,z);
  return below === 'sugar.cane' || (dirtSoil.includes(below) || below === 'sand')
    && sides.some(([dx,dz]) => world.blockIdAt(x+dx,y-1,z+dz) === 'water');
}
export function snowSupported(world,{x,y,z}) {
  const below = world.blockAt(x,y-1,z);
  if (!below || ['ice','packed.ice'].includes(below.id)) return false;
  return below.definition.tags.includes('leaves') || below.id === 'snow' && below.state.layers === 8
    || sturdyFace(world,x,y-1,z,0,1,0);
}
function columnPlant(supported) {
  return {
    neighborChanged(world,block) {
      if (!world.loading && !supported(world,block)) world.destroyBlock(block.x,block.y,block.z);
    },
    randomTick(world,block) {
      const {x,y,z,id,state} = block;
      if (world.hasBlock(x,y+1,z) || world.blockIdAt(x,y-1,z) === id && world.blockIdAt(x,y-2,z) === id
        || id === 'cactus' && !cactusSupported(world,{x,y:y+1,z})) return;
      if (state.age < 15) world.setBlock(x,y,z,id,{age:state.age+1});
      else world.batchEdits(() => { world.setBlock(x,y,z,id,{age:0}); world.setBlock(x,y+1,z,id); });
    },
  };
}
const fruitFor = id => id.split('.')[0];
export const stemBehavior = {
  neighborChanged(world,block) {
    if (world.loading) return;
    const {x,y,z,id,state} = block;
    if (world.blockIdAt(x,y-1,z) !== 'farmland') { world.destroyBlock(x,y,z); return; }
    if (state.attached) {
      const [dx,,dz] = DIRECTIONS[state.attached];
      if (world.blockIdAt(x+dx,y,z+dz) !== fruitFor(id)) world.setBlock(x,y,z,id,{age:7,attached:null});
    }
  },
  randomTick(world,block,random) {
    const {x,y,z,id,state} = block;
    if (state.attached || !hasGrowingLight(world,x,y,z) || random() >= 1/(Math.floor(25/carrotGrowthSpeed(world,block))+1)) return;
    if (state.age < 7) { world.setBlock(x,y,z,id,{age:state.age+1}); return; }
    const face = Object.keys(DIRECTIONS)[Math.floor(random()*4)], [dx,,dz] = DIRECTIONS[face];
    if (world.hasBlock(x+dx,y,z+dz) || !fruitSoil(world.blockIdAt(x+dx,y-1,z+dz)) || !world.canPlaceBlock(x+dx,y,z+dz,world.getPlayers?.() ?? [],fruitFor(id))) return;
    world.batchEdits(() => {
      world.setBlock(x+dx,y,z+dz,fruitFor(id));
      world.setBlock(x,y,z,id,{age:7,attached:face});
    });
  },
};
export function bonemealStem(world,{x,y,z,id,state}) {
  if (state.attached) return false;
  const age = Math.min(7,state.age+2+Math.floor(world.random()*4));
  if (age !== state.age) world.setBlock(x,y,z,id,{age});
  if (age === 7) stemBehavior.randomTick(world,world.blockAt(x,y,z),world.random);
  return true;
}
export function touchesCactus(world, { min, max }) {
  const terrain = world.generator;
  const flatCactus = !terrain && world.layers?.includes('cactus');
  if (!world.cactusCount && !terrain && !flatCactus) return false;
  const pad = 1e-5;
  const low = { x: min.x-pad, y: min.y-pad, z: min.z-pad };
  const high = { x: max.x+pad, y: max.y+pad, z: max.z+pad };
  const overlaps = (x,y,z) => high.x > x+1/16 && low.x < x+15/16
    && high.z > z+1/16 && low.z < z+15/16 && high.y > y && low.y < y+1;
  if (world.cactusCount) {
    for (const block of world.indexedEdits(world.solidChunks,low,high)) {
      if (block.id === 'cactus' && overlaps(block.x,block.y,block.z)) return true;
    }
  }
  if (!terrain && !flatCactus) return false;
  for (let z = Math.floor(low.z); z <= Math.floor(high.z); z++) {
    for (let x = Math.floor(low.x); x <= Math.floor(high.x); x++) {
      for (let y = Math.floor(low.y); y <= Math.floor(high.y); y++) {
        if (!overlaps(x,y,z)) continue;
        const base = terrain ? terrain.decoration(x,y,z)?.id : world.baseIdAt(y,x,z);
        if (base === 'cactus' && world.blockIdAt(x,y,z) === 'cactus') return true;
      }
    }
  }
  return false;
}
const snowballs = n => ({ toolDefinition }) => toolDefinition?.tool?.type === 'shovel' ? [{id:'snowball',count:n}] : [];
const mining = (hardness,preferredTool) => ({hardness,preferredTool,breakTicks:hardness*30,breakTime:hardness*1.5});
export function registerWildlandsBlocks(register) {
  register({id:'podzol',name:'Podzol',color:'#76522c',...mining(.5,'shovel'),faces:{top:'podzol.top',side:'podzol.side',bottom:'dirt'},particleTexture:'podzol.side',drops:[{id:'dirt',count:1}],creativeCategory:'nature'});
  register({id:'cactus',name:'Cactus',color:'#4a8144',...mining(.4,null),opaque:false,collisionShape:'cactus',faces:{top:'cactus.top',bottom:'cactus.bottom',side:'cactus.side'},particleTexture:'cactus.side',defaultState:{age:0},behavior:columnPlant(cactusSupported),creativeCategory:'nature'});
  register({id:'sugar.cane',name:'Sugar Cane',solid:false,opaque:false,selectable:true,renderMode:'cutout',collisionShape:'plant',itemTexture:'sugar.cane',defaultState:{age:0},behavior:columnPlant(caneSupported),creativeCategory:'nature'});
  for (const id of ['pumpkin','melon']) register({id,name:id[0].toUpperCase()+id.slice(1),color:id==='pumpkin'?'#d58224':'#839c32',...mining(1,'axe'),
    faces:{top:id+'.top',bottom:id+'.top',side:id+'.side'},particleTexture:id+'.side',creativeCategory:'nature',
    ...(id === 'melon' ? {drops:({random})=>[{id:'melon.slice',count:3+Math.floor(random()*5)}]} : {})});
  for (const [id, name, texture, emission] of [['carved.pumpkin','Carved Pumpkin','pumpkin.carved.front',0],['jack.o.lantern',"Jack o' Lantern",'pumpkin.lit.front',15]]) {
    register({id,name,color:'#d58224',...mining(1,'axe'),lightEmission:emission,facingTexture:texture,defaultState:{facing:'north'},iconState:{facing:'south'},
      faces:{top:'pumpkin.top',bottom:'pumpkin.top',side:'pumpkin.side'},particleTexture:'pumpkin.side',
      ...(id === 'carved.pumpkin' ? {armor:{gearSlot:'head',defense:0,toughness:0,knockback:0}} : {})});
  }
  register({id:'snow',name:'Snow Layer',color:'#f6f9ff',...mining(.1,'shovel'),collisionShape:'snow',opaque:false,defaultState:{layers:1},
    drops:context=>snowballs(context.block.state.layers)(context),behavior:{
      neighborChanged(world,block) { if (!world.loading && !snowSupported(world,block)) world.setBlock(block.x,block.y,block.z,false); },
      randomTick(world,{x,y,z}) { if (world.light.levels(x,y,z)[1]>11) world.setBlock(x,y,z,false); },
    }});
  register({id:'snow.block',name:'Snow Block',color:'#f6f9ff',...mining(.2,'shovel'),faces:{all:'snow'},particleTexture:'snow',drops:snowballs(4)});
  register({id:'ice',name:'Ice',color:'#88bdf3',...mining(.5,'pickaxe'),slipperiness:.98,renderMode:'blend',opaque:false,cullSameType:true,lightAttenuation:3,drops:[],
    behavior:{randomTick(world,{x,y,z,definition}) { if (world.light.levels(x,y,z)[1] > 11-definition.lightAttenuation) world.setBlock(x,y,z,'water'); }},
    breakReplacement(world,{x,y,z},context) {
      const below = world.blockAt(x,y-1,z);
      return !context.explosion && (below?.definition.solid || liquid(below?.id)) ? 'water' : false;
    }});
  for (const [id,name,hardness,slipperiness] of [['packed.ice','Packed Ice',.5,.98],['blue.ice','Blue Ice',2.8,.989]]) {
    register({id,name,color:'#548ee2',...mining(hardness,'pickaxe'),slipperiness,drops:[]});
  }
  register({id:'vine',name:'Vines',color:'#54883b',solid:false,opaque:false,selectable:true,collisionShape:'vine',renderMode:'cutout',climbable:true,itemTexture:'vine',
    defaultState:{facing:'north'},drops:({toolDefinition})=>toolDefinition?.tool?.type==='shears'?[{id:'vine',count:1}]:[],behavior:{
      neighborChanged(world,{x,y,z,state}) {
        if (world.loading) return;
        const [dx,,dz]=DIRECTIONS[state.facing];
        const above=world.blockAt(x,y+1,z), support=world.blockAt(x-dx,y,z-dz);
        if (!support?.definition.solid && !(above?.id==='vine' && above.state.facing===state.facing)) world.setBlock(x,y,z,false);
      },
    }});
}
