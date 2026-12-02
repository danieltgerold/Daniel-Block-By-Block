import { WOOD_FAMILIES } from './wood-families.js';
export const SMELTING = new Map(), FUELS = new Map();
export const registerSmelting = recipe => {
  if (!recipe.id || !recipe.input || !recipe.output || !Number.isSafeInteger(recipe.count) || recipe.count < 1 || !Number.isSafeInteger(recipe.ticks) || recipe.ticks < 1) throw new Error('Invalid smelting recipe');
  return SMELTING.set(recipe.input, Object.freeze({ ...recipe }));
};
export const registerFuel = (id, ticks) => { if (!Number.isSafeInteger(ticks) || ticks <= 0) throw new Error('Invalid fuel duration'); FUELS.set(id, ticks); };
registerSmelting({ id: 'sand.glass', input: 'sand', output: 'glass', count: 1, ticks: 200, name: 'Glass' });
registerSmelting({ id: 'porkchop.cooked', input: 'raw.porkchop', output: 'cooked.porkchop', count: 1, ticks: 200, name: 'Cooked Porkchop' });
registerSmelting({id:'chicken.cooked',input:'raw.chicken',output:'cooked.chicken',count:1,ticks:200});
registerSmelting({id:'cactus.dye',input:'cactus',output:'green.dye',count:1,ticks:200});
for(const [input,output] of [['iron.ore','iron.ingot'],['gold.ore','gold.ingot'],['cobblestone','stone'],['stone.bricks','cracked.stone.bricks'],
  ['potato','baked.potato'],['raw.beef','steak'],['raw.mutton','cooked.mutton'],['netherrack','nether.brick'],['nether.bricks','cracked.nether.bricks']])
  registerSmelting({id:`${input}.smelt`,input,output,count:1,ticks:200});
registerFuel('coal',1600);
registerFuel('lava.bucket',20000);
for (const [wood] of WOOD_FAMILIES) {
  for (const part of ['log','wood','stripped.log','stripped.wood','planks','fence','fence.gate','stairs','trapdoor']) registerFuel(`${wood}.${part}`, 300);
  registerFuel(`${wood}.door`, 200); registerFuel(`${wood}.slab`, 150);
  registerFuel(`${wood}.sign`, 300); registerFuel(`${wood}.hanging.sign`, 300);
}
registerFuel('crafting.table', 300); registerFuel('stick', 100);
export class FurnaceEntity {
  constructor(saved = {}) {
    this.slots = Array.from({ length: 3 }, (_, i) => saved.slots?.[i] ? { ...saved.slots[i] } : null);
    this.burnTime = saved.burnTime ?? 0; this.burnDuration = saved.burnDuration ?? 0;
    this.cookTime = saved.cookTime ?? 0; this.recipeId = saved.recipeId ?? null;
    this.listeners = new Set(); this.revision = 0; this.removed = false;
  }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  get slots() {return this.stacks;}
  set slots(items) {
    const slots=Array.from({length:3},(_,i)=>items?.[i]??null);
    for(let i=0;i<slots.length;i++){
      let stack=slots[i];
      Object.defineProperty(slots,i,{enumerable:true,configurable:true,get:()=>stack,set:value=>{
        stack=value;this.onWake?.();
      }});
    }
    this.stacks=slots;
    this.onWake?.();
  }
  changed() { this.revision++; this.onWake?.(); for (const fn of this.listeners) fn(); }
  get recipe() { return SMELTING.get(this.slots[0]?.id); }
  canCook() {
    const r = this.recipe, out = this.slots[2];
    return Boolean(r && this.slots[0]?.count > 0 && (!out || out.id === r.output) && (out?.count ?? 0) + r.count <= 64);
  }
  needsTick() {
    return !this.removed&&(this.burnTime>0||this.cookTime>0||this.recipeId!==(this.recipe?.id??null)
      || FUELS.has(this.slots[1]?.id)&&this.canCook());
  }
  tick() {
    if (this.removed) return;
    const previousBurn = this.burnTime, previousCook = this.cookTime, previousRecipe = this.recipeId; let slotsChanged = false;
    if (this.burnTime > 0) this.burnTime--;
    const recipe = this.recipe, valid = this.canCook();
    if (this.recipeId !== (recipe?.id ?? null)) this.cookTime = 0;
    this.recipeId = recipe?.id ?? null;
    if (!this.burnTime && valid && FUELS.has(this.slots[1]?.id)) {
      this.burnDuration = this.burnTime = FUELS.get(this.slots[1].id);
      const remainder = this.slots[1].id === 'lava.bucket' ? { id: 'bucket', count: 1 } : null;
      if (!--this.slots[1].count) this.slots[1] = remainder;
      slotsChanged = true;
    }
    if (!valid) this.cookTime = 0;
    else if (this.burnTime > 0) {
      if (++this.cookTime >= recipe.ticks) {
        if (!--this.slots[0].count) this.slots[0] = null;
        this.slots[2] = { id: recipe.output, count: (this.slots[2]?.count ?? 0) + recipe.count }; this.cookTime = 0;
        slotsChanged = true;
      }
    } else this.cookTime = Math.max(0, this.cookTime - 2);
    if (slotsChanged || previousBurn !== this.burnTime || previousCook !== this.cookTime || previousRecipe !== this.recipeId) this.changed();
  }
  toJSON() { return { slots: this.slots.map(s => s ? { ...s } : null), burnTime: this.burnTime, burnDuration: this.burnDuration, cookTime: this.cookTime, recipeId: this.recipeId }; }
}
