import { BLOCK_TYPES } from './block-types.js';
import { DIFFICULTIES } from './difficulty.js';
import { ITEMS } from './inventory.js';
import { CREATION_RULES, GAME_MODES, WORLD_TYPES } from './local-worlds.js';
import { MOB_TYPES } from './mob-system.js';
import { ANIMAL_RECORD_VERSION, compactMobSave, isSavedCompanion, validAnimalGroups } from './animal-records.js';
import { MovementController } from './movement.js';
import { VoxelWorld } from './voxel-world.js';
import { WOOD_FAMILIES } from './wood-families.js';
import { validRandomTickSpeed } from './world-clock.js';
import { supportedGenerator, WORLD_VERSION } from './world-migration.js';

const FORMAT = 'templecraft-world';
const SAVE_VERSION = 2;
export const DEFAULT_WORLD_VIEW = Object.freeze({ yaw:0, pitch:-.12 });
const axes = ['x','y','z'];
const velocity = ['vx','vy','vz'];
const woods = new Set(WOOD_FAMILIES.map(([id])=>id));
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const has = (value, keys, valid) => object(value) && keys.every(key=>valid(value[key]));
const whole = value => Number.isSafeInteger(value) && value>=0;
const nonnegative = value => Number.isFinite(value) && value>=0;
const point = value => has(value, axes, Number.isFinite);
const cell = value => has(value, axes, Number.isSafeInteger);
const array = (value, valid) => Array.isArray(value) && value.every(valid);
const stack = value => value===null || object(value) && ITEMS.has(value.id) && whole(value.count)
  && value.count>0 && value.count<=ITEMS.get(value.id).maxStack && (value.damage===undefined || whole(value.damage));
const countText = value => typeof value==='string' && /^[1-9][0-9]*$/.test(value);
const rulesAreValid = value => has(value, Object.keys(CREATION_RULES), item=>typeof item==='boolean')
  && validRandomTickSpeed(value.randomTickSpeed);
const furnace = data => object(data) && array(data.slots, stack) && data.slots.length===3
  && has(data, ['burnTime','burnDuration','cookTime'], whole);
const chest = data => object(data) && array(data.slots,stack) && data.slots.length===27
  && [null,-1,1].includes(data.partner ?? null);

function validateTemples(state) {
  if(state===undefined)return true;
  if(!object(state)||state.version!==1||!['overworld','third-temple'].includes(state.dimension)
    ||!has(state,['restored','opened'],v=>typeof v==='boolean')
    ||!has(state.defeated,['verity','terry'],v=>typeof v==='boolean')
    ||!has(state.sites,['jenny','verity','ruin'],cell)||!has(state.altars,['jenny','verity','ruin'],cell)
    ||!whole(state.jenny)||!object(state.bosses)||!whole(state.bosses.verity)
    ||!object(state.worlds)||!object(state.returns))return false;
  if(state.dimension==='third-temple'||state.third!==undefined) {
    if(!has(state.third,['terry','crown','return'],cell)||!whole(state.bosses.terry))return false;
  }
  if(Object.keys(state.worlds).some(id=>!['overworld','third-temple'].includes(id)||id===state.dimension))return false;
  for(const [id,saved] of Object.entries(state.worlds)) {
    if(!object(saved)||!object(saved.world)||saved.world.temples!==undefined
      ||!validateWorld(saved.world,id==='third-temple')||!validDrops(saved.drops))return false;
  }
  if(state.dimension==='third-temple'&&!state.worlds.overworld)return false;
  return Object.values(state.returns).every(places=>object(places)&&Object.entries(places).every(([id,at])=>
    ['overworld','third-temple'].includes(id)&&point(at)&&(at.bedSpawn===null||cell(at.bedSpawn))));
}
function validDrops(drops) {
  return object(drops)&&nonnegative(drops.time)&&whole(drops.serial)
    &&array(drops.piles,pile=>point(pile)&&has(pile,velocity,Number.isFinite)&&ITEMS.has(pile.item)
      &&countText(pile.count)&&object(pile.stackData)
      &&array(pile.lots,lot=>object(lot)&&countText(lot.count)&&nonnegative(lot.expires)&&nonnegative(lot.pickup)));
}
function validateWorld(world, voidWorld=false) {
  return Object.hasOwn(WORLD_TYPES, world.type)
    && (world.type==='generated' ? typeof world.seed==='string' && Boolean(world.seed.trim()) : world.seed===null)
    && object(world.terrain) && Number.isSafeInteger(world.terrain.baseY)
    && array(world.terrain.layers, id=>BLOCK_TYPES.has(id))
    && (world.type==='generated' ? world.terrain.layers.length===0 : world.terrain.layers.length>0 || voidWorld || world.temples?.dimension==='third-temple')
    && validateTemples(world.temples)
    && rulesAreValid(world) && whole(world.difficulty) && Boolean(DIFFICULTIES[world.difficulty]) && whole(world.dayTime)
    && array(world.edits, edit=>cell(edit) && (edit.id===null || BLOCK_TYPES.has(edit.id)) && object(edit.state)
      && (edit.furnace===undefined || edit.id==='furnace' && furnace(edit.furnace))
      && (edit.chest===undefined || edit.id==='chest' && chest(edit.chest)))
    && object(world.mobs) && array(world.mobs.entities, mob=>point(mob) && whole(mob.id) && MOB_TYPES.includes(mob.type))
    && (world.mobs.animalFormat===undefined || world.mobs.animalFormat===ANIMAL_RECORD_VERSION
      && world.mobs.entities.every(mob=>isSavedCompanion(mob.type)) && validAnimalGroups(world.mobs.animalChunks))
    && array(world.boats, boat=>point(boat) && axes.every(axis=>Number.isSafeInteger(Math.floor(boat[axis])))
      && has(boat, velocity, Number.isFinite) && whole(boat.id) && boat.id>0 && woods.has(boat.wood) && Number.isFinite(boat.yaw))
    && object(world.falling) && array(world.falling.pending, cell)
    && array(world.falling.entities, entity=>point(entity) && Number.isFinite(entity.vy) && BLOCK_TYPES.has(entity.id))
    && array(world.primedTnt, tnt=>point(tnt) && has(tnt, velocity, Number.isFinite) && whole(tnt.fuse) && tnt.fuse<=80)
    && array(world.flowerPatches, key=>typeof key==='string');
}

