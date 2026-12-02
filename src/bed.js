import { DIRECTIONS } from './block-shapes.js';
import { sturdyFace } from './fire-system.js';

export function bedParts(world, block) {
  if (block?.definition.collisionShape !== 'bed') return null;
  const facing = block.state.facing, direction = DIRECTIONS[facing];
  if (!direction) return null;
  const [dx,,dz] = direction, sign = block.state.part === 'head' ? -1 : 1;
  const other = world.blockAt(block.x + dx*sign,block.y,block.z + dz*sign);
  if (other?.id !== block.id || other.state.facing !== facing || other.state.part === block.state.part) return null;
  const [foot, head] = sign < 0 ? [other, block] : [block, other];
  return [foot, head].every(part => sturdyFace(world,part.x,part.y-1,part.z,0,1,0)) ? { foot, head, facing } : null;
}

export function removeBed(world, block) {
  const direction = DIRECTIONS[block.state.facing];
  const [dx,,dz] = direction ?? [0,0,0], sign = block.state.part === 'head' ? -1 : 1;
  const other = world.blockAt(block.x+dx*sign,block.y,block.z+dz*sign);
  world.changingBeds = true;
  try {
    world.batchEdits(() => {
      world.setBlock(block.x,block.y,block.z,false);
      if (other?.id === block.id && other.state.facing === block.state.facing && other.state.part !== block.state.part) {
        world.setBlock(other.x,other.y,other.z,false);
      }
    });
  } finally { world.changingBeds = false; }
}

export function safeBedExit(world, anchor, player) {
  const parts = anchor && bedParts(world, world.blockAt(anchor.x, anchor.y, anchor.z));
  if (!parts || !clearBed(world, parts)) return null;
  const half = .3 * player.size, height = 1.8 * player.size;
  for (const part of [parts.foot, parts.head]) for (const [dx,,dz] of Object.values(DIRECTIONS)) {
    const x = part.x + dx + .5, y = part.y, z = part.z + dz + .5;
    const at = { x, y, z, size: player.size };
    if (world.intersectsPlayer(at) || !world.isSupported(at)) continue;
    if (world.fluids.sample({ x:x-half,y,z:z-half }, {x:x+half,y:y+height,z:z+half}).inWater
      || world.lava.sample({ x:x-half,y,z:z-half }, {x:x+half,y:y+height,z:z+half}).inWater) continue;
    return at;
  }
  return null;
}

function clearBed(world, { foot, head }) {
  return [foot,head].every(({x,y,z}) => !world.hasSolidInBox({x,y:y+.563,z}, {x:x+1,y:y+1.6,z:z+1})
    && !world.fluids.sample({x,y:y+.56,z},{x:x+1,y:y+1.5,z:z+1}).inWater
    && !world.lava.sample({x,y:y+.56,z},{x:x+1,y:y+1.5,z:z+1}).inWater);
}
export function trySleep(controller, block, reply = () => {}) {
  const { world, player } = controller, bed = bedParts(world, block);
  if (!bed) { reply('This bed is incomplete.'); return false; }
  const at = { x: bed.head.x, y: bed.head.y, z: bed.head.z };
  const changed = ['x','y','z'].some(axis => controller.bedSpawn?.[axis] !== at[axis]);
  controller.bedSpawn = at;
  if (changed) reply('Respawn point set.');
  if (world.clock.phase < 12542 || world.clock.phase >= 23460) { reply('It is too early to sleep.'); return false; }
  if (!clearBed(world, bed) || !safeBedExit(world, at, player)) { reply('This bed is obstructed.'); return false; }
  if (world.mobs.entities.some(mob => mob.alive && !mob.definition.passive
    && Math.abs(mob.x - at.x - .5) <= 8 && Math.abs(mob.z - at.z - .5) <= 8 && Math.abs(mob.y - at.y) <= 5)) {
    reply('You cannot sleep while monsters are nearby.');
    return false;
  }
  if (controller.sleeping) { reply('This bed is occupied.'); return false; }
  const elapsed = controller.accumulator;
  controller.teleport({ x:bed.foot.x+.5, y:bed.foot.y+.5625, z:bed.foot.z+.5 });
  controller.accumulator = elapsed;
  controller.sleeping = { ...at, facing: bed.facing, ticks: 0 };
  controller.clearHeldInputs();
  controller.onSleepChange?.(true);
  return true;
}
export function wakePlayer(controller) {
  if (!controller.sleeping) return false;
  const at = safeBedExit(controller.world, controller.sleeping, controller.player);
  controller.sleeping = null;
  if (!controller.vitals.dead) {
    const elapsed = controller.accumulator;
    controller.teleport(at ?? controller.world.findSpawn(controller.size));
    controller.accumulator = elapsed;
  }
  controller.onSleepChange?.(false);
  return true;
}
export function tickSleep(controller) {
  const bed = controller.sleeping;
  if (!bed) return;
  const parts = bedParts(controller.world, controller.world.blockAt(bed.x,bed.y,bed.z));
  if (!parts || !clearBed(controller.world, parts) || controller.vitals.dead) { wakePlayer(controller); return; }
  if (++bed.ticks >= 100) {
    if (controller.world.doDaylightCycle) controller.world.clock.set('sunrise');
    wakePlayer(controller);
  }
}
