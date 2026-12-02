import { CaveGeneration, carvedCell } from './cave-generation.js';
import { GENERATOR_VERSION } from './world-migration.js';
import { terrainTree } from './tree-growth.js';
import { BIOMES, biomeColumn, mix, SEA_LEVEL, smooth } from './biome-terrain.js';
import { BANK_VEGETATION, canopyCover, FLOWER_PATCH_SCALE, GRASS_PATCH_SCALE, VEGETATION_PROFILES } from './biome-vegetation.js';

const SIZE = 16, AREA = SIZE * SIZE, CACHE_LIMIT = 384;
export const GENERATED_TOP = 216;
export const MIN_SURFACE = 24;
const ORES = [
  ['coal.ore',1,127,20,17], ['iron.ore',1,63,20,9], ['gold.ore',1,31,2,9],
  ['redstone.ore',1,15,8,8], ['diamond.ore',1,15,1,8], ['lapis.ore',1,30,1,7], ['emerald.ore',4,31,1,1],
];
const STEPS = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
const key = (x,z) => x+','+z;
const coord = (x,z) => (z & 15)*SIZE+(x & 15);
const FEATURE_GRID = 6, FEATURE_REACH = 9;
const CARDINALS=[[1,0],[-1,0],[0,1],[0,-1]];
const VINE_FACINGS=['east','west','south','north'];
const JUNGLE=9, DARK_OAK=4;
const SHRUB_LEAVES=Object.freeze({persistent:false,distance:1,shrub:true});
const TREE_SOIL=new Set(['grass.block','dirt','podzol']);
const CANE_SOIL=new Set([...TREE_SOIL,'sand']);
const SNOW_SOIL=new Set([...TREE_SOIL,'snow.block']);
const treeNames = [['oak',false],['birch',false],['dark.oak',true],['pine',false],['pine',true],
  ['acacia',false],['jungle',false],['jungle',true]];
const density = [5,73,55,65,86,54,64,16,0,86,8,3,1,1,48];
const linear = x => x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4;
const rgb = hex => [1,3,5].map(i => linear(Number.parseInt(hex.slice(i,i+2),16)/255));
const grass = rgb('#74ba42');
const tints = BIOMES.map(([,hex]) => rgb(hex).map((value,i) => value/grass[i]));
let templates;

// Hash UTF-16 code units and use 32-bit products in both runtimes. Even
// numeric-looking seeds are kept as text, including leading zeroes.
export function seedHash(text) {
  let h = 0x811c9dc5;
  for (let i=0;i<text.length;i++) h = Math.imul(h ^ text.charCodeAt(i),0x01000193);
  return h >>> 0;
}

