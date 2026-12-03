import { bedParts, removeBed } from './bed.js';
import { LeafSupport } from './tree-growth.js';
import { FireSystem } from './fire-system.js';
import { VoxelLight } from './world-light.js';
export const CHUNK_SIZE = 16;
import { playerBounds, PLAYER_HALF_WIDTH, PLAYER_STANDING_HEIGHT } from './player-bounds.js';
export { playerBounds, PLAYER_HALF_WIDTH, PLAYER_STANDING_HEIGHT } from './player-bounds.js';
import { BLOCK_TYPES, blockDrops } from './block-types.js';
import { worldBoxes, fullCube, blockOpaque, stairShapeAt, DIRECTIONS } from './block-shapes.js';
import { FurnaceEntity } from './smelting.js';
import { Chests } from './chests.js';
import { ITEMS } from './inventory.js';
import { FluidSystem, LAVA_RULES } from './fluid-system.js';
import { FallingBlocks } from './falling-blocks.js';
import { Arrows } from './arrows.js';
import { Explosions } from './explosions.js';
import { BoatSystem } from './boats.js';
import { MobSystem } from './mob-system.js';
import { RandomBlockTicks } from './random-block-ticks.js';
import { decorateFlowers } from './flower-growth.js';
import { carvedCell } from './cave-generation.js';
import { GeneratedTerrain, GENERATED_TOP, MIN_SURFACE, resolveSeed } from './generated-terrain.js';
import { removeTallGrass } from './plant-and-ladder.js';
import { WorldClock, WORLD_RULE_DEFAULTS, validRandomTickSpeed } from './world-clock.js';
import { DIFFICULTIES, trackInhabited } from './difficulty.js';
import { waterHeight } from './fluid-surface.js';
import { FLAT_LAYERS, GENERATOR_VERSION, WORLD_VERSION, canonicalBlockId, migrateWorldData } from './world-migration.js';
export const BLOCK_REACH = 4.5;
const EPSILON = 1e-7;
const AXES = ['x', 'y', 'z'];
const sameState = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(key => Object.is(a[key], b[key]));
export const chunkKey = (x, z) => `${x},${z}`;
const blockKey = (x, y, z) => `${x},${y},${z}`;
const tolerance = (min, max) => Math.min(EPSILON, Math.max(0, max - min) * 1e-6);
const overlaps = (min, max, block) => AXES.every(axis => max[axis] > block[axis] + tolerance(min[axis], max[axis])
  && min[axis] < block[axis] + 1 - tolerance(min[axis], max[axis]));
const boxOverlap = (min, max, box) => AXES.every(a => max[a] > box.min[a] + tolerance(min[a], max[a]) && min[a] < box.max[a] - tolerance(min[a], max[a]));
export function blockIntersectsPlayer(x, y, z, player, halfWidth, height) {
  const { min, max } = playerBounds(player, halfWidth, height);
  return overlaps(min, max, { x, y, z });
}
export function rayBox(origin, direction, min, max, reach) {
  let enter = -Infinity, exit = Infinity;
  let normal = { x: 0, y: 0, z: 0 };
  for (const axis of AXES) {
    if (direction[axis] === 0) {
      if (origin[axis] <= min[axis] || origin[axis] >= max[axis]) return null;
    } else {
      const a = (min[axis] - origin[axis]) / direction[axis];
      const b = (max[axis] - origin[axis]) / direction[axis];
      const near = Math.min(a, b);
      if (near > enter) { enter = near; normal = { x: 0, y: 0, z: 0 }; normal[axis] = -Math.sign(direction[axis]); }
      exit = Math.min(exit, Math.max(a, b));
    }
  }
  if (exit <= 0 || enter > exit || enter > reach) return null;
  return { distance: Math.max(0, enter), normal: enter < 0 ? { x: 0, y: 0, z: 0 } : normal };
}

