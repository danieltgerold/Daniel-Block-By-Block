import { exchangeBucket } from './bucket-use.js';
import { ITEMS } from './inventory.js';
export const EATING_TICKS = 32;
export class FoodUse {
  constructor(controller) {
    this.controller = controller;
    this.active = null;
    controller.inventory.subscribe(() => {
      if (!this.active || controller.inventory.holds(this.active)) return;
      this.cancel(false);
      controller.placementHeld = false;
      controller.placementPresses = 0;
    });
  }
  bite(id, food, finished) {
    const c = this.controller, aim = c.getAim?.() ?? {};
    const ray = c.interactionRay(c.player,aim.yaw,aim.pitch);
    const at = { x:ray.origin.x+ray.direction.x*.38*c.size,
      y:ray.origin.y+(ray.direction.y*.38-.10)*c.size,
      z:ray.origin.z+ray.direction.z*.38*c.size };
    if (!food.drink) c.particles?.foodCrumbs?.(ITEMS.get(id).texture,at,ray.direction,finished?16:5);
    if (finished || !food.drink) this.onBite?.(food.drink?'gulp':finished?'finish':'bite');
  }
  start(use) {
    const c = this.controller, food = use.item.food;
    if (this.active || c.vitals.dead || !food || !food.drink && (c.gameMode !== 'survival' || c.vitals.hunger >= 20)) return false;
    this.active = { ...use, id: use.stack.id, age: 0 };
    c.player.animation.eatHand = use.hand;
    c.player.animation.drinking = Boolean(food.drink);
    c.player.animation.eatRecovery = 0;
    c.player.animation.eating = true; c.player.animation.eatAge = 0; return true;
  }
  cancel(recover = true) {
    const animation = this.controller.player.animation;
    if (this.active) { animation.eatRecovery = recover ? 4 : 0; animation.recoveryAge = animation.eatAge; }
    this.active = null;
    animation.eating = false;
    animation.eatAge = 0;
  }
  tick(held) {
    const c = this.controller, use = this.active;
    if (!use) return false;
    const food = use.item.food;
    if (!held || c.miningHeld || c.vitals.dead || !food.drink && (c.gameMode !== 'survival' || c.vitals.hunger >= 20)
      || !c.inventory.holds(use)) { this.cancel(); return false; }
    c.player.animation.eatAge = ++use.age;
    if (use.age < EATING_TICKS) {
      if (!food.drink && use.age >= 8 && use.age % 4 === 0) this.bite(use.id,food,false);
      return false;
    }
    if (!food.drink && !c.vitals.eat(food)) { this.cancel(); return false; }
    this.bite(use.id, food, true);
    this.cancel();
    if (food.drink) {
      c.vitals.hungerTicks = c.vitals.poisonTicks = 0;
      exchangeBucket(c, use.slot, 'bucket', true);
    } else {
      const chance = food.hungerChance ?? (use.id === 'rotten.flesh' ? .8 : 0);
      if (chance && (c.world?.random ?? Math.random)() < chance) c.vitals.hungerTicks = 600;
      if (food.poisonTicks) c.vitals.poisonTicks = Math.max(c.vitals.poisonTicks, food.poisonTicks);
      c.inventory.consumeSlot(use.slot);
    }
    return true;
  }
}
