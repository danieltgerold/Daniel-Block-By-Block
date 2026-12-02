import { sturdyFace, torchSupported } from './fire-system.js';
import { groundPlantSupported, SAPLINGS } from './tree-growth.js';
import { FACES } from './world-light.js';
import { BLOCK_TYPES } from './block-types.js';
import { facingFromYaw, oppositeFacing, DIRECTIONS, fullCube, stairShapeAt } from './block-shapes.js';
import { caneSupported, cactusSupported, snowSupported } from './wildlands-blocks.js';
import { woodenSignSupported } from './wood-signs.js';
import { dryGrassSoil, ladderSupported, placeTallGrass } from './plant-and-ladder.js';
export function placeBlock(world, id, hit, yaw, players = []) {
  const definition = BLOCK_TYPES.get(id); if (!definition || !hit || !Math.hypot(hit.normal.x, hit.normal.y, hit.normal.z)) return false;
  const target = world.blockAt(hit.x, hit.y, hit.z), shape = definition.collisionShape;
  let x = hit.x + hit.normal.x, y = hit.y + hit.normal.y, z = hit.z + hit.normal.z, state = { ...definition.defaultState };
  if (definition.tags.includes('wood.logs')) state.axis = hit.normal.x ? 'x' : hit.normal.z ? 'z' : 'y';
  if (id === 'furnace' || id === 'chest') state.facing = oppositeFacing(facingFromYaw(yaw));
  if (definition.facingTexture || shape === 'fence.gate') state.facing = facingFromYaw(yaw);
  if (shape === 'snow' && target?.id === id && target.state.layers < 8 && hit.normal.y > 0) {
    ({x,y,z} = target);
  }
  if (shape === 'vine' || shape === 'ladder') {
    if (hit.normal.y) return false;
    state.facing = hit.normal.x ? hit.normal.x > 0 ? 'east' : 'west' : hit.normal.z > 0 ? 'south' : 'north';
  }
  if (shape === 'trapdoor') {
    const { x: dx, y: dy, z: dz } = hit.normal;
    state.facing = dy ? oppositeFacing(facingFromYaw(yaw))
      : dx ? (dx > 0 ? 'east' : 'west') : (dz > 0 ? 'south' : 'north');
    state.half = dy < 0 || !dy && (hit.point?.y ?? hit.y) - hit.y > .5 ? 'top' : 'bottom';
  }
  if (shape === 'stairs') {
    state.facing = facingFromYaw(yaw);
    state.half = hit.normal.y < 0 || !hit.normal.y && (hit.point?.y ?? hit.y) - hit.y > .5 ? 'top' : 'bottom';
    state.shape = stairShapeAt({ x, y, z, id, definition, state }, world);
  }
  if (shape === 'slab') {
    const mergeTarget = target?.id === id && target.state.type !== 'double'
      && (target.state.type === 'top' ? hit.normal.y < 0 : hit.normal.y > 0);
    if (mergeTarget) { x = hit.x; y = hit.y; z = hit.z; state.type = 'double'; }
    else {
      state.type = hit.normal.y < 0 || !hit.normal.y && (hit.point?.y ?? hit.y) - hit.y > .5 ? 'top' : 'bottom';
      const at = world.blockAt(x, y, z);
      if (at?.id === id && at.state.type !== 'double' && at.state.type !== state.type) state.type = 'double';
    }
  }
  if (![x, y, z].every(Number.isSafeInteger)) return false;
  const existing = world.blockAt(x, y, z);
  const snowMerge = shape === 'snow' && existing?.id === id && existing.state.layers < 8;
  if (snowMerge) state.layers = existing.state.layers+1;
  if (id === 'tall.grass') return placeTallGrass(world,x,y,z) ? {x,y,z} : false;
  const combine = snowMerge || shape === 'slab' && state.type === 'double' && existing?.id === id && existing.state.type !== 'double';
  if (existing && !combine && !world.isReplaceable(x, y, z)) return false;
  const block = { x, y, z, id, definition, state };
  if (shape==='sign' || shape==='hanging.sign') {
    if (shape==='sign' && hit.normal.y<0 || shape==='hanging.sign' && hit.normal.y>0) return false;
    state.mount = hit.normal.y ? shape==='sign'?'standing':'ceiling' : 'wall';
    state.facing = hit.normal.y ? oppositeFacing(facingFromYaw(yaw))
      : hit.normal.x ? hit.normal.x>0?'east':'west' : hit.normal.z>0?'south':'north';
    if (!woodenSignSupported(world,block)) return false;
  }
  if (id === 'cactus' && !cactusSupported(world,block) || id === 'sugar.cane' && !caneSupported(world,block)
    || shape === 'snow' && !snowSupported(world,block)
    || shape === 'ladder' && !ladderSupported(world,block)
    || shape === 'carpet' && !sturdyFace(world,x,y-1,z,0,1,0)
    || definition.tags.includes('small.flowers') && !groundPlantSupported(world,block)) return false;
  if (shape === 'bed') {
    state.facing = facingFromYaw(yaw);
    const [dx,,dz] = DIRECTIONS[state.facing], head = { ...block, x:x+dx, z:z+dz, state:{...state,part:'head'} };
    if (![head.x, head.z].every(Number.isSafeInteger) || !world.isReplaceable(head.x,y,head.z)) return false;
    for (const part of [block,head]) {
      if (!sturdyFace(world,part.x,y-1,part.z,0,1,0) || !world.canFitBlock(part,players)) return false;
    }
    world.changingBeds = true;
    try { world.batchEdits(() => { world.setBlock(x,y,z,id,state); world.setBlock(head.x,y,head.z,id,head.state); }); }
    finally { world.changingBeds = false; }
    return { x,y,z };
  }
  if (shape === 'door') {
    if (!Number.isSafeInteger(y + 1) || !world.topSupport(x, y - 1, z) || !world.isReplaceable(x, y + 1, z)) return false;
    state.facing = facingFromYaw(yaw);
    const [fx, , fz] = DIRECTIONS[state.facing], right = [-fz, fx];
    const leftDoor = world.blockAt(x - right[0], y, z - right[1]), rightDoor = world.blockAt(x + right[0], y, z + right[1]);
    const score = sign => [0, 1].reduce((n, dy) => n + Number(fullCube(world.blockAt(x + right[0] * sign, y + dy, z + right[1] * sign))), 0);
    state.hinge = leftDoor?.definition.collisionShape === 'door' && leftDoor.state.facing === state.facing ? 'right'
      : rightDoor?.definition.collisionShape === 'door' && rightDoor.state.facing === state.facing ? 'left'
      : score(-1) > score(1) ? 'left' : score(1) > score(-1) ? 'right'
        : ((hit.point?.x ?? x + .5) - x - .5) * right[0] + ((hit.point?.z ?? z + .5) - z - .5) * right[1] > 0 ? 'right' : 'left';
    if (!world.canFitBlock(block, players) || !world.canFitBlock({ ...block, y: y + 1, state: { ...state, half: 'upper' } }, players)) return false;
    const guard = world.changingDoors; world.changingDoors = true;
    world.setBlock(x, y, z, id, state); world.setBlock(x, y + 1, z, id, { ...state, half: 'upper' }); world.changingDoors = guard;
    return { x, y, z };
  }
  if (shape === 'torch') {
    state.face = FACES.findIndex(([dx, dy, dz]) => dx === hit.normal.x && dy === hit.normal.y && dz === hit.normal.z);
    if (state.face < 0 || state.face === 3 || !torchSupported(world, block)) return false;
  }
  if (SAPLINGS[id] && (!groundPlantSupported(world, block) || world.hasBlock(x, y + 1, z))) return false;
  if (id === 'short.grass' && !dryGrassSoil(world,block)) return false;
  if (!world.canFitBlock(block, players)) return false;
  return world.setBlock(x, y, z, id, state) ? { x, y, z } : false;
}