function hash(seed,x,z,salt) {
  let h = seed ^ Math.imul(x,0x9e3779b1) ^ Math.imul(z,0x85ebca77) ^ salt;
  h = Math.imul(h ^ (h >>> 16),0x7feb352d);
  h = Math.imul(h ^ (h >>> 15),0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

function noise(seed,x,z,salt) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const tx = smooth(x-ix), tz = smooth(z-iz);
  const sample = (dx,dz) => hash(seed,ix+dx,iz+dz,salt)/0x80000000-1;
  return mix(mix(sample(0,0),sample(1,0),tx),mix(sample(0,1),sample(1,1),tx),tz);
}

export function terrainHeight(seed,x,z) {
  return biomeColumn((u,v,salt)=>noise(seed,u,v,salt),x,z).surface;
}

function sequence(initial) {
  let state = initial;
  return n => { state = (Math.imul(state,1664525)+1013904223) >>> 0; return Math.floor(state/0x100000000*n); };
}

function surfaceMaterial(y,surface,top) {
  if (y < 0 || y > surface) return null;
  if (y === 0) return 'bedrock';
  if (y === surface) return top;
  if (y < surface-3) return 'stone';
  if (top === 'sand') return y === surface-1 ? 'sand' : 'stone';
  if (top==='stone' || top==='gravel') return 'stone';
  return 'dirt';
}

export function biomeTreeTemplates() {
  return templates ??= treeNames.map(([species,giant],kind) => Array.from({length:4},(_,variant) => {
    const random = sequence(hash(0x49f8be77,kind,variant,0x3b107acc));
    return terrainTree(species,giant,() => kind===0 && variant===3 && !random.used
      ? (random.used=true,.05) : (random.used=true,random(0x100000000)/0x100000000));
  }));
}

export function resolveSeed(value) {
  const text = String(value ?? '');
  if (text.trim()) return text;
  return globalThis.crypto.getRandomValues(new Uint32Array(2)).join('-');
}

export class GeneratedTerrain {
  constructor(seed,version=GENERATOR_VERSION) {
    this.seed = seedHash(seed);
    this.chunks = new Map();
    this.columnsByPosition=new Map();
    this.cacheLimit=CACHE_LIMIT;
    this.noise = (x,z,salt)=>noise(this.seed,x,z,salt);
    this.spawn = this.findSpawn();
    this.caves=new CaveGeneration((x,z)=>this.raw(x,z),(x,z,salt)=>sequence(hash(this.seed,x,z,salt)),this.spawn,GENERATED_TOP,version);
  }
  raw(x,z) {
    const id=key(x,z);
    let column=this.columnsByPosition.get(id);
    if(!column){
      column=biomeColumn(this.noise,x,z);
      this.columnsByPosition.set(id,column);
      if(this.columnsByPosition.size>16384)this.columnsByPosition.delete(this.columnsByPosition.keys().next().value);
    }
    return column;
  }
  heightAt(x,z) { return this.raw(x,z).surface; }
  findSpawn() {
    for (let r=0;r<=80;r++) for (let z=-r;z<=r;z++) for (let x=-r;x<=r;x++) {
      if (Math.max(Math.abs(x),Math.abs(z))!==r) continue;
      const px=x*16,pz=z*16, spot=this.raw(px,pz);
      if (spot.material==='grass.block' && spot.surface>=64 && spot.surface<=95
        && [[10,0],[0,10],[-10,0]].every(([dx,dz])=>!this.raw(px+dx,pz+dz).water)) return {x:px,z:pz};
    }
    return {x:0,z:0};
  }
  chunk(cx,cz) {
    if (this.lastChunk?.cx === cx && this.lastChunk.cz === cz) return this.lastChunk;
    const id = key(cx,cz);
    if (!this.chunks.has(id)) {
      const heights=new Uint8Array(AREA), biomes=new Uint8Array(AREA), water=new Uint8Array(AREA), ice=new Uint8Array(AREA);
      const materials=[], riverBanks=new Uint8Array(AREA), turf=new Uint8Array(AREA);
      let min = Infinity, max = -Infinity;
      for (let z=0;z<SIZE;z++) for (let x=0;x<SIZE;x++) {
        const index=z*SIZE+x, spot=this.raw(cx*SIZE+x,cz*SIZE+z);
        const h=heights[index]=spot.surface;
        biomes[index]=spot.biome; water[index]=spot.water-Number(spot.ice); ice[index]=Number(spot.ice);
        materials[index]=spot.material; riverBanks[index]=Number(spot.riverBank); turf[index]=Number(spot.turf);
        min = Math.min(h,min); max = Math.max(h,max);
      }
      this.chunks.set(id,{cx,cz,heights,biomes,water,ice,materials,riverBanks,turf,min,top:water.some(Boolean)?Math.max(max+1,SEA_LEVEL):max+1});
      if (this.chunks.size > this.cacheLimit) this.chunks.delete(this.chunks.keys().next().value);
    }
    // Mark active chunks for eviction without retaining any actual edits here.
    const chunk = this.chunks.get(id);
    this.chunks.delete(id); this.chunks.set(id,chunk);
    return this.lastChunk = chunk;
  }
  retainNear(cx,cz,radius) {
    this.cacheLimit=Math.max(CACHE_LIMIT,Math.min(2400,Math.ceil(Math.PI*(radius+1)**2)));
    this.lastChunk = null;
    for (const [id,chunk] of this.chunks) {
      if (Math.hypot(chunk.cx-cx,chunk.cz-cz)>radius+1) this.chunks.delete(id);
    }
    while (this.chunks.size>this.cacheLimit) this.chunks.delete(this.chunks.keys().next().value);
  }
  surface(x,z) {
    return this.chunk(Math.floor(x/SIZE),Math.floor(z/SIZE)).heights[coord(x,z)];
  }
  biomeAt(x,z) { return this.chunk(Math.floor(x/SIZE),Math.floor(z/SIZE)).biomes[coord(x,z)]; }
  waterSpan(x,z) {
    const chunk=this.chunk(Math.floor(x/SIZE),Math.floor(z/SIZE)), i=coord(x,z);
    return chunk.water[i]>chunk.heights[i]+1 ? [chunk.heights[i]+1,chunk.water[i]] : null;
  }
  caveData(cx,cz) {
    const chunk=this.chunk(cx,cz);
    return chunk.caves??=this.caves.bake(chunk);
  }
  carvedColumn(x,z) {
    return this.caveData(Math.floor(x/SIZE),Math.floor(z/SIZE)).columns.get(coord(x,z));
  }
  isCarved(x,y,z) { return y>=1 && y<GENERATED_TOP && carvedCell(this.carvedColumn(x,z),y); }
  poolSpans(x,z) {
    return this.caveData(Math.floor(x/SIZE),Math.floor(z/SIZE)).pools.get(coord(x,z)) ?? [];
  }
  *fluidSpans(x,z,id) {
    if (id==='water') {
      const surface=this.waterSpan(x,z);
      if (surface) yield surface;
    }
    for (const [lo,hi,fluid] of this.poolSpans(x,z)) if (fluid===id) yield [lo,hi];
  }
  hasFluidChunk(cx,cz,id) {
    if (id==='water' && this.chunk(cx,cz).water.some(Boolean)) return true;
    for (const spans of this.caveData(cx,cz).pools.values()) if (spans.some(span=>span[2]===id)) return true;
    return false;
  }
  caveBands(cx,cz) {
    const marked=new Uint8Array(GENERATED_TOP);
    for (const [dx,dz] of [[0,0],...CARDINALS]) {
      const data=this.caveData(cx+dx,cz+dz);
      if (!dx && !dz) {marked.set(data.levels);continue;}
      for (const [i,bits] of data.columns) {
        const x=i&15,z=i>>>4;
        if (dx && x!==(dx>0?0:15) || dz && z!==(dz>0?0:15)) continue;
        for (let y=data.lowest;y<GENERATED_TOP;y++) if (carvedCell(bits,y)) marked[y]=1;
      }
    }
    const bands=[];
    for (let y=1;y<marked.length;y++) {
      if (!marked[y]) continue;
      const start=y;
      while (y+1<marked.length && marked[y+1]) y++;
      bands.push({minY:start-1,maxY:y+2});
    }
    return bands;
  }
  tintAt(x,z) {
    const chunk=this.chunk(Math.floor(x/SIZE),Math.floor(z/SIZE)), index=coord(x,z);
    chunk.tints ??= new Array(AREA);
    if (chunk.tints[index]) return chunk.tints[index];
    const tint=[0,0,0];
    for (const dx of [-4,0,4]) for (const dz of [-4,0,4]) {
      const color=tints[this.biomeAt(x+dx,z+dz)], weight=(dx===0?2:1)*(dz===0?2:1)/16;
      for (let i=0;i<3;i++) tint[i]+=color[i]*weight;
    }
    return chunk.tints[index]=tint;
  }
  features(cx,cz) {
    const chunk=this.chunk(cx,cz);
    if (chunk.features) return chunk.features;
    const base=this.baseFeatures(chunk);
    // A tree can reach over a chunk boundary, and a vine can grow another cell outward.
    let jungleNearby=false;
    for (let dz=-1;dz<=1 && !jungleNearby;dz++) for (let dx=-1;dx<=1 && !jungleNearby;dx++) {
      jungleNearby=this.chunk(cx+dx,cz+dz).biomes.includes(JUNGLE);
    }
    const columns=jungleNearby ? this.addVines(chunk,base) : base;
    return chunk.features=this.addGroundVegetation(chunk,columns);
  }
  addVines(chunk,base) {
    const {cx,cz}=chunk, x0=cx*SIZE,z0=cz*SIZE;
    const columns=new Map(base);
    // Enumerate possible supports from the undecorated vegetation in a fixed order.
    // Never read a neighboring vine pass, so generation order cannot affect a seam.
    for (const [dx,dz] of [[0,0],...CARDINALS]) {
      const hosts=this.baseFeatures(this.chunk(cx+dx,cz+dz));
      for (let i=0;i<AREA;i++) {
        const hostX=(cx+dx)*SIZE+(i&15), hostZ=(cz+dz)*SIZE+(i>>>4);
        if (hostX<x0-1 || hostX>x0+SIZE || hostZ<z0-1 || hostZ>z0+SIZE) continue;
        const column=hosts.get(i);
        if (!column) continue;
        const jungle=[...column.values()].filter(b=>b.id==='jungle.log' || b.id==='jungle.leaves');
        for (const host of jungle.sort((a,b)=>a.y-b.y)) for (const [side,[sx,sz]] of CARDINALS.entries()) {
          const x=hostX+sx,z=hostZ+sz;
          if (x<x0 || x>=x0+SIZE || z<z0 || z>=z0+SIZE) continue;
          const isLeaf=host.id==='jungle.leaves';
          const roll=hash(this.seed,hostX,hostZ,0x782eda13 ^ (host.y*4+side))%1000;
          if (roll>=(isLeaf ? 58 : 135)) continue;
          const length=isLeaf && roll<38 ? 3+roll%5 : 1+roll%2;
          const index=coord(x,z);
          let target=columns.get(index);
          for (let y=host.y;y>host.y-length;y--) {
            if (y<=chunk.heights[index] || y<chunk.water[index] || chunk.ice[index] && y===SEA_LEVEL-1 || target?.has(y)) break;
            if (target===base.get(index)) columns.set(index,target=new Map(target));
            target.set(y,{x,y,z,id:'vine',state:{facing:VINE_FACINGS[side]}});
            chunk.top=Math.max(chunk.top,y+1);
          }
        }
      }
    }
    return columns;
  }
  baseFeatures(chunk) {
    if (chunk.baseFeatures) return chunk.baseFeatures;
    const {cx,cz}=chunk;
    const columns=chunk.baseFeatures=new Map(), x0=cx*SIZE, z0=cz*SIZE;
    const nearby=new Map();
    const site=(x,z)=>{
      const id=key(x,z);
      if (!nearby.has(id)) nearby.set(id,this.raw(x,z));
      return nearby.get(id);
    };
    const put=(x,y,z,id,state) => {
      if (x<x0 || x>=x0+SIZE || z<z0 || z>=z0+SIZE) return;
      const i=coord(x,z);
      if (y<=chunk.heights[i] || y<chunk.water[i] || chunk.ice[i] && y===SEA_LEVEL-1 && id!=='ice') return;
      if (!columns.has(i)) columns.set(i,new Map());
      const column=columns.get(i), previous=column.get(y);
      if (previous && !(id.endsWith('.log') && !previous.id.endsWith('.log'))) return;
      column.set(y,{x,y,z,id,state});
      chunk.top=Math.max(chunk.top,y+1);
    };
    const addTree=(x,y,z,kind,variant) => {
      const shape=biomeTreeTemplates()[kind][variant];
      // Check the whole anchor, including trunk cells across the chunk edge.
      // Ragged leaves may meet the hillside, but cutting a trunk can float a crown.
      for (const b of shape) if (b.id.endsWith('.log')) {
        const at=site(x+b.x,z+b.z), by=y+b.y;
        if (by<=at.surface || by<at.water
          || b.y===0 && (at.surface!==by-1 || !TREE_SOIL.has(at.material) || this.isCarved(x+b.x,by-1,z+b.z))) return false;
      }
      for (const b of shape) put(x+b.x,y+b.y,z+b.z,b.id,b.state);
      return true;
    };
    for (const [dx,dz] of [[10,0],[0,10],[-10,0]]) {
      const x=this.spawn.x+dx,z=this.spawn.z+dz;
      if (x<x0-FEATURE_REACH || x>=x0+SIZE+FEATURE_REACH || z<z0-FEATURE_REACH || z>=z0+SIZE+FEATURE_REACH) continue;
      const spot=site(x,z);
      if (!spot.water && !addTree(x,spot.surface+1,z,0,hash(this.seed,x,z,0x48c144e5)%3)) {
        addTree(x,spot.surface+1,z,0,0);
      }
    }
    for (let az=Math.floor((z0-FEATURE_REACH)/FEATURE_GRID);az<=Math.floor((z0+SIZE-1+FEATURE_REACH)/FEATURE_GRID);az++) {
      for (let ax=Math.floor((x0-FEATURE_REACH)/FEATURE_GRID);ax<=Math.floor((x0+SIZE-1+FEATURE_REACH)/FEATURE_GRID);ax++) {
        const random=sequence(hash(this.seed,ax,az,0x3edb1181));
        const x=ax*FEATURE_GRID+random(FEATURE_GRID),z=az*FEATURE_GRID+random(FEATURE_GRID);
        const roll=random(100), variant=random(4), style=random(100);
        const {surface,biome,water,material}=site(x,z), y=surface+1;
        if (water || Math.max(Math.abs(x-this.spawn.x),Math.abs(z-this.spawn.z))<=5) continue;
        if (biome===15 && roll<42) {
          const height=3+random(5)+(style<29?6:0);
          for (let dy=0;dy<height;dy++) {
            const radius=dy>=height-3?0:height>8 && dy<height/3?2:1;
            for (let dz=-radius;dz<=radius;dz++) for (let dx=-radius;dx<=radius;dx++) {
              if (Math.abs(dx)+Math.abs(dz)<=radius+Number(radius===1 && dy===0)) put(x+dx,y+dy,z+dz,'packed.ice');
            }
          }
          continue;
        }
        if (biome===8 && roll<8) {
          for (let dy=0;dy<1+variant;dy++) put(x,y+dy,z,'cactus',{age:0});
          continue;
        }
        // Fill unused jungle tree sites with shrubs and keep the original tree density.
        if (biome===JUNGLE && roll>=density[JUNGLE] && TREE_SOIL.has(material) && !this.isCarved(x,surface,z)) {
          put(x,y,z,'jungle.log',{axis:'y'});
          for (let dy=0;dy<=1;dy++) {
            const radius=2-dy;
            for (let dz=-radius;dz<=radius;dz++) for (let dx=-radius;dx<=radius;dx++) {
              if (Math.abs(dx)+Math.abs(dz)<=radius+1) put(x+dx,y+dy,z+dz,'oak.leaves',SHRUB_LEAVES);
            }
          }
          put(x,y+2,z,'oak.leaves',SHRUB_LEAVES);
          continue;
        }
        if (roll >= (density[biome] ?? 0) || !TREE_SOIL.has(material)) continue;
        const kind=biome===2 || biome===3 && style<50 ? 1 : biome===4 ? 2 : biome===6 && style<33 ? 4
          : [5,6,14].includes(biome) ? 3 : biome===7 ? 5 : biome===9 ? style<20?7:6 : 0;
        if (addTree(x,y,z,kind,variant) && biome===9 && style%3===0) put(x-1,y+1,z,'cocoa.pod',{facing:'east',age:variant%3});
      }
    }
    for (let i=0;i<AREA;i++) if (chunk.ice[i]) put(x0+(i&15),SEA_LEVEL-1,z0+(i>>>4),'ice');
    // Patch attempts are anchored to their source chunk, even if some cane
    // lands in a neighbor. All destination chunks replay the same attempt order.
    for (let pz=cz-1;pz<=cz+1;pz++) for (let px=cx-1;px<=cx+1;px++) {
      const random=sequence(hash(this.seed,px,pz,0x34d53a0b));
      const ax=px*SIZE+random(SIZE), az=pz*SIZE+random(SIZE), chance=random(6);
      if (chance && (chance!==1 || site(ax,az).biome!==8)) continue;
      if (ax<x0-4 || ax>=x0+SIZE+4 || az<z0-4 || az>=z0+SIZE+4) continue;
      for (let attempt=0;attempt<20;attempt++) {
        const x=ax+random(9)-4,z=az+random(9)-4,roll=random(18);
        const height=roll<11?2:roll<16?3:4;
        if (x<x0 || x>=x0+SIZE || z<z0 || z>=z0+SIZE) continue;
        const i=coord(x,z), ground=chunk.heights[i];
        if (chunk.water[i]>ground+1 || chunk.ice[i] && ground<SEA_LEVEL-1 || !CANE_SOIL.has(chunk.materials[i]) || this.isCarved(x,ground,z)) continue;
        if (!CARDINALS.some(([dx,dz])=>{
          const neighbor=site(x+dx,z+dz);
          return neighbor.surface<ground && ground<neighbor.water-Number(neighbor.ice);
        })) continue;
        const column=columns.get(i);
        let clear=true;
        for (let dy=1;dy<=height;dy++) if (column?.has(ground+dy)) clear=false;
        if (clear) for (let dy=1;dy<=height;dy++) put(x,ground+dy,z,'sugar.cane',{age:0});
      }
    }
    // The snowy biomes already follow the continuous temperature and
    // elevation fields. Coat clear ground and the highest suitable canopy.
    for (let i=0;i<AREA;i++) {
      const biome=chunk.biomes[i], ground=chunk.heights[i];
      if (biome<12 || biome>15 || chunk.water[i]>ground+1 || chunk.ice[i]) continue;
      const x=x0+(i&15),z=z0+(i>>>4), column=columns.get(i);
      if (SNOW_SOIL.has(chunk.materials[i]) && !this.isCarved(x,ground,z)) put(x,ground+1,z,'snow',{layers:1});
      if (!column) continue;
      let top;
      for (const block of column.values()) if (block.id!=='snow' && (!top || block.y>top.y)) top=block;
      if (top && top.id.endsWith('.leaves')) put(x,top.y+1,z,'snow',{layers:1});
    }
    return columns;
  }
  addGroundVegetation(chunk,base) {
    const {cx,cz,biomes,heights,ice,water,materials,riverBanks,turf}=chunk;
    let columns=base, cave;
    for (let i=0;i<AREA;i++) {
      const biome=biomes[i], ground=heights[i], y=ground+1;
      const biomeProfile=VEGETATION_PROFILES[biome], column=base.get(i);
      if (!biomeProfile || ice[i] || water[i]>y || (!turf[i] && !TREE_SOIL.has(materials[i])) || column?.has(y)) continue;
      cave ??= this.caveData(cx,cz);
      if (carvedCell(cave.columns.get(i),ground)) continue;
      const profile=riverBanks[i] ? BANK_VEGETATION : biomeProfile;

      const x=cx*SIZE+(i&15), z=cz*SIZE+(i>>>4), cover=canopyCover(column,ground);
      const roll=salt=>hash(this.seed,x,z,salt)/0x100000000;
      const fx=x/FLOWER_PATCH_SCALE, fz=z/FLOWER_PATCH_SCALE;
      const flowerPatch=Math.max(0,(this.noise(fx,fz,0x1975bc8a)-.20)*11.5);
      const flowerShade=cover===2 ? (biome===DARK_OAK ? 0 : .34) : cover===1 ? .68 : 1;
      let id;
      if (roll(0x1d4f9173)<profile.flowers*flowerPatch*flowerShade) {
        // Rounded lattice coordinates share a species around each noise peak.
        const species=hash(this.seed,Math.floor(fx+.5),Math.floor(fz+.5),0x4c51d07a)%profile.species.length;
        id=profile.species[species];
      } else {
        const grassPatch=Math.max(0,1+2.65*this.noise(x/GRASS_PATCH_SCALE,z/GRASS_PATCH_SCALE,0x17c2a6d3));
        const grassShade=cover===2 ? .58 : cover===1 ? .83 : 1;
        if (roll(0x7f315ea8)>=profile.grass*grassPatch*grassShade) continue;
        const tall=roll(0x5ff12736)<profile.tall*(cover===2 ? .25 : cover===1 ? .60 : 1)
          && !column?.has(y+1) && (biome!==10 && biome!==11
            || CARDINALS.every(([dx,dz])=>Math.abs(this.surface(x+dx,z+dz)-ground)<=1));
        id=tall ? 'tall.grass' : 'short.grass';
      }
      if (columns===base) columns=new Map(base);
      const decorated=new Map(column);
      const tall=id==='tall.grass';
      decorated.set(y,{x,y,z,id,state:tall ? {half:'lower'} : undefined});
      if (tall) decorated.set(y+1,{x,y:y+1,z,id,state:{half:'upper'}});
      columns.set(i,decorated);
      chunk.top=Math.max(chunk.top,y+(tall?2:1));
    }
    return columns;
  }
  decoration(x,y,z) {
    const chunk=this.chunk(Math.floor(x/SIZE),Math.floor(z/SIZE)), i=coord(x,z);
    if (y<=chunk.heights[i] || y<chunk.water[i] || y>chunk.heights[i]+36 && y!==SEA_LEVEL-1) return;
    return this.features(chunk.cx,chunk.cz).get(i)?.get(y);
  }
  decorationsInColumn(x,z) { return this.features(Math.floor(x/SIZE),Math.floor(z/SIZE)).get(coord(x,z)); }
  bounds(cx,cz) { this.features(cx,cz); return this.chunk(cx,cz).top; }
  columnTop(x,z) {
    const chunk=this.chunk(Math.floor(x/SIZE),Math.floor(z/SIZE)), i=coord(x,z);
    const extra=this.features(chunk.cx,chunk.cz).get(i);
    const cave=this.caveData(chunk.cx,chunk.cz), bits=cave.columns.get(i);
    let ground=chunk.heights[i];
    while (carvedCell(bits,ground)) ground--;
    const pools=cave.pools.get(i)??[];
    return Math.max(ground,chunk.water[i]-1,...pools.map(span=>span[1]-1),extra ? Math.max(...extra.keys()) : -1);
  }
  idAt(x,y,z) {
    if (y < 0 || y >= GENERATED_TOP) return null;
    const chunk = this.chunk(Math.floor(x/SIZE),Math.floor(z/SIZE)), index = coord(x,z);
    const height=chunk.heights[index];
    const material = y===height && chunk.turf[index] ? 'grass.block' : surfaceMaterial(y,height,chunk.materials[index]);
    if (!material && y<chunk.water[index]) return 'water';
    if (y===0) return material;
    if (y<=Math.max(178,chunk.heights[index])) {
      const cave=this.caveData(chunk.cx,chunk.cz);
      const liquid=cave.pools.get(index)?.find(([lo,hi])=>y>=lo && y<hi);
      if (liquid) return liquid[2];
      if (carvedCell(cave.columns.get(index),y)) return null;
    }
    if (!material) return this.decoration(x,y,z)?.id ?? null;
    if (material !== 'stone' || y >= chunk.heights[index]-3) return material;
    chunk.ores ??= this.oresFor(chunk.cx,chunk.cz,chunk.heights);
    const [positions,kinds] = chunk.ores, cell = y*AREA+index;
    let low=0, high=positions.length-1;
    while (low<=high) {
      const middle = (low+high) >>> 1, position = positions[middle];
      if (position === cell) return ORES[kinds[middle]][0];
      if (position < cell) low=middle+1;
      else high=middle-1;
    }
    return material;
  }
  oresFor(cx,cz,heights) {
    const ores = new Map(), x0 = cx*SIZE, z0 = cz*SIZE;
    // Ore priority and lexicographic anchor-chunk order break ties. A vein
    // extends at most two cells from its anchor in any direction.
    for (const [kind,[,min,max,attempts,size]] of ORES.entries()) {
      for (let ax=cx-1;ax<=cx+1;ax++) for (let az=cz-1;az<=cz+1;az++) {
        const random = sequence(hash(this.seed,ax,az,0x31a9321f+kind*12347));
        if (kind === 6 && random(4) !== 0) continue;
        for (let attempt=0;attempt<attempts;attempt++) {
          const x=ax*SIZE+random(SIZE), z=az*SIZE+random(SIZE);
          const y=kind === 5 ? 1+random(15)+random(16) : min+random(max-min+1);
          const grow = sequence(random(0x100000000));
          if (x < x0-2 || x >= x0+SIZE+2 || z < z0-2 || z >= z0+SIZE+2 || y > this.surface(x,z)-6) continue;
          const vein = [[0,0,0]], seen = new Set([62]);
          for (let i=0;i<size*8 && vein.length<size;i++) {
            const [px,py,pz]=vein[grow(vein.length)], [dx,dy,dz]=STEPS[grow(STEPS.length)];
            const u=px+dx,v=py+dy,w=pz+dz, slot=(u+2)*25+(v+2)*5+w+2;
            if (Math.max(Math.abs(u),Math.abs(v),Math.abs(w))>2 || seen.has(slot)) continue;
            seen.add(slot); vein.push([u,v,w]);
          }
          for (const [dx,dy,dz] of vein) {
            const vx=x+dx,vy=y+dy,vz=z+dz;
            if (vx<x0 || vx>=x0+SIZE || vz<z0 || vz>=z0+SIZE || vy<=0) continue;
            const index=coord(vx,vz), position=vy*AREA+index;
            if (vy < heights[index]-3 && !ores.has(position)) ores.set(position,kind);
          }
        }
      }
    }
    const sorted = [...ores.keys()].sort((a,b) => a-b);
    return [Uint16Array.from(sorted),Uint8Array.from(sorted,p => ores.get(p))];
  }
}
