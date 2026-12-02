import { DIRECTIONS } from './block-shapes.js';
import { sturdyFace } from './fire-system.js';
import { groundPlantSupported } from './tree-growth.js';

export const isJungleTimber = id => /^jungle\.(?:stripped\.)?(?:log|wood)$/.test(id ?? '');
export const grassSeedDrops = ({ random = Math.random }) => random() < 1 / 8 ? [{ id:'wheat.seeds',count:1 }] : [];
export const dryGrassSoil = (world,block) => !['water','lava'].includes(world.blockIdAt(block.x,block.y,block.z))
  && groundPlantSupported(world,block);

export function ladderSupported(world,{ x,y,z,state }) {
  const [dx,,dz] = DIRECTIONS[state.facing];
  return sturdyFace(world,x-dx,y,z-dz,dx,0,dz);
}

function cocoaSupported(world,{ x,y,z,state }) {
  const [dx,,dz] = DIRECTIONS[state.facing];
  return isJungleTimber(world.blockIdAt(x+dx,y,z+dz));
}

function attachedBehavior(supported) {
  return { neighborChanged(world,block) {
    if (!world.loading && !supported(world,block)) world.destroyBlock(block.x,block.y,block.z);
  } };
}

export const ladderBehavior = attachedBehavior(ladderSupported);
export const shortGrassBehavior = attachedBehavior(dryGrassSoil);
export const cocoaBehavior = {
  ...attachedBehavior(cocoaSupported),
  randomTick(world,block,random) {
    if (block.state.age < 2 && random() < .2) growCocoa(world,block);
  },
};

export function growCocoa(world,block) {
  return block.state.age < 2 && world.setBlock(block.x,block.y,block.z,block.id,{...block.state,age:block.state.age+1});
}

function changeTallGrass(world, edit) {
  const changing = world.changingTallGrass;
  world.changingTallGrass = true;
  try { return world.batchEdits(edit); }
  finally { world.changingTallGrass = changing; }
}

export function placeTallGrass(world,x,y,z) {
  if (!Number.isSafeInteger(y+1) || !dryGrassSoil(world,{x,y,z}) || world.hasBlock(x,y+1,z)) return false;
  const lower = world.blockIdAt(x,y,z);
  if (lower && lower !== 'short.grass') return false;
  return changeTallGrass(world,() => {
    if (!world.setBlock(x,y,z,'tall.grass',{half:'lower'})) return false;
    world.setBlock(x,y+1,z,'tall.grass',{half:'upper'});
    return true;
  });
}

function grassPartner(world,{x,y,z,state}) {
  const otherY = y + (state.half === 'upper' ? -1 : 1);
  const other = world.blockAt(x,otherY,z);
  return other?.id === 'tall.grass' && other.state.half !== state.half ? other : null;
}

export function removeTallGrass(world,block) {
  const other = grassPartner(world,block);
  changeTallGrass(world,() => {
    world.setBlock(block.x,block.y,block.z,false);
    if (other) world.setBlock(other.x,other.y,other.z,false);
  });
}

export const tallGrassBehavior = {
  neighborChanged(world,block) {
    if (world.loading || world.changingTallGrass) return;
    const other = grassPartner(world,block);
    const base = block.state.half === 'upper' ? other : block;
    if (!other || !base || !dryGrassSoil(world,base)) world.destroyBlock(block.x,block.y,block.z);
  },
};
