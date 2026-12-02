import { armorDamage, armorEligible } from './armor-data.js';
import { ARMOR, ITEMS } from './inventory.js';
import { applyLivingKnockback } from './living-movement.js';
import { remainingDurability } from './stack-data.js';
import { difficultyDamage } from './difficulty.js';

export function armorStats(inventory) {
  const total = { defense: 0, toughness: 0, knockback: 0 };
  for (let index = 36; index < 40; index++) {
    const gear = ITEMS.get(inventory.slots[index]?.id)?.armor;
    if (!gear) continue;
    for (const key of Object.keys(total)) total[key] += gear[key];
  }
  return total;
}
export function useArmor(controller, { hand, slot, stack, item }) {
  const { inventory } = controller;
  const target = 36 + ARMOR.indexOf(item.armor.gearSlot);
  if (inventory.slots[target] || !inventory.accepts(target, stack.id)) return false;
  inventory.slots[target] = stack;
  inventory.slots[slot] = null;
  inventory.changed();
  controller.requestSwing(hand);
  controller.lowerHand(hand);
  return true;
}
export function takePlayerHit(controller, incoming, source, attacker, direction) {
  const { vitals, inventory, player } = controller;
  incoming = difficultyDamage(incoming, controller.world?.difficulty ?? 2,
    Boolean(attacker?.definition && !attacker.definition.passive && (source === 'melee' || source === 'projectile')), source === 'explosion');
  if (vitals.dead || controller.gameMode === 'creative' || !(incoming > 0)) return 0;
  const protectedHit = vitals.protectionTicks > 0;
  const accepted = protectedHit ? Math.max(0, incoming - vitals.lastHit) : incoming;
  if (!accepted) return 0;
  vitals.lastHit = incoming;
  if (!protectedHit) vitals.protectionTicks = 10;
  const gear = armorStats(inventory), eligible = armorEligible(source);
  const amount = eligible ? armorDamage(accepted, gear.defense, gear.toughness) : accepted;
  if (eligible && gear.defense) {
    const wear = Math.max(1, Math.floor(incoming / 4));
    let broken = false;
    for (let index = 36; index < 40; index++) {
      const stack = inventory.slots[index], item = ITEMS.get(stack?.id);
      if (!item?.armor || !item.durability) continue;
      stack.damage = (stack.damage ?? 0) + wear;
      if (!remainingDurability(item, stack)) {
        inventory.slots[index] = null;
        broken = true;
      }
    }
    inventory.changed();
    if (broken) controller.world?.onSound?.('tool.break');
  }
  if ((source === 'melee' || source === 'projectile') && !protectedHit) {
    player.knockbackResistance = gear.knockback;
    applyLivingKnockback(player, attacker, direction ?? { x: -Math.sin(attacker?.yaw ?? 0), z: -Math.cos(attacker?.yaw ?? 0) });
  }
  vitals.damage(amount, source);
  return amount;
}
