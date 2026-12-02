import { BLOCK_TYPES, blockDrops } from './block-types.js';
import { canHarvest, miningProgress } from './breaking-properties.js';
import { CROPS } from './crop-data.js';
import { DIFFICULTIES } from './difficulty.js';
import { ITEMS } from './inventory.js';
import { FUELS, SMELTING } from './smelting.js';

// Attack and loot notes follow the current mob tick and death handlers.
const mobs = {
  skeleton: 'Skeletons track targets up to 16 blocks away and strafe while shooting arrows. Break line of sight with solid cover, then close the gap between shots or use a bow if you have arrows. They drop 0–2 bones and 0–2 arrows, and may drop a bow after a recent player hit.',
  zombie: 'Zombies chase and attack up close, and exposed ones burn in daylight. Keep moving and space out charged hits. They drop 0–2 rotten flesh, with a rare chance of a carrot, potato, or iron ingot after a player hit.',
  boomer: 'Boomers swell and explode if they stay close for about 1.5 seconds. Back away as they swell or use a bow from a distance. They drop 0–2 gunpowder when killed before they explode.',
  spider: 'Spiders pounce and climb. They usually engage in low light, or if you hit them. Fight away from climbable walls and leave room to dodge the leap. They drop 0–2 string and sometimes a spider eye after a player hit.',
  enderman: 'Endermen become hostile if you stare at their face or hit them. Arrows can make them teleport instead of taking damage. Wear a carved pumpkin to avoid provoking them by looking, or fight from under a low roof. They can drop an ender pearl and the block they carry.',
  pig: 'Adult pigs drop 1–3 raw porkchops, or cooked porkchops if they die burning. Carrots feed and breed pigs. Piglets drop nothing.',
  cow: 'Adult cows drop 0–2 leather and 1–3 raw beef, or steak if they die burning. Feed them wheat to breed them, or use an empty bucket for milk.',
  sheep: 'Adult sheep can drop 1–2 mutton and one wool if unsheared. Shears collect wool without killing the sheep. Wool grows back after grazing, and wheat breeds sheep.',
  chicken: 'Adult chickens drop 0–2 feathers and one raw chicken, cooked if they die burning. They lay eggs, and wheat, pumpkin, and melon seeds can breed them.',
  jenny: 'Jenny is a summon-only companion who can follow, stay, mine blocks and fetch dropped items through her conversation panel.',
  verity: 'Verity is a summon-only companion who can follow, stay, mine blocks and fetch dropped items through his conversation panel.',
};
const label = id => ITEMS.get(id)?.name ?? id;
const seconds = ticks => ticks/20;

export function companionSituation(controller, npc) {
  const { world, player, inventory, vitals } = controller;
  const { yaw,pitch } = controller.getAim?.() ?? player.animation;
  const hit = controller.targetBlock(player,yaw,pitch);
  return {
    mode:controller.gameMode, difficulty:world.difficulty, health:vitals.health, hunger:vitals.hunger,
    mainHand:inventory.mainHand?.id, offhand:inventory.offhand?.id,
    worn:inventory.slots.slice(36,40).filter(Boolean).map(stack => stack.id),
    block:hit && world.blockIdAt(hit.x,hit.y,hit.z),
    nearby:world.mobs.entities.filter(mob => mob !== npc && mob.alive
      && Math.hypot(mob.x-player.x,mob.y-player.y,mob.z-player.z) <= 16).map(mob => mob.definition.id),
  };
}

