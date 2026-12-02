import { playerBounds } from './voxel-world.js';
import { quantity, ITEMS } from './inventory.js';
import { sameStack, stackKey } from './stack-data.js';
import { touchesCactus } from './wildlands-blocks.js';
const ITEM_ENTITY_HEALTH = 5;
const position = p => ({ x: p.x, y: p.y, z: p.z });
const lotCount = (lots, time) => lots.reduce((sum, lot) => sum + (lot.expires > time + 1e-8 ? lot.count : 0n), 0n);
export function pickupBounds(player) {
  const { min, max } = playerBounds(player);
  return { min: { x: min.x - 1, y: min.y - .5, z: min.z - 1 }, max: { x: max.x + 1, y: max.y + .5, z: max.z + 1 } };
}
export const mergeEase = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

export class DroppedItems {
  constructor(world, inventory) {
    Object.assign(this, { world, inventory }); this.time = 0; this.piles = []; this.serial = 0; this.transitions = [];
  }
  spawn(id, count, location, { thrown = false, velocity = {}, stack = {} } = {}) {
    count = quantity(count);
    if (count <= 0n) return;
    const stackData = { ...stack };
    delete stackData.id;
    delete stackData.count;
    const pile = { id: ++this.serial, item: id, stackData, ...location, previous: position(location), born: this.time,
      phase: (this.serial * 2.3999632297) % (2 * Math.PI), count, thrown, health: ITEM_ENTITY_HEALTH,
      vx: velocity.x ?? 0, vy: velocity.y ?? .08, vz: velocity.z ?? 0,
      lots: [{ count, expires: this.time + 300, pickup: this.time + (thrown ? 2 : 0) }] };
    // Thrown items get their launch physics before joining a nearby pile.
    const target = !thrown && !ITEMS.get(id)?.durability && this.piles.filter(p => sameStack({id:p.item,...p.stackData},{id,...stackData}) && Math.hypot(p.x - pile.x, p.y - pile.y, p.z - pile.z) <= 2)
      .sort((a, b) => a.count > b.count ? -1 : a.count < b.count ? 1 : a.id - b.id)[0];
    this.piles.push(pile);
    if (target) return pile.count > target.count ? this.merge(target, pile) : this.merge(pile, target);
    return pile;
  }
  merge(source, target) {
    if (source === target || !this.piles.includes(source) || !this.piles.includes(target) || ITEMS.get(source.item)?.durability
      || !sameStack({id:source.item,...source.stackData},{id:target.item,...target.stackData})) return target;
    // Authoritative ownership transfers exactly once, immediately. Effects only
    // reference the transferred lots for their current visual count.
    for (const effect of this.transitions) if (effect.targetId === source.id && effect.ends > this.time) {
      const t = mergeEase((this.time - effect.started) / (effect.ends - effect.started));
      const at = source.previous ?? source;
      effect.from = { x: effect.from.x + (at.x - effect.from.x) * t,
        y: effect.from.y + (at.y - effect.from.y) * t, z: effect.from.z + (at.z - effect.from.z) * t };
      effect.started = Math.max(this.time, effect.flight?.ends ?? 0); effect.targetId = target.id;
    }
    let from = position(source.previous ?? source), flight = null;
    if (source.thrown && this.time - source.born < .15) {
      // A first-tick merge transfers ownership now, but its bounded cosmetic
      // ghost briefly continues the launch before converging. No second item.
      const ghost = { ...source };
      for (let i = 0; i < 2; i++) {
        const motion = this.world?.movePlayer({ ...ghost, size: 1 }, { x: ghost.vx, y: ghost.vy, z: ghost.vz }, .125, .25)
          ?? { x: ghost.x + ghost.vx, y: ghost.y + ghost.vy, z: ghost.z + ghost.vz, blocked: {}, grounded: false };
        Object.assign(ghost, { x: motion.x, y: motion.y, z: motion.z,
          vx: motion.blocked.x ? 0 : ghost.vx * .98, vz: motion.blocked.z ? 0 : ghost.vz * .98,
          vy: motion.blocked.y ? 0 : (ghost.vy - .04) * .98 });
      }
      flight = { from, started: this.time, ends: this.time + .15 };
      from = position(ghost);
    }
    const started = flight?.ends ?? this.time;
    this.transitions.push({ id: source.id, item: source.item, targetId: target.id, from, flight,
      started, ends: started + .25, born: source.born, phase: source.phase, count: source.count, lots: [...source.lots] });
    if (this.transitions.length > 64) this.transitions.shift();
    target.lots.push(...source.lots); target.count += source.count;
    source.lots = []; source.count = 0n;
    this.piles = this.piles.filter(p => p !== source);
    return target;
  }
  applyBlastHits(hits) {
    let destroyed;
    for (const { entity: pile, damage, x, y, z } of hits) {
      pile.health -= damage;
      if (pile.health <= 0) {
        pile.count = 0n;
        pile.lots = [];
        (destroyed ??= new Set()).add(pile.id);
      } else {
        pile.vx += x;
        pile.vy += y;
        pile.vz += z;
      }
    }
    if (destroyed) {
      this.piles = this.piles.filter(pile => !destroyed.has(pile.id));
      this.transitions = this.transitions.filter(effect => !destroyed.has(effect.targetId));
    }
  }
  step(player, {pickup=true, collectors = pickup ? [{ player, inventory:this.inventory }] : []}={}) {
    this.time += .05;
    const nearby = collectors.map(({player,inventory})=>({bounds:pickupBounds(player),inventory}));
    let pickedUp = false;
    for (const pile of this.piles) {
      pile.lots = pile.lots.filter(l => l.expires > this.time + 1e-8);
      pile.count = lotCount(pile.lots, this.time);
      if (!pile.lots.length) continue;
      pile.previous = position(pile);
      const medium = this.world?.fluids?.sample({ x: pile.x - .125, y: pile.y, z: pile.z - .125 }, { x: pile.x + .125, y: pile.y + .25, z: pile.z + .125 });
      if (medium?.inWater) { pile.vx += medium.x * .014; pile.vy += medium.y * .014; pile.vz += medium.z * .014; }
      const oldVy = pile.vy;
      const motion = this.world?.movePlayer({ ...pile, size: 1 }, { x: pile.vx, y: pile.vy, z: pile.vz }, .125, .25)
        ?? { ...pile, blocked: {}, grounded: false };
      pile.x = motion.x; pile.y = motion.y; pile.z = motion.z;
      pile.vx = motion.blocked.x ? 0 : pile.vx * (motion.grounded ? .6 : .98);
      pile.vz = motion.blocked.z ? 0 : pile.vz * (motion.grounded ? .6 : .98);
      const bounce = oldVy < 0 ? -oldVy * .2 : 0;
      pile.vy = motion.blocked.y ? (bounce >= .02 ? bounce : 0) : (oldVy - .04) * .98;
      if (this.world) {
        const min = { x:pile.x-.125, y:pile.y, z:pile.z-.125 }, max = { x:pile.x+.125, y:pile.y+.25, z:pile.z+.125 };
        if (this.world.lava?.sample(min,max).inWater || this.world.fire?.touches(min,max)
          || this.world.cactusCount && touchesCactus(this.world,{min,max})) { pile.lots = []; pile.count = 0n; continue; }
      }
      for (const {bounds,inventory} of nearby) {
        const touches = pile.x + .125 > bounds.min.x && pile.x - .125 < bounds.max.x
          && pile.y + .25 > bounds.min.y && pile.y < bounds.max.y
          && pile.z + .125 > bounds.min.z && pile.z - .125 < bounds.max.z;
        if (touches && inventory.capacity(pile.item,undefined,pile.stackData)) {
          const before = pile.count;
          for (const lot of pile.lots) if (lot.pickup <= this.time + 1e-8 && lot.count) lot.count = inventory.insert(pile.item, lot.count,undefined,pile.stackData);
          pile.lots = pile.lots.filter(l => l.count > 0n); pile.count = lotCount(pile.lots, this.time);
          pickedUp ||= pile.count < before;
        }
        if (!pile.count) break;
      }
    }
    if (pickedUp) this.onPickup?.();
    this.piles = this.piles.filter(p => p.lots.length);
    // Largest piles lead each spatial bucket. Small piles move visually into
    // them; merged lots retain their original pickup and despawn deadlines.
    const buckets = new Map();
    const sorted = [...this.piles].sort((a, b) => a.count > b.count ? -1 : a.count < b.count ? 1 : a.id - b.id);
    for (const pile of sorted) {
      if(ITEMS.get(pile.item)?.durability)continue;
      const cx = Math.floor(pile.x / 2), cy = Math.floor(pile.y / 2), cz = Math.floor(pile.z / 2);
      let target;
      for (let x = cx - 1; x <= cx + 1 && !target; x++) for (let y = cy - 1; y <= cy + 1 && !target; y++) for (let z = cz - 1; z <= cz + 1 && !target; z++) {
        target = buckets.get(`${stackKey({id:pile.item,...pile.stackData})}:${x},${y},${z}`)?.find(p => Math.hypot(p.x - pile.x, p.y - pile.y, p.z - pile.z) <= 2);
      }
      if (target) this.merge(pile, target);
      else {
        const key = `${stackKey({id:pile.item,...pile.stackData})}:${cx},${cy},${cz}`;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(pile);
      }
    }
    const live = new Set(this.piles.map(p => p.id));
    this.transitions = this.transitions.filter(effect => {
      effect.count = lotCount(effect.lots, this.time);
      return effect.ends > this.time + 1e-8 && live.has(effect.targetId) && effect.count > 0n;
    });
  }
  take(pile, count) {
    if (!this.piles.includes(pile) || !Number.isSafeInteger(count) || count <= 0) return null;
    let remaining = BigInt(count);
    for (const lot of pile.lots) {
      if (lot.expires <= this.time || lot.pickup > this.time + 1e-8) continue;
      const taken = lot.count < remaining ? lot.count : remaining;
      lot.count -= taken;
      remaining -= taken;
      if (!remaining) break;
    }
    pile.lots = pile.lots.filter(lot => lot.count > 0n && lot.expires > this.time);
    pile.count = lotCount(pile.lots, this.time);
    if (!pile.count) this.piles = this.piles.filter(other => other !== pile);
    const taken = count - Number(remaining);
    return taken ? { ...pile.stackData, id:pile.item, count:taken } : null;
  }
  total() { return this.piles.reduce((sum, p) => sum + p.lots.reduce((n, l) => n + l.count, 0n), 0n); }
  save() {
    return {time:this.time,serial:this.serial,piles:this.piles.map(p=>({...p,stackData:{...p.stackData},previous:{...p.previous},count:String(p.count),lots:p.lots.map(l=>({...l,count:String(l.count)}))}))};
  }
  networkSnapshot(data,prior,time) {
    const before=new Map(prior.map(p=>[p.id,p]));
    const current=new Map(this.piles.map(p=>[p.id,p]));
    this.time=time;
    this.piles=data.map(({count,...state})=>{
      const pile=current.get(state.id)??{};
      if(pile.netCount!==count){pile.count=BigInt(count);pile.netCount=count;}
      return Object.assign(pile,state,{previous:before.get(state.id)??state});
    });
  }
  load(data) {
    this.time=data.time??0;this.serial=data.serial??0;this.transitions=[];
    this.piles = (data.piles ?? []).filter(p => ITEMS.has(p.item)).map(p => ({
      ...p,
      health: Number.isInteger(p.health) && p.health > 0 && p.health <= ITEM_ENTITY_HEALTH ? p.health : ITEM_ENTITY_HEALTH,
      stackData: { ...p.stackData }, previous: { ...p.previous }, count: BigInt(p.count),
      lots: p.lots.map(lot => ({ ...lot, count: BigInt(lot.count) })),
    }));
  }
}
