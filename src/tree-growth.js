import { FACES, hasGrowingLight } from './world-light.js';
import { BLOCK_TYPES } from './block-types.js';
import { WOOD_FAMILIES } from './wood-families.js';
import { DIRECTIONS } from './block-shapes.js';

const key = (x, y, z) => x + ',' + y + ',' + z;
export const SAPLINGS = Object.fromEntries(WOOD_FAMILIES.map(([wood])=>[`${wood}.sapling`,wood]));
const soil = (world, x, y, z) => ['dirt', 'grass.block','podzol'].includes(world.blockIdAt(x, y - 1, z));
const isLeaf = block => block?.definition.tags.includes('leaves');
const isLog = block => block?.definition.tags.includes('wood.logs');
const around = (world, x, y, z) => FACES.map(([dx, dy, dz]) => world.blockAt(x + dx, y + dy, z + dz));

export const leafBehavior = {
  randomEligible: block => !block.state.persistent,
  randomTick(world, block) {
    if (!block.state.persistent && block.state.distance >= 7 && !world.leafSupport.pending.size) {
      world.destroyBlock(block.x, block.y, block.z);
    }
  },
};
export function leafDrops(species, random = Math.random) {
  const drops = [];
  if (random() < (species==='jungle'?.025:.05)) drops.push({ id: species + '.sapling', count: 1 });
  if (random() < .02) drops.push({ id: 'stick', count: 1 + Math.floor(random() * 2) });
  if (species === 'dark.oak' && random() < .005) drops.push({id:'apple',count:1});
  return drops;
}

export class LeafSupport {
  constructor(world) { this.world = world; this.pending = new Map(); }
  changed(x, y, z, before, after) {
    if (before?.id === after?.id && before?.state.distance === after?.state.distance) return;
    if (!isLog(before) && !isLog(after) && !isLeaf(before) && !isLeaf(after)) return;
    this.add(x, y, z, after);
    for (const [dx, dy, dz] of FACES) this.add(x + dx, y + dy, z + dz);
  }
  add(x, y, z, block = this.world.blockAt(x, y, z)) {
    if (isLeaf(block)) this.pending.set(key(x, y, z), [x, y, z]);
  }
  tick() {
    for (let n = 0; n < 300 && this.pending.size; n++) {
      const [id, [x, y, z]] = this.pending.entries().next().value;
      this.pending.delete(id);
      const block = this.world.blockAt(x, y, z);
      if (!isLeaf(block)) continue;
      const distance = Math.min(7, ...around(this.world, x, y, z).map(other => isLog(other) ? 1 : isLeaf(other) ? (other.state.distance ?? 7) + 1 : 7));
      if (distance !== block.state.distance) this.world.setBlock(x, y, z, block.id, { ...block.state, distance });
    }
  }
}

export function groundPlantSupported(world, { x, y, z }) { return soil(world, x, y, z); }
export const groundPlantBehavior = {
  neighborChanged(world, block) {
    if (!world.loading && !groundPlantSupported(world, block)) world.destroyBlock(block.x, block.y, block.z);
  },
};
export const saplingBehavior = {
  ...groundPlantBehavior,
  randomTick(world, block, random) {
    if (hasGrowingLight(world, block.x, block.y + 1, block.z) && random() < 1 / 7) advanceSapling(world, block);
  },
};

const randInt = (random, min, max) => min + Math.floor(random() * (max - min + 1));

function treeBlocks(species) {
  const blocks = new Map();
  const log = (x, y, z, axis = 'y') => blocks.set(key(x, y, z), { x, y, z, id: species + '.log', state: { axis } });
  const leaf = (x, y, z) => {
    const cell = key(x, y, z);
    if (!blocks.has(cell)) blocks.set(cell, { x, y, z, id: species + '.leaves', state: { persistent: false, distance: 7 } });
  };
  return { blocks, log, leaf };
}