export function referenceFacts(question, ids, inventory, situation = {}, history = []) {
  const facts = [], current = question.toLowerCase();
  const previous = history.map(row => row.content.toLowerCase()).join(' ');
  const findMobs = text => Object.keys(mobs).filter(id => new RegExp(`\\b${id}s?\\b`).test(text));
  const named = findMobs(current);
  const creatures = named.length ? named : findMobs(previous);
  const combat = /\b(fight|fighting|gear|weapons?|mob|mobs|attack|kill|defend|drops?|loot)\b/.test(current);
  if (creatures.length || combat || /\b(them|it|they|fight|drops?)\b/.test(current)) {
    const relevant = creatures.length ? creatures : (situation.nearby ?? []).filter(id => Object.hasOwn(mobs,id));
    for (const id of [...new Set(relevant)].slice(0,5)) facts.push(mobs[id]);
    if (!relevant.length && combat) facts.push(...Object.values(mobs).slice(0,9));
  }
  const gear = [...new Set([...inventory.map(s => s.id),situation.mainHand,situation.offhand,...(situation.worn ?? [])])]
    .map(id => ITEMS.get(id)).filter(Boolean);
  if (combat || named.some(id => ['skeleton','zombie','boomer','spider','enderman'].includes(id))) {
    const weapon = gear.filter(item => item.attack.damage > 1).sort((a,b) => b.attack.damage-a.attack.damage)[0];
    const ranged = gear.some(item => item.id === 'bow') && inventory.some(s => s.id === 'arrow');
    facts.push(`Your strongest carried melee hit is ${weapon ? `${weapon.name} at ${weapon.attack.damage} fully charged damage` :
      'a fist or basic item at 1 fully charged damage'}. ${ranged ? 'You have a bow and arrows.' : 'You lack a bow-and-arrow setup.'}`);
  }
  const tools = [...ITEMS.values()].filter(item => item.tool);
  const mining = /\b(mine|mining|harvest)\b/.test(current);
  const sources = mining ? [...BLOCK_TYPES.values()].filter(block =>
    Array.isArray(block.drops) && block.drops.some(drop => ids.includes(drop.id))).map(block => block.id) : [];
  const selected = [...new Set([...sources,...ids,situation.block])].filter(Boolean);
  for (const id of selected.slice(0,12)) {
    const block = BLOCK_TYPES.get(id), item = ITEMS.get(id);
    if (block && !block.unbreakable) {
      const required = tools.filter(tool => canHarvest(block,tool));
      const effective = required.filter(tool => miningProgress(block,tool) > miningProgress(block));
      const available = effective.filter(tool => gear.includes(tool)).sort((a,b) => miningProgress(block,b)-miningProgress(block,a))[0];
      const sample = { id,definition:block,state:block.defaultState };
      const dropIds = new Set([...new Set([undefined,...required.filter(tool => tool.tool.type === block.preferredTool)])]
        .flatMap(toolDefinition => [.02,.5,.98].flatMap(random =>
          blockDrops(sample,{ gameMode:'survival',toolDefinition,random:() => random }).map(drop => drop.id))));
      const first = required.find(tool => tool.tool.type === block.preferredTool);
      facts.push(`${block.name}: ${block.preferredTool ? `preferred tool is ${block.preferredTool}. ` : ''}`
        + (block.requiresTool && first ? `Requires ${first.name} or an eligible higher-tier tool for drops. ` : '')
        + (available ? `Best effective tool you carry: ${available.name}. ` : '')
        + (dropIds.size ? `Possible drops in its default state include ${[...dropIds].map(label).join(', ')}.` : 'No ordinary drop in its default state.'));
    } else if (block?.unbreakable) facts.push(`${block.name} cannot be mined in Survival.`);
    if (item?.tool) facts.push(`${item.name}: ${item.tool.type} with mining speed multiplier ${item.tool.speed}, mining tier ${item.tool.level}, and ${item.durability} durability.`);
    if (item?.food && !item.food.drink) facts.push(`${item.name} restores ${item.food.hunger} hunger points and adds ${item.food.saturation} saturation.`
      + (item.food.poisonTicks ? ' It causes poison.' : item.food.hungerChance || id === 'rotten.flesh' ? ' It can give you the Hunger effect.' : ''));
    if (FUELS.has(id)) facts.push(`${label(id)} burns for ${seconds(FUELS.get(id))} seconds per item in a furnace.`);
    const recipe = SMELTING.get(id);
    if (recipe) facts.push(`Smelting ${label(id)} yields ${recipe.count} ${label(recipe.output)} in ${seconds(recipe.ticks)} seconds.`);
  }
  if (/\b(mine|mining|tiers?|pickaxes?|tools?|harvest)\b/.test(current)) {
    facts.push('Mining speed and harvest tier are separate. A tool can break a block even when its tier is too low for drops.');
    facts.push('Pickaxe tiers: ' + tools.filter(item => item.tool.type === 'pickaxe')
      .map(item => `${item.name} tier ${item.tool.level}, speed ${item.tool.speed}`).join('; ') + '.');
  }
  if (/\b(farm|farming|crops?|plant|grow|seeds?)\b/.test(current) || Object.values(CROPS).some(crop => selected.includes(crop.seed))) {
    facts.push('Use a hoe on dirt or grass to make farmland, place water within four horizontal blocks, and provide light level 9 or higher. Harvest field crops when they reach age 7.');
    facts.push(Object.values(CROPS).map(crop => `${label(crop.seed)} grows ${label(crop.product)}`).join(', ') + '. Pumpkin and melon stems produce fruit on an adjacent suitable block.');
  }
  if (/\b(food|eat|hunger|heal)\b/.test(current)) {
    const food = gear.filter(item => item.food && !item.food.drink).sort((a,b) => b.food.hunger-a.food.hunger).slice(0,5);
    facts.push(food.length ? 'Food you carry: ' + food.map(item => `${item.name} (+${item.food.hunger} hunger)`).join(', ') + '.'
      : 'You are not carrying any food. Try gathering carrots or cooking meat.');
  }
  if (/\b(furnace|fuel|smelt|smelting|cook|cooking)\b/.test(current)) {
    facts.push(`Use the top furnace slot for input, the lower slot for fuel, and take the result from the output. Coal burns for ${seconds(FUELS.get('coal'))} seconds.`);
  }
  return facts.slice(0,24);
}

export function validSituation(value = {}) {
  value ??= {};
  const items = list => (Array.isArray(list) ? list : []).filter(id => ITEMS.has(id)).slice(0,4);
  const stat = n => Number.isFinite(n) && n >= 0 && n <= 20 ? n : undefined;
  return {
    mode:['survival','creative'].includes(value.mode) ? value.mode : undefined,
    difficulty:Number.isInteger(value.difficulty) ? DIFFICULTIES[value.difficulty] : undefined,
    health:stat(value.health), hunger:stat(value.hunger),
    mainHand:ITEMS.has(value.mainHand) ? value.mainHand : undefined,
    offhand:ITEMS.has(value.offhand) ? value.offhand : undefined,
    worn:items(value.worn), block:BLOCK_TYPES.has(value.block) ? value.block : undefined,
    nearby:[...new Set((Array.isArray(value.nearby) ? value.nearby : []).filter(id => Object.hasOwn(mobs,id)))],
  };
}
