import { canEscapeWater } from './water-edge.js';

export function livingFluid(world, mob) {
  const { min, max } = mob.bounds;
  return world.fluids.sample(min, max);
}

export function applyLivingKnockback(mob, attacker, attackDirection) {
  if (!attacker) return;
  let x = mob.x - attacker.x, z = mob.z - attacker.z;
  if (Math.hypot(x, z) < 1e-8) {
    const yaw = attacker.animation?.aimYaw ?? mob.yaw;
    x = attackDirection?.x ?? -Math.sin(yaw);
    z = attackDirection?.z ?? -Math.cos(yaw);
    if (Math.hypot(x, z) < 1e-8) { x = -Math.sin(yaw); z = -Math.cos(yaw); }
  }
  const distance = Math.hypot(x, z);
  const power = .4 * (1 - (mob.knockbackResistance ?? mob.definition?.knockbackResistance ?? 0));
  if (power <= 0) return;
  mob.vx = mob.vx * .5 + x / distance * power;
  mob.vz = mob.vz * .5 + z / distance * power;
  if (mob.grounded) mob.vy = Math.min(.4, mob.vy * .5 + power);
  mob.launched = true;
}

// The impulse is velocity for this tick. Collision clips it before drag and
// gravity prepare the next tick, so a hit on flat ground gets its full lift.
export function moveLivingMob(world, mob, { medium = livingFluid(world, mob), stepHeight = 0 } = {}) {
  const half = mob.width / 2, height = mob.height, previousY = mob.y;
  const { min, max } = mob.bounds;
  const lava = world.lava?.sample(min, max).inWater;
  const x = mob.vx + medium.x * .02, z = mob.vz + medium.z * .02;
  const y = medium.inWater ? Math.min(.3, mob.vy * .8 + .05) : mob.vy < 0 && !mob.grounded ? mob.vy * (mob.definition.fallDrag ?? 1) : mob.vy;
  const movingInAir = !mob.grounded || y > 0;
  const motion = world.movePlayer(mob, { x, y, z }, half, height, stepHeight);
  Object.assign(mob, { x: motion.x, y: motion.y, z: motion.z, grounded: motion.grounded });
  const drag = lava ? .5 : medium.inWater ? .8 : movingInAir || !mob.grounded ? .91 : mob.alive ? 1 : .6;
  mob.vx = motion.blocked.x ? 0 : mob.vx * drag;
  mob.vz = motion.blocked.z ? 0 : mob.vz * drag;
  const vertical = motion.blocked.y ? 0 : y;
  mob.vy = medium.inWater ? vertical : mob.grounded ? 0 : lava ? vertical * .5 - .02 : (vertical - .08) * .98;
  if (medium.inWater && (motion.blocked.x || motion.blocked.z) &&
    canEscapeWater(world, mob, previousY, { x, z }, half, height)) mob.vy = .3;
  if (mob.grounded && !medium.inWater && mob.vy <= 0) mob.launched = false;
  return motion;
}
