import { hasGrowingLight } from './world-light.js';
import { COW, SHEEP } from './animals.js';
import { SKELETON } from './skeleton.js';
import { BOOMER } from './boomer.js';
import { CHICKEN, SPIDER, ENDERMAN } from './wildlands-mobs.js';
import { dropMobGear, equipHostile, mobArmor } from './difficulty.js';
import { ZOMBIE, zombieSpawnLight } from './zombie.js';
import { tickHazards } from './living-effects.js';
import { pushLivingEntities } from './living-collision.js';
import { armorDamage, armorEligible } from './armor-data.js';
import { sturdyFace } from './fire-system.js';
import { CHUNK_SIZE, PLAYER_HALF_WIDTH, PLAYER_STANDING_HEIGHT, chunkKey, playerBounds, rayBox } from './voxel-world.js';
import { PIG, tickGroundMob } from './pig.js';
import { applyLivingKnockback, moveLivingMob } from './living-movement.js';
import { CompanionJobs, isCompanion } from './companion-jobs.js';

const PASSIVES = [PIG, COW, SHEEP, CHICKEN];
const JENNY = Object.freeze({
  id: 'jenny', name: 'Jenny', companion: true, passive: true, health: 20, suffocates: true,
  get width() { return 2 * PLAYER_HALF_WIDTH; },
  get height() { return PLAYER_STANDING_HEIGHT; },
  visibility: { bounds: { radius: 1.55, offset: { y: 1 } } },
  wander: { minDistance: 1.8, maxDistance: 3.6, speed: .08, pause: 28 },
  tick: tickGroundMob,
});
const VERITY = Object.freeze({
  id: 'verity', name: 'Verity', companion: true, passive: true, width: 1, height: 1, health: 20, suffocates: true,
  visibility: { bounds: { radius: 1.05, offset: { y: .62 } } },
  wander: { minDistance: 1.5, maxDistance: 3.2, speed: .06, pause: 32 },
  tick: tickGroundMob,
});
const HOSTILES = [ZOMBIE, SKELETON, BOOMER, SPIDER, ENDERMAN];
const TYPES = new Map([...PASSIVES, ...HOSTILES, JENNY, VERITY].map(type => [type.id, type]));
export const MOB_TYPES = [...TYPES.keys()];
const AXES = ['x', 'y', 'z'];
export const MOB_SIMULATION_RANGE = 128;
const withinRange = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) <= MOB_SIMULATION_RANGE;
const overlaps = (a, b) => AXES.every(axis => a.min[axis] < b.max[axis] && a.max[axis] > b.min[axis]);
const validPosition = at => AXES.every(axis => Number.isFinite(at?.[axis]) && Math.abs(at[axis]) < Number.MAX_SAFE_INTEGER - 256);

// Analytic terrain and sparse edits both describe grass. Index each sampled
// chunk once per spawn pass so a tall platform costs no more vertical probes.
function grassSurfaces(world) {
  const chunks = new Map();
  return (x, z) => {
    const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE), key = chunkKey(cx,cz);
    if (!chunks.has(key)) {
      const columns = new Map();
      for (const edit of world.editsInChunk(cx,cz)) if (edit.id === 'grass.block') {
        const key = chunkKey(edit.x,edit.z);
        if (!columns.has(key)) columns.set(key, []);
        columns.get(key).push(edit.y);
      }
      chunks.set(key, columns);
    }
    const ys = new Set(chunks.get(key).get(chunkKey(x,z)));
    for (const y of world.grassLevels(x,z)) if (world.blockIdAt(x,y,z) === 'grass.block') ys.add(y);
    return [...ys].sort((a,b) => b-a).map(y => y+1);
  };
}

