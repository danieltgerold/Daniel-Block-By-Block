import { waterHeight, waterSurfaceAt } from './fluid-surface.js';
const horizontal = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const keyOf = (x, y, z) => `${x},${y},${z}`;
const chunkOf = (x, z) => `${Math.floor(x / 16)},${Math.floor(z / 16)}`;
const neighbors = [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
export const WATER_RULES = Object.freeze({ id: 'water', interval: 5, maxLevel: 7, search: 4, increment: 1, infinite: true });
export const LAVA_RULES = Object.freeze({ id: 'lava', interval: 30, maxLevel: 6, search: 2, increment: 2, infinite: false });

// Sparse, deduplicated game-tick work. A settled cell owns no repeating timer.
// Rendering budgets never change, drop or defer authoritative fluid updates.
export class FluidSystem {
  constructor(world, rules = WATER_RULES) {
    Object.assign(this, { world, rules }); this.time = 0; this.pending = new Map(); this.queue = new Map(); this.cells = new Map(); this.chunks = new Map();
  }
  matches = block => block?.id === this.rules.id;
  source = block => this.matches(block) && !block.state.falling && block.state.level === 0;
  get terrain() { return this.world.generator; }
  get hasWater() { return this.cells.size>0 || Boolean(this.terrain); }
  hasChunk(cx,cz) { return this.chunks.has(`${cx},${cz}`) || this.terrain?.hasFluidChunk(cx,cz,this.rules.id); }
  hasCell(x,y,z) {
    if (this.cells.has(keyOf(x,y,z))) return true;
    if (!this.terrain || y<1 || y>=this.world.topY) return false;
    for (const [start,end] of this.terrain.fluidSpans(x,z,this.rules.id)) {
      if (y>=start && y<end) return this.world.blockIdAt(x,y,z)===this.rules.id;
    }
    return false;
  }
  *inBox(min,max) {
    yield* this.world.indexedEdits(this.chunks,min,max);
    if (!this.terrain || max.y<1 || min.y>=this.world.topY) return;
    const x0=Math.floor(min.x),z0=Math.floor(min.z),x1=Math.ceil(max.x),z1=Math.ceil(max.z);
    if (![x0,z0,x1,z1].every(Number.isSafeInteger)) return;
    for (let z=z0;z<z1;z++) for (let x=x0;x<x1;x++) {
      for (const [start,end] of this.terrain.fluidSpans(x,z,this.rules.id)) {
        for (let y=Math.max(start,Math.floor(min.y));y<Math.min(end,Math.ceil(max.y));y++) {
          if (!this.cells.has(keyOf(x,y,z)) && this.world.blockIdAt(x,y,z)===this.rules.id) yield {x,y,z};
        }
      }
    }
  }
  *meshCells(cx,cz) {
    const edited=this.chunks.get(`${cx},${cz}`);
    yield* edited?.values() ?? [];
    if (!this.terrain || !this.terrain.hasFluidChunk(cx,cz,this.rules.id)) return;
    const x0=cx*16,z0=cz*16, visible=new Map();
    const candidate=(x,y,z)=>{
      if (x<x0 || x>=x0+16 || z<z0 || z>=z0+16) return;
      const id=keyOf(x,y,z);
      if (!edited?.has(id) && this.hasCell(x,y,z)) visible.set(id,{x,y,z});
    };
    for (let nz=cz-1;nz<=cz+1;nz++) for (let nx=cx-1;nx<=cx+1;nx++) {
      for (const {x,y,z} of this.world.chunkEdits.get(`${nx},${nz}`)?.values() ?? []) {
        if (y<0 || y>this.world.topY) continue;
        for (const [dx,dy,dz] of neighbors) candidate(x+dx,y+dy,z+dz);
      }
    }
    for (let z=z0;z<z0+16;z++) for (let x=x0;x<x0+16;x++) {
      for (const [start,end,id] of this.terrain.poolSpans(x,z)) {
        if (id===this.rules.id) for (let y=start;y<end;y++) candidate(x,y,z);
      }
      if (this.rules.id!=='water') continue;
      const span=this.terrain.waterSpan(x,z);
      if (!span) continue;
      // Ocean and river interiors need only their surface, plus exposed walls
      // and cells next to edits. Local cave pools are at most three layers.
      candidate(x,span[1]-1,z);
      for (const [dx,dz] of horizontal) {
        const other=this.terrain.waterSpan(x+dx,z+dz);
        const limit=other ? other[1] : this.terrain.surface(x+dx,z+dz)+1;
        for (let y=Math.max(span[0],limit);y<span[1]-1;y++) candidate(x,y,z);
      }
    }
    yield* visible.values();
  }
  at(x, y, z) {
    if (!this.lookups) return this.world.blockAt(x, y, z);
    const key = keyOf(x, y, z); if (!this.lookups.has(key)) this.lookups.set(key, this.world.blockAt(x, y, z)); return this.lookups.get(key);
  }
  invalidate(x, y, z) { this.lookups?.delete(keyOf(x, y, z)); }
  affected(x, y, z) {
    if (!this.hasWater) return false;
    return neighbors.some(([dx, dy, dz]) => this.hasCell(x+dx,y+dy,z+dz));
  }
  schedule(x, y, z) {
    const key = keyOf(x, y, z), due = this.time + this.rules.interval;
    if (this.pending.has(key)) return;
    if (this.world.blockIdAt(x, y, z) !== this.rules.id) return;
    this.pending.set(key, due);
    if (!this.queue.has(due)) this.queue.set(due, new Map());
    this.queue.get(due).set(key, this.cells.get(key) ?? { x, y, z });
  }
  changed(x, y, z, {schedule=true}={}) {
    const key = keyOf(x, y, z), chunkKey = chunkOf(x, z), block = this.at(x, y, z);
    if (this.matches(block) && !block.generatedFluid) {
      if (!this.cells.has(key)) {
        const at = { x, y, z }; this.cells.set(key, at);
        if (!this.chunks.has(chunkKey)) this.chunks.set(chunkKey, new Map()); this.chunks.get(chunkKey).set(key, at);
      }
    } else {
      this.cells.delete(key); const chunk = this.chunks.get(chunkKey); chunk?.delete(key); if (chunk?.size === 0) this.chunks.delete(chunkKey);
      const due = this.pending.get(key);
      if (due !== undefined) { this.queue.get(due)?.delete(key); if (this.queue.get(due)?.size === 0) this.queue.delete(due); this.pending.delete(key); }
    }
    if(schedule)for(const [dx,dy,dz] of neighbors)this.schedule(x+dx,y+dy,z+dz);
  }
  tick(budget=Infinity) {
    this.time++;
    if(!this.queue.size)return;
    const ready=[];
    // Scheduled times are inserted in increasing order. Leave unprocessed
    // entries in the same buckets so a newer wave cannot overtake an old one.
    for(const [scheduled,due] of this.queue) {
      if(scheduled>this.time||ready.length>=budget)break;
      for(const [key,at] of due) {
        due.delete(key);this.pending.delete(key);ready.push(at);
        if(ready.length>=budget)break;
      }
      if(!due.size)this.queue.delete(scheduled);
    }
    if(!ready.length)return;
    this.lookups=new Map();
    try {for(const at of ready)if(this.matches(this.at(at.x,at.y,at.z)))this.update(at.x,at.y,at.z);}
    finally {this.lookups=null;}
  }
  open(x, y, z, down = false) {
    if (y < -64) return false;
    const block = this.at(x, y, z);
    return !block || this.matches(block) && !this.source(block)
      || this.rules.id === 'water' && block.definition.washable
      || down && this.rules.id === 'lava' && block.id === 'water';
  }
  put(x, y, z, state) {
    let b = this.at(x, y, z);
    if (state.falling && this.rules.id === 'lava' && b?.id === 'water') return this.world.mixLiquid(x, y, z, 'stone');
    if (this.rules.id === 'water' && b?.definition.washable) {
      this.world.destroyBlock(x, y, z);
      b = this.at(x, y, z);
    }
    if (b && (!this.matches(b) || this.source(b))) return false;
    if (this.matches(b) && (b.state.falling || !state.falling && b.state.level <= state.level)) return false;
    return this.world.setBlock(x, y, z, this.rules.id, state);
  }
  update(x, y, z) {
    let b = this.at(x, y, z);
    if (!this.source(b)) {
      const above = this.at(x, y + 1, z), below = this.at(x, y - 1, z);
      const neighbors = horizontal.map(([dx, dz]) => this.at(x + dx, y, z + dz));
      const sources = neighbors.filter(this.source).length;
      let state;
      if (this.rules.infinite && sources >= 2 && (below?.definition.solid || this.source(below))) state = { level: 0, falling: false };
      else if (this.matches(above)) state = { level: 0, falling: true };
      else {
        const levels = neighbors.filter(this.matches).map(n => n.state.falling ? 0 : n.state.level);
        const level = Math.min(...levels, Infinity) + this.rules.increment;
        if (level > this.rules.maxLevel) { this.world.setBlock(x, y, z, false); return; }
        state = { level, falling: false };
      }
      this.world.setBlock(x, y, z, this.rules.id, state); b = this.at(x, y, z);
    }
    if (this.open(x, y - 1, z, true)) { this.put(x, y - 1, z, { level: 0, falling: true }); return; }
    const level = (b.state.falling ? 0 : b.state.level) + this.rules.increment;
    if (level > this.rules.maxLevel) return;
    const paths = horizontal.filter(([dx, dz]) => this.open(x + dx, y, z + dz));
    const costs = paths.map(([dx, dz]) => this.dropDistance(x + dx, y, z + dz, 1, new Set([keyOf(x, y, z)])));
    const best = Math.min(...costs);
    paths.forEach(([dx, dz], i) => { if (costs[i] === best) this.put(x + dx, y, z + dz, { level, falling: false }); });
  }
  dropDistance(x, y, z, distance, visited) {
    if (this.open(x, y - 1, z, true)) return distance;
    if (distance >= this.rules.search) return Infinity;
    const key = keyOf(x, y, z); visited.add(key); let best = Infinity;
    for (const [dx, dz] of horizontal) if (!visited.has(keyOf(x + dx, y, z + dz)) && this.open(x + dx, y, z + dz)) {
      best = Math.min(best, this.dropDistance(x + dx, y, z + dz, distance + 1, visited));
      if (best === distance + 1) break; // Lowest possible remaining cost.
    }
    visited.delete(key); return best;
  }
  current(x, y, z) {
    const b = this.at(x, y, z); if (!this.matches(b)) return { x: 0, y: 0, z: 0 };
    const level = b.state.falling ? 0 : b.state.level; let vx = 0, vz = 0;
    for (const [dx, dz] of horizontal) {
      const n = this.at(x + dx, y, z + dz), below = this.at(x + dx, y - 1, z + dz);
      const delta = this.matches(n) ? (n.state.falling ? 0 : n.state.level) - level + (n.state.falling ? 1 : 0)
        : !n && this.matches(below) ? (below.state.falling ? 0 : below.state.level) + 8 - level : 0;
      vx += dx * delta; vz += dz * delta;
    }
    const vy = b.state.falling ? -6 : 0, length = Math.sqrt(vx*vx+vy*vy+vz*vz) || 1;
    return { x: vx / length, y: vy / length, z: vz / length };
  }
  intersects(min, max) {
    if (!this.hasWater) return false;
    const volume = ['x','y','z'].reduce((size, axis) => size * (Math.ceil(max[axis]) - Math.floor(min[axis])), 1);
    const touches = (x, y, z) => {
      const block = this.at(x,y,z);
      return this.matches(block) && min.x < x+1 && max.x > x && min.z < z+1 && max.z > z
        && min.y < y+waterHeight(block) && max.y > y;
    };
    if (volume < 64 && Object.values(min).every(n => Number.isSafeInteger(Math.floor(n)))) {
      for (let x=Math.floor(min.x);x<max.x;x++) for (let y=Math.floor(min.y);y<max.y;y++) for (let z=Math.floor(min.z);z<max.z;z++) {
        if (this.hasCell(x,y,z) && touches(x,y,z)) return true;
      }
    } else {
      for (const {x,y,z} of this.inBox(min,max)) if (touches(x,y,z)) return true;
    }
    return false;
  }
  sample(min, max) {
    if (!this.hasWater) return { inWater: false, x: 0, y: 0, z: 0 };
    let count = 0, x = 0, y = 0, z = 0;
    const consider = at => {
      const b = this.at(at.x, at.y, at.z);
      if (min.x >= at.x + 1 || max.x <= at.x || min.z >= at.z + 1 || max.z <= at.z || min.y >= at.y + waterHeight(b) || max.y <= at.y) return;
      const current = this.current(at.x, at.y, at.z); x += current.x; y += current.y; z += current.z; count++;
    };
    const volume = (Math.ceil(max.x) - Math.floor(min.x)) * (Math.ceil(max.y) - Math.floor(min.y)) * (Math.ceil(max.z) - Math.floor(min.z));
    if (volume < 512 && Object.values(min).every(v => Number.isSafeInteger(Math.floor(v)))) {
      for (let a = Math.floor(min.x); a < max.x; a++) for (let b = Math.floor(min.y); b < max.y; b++) for (let c = Math.floor(min.z); c < max.z; c++) {
        if (this.hasCell(a,b,c)) consider({ x: a, y: b, z: c });
      }
    } else for (const at of this.inBox(min,max)) consider(at);
    return { inWater: count > 0, x: x / (count || 1), y: y / (count || 1), z: z / (count || 1) };
  }
  submerged(point) { return point.y < waterSurfaceAt(this.world, point, this.matches); }
  touchesPath(from, to, halfWidth, height) {
    if (!this.hasWater) return false;
    const min = {x:Math.min(from.x,to.x)-halfWidth,y:Math.min(from.y,to.y),z:Math.min(from.z,to.z)-halfWidth};
    const max = {x:Math.max(from.x,to.x)+halfWidth,y:Math.max(from.y,to.y)+height,z:Math.max(from.z,to.z)+halfWidth};
    const touches = at => {
      const b=this.at(at.x,at.y,at.z); if(!this.matches(b))return false;
      const low={x:at.x-halfWidth,y:at.y-height,z:at.z-halfWidth};
      const high={x:at.x+1+halfWidth,y:at.y+waterHeight(b),z:at.z+1+halfWidth};
      let enter=0,exit=1;
      for(const axis of ['x','y','z']) {
        const delta=to[axis]-from[axis];
        if(!delta) {if(from[axis]<=low[axis] || from[axis]>=high[axis])return false;}
        else {const a=(low[axis]-from[axis])/delta,b=(high[axis]-from[axis])/delta;enter=Math.max(enter,Math.min(a,b));exit=Math.min(exit,Math.max(a,b));}
      }
      return exit>=enter;
    };
    const volume=(Math.ceil(max.x)-Math.floor(min.x))*(Math.ceil(max.y)-Math.floor(min.y))*(Math.ceil(max.z)-Math.floor(min.z));
    if(volume<512) {
      for(let x=Math.floor(min.x);x<max.x;x++)for(let y=Math.floor(min.y);y<max.y;y++)for(let z=Math.floor(min.z);z<max.z;z++)
        if(this.hasCell(x,y,z) && touches({x,y,z}))return true;
    } else {
      for (const at of this.world.indexedEdits(this.chunks,min,max)) if(touches(at)) return true;
      if (this.terrain && max.y>=1 && min.y<this.world.topY) {
        const distance=Math.max(Math.abs(to.x-from.x),Math.abs(to.z-from.z));
        if (distance>16 && Number.isSafeInteger(Math.ceil(distance/16))) {
          const point=t=>({x:from.x+(to.x-from.x)*t,y:from.y+(to.y-from.y)*t,z:from.z+(to.z-from.z)*t});
          const parts=Math.ceil(distance/16);
          for (let i=0;i<parts;i++) if (this.touchesPath(point(i/parts),point((i+1)/parts),halfWidth,height)) return true;
        } else for (const at of this.inBox(min,max)) if(touches(at)) return true;
      }
    }
    return false;
  }
}
