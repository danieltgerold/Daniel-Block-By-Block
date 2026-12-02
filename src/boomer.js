import { angleDifference } from './player-animation.js';
import { clearShortcut, planPath, steerRoute, tickGroundMob } from './pig.js';
import { guardMobTravel, mobInHazard } from './mob-navigation.js';
import { moveLivingMob } from './living-movement.js';
import { damageSlot } from './tool-use.js';

const chaseSpeed = .15;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function aimsAt(world, mob, player) {
  const origin = { x: mob.x, y: mob.y + mob.definition.eyeHeight, z: mob.z };
  const direction = { x: player.x - origin.x, y: player.y + (player.eyeOffset ?? 1.62) - origin.y, z: player.z - origin.z };
  const length = Math.hypot(direction.x, direction.y, direction.z);
  return !length || !world.raycastRaw(origin, direction, length, { solidOnly: true, collisionShapes: true });
}

function pursue(mob, player, system) {
  const { world, tickCount } = system;
  if (mob.grounded && !mob.launched) {
    if (tickCount >= (mob.chaseAt ?? 0) && system.requestPath()) {
      const dx = player.x - mob.x, dz = player.z - mob.z, length = Math.hypot(dx, dz);
      const fraction = length ? Math.min(1, 8 / length) : 0;
      const goal = { x: mob.x + dx * fraction, y: player.y, z: mob.z + dz * fraction };
      mob.path = clearShortcut(world, mob, goal) ? [goal] : planPath(mob, world, { score: at => -distance(at, player) });
      mob.routeStart = { x: mob.x, z: mob.z };
      mob.lookAheadAt = tickCount;
      mob.chaseAt = tickCount + 18 + mob.id % 7;
    }
    const next = steerRoute(mob, world, tickCount);
    const dx = next ? next.x - mob.x : 0, dz = next ? next.z - mob.z : 0;
    const length = Math.hypot(dx, dz), ratio = length ? Math.min(chaseSpeed / length, .7) : 0;
    mob.vx += (dx * ratio - mob.vx) * .5;
    mob.vz += (dz * ratio - mob.vz) * .5;
  }
  guardMobTravel(world, mob, tickCount);
  const move = moveLivingMob(world, mob, { stepHeight: .6 });
  const { x, z } = move.moved;
  if (Math.hypot(x, z) > .015) mob.yaw += angleDifference(mob.yaw, Math.atan2(-x, -z)) * .28;
  if (move.blocked.x || move.blocked.z) mob.chaseAt = Math.min(mob.chaseAt ?? tickCount + 4, tickCount + 4);
}

function track(mob, player) {
  const dx = player.x - mob.x, dz = player.z - mob.z;
  const dy = player.y + (player.eyeOffset ?? 1.62) - mob.y - mob.definition.eyeHeight;
  const yaw = angleDifference(mob.yaw, Math.atan2(-dx, -dz));
  mob.headYaw += (Math.max(-1.05, Math.min(1.05, yaw)) - mob.headYaw) * .25;
  mob.headPitch += (Math.atan2(dy, Math.hypot(dx, dz)) - mob.headPitch) * .25;
}

function advanceFuse(mob, world) {
  if (!mob.fuse) world.onFuse?.(mob,'boomer');
  if (!mob.swelling) { mob.path.length = 0; mob.pursuing = false; }
  mob.swelling = true;
  if (++mob.fuse < 30) return false;
  mob.health = 0;
  mob.deathTicks = 20;
  world.explosions.blast({ x: mob.x, y: mob.y, z: mob.z }, 3, { owner: mob, source: mob, terrain: world.mobGriefing });
  return true;
}

function coolFuse(mob) {
  mob.swelling = false;
  mob.fuse = Math.max(0, mob.fuse - 1);
}

export const BOOMER = Object.freeze({
  id: 'boomer', name: 'Boomer', width: .60, height: 1.70, eyeHeight: 1.445, health: 20, armor: 0, suffocates: true,
  visibility: { bounds: { radius: 1.6, offset: { y: .9 } } },
  wander: { speed: chaseSpeed * .8 },
  tickState(mob, system) {
    const eye = { x: mob.x, y: mob.y + mob.definition.eyeHeight, z: mob.z };
    if (!system.world.fluids.submerged(eye)) { mob.air = 300; return; }
    mob.air = (mob.air ?? 300) - 1;
    if (mob.air <= -20) { mob.air = 0; system.takeDamage(mob, 2, null, null, 'drowning'); }
  },
  tickObstructed(mob, { world }) {
    if (mob.forcedFuse) advanceFuse(mob, world);
    else coolFuse(mob);
  },
  tick(mob, system) {
    const { world, tickCount } = system, player = world.getPlayerTarget?.(mob);
    const separation = player ? distance(mob, player) : Infinity;
    const visible = separation <= 16 && aimsAt(world, mob, player);
    if (visible) mob.lastSeen = { x: player.x, y: player.y, z: player.z, tick: tickCount };
    const swelling = mob.forcedFuse || visible && (mob.swelling ? separation <= 7 : separation < 3);
    if (swelling) {
      if (advanceFuse(mob, world)) return;
      if (mob.grounded && !mob.launched) { mob.vx *= .5; mob.vz *= .5; }
      moveLivingMob(world, mob);
      if (visible) track(mob, player);
    } else {
      coolFuse(mob);
      const remembered = separation <= 16 && tickCount - mob.lastSeen?.tick <= 60;
      const target = visible ? player : remembered ? mob.lastSeen : null;
      if (target && !mobInHazard(world, mob)) {
        if (!mob.pursuing) { mob.path.length = 0; mob.chaseAt = 0; }
        mob.pursuing = true;
        pursue(mob, target, system);
        track(mob, target);
      } else {
        if (mob.pursuing) { mob.path.length = 0; mob.goal = null; }
        mob.pursuing = false;
        tickGroundMob(mob, system);
      }
    }
    if (mob.y < -64) { mob.health = 0; mob.deathTicks = 20; }
  },
  interact(mob, controller, id, slot) {
    if (id !== 'flint.and.steel' || !mob.alive || mob.forcedFuse) return false;
    mob.forcedFuse = true;
    damageSlot(controller, slot);
    return true;
  },
  onDeath(mob, { world }) {
    mob.fuse = 0;
    mob.swelling = mob.forcedFuse = false;
    const count = Math.floor(world.random() * 3);
    if (count) world.emitDrop({ id: 'gunpowder', count }, { x: mob.x, y: mob.y + .25, z: mob.z });
  },
});