export class VoxelWorld {
  constructor({ type = 'superflat', seed, generatorVersion, depth, layers, baseY, random = Math.random } = {}) {
    const flat = layers ? layers.map(canonicalBlockId) : depth === undefined ? [...FLAT_LAYERS] : Array(depth).fill('dirt');
    this.configureTerrain(type,seed,flat,baseY ?? (depth === undefined ? 0 : -depth),generatorVersion);
    this.chunkEdits = new Map(); this.removedCount = 0;
    this.flowerPatches = new Set(); this.flowerChunkCenter = null;
    this.cactusCount = 0;
    this.random = random; this.behaviorBlocks = new Map(); this.listeners = new Set();
    this.furnaces = new Map(); this.activeFurnaces=new Set(); this.tickRemainder = 0; this.pendingDrops = []; this.changingDoors = false; this.loading = false;
    this.chests = new Chests(this);
    this.fluids = new FluidSystem(this);
    this.lava = new FluidSystem(this, LAVA_RULES);
    this.fire = new FireSystem(this);
    this.leafSupport = new LeafSupport(this);
    this.falling = new FallingBlocks(this);
    this.mobs = new MobSystem(this);
    this.boats = new BoatSystem(this);
    this.arrows = new Arrows(this);
    this.signs = new Map();
    this.explosions = new Explosions(this);
    this.randomTicks = new RandomBlockTicks(this);
    this.clock = new WorldClock();
    this.light = new VoxelLight(this);
    Object.assign(this, WORLD_RULE_DEFAULTS);
    this.difficulty = 2;
    this.inhabitedTicks = new Map(); this.inhabitedVisits = new Map();
    this.selectableChunks = new Map();
    this.solidChunks = new Map(); this.removedChunks = new Map(); this.sourceChunks = new Map();
    this.boundsCache = new Map(); this.boxCaches = { collision: new WeakMap(), selection: new WeakMap() };
  }
  configureTerrain(type, seed, layers, baseY, generatorVersion=GENERATOR_VERSION) {
    this.generatorVersion = generatorVersion;
    this.type = type;
    this.seed = type === 'generated' ? resolveSeed(seed) : null;
    this.generator = this.seed === null ? null : new GeneratedTerrain(this.seed,generatorVersion);
    this.layers = this.generator ? [] : layers;
    this.baseY = this.generator ? 0 : baseY;
    this.depth = this.generator ? GENERATED_TOP : this.layers.length;
    this.topY = this.baseY+this.depth;
  }
  setDifficulty(value) {
    if (!Number.isInteger(value) || !DIFFICULTIES[value]) return false;
    this.difficulty = value;
    if (!value) {
      this.mobs.replaceEntities(this.mobs.entities.filter(mob=>mob.definition.passive));
      this.mobs.active = this.mobs.active.filter(mob => mob.definition.passive);
      this.arrows.entities = this.arrows.entities.filter(arrow => !arrow.shooter?.definition || arrow.shooter.definition.passive);
    }
    return true;
  }
  *edits() { for (const edits of this.chunkEdits.values()) yield* edits.values(); }
  *editsInChunk(cx, cz) { yield* this.chunkEdits.get(chunkKey(cx, cz))?.values() ?? []; }
  *naturalShapes(cx, cz, min = null, max = null) {
    const features = this.generator?.features(cx,cz);
    if (!features) return;
    const edits = this.chunkEdits.get(chunkKey(cx,cz));
    let columns = features.values();
    if (min && max) {
      const originX = cx * CHUNK_SIZE, originZ = cz * CHUNK_SIZE;
      const startX = Math.max(0, Math.ceil(min.x - 1) - originX);
      const endX = Math.min(CHUNK_SIZE - 1, Math.floor(max.x) - originX);
      const startZ = Math.max(0, Math.ceil(min.z - 1) - originZ);
      const endZ = Math.min(CHUNK_SIZE - 1, Math.floor(max.z) - originZ);
      if ((endX-startX+1)*(endZ-startZ+1) < features.size) {
        const nearby = [];
        for (let z=startZ; z<=endZ; z++) for (let x=startX; x<=endX; x++) {
          const column = features.get(z * CHUNK_SIZE + x);
          if (column) nearby.push(column);
        }
        columns = nearby;
      }
    }
    for (const column of columns) for (const at of column.values()) {
      if (min && !AXES.every(axis => at[axis]+1 >= min[axis] && at[axis] <= max[axis])) continue;
      const definition = BLOCK_TYPES.get(at.id);
      if (definition.collisionShape !== 'cube' && !edits?.has(blockKey(at.x,at.y,at.z))) {
        yield { ...at, definition, generated:true, solid:definition.solid, state:at.state ?? definition.defaultState };
      }
    }
  }
  *solidEditsInChunk(cx, cz) {
    yield* this.solidChunks.get(chunkKey(cx, cz))?.values() ?? [];
    for (const at of this.naturalShapes(cx,cz)) if (at.solid) yield at;
  }
  *selectableInChunk(cx,cz) {
    yield* this.selectableChunks.get(chunkKey(cx,cz))?.values() ?? [];
    for (const at of this.naturalShapes(cx,cz)) if (at.definition.selectable) yield at;
  }
  indexEdit(index, chunk, key, edit) {
    if (edit) { if (!index.has(chunk)) index.set(chunk, new Map()); index.get(chunk).set(key, edit); }
    else { const entries = index.get(chunk); entries?.delete(key); if (entries?.size === 0) index.delete(chunk); }
  }
  *indexedEdits(index, min = null, max = null) {
    if (!index.size) return;
    const matches = e => !min || e.x + 1 >= min.x - EPSILON && e.x <= max.x + EPSILON && e.z + 1 >= min.z - EPSILON && e.z <= max.z + EPSILON && e.y + 1.5 >= min.y - EPSILON && e.y <= max.y + EPSILON;
    if (min) {
      const x0 = Math.floor((min.x - EPSILON) / CHUNK_SIZE), x1 = Math.floor((max.x + EPSILON) / CHUNK_SIZE), z0 = Math.floor((min.z - EPSILON) / CHUNK_SIZE), z1 = Math.floor((max.z + EPSILON) / CHUNK_SIZE);
      const count = (x1 - x0 + 1) * (z1 - z0 + 1);
      // Small local queries visit their chunks directly; huge developer-mode
      // sweeps visit occupied index chunks, never enormous empty ranges.
      if (count <= Math.max(16, index.size * 2) && [x0, x1, z0, z1].every(Number.isSafeInteger)) {
        for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) for (const e of index.get(chunkKey(x, z))?.values() ?? []) if (matches(e)) yield e;
        return;
      }
    }
    for (const entries of index.values()) for (const e of entries.values()) if (matches(e)) yield e;
  }
  boxesFor(block, kind = 'collision') {
    if (['fence','wall'].includes(block.definition.collisionShape)) return worldBoxes(block, kind, this);
    const cache = this.boxCaches[kind]; if (!cache.has(block)) cache.set(block, worldBoxes(block, kind, this));
    return cache.get(block);
  }
  blockIdAt(x, y, z) {
    if (!this.chunkEdits.size) return this.baseIdAt(y,x,z);
    const edit = this.chunkEdits.get(chunkKey(Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)))?.get(blockKey(x, y, z));
    return edit ? canonicalBlockId(edit.id === undefined ? edit.solid ? 'dirt' : null : edit.id) : this.baseIdAt(y,x,z);
  }
  baseIdAt(y,x = 0,z = 0) { return this.generator ? this.generator.idAt(x,y,z) : this.layers[y-this.baseY] ?? null; }
  columnTop(x,z) { return this.generator ? this.generator.columnTop(x,z) : this.topY-1; }
  grassLevels(x,z) {
    return this.generator ? [this.generator.surface(x,z)]
      : this.layers.flatMap((id,layer) => id === 'grass.block' ? [this.baseY+layer] : []);
  }
  hasBlock(x, y, z) { return this.blockIdAt(x, y, z) !== null; }
  isReplaceable(x, y, z) { return !this.hasBlock(x, y, z) || ['water', 'lava'].includes(this.blockIdAt(x, y, z)); }
  isOpaqueSolid(x, y, z) {
    return blockOpaque(this.blockAt(x, y, z));
  }
  subscribe(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  blockStateAt(x, y, z) {
    const edit = this.chunkEdits.get(chunkKey(Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)))?.get(blockKey(x, y, z));
    return edit?.state ?? this.generator?.decoration(x,y,z)?.state ?? BLOCK_TYPES.get(this.blockIdAt(x, y, z))?.defaultState ?? {};
  }
  batchEdits(apply) {
    this.light.batchDepth++;
    try { return apply(); }
    finally { if (!--this.light.batchDepth) this.light.flushColumns(); }
  }
  batchNetworkEdits(apply,coarse=false) {
    if(!coarse)return this.batchEdits(apply);
    const regions=this.networkDirty=new Map();
    try {return this.batchEdits(apply);}
    finally {
      this.networkDirty=null;
      if(regions.size)for(const listener of this.listeners)listener({regions});
    }
  }
  setBlock(x, y, z, value, properties = {}) {
    if (![x, y, z].every(Number.isSafeInteger)) return false;
    const baseId = this.baseIdAt(y,x,z);
    const id = value === true ? baseId ?? 'dirt' : value === false || value === null ? null : canonicalBlockId(value);
    const definition = BLOCK_TYPES.get(id);
    if (id !== null && !definition) return false;
    const previousId = this.blockIdAt(x, y, z), previousState = this.blockStateAt(x, y, z);
    const state = Object.freeze(id === null ? {} : { ...definition.defaultState, ...properties });
    if (previousId === id && sameState(previousState,state)) return false;
    const levelOnly=id===previousId&&(id==='water'||id==='lava');
    const before=this.blockAt(x,y,z);
    const solid = Boolean(definition?.solid);
    const previous = BLOCK_TYPES.get(previousId);
    const previousFull = fullCube({ definition: previous ?? {}, state: previousState });
    const nextFull = fullCube({ definition: definition ?? {}, state });
    const key = chunkKey(Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE));
    let edits = this.chunkEdits.get(key);
    const isDefault = fullCube({ definition:BLOCK_TYPES.get(baseId) ?? {}, state:{} });
    if (isDefault) this.removedCount += Number(previousFull) - Number(nextFull);
    const coordinateKey = blockKey(x, y, z);
    const previousEdit = edits?.get(coordinateKey);
    const waterLevelOnly = id==='water'&&levelOnly;
    if (previousId === 'furnace' && id !== 'furnace') {
      const entity = this.furnaces.get(coordinateKey); this.furnaces.delete(coordinateKey);
      if (entity) {
        this.activeFurnaces.delete(entity);entity.onWake=null;
        const contents = entity.slots.filter(Boolean); entity.slots = [null, null, null]; entity.removed = true;
        if (!this.loading) for (const stack of contents) this.emitDrop(stack, { x: x + .5, y: y + .25, z: z + .5 });
        entity.changed();
      }
    }
    if(id==='furnace'){
      const furnace=this.furnaces.get(coordinateKey)??this.registerFurnace(x,y,z,new FurnaceEntity());
      furnace.lit=Boolean(state.lit);
      if(furnace.lit!==(furnace.burnTime>0))this.activeFurnaces.add(furnace);
    }
    if (previousId === 'chest' && id !== 'chest') this.chests.remove({x,y,z}, !this.loading && !this.networkReplica);
    const chest = id === 'chest' ? this.chests.place({x,y,z},state.facing,!this.loading) : null;
    if (id === baseId && sameState(state, this.generator?.decoration(x,y,z)?.state ?? definition?.defaultState ?? {})) {
      edits?.delete(blockKey(x, y, z));
      if (edits?.size === 0) this.chunkEdits.delete(key);
    } else {
      if (!edits) { edits = new Map(); this.chunkEdits.set(key, edits); }
      const edit = { x, y, z, id, solid, state, ...(id === 'furnace' ? { furnace: this.furnaces.get(coordinateKey) } : {}) };
      if (chest) edit.chest = chest;
      Object.defineProperty(edit, 'definition', { value: definition }); // Runtime cache; save format is unchanged.
      edits.set(coordinateKey, edit);
    }
    const edit = edits?.get(coordinateKey);
    this.cactusCount += Number(edit?.id === 'cactus') - Number(previousEdit?.id === 'cactus');
    this.indexEdit(this.solidChunks, key, coordinateKey, solid ? edit : null);
    this.indexEdit(this.selectableChunks, key, coordinateKey, definition?.selectable ? edit : null);
    if(!this.networkReplica&&(!levelOnly||Boolean(previousEdit)!==Boolean(edit)))this.randomTicks.replace(previousEdit,edit);
    const after = this.blockAt(x, y, z);
    if(!levelOnly||before?.generatedFluid!==after?.generatedFluid)this.light.changed(x,y,z,before,after);
    if(!this.networkReplica&&!levelOnly)this.leafSupport.changed(x,y,z,before,after);
    this.indexEdit(this.removedChunks, key, coordinateKey, isDefault && !nextFull ? edit : null);
    this.indexEdit(this.sourceChunks, key, coordinateKey, ['water', 'lava'].includes(id) && !state.falling && state.level === 0 ? edit : null);
    const cachedBounds = this.boundsCache.get(key);
    if (cachedBounds) {
      if (Boolean(previous?.solid || previous?.selectable) !== Boolean(solid || definition?.selectable)) { cachedBounds.terrain = null; cachedBounds.all = null; }
      else if ((previousId === 'water' || previousId === 'lava') !== (id === 'water' || id === 'lava')) cachedBounds.all = null;
    }
    this.fluids.invalidate(x, y, z);
    this.lava.invalidate(x, y, z);
    if(this.networkReplica){
      if(id==='water'||previousId==='water')this.fluids.changed(x,y,z,{schedule:false});
      if(id==='lava'||previousId==='lava')this.lava.changed(x,y,z,{schedule:false});
    }
    this.behaviorBlocks.delete(coordinateKey);
    if (definition?.behavior) this.behaviorBlocks.set(coordinateKey, { x, y, z });
    if (previous?.interaction==='sign' || definition?.interaction==='sign') {
      const sign=this.blockAt(x,y,z);
      if (sign?.definition.interaction==='sign') this.signs.set(coordinateKey,sign);
      else this.signs.delete(coordinateKey);
    }
    if(this.networkDirty){
      let area=this.networkDirty.get(key);
      if(!area){area={minY:y,maxY:y,terrain:false};this.networkDirty.set(key,area);}
      else {area.minY=Math.min(area.minY,y);area.maxY=Math.max(area.maxY,y);}
      const terrain=block=>Boolean(block&&block.collisionShape!=='fluid'&&(block.solid||block.selectable));
      area.terrain||=terrain(definition)||terrain(previous);
    } else for(const listener of this.listeners)listener({x,y,z,id,previousId,state,previousState});
    if (this.networkReplica) return true;
    this.droppedItems?.wakeAt?.(x,y,z);
    if (id === 'water' || previousId === 'water') for (const [dx,,dz] of Object.values(DIRECTIONS)) {
      const cane = this.blockAt(x+dx,y+1,z+dz);
      if (cane?.id === 'sugar.cane') cane.definition.behavior.neighborChanged(this,cane);
    }
    if (!waterLevelOnly) for (const [dx, dy, dz] of [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const block = this.blockAt(x + dx, y + dy, z + dz);
      block?.definition.behavior?.neighborChanged?.(this, block);
      if (!this.changingDoors && block?.definition.collisionShape === 'door') this.checkDoor(block);
      if (!this.loading && !this.changingBeds && block?.definition.collisionShape === 'bed' && !bedParts(this,block)) {
        this.destroyBlock(block.x,block.y,block.z,{gameMode:this.getGameMode?.()});
      }
    }
    if (!this.loading && !this.updatingStairs && (previous?.collisionShape === 'stairs' || definition?.collisionShape === 'stairs')) this.updateStairs(x, y, z);
    const fluidTopologyChanged = id === 'water' || previousId === 'water' || Boolean(id) !== Boolean(previousId) || solid !== Boolean(previous?.solid);
    if (fluidTopologyChanged && (id === 'water' || previousId === 'water' || this.fluids.affected(x, y, z))) this.fluids.changed(x, y, z);
    if (id === 'lava' || previousId === 'lava' || fluidTopologyChanged && this.lava.affected(x, y, z)) this.lava.changed(x, y, z);
    if ((id === 'lava' || previousId === 'lava') && this.fluids.affected(x, y, z)) this.fluids.changed(x, y, z);
    if (id === 'fire' || previousId === 'fire') this.fire.changed(x, y, z, id);
    if (!this.loading && (id === 'water' || id === 'lava')) this.checkLiquidContact(x, y, z, id);
    if(!levelOnly)this.falling.changed(x,y,z);
    if (!this.solidChunks.has(key) && !this.selectableChunks.has(key) && !this.fluids.chunks.has(key) && !this.lava.chunks.has(key)) this.boundsCache.delete(key);
    return true;
  }
  mixLiquid(x, y, z, product) {
    const changed = this.setBlock(x, y, z, product);
    if (changed) this.onWorldEffect?.('fizz', { x: x + .5, y: y + .6, z: z + .5 });
    return changed;
  }
  checkLiquidContact(x, y, z, id) {
    const directions = [[1,0,0], [-1,0,0], [0,0,1], [0,0,-1], [0,id === 'lava' ? 1 : -1,0]];
    for (const [dx, dy, dz] of directions) {
      const nx = x + dx, ny = y + dy, nz = z + dz;
      if (this.blockIdAt(nx, ny, nz) !== (id === 'lava' ? 'water' : 'lava')) continue;
      const [lx, ly, lz] = id === 'lava' ? [x, y, z] : [nx, ny, nz];
      const { level, falling } = this.blockStateAt(lx, ly, lz);
      if (falling || level > 4) continue;
      this.mixLiquid(lx, ly, lz, level === 0 ? 'obsidian' : 'cobblestone');
      if (id === 'lava') return;
    }
  }
  updateStairs(x, y, z) {
    const guard = this.updatingStairs; this.updatingStairs = true;
    for (const [dx, , dz] of [[0, 0, 0], ...Object.values(DIRECTIONS)]) {
      const block = this.blockAt(x + dx, y, z + dz);
      if (block?.definition.collisionShape !== 'stairs') continue;
      const shape = stairShapeAt(block, this);
      if (shape !== block.state.shape) this.setBlock(block.x, block.y, block.z, block.id, { ...block.state, shape });
    }
    this.updatingStairs = guard;
  }
  blockAt(x, y, z) {
    const edit = this.chunkEdits.get(chunkKey(Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)))?.get(blockKey(x, y, z));
    if (edit) {
      const id = canonicalBlockId(edit.id === undefined ? edit.solid ? 'dirt' : null : edit.id);
      if (!id) return null;
      if (edit.definition && edit.id === id) return edit;
      const definition = BLOCK_TYPES.get(id);
      return definition ? { ...edit, id, definition, state: edit.state ?? definition.defaultState } : null;
    }
    const id = this.baseIdAt(y,x,z); if (!id) return null;
    const definition = BLOCK_TYPES.get(id);
    const state=this.generator?.decoration(x,y,z)?.state ?? definition.defaultState;
    return this.generator && (id==='water' || id==='lava') ? {x,y,z,id,definition,state,generatedFluid:true,generatedWater:id==='water'} : {x,y,z,id,definition,state};
  }
  // Migration entry point for old {solid:true/false} and current typed edits.
  loadEdits(entries) {
    const changing = this.changingDoors; this.changingDoors = true; this.loading = true;
    for (const edit of entries) {
      this.setBlock(edit.x, edit.y, edit.z, edit.id === undefined ? edit.solid : edit.id, edit.state);
      if (edit.furnace && this.blockIdAt(edit.x, edit.y, edit.z) === 'furnace') {
        const slots = edit.furnace.slots?.map(stack => ITEMS.has(stack?.id) ? stack : null);
        const entity = new FurnaceEntity({ ...edit.furnace, slots });
        this.registerFurnace(edit.x,edit.y,edit.z,entity);
        this.chunkEdits.get(chunkKey(Math.floor(edit.x / CHUNK_SIZE), Math.floor(edit.z / CHUNK_SIZE))).get(blockKey(edit.x, edit.y, edit.z)).furnace = entity;
      }
      if (edit.chest && this.blockIdAt(edit.x,edit.y,edit.z) === 'chest') {
        const chest = this.chests.get(edit);
        chest.slots = chest.slots.map((_,i) => {
          const item = edit.chest.slots?.[i];
          return ITEMS.has(item?.id) ? {...item} : null;
        });
        chest.partner = [-1,1].includes(edit.chest.partner) ? edit.chest.partner : null;
      }
    }
    this.changingDoors = changing; this.loading = false;
    this.chests.restorePairs();
    for (const edit of [...this.edits()]) if (this.blockAt(edit.x, edit.y, edit.z)?.definition.collisionShape === 'stairs') this.updateStairs(edit.x, edit.y, edit.z);
    this.updateArea();
    for (const edit of [...this.edits()]) if (this.blockAt(edit.x, edit.y, edit.z)?.definition.collisionShape === 'door') this.checkDoor(this.blockAt(edit.x, edit.y, edit.z));
  }
  save() {
    const player = this.getPlayerData?.() ?? this.playerData;
    return { ...(this.temples ? {temples:this.temples} : {}), version: WORLD_VERSION, type:this.type, seed:this.seed, generatorVersion:this.generatorVersion, terrain: { baseY: this.baseY, layers: [...this.layers] }, falling: this.falling.save(),
      dayTime: this.clock.dayTime, doMobSpawning: this.doMobSpawning, mobGriefing: this.mobGriefing,
      doDaylightCycle: this.doDaylightCycle, randomTickSpeed: this.randomTickSpeed, difficulty: this.difficulty,
      naturalRegeneration: this.naturalRegeneration, raining: this.raining,
      mobs: this.mobs.save(), boats: this.boats.save(), primedTnt: this.explosions.save(), flowerPatches: [...this.flowerPatches],
      ...(player ? {player:{...player}} : {}), edits: [...this.edits()].map(e => ({ ...e,
        ...(e.furnace ? { furnace:e.furnace.toJSON() } : {}), ...(e.chest ? { chest:e.chest.toJSON() } : {}) })) };
  }
  load(saved) {
    const seed = (saved.world ?? saved).seed;
    const migration = migrateWorldData(saved); saved = migration.world;
    this.temples = saved.temples;
    this.boats.clear();
    const old = [...this.edits()];
    for (const entity of this.furnaces.values()) { entity.onWake=null;entity.removed = true; entity.changed(); }
    this.activeFurnaces.clear();
    this.chests.clear();
    this.configureTerrain(saved.type ?? 'superflat',seed,[...saved.terrain.layers],saved.terrain.baseY,saved.generatorVersion ?? 1);
    this.chunkEdits.clear(); this.furnaces.clear(); this.behaviorBlocks.clear(); this.cactusCount = 0;
    this.selectableChunks.clear();
    this.randomTicks = new RandomBlockTicks(this);
    this.clock = new WorldClock(saved.dayTime);
    this.flowerPatches = new Set(Array.isArray(saved.flowerPatches) ? saved.flowerPatches : []);
    this.flowerChunkCenter = null;
    this.light = new VoxelLight(this);
    this.doMobSpawning = saved.doMobSpawning !== false;
    this.mobGriefing = saved.mobGriefing !== false;
    this.doDaylightCycle = saved.doDaylightCycle !== false;
    this.naturalRegeneration = saved.naturalRegeneration !== false;
    this.raining = saved.raining === true;
    this.randomTickSpeed = validRandomTickSpeed(saved.randomTickSpeed) ? saved.randomTickSpeed : WORLD_RULE_DEFAULTS.randomTickSpeed;
    this.fluids = new FluidSystem(this);
    this.lava = new FluidSystem(this, LAVA_RULES);
    this.fire = new FireSystem(this);
    this.leafSupport = new LeafSupport(this);
    this.falling = new FallingBlocks(this);
    this.signs.clear();
    this.solidChunks.clear(); this.removedChunks.clear(); this.sourceChunks.clear(); this.boundsCache.clear();
    this.removedCount = 0; this.pendingDrops = []; this.tickRemainder = 0; this.batchEdits(() => this.loadEdits(saved.edits ?? saved));
    if (saved.falling) this.falling.load(saved.falling);
    this.mobs.load(saved.mobs,saved.player);
    this.boats.load(saved.boats);
    this.arrows = new Arrows(this);
    if (!this.setDifficulty(saved.difficulty)) this.setDifficulty(2);
    this.inhabitedTicks.clear(); this.inhabitedVisits.clear(); this.inhabitedCenter = null;
    this.explosions.load(saved.primedTnt);
    this.playerData = migration.data.player ?? saved.player;
    for (const at of old) for (const listener of this.listeners) listener({ x: at.x, y: at.y, z: at.z, id: this.blockIdAt(at.x, at.y, at.z), previousId: at.id, previousState: at.state });
    this.onLoad?.(migration.data, migration.shiftY); return migration;
  }
  registerFurnace(x,y,z,entity) {
    const key=blockKey(x,y,z), old=this.furnaces.get(key);
    if(old){old.onWake=null;this.activeFurnaces.delete(old);}
    entity.at={x,y,z};
    entity.lit=Boolean(this.blockStateAt(x,y,z).lit);
    entity.onWake=()=>{
      if(!entity.removed&&entity.needsTick())this.activeFurnaces.add(entity);
    };
    this.furnaces.set(key,entity);
    entity.onWake();
    if(entity.lit!==(entity.burnTime>0))this.activeFurnaces.add(entity);
    return entity;
  }
  furnaceAt(x, y, z) { return this.furnaces.get(blockKey(x, y, z)); }
  emitDrop(stack, at, {retainContents = false} = {}) {
    if (this.blastDropPower && !retainContents) {
      let count = 0;
      for (let i = 0; i < stack.count; i++) if (this.random() < 1 / this.blastDropPower) count++;
      if (!count) return;
      stack = { ...stack, count };
    }
    if (this.onDrop) this.onDrop(stack, at); else this.pendingDrops.push({ stack: { ...stack }, at: { ...at } });
  }
  *collisionBoxes(min = null, max = null) {
    for (const edit of this.indexedEdits(this.solidChunks, min, max)) yield* this.boxesFor(edit);
    if (!this.generator || !min || !max || min.y>=this.topY || max.y<=MIN_SURFACE) return;
    const a=Math.floor(min.x/CHUNK_SIZE), b=Math.floor(max.x/CHUNK_SIZE);
    const c=Math.floor(min.z/CHUNK_SIZE), d=Math.floor(max.z/CHUNK_SIZE);
    if (![a,b,c,d].every(Number.isSafeInteger)) return;
    for (let cz=c;cz<=d;cz++) for (let cx=a;cx<=b;cx++) {
      if (max.y<=this.generator.chunk(cx,cz).min+1) continue;
      for (const at of this.naturalShapes(cx,cz,min,max)) if (at.solid) yield* this.boxesFor(at);
    }
  }
  topSupport(x, y, z) { const block = this.blockAt(x, y, z); return fullCube(block) || block?.definition.collisionShape === 'slab' && block.state.type === 'top'
    || block?.definition.collisionShape === 'stairs' && block.state.half === 'top'; }
  removeDoor(block) {
    const y = block.y - (block.state.half === 'upper' ? 1 : 0), guard = this.changingDoors;
    this.changingDoors = true;
    for (const dy of [0, 1]) if (this.blockIdAt(block.x, y + dy, block.z) === block.id) this.setBlock(block.x, y + dy, block.z, false);
    this.changingDoors = guard;
  }
  checkDoor(block) {
    if (this.changingDoors || this.blockIdAt(block.x, block.y, block.z) !== block.id) return;
    const y = block.y - (block.state.half === 'upper' ? 1 : 0), lower = this.blockAt(block.x, y, block.z), upper = this.blockAt(block.x, y + 1, block.z);
    if (lower?.id === block.id && upper?.id === block.id && lower.state.half === 'lower' && upper.state.half === 'upper' && this.topSupport(block.x, y - 1, block.z)) {
      if (['facing', 'hinge', 'open'].some(key => lower.state[key] !== upper.state[key])) {
        this.changingDoors = true; this.setBlock(block.x, y + 1, block.z, block.id, { ...lower.state, half: 'upper' }); this.changingDoors = false;
      }
      return;
    }
    this.removeDoor(block);
    if (this.blastDropPower || this.getGameMode?.() !== 'creative') this.emitDrop({ id: block.id, count: 1 }, { x: block.x + .5, y: y + .25, z: block.z + .5 });
  }
  toggleDoor(block) {
    const y = block.y - (block.state.half === 'upper' ? 1 : 0), guard = this.changingDoors; this.changingDoors = true;
    for (const dy of [0, 1]) this.setBlock(block.x, y + dy, block.z, block.id, { ...block.state, half: dy ? 'upper' : 'lower', open: !block.state.open });
    this.changingDoors = guard; return true;
  }
  toggleTrapdoor(block) {
    return this.setBlock(block.x, block.y, block.z, block.id, { ...block.state, open: !block.state.open });
  }
  destroyBlock(x, y, z, context = {}) {
    const block = this.blockAt(x, y, z); if (!block || block.definition.unbreakable && context.gameMode !== 'creative') return false;
    if (block.definition.collisionShape === 'door') this.removeDoor(block);
    else if (block.definition.collisionShape === 'bed') removeBed(this, block);
    else if (block.id === 'tall.grass') removeTallGrass(this, block);
    else this.setBlock(x, y, z, block.definition.breakReplacement?.(this,block,context) ?? false);
    const { collectDrops, ...harvest } = context;
    const dropContext = this.blastDropPower ? { explosion: true } : harvest;
    if (!this.loading && !dropContext.explosion) this.onSound?.('block.break',block,block.id);
    for (const drop of this.loading ? [] : blockDrops(block, { random: this.random, ...dropContext })) {
      if (collectDrops && !this.blastDropPower) collectDrops(drop);
      else this.emitDrop(drop, { x: x + .5, y: y + .25, z: z + .5 });
    }
    return true;
  }
  updateArea(min = { x: -Infinity, y: -Infinity, z: -Infinity }, max = { x: Infinity, y: Infinity, z: Infinity }) {
    for (const at of [...this.behaviorBlocks.values()]) if (AXES.every(a => at[a] >= min[a] && at[a] <= max[a])) {
      const block = this.blockAt(at.x, at.y, at.z);
      block?.definition.behavior?.neighborChanged?.(this, block);
    }
  }
  step(seconds) {
    this.tickRemainder += seconds * 20;
    while (this.tickRemainder + 1e-9 >= 1) {
      this.tickRemainder -= 1;
      const primed = [...this.explosions.primed];
      if (this.doDaylightCycle) this.clock.tick();
      this.batchEdits(()=>{
        // Large edits can activate thousands of fluid cells. Keep their order
        // across subsequent ticks in either mode instead of processing one huge batch.
        this.fluids.tick(this.onlineSimulation?256:512);
        this.lava.tick(this.onlineSimulation?128:256);
        this.fire.tick();
      });
      this.light.tick(this.onlineSimulation?1000:2500);
      this.leafSupport.tick();
      this.randomTicks.tick();
      this.falling.tick();
      const players = this.getPlayers?.() ?? [], player = players[0];
      trackInhabited(this, players);
      if (this.type !== 'superflat' && !this.generator) decorateFlowers(this, player);
      this.mobs.tick();
      // Riders keep the pose captured at the start of their mob tick so
      // their seat can interpolate alongside the hull after this movement.
      this.boats.tick();
      this.arrows.tick();
      this.explosions.tick(primed);
      for(const entity of this.activeFurnaces){
        entity.tick();
        const lit=entity.burnTime>0;
        if(entity.lit!==lit){
          const {x,y,z}=entity.at,block=this.blockAt(x,y,z);
          if(block?.id==='furnace')this.setBlock(x,y,z,'furnace',{...block.state,lit});
        }
        if(!entity.needsTick())this.activeFurnaces.delete(entity);
      }
    }
  }
  supportingBlock(player, depth = .2) {
    const { min, max } = playerBounds(player);
    const low = Math.ceil(player.y - depth - EPSILON) - 1, high = Math.floor(player.y + EPSILON) - 1;
    let best = null, distance = Infinity;
    const consider = (x, y, z) => {
      const block = this.blockAt(x, y, z); if (!block) return;
      for (const box of worldBoxes(block, 'collision', this)) {
        if (box.max.y > player.y + EPSILON || box.max.y < player.y - depth - EPSILON
          || min.x >= box.max.x - EPSILON || max.x <= box.min.x + EPSILON || min.z >= box.max.z - EPSILON || max.z <= box.min.z + EPSILON) continue;
        const d = Math.max(box.min.x - player.x, 0, player.x - box.max.x) ** 2 + Math.max(box.min.z - player.z, 0, player.z - box.max.z) ** 2;
        if (d < distance) { best = block; distance = d; }
      }
    };
    for (let y = Math.max(low, this.baseY); y <= Math.min(high, this.topY - 1); y++) consider(Math.floor(player.x), y, Math.floor(player.z));
    if (distance === 0) return best;
    for (const edit of this.indexedEdits(this.solidChunks, { ...min, y: player.y - depth - EPSILON }, { ...max, y: player.y })) consider(edit.x, edit.y, edit.z);
    // Bound the scan by stored removals, even at very large /size values.
    const x0 = Math.floor(min.x + EPSILON), x1 = Math.floor(max.x - EPSILON), z0 = Math.floor(min.z + EPSILON), z1 = Math.floor(max.z - EPSILON);
    if ([x0, x1, z0, z1].every(Number.isSafeInteger)) {
      for (let y = Math.max(low, this.baseY); y <= Math.min(high, this.topY - 1); y++) {
        let left = this.generator ? Infinity : this.removedCount + 1;
        for (let z = z0; z <= z1 && left > 0; z++) for (let x = x0; x <= x1 && left-- > 0; x++) consider(x, y, z);
      }
    }
    return best;
  }
  chunkBounds(cx, cz, includeWater = true) {
    const key = chunkKey(cx, cz); let cached = this.boundsCache.get(key);
    if (!this.solidChunks.has(key) && !this.selectableChunks.has(key) && !this.fluids.chunks.has(key) && !this.lava.chunks.has(key)) {
      this.boundsCache.delete(key);
      if (this.generator) return { minY:0,maxY:this.generator.bounds(cx,cz) };
      if (this.baseBounds?.minY !== this.baseY || this.baseBounds?.maxY !== this.topY) this.baseBounds = { minY: this.baseY, maxY: this.topY };
      return this.baseBounds;
    }
    if (!cached) { cached = { terrain: null, all: null }; this.boundsCache.set(key, cached); }
    if (!cached.terrain) {
      let minY = this.baseY, maxY = this.generator ? this.generator.bounds(cx,cz) : this.topY;
      for (const index of [this.solidChunks, this.selectableChunks]) {
        for (const edit of index.get(key)?.values() ?? []) {
          minY = Math.min(minY, edit.y);
          maxY = Math.max(maxY, edit.y + 1);
        }
      }
      cached.terrain = { minY, maxY };
    }
    if (!includeWater) return cached.terrain;
    if (!cached.all) {
      let { minY, maxY } = cached.terrain;
      for (const fluid of [this.fluids, this.lava]) for (const at of fluid.chunks.get(key)?.values() ?? []) {
        minY = Math.min(minY, at.y); maxY = Math.max(maxY, at.y + 1);
      }
      cached.all = { minY, maxY };
    }
    return cached.all;
  }
  meshBands(cx,cz,level) {
    if (!this.generator) return [this.chunkBounds(cx,cz,false)];
    let surface = this.generator.chunk(cx,cz).min;
    const bands = [{minY:0,maxY:1},...this.generator.caveBands(cx,cz)];
    const x = cx*CHUNK_SIZE, z = cz*CHUNK_SIZE;
    for (let offset=-1;offset<=CHUNK_SIZE;offset++) {
      surface=Math.min(surface,this.generator.surface(x+offset,z-1),this.generator.surface(x+offset,z+CHUNK_SIZE),
        this.generator.surface(x-1,z+offset),this.generator.surface(x+CHUNK_SIZE,z+offset));
    }
    for (let nz=cz-1;nz<=cz+1;nz++) for (let nx=cx-1;nx<=cx+1;nx++) {
      for (const edit of this.editsInChunk(nx,nz)) {
        if (edit.x < x-level || edit.x >= x+CHUNK_SIZE+level || edit.z < z-level || edit.z >= z+CHUNK_SIZE+level) continue;
        // A removed cell can expose the six neighboring faces, including
        // one across the chunk boundary. Unedited rock between bands is buried.
        if (edit.solid || edit.id===null || this.removedChunks.get(chunkKey(nx,nz))?.has(blockKey(edit.x,edit.y,edit.z))) {
          bands.push({minY:edit.y-1,maxY:edit.y+2});
        }
      }
    }
    bands.push({minY:surface-1,maxY:this.generator.bounds(cx,cz)});
    const merged = [];
    for (const band of bands.sort((a,b) => a.minY-b.minY)) {
      const last = merged.at(-1);
      if (last && band.minY<=last.maxY) last.maxY=Math.max(last.maxY,band.maxY);
      else merged.push(band);
    }
    return merged;
  }
  // Untouched terrain is analytic, while edits remain sparse. Queries do not
  // enumerate an enormous box or a long flight path in developer mode.
  baseSolidInBox(min, max) {
    const clippedMin = { ...min, y: Math.max(min.y, this.baseY) };
    const clippedMax = { ...max, y: Math.min(max.y, this.topY) };
    if (AXES.some(axis => clippedMax[axis] <= clippedMin[axis])) return false;
    const low = {}, high = {};
    let cells = 1;
    for (const axis of AXES) {
      const eps = tolerance(clippedMin[axis], clippedMax[axis]);
      low[axis] = Math.floor(clippedMin[axis] + eps);
      high[axis] = Math.floor(clippedMax[axis] - eps);
      cells *= Math.max(0, high[axis] - low[axis] + 1);
    }
    if (this.generator) {
      const occupied = low.y===0 && high.y>=0 ? (high.x-low.x+1)*(high.z-low.z+1) : 0;
      if (occupied > this.removedCount) return true;
      return !this.generatedBoxes(low,high).next().done;
    }
    if (cells > this.removedCount) return true;
    let removed = 0;
    for (const edit of this.indexedEdits(this.removedChunks, clippedMin, clippedMax)) if (AXES.every(a => edit[a] >= low[a] && edit[a] <= high[a])) removed++;
    return cells > removed;
  }
  *generatedBoxes(low,high) {
    if (![low.x,high.x,low.z,high.z].every(Number.isSafeInteger)) return;
    for (let z=low.z;z<=high.z;z++) for (let x=low.x;x<=high.x;x++) {
      const base = this.generator.surface(x,z);
      const removed = this.removedChunks.get(chunkKey(Math.floor(x/CHUNK_SIZE),Math.floor(z/CHUNK_SIZE)));
      const bottom = Math.max(0,low.y);
      const top = Math.min(base,high.y);
      let from = bottom;
      const span = (a,b) => ({ min:{x,y:a,z},max:{x:x+1,y:b,z:z+1} });
      const carved=this.generator.carvedColumn(x,z);
      if (removed || carved) for (let y=bottom;y<=top;y++) if (carvedCell(carved,y) || removed?.has(blockKey(x,y,z))) {
        if (y > from) yield span(from,y);
        from = y+1;
      }
      if (top >= from) yield span(from,top+1);
      if (high.y > base) for (const [y,at] of this.generator.decorationsInColumn(x,z) ?? []) {
        if (y >= bottom && y <= high.y && !removed?.has(blockKey(x,y,z))
          && fullCube({ definition:BLOCK_TYPES.get(at.id), state:at.state ?? {} })) yield span(y,y+1);
      }
    }
  }
  hasSolidInBox(min, max) {
    if (AXES.some(axis => max[axis] <= min[axis])) return false;
    if (this.baseSolidInBox(min, max)) return true;
    for (const box of this.collisionBoxes(min, max)) if (boxOverlap(min, max, box)) return true;
    return false;
  }
  intersectsPlayer(player, size = player.size ?? 1) {
    const { min, max } = playerBounds({ ...player, size });
    return this.hasSolidInBox(min, max);
  }
  climbableAt(player) {
    const {min,max} = playerBounds(player);
    for (const axis of ['x','z']) { min[axis]-=.06; max[axis]+=.06; }
    const touches = block => block?.definition.climbable
      && this.boxesFor(block,'selection').some(box=>boxOverlap(min,max,box));
    for (const edit of this.indexedEdits(this.selectableChunks,min,max)) if (touches(edit)) return edit;
    if (!this.generator || ![min.x,min.z,max.x,max.z].every(value=>Number.isSafeInteger(Math.floor(value)))) return null;
    const lowY=Math.max(this.baseY,Math.floor(min.y)), highY=Math.min(this.topY,max.y);
    if (lowY>=highY) return null;
    for (let z=Math.floor(min.z);z<max.z;z++) for (let x=Math.floor(min.x);x<max.x;x++) {
      for (let y=lowY;y<highY;y++) {
        if (this.generator.decoration(x,y,z)?.id !== 'vine') continue;
        const vine=this.blockAt(x,y,z);
        if (touches(vine)) return vine;
      }
    }
    return null;
  }
  canFitBlock(block, players = []) {
    const boxes = worldBoxes(block, 'collision', this);
    const occupied = ({ min, max }) => boxes.some(box => boxOverlap(min, max, box));
    return !players.some(player => occupied(playerBounds(player)))
      && !this.mobs.entities.some(mob => mob.alive && occupied(mob.bounds))
      && ![...this.boats.entities].some(boat => occupied(boat.bounds));
  }
  canPlaceBlock(x, y, z, players = [], id = 'dirt', state = {}) {
    return [x, y, z].every(Number.isSafeInteger) && this.isReplaceable(x, y, z)
      && this.canFitBlock({ x, y, z, id, state, definition: BLOCK_TYPES.get(id) }, players);
  }
  raycast(origin, direction, reach = BLOCK_REACH, options = {}) {
    const hit = this.raycastRaw(origin, direction, reach, options);
    if (hit) { const length = Math.sqrt(direction.x*direction.x+direction.y*direction.y+direction.z*direction.z); hit.point = Object.fromEntries(AXES.map(a => [a, origin[a] + direction[a] / length * hit.distance])); }
    return hit;
  }
  raycastRaw(origin, direction, reach = BLOCK_REACH, options = {}) {
    const length = Math.sqrt(direction.x*direction.x+direction.y*direction.y+direction.z*direction.z);
    if (!length || reach < 0) return null;
    const d = Object.fromEntries(AXES.map(a => [a, direction[a] / length]));
    let best = null;
    const min = {}, max = {};
    for (const a of AXES) { const end = origin[a] + d[a] * reach; min[a] = Math.min(origin[a], end); max[a] = Math.max(origin[a], end); }
    const candidates = function* (world) {
      yield* world.indexedEdits(world.solidChunks, min, max);
      if (!options.solidOnly && !options.opaqueOnly) yield* world.indexedEdits(world.selectableChunks, min, max);
      if (options.waterSources || options.liquidSources) yield* world.indexedEdits(world.sourceChunks, min, max);
    };
    for (const edit of candidates(this)) {
      const block = edit;
      if (edit.id === 'lava' && !options.liquidSources) continue;
      if (options.opaqueOnly && !blockOpaque(block)) continue;
      const boxes = (edit.id === 'water' || edit.id === 'lava') ? [{ min: { x: edit.x, y: edit.y, z: edit.z }, max: { x: edit.x + 1, y: edit.y + waterHeight(block), z: edit.z + 1 } }]
        : this.boxesFor(block, options.collisionShapes ? 'collision' : 'selection');
      for (const box of boxes) {
        const hit = rayBox(origin, d, box.min, box.max, best?.distance ?? reach);
        if (hit && (!best || hit.distance < best.distance)) best = { ...hit, x: edit.x, y: edit.y, z: edit.z };
      }
    }
    if (this.depth === 0) return best;
    let entry = 0, end = best?.distance ?? reach;
    let normal = { x: 0, y: 0, z: 0 };
    if (d.y === 0) {
      if (origin.y < this.baseY || origin.y >= this.topY) return best;
    } else {
      const a = (this.baseY - origin.y) / d.y, b = (this.topY - origin.y) / d.y;
      entry = Math.max(0, Math.min(a, b)); end = Math.min(end, Math.max(a, b));
      if (Math.min(a, b) >= 0) normal.y = -Math.sign(d.y);
      if (end < entry || end < 0) return best;
    }
    if (entry > end) return best;
    const cell = {}, next = {}, step = {}, delta = {};
    for (const axis of AXES) {
      const coordinate = origin[axis] + d[axis] * entry;
      if (!Number.isFinite(coordinate)) return best;
      cell[axis] = Math.floor(coordinate);
      if (d[axis] < 0 && coordinate === cell[axis]) cell[axis]--;
      step[axis] = Math.sign(d[axis]);
      delta[axis] = d[axis] === 0 ? Infinity : Math.abs(1 / d[axis]);
      next[axis] = d[axis] === 0 ? Infinity : ((d[axis] > 0 ? cell[axis] + 1 : cell[axis]) - origin[axis]) / d[axis];
    }
    let distance = entry;
    // Only removed cells can postpone a base-terrain hit, so this work is
    // bounded by stored edits rather than the configured reach.
    const cellLimit = this.generator ? Infinity : this.removedCount+3;
    for (let count = 0; count <= cellLimit && distance <= end; count++) {
      if (cell.y < this.baseY || cell.y >= this.topY) break;
      const block = this.blockAt(cell.x,cell.y,cell.z);
      if ((options.opaqueOnly ? blockOpaque : fullCube)(block)) return { ...cell, distance, normal };
      if (this.generator && block && !options.opaqueOnly) {
        if (block.generatedFluid && (options.liquidSources || options.waterSources && block.id==='water')) return { ...cell, distance, normal };
        if (block.id!=='water' && (block.definition.solid || !options.solidOnly && block.definition.selectable)) {
          for (const box of this.boxesFor(block,options.collisionShapes?'collision':'selection')) {
            const hit=rayBox(origin,d,box.min,box.max,best?.distance??reach);
            if (hit && (!best || hit.distance<best.distance)) { best={...cell,...hit}; end=hit.distance; }
          }
        }
      }
      const axis = AXES.reduce((a, b) => next[a] <= next[b] ? a : b);
      distance = next[axis];
      if (!Number.isFinite(distance) || cell[axis]+step[axis] === cell[axis]) break;
      cell[axis] += step[axis]; next[axis] += delta[axis];
      normal = { x: 0, y: 0, z: 0 }; normal[axis] = -step[axis];
    }
    return best;
  }
  sweepBox(origin, motion, half = 0.1) {
    const extent = typeof half === 'number' ? { x: half, y: half, z: half } : half;
    let fraction = 1;
    const test = block => {
      const min = {}, max = {};
      for (const a of AXES) { min[a] = (block.min?.[a] ?? block[a]) - extent[a]; max[a] = (block.max?.[a] ?? block[a] + 1) + extent[a]; }
      const hit = rayBox(origin, motion, min, max, fraction);
      if (hit) fraction = Math.max(0, hit.distance - 1e-6);
    };
    const low = {}, high = {};
    for (const a of AXES) {
      low[a] = Math.floor(Math.min(origin[a], origin[a] + motion[a]) - extent[a]);
      high[a] = Math.floor(Math.max(origin[a], origin[a] + motion[a]) + extent[a]);
    }
    for (const box of this.collisionBoxes(low, high)) test(box);
    if (this.generator) {
      if (low.y < this.topY && high.y >= this.baseY) {
        // For a normal camera path this is a small footprint. Visit longer
        // paths in order, stopping as soon as a segment reaches the hit.
        const length = Math.max(...AXES.map(a => Math.abs(motion[a])));
        const steps = Math.max(1,Math.ceil(length/8));
        for (let i=0;i<steps && i/steps < fraction;i++) {
          const a={}, b={};
          for (const axis of AXES) {
            const start=origin[axis]+motion[axis]*i/steps, end=origin[axis]+motion[axis]*(i+1)/steps;
            a[axis]=Math.floor(Math.min(start,end)-extent[axis]);
            b[axis]=Math.floor(Math.max(start,end)+extent[axis]);
          }
          if (a.y >= this.topY || b.y < 0) continue;
          for (const box of this.generatedBoxes(a,b)) test(box);
        }
      }
      return fraction;
    }
    if (low.y <= this.topY - 1 && high.y >= this.baseY) {
      if (![low.x, high.x, low.z, high.z].every(Number.isSafeInteger)) {
        const hit = rayBox(origin, motion, { x: -Infinity, y: this.baseY - extent.y, z: -Infinity },
          { x: Infinity, y: this.topY + extent.y, z: Infinity }, fraction);
        if (hit) fraction = Math.max(0, hit.distance - 1e-6);
      } else if ((high.x - low.x + 1) * (high.z - low.z + 1) > 4096) {
        // A very long camera sweep must not enumerate empty columns. Terrain
        // occupancy can change only at stored removal/partial-cell boundaries.
        const holes = [...this.indexedEdits(this.removedChunks, low, high)];
        for (let y = Math.max(low.y, this.baseY); y <= Math.min(high.y, this.topY - 1); y++) {
          let start = 0, end = fraction;
          if (motion.y) { const a = (y - extent.y - origin.y) / motion.y, b = (y + 1 + extent.y - origin.y) / motion.y; start = Math.max(0, Math.min(a, b)); end = Math.min(end, Math.max(a, b)); }
          else if (origin.y < y - extent.y || origin.y > y + 1 + extent.y) continue;
          if (start > end) continue;
          const times = new Set([start, end]);
          for (const hole of holes) if (hole.y === y) for (const axis of ['x', 'z']) if (motion[axis]) {
            for (const face of [hole[axis], hole[axis] + 1]) for (const side of [-1, 1]) {
              const t = (face + side * extent[axis] - origin[axis]) / motion[axis]; if (t > start && t < end) times.add(t);
            }
          }
          const covered = t => this.baseSolidInBox({ x: origin.x + motion.x * t - extent.x, y, z: origin.z + motion.z * t - extent.z },
            { x: origin.x + motion.x * t + extent.x, y: y + 1, z: origin.z + motion.z * t + extent.z });
          const ordered = [...times].sort((a, b) => a - b);
          if (covered(start)) fraction = Math.min(fraction, Math.max(0, start - 1e-6));
          else for (let i = 1; i < ordered.length; i++) {
            const middle = covered((ordered[i - 1] + ordered[i]) / 2), edge = middle || covered(ordered[i]);
            if (edge) { fraction = Math.min(fraction, Math.max(0, (middle ? ordered[i - 1] : ordered[i]) - 1e-6)); break; }
          }
        }
      } else {
        for (let x = low.x; x <= high.x; x++) for (let z = low.z; z <= high.z; z++)
          for (let y = Math.max(low.y, this.baseY); y <= Math.min(high.y, this.topY - 1); y++) if (fullCube(this.blockAt(x, y, z))) test({ x, y, z });
      }
    }
    return fraction;
  }
  isSupported(player, halfWidth = 0.3 * (player.size ?? 1)) {
    // Resting contact uses the SAME full footprint as sneaking, but only a
    // contact-thin slab. Nearby support must not turn an airborne player into
    // a grounded one, nor may an embedded foot be mistaken for a block top.
    const depth = Math.min(EPSILON, halfWidth * 1e-3);
    return this.supportProbe(player, depth, halfWidth)
      && !this.supportProbe({ ...player, y: player.y + depth }, depth, halfWidth);
  }
  supportProbe(player, depth = 0.6 * (player.size ?? 1), halfWidth = 0.3 * (player.size ?? 1)) {
    const { min, max } = playerBounds(player, halfWidth);
    return this.hasSolidInBox({ ...min, y: player.y - depth }, { ...max, y: player.y });
  }
  supportedPath(player, dx, dz, depth = 0.6 * (player.size ?? 1), halfWidth = 0.3 * (player.size ?? 1)) {
    const at = t => this.supportProbe({ ...player, x: player.x + dx * t, z: player.z + dz * t }, depth, halfWidth);
    if (!at(0) || !at(1)) return false;
    // Subdivide where the footprint crosses voxel faces. Between these times
    // the covered solid cells cannot change. This also catches very narrow
    // unsupported gaps at fractional sizes without arbitrary tiny substeps.
    // Untouched base terrain is horizontally uniform: only stored edits can
    // change support, so work stays bounded even at developer-mode speeds.
    const { min, max } = playerBounds(player, halfWidth);
    const times = new Set([0, 1]);
    const queryMin = { x: Math.min(min.x, min.x + dx), y: player.y - depth, z: Math.min(min.z, min.z + dz) };
    const queryMax = { x: Math.max(max.x, max.x + dx), y: player.y, z: Math.max(max.z, max.z + dz) };
    const boundaries = [...this.indexedEdits(this.removedChunks, queryMin, queryMax)].map(b => ({ min: { x: b.x, y: b.y, z: b.z }, max: { x: b.x + 1, y: b.y + 1, z: b.z + 1 } }));
    for (const block of [...boundaries, ...this.collisionBoxes(queryMin, queryMax)]) {
      if (block.min.y >= player.y || block.max.y <= player.y - depth) continue;
      for (const [axis, delta] of [['x', dx], ['z', dz]]) {
        if (!delta) continue;
        const inset = halfWidth - tolerance(min[axis], max[axis]);
        for (const face of [block.min[axis], block.max[axis]]) for (const side of [-1, 1]) {
          const t = (face + side * inset - player[axis]) / delta;
          if (t > 0 && t < 1) times.add(t);
        }
      }
    }
    const ordered = [...times].sort((a, b) => a - b);
    if (this.generator && (dx || dz)) {
      // Hills can change support at any integer column, even with no edits.
      // Merge the footprint's four edge crossings in travel order, so an
      // unsupported dip exits early regardless of the requested speed.
      const edges = [['x',dx,min.x],['x',dx,max.x],['z',dz,min.z],['z',dz,max.z]].filter(([,v]) => v)
        .map(([,v,start]) => ({v,t:((v>0 ? Math.floor(start)+1 : Math.ceil(start)-1)-start)/v}));
      let previous = 0, nextEdit = 1;
      while (previous < 1) {
        const next = Math.min(ordered[nextEdit],...edges.map(edge => edge.t));
        if (!at((previous+next)/2) || !at(next)) return false;
        if (next === ordered[nextEdit]) nextEdit++;
        for (const edge of edges) if (edge.t === next) edge.t += 1/Math.abs(edge.v);
        previous = next;
      }
      return true;
    }
    for (let i = 1; i < ordered.length; i++) {
      if (!at(ordered[i]) || !at((ordered[i - 1] + ordered[i]) / 2)) return false;
    }
    return true;
  }
  movePlayer(player, velocity, halfWidth = PLAYER_HALF_WIDTH * (player.size ?? 1), height = (player.crouching ? 1.5 : PLAYER_STANDING_HEIGHT) * (player.size ?? 1), stepHeight,
    extraBoxes = [...this.boats.entities].filter(boat => boat !== player.riding).map(boat => boat.bounds)) {
    const normal = this.moveRaw(player, velocity, halfWidth, height, extraBoxes), size = player.size ?? 1;
    stepHeight ??= Math.abs(halfWidth - .3 * size) < 1e-8 && height >= 1.49 * size ? .6 * size : 0;
    const canStep = stepHeight > 0 && !player.flying && velocity.y <= 0 && (player.grounded || normal.grounded);
    if (!canStep || !normal.blocked.x && !normal.blocked.z) return normal;
    // Step height is measured ABOVE THE FEET, independent of block type or
    // total obstacle height. The same swept box handles headroom and walls.
    const footprint = playerBounds(normal, halfWidth, height);
    const tops = [...this.collisionBoxes({ ...footprint.min, y: player.y }, { ...footprint.max, y: player.y + stepHeight })].filter(box => box.max.y > player.y + EPSILON && box.max.y <= player.y + stepHeight + EPSILON
      && ['x', 'z'].every(a => footprint.max[a] >= box.min[a] - EPSILON && footprint.min[a] <= box.max[a] + EPSILON)).map(box => box.max.y);
    // Untouched base terrain has no stored boxes. Include its exposed layer
    // tops too, e.g. stepping out of a bottom slab carved into the ground.
    for (let y = Math.max(this.baseY,Math.floor(player.y)); y < Math.min(this.topY,player.y+stepHeight); y++) if (y + 1 > player.y + EPSILON && y + 1 <= player.y + stepHeight + EPSILON) {
      const min = { x: footprint.min.x - 2 * EPSILON, y, z: footprint.min.z - 2 * EPSILON };
      const max = { x: footprint.max.x + 2 * EPSILON, y: y + 1, z: footprint.max.z + 2 * EPSILON };
      if (this.baseSolidInBox(min, max)) tops.push(y + 1);
    }
    if (!tops.length) return normal;
    const rise = this.moveRaw(player, { x: 0, y: Math.max(...tops) - player.y, z: 0 }, halfWidth, height, extraBoxes);
    if (rise.moved.y <= 1e-7) return normal;
    const across = this.moveRaw(rise, { x: velocity.x, y: 0, z: velocity.z }, halfWidth, height, extraBoxes);
    const down = this.moveRaw(across, { x: 0, y: -rise.moved.y + velocity.y, z: 0 }, halfWidth, height, extraBoxes);
    if ((down.x - player.x) ** 2 + (down.z - player.z) ** 2 <= normal.moved.x ** 2 + normal.moved.z ** 2 + 1e-10) return normal;
    return { ...down, moved: { x: down.x - player.x, y: down.y - player.y, z: down.z - player.z },
      blocked: { x: across.blocked.x, z: across.blocked.z, y: down.blocked.y } };
  }
  moveRaw(player, velocity, halfWidth, height, extraBoxes = [], limitHorizontal = null) {
    const p = { x: player.x, y: player.y, z: player.z, size: player.size ?? 1, crouching: player.crouching };
    const moved = { x: 0, y: 0, z: 0 }, blocked = { x: false, y: false, z: false };
    const bounds = playerBounds(p, halfWidth, height), queryMin = {}, queryMax = {};
    for (const a of AXES) { const delta = velocity[a] || 0; queryMin[a] = Math.min(bounds.min[a], bounds.min[a] + delta); queryMax[a] = Math.max(bounds.max[a], bounds.max[a] + delta); }
    const boxes = [...this.collisionBoxes(queryMin, queryMax), ...extraBoxes];
    for (const axis of ['y', 'x', 'z']) {
      const wanted = velocity[axis];
      if (!wanted) continue;
      const { min, max } = playerBounds(p, halfWidth, height);
      let allowed = wanted;
      const clip = block => {
        if (!AXES.every(other => other === axis || (max[other] > block.min[other] + tolerance(min[other], max[other])
          && min[other] < block.max[other] - tolerance(min[other], max[other])))) return;
        if (wanted > 0 && max[axis] <= block.min[axis] + EPSILON) allowed = Math.min(allowed, block.min[axis] - max[axis]);
        if (wanted < 0 && min[axis] >= block.max[axis] - EPSILON) allowed = Math.max(allowed, block.max[axis] - min[axis]);
      };
      for (const box of boxes) clip(box);
      if (axis === 'y') {
        const start = Math.max(this.baseY,Math.floor(queryMin.y)), end = Math.min(this.topY,Math.ceil(queryMax.y));
        for (let y = start; y < end; y++) {
          const low = { ...min, y }, high = { ...max, y: y + 1 };
          if (!this.baseSolidInBox(low, high)) continue;
          if (wanted > 0 && max.y <= y + EPSILON) allowed = Math.min(allowed, y - max.y);
          if (wanted < 0 && min.y >= y + 1 - EPSILON) allowed = Math.max(allowed, y + 1 - min.y);
        }
      } else if (min.y < this.topY && max.y > this.baseY) {
        const first = wanted > 0 ? Math.ceil(max[axis] - EPSILON) : Math.floor(min[axis] + EPSILON) - 1;
        const limit = this.generator ? Infinity : this.removedCount+1;
        for (let offset = 0; offset <= limit; offset++) {
          const cell = first + Math.sign(wanted) * offset;
          if (!Number.isSafeInteger(cell)) break;
          const distance = wanted > 0 ? cell - max[axis] : cell + 1 - min[axis];
          if (wanted > 0 ? distance > allowed : distance < allowed) break;
          if (this.baseSolidInBox({ ...min, [axis]: cell }, { ...max, [axis]: cell + 1 })) { allowed = distance; break; }
        }
      }
      if (axis !== 'y' && limitHorizontal && allowed) allowed = limitHorizontal(p, axis, allowed);
      const next = Math.max(-Number.MAX_VALUE, Math.min(Number.MAX_VALUE, p[axis] + allowed));
      moved[axis] = next - p[axis];
      blocked[axis] = Math.abs(allowed - wanted) > EPSILON;
      p[axis] = next;
    }
    const grounded = this.isSupported(p, halfWidth) || extraBoxes.some(box => Math.abs(box.max.y - p.y) < EPSILON
      && ['x','z'].every(axis => p[axis] + halfWidth > box.min[axis] + EPSILON && p[axis] - halfWidth < box.max[axis] - EPSILON));
    return { ...p, moved, blocked, grounded };
  }
  findSpawn(size = 1) {
    if(this.temples?.dimension==='third-temple')return {x:.5,y:33,z:20.5};
    const center=this.generator?.spawn ?? {x:0,z:0};
    for (let radius = 0; radius <= 8; radius++) for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz++) {
      if (radius && Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
      const x=center.x+dx,z=center.z+dz;
      if (this.generator) {
        const at = {x:x+.5,y:this.generator.surface(x,z)+1,z:z+.5,size};
        if (!this.generator.waterSpan(x,z) && !this.intersectsPlayer(at) && this.isSupported(at)) return at;
        if (this.generator.waterSpan(x,z)) continue;
      }
      const ys = [];
      for (let y = this.baseY; y <= this.columnTop(x,z); y++) if (this.hasBlock(x, y, z)) for (const box of worldBoxes(this.blockAt(x, y, z), 'collision', this)) ys.push(box.max.y);
      for (const edit of this.indexedEdits(this.solidChunks, { x, y: -Infinity, z }, { x: x + 1, y: Infinity, z: z + 1 })) if (edit.x === x && edit.z === z) for (const box of this.boxesFor(edit)) ys.push(box.max.y);
      ys.sort((a, b) => b - a);
      for (const y of ys) {
        const p = { x: x + 0.5, y, z: z + 0.5, size };
        if (!this.intersectsPlayer(p)) return p;
      }
    }
    return { x:16.5,y:this.columnTop(16,16)+1,z:16.5,size };
  }
}