export function oakGrowthPlan(world, { x, y, z }) {
  const random = world.random, fancy = random() < .1;
  const height = fancy ? randInt(random, 8, 11) : randInt(random, 4, 6);
  const { blocks, log, leaf } = treeBlocks('oak');
  const canopy = (cx, cy, cz, radius) => {
    for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz++) {
      if (dx * dx + dz * dz <= (radius + .38) ** 2) leaf(cx + dx, cy, cz + dz);
    }
  };
  for (let dy = 0; dy < height; dy++) log(x, y + dy, z);
  for (const [dy, radius] of [[-2,2],[-1,2],[0,1],[1,1]]) canopy(x, y + height + dy, z, radius);
  if (fancy) for (const [dx, dz, dy] of [[1,0,-3],[-1,0,-4],[0,1,-4],[0,-1,-2]]) {
    for (let i = 1; i <= 3; i++) log(x + dx * i, y + height + dy, z + dz * i, dx ? 'x' : 'z');
    for (const [offset, radius] of [[0,2],[1,2],[2,1]]) canopy(x + dx * 3, y + height + dy + offset, z + dz * 3, radius);
  }
  return { blocks, shoots: new Set([key(x, y, z)]) };
}

const giantFootprint = [[0, 0], [1, 0], [0, 1], [1, 1]];
function pineFootprint(world, { x, y, z, id }) {
  let foundSquare = false;
  for (const dx of [0, -1]) for (const dz of [0, -1]) {
    const ax = x + dx, az = z + dz;
    const positions = giantFootprint.map(([ox, oz]) => [ax + ox, az + oz]);
    if (!positions.every(([px, pz]) => world.blockIdAt(px, y, pz) === id)) continue;
    foundSquare = true;
    if (positions.every(([px, pz]) => soil(world, px, y, pz))) return { x: ax, z: az, positions };
  }
  return foundSquare ? null : { x, z, positions: [[x, z]] };
}

function regularPineCrown(leaf, random, x, top, z, height) {
  const depth = Math.max(4, height - randInt(random, 1, 2));
  const maximum = randInt(random, 2, 3), offset = randInt(random, 0, 2);
  let radius = randInt(random, 0, 1), limit = 1, reset = 0;
  for (let dy = offset; dy >= -depth; dy--) {
    for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz++) {
      if (radius > 0 && Math.abs(dx) === radius && Math.abs(dz) === radius) continue;
      leaf(x + dx, top + dy, z + dz);
    }
    if (radius >= limit) {
      radius = reset;
      reset = 1;
      limit = Math.min(maximum, limit + 1);
    } else radius++;
  }
}

function giantPineCrown(leaf, random, x, top, z) {
  const depth = random() < .5 ? randInt(random, 3, 7) : randInt(random, 13, 17);
  let previousRadius = -1;
  for (let down = depth; down >= 0; down--) {
    const y = top - down, baseRadius = Math.floor(3.5 * down / depth);
    const radius = baseRadius + Number(down > 0 && baseRadius === previousRadius && y % 2 === 0);
    previousRadius = baseRadius;
    for (let dx = -radius; dx <= radius + 1; dx++) for (let dz = -radius; dz <= radius + 1; dz++) {
      const distanceX = Math.min(Math.abs(dx), Math.abs(dx - 1));
      const distanceZ = Math.min(Math.abs(dz), Math.abs(dz - 1));
      if (distanceX ** 2 + distanceZ ** 2 <= radius ** 2) leaf(x + dx, y, z + dz);
    }
  }
}

function pineGrowthPlan(world, sapling) {
  const footprint = pineFootprint(world, sapling);
  if (!footprint) return null;
  const { x, z, positions } = footprint, { y } = sapling, random = world.random;
  const giant = positions.length === 4;
  const height = (giant ? 13 : 5) + randInt(random, 0, 2) + randInt(random, 0, giant ? 14 : 1);
  const { blocks, log, leaf } = treeBlocks('pine');
  const shoots = new Set(positions.map(([px, pz]) => key(px, y, pz)));
  for (const [px, pz] of positions) for (let dy = 0; dy < height - Number(giant); dy++) log(px, y + dy, pz);
  if (giant) {
    log(x, y + height - 1, z);
    giantPineCrown(leaf, random, x, y + height, z);
  } else regularPineCrown(leaf, random, x, y + height, z, height);
  return { blocks, shoots, x, y, z, height, giant };
}

function pineReplaceable(world, shoots, x, y, z) {
  if (![x, y, z].every(Number.isSafeInteger)) return false;
  const id = world.blockIdAt(x, y, z);
  return !id || id === 'short.grass' || BLOCK_TYPES.get(id)?.tags.includes('leaves') || shoots.has(key(x, y, z));
}

function pineHasClearance(world, { shoots, x, y, z, height, giant }) {
  for (let dy = 0; dy <= height; dy++) {
    const radius = giant ? (dy === 0 ? 1 : 2) : (dy < 2 ? 0 : 2);
    for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz++) {
      if (!pineReplaceable(world, shoots, x + dx, y + dy, z + dz)) return false;
    }
  }
  return true;
}

