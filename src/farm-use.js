import { CROPS } from './crop-data.js';
import { advanceSapling, SAPLINGS } from './tree-growth.js';
import { hasGrowingLight } from './world-light.js';
import { damageSlot } from './tool-use.js';
import { bonemealStem } from './wildlands-blocks.js';
import { facingFromYaw, oppositeFacing } from './block-shapes.js';
import { flowerAtRandom } from './flower-growth.js';
import { growCocoa, isJungleTimber, placeTallGrass } from './plant-and-ladder.js';

const pass = { handled: false, success: false }, fail = { handled: true, success: false };
export function useLivingItem(controller, yaw, pitch, { hand, slot, stack, item }) {
  const { inventory, world } = controller;
  if (!item?.useOnMob) return pass;
  const mob = controller.melee.target(yaw, pitch);
  if (!mob) return pass;
  if (!mob.definition) return pass;
  if ((mob.definition.foods ?? [mob.definition.food]).includes(stack.id)) {
    if (!mob.definition.feed(mob, world)) return fail;
    if (controller.gameMode !== 'creative') inventory.consumeSlot(slot);
    world.onSound?.('animal.feed',mob);
  } else {
    if (!mob.definition.interact?.(mob, controller, stack.id, slot)) return pass;
    if (stack.id === 'bucket') world.onSound?.('cow.milk',mob);
    if (stack.id === 'shears') world.onSound?.('animal.shear',mob);
    if (stack.id === 'flint.and.steel') world.onSound?.('fire.ignite',mob);
  }
  controller.requestSwing(hand);
  controller.lowerHand(hand);
  return { handled: true, success: true };
}
export function useFarmItem(controller, hit, { hand, slot, item }, yaw) {
  if (!hit || !item || !item.crop && !['light','fertilize','shear','plant.cocoa'].includes(item.use) && item.tool?.type !== 'axe') return pass;
  const { inventory, world } = controller;
  const { x, y, z, normal } = hit;
  const block = world.blockAt(x, y, z);
  const success = (consume = true) => {
    if (consume && controller.gameMode !== 'creative') inventory.consumeSlot(slot);
    controller.requestSwing(hand);
    if (consume) controller.lowerHand(hand);
    return { handled: true, success: true };
  };
  if (item.use === 'plant.cocoa') {
    if (!isJungleTimber(block?.id) || normal.y || !Math.hypot(normal.x,normal.z)) return fail;
    const nx = x+normal.x, nz = z+normal.z;
    if (world.hasBlock(nx,y,nz)) return fail;
    const facing = normal.x ? normal.x > 0 ? 'west' : 'east' : normal.z > 0 ? 'north' : 'south';
    return world.setBlock(nx,y,nz,'cocoa.pod',{facing}) ? success() : fail;
  }
  if (item.tool?.type === 'axe' && block?.definition.stripsTo) {
    if (!world.setBlock(x,y,z,block.definition.stripsTo,block.state)) return fail;
    damageSlot(controller,slot); return success(false);
  }
  if (item.use === 'shear' && block?.id === 'pumpkin') {
    const facing = normal.y ? oppositeFacing(facingFromYaw(yaw))
      : normal.x ? normal.x > 0 ? 'east' : 'west' : normal.z > 0 ? 'south' : 'north';
    if (!world.setBlock(x,y,z,'carved.pumpkin',{facing})) return fail;
    world.emitDrop({id:'pumpkin.seeds',count:4},{x:x+.5+normal.x*.55,y:y+.5,z:z+.5+normal.z*.55});
    damageSlot(controller,slot); return success(false);
  }
  if (item.use === 'light') {
    const lit = block?.id === 'tnt' ? world.explosions.prime(x, y, z, { owner: controller.player })
      : Math.hypot(normal.x, normal.y, normal.z) && world.fire.ignite(x + normal.x, y + normal.y, z + normal.z);
    if (!lit) return fail;
    damageSlot(controller, slot);
    return success(false);
  }
  const crop = item.crop;
  if (crop && block?.id === 'farmland' && normal.y > 0 && !world.hasBlock(x, y + 1, z)) {
    return world.setBlock(x, y + 1, z, crop) ? success() : fail;
  }
  if (item.use !== 'fertilize') return pass;
  if (block?.id === 'cocoa.pod') {
    if (!growCocoa(world,block)) return fail;
  } else if (block?.id === 'short.grass') {
    if (!placeTallGrass(world,x,y,z)) return fail;
  } else if (CROPS[block?.id]) {
    if (CROPS[block.id].stem) {
      if (!bonemealStem(world,block)) return fail;
      controller.particles?.burst('fertile', {x:x+.5,y:y+.2,z:z+.5},8);
      return success();
    }
    if (block.state.age >= 7 || !hasGrowingLight(world,x,y,z)) return fail;
    const age = Math.min(7, block.state.age + 2 + Math.floor(world.random() * 4));
    if (!world.setBlock(x, y, z, block.id, { age })) return fail;
  } else if (SAPLINGS[block?.id]) {
    if (world.random() < .45) advanceSapling(world, block);
  } else if (block?.id === 'grass.block' && !world.hasBlock(x, y + 1, z)) {
    world.batchEdits(() => {
      for (let n = 0; n < 16; n++) {
        const [ox, oz] = n === 0 ? [0, 0] : [world.random(), world.random()].map(r => Math.floor(r * 7) - 3);
        if (world.blockIdAt(x + ox, y, z + oz) === 'grass.block' && !world.hasBlock(x + ox, y + 1, z + oz)
          && hasGrowingLight(world, x + ox, y + 1, z + oz)) {
          const plant = n > 0 && world.random() < .25 ? flowerAtRandom(world.random) : 'short.grass';
          world.setBlock(x + ox, y + 1, z + oz, plant);
        }
      }
    });
  } else return pass;
  controller.particles?.burst('fertile', { x: x + .5, y: y + .2, z: z + .5 }, 8);
  return success();
}