export class LivingMob {
  constructor(definition, id, at, { baby = false, growthTicks = definition.growthTicks, health = definition.health, yaw = 0, deathTicks = 0, loveTicks = 0, breedingCooldown = 0, vx = 0, vy = 0, vz = 0, launched = false, burnTicks = 0, burnPulse = 20, woolColor = 'white', sheared = false, grazeTicks = 0, helmet = 0, lastPlayerHit = -Infinity } = {}) {
    Object.assign(this, { definition, id, ...at, baby, growthTicks: baby ? growthTicks : 0, health, yaw, deathTicks });
    Object.assign(this, { vx, vy, vz, launched, loveTicks, breedingCooldown });
    Object.assign(this, { burnTicks, burnPulse, woolColor, sheared, grazeTicks, helmet, lastPlayerHit: lastPlayerHit ?? -Infinity });
    this.attackPose = 0;
    this.fuse = 0;
    this.bowTicks = -1;
    this.grounded = false;
    this.phase = this.walkAmount = 0;
    this.headYaw = this.headPitch = 0;
    this.hurtTicks = this.protectionTicks = this.lastHit = 0;
    this.riding = null;
    this.boatRemountAt = 0;
    this.path = [];
    this.previous = this.pose();
  }
  get alive() { return this.health > 0; }
  get width() { return this.baby ? this.definition.width * .5 : this.definition.width; }
  get height() { return this.baby ? this.definition.height * .5 : this.definition.height; }
  get bounds() { return this.boundsAt(this); }
  boundsAt(feet) { return playerBounds(feet, this.width / 2, this.height); }
  followBoat(seat, yaw) {
    Object.assign(this, seat, { yaw, vx:0, vy:0, vz:0, grounded:false, launched:false, grazeTicks:0 });
  }
  leaveBoat(exit) {
    this.riding = null;
    if (exit) {
      const { x, y, z, grounded = false } = exit;
      Object.assign(this, { x, y, z, grounded, vx:0, vy:0, vz:0 });
    }
  }
  pose() {
    const { x, y, z, yaw, headYaw, headPitch, walkAmount, phase, deathTicks, grazeTicks, attackPose, bowTicks, fuse } = this;
    return { x, y, z, yaw, headYaw, headPitch, walkAmount, phase, deathTicks, grazeTicks, attackPose, bowTicks, fuse };
  }
  save() {
    const { id, x, y, z, yaw, health, baby, growthTicks, deathTicks, vx, vy, vz, launched, loveTicks, breedingCooldown } = this;
    const fuseState = this.definition === BOOMER ? { fuse: this.fuse, forcedFuse: this.forcedFuse, swelling: this.swelling, air: this.air } : {};
    Object.assign(fuseState,{gear:this.gear,eggTimer:this.eggTimer,effect:this.effect,carried:this.carried});
    return { id, type: this.definition.id, x, y, z, yaw, health, baby, growthTicks, deathTicks, vx, vy, vz, launched, loveTicks, breedingCooldown, burnTicks:this.burnTicks, burnPulse:this.burnPulse, woolColor:this.woolColor, sheared:this.sheared, grazeTicks:this.grazeTicks, helmet:this.helmet, lastPlayerHit:Number.isFinite(this.lastPlayerHit) ? this.lastPlayerHit : null, ...fuseState };
  }
  eyesObstructed(world) {
    const y = Math.floor(this.y + (this.definition.eyeHeight ?? this.height * .85)), radius = this.width * .25;
    for (const dx of [-radius, radius]) for (const dz of [-radius, radius]) {
      if (world.isOpaqueSolid(Math.floor(this.x + dx), y, Math.floor(this.z + dz))) return true;
    }
    return world.isOpaqueSolid(Math.floor(this.x), y, Math.floor(this.z));
  }
  tick(system) {
    this.previous = this.pose();
    if (!this.alive) {
      if (this.riding) system.world.boats.dismount(this, { forced:true, move:false });
      moveLivingMob(system.world, this);
      this.deathTicks++;
      return;
    }
    this.protectionTicks = Math.max(0, this.protectionTicks - 1);
    this.hurtTicks = Math.max(0, this.hurtTicks - 1);
    this.definition.tickState?.(this, system);
    if (!this.alive) return;
    tickHazards(system.world, this, this.bounds, (damage, source) => system.takeDamage(this, damage, null, null, source));
    if (!this.alive) return;
    if (this.definition.suffocates && this.eyesObstructed(system.world)) {
      system.takeDamage(this, 1);
      this.vx = this.vy = this.vz = 0;
      if (this.alive) this.definition.tickObstructed?.(this, system);
      return;
    }
    const justMatured = this.baby && this.growthTicks > 0 && --this.growthTicks === 0;
    if (this.baby && this.growthTicks === 0 && (justMatured || (system.tickCount + this.id) % 10 === 0)) {
      const { width, height } = this.definition;
      const { min, max } = playerBounds(this, width / 2, height);
      if (this.riding ? !system.world.hasSolidInBox(min, max) : system.canOccupy(this, width, height, this)) this.baby = false;
    }
    if (this.riding) {
      this.walkAmount *= .6;
      return;
    }
    if (isCompanion(this)) system.companions.tick(this,system);
    else this.definition.tick(this, system);
    const travel = Math.hypot(this.x - this.previous.x, this.z - this.previous.z);
    this.walkAmount += (Math.min(travel * 4, 1) - this.walkAmount) * .4;
    this.phase += this.walkAmount;
  }
}

