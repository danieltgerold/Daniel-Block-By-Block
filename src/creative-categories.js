import { BLOCK_TYPES } from './block-types.js';
import { WOOD_FAMILIES } from './wood-families.js';

export const CREATIVE_CATEGORIES = [
  ['building', 'Building Blocks'], ['colored', 'Colored Blocks'], ['natural', 'Natural Blocks'],
  ['functional', 'Functional Blocks'], ['redstone', 'Redstone Blocks'], ['tools', 'Tools & Utilities'],
  ['combat', 'Combat'], ['food', 'Food & Drinks'], ['ingredients', 'Ingredients'], ['spawn-eggs', 'Spawn Eggs'],
];

const woods = WOOD_FAMILIES.map(([id]) => id);
const masonry = ['stone', 'cobblestone', 'mossy.cobblestone', 'stone.bricks', 'mossy.stone.bricks',
  'bricks', 'nether.bricks', 'red.nether.bricks', 'sandstone', 'quartz', 'purpur', 'obsidian', 'glass'];
const buildingFamilies = [...woods, ...masonry];
const buildingForms = ['', 'log', 'wood', 'stripped.log', 'stripped.wood', 'planks', 'stairs', 'slab', 'wall', 'fence', 'fence.gate', 'door', 'trapdoor'];
const colors = ['white', 'light.gray', 'gray', 'black', 'brown', 'red', 'orange', 'yellow', 'lime', 'green',
  'cyan', 'light.blue', 'blue', 'purple', 'magenta', 'pink'];
const tiers = ['wood', 'stone', 'iron', 'gold', 'diamond'];
const purposes = ['pickaxe', 'axe', 'shovel', 'hoe', 'shears', 'bucket', 'boat', 'flint.and.steel', 'ender.pearl'];
const armorParts = ['helmet', 'chestplate', 'leggings', 'boots'];
const naturalGroups = ['terrain', 'ore', 'ice', 'leaves', 'sapling', 'grass', 'vine', 'flower', 'seed', 'crop', 'egg'];
const terrain = new Set(['bedrock', 'stone', 'dirt', 'grass.block', 'sand', 'gravel', 'netherrack', 'obsidian', 'podzol', 'farmland']);
const crops = new Set(['cactus', 'sugar.cane', 'wheat', 'carrot', 'potato', 'melon', 'pumpkin', 'nether.wart', 'cocoa.beans']);
const craftingDrops = new Set(['bone', 'string', 'feather', 'leather', 'gunpowder', 'rotten.flesh', 'spider.eye', 'ender.pearl']);
const names = new Map(CREATIVE_CATEGORIES);
const compareText = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
const rank = (list, value) => { const index = list.indexOf(value); return index < 0 ? list.length : index; };
const longestPrefix = (id, families) => families.reduce((match, family) =>
  (id === family || id.startsWith(family + '.')) && family.length > match.length ? family : match, '');

function buildingOrder(item) {
  const { id, creativeKind, creativeMaterial } = item;
  const wood = longestPrefix(id, woods);
  if (wood) return [wood, id.slice(wood.length + 1)];
  if (creativeMaterial && creativeKind && buildingForms.includes(creativeKind)) return [creativeMaterial, creativeKind];
  if (id === 'brick.block') return ['bricks', ''];
  const baseId = id.replace(/^(chiseled|cracked)\./, '');
  const family = longestPrefix(baseId, masonry);
  return family ? [family, baseId.slice(family.length + 1)] : [id, ''];
}

function naturalKind(item) {
  const { id, tags, use } = item;
  if (terrain.has(id)) return 'terrain';
  if (id.endsWith('.ore')) return 'ore';
  if (/(^|\.)ice$|^snow/.test(id)) return 'ice';
  if (tags?.includes('leaves') || id.endsWith('.leaves')) return 'leaves';
  if (id.endsWith('.sapling')) return 'sapling';
  if (id === 'short.grass' || id === 'tall.grass') return 'grass';
  if (id === 'vine' || id === 'hanging.roots') return 'vine';
  if (tags?.includes('small.flowers')) return 'flower';
  if (use === 'seed' || id.endsWith('.seeds')) return 'seed';
  if (crops.has(id)) return 'crop';
  if (id === 'egg') return 'egg';
  return item.creativeCategory === 'nature' ? 'terrain' : '';
}

function coloredKind(item) {
  const material = longestPrefix(item.id, colors);
  const kind = material ? item.id.slice(material.length + 1) : item.id;
  return ['wool', 'carpet', 'stained.glass', 'stained.glass.pane', 'bed', 'terracotta', 'concrete', 'concrete.powder'].includes(kind)
    ? [kind, material || 'white'] : null;
}

