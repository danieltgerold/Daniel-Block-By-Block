import { OFFHAND, STORAGE } from './inventory.js';
import { remainingDurability } from './stack-data.js';

export const DRAW_TICKS = 20;
export const bowTexture = ticks => ticks < 0 ? 'bow' : ticks < 13 ? 'bow.pull.0' : ticks < 18 ? 'bow.pull.1' : 'bow.pull.2';
export function bowPower(ticks) {
  const t = Math.min(1,ticks/DRAW_TICKS);
  return Math.min(1,(t*t+2*t)/3);
}

export class BowUse {
  constructor(controller) {
    this.controller = controller;
    this.active = null;
    controller.inventory.subscribe(() => {
      if (this.active && !this.valid()) {
        this.cancel();
        controller.placementHeld = false;
        controller.placementPresses = 0;
      }
    });
  }
  ammo() {
    const { inventory } = this.controller;
    return [OFFHAND,...STORAGE].find(slot => inventory.slots[slot]?.id === 'arrow' && inventory.slots[slot].count > 0);
  }
  valid() {
    const { controller:c, active } = this;
    return active && !c.vitals.dead && !c.miningHeld && c.inventory.holds(active)
      && remainingDurability(active.item, active.stack) > 0;
  }
  start(use) {
    const c = this.controller;
    if (this.active || c.vitals.dead || c.miningHeld
      || !remainingDurability(use.item, use.stack)
      || c.gameMode !== 'creative' && this.ammo() === undefined) return false;
    this.active = { ...use, ticks: 0 };
    c.player.animation.bowHand = use.hand;
    c.player.animation.bowTicks = 0;
    return true;
  }
  tick() {
    if (!this.valid()) { this.cancel(); return; }
    this.active.ticks = Math.min(DRAW_TICKS,this.active.ticks+1);
    this.controller.player.animation.bowTicks = this.active.ticks;
  }
  cancel() {
    this.active = null;
    this.controller.player.animation.bowHand = 0;
    this.controller.player.animation.bowTicks = -1;
  }
  release({ yaw, pitch } = {}) {
    const c = this.controller, active = this.active;
    const valid = this.valid();
    this.cancel();
    if (!valid) return false;
    const power = bowPower(active.ticks), creative = c.gameMode === 'creative';
    const ammo = creative ? undefined : this.ammo();
    if (power < .1 || !creative && ammo === undefined) return false;
    const { origin, direction } = c.interactionRay(c.player,yaw,pitch);
    origin.y -= .1*c.size;
    const arrow = c.world?.arrows.spawn(origin,direction,{
      shooter:c.player,speed:3*power,critical:power===1,playerShot:true,pickup:!creative,
    });
    if (!arrow) return false;
    c.world.onSound?.('bow.shoot',origin);
    if (!creative) {
      const { inventory } = c, stack = inventory.slots[ammo];
      if (--stack.count === 0) inventory.slots[ammo] = null;
      active.stack.damage = (active.stack.damage ?? 0)+1;
      if (!remainingDurability(active.item, active.stack)) {
        inventory.slots[active.slot] = null;
        c.world.onSound?.('tool.break');
      }
      inventory.changed();
    }
    return true;
  }
}
