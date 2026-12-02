import { rayBox } from './voxel-world.js';
import { waterHeight } from './fluid-surface.js';

const hasHazards = world => world.fire.pending.size || world.lava.cells.size;
const axes = ['x', 'y', 'z'];
const EPSILON = 1e-7;
const DANGER_MARGIN = .8;

// Sweep the feet point against hazard cells inflated by the mob's real
// footprint and height. Broad-phase bounds alone reject clear diagonal paths.
export function hazardCost(world, from, to, half, height, { danger = false, escaping = false } = {}) {
  if (!hasHazards(world)) return 0;
  const motion = Object.fromEntries(axes.map(axis => [axis, to[axis] - from[axis]]));
  const margin = danger ? DANGER_MARGIN : 0, verticalMargin = danger ? .23 : 0;
  const x0 = Math.floor(Math.min(from.x, to.x) - half - margin);
  const x1 = Math.ceil(Math.max(from.x, to.x) + half + margin);
  const y0 = Math.floor(Math.min(from.y, to.y) - verticalMargin);
  const y1 = Math.ceil(Math.max(from.y, to.y) + height + verticalMargin);
  const z0 = Math.floor(Math.min(from.z, to.z) - half - margin);
  const z1 = Math.ceil(Math.max(from.z, to.z) + half + margin);
  const hits = (x, y, z, top, expand, dy) => {
    const horizontal = half + expand - EPSILON;
    return rayBox(from, motion, { x: x-horizontal, y: y-height-dy+EPSILON, z: z-horizontal },
      { x: x+1+horizontal, y: top+dy-EPSILON, z: z+1+horizontal }, 1);
  };
  let cost = 0;
  for (let x=x0;x<x1;x++) for (let y=y0;y<y1;y++) for (let z=z0;z<z1;z++) {
    const position = x + ',' + y + ',' + z;
    const lava = world.lava.cells.has(position);
    if (!lava && !world.fire.pending.has(position)) continue;
    const top = y + (lava ? waterHeight(world.blockAt(x,y,z)) : 1);
    if (hits(x,y,z,top,0,0)) {
      if (!escaping) return Infinity;
      cost = 2;
    } else if (cost < .65 && danger && hits(x,y,z,top,margin,verticalMargin)) cost = .65;
  }
  return cost;
}
export const mobInHazard = (world, mob) => hazardCost(world,mob,mob,mob.width/2,mob.height) === Infinity;

export function invalidateMobRoute(mob, tick) {
  mob.path.length = 0;
  mob.routeStart = null;
  mob.shore = null;
  mob.planAt = mob.chaseAt = tick + 1;
}

// Existing knockback, pushes and gravity remain physical. Clip autonomous
// horizontal drift as well as the selected waypoint from a safe position.
export function guardMobTravel(world, mob, tick) {
  if (!hasHazards(world) || !mob.alive || mob.launched || !(mob.vx || mob.vz) || mobInHazard(world,mob)) return;
  const next = { x: mob.x+mob.vx, y: mob.y, z: mob.z+mob.vz };
  const half = mob.width/2, height = mob.height;
  const acrossX = { x:next.x, y:mob.y, z:mob.z };
  if (hazardCost(world,mob,next,half,height) !== Infinity
    && hazardCost(world,mob,acrossX,half,height) !== Infinity
    && hazardCost(world,acrossX,next,half,height) !== Infinity) return;
  mob.vx = mob.vz = 0;
  invalidateMobRoute(mob,tick);
}