function functionalKind(item, definition = BLOCK_TYPES.get(item.id)) {
  if (definition?.lightEmission > 0 && item.id !== 'redstone.block') return 'light';
  if (item.id === 'crafting.table' || item.id === 'furnace') return 'workstation';
  if (item.creativeKind === 'storage' || /^(chest|barrel|trapped.chest)$/.test(item.id)) return 'storage';
  if (item.id === 'ladder') return 'ladder';
  if (/\.(?:hanging\.)?sign$/.test(item.id)) return 'sign';
  if (item.id.endsWith('.bed')) return 'bed';
  return item.creativeCategory === 'functional' && !['boat', 'bucket'].includes(item.creativeKind) ? 'other' : '';
}

function categories(item) {
  const { id, block, tags, use } = item;
  const kind = item.tool?.type ?? item.creativeKind ?? id;
  const redstone = id === 'tnt' || /^redstone\.(block|dust)$/.test(id) || tags?.includes('redstone');
  const natural = naturalKind(item), colored = coloredKind(item), functional = functionalKind(item);
  const tools = purposes.includes(kind) || use === 'boat' || use === 'light' || kind === 'bucket';
  const combat = kind === 'sword' || kind === 'axe' || id === 'bow' || id === 'arrow' || Boolean(item.armor);
  const food = Boolean(item.food) || id === 'milk.bucket';
  const spawnEgg = item.spawnEgg || /(?:^spawn\.egg\.|\.spawn\.egg$)/.test(id) || tags?.includes('spawn.eggs');
  const build = Boolean(block && !colored && !functional && !redstone && (!natural || ['stone', 'obsidian'].includes(id)));
  const result = [];
  if (build) result.push('building');
  if (colored) result.push('colored');
  if (natural) result.push('natural');
  if (functional) result.push('functional');
  if (redstone) result.push('redstone');
  if (tools) result.push('tools');
  if (combat) result.push('combat');
  if (food) result.push('food');
  if (craftingDrops.has(id) || crops.has(id) && !block || (!result.length && !spawnEgg)) result.push('ingredients');
  if (spawnEgg) result.push('spawn-eggs');
  return result;
}

function foodOrder({ id }) {
  if (id === 'steak') return ['beef', 1];
  if (id === 'baked.potato') return ['potato', 1];
  return [id.replace(/^(raw|cooked)\./, ''), Number(id.startsWith('cooked.'))];
}

function itemOrder(item, category) {
  const { id, creativeKind, creativeMaterial } = item;
  const kind = item.tool?.type ?? creativeKind ?? id;
  if (category === 'building') {
    const [family, form] = buildingOrder(item);
    return [rank(buildingFamilies, family), family, rank(buildingForms, form), form];
  }
  if (category === 'colored') {
    const [form, color] = coloredKind(item);
    return [rank(['wool', 'carpet', 'stained.glass', 'stained.glass.pane', 'bed'], form), form, rank(colors, color)];
  }
  if (category === 'natural') return [rank(naturalGroups, naturalKind(item))];
  if (category === 'functional') return [rank(['light', 'workstation', 'storage', 'ladder', 'sign', 'bed'], functionalKind(item))];
  if (category === 'redstone') return [rank(['redstone.dust', 'redstone.block', 'tnt'], id)];
  if (category === 'tools') return [rank(purposes, kind), rank(tiers, creativeMaterial)];
  if (category === 'combat') return [rank(['sword', 'axe', 'bow', 'arrow', ...armorParts], kind), rank(tiers, creativeMaterial)];
  if (category === 'food') return foodOrder(item);
  if (category === 'ingredients') {
    const group = id.endsWith('.ingot') || id.endsWith('.nugget') ? 'metal'
      : craftingDrops.has(id) ? 'drops' : creativeKind ?? (id === 'stick' ? 'stick' : '');
    return [rank(['mineral', 'metal', 'stick', 'dye', '', 'drops'], group), group, rank(colors, creativeMaterial)];
  }
  return [];
}

function compareEntries(a, b) {
  for (let i = 0; i < a.order.length; i++) {
    const x = a.order[i], y = b.order[i];
    const comparison = typeof x === 'number' ? x - y : compareText(x, y);
    if (comparison) return comparison;
  }
  return compareText(a.item.name ?? a.item.id, b.item.name ?? b.item.id) || compareText(a.item.id, b.item.id);
}

export function buildCreativeCatalog(items) {
  const lists = new Map(CREATIVE_CATEGORIES.map(([id]) => [id, []]));
  const labels = new Map();
  for (const item of items) {
    if (item.creativeVisible === false) continue;
    const groups = categories(item);
    labels.set(item.id, groups.map(group => names.get(group)));
    for (const group of groups) lists.get(group).push({ item, order: itemOrder(item, group) });
  }
  const search = new Map();
  for (const [category, entries] of lists) {
    const ordered = entries.sort(compareEntries).map(entry => entry.item);
    lists.set(category, ordered);
    for (const item of ordered) if (!search.has(item.id)) search.set(item.id, item);
  }
  lists.set('search', [...search.values()]);
  return { lists, labels };
}