// Store the strongest hit in the current protection window. A difference hit
// does not extend that window.
export function damageLivingMob(mob, amount, { system, attacker, attackDirection, source = attacker ? 'melee' : 'other' } = {}) {
  if (!mob?.alive || !Number.isFinite(amount) || amount <= 0) return 0;
  if (source === 'projectile' && system && mob.definition.avoidProjectile?.(mob,system.world)) return 0;
  if (source === 'poison' && mob.definition.poisonImmune) return 0;
  const protectedHit = mob.protectionTicks > 0;
  const damage = protectedHit ? Math.max(0, amount - mob.lastHit) : amount;
  if (!damage) return 0;
  mob.lastHit = amount;
  if (!protectedHit) {
    mob.protectionTicks = 10;
    if (source !== 'explosion' && !mob.riding) applyLivingKnockback(mob, attacker, attackDirection);
  }
  const {defense,toughness} = mobArmor(mob);
  const applied = armorEligible(source) ? armorDamage(damage, defense,toughness) : damage;
  const playerHit = attacker && (system?.world.getPlayers?.() ?? [system?.player]).includes(attacker);
  if (playerHit) mob.lastPlayerHit = system.tickCount;
  mob.health = Math.max(0, mob.health - applied);
  mob.hurtTicks = 10;
  if (playerHit && applied > 0) system.companions?.hurtByPlayer(mob);
  if (source === 'projectile' && attacker?.definition && !attacker.definition.passive && !mob.definition.passive) {
    mob.rangedAttacker = attacker;
  }
  system?.world.onSound?.(mob.alive ? 'mob.hurt' : 'mob.death',mob,mob.definition.id);
  mob.definition.onHurt?.(mob, attacker, system);
  if (!mob.alive) {
    if (mob.riding && system) system.world.boats.dismount(mob, { forced:true, move:false });
    mob.deathTicks = 0;
    system?.companions?.death(mob);
    mob.definition.onDeath?.(mob, system);
    if (system) dropMobGear(mob,system);
  }
  return applied;
}

