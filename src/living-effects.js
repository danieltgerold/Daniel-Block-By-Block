export const FIRE_SECONDS = 8;
import { touchesCactus } from './wildlands-blocks.js';
export const LAVA_SECONDS = 15;

export function ignite(entity, seconds) {
  const duration = seconds * 20;
  if (!(entity.burnTicks > 0)) entity.burnPulse = 20;
  entity.burnTicks = Math.max(entity.burnTicks ?? 0, duration);
}
export function showsFlames(world, entity, { min, max }) {
  if (world.lava?.intersects(min,max)) return true;
  return entity.burnTicks > 0 && !world.fluids.intersects(min,max);
}

export function tickHazards(world, entity, bounds, damage, { immune = false } = {}) {
  const { min, max } = bounds;
  if (!immune && world.cactusCount && touchesCactus(world,bounds)) damage(1,'cactus');
  const water = world.fluids.intersects(min, max);
  const lava = world.lava.intersects(min, max);
  if (water) {
    if (entity.burnTicks > 0) world.onSound?.('water.extinguish',entity);
    entity.burnTicks = 0; entity.burnPulse = 0;
  }
  else if (lava) {
    ignite(entity, LAVA_SECONDS);
    if (!immune) damage(4, 'lava');
  }
  else if (!immune && world.fire.pending.size && world.fire.touches(min, max)) { ignite(entity, FIRE_SECONDS); damage(1, 'fire'); }

  if (entity.burnTicks > 0) {
    if (entity.burnTicks % 8 === 0) {
      world.onWorldEffect?.('flame', { x: entity.x, y: (min.y + max.y) / 2, z: entity.z });
    }
    entity.burnTicks--;
    if (--entity.burnPulse <= 0) {
      entity.burnPulse = 20;
      if (!immune) damage(1, 'burn');
    }
  }
  return lava;
}
