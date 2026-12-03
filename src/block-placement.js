import { talkTemple, useTemple } from './temple-progression.js';
// Registered blocks share a placement transaction. All placement paths share
// this transaction so invalid attempts never edit terrain or request a swing.
import { useArmor } from './armor-combat.js';
import { ITEMS } from './inventory.js';
import { placeBlock } from './block-actions.js';
import { facingFromYaw, oppositeFacing } from './block-shapes.js';
import { useFarmItem, useLivingItem } from './farm-use.js';
import { useBucket } from './bucket-use.js';
import { miningToolWear, useHoe } from './tool-use.js';
import { isCompanion } from './companion-jobs.js';
export function breakTargetBlock({ controller, world, yaw, pitch, feet = controller.player, hit = controller.targetBlock(feet, yaw, pitch), onBreak = () => {} }) {
  const block = hit ? world.blockAt(hit.x, hit.y, hit.z) : null;
  if (!block || !world.destroyBlock(hit.x, hit.y, hit.z, { gameMode: controller.gameMode, tool: controller.inventory.mainHand, toolDefinition:ITEMS.get(controller.inventory.mainHand?.id), player: controller.player })) return false;
  miningToolWear(controller,block);
  controller.particles?.breakBlock(block);
  if (controller.gameMode !== 'creative') controller.vitals?.exhaust(.005);
  onBreak(hit.x, hit.y, hit.z); return true;
}
export class BlockPlacement {
  constructor({ controller, world, getAim, canInteract, onPlace = () => {}, onUse = () => false, onTalk = () => false }) {
    Object.assign(this, { controller, world, getAim, canInteract, onPlace, onUse, onTalk });
  }

  press() {
    if (!this.canInteract() || this.controller.placementHeld) return false;
    this.controller.placementHeld = true;
    this.controller.placementPresses++;
    return true;
  }

  release(cancel = false) {
    this.controller.placementHeld = false;
    this.controller.eating?.cancel();
    if (cancel || !this.canInteract()) this.controller.bow?.cancel();
    else this.controller.bow?.release(this.getAim());
    if (cancel) { this.controller.placementPresses = 0; this.controller.placementRepeat = 0; }
  }

  tick(pressAims = []) {
    if (!this.canInteract()) { this.release(true); return false; }
    if (this.controller.bow?.active) { this.controller.bow.tick(); return false; }
    if (this.controller.placementRepeat > 0) this.controller.placementRepeat--;
    if (this.controller.eating?.active) return this.controller.eating.tick(this.controller.placementHeld);
    const presses = this.controller.placementPresses;
    this.controller.placementPresses = 0;
    let placed = false;
    for (let i = 0; i < presses; i++) {
      placed = this.attempt(pressAims[i]) || placed;
      this.controller.placementRepeat = 4;
    }
    if (this.controller.placementHeld && this.controller.placementRepeat === 0) {
      placed = this.attempt() || placed;
      this.controller.placementRepeat = 4;
    }
    if (this.controller.eating?.active) return this.controller.eating.tick(this.controller.placementHeld);
    if (this.controller.bow?.active) this.controller.bow.tick();
    return placed;
  }