export class MobSystem {
  constructor(world) {
    this.world = world;
    this.companions = new CompanionJobs(world);
    this.entities = [];
    this.active = [];
    this.tickCount = this.serial = 0;
    this.spawnOrigin = null;
  }
  canOccupy(at, width, height, except = null) {
    if (!validPosition(at)) return false;
    const bounds = playerBounds(at, width / 2, height);
    if (this.world.hasSolidInBox(bounds.min, bounds.max) || this.world.fluids.intersects(bounds.min, bounds.max)
      || this.world.lava.intersects(bounds.min, bounds.max) || this.world.fire.touches(bounds.min, bounds.max)) return false;
    return !this.entities.some(mob => mob !== except && overlaps(bounds, mob.bounds))
      && !(this.world.getPlayers?.() ?? []).some(player => overlaps(bounds, playerBounds(player)));
  }
  spawn(type, at, { baby = false, force = false, natural = false } = {}) {
    const definition = TYPES.get(type), scale = baby ? .5 : 1;
    if (!definition || this.world.difficulty === 0 && !definition.passive || !validPosition(at) || !force && !this.canOccupy(at, definition.width * scale, definition.height * scale)) return null;
    const loc = { x: at.x, y: at.y, z: at.z };
    const mob = new LivingMob(definition, ++this.serial, loc, { baby, yaw: this.world.random() * Math.PI * 2 });
    mob.grounded = this.world.isSupported(mob, mob.width / 2);
    if (natural) equipHostile(mob,this.world);
    definition.onSpawn?.(mob,this,natural);
    this.entities.push(mob);
    if (!this.player || (this.world.getPlayers?.()??[this.player]).some(player=>withinRange(mob,player))) this.active.push(mob);
    return mob;
  }
  summon(type, controller, at) {
    if (!at) {
      const player = controller.player, { yaw } = controller.getAim?.() ?? { yaw: player.animation.aimYaw };
      at = { x: player.x - Math.sin(yaw) * 3, y: player.y, z: player.z - Math.cos(yaw) * 3 };
    }
    return this.spawn(type, at, { force: true });
  }
  target(origin, direction, reach) {
    const obstruction = this.world.raycastRaw(origin, direction, reach, { solidOnly: true });
    let nearest = null, distance = reach;
    // Search all saved mobs so a deliberately large player can still use scaled reach.
    for (const mob of this.entities) {
      if (!mob.alive) continue;
      const { min, max } = mob.bounds;
      const hit = rayBox(origin, direction, min, max, distance);
      if (!hit || obstruction && hit.distance >= obstruction.distance || nearest && hit.distance >= distance) continue;
      nearest = mob;
      distance = hit.distance;
    }
    return nearest;
  }
  takeDamage(mob, damage, attacker, attackDirection, source) {
    return damageLivingMob(mob, damage, { system: this, attacker, attackDirection, source });
  }
  requestPath() {
    if (!this.pathBudget) return false;
    this.pathBudget--;
    return true;
  }
  spawnPass(player) {
    const world = this.world, random = world.random;
    if (world.light.settled) this.spawnHostiles(player);
    if (world.clock.phase >= 13000 && world.clock.phase < 23000) return;

    const counts = new Map(PASSIVES.map(species => [species, 0]));
    for (const mob of this.entities) {
      const count = counts.get(mob.definition);
      if (count !== undefined && mob.alive && withinRange(mob,player)) counts.set(mob.definition,count+1);
    }
    const rotation = Math.max(0,Math.floor(this.tickCount/400)-1) % PASSIVES.length;
    const rotated = [...PASSIVES.slice(rotation), ...PASSIVES.slice(0,rotation)];
    const eligible = rotated.filter(species => counts.get(species) < 4);
    if (!eligible.length) return;

    // Prioritize locally missing species. Stable sorting preserves the
    // rotating order for ties, including partially filled groups.
    eligible.sort((a,b) => Number(counts.get(b) === 0) - Number(counts.get(a) === 0));
    const surfacesAt = grassSurfaces(world);
    const away = (at, origin) => !origin || Math.hypot(at.x-origin.x,at.z-origin.z) >= 24;
    for (const species of eligible) {
      const limit = 4 - counts.get(species);
      for (let group=0;group<4;group++) {
        const angle = random()*Math.PI*2, radius = 30+random()*86;
        const x0 = Math.floor(player.x+Math.cos(angle)*radius);
        const z0 = Math.floor(player.z+Math.sin(angle)*radius);
        let count = 0;
        for (let candidate=0;candidate<12 && count<limit;candidate++) {
          const x = x0+Math.floor(random()*9)-4, z = z0+Math.floor(random()*9)-4;
          for (const y of surfacesAt(x,z)) {
            const at = { x:x+.5,y,z:z+.5 };
            if (!withinRange(at,player) || !away(at,player) || !away(at,this.spawnOrigin)) continue;
            if (world.light.direct(x,y,z) < 9 && !(world.light.settled && hasGrowingLight(world,x,y,z))) continue;
            const baby = count > 0 && random() < .05;
            if (this.spawn(species.id,at,{baby})) { count++; break; }
          }
        }
        if (count) return;
      }
    }
  }
  spawnHostiles(player) {
    const { world } = this, random = world.random;
    if (world.difficulty === 0) return;
    let slots = 8 - this.entities.filter(mob => mob.alive && !mob.definition.passive && withinRange(mob, player)).length;
    if (slots <= 0) return;
    for (let attempt = 0; attempt < 18 && slots > 0; attempt++) {
      const angle = random() * Math.PI * 2, radius = 25 + random() * 50;
      const x = Math.floor(player.x + Math.cos(angle) * radius), z = Math.floor(player.z + Math.sin(angle) * radius);
      const surface = world.columnTop(x,z)+1;
      const high = Math.max(surface + 3, Math.min(surface + 32, Math.floor(player.y) + 4));
      const low = Math.max(world.baseY + 1, Math.min(surface - 4, Math.floor(player.y) - 6));
      for (let y = high; y >= low; y--) {
        const at = { x: x + .5, y, z: z + .5 };
        if (!withinRange(at, player) || Math.hypot(at.x - player.x, at.z - player.z) < 24) continue;
        if (world.hasBlock(x, y, z) || !sturdyFace(world, x, y - 1, z, 0, 1, 0)) continue;
        if (zombieSpawnLight(world,x,y,z) && this.spawn(HOSTILES[Math.floor(random() * HOSTILES.length)].id,at,{natural:true})) { slots--; break; }
      }
    }
  }
  tickAudio(mob) {
    if (!this.world.onSound || !this.player || !mob.alive || isCompanion(mob)) return;
    const { id, passive } = mob.definition, tick = this.tickCount;
    const d2 = (mob.x-this.player.x)**2 + (mob.y-this.player.y)**2 + (mob.z-this.player.z)**2;
    if (d2 < 14**2 && mob.grounded && !mob.riding && !mob.swelling) {
      const travel = Math.hypot(mob.x-mob.previous.x,mob.z-mob.previous.z);
      if (travel > .005 && travel <= .8) {
        mob.stepTravel = (mob.stepTravel ?? 0) + travel;
        const stride = id === 'spider' || id === 'chicken' ? .72 : 1.05;
        if (mob.stepTravel >= stride && tick >= (mob.lastStepSound ?? 0) + 6) {
          mob.lastStepSound = tick;
          mob.stepTravel = 0;
          this.world.onSound('mob.step',mob,id);
        }
      }
    } else mob.stepTravel = 0;
    // Boomers signal their fuse. Give mobs that call a staggered first call.
    if (mob.swelling || id === 'boomer' || (tick + mob.id) % 4 !== 0) return;
    if (d2 > (passive ? 30 : 25)**2) {
      mob.nextAmbientTick = undefined;
      return;
    }
    mob.nextAmbientTick ??= tick + 12 + Math.floor(Math.random() * 36);
    if (tick < mob.nextAmbientTick || passive && tick < (this.nextFarmCall ?? 0)) return;
    const base = mob.pursuing || mob.engaged ? 80 : 140;
    mob.nextAmbientTick = tick + base + Math.floor(Math.random() * 160);
    if (passive) this.nextFarmCall = tick + 32;
    this.world.onSound(id === 'enderman' && mob.angry ? 'enderman.scream' : 'mob.idle',mob,id);
  }
  tick() {
    this.tickCount++;
    const players=this.world.getPlayers?.() ?? [];
    this.player = players[0];
    if (this.player) this.spawnOrigin ??= this.world.findSpawn();
    this.pathBudget = 1;
    this.active = this.player ? this.entities.filter(mob => mob.riding || this.companions.hasWork(mob) || players.some(player=>withinRange(mob,player))) : [...this.entities];
    for (const mob of [...this.active]) {
      mob.tick(this);
      this.tickAudio(mob);
      if (!mob.alive && isCompanion(mob)) this.companions.death(mob);
    }
    pushLivingEntities(this.world,this.active,this.world.getLivingPlayers?.() ?? this.world.getLivingPlayer?.());
    this.entities = this.entities.filter(mob => mob.deathTicks < 20);
    this.active = this.active.filter(mob => mob.deathTicks < 20);
    if (this.player && this.world.doMobSpawning && this.tickCount % 400 === 0) this.spawnPass(players[Math.floor(this.tickCount/400)%players.length]);
  }
  save() {
    return { tick: this.tickCount, serial: this.serial, spawnOrigin: this.spawnOrigin, entities: this.entities.map(mob => {
      const data = mob.save(), carried = this.companions.snapshot(mob);
      return carried ? { ...data, companionCarried:carried } : data;
    }) };
  }
  networkSnapshot(data,prior=data) {
    const baseline=new Map(prior.map(state=>[state.id,state]));
    const current=new Map(this.entities.map(mob=>[mob.id,mob]));
    this.entities=data.flatMap(state=>{
      const definition=TYPES.get(state.type);
      if(!definition)return [];
      const mob=current.get(state.id)??new LivingMob(definition,state.id,state,state);
      const {type,...properties}=state;
      Object.assign(mob,properties,{previous:baseline.get(state.id)??state});
      return [mob];
    });
    this.active=this.entities;
  }
  load(data) {
    this.tickCount = data?.tick ?? 0;
    this.nextFarmCall = 0;
    this.serial = data?.serial ?? 0;
    this.spawnOrigin = data?.spawnOrigin ?? null;
    this.entities = [];
    for (const mob of data?.entities ?? []) {
      const definition = TYPES.get(mob.type);
      if (!definition || !validPosition(mob)) continue;
      const restored = new LivingMob(definition, mob.id, { x: mob.x, y: mob.y, z: mob.z }, mob);
      this.companions.restore(restored,mob.companionCarried);
      Object.assign(restored,{gear:mob.gear,eggTimer:mob.eggTimer,effect:mob.effect,carried:mob.carried});
      if (definition === BOOMER && restored.alive) {
        restored.fuse = Math.max(0, Math.min(29, Math.trunc(mob.fuse) || 0));
        restored.forcedFuse = Boolean(mob.forcedFuse);
        restored.swelling = Boolean(mob.swelling);
        restored.air = mob.air ?? 300;
        restored.previous = restored.pose();
      }
      restored.grounded = this.world.isSupported(restored, restored.width / 2);
      this.entities.push(restored);
      this.serial = Math.max(this.serial, mob.id);
    }
    this.active = [];
  }
}