function validatePlayer(player) {
  return point(player) && has(player, ['health','hunger','saturation','exhaustion'], value=>Number.isFinite(value) && value>=0)
    && (player.bedSpawn===null || cell(player.bedSpawn))
    && object(player.inventory) && array(player.inventory.slots, stack) && player.inventory.slots.length===50
    && stack(player.inventory.cursor) && whole(player.inventory.selected) && player.inventory.selected<9
    && object(player.drops) && nonnegative(player.drops.time) && whole(player.drops.serial)
    && array(player.drops.piles, pile=>point(pile) && has(pile, velocity, Number.isFinite) && ITEMS.has(pile.item)
      && countText(pile.count) && object(pile.stackData)
      && array(pile.lots, lot=>object(lot) && countText(lot.count) && nonnegative(lot.expires) && nonnegative(lot.pickup)));
}

function validateSnapshot(snapshot) {
  if (!object(snapshot) || snapshot.format!==FORMAT) throw new Error('Choose a Templecraft world export.');
  if (![1,SAVE_VERSION].includes(snapshot.version) || !supportedGenerator(snapshot.generatorVersion)
    || snapshot.world?.version!==WORLD_VERSION
    || snapshot.world.generatorVersion!==undefined && snapshot.world.generatorVersion!==snapshot.generatorVersion) throw new Error('This world save version is unsupported.');
  if (typeof snapshot.name!=='string' || !snapshot.name.trim() || snapshot.name.length>64
    || !whole(snapshot.lastPlayed) || snapshot.lastPlayed>8.64e15 || !Object.hasOwn(GAME_MODES, snapshot.gameMode)
    || !has(snapshot.view, ['yaw','pitch'], Number.isFinite) || !validateWorld(snapshot.world)
    || !validatePlayer(snapshot.player)) throw new Error('This world save is damaged or incomplete.');
  return snapshot;
}

export function captureWorld(session, view = session.view ?? DEFAULT_WORLD_VIEW) {
  // VoxelWorld already asks the controller for its snapshot. Store the player
  // once, separately, so terrain loads before the player is restored.
  const { player, ...world } = session.world.save();
  return structuredClone({ format:FORMAT, version:SAVE_VERSION, generatorVersion:world.generatorVersion, name:session.name,
    gameMode:session.controller.gameMode, lastPlayed:Date.now(), view:{ yaw:view.yaw, pitch:view.pitch }, world, player });
}

export function trimLegacySavedMobs(snapshot) {
  const { mobs } = snapshot.world;
  const compact=compactMobSave(mobs,snapshot.player);
  if (snapshot.version===SAVE_VERSION && compact===mobs) return snapshot;
  return {...snapshot,version:SAVE_VERSION,world:{...snapshot.world,mobs:compact}};
}

export function restoreWorld(snapshot) {
  snapshot = trimLegacySavedMobs(validateSnapshot(snapshot));
  const world=new VoxelWorld();
  world.load({ ...snapshot.world, generatorVersion:snapshot.generatorVersion });
  const pendingDrops=world.pendingDrops.splice(0);
  const controller=new MovementController(world);
  controller.getAim=()=>snapshot.view;
  controller.loadPlayer({ ...snapshot.player, gameMode:snapshot.gameMode });
  // The saved cursor and inputs are real items. The crafting output is derived,
  // and the furnace slots belong to the world snapshot.
  if (controller.inventory.cursor) controller.inventory.close();
  for (const {stack,at} of pendingDrops) world.emitDrop(stack,at);
  return { name:snapshot.name, type:world.type, world, controller, view:snapshot.view };
}

export function parseWorldExport(text) {
  let data;
  try { data=JSON.parse(text); }
  catch { throw new Error('This world save is not valid JSON.'); }
  return trimLegacySavedMobs(validateSnapshot(data));
}

export function downloadWorld(document, snapshot) {
  const file=new Blob([JSON.stringify(trimLegacySavedMobs(snapshot))], { type:'application/json' });
  const url=URL.createObjectURL(file);
  const link=document.createElement('a');
  const safeName=snapshot.name.trim().replace(/[^\p{L}\p{N} _-]+/gu,'-');
  link.href=url;
  link.download='templecraft-'+safeName+'.world.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
