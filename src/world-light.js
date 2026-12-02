import { blockBoxes } from './block-shapes.js';

export const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const key = (x, y, z) => x + ',' + y + ',' + z;
const chunk = (x, z) => Math.floor(x / 16) + ',' + Math.floor(z / 16);
const opaque = block => block?.definition?.solid && block.definition.renderMode === 'opaque';
const cube = block => opaque(block) && (block.definition.collisionShape === 'cube' || block.state.type === 'double');
const faceCache = new WeakMap();

function faceMask(block, face) {
  if (!opaque(block)) return 0;
  if (cube(block)) return 65535;
  if (!faceCache.has(block)) faceCache.set(block, []);
  const cache = faceCache.get(block);
  if (cache[face] !== undefined) return cache[face];
  const axis = face >> 1, a = (axis + 1) % 3, b = (axis + 2) % 3, edge = face % 2 ? 0 : 1;
  let mask = 0;
  for (const box of blockBoxes(block, 'collision')) {
    if (box[axis] > edge || box[axis + 3] < edge) continue;
    for (let u = 0; u < 4; u++) for (let v = 0; v < 4; v++) {
      if (box[a] <= (u + .5) / 4 && box[a + 3] >= (u + .5) / 4 &&
          box[b] <= (v + .5) / 4 && box[b + 3] >= (v + .5) / 4) mask |= 1 << (u + 4 * v);
    }
  }
  return cache[face] = mask;
}
const blocksVertical = block => cube(block) || opaque(block) && blockBoxes(block).some(box =>
  box[0] === 0 && box[2] === 0 && box[3] === 1 && box[5] === 1);
function absorbed(block) {
  const definition = block?.definition;
  return definition?.lightAttenuation ?? (block?.id === 'water' || definition?.tags.includes('leaves') ? 2 : 1);
}