function broadCrown(leaf,x,y,z,rows,width=1) {
  for (const [dy,r] of rows) for (let dx=-r;dx<width+r;dx++) for (let dz=-r;dz<width+r;dz++) {
    if (r && (dx===-r || dx===width+r-1) && (dz===-r || dz===width+r-1)) continue;
    leaf(x+dx,y+dy,z+dz);
  }
}

function wildTreePlan(world,sapling,species,players) {
  const {y}=sapling, r=world.random, integer=(a,b)=>randInt(r,a,b);
  const multiple=species==='jungle'||species==='dark.oak';
  const footprint=multiple?pineFootprint(world,sapling):{x:sapling.x,z:sapling.z,positions:[[sapling.x,sapling.z]]};
  if (!footprint || species==='dark.oak' && footprint.positions.length!==4) return null;
  const {x,z,positions}=footprint, width=positions.length===4?2:1;
  const shoots=new Set(positions.map(([px,pz])=>key(px,y,pz)));
  const {blocks,log,leaf}=treeBlocks(species);
  const directions=Object.keys(DIRECTIONS), side=()=>directions[integer(0,3)];
  let height, cx=x, cz=z;
  if (species==='birch' || species==='jungle' && width===1) {
    height=species==='birch'?5+integer(0,2):4+integer(0,8);
    for (let n=0;n<height;n++) log(x,y+n,z);
    broadCrown(leaf,x,y+height,z,[[-2,2],[-1,2],[0,1]]);
  } else if (species==='acacia' || species==='dark.oak') {
    const acacia=species==='acacia';
    height=acacia?5+integer(0,2)+integer(0,2):6+integer(0,2)+integer(0,1);
    const facing=side(), [dx,,dz]=DIRECTIONS[facing], bend=height-2-integer(0,1);
    for (let n=0;n<height;n++) {
      if (n>=bend && n<bend+2) {cx+=dx;cz+=dz;}
      for (let ox=0;ox<width;ox++) for (let oz=0;oz<width;oz++) log(cx+ox,y+n,cz+oz);
    }
    broadCrown(leaf,cx,y+height-1,cz,acacia?[[0,3],[1,1]]:[[-1,2],[0,3],[1,3],[2,2]],width);
    if (acacia) {
      const other=directions[(directions.indexOf(facing)+integer(1,3))%4], [ox,,oz]=DIRECTIONS[other];
      const branch=treeBlocks(species), start=Math.max(2,bend-1), length=integer(2,3);
      for (let n=1;n<=length;n++) branch.log(x+ox*n,y+start+n-1,z+oz*n);
      broadCrown(branch.leaf,x+ox*length,y+start+length-1,z+oz*length,[[0,2],[1,1]]);
      if ([...branch.blocks.values()].every(at=>pineReplaceable(world,shoots,at.x,at.y,at.z)
        && world.canFitBlock({...at,definition:BLOCK_TYPES.get(at.id)},players))) {
        for (const at of branch.blocks.values()) if (at.id.endsWith('.log')) log(at.x,at.y,at.z); else leaf(at.x,at.y,at.z);
      }
    } else {
      for (const facing of directions) {
        const [dx,,dz]=DIRECTIONS[facing];
        const sx=cx+(dx>0?2:dx<0?-1:0), sz=cz+(dz>0?2:dz<0?-1:0);
        log(sx,y+height-2,sz,dx?'x':'z');
        broadCrown(leaf,sx,y+height-1,sz,[[0,2],[1,1]]);
      }
    }
  } else {
    height=10+integer(0,2)+integer(0,19);
    for (const [px,pz] of positions) for (let n=0;n<height;n++) log(px,y+n,pz);
    broadCrown(leaf,x,y+height,z,[[-2,3],[-1,3],[0,2],[1,1]],2);
    for (let n=height-2-integer(0,3);n>=height/2;n-=2+integer(0,3)) {
      const facing=side(), [dx,,dz]=DIRECTIONS[facing], length=integer(3,5);
      const ox=x+(dx>0?1:0),oz=z+(dz>0?1:0);
      for (let step=1;step<=length;step++) log(ox+dx*step,y+n+Math.floor(step/3),oz+dz*step,dx?'x':'z');
      broadCrown(leaf,ox+dx*length,y+n+Math.floor(length/3),oz+dz*length,[[-1,2],[0,2],[1,1]]);
    }
    for (const facing of directions) {
      const [dx,,dz]=DIRECTIONS[facing], px=x+(dx>0?2:dx<0?-1:1), pz=z+(dz>0?2:dz<0?-1:1);
      for (let n=height-4;n>=Math.max(1,height-4-integer(4,9));n--) {
        const id=key(px,y+n,pz);
        if (!blocks.has(id) && !world.hasBlock(px,y+n,pz)) blocks.set(id,{x:px,y:y+n,z:pz,id:'vine',state:{facing}});
      }
    }
  }
  return {blocks,shoots};
}

