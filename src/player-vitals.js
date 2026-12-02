import { fallDamage } from './player-settings.js';
const clamp = (value, max) => Math.max(0, Math.min(max, value));
export const MAX_PLAYER_AIR = 300;
export const STARTING_VITALS = Object.freeze({ health: 20, hunger: 20, saturation: 5, exhaustion: 0 });
// Simulation only. Damage sources, food and tools can call these methods without
// knowing about input, rendering, inventory ownership or the death screen.
export class PlayerVitals {
  constructor(saved = {}) { this.restore(saved); }
  restore(saved = {}) {
    for (const [key, fallback] of Object.entries(STARTING_VITALS)) this[key] = Number.isFinite(saved[key]) ? Math.max(0,saved[key]) : fallback;
    this.health = clamp(this.health,20); this.hunger = clamp(this.hunger,20); this.saturation = clamp(this.saturation,this.hunger);
    this.air = Number.isInteger(saved.air) ? Math.max(-19, Math.min(MAX_PLAYER_AIR,saved.air)) : MAX_PLAYER_AIR;
    this.eyesUnderwater = false;
    this.regenTicks = 0; this.regenMode = null; this.voidTicks = 0;
    this.protectionTicks = this.lastHit = 0;
    this.hungerTicks = Number.isFinite(saved.hungerTicks) ? Math.max(0, Math.min(600, saved.hungerTicks)) : 0;
    this.peacefulTicks = this.starveTicks = this.poisonTicks = 0;
  }
  reset() { this.restore(STARTING_VITALS); }
  get dead() { return this.health <= 0; }
  damage(amount,source='other') {
    const before=this.health;
    if (amount > 0) this.health = Math.max(0,this.health-amount);
    if(this.health<before)this.onDamage?.({amount:before-this.health,source});
  }
  exhaust(amount) {
    if (amount > 0) this.exhaustion = Math.min(Number.MAX_VALUE,this.exhaustion+amount);
  }
  processExhaustion() {
    // Constant time even at developer-mode movement speeds. Java's comparison
    // is strictly > 4; an exact multiple leaves 4 exhaustion carried over.
    if (this.exhaustion > 4) {
      const losses = Math.ceil(this.exhaustion/4)-1;
      this.exhaustion = this.exhaustion % 4 || 4;
      const saturationLoss = Math.min(losses,Math.ceil(this.saturation));
      this.saturation = Math.max(0,this.saturation-saturationLoss);
      this.hunger = Math.max(0,this.hunger-(losses-saturationLoss));
    }
    this.hunger = clamp(this.hunger,20); this.saturation = clamp(this.saturation,this.hunger);
  }
  eat(food) {
    if (this.dead || this.hunger >= 20) return false;
    this.hunger = Math.min(20,this.hunger+food.hunger);
    this.saturation = Math.min(this.hunger,this.saturation+food.saturation);
    return true;
  }
  tick({ player, creative = false, eyeSubmerged = false, distance = 0, swimDistance = distance, jumped = false, sprintJump = false, settings, difficulty = 2, naturalRegeneration = true } = {}) {
    if (this.dead) return;
    if (player.y < -64) { if (++this.voidTicks >= 10) { this.voidTicks = 0; this.damage(4,'void'); } }
    else this.voidTicks = 0;
    if (!this.dead) this.updateAir(eyeSubmerged,creative);
    if (this.dead || creative) { this.regenTicks = 0; this.regenMode = null; return; }
    if (this.hungerTicks > 0) { this.hungerTicks--; this.exhaust(.005); }
    if (player.inWater) this.exhaust(swimDistance*.01);
    else if (player.grounded && player.sprinting) this.exhaust(distance*.1);
    if (jumped) this.exhaust(sprintJump ? .2 : .05);
    const fall = player.landingDamageDistance ?? 0;
    if (fall > 0) this.damage(fallDamage(fall,settings ?? {size:player.size??1}),'fall');
    if (this.dead) return;
    if (this.poisonTicks > 0 && --this.poisonTicks % 25 === 0 && this.health > 1) this.damage(Math.min(1,this.health-1),'poison');
    if (difficulty === 0) {
      this.exhaustion = this.starveTicks = this.regenTicks = 0;
      this.regenMode = null;
      if (naturalRegeneration) {
        this.peacefulTicks = (this.peacefulTicks + 1) % 20;
        if (this.peacefulTicks % 10 === 0) this.hunger = Math.min(20,this.hunger+1);
        if (this.peacefulTicks === 0) this.health = Math.min(20,this.health+1);
      } else this.peacefulTicks = 0;
      return;
    }
    this.peacefulTicks = 0;
    this.processExhaustion();
    if (this.hunger === 0) {
      if (++this.starveTicks >= 80) {
        this.starveTicks = 0;
        const minimum = difficulty === 1 ? 10 : difficulty === 2 ? 1 : 0;
        if (this.health > minimum) this.damage(Math.min(1,this.health-minimum),'starvation');
      }
    } else this.starveTicks = 0;
    const mode = naturalRegeneration && this.health < 20 && this.hunger >= 18
      ? this.hunger === 20 && this.saturation > 0 ? 'fast' : 'slow' : null;
    if (mode !== this.regenMode) { this.regenMode = mode; this.regenTicks = 0; }
    if (!mode) { this.regenTicks = 0; return; }
    if (++this.regenTicks >= (mode === 'fast' ? 10 : 80)) {
      this.regenTicks = 0;
      const amount = mode === 'fast' ? Math.min(this.saturation,6) : 6;
      this.health = Math.min(20,this.health+amount/6); this.exhaust(amount);
      this.processExhaustion();
    }
  }
  updateAir(submerged, creative) {
    this.eyesUnderwater = !creative && submerged;
    if (creative) this.air = MAX_PLAYER_AIR;
    else if (!submerged) this.air = Math.min(MAX_PLAYER_AIR,this.air+4);
    else if (--this.air <= -20) {
      this.air = 0;
      this.damage(2,'drowning');
      this.onDrown?.();
    }
  }
  toJSON() { return { air:this.air, ...Object.fromEntries(Object.keys(STARTING_VITALS).map(key=>[key,this[key]])), hungerTicks: this.hungerTicks }; }
}
