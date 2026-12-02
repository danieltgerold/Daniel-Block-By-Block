export const ARMOR_PARTS = [
  ['helmet', 'head', ['XXX', 'X X']],
  ['chestplate', 'chest', ['X X', 'XXX', 'XXX']],
  ['leggings', 'legs', ['XXX', 'X X', 'X X']],
  ['boots', 'feet', ['X X', 'X X']],
];
// Dark outline, shade, base, and highlight shared by icons and worn pieces.
export const ARMOR_TEXTURE_PALETTES = {
  leather: ['#522e25', '#79503a', '#a36d48', '#d4a36c'],
  gold: ['#895224', '#b5762c', '#ebbb41', '#ffe681'],
  chainmail: ['#475460', '#6e7d87', '#a3adb2', '#d4d9df'],
  iron: ['#5b636c', '#939da4', '#bfc7c8', '#eef0e6'],
  diamond: ['#1a5f6d', '#259eaa', '#53d9d4', '#b4fff0'],
};
export const ARMOR_MATERIALS = [
  ['leather', [1,3,2,1], [55,80,75,65], '#9c6245', 'leather'],
  ['gold', [2,5,3,1], [77,112,105,91], '#edc14e', 'gold.ingot'],
  ['chainmail', [2,5,4,1], [165,240,225,195], '#b3b9c0'],
  ['iron', [2,6,5,2], [165,240,225,195], '#c3c7c8', 'iron.ingot'],
  ['diamond', [3,8,6,3], [363,528,495,429], '#6bd9cd', 'diamond', 2],
];
export const ARMOR_ITEMS = ARMOR_MATERIALS.flatMap(([material, defense, uses, color, ingredient, toughness = 0, knockback = 0]) =>
  ARMOR_PARTS.map(([part, gearSlot, pattern], i) => ({
    id: material + '.' + part, name: (material[0].toUpperCase() + material.slice(1)) + ' ' + (part[0].toUpperCase() + part.slice(1)),
    maxStack: 1, model: 'flat', display: 'item', color, texture: material + '.' + part,
    armor: { material, defense: defense[i], toughness, knockback, gearSlot }, armorSlot: gearSlot, equipmentSlot: gearSlot,
    durability: uses[i], durabilityOffset: 0, creativeCategory: 'tools', creativeKind: part, creativeMaterial: material,
    ingredient, pattern,
  })));
export function armorDamage(damage, defense = 0, toughness = 0) {
  const reduction = Math.max(defense * .2, Math.min(20, defense - damage / (2 + toughness / 4)));
  return damage * (1 - reduction / 25);
}
export const armorEligible = source => source === 'melee' || source === 'projectile' || source === 'fire' || source === 'lava' || source === 'explosion';