// Terrain generation reuses the same tree builders without planting saplings
// or depending on live world edits. The seed makes the choice of shape stable.
export function terrainTree(species,giant,random) {
  const id=species+'.sapling';
  const blockIdAt=(x,y,z) => y===-1 ? 'dirt' : y===0 && x>=0 && z>=0 && x<(giant?2:1) && z<(giant?2:1) ? id : null;
  const world={random,blockIdAt,hasBlock:(...at)=>Boolean(blockIdAt(...at)),canFitBlock:()=>true};
  const at={x:0,y:0,z:0,id};
  const plan=species==='oak' ? oakGrowthPlan(world,at) : species==='pine' ? pineGrowthPlan(world,at) : wildTreePlan(world,at,species,[]);
  return [...plan.blocks.values()].filter(block=>block.id!=='vine');
}

function decoratePineGround(world,{x,y,z}) {
  const patched=new Set();
  const paint=(cx,cz)=>{
    for (let dx=-2;dx<=2;dx++) for (let dz=-2;dz<=2;dz++) {
      if (Math.abs(dx)===2 && Math.abs(dz)===2) continue;
      const px=x+cx+dx,pz=z+cz+dz, column=px+','+pz;
      if (patched.has(column)) continue;
      patched.add(column);
      for (let dy=2;dy>=-3;dy--) {
        const py=y-1+dy,id=world.blockIdAt(px,py,pz);
        if (id==='dirt'||id==='grass.block') {world.setBlock(px,py,pz,'podzol');break;}
        if (dy<0 && id) break;
      }
    }
  };
  for (const dx of [-1,2]) for (const dz of [-1,2]) paint(dx,dz);
  for (let attempt=0;attempt<5;attempt++) {
    const sample=randInt(world.random,0,63), dx=sample%8,dz=Math.floor(sample/8);
    if (dx===0||dx===7||dz===0||dz===7) paint(dx-3,dz-3);
  }
}

export function advanceSapling(world, block) {
  if (!SAPLINGS[block.id] || !soil(world, block.x, block.y, block.z)) return false;
  if (block.state.stage === 0) return world.setBlock(block.x, block.y, block.z, block.id, { stage: 1 });
  const species=SAPLINGS[block.id], pine=species==='pine', oak=species==='oak';
  const players = world.getPlayers?.() ?? [];
  const plan = pine ? pineGrowthPlan(world, block) : oak ? oakGrowthPlan(world, block) : wildTreePlan(world,block,species,players);
  if (!plan || pine && !pineHasClearance(world, plan)) return false;
  for (const [name, at] of plan.blocks) {
    const { x, y, z, id } = at;
    if (![x, y, z].every(Number.isSafeInteger)) return false;
    if (!oak) {
      const leaf = id.endsWith('.leaves');
      if (!pineReplaceable(world, plan.shoots, x, y, z)) {
        // The center of a regular pine's raised tip can lie above the core check.
        if (!pine || !leaf || !plan.giant && x === plan.x && z === plan.z && y > plan.y + plan.height) return false;
        plan.blocks.delete(name);
        continue;
      }
      const existing = leaf ? world.blockAt(x, y, z) : null;
      if (isLeaf(existing) && existing.state.persistent) {
        plan.blocks.delete(name);
        continue;
      }
    } else if (world.hasBlock(x, y, z) && !plan.shoots.has(name)) return false;
    if (!world.canFitBlock({ ...at, definition: BLOCK_TYPES.get(id) }, players)) return false;
  }
  world.batchEdits(() => {
    for (const at of plan.blocks.values()) world.setBlock(at.x, at.y, at.z, at.id, at.state);
    if (pine && plan.giant) decoratePineGround(world,plan);
  });
  return true;
}
