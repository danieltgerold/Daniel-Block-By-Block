import { PIG } from './pig.js';
import { exchangeBucket } from './bucket-use.js';
import { damageSlot } from './tool-use.js';
import { ITEMS } from './inventory.js';
import { woolIdForColor } from './dye-colors.js';

const roll = (world, n) => Math.floor(world.random() * n);
function drop(mob, world, id, count) {
  if (count) world.emitDrop({ id, count }, { x: mob.x, y: mob.y + .25, z: mob.z });
}
export const COW = Object.freeze({
  ...PIG, id: 'cow', food: 'wheat', height: 1.4,
  visibility: { bounds: { radius: 1.5, offset: { y: .65 } } },
  interact(mob, controller, held, slot) {
    if (!mob.alive || mob.baby || held !== 'bucket') return false;
    exchangeBucket(controller, slot, 'milk.bucket', true);
    return true;
  },
  onDeath(mob, { world }) {
    if (mob.baby) return;
    drop(mob, world, 'leather', roll(world, 3));
    drop(mob, world, mob.burnTicks > 0 ? 'steak' : 'raw.beef', 1 + roll(world, 3));
  },
});
export const SHEEP_GRAZE_TICKS = 40;
export const SHEEP_GRAZE_TRANSITION = 4;
function grazeTarget(world, mob) {
  const x = Math.floor(mob.x), y = Math.floor(mob.y + 1e-6), z = Math.floor(mob.z);
  if (Math.abs(mob.y-y) > 1e-6) return null;
  if (world.blockIdAt(x,y,z) === 'short.grass') return { x,y,z,short:true };
  return world.blockIdAt(x,y-1,z) === 'grass.block' ? { x,y:y-1,z,short:false } : null;
}
export const SHEEP = Object.freeze({
  ...PIG, id: 'sheep', food: 'wheat', height: 1.3, health: 8,
  visibility: { bounds: { radius: 1.5, offset: { y: .65 } } },
  interact(mob, controller, held, slot) {
    if (!mob.alive || mob.sheared) return false;
    const dye = ITEMS.get(held)?.dyeColor;
    if (dye && mob.woolColor !== dye) {
      mob.woolColor = dye;
      if (controller.gameMode !== 'creative') controller.inventory.consumeSlot(slot);
      return true;
    }
    if (mob.baby || held !== 'shears') return false;
    mob.sheared = true;
    drop(mob, controller.world, woolIdForColor(mob.woolColor), 1 + roll(controller.world, 3));
    damageSlot(controller, slot);
    return true;
  },
  graze(mob, { world, tickCount }, goal) {
    if (goal !== 'wander' || !mob.grounded || mob.launched) {
      mob.grazeTicks = 0;
      return false;
    }
    if (mob.grazeTicks === 0) {
      if ((tickCount + mob.id) % 2 || !grazeTarget(world,mob) || roll(world, mob.baby ? 25 : 500) !== 0) return false;
      mob.grazeTicks = SHEEP_GRAZE_TICKS;
      return true;
    }
    if (--mob.grazeTicks === SHEEP_GRAZE_TRANSITION) {
      const food = grazeTarget(world,mob);
      if (food && world.setBlock(food.x,food.y,food.z,food.short ? false : 'dirt')) {
        mob.sheared = false;
        if (mob.baby) mob.growthTicks = Math.max(0, mob.growthTicks - 1200);
      }
    }
    return mob.grazeTicks > 0;
  },
  onDeath(mob, { world }) {
    if (mob.baby) return;
    if (!mob.sheared) drop(mob, world, woolIdForColor(mob.woolColor), 1);
    if (world.random() < .75) drop(mob, world, mob.burnTicks > 0 ? 'cooked.mutton' : 'raw.mutton', 1 + roll(world, 2));
  },
});
