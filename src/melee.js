import { DEFAULT_ATTACK, ITEMS } from './inventory.js';
import { damageMainTool } from './tool-use.js';
import { rayBox } from './voxel-world.js';

export class Melee {
  constructor(controller) {
    this.controller = controller;
    this.itemId = controller.inventory.mainHand?.id;
    this.lastAttack = -Infinity;
    controller.inventory.subscribe(() => this.syncItem());
  }
  syncItem() {
    const id = this.controller.inventory.mainHand?.id;
    if (id === this.itemId) return;
    this.itemId = id;
    this.lastAttack = this.controller.totalSteps;
  }
  startCharged() {
    this.itemId = this.controller.inventory.mainHand?.id;
    this.lastAttack = -Infinity;
  }
  target(yaw, pitch, { reach, vehicles = true } = {}) {
    const { world, player, gameMode, size } = this.controller;
    if (!world?.mobs) return null;
    const { origin, direction } = this.controller.interactionRay(player, yaw, pitch);
    reach ??= this.controller.customReach ? this.controller.effective.reach : (gameMode === 'creative' ? 5 : 3) * size;
    if (reach <= 0) return null;
    const mob = world.mobs.target(origin, direction, reach);
    if (!vehicles || !world.boats?.entities.size) return mob;
    const limit = mob ? rayBox(origin, direction, mob.bounds.min, mob.bounds.max, reach).distance : reach;
    const obstruction = world.raycastRaw(origin, direction, limit, { solidOnly:true });
    return world.boats.target(origin, direction, limit, player.riding, obstruction)?.boat ?? mob;
  }
  // Called at the input edge, never from the held-mining tick. Position,
  // sprint and fall distance are the latest completed simulation state.
  press(yaw, pitch) {
    const controller = this.controller, { player, world, totalSteps } = controller;
    if (controller.vitals.dead) return false;
    this.syncItem();
    const target = this.target(yaw, pitch);
    const item = ITEMS.get(this.itemId), attack = item?.attack ?? DEFAULT_ATTACK;
    if (!target) {
      if (!controller.targetBlock(player, yaw, pitch)) {
        if (totalSteps - this.lastAttack >= 10) world?.onSound?.(item?.attack ? 'weapon.swish' : 'attack.miss');
        this.lastAttack = totalSteps;
      }
      return false;
    }
    const charge = Math.min(1, Math.max(0, (totalSteps - this.lastAttack + .5) / (20 / attack.speed)));
    this.lastAttack = totalSteps;
    controller.setMining(false);
    controller.requestSwing();
    if (world.boats?.entities.has(target)) {
      const damage = attack.damage * (.2 + .8 * charge * charge);
      world.boats.hit(target, damage, controller.gameMode === 'creative');
      this.onImpact?.({ target, damage, critical:false });
      return true;
    }
    const critical = charge > .9 && !player.grounded && player.fallDistance > 0
      && !player.inWater && !player.flying && !player.sprinting && !player.blind && !player.climbing && !player.riding;
    const requested = attack.damage * (.2 + .8 * charge * charge) * (critical ? 1.5 : 1);
    const { direction } = controller.interactionRay(player, yaw, pitch);
    const damage = world.mobs.takeDamage(target, requested, player, direction);
    if (damage > 0) {
      damageMainTool(controller, attack.wear ?? 0);
      if (critical) controller.particles?.criticalHit?.(target);
      this.onImpact?.({ target, damage, critical, weak:charge < .9, weapon:Boolean(item?.attack) });
    }
    return true;
  }
}
