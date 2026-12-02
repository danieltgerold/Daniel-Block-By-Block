import { playerBounds } from './voxel-world.js';
import { angleDifference } from './player-animation.js';
import { clearShortcut, PIG, planPath, steerRoute } from './pig.js';
import { guardMobTravel, hazardCost, mobInHazard } from './mob-navigation.js';
import { moveLivingMob } from './living-movement.js';
import { ignite } from './living-effects.js';
import { nightSkyLoss } from './world-light.js';
import { ITEMS } from './inventory.js';
import { remainingDurability } from './stack-data.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const daytime = phase => phase < 13000 || phase >= 23000;
function sees(world, mob, player) {
  const origin = { x: mob.x, y: mob.y + mob.height * .9, z: mob.z };
  const x = player.x - origin.x, y = player.y + (player.eyeOffset ?? 1.62) - origin.y, z = player.z - origin.z;
  const length = Math.hypot(x, y, z);
  return !length || !world.raycastRaw(origin, { x: x / length, y: y / length, z: z / length }, length, { solidOnly: true });
}
function withinAttack(mob, player) {
  const { min, max } = mob.bounds, b = playerBounds(player);
  return ['x', 'y', 'z'].every(axis => {
    const pad = axis === 'y' ? 0 : .83;
    return min[axis] - pad < b.max[axis] && max[axis] + pad > b.min[axis];
  });
}
export function zombieSpawnLight(world, x, y, z, random = world.random) {
  if (!world.light.readyAt(x, z)) return false;
  const [sky, block] = world.light.levels(x, y, z);
  return block === 0 && sky <= Math.floor(random() * 32)
    && Math.max(0, sky - nightSkyLoss(world.clock.phase)) <= Math.floor(random() * 8);
}
export function sunlightExposed(world,at,eyeHeight = at.definition?.eyeHeight ?? 1.62) {
  const phase = world.clock.phase;
  return daytime(phase) && (15-nightSkyLoss(phase))/15>.5
    && world.light.exposed(Math.floor(at.x),Math.floor(at.y+eyeHeight),Math.floor(at.z));
}
export function sunlightBurn(world,mob) {
  if (!sunlightExposed(world,mob)) return;
  const {min,max}=mob.bounds, b=(15-nightSkyLoss(world.clock.phase))/15;
  if (world.fluids.intersects(min,max) || world.random()*30>=(b-.4)*2) return;
  const helmet = mob.gear?.slots[36];
  if (helmet) {
    if (world.random()<.5) {
      helmet.damage=(helmet.damage??0)+1;
      if (!remainingDurability(ITEMS.get(helmet.id),helmet)) mob.gear.slots[36]=null;
    }
    return;
  }
  if (mob.helmet) {
    if (world.random()<.5) mob.helmet--;
    return;
  }
  ignite(mob,8);
}
export const ZOMBIE = Object.freeze({
  id: 'zombie', width: .6, height: 1.8, health: 20, armor: 2, suffocates: true,
  visibility: { bounds: { radius: 1.5, offset: { y: .9 } } },
  tickState(mob, { world }) {
    if (mob.attackTicks > 0) mob.attackTicks--;
    if (mob.attackPose > 0) mob.attackPose--;
    sunlightBurn(world,mob);
  },
  tick(mob, system) {
    const { world, tickCount } = system, local = world.getPlayerTarget?.(mob);
    const player = mob.rangedAttacker?.alive && distance(mob,mob.rangedAttacker)<=35 ? mob.rangedAttacker : local;
    if (mob.chaseTarget !== player) { mob.lastSight=-Infinity; mob.chaseTarget=player; mob.pursuing=false; }
    if (mobInHazard(world,mob)) {
      mob.pursuing = false;
      PIG.tick(mob,system);
      return;
    }
    const eligible = player && distance(mob, player) <= 35;
    if (!eligible) mob.lastSight = -Infinity;
    if (eligible && (mob.pursuing || (tickCount + mob.id) % 6 === 0) && sees(world, mob, player)) mob.lastSight = tickCount;
    const pursuing = eligible && tickCount - (mob.lastSight ?? -Infinity) <= 100;
    if (!pursuing) {
      mob.pursuing = false;
      PIG.tick(mob, system);
      return;
    }
    if (!mob.pursuing) { mob.path.length = 0; mob.chaseAt = 0; }
    mob.pursuing = true;
    const dx = player.x - mob.x, dz = player.z - mob.z;
    const aim = Math.atan2(-dx, -dz);
    mob.yaw += angleDifference(mob.yaw, aim) * .28;
    mob.headPitch += (Math.atan2(player.y - mob.y, Math.hypot(dx, dz)) - mob.headPitch) * .25;
    const canAttack = withinAttack(mob, player) && sees(world, mob, player)
      && hazardCost(world,mob,player,mob.width/2,mob.height) < Infinity;
    if (canAttack && !mob.attackTicks) {
      mob.attackTicks = 20;
      mob.attackPose = 8;
      world.onSound?.('mob.attack',mob,'zombie');
      const damage = 3 + ((ITEMS.get(mob.gear?.mainHand?.id)?.attack.damage ?? 1) - 1);
      if (player === local) world.hitPlayer?.(damage,'melee',mob,undefined,player);
      else system.takeDamage(player,damage,mob);
    }
    if (mob.grounded && !mob.launched) {
      if (tickCount >= (mob.chaseAt ?? 0) && system.requestPath()) {
        const length = Math.hypot(dx, dz), fraction = length ? Math.min(1, 8 / length) : 0;
        const goal = { x: mob.x + dx * fraction, y: player.y, z: mob.z + dz * fraction };
        mob.path = clearShortcut(world, mob, goal) ? [goal] : planPath(mob, world, { score: at => -distance(at, player) });
        mob.routeStart = { x: mob.x, z: mob.z };
        mob.lookAheadAt = tickCount;
        mob.chaseAt = tickCount + 18 + mob.id % 7;
      }
      const to = canAttack ? null : steerRoute(mob, world, tickCount);
      const x = to ? to.x - mob.x : 0, z = to ? to.z - mob.z : 0, length = Math.hypot(x, z);
      const ratio = length ? Math.min(.15 / length, .7) : 0;
      mob.vx += (x * ratio - mob.vx) * .5;
      mob.vz += (z * ratio - mob.vz) * .5;
    }
    guardMobTravel(world,mob,tickCount);
    const moved = moveLivingMob(world, mob, { stepHeight: .6 });
    if (moved.blocked.x || moved.blocked.z) mob.chaseAt = Math.min(mob.chaseAt ?? tickCount + 4, tickCount + 4);
    if (mob.y < -64) { mob.health = 0; mob.deathTicks = 20; }
  },
  onDeath(mob, { world, tickCount }) {
    const at = { x: mob.x, y: mob.y + .25, z: mob.z };
    const count = Math.floor(world.random() * 3);
    if (count) world.emitDrop({ id: 'rotten.flesh', count }, at);
    if (tickCount - (mob.lastPlayerHit ?? -Infinity) <= 100 && world.random() < .025) {
      const id = ['carrot', 'potato', 'iron.ingot'][Math.floor(world.random() * 3)];
      world.emitDrop({ id, count: 1 }, at);
    }
  },
});
