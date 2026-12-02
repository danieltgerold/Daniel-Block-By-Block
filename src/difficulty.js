import { ITEMS } from './inventory.js';

export const DIFFICULTIES = Object.freeze(['Peaceful', 'Easy', 'Normal', 'Hard']);
const clamp = (n, min = 0, max = 1) => Math.max(min, Math.min(max, n));
const moon = [1, .75, .5, .25, 0, .25, .5, .75];
const chunkAt = value => Math.floor(value / 16);
export function difficultyDamage(amount, difficulty, hostile, explosion) {
  if (!hostile && !explosion) return amount;
  if (difficulty === 0) return hostile ? 0 : amount;
  if (difficulty === 1) return Math.min(amount, amount / 2 + 1);
  return difficulty === 3 ? amount * 1.5 : amount;
}

export function trackInhabited(world, players) {
  const occupants=Array.isArray(players) ? players : players ? [players] : [];
  const centers=new Map(occupants.map(({x,z})=>{
    const cx=chunkAt(x), cz=chunkAt(z);
    return [`${cx},${cz}`,[cx,cz]];
  }));
  const signature=[...centers.keys()].sort().join('|');
  if(world.inhabitedCenter===signature)return;
  const time = world.mobs.tickCount, active = new Set();
  // Shared chunks count once even if multiple players are in range.
  for(const [cx,cz] of centers.values()){
    for (let x = -8; x <= 8; x++) for (let z = -8; z <= 8; z++) active.add(`${cx+x},${cz+z}`);
  }
  for (const [key, start] of world.inhabitedVisits) if (!active.has(key)) {
    world.inhabitedTicks.set(key, (world.inhabitedTicks.get(key) ?? 0) + time - start);
    world.inhabitedVisits.delete(key);
  }
  for (const key of active) if (!world.inhabitedVisits.has(key)) world.inhabitedVisits.set(key, time);
  world.inhabitedCenter = signature;
}

export function regionalSpecial(world, at) {
  const d = world.difficulty;
  if (!d) return 0;
  const { dayTime } = world.clock, global = clamp((dayTime - 72000) / 1440000) * .25;
  const key = `${chunkAt(at.x)},${chunkAt(at.z)}`;
  const elapsed = world.mobs.tickCount - (world.inhabitedVisits.get(key) ?? world.mobs.tickCount);
  const inhabited = (world.inhabitedTicks.get(key) ?? 0) + elapsed;
  const brightness = moon[Math.floor(dayTime / 24000) % 8];
  let local = clamp(inhabited / 3600000) * (d === 3 ? 1 : .75) + clamp(brightness * .25, 0, global);
  if (d === 1) local *= .5;
  return clamp(((.75 + global + local) * d - 2) / 2);
}

const tiers = ['leather', 'gold', 'chainmail', 'iron', 'diamond'];
export function equipHostile(mob, world) {
  const { id } = mob.definition;
  if (id !== 'zombie' && id !== 'skeleton') return;
  const hard = world.difficulty === 3, random = world.random;
  const slots = Array(40).fill(null);
  let mainHand = id === 'skeleton' ? { id: 'bow', count: 1 } : null;
  if (random() < .15 * regionalSpecial(world, mob)) {
    let tier = Math.floor(random() * 2);
    for (let roll = 0; roll < 3; roll++) if (random() < .095) tier++;
    const armor = ['helmet','chestplate','leggings','boots'];
    for (let i = 3; i >= 0; i--) {
      if (i < 3 && random() < (hard ? .10 : .25)) break;
      slots[36+i] = { id: `${tiers[tier]}.${armor[i]}`, count: 1 };
    }
  }
  if (id === 'zombie' && random() < (hard ? .05 : .01)) mainHand = { id: random() < 1/3 ? 'iron.sword' : 'iron.shovel', count: 1 };
  mob.gear = { slots, mainHand };
}

export function mobArmor(mob) {
  let defense = mob.definition.armor ?? 0, toughness = 0;
  for (const stack of mob.gear?.slots?.slice(36) ?? []) {
    const armor = ITEMS.get(stack?.id)?.armor;
    if (armor) { defense += armor.defense; toughness += armor.toughness; }
  }
  return { defense, toughness };
}

export function dropMobGear(mob, system) {
  if (!mob.gear || system.tickCount - mob.lastPlayerHit > 100) return;
  const at = { x: mob.x, y: mob.y + .25, z: mob.z };
  for (const stack of [...mob.gear.slots.slice(36), mob.gear.mainHand]) if (stack && system.world.random() < .085) system.world.emitDrop(stack, at);
}