  attempt(aim = this.getAim()) {
    if (!this.canInteract()) { this.release(true); return false; }
    const { controller, world } = this, { inventory } = controller;
    const { yaw, pitch } = aim;
    if (controller.miningHeld || controller.bow.active || controller.eating.active) return false;
    const hand = inventory.rightClickHand, slot = inventory.handSlot(hand);
    const stack = slot === null ? null : inventory.slots[slot], item = ITEMS.get(stack?.id);
    const use = { hand, slot, stack, item };
    if (world.boats?.entities.size || world.mobs?.entities.some(isCompanion)) {
      const target = controller.melee.target(yaw, pitch, { reach:controller.effective.reach });
      if (isCompanion(target) && (talkTemple(controller,target) || this.onTalk(target))) { this.release(true); return true; }
      if (world.boats?.entities.has(target)) {
        if (controller.player.crouching || !world.boats.board(target, controller)) return false;
        this.release(true);
        return true;
      }
    }
    const animal = useLivingItem(controller, yaw, pitch, use);
    if (animal.handled) return animal.success;
    // Never cache a hit or use the third-person camera as the ray origin.
    // Tick callbacks use the actual post-collision feet, even in catch-up frames.
    const hit = controller.targetBlock(controller.player, yaw, pitch);
    const farm = useFarmItem(controller, hit, use, yaw);
    if (farm.handled) {
      const effect = { light:'fire.ignite', fertilize:'farm.grow', shear:'pumpkin.carve' }[item.use];
      if (farm.success && (effect || item.crop || item.use === 'plant.cocoa')) world.onSound?.(effect ?? 'farm.plant',hit);
      return farm.success;
    }
    const block = hit && world.blockAt(hit.x, hit.y, hit.z);
    if (useTemple(controller,block)) { this.release(true); return true; }
    const secondary = controller.player.crouching && item?.use === 'place';
    if (block?.definition.interaction === 'door' && !secondary) {
      world.toggleDoor(block);
      world.onSound?.(block.state.open ? 'door.close' : 'door.open',block);
      controller.requestSwing(); return true;
    }
    if (block?.definition.interaction === 'trapdoor' && !secondary) {
      if (!world.toggleTrapdoor(block)) return false;
      world.onSound?.(block.state.open ? 'trapdoor.close' : 'trapdoor.open',block);
      controller.requestSwing(); return true;
    }
    if (block?.definition.interaction === 'fence.gate' && !secondary) {
      const { open, facing } = block.state, approach = facingFromYaw(yaw);
      const nextFacing = !open && facing === oppositeFacing(approach) ? approach : facing;
      if (!world.setBlock(block.x,block.y,block.z,block.id,{...block.state,facing:nextFacing,open:!open})) return false;
      world.onSound?.(open ? 'gate.close' : 'gate.open',block);
      controller.requestSwing(); return true;
    }
    if (block?.definition.interaction && !secondary && this.onUse(block)) {
      this.release(true); return true;
    }
    if (item?.use === 'bucket') {
      const bucket = useBucket(controller, world, yaw, pitch, use);
      if (bucket.success) {
        controller.requestSwing(hand); controller.lowerHand(hand);
      }
      return bucket.success;
    }
    if (item?.use === 'armor' || item?.use === 'hoe') {
      const armor = item.use === 'armor';
      const used = armor ? useArmor(controller,use) : useHoe(controller,world,hit,use);
      if (used) world.onSound?.(armor ? 'armor.' + item.armor.material : 'farm.till',armor ? undefined : hit);
      return used;
    }
    if (item?.use === 'throw') return controller.throwProjectile(slot, hand, yaw, pitch);
    if (item?.use === 'boat') {
      const ray = controller.interactionRay(controller.player, yaw, pitch);
      const boat = world.boats.place(item.wood, ray, controller.limitBoatAim(yaw));
      if (!boat) return false;
      if (world.onSound) {
        const wet = world.fluids.intersects({ x:boat.x-.12,y:boat.y-.07,z:boat.z-.12 },
          { x:boat.x+.12,y:boat.y+.1,z:boat.z+.12 });
        world.onSound(wet ? 'boat.splash' : 'boat.place',boat);
      }
      if (controller.gameMode !== 'creative') inventory.consumeSlot(slot);
      controller.requestSwing(hand);
      controller.lowerHand(hand);
      return true;
    }
    if (item?.use === 'food' || item?.use === 'bow') {
      if (controller.placementHeld) (item.use === 'bow' ? controller.bow : controller.eating).start(use);
      return false;
    }
    if (item?.use !== 'place') return false;
    if (!hit || !Math.hypot(hit.normal.x, hit.normal.y, hit.normal.z)) return false;
    const placed = placeBlock(world, stack.id, hit, yaw, world.getPlayers?.() ?? [controller.player]); if (!placed) return false;
    if (controller.gameMode !== 'creative') inventory.consumeSlot(slot);
    controller.requestSwing(hand);
    controller.lowerHand(hand);
    world.onSound?.('block.place',placed,stack.id);
    this.onPlace(placed.x, placed.y, placed.z);
    return true;
  }
}

export function bindPlacementInput(placement, canvas, document, window) {
  const listeners = [];
  const listen = (target, name, callback) => {
    target.addEventListener(name, callback);
    listeners.push(() => target.removeEventListener(name, callback));
  };
  listen(canvas, 'mousedown', event => {
    // Capturing the mouse, interacting with a menu, or returning with an old
    // physical hold must not count as a fresh placement press.
    if (event.button !== 2 || !placement.canInteract()) return;
    event.preventDefault();
    placement.press();
  });
  listen(document, 'mouseup', event => { if (event.button === 2) placement.release(); });
  listen(window, 'blur', () => placement.release(true));
  listen(document, 'visibilitychange', () => { if (document.hidden) placement.release(true); });
  listen(document, 'pointerlockchange', () => {
    if (document.pointerLockElement !== canvas) placement.release(true);
  });
  listen(canvas, 'contextmenu', event => { if (placement.canInteract()) event.preventDefault(); });
  return () => { placement.release(true); for (const remove of listeners) remove(); };
}