export class VoxelLight {
  constructor(world) {
    this.world = world;
    this.block = new Map();
    this.naturalLight=new Map();
    this.sky = new Map();
    this.columns = new Map();
    this.editedColumnsByChunk = new Map();
    this.opaqueFloor = cube(world.blockAt(0, world.baseY, 0));
    this.floorOpenings = new Map();
    this.queue = new Map();
    this.priority = new Map();
    this.pendingByChunk = new Map();
    this.dirty = new Map();
    this.revision = 0;
    this.changedColumns = new Map();
    this.batchDepth = 0;
    this.sourceCount = 0;
  }
  get settled() { return !this.queue.size && !this.priority.size; }
  readyAt(x, z) {
    if (this.settled) return true;
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    // Pending block light can travel at most 14 cells from its frontier.
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (this.pendingByChunk.has((cx + dx) + ',' + (cz + dz))) return false;
    }
    return true;
  }
  editedColumns(x, z) {
    const id = chunk(x, z);
    if (this.editedColumnsByChunk.has(id)) return this.editedColumnsByChunk.get(id);
    const columns = new Map();
    for (const block of this.world.editsInChunk(Math.floor(x / 16), Math.floor(z / 16))) {
      const vertical = blocksVertical(block), filter = absorbed(block) > 1;
      if (!vertical && !filter) continue;
      const key = block.x + ',' + block.z;
      if (!columns.has(key)) columns.set(key, { highest: -Infinity, filters: [] });
      const levels = columns.get(key);
      if (vertical) levels.highest = Math.max(levels.highest, block.y);
      if (filter) levels.filters.push([block.y,absorbed(block)]);
    }
    this.editedColumnsByChunk.set(id, columns);
    if (this.editedColumnsByChunk.size > 512) this.editedColumnsByChunk.delete(this.editedColumnsByChunk.keys().next().value);
    return columns;
  }
  column(x, z) {
    const id = x + ',' + z;
    if (this.columns.has(id)) return this.columns.get(id);
    const generator=this.world.generator;
    let highest=-Infinity;
    for (let y=generator?.surface(x,z) ?? this.world.columnTop(x,z); y>=this.world.baseY;y--) {
      if (blocksVertical(this.world.blockAt(x,y,z))) { highest=y; break; }
    }
    const edits = this.editedColumns(x, z).get(id);
    const filters = [...(edits?.filters ?? [])];
    for (const y of generator?.decorationsInColumn(x,z)?.keys() ?? []) {
      const block = this.world.blockAt(x,y,z), attenuation = absorbed(block);
      if (blocksVertical(block)) highest=Math.max(highest,y);
      if (block?.definition.tags.includes('leaves') && attenuation > 1 && !filters.some(([at]) => at === y)) filters.push([y,attenuation]);
    }
    for (const [start,end] of generator?.fluidSpans(x,z,'water') ?? []) {
      for (let y=end-1;y>=start && y>highest;y--) {
        const b=this.world.blockAt(x,y,z);
        if (b?.generatedWater) filters.push([y,absorbed(b)]);
      }
    }
    const data = { highest: Math.max(highest, edits?.highest ?? -Infinity), filters };
    this.columns.set(id, data);
    if (this.columns.size > 24000) this.columns.delete(this.columns.keys().next().value);
    return data;
  }
  exposed(x, y, z) { return y > this.column(x, z).highest; }
  direct(x, y, z) {
    const { highest, filters } = this.column(x, z);
    if (y <= highest) return 0;
    let light = 15;
    for (const [filter,cost] of filters) if (filter >= y) { light -= cost; if (light <= 0) return 0; }
    return light;
  }
  naturalSources(cx,cz) {
    const id=cx+','+cz;
    if (!this.naturalLight.has(id)) {
      const left=cx*16,back=cz*16,reach=14;
      const pools=[];
      for (const region of this.world.generator.caves.nearAnchors(left-reach,back-reach,left+15+reach,back+15+reach)) {
        for (const pool of region.pools) if (pool.fluid==='lava' && pool.x+pool.r+reach>=left && pool.x-pool.r-reach<=left+15
          && pool.z+pool.r+reach>=back && pool.z-pool.r-reach<=back+15) pools.push(pool);
      }
      const low=Math.min(...pools.map(pool=>pool.level-pool.depth+1))-reach;
      const high=Math.max(...pools.map(pool=>pool.level))+reach;
      this.naturalLight.set(id,{pools,low,high});
      if (this.naturalLight.size>384) this.naturalLight.delete(this.naturalLight.keys().next().value);
    }
    return this.naturalLight.get(id);
  }
  lightNaturalLava(cx,cz,{pools,low,high}) {
    const left=cx*16,back=cz*16,border=14;
    const values=new Map(),queue=[];
    const push=(x,y,z,level,block)=>{
      const id=key(x,y,z);
      if ((values.get(id)??0)>=level) return;
      values.set(id,level);
      queue.push({x,y,z,level,block});
    };
    for (const {x,z,r,level,depth} of pools) {
      for (let dz=-r;dz<=r;dz++) for (let dx=-r;dx<=r;dx++) {
        if (dx*dx+dz*dz>r*r) continue;
        for (let y=level-depth+1;y<=level;y++) {
          const block=this.world.blockAt(x+dx,y,z+dz);
          if (block?.id==='lava' && block.generatedFluid) push(block.x,y,block.z,15,block);
        }
      }
    }
    for (let i=0;i<queue.length;i++) {
      const source=queue[i];
      if (source.level<=1) continue;
      for (let face=0;face<FACES.length;face++) {
        const [dx,dy,dz]=FACES[face],x=source.x+dx,y=source.y+dy,z=source.z+dz;
        if (y<low || y>high || x<left-border || x>left+15+border || z<back-border || z>back+15+border
          || (values.get(key(x,y,z))??0)>=source.level-1) continue;
        const neighbor=this.world.blockAt(x,y,z), remaining=source.level-absorbed(neighbor);
        if (remaining<=0 || cube(neighbor) || (faceMask(source.block,face)|faceMask(neighbor,face^1))===65535) continue;
        push(x,y,z,remaining,neighbor);
      }
    }
    const inside=new Map();
    for (const {x,y,z} of queue) if (x>=left && x<=left+15 && z>=back && z<=back+15) {
      const id=key(x,y,z);inside.set(id,values.get(id));
    }
    return inside;
  }
  blockAt(x, y, z) {
    const id=key(x,y,z), edit=this.block.get(id)??0;
    if (!this.world.generator || y<1 || y>=this.world.topY) return edit;
    const cx=Math.floor(x/16),cz=Math.floor(z/16), data=this.naturalSources(cx,cz);
    if (y<data.low || y>data.high) return edit;
    data.values??=this.lightNaturalLava(cx,cz,data);
    return Math.max(edit,data.values.get(id)??0);
  }
  skyAt(x, y, z) {
    // An opaque floor can leak skylight only at a real break in its lowest layer.
    // Craters above that floor do not open an underground light path.
    const belowFloor = this.opaqueFloor && y < this.world.baseY;
    if (belowFloor && !this.floorOpenings.size) return 0;
    const direct = this.direct(x, y, z);
    if (direct === 15) return 15;
    if (cube(this.world.blockAt(x, y, z))) return 0;
    const section = chunk(x, z), id = key(x, y, z);
    let cache = this.sky.get(section);
    if (cache?.has(id)) return cache.get(id);
    if (!cache) {
      cache = new Map(); this.sky.set(section, cache);
      if (this.sky.size > 512) this.sky.delete(this.sky.keys().next().value);
    }
    if (belowFloor) {
      const through = this.world.indexedEdits(this.floorOpenings, { x:x-14,y:this.world.baseY,z:z-14 },
        { x:x+15,y:this.world.baseY,z:z+15 }).next().value;
      if (!through) { cache.set(id,0); return 0; }
    }
    // Reverse, bounded propagation: look for a directly sky-lit cell. Vertical
    // sky columns are implicit; only shadowed cells near faces need a cache.
    const frontier = [[x, y, z, 0]], seen = new Map([[id, 0]]);
    let best = direct;
    for (let i = 0; i < frontier.length; i++) {
      const [px, py, pz, cost] = frontier[i];
      if (cost >= 15 - best) continue;
      const received = this.direct(px, py, pz);
      best = Math.max(best, received - cost);
      if (received === 15) continue;
      const block = this.world.blockAt(px, py, pz), step = cost + absorbed(block);
      for (let face = 0; face < FACES.length && step < 15 - best; face++) {
        const [dx, dy, dz] = FACES[face], nx = px + dx, ny = py + dy, nz = pz + dz, nk = key(nx, ny, nz);
        if ((seen.get(nk) ?? 15) <= step) continue;
        const neighbor = this.world.blockAt(nx, ny, nz);
        if ((faceMask(block, face) | faceMask(neighbor, face ^ 1)) === 65535) continue;
        seen.set(nk, step); frontier.push([nx, ny, nz, step]);
      }
    }
    cache.set(id, best);
    return best;
  }
  levels(x, y, z) { return [this.skyAt(x, y, z), this.blockAt(x, y, z)]; }
  meshLevels(x,y,z) {
    if (!this.world.generator) return this.levels(x,y,z);
    let sky=this.direct(x,y,z);
    if (sky===15) return [sky,this.blockAt(x,y,z)];
    const block=this.world.blockAt(x,y,z);
    if (!cube(block)) {
      const terrain=this.world.generator;
      if (terrain.isCarved(x,y,z) && terrain.surface(x,z)-y<14) {
        return [this.skyAt(x,y,z),this.blockAt(x,y,z)];
      }
      // Use local incoming light for procedural faces. Long diffusion searches
      // remain available for gameplay queries, without running once per leaf.
      const cost=absorbed(block);
      for (const [dx,dy,dz] of FACES) sky=Math.max(sky,this.direct(x+dx,y+dy,z+dz)-cost);
    }
    return [sky,this.blockAt(x,y,z)];
  }
  enqueue(x, y, z, dark = false) {
    const id = key(x, y, z);
    if (!this.queue.has(id) && !this.priority.has(id)) {
      const section = chunk(x, z);
      this.pendingByChunk.set(section, (this.pendingByChunk.get(section) ?? 0) + 1);
    }
    if (dark) { this.queue.delete(id); this.priority.set(id, [x, y, z]); }
    else if (!this.priority.has(id)) this.queue.set(id, [x, y, z]);
  }
  changed(x, y, z, before, after) {
    const oldEmission = before?.definition.lightEmission ?? 0, emission = after?.definition.lightEmission ?? 0;
    this.sourceCount += Number(emission > 0 && !after?.generatedFluid) - Number(oldEmission > 0 && !before?.generatedFluid);
    const oldOpaque = opaque(before), newOpaque = opaque(after);
    const changedShape = (oldOpaque || newOpaque) &&
      (Boolean(oldOpaque) !== Boolean(newOpaque) || before?.definition.collisionShape !== after?.definition.collisionShape ||
        !cube(before) && !cube(after) && before?.state !== after?.state && after?.definition.collisionShape !== 'farmland');
    if (this.opaqueFloor && y === this.world.baseY && Boolean(cube(before)) !== Boolean(cube(after))) {
      this.world.indexEdit(this.floorOpenings, chunk(x, z), x + ',' + z, cube(after) ? null : { x, y, z });
    }
    if (blocksVertical(before) !== blocksVertical(after) || changedShape || absorbed(before) !== absorbed(after)
      || before?.generatedFluid && oldEmission || after?.generatedFluid && emission) {
      this.columns.delete(x + ',' + z);
      this.editedColumnsByChunk.delete(chunk(x, z));
      this.changedColumns.set(x + ',' + z, [x, z]);
      if (!this.batchDepth) this.flushColumns();
    }
    if ((this.sourceCount || this.block.size) && (oldEmission !== emission || changedShape || absorbed(before) !== absorbed(after))) {
      this.enqueue(x, y, z, oldEmission > emission || changedShape);
      for (const [dx, dy, dz] of FACES) this.enqueue(x + dx, y + dy, z + dz, oldEmission > emission || changedShape);
    }
  }
  flushColumns() {
    if (!this.changedColumns.size) return;
    const affected = new Set();
    for (const [x, z] of this.changedColumns.values()) {
      const x0 = Math.floor((x - 16) / 16), x1 = Math.floor((x + 16) / 16);
      const z0 = Math.floor((z - 16) / 16), z1 = Math.floor((z + 16) / 16);
      for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
        affected.add(cx + ',' + cz);
      }
    }
    this.changedColumns.clear();
    for (const id of affected) { this.sky.delete(id); this.naturalLight.delete(id); this.markDirty(id); }
  }
  tick(budget = 2500) {
    if (this.settled || budget <= 0) return;
    const affected = new Set();
    while (budget-- && !this.settled) {
      const queue = this.priority.size ? this.priority : this.queue;
      const [id, [x, y, z]] = queue.entries().next().value;
      queue.delete(id);
      const section = chunk(x, z), remaining = this.pendingByChunk.get(section) - 1;
      if (remaining) this.pendingByChunk.set(section, remaining); else this.pendingByChunk.delete(section);
      const block = this.world.blockAt(x, y, z);
      let next = block?.generatedFluid ? 0 : block?.definition.lightEmission ?? 0;
      if (!cube(block)) {
        for (let face = 0; face < FACES.length; face++) {
          const [dx, dy, dz] = FACES[face], nx = x + dx, ny = y + dy, nz = z + dz;
          const incoming = (this.block.get(key(nx,ny,nz))??0)-absorbed(block);
          if (incoming <= next) continue;
          const neighbor = this.world.blockAt(nx, ny, nz);
          const mask = neighbor?.definition.lightEmission ? 0 : faceMask(neighbor, face ^ 1);
          if ((faceMask(block, face) | mask) !== 65535) next = incoming;
        }
      }
      const old = this.block.get(id) ?? 0;
      if (next === old) continue;
      if (next) this.block.set(id, next); else this.block.delete(id);
      affected.add(chunk(x, z));
      for (const [dx, dy, dz] of FACES) {
        affected.add(chunk(x + dx, z + dz));
        this.enqueue(x + dx, y + dy, z + dz, next < old);
      }
    }
    for (const id of affected) this.markDirty(id);
  }
  markDirty(id) { this.dirty.set(id, ++this.revision); }
  takeDirty() { const dirty = this.dirty; this.dirty = new Map(); return dirty; }
}
export const nightSkyLoss = phase => {
  const altitude = Math.sin(phase / 24000 * Math.PI * 2);
  return 11 * Math.max(0, Math.min(1, (.12 - altitude) / .44));
};
export const hasSky = (world, x, y, z) => world.light.exposed(x, y, z);
export const hasGrowingLight = (world, x, y, z) => Math.max(...world.light.levels(x, y, z)) >= 9;
