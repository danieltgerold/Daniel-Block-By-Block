import { TEMPLE_ITEMS } from './temple-content.js';
export const ITEMS = new Map();
export let itemRegistryVersion = 0;
import { BLOCK_TYPES, onBlockTypeRegistered } from './block-types.js';
import { blockIcon, textureIcon } from './block-icons.js';
import { CraftingSession, insertItemStacks } from './crafting.js';
import { SMELTING, FUELS } from './smelting.js';
import { registerBucketRecipe } from './recipes.js';
import { MINERALS, TOOL_DEFINITIONS } from './mining-content.js';
import { NETHER_INGREDIENTS } from './nether-content.js';
import { ARMOR_ITEMS } from './armor-data.js';
import { sameStack } from './stack-data.js';
import { CROPS } from './crop-data.js';
import { WOOD_FAMILIES } from './wood-families.js';
import { DYE_COLORS } from './flower-dye-art.js';
import { colorName } from './dye-colors.js';
const cropBySeed = new Map(Object.entries(CROPS).map(([crop, { seed }]) => [seed, crop]));
export const DEFAULT_ATTACK = Object.freeze({ damage: 1, speed: 4, wear: 0 });
export function registerItem(definition) {
  if (!definition.id || !Number.isSafeInteger(definition.maxStack) || definition.maxStack < 1) throw new Error('Invalid item definition');
  const crop = cropBySeed.get(definition.id);
  const use = definition.block ? 'place' : definition.food ? 'food' : definition.armor ? 'armor'
    : definition.tool?.type === 'hoe' ? 'hoe' : crop ? 'seed' : definition.useOnMob ? 'mob' : null;
  ITEMS.set(definition.id, Object.freeze({ attack: DEFAULT_ATTACK, crop, use, ...definition }));
  itemRegistryVersion++;
  registerBucketRecipe(ITEMS);
}
const registerBlockItem = block => registerItem({ id: block.id, name: block.name,
  maxStack: block.maxStack, block: true, color: block.color, tags: block.tags, creativeCategory: block.creativeCategory,
  creativeKind: block.creativeKind, creativeMaterial: block.creativeMaterial, creativeVisible: block.creativeVisible, icon: blockIcon(block.id),
  ...(block.armor ? {armor:block.armor} : {}),
  ...(block.itemTexture ? { model: 'flat', display: block.itemModel, texture: block.itemTexture, spriteDepth: block.itemSpriteDepth } : {}) });
for (const block of BLOCK_TYPES.values()) if (block.inventoryItem !== false) registerBlockItem(block);
onBlockTypeRegistered(block => { if (block.inventoryItem !== false) registerBlockItem(block); });
for (const [wood, name] of WOOD_FAMILIES) {
  const id = wood + '.boat';
  registerItem({ id, name:name + ' Boat', maxStack:1, model:'flat', display:'item', texture:id, icon:textureIcon(id),
    use:'boat', wood, creativeCategory:'functional', creativeKind:'boat', creativeMaterial:wood });
}
registerItem({ id: 'stick', name: 'Stick', maxStack: 64, block: false, model: 'flat', display: 'handheld', texture: 'stick', color: '#ab8052', icon: textureIcon('stick') });
registerItem({ id:'cocoa.beans', name:'Cocoa Beans', maxStack:64, model:'flat', display:'generated', use:'plant.cocoa',
  texture:'cocoa.beans', icon:textureIcon('cocoa.beans'), creativeCategory:'nature' });
for (const [id,name,hunger,saturation,color] of [
  ['potato','Potato',1,.6,'#c09c5b'], ['baked.potato','Baked Potato',5,6,'#af7949'],
  ['cookie','Cookie',2,.4,'#d5a260'], ['bread','Bread',5,6,'#c78e3a'], ['raw.beef','Raw Beef',3,1.8,'#b75058'], ['steak','Steak',8,12.8,'#885539'],
  ['raw.mutton','Raw Mutton',2,1.2,'#c8757f'], ['cooked.mutton','Cooked Mutton',6,9.6,'#a8694d'],
  ['rotten.flesh','Rotten Flesh',4,.8,'#916246'],
  ['raw.porkchop','Raw Porkchop',3,1.8,'#ee8f9c'], ['cooked.porkchop','Cooked Porkchop',8,12.8,'#a96b3e'],
]) registerItem({ id,name,maxStack:64,block:false,model:'flat',display:'item',texture:id,
  color,icon:textureIcon(id),creativeCategory:'materials',creativeKind:'food',food:Object.freeze({hunger,saturation}) });
for (const [id, name, maxStack] of [['bucket', 'Bucket', 16], ['water.bucket', 'Water Bucket', 1], ['lava.bucket','Lava Bucket',1], ['milk.bucket','Milk Bucket',1]]) registerItem({
  id, name, maxStack, block: false, model: 'flat', display: 'item', texture: id, creativeCategory: 'functional',
  creativeKind: 'bucket', creativeMaterial: id === 'bucket' ? 'empty' : id.split('.')[0],
  ...(id === 'milk.bucket' ? { food: { drink: true } } : { use: 'bucket', useOnMob: id === 'bucket' }), icon: textureIcon(id),
});
for (const item of [
  { id: 'carrot', name: 'Carrot', color: '#ed822b', food: Object.freeze({ hunger: 3, saturation: 3.6 }), creativeKind: 'food', useOnMob: true },
  { id: 'bone', name: 'Bone', color: '#e7dbc8' },
  { id: 'bone.meal', name: 'Bone Meal', color: '#e9dccd', use: 'fertilize' },
]) registerItem({ ...item, maxStack: 64, block: false, model: 'flat', display: 'item', texture: item.id, icon: textureIcon(item.id) });
for (const [id,name,maxStack,extras] of [
  ['egg','Egg',16,{use:'throw'}],['snowball','Snowball',16,{use:'throw'}],['ender.pearl','Ender Pearl',16,{use:'throw'}],
  ['pumpkin.seeds','Pumpkin Seeds',64,{useOnMob:true}],['melon.seeds','Melon Seeds',64,{useOnMob:true}],
  ['raw.chicken','Raw Chicken',64,{food:{hunger:2,saturation:1.2,hungerChance:.3}}],
  ['cooked.chicken','Cooked Chicken',64,{food:{hunger:6,saturation:7.2}}],
  ['spider.eye','Spider Eye',64,{food:{hunger:2,saturation:3.2,poisonTicks:100}}],
  ['melon.slice','Melon Slice',64,{food:{hunger:2,saturation:1.2}}],
  ['pumpkin.pie','Pumpkin Pie',64,{food:{hunger:8,saturation:4.8}}],['apple','Apple',64,{food:{hunger:4,saturation:2.4}}],
  ['paper','Paper',64],['sugar','Sugar',64],['glistering.melon.slice','Glistering Melon Slice',64],
  ['iron.nugget','Iron Nugget',64],['gold.nugget','Gold Nugget',64],['chain','Chain',64],
]) registerItem({id,name,maxStack,model:'flat',display:'item',texture:id,icon:textureIcon(id),creativeCategory:'materials',...extras});
for (const [dyeColor, color] of Object.entries(DYE_COLORS)) {
  const id = dyeColor + '.dye';
  registerItem({ id, name: colorName(dyeColor) + ' Dye', color, maxStack: 64, model: 'flat', display: 'item',
    texture: id, icon: textureIcon(id), creativeCategory: 'materials', creativeKind: 'dye', tags: ['dyes'], dyeColor, useOnMob: true });
}
for (const [id, name, maxStack, extra] of [
  ['flint','Flint',64], ['gunpowder','Gunpowder',64], ['flint.and.steel','Flint and Steel',1,{durability:64, durabilityOffset:0, creativeCategory:'tools',use:'light',useOnMob:true}],
  ['wheat.seeds','Wheat Seeds',64,{useOnMob:true}], ['wheat','Wheat',64,{useOnMob:true}], ['leather','Leather',64],
]) registerItem({ id, name, maxStack, model:'flat', display:'item', texture:id, icon:textureIcon(id), creativeCategory:'materials', ...extra });
for (const [id,name] of [['bow','Bow'],['arrow','Arrow'],['string','String'],['feather','Feather']]) {
  const bow = id === 'bow';
  registerItem({id,name,maxStack:bow?1:64,model:'flat',display:'item',texture:id,icon:textureIcon(id),
    creativeCategory:bow?'tools':'materials', ...(bow ? {durability:384,durabilityOffset:0,use:'bow'} : {})});
}
for (const item of TEMPLE_ITEMS) registerItem({ ...item, maxStack:1, model:'flat', display:'item', icon:textureIcon(item.texture), creativeCategory:'materials' });
export const HOTBAR = Array.from({ length: 9 }, (_, i) => i);
for(const [,name,color,,,id] of MINERALS)registerItem({id,name,color,maxStack:64,model:'flat',display:'item',texture:id,icon:textureIcon(id),creativeKind:'mineral',creativeCategory:'materials'});
for (const ingredient of NETHER_INGREDIENTS) registerItem({
  ...ingredient, maxStack: 64, block: false, model: 'flat', display: 'item',
  texture: ingredient.id, icon: textureIcon(ingredient.id), creativeCategory: 'materials',
});
for(const definition of TOOL_DEFINITIONS.values())registerItem({...definition,icon:textureIcon(definition.texture)});
for (const definition of ARMOR_ITEMS) registerItem({ ...definition, icon: textureIcon(definition.id) });
export const MAIN = Array.from({ length: 27 }, (_, i) => i + 9);
export const STORAGE = [...HOTBAR, ...MAIN];
export const ARMOR = ['head', 'chest', 'legs', 'feet'];
export const OFFHAND = 40;
export const CRAFT_START = 41, CRAFT_OUTPUT = 50;
export const FURNACE_INPUT = 51, FURNACE_FUEL = 52, FURNACE_OUTPUT = 53;
export const CHEST_START = 54;
export const copyStack = stack => stack ? { ...stack } : null;
export const quantity = count => typeof count === 'bigint' ? count : BigInt(count);

export class PlayerInventory {
  constructor({ onDrop = () => {} } = {}) {
    this.slots = Array(50).fill(null);
    this.cursor = null;
    this.selected = 0;
    this.onDrop = onDrop;
    this.listeners = new Set();
    this.crafting = new CraftingSession(this, { items: ITEMS, storage: STORAGE, start: CRAFT_START });
    this.furnace = null;
    this.chest = null;
    this.rightClickHand = 0;
    this.rightClickMainId = this.rightClickOffId = null;
    this.subscribe(() => {
      const main = this.mainHand?.id ?? null, off = this.offhand?.id ?? null;
      if (main === this.rightClickMainId && off === this.rightClickOffId) return;
      this.rightClickMainId = main;
      this.rightClickOffId = off;
      this.rightClickHand = ITEMS.get(main)?.use ? 1 : ITEMS.get(off)?.use ? -1 : 0;
    });
  }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  changed() { this.crafting.refresh(); this.furnace?.changed(); this.chest?.changed(); for (const fn of this.listeners) fn(); }
  isSlot(index) { return Number.isInteger(index) && index >= 0 && (index < 41 || this.crafting.active && this.crafting.indices.includes(index)
    || this.furnace && index >= FURNACE_INPUT && index <= FURNACE_OUTPUT
    || this.chest && index >= CHEST_START && index < CHEST_START+this.chest.size); }
  get chestIndices() { return Array.from({length:this.chest?.size??0},(_,i)=>CHEST_START+i); }
  accepts(index, id) {
    const item = ITEMS.get(id);
    if (index === FURNACE_OUTPUT) return false;
    if (index === FURNACE_FUEL) return Boolean(this.furnace && item && FUELS.has(id));
    if (index === FURNACE_INPUT) return Boolean(this.furnace && item);
    return Boolean(item && this.isSlot(index) && (index < 36 || index === OFFHAND || index >= CRAFT_START || (item.armor?.gearSlot ?? item.armor) === ARMOR[index - 36]));
  }
  capacity(id, indices = STORAGE, data = {}) {
    const item = ITEMS.get(id);
    const incoming={...data,id};
    const offhand = indices === STORAGE && sameStack(this.offhand,incoming) ? item.maxStack - this.offhand.count : 0;
    return item ? offhand + indices.reduce((sum, i) => sum + (this.accepts(i, id) && (!this.slots[i] || sameStack(this.slots[i],incoming))
      ? item.maxStack - (this.slots[i]?.count ?? 0) : 0), 0) : 0;
  }
  insert(id, count, indices = STORAGE, data = {}) {
    let remaining = quantity(count);
    if (!ITEMS.has(id) || remaining < 0n) throw new Error('Invalid item stack');
    const partials = indices === STORAGE ? [this.selected, OFFHAND, ...STORAGE.filter(i => i !== this.selected)] : indices;
    for (const empty of [false, true]) for (const i of empty ? indices : partials) {
      if (!remaining) break;
      const stack = this.slots[i];
      if (!this.accepts(i, id) || (empty ? Boolean(stack) : !sameStack(stack,{...data,id}))) continue;
      const amount = Number(remaining < BigInt(ITEMS.get(id).maxStack - (stack?.count ?? 0))
        ? remaining : BigInt(ITEMS.get(id).maxStack - (stack?.count ?? 0)));
      if (amount) { this.slots[i] = { ...data,id, count: (stack?.count ?? 0) + amount }; remaining -= BigInt(amount); }
    }
    this.changed();
    return remaining;
  }
  select(index) { this.selected = (index + 9) % 9; this.changed(); }
  get mainHand() { return this.slots[this.selected]; }
  get offhand() { return this.slots[OFFHAND]; }
  handSlot(hand) { return hand === 1 ? this.selected : hand === -1 ? OFFHAND : null; }
  holds({ hand, slot, stack, item }) {
    return this.handSlot(hand) === slot && this.slots[slot] === stack && stack.id === item.id && stack.count > 0;
  }
  consumeSelected() { return this.consumeSlot(this.selected); }
  consumeSlot(index) {
    const stack = this.slots[index];
    if (!stack) return false;
    if (--stack.count === 0) this.slots[index] = null;
    this.changed(); return true;
  }
  click(index, button = 0) {
    const stack = this.slots[index];
    if (index === FURNACE_OUTPUT && this.cursor) {
      if (!stack || stack.id !== this.cursor.id) return;
      const n = Math.min(button === 2 ? 1 : stack.count, ITEMS.get(stack.id).maxStack - this.cursor.count);
      if (n > 0) { this.cursor.count += n; stack.count -= n; if (!stack.count) this.slots[index] = null; this.changed(); }
      return;
    }
    if (!this.cursor) {
      if (!stack) return;
      const count = button === 2 ? Math.ceil(stack.count / 2) : stack.count;
      this.cursor = { ...stack, count };
      stack.count -= count;
      if (!stack.count) this.slots[index] = null;
    } else if (this.accepts(index, this.cursor.id)) {
      if (!stack || sameStack(stack,this.cursor)) {
        const amount = Math.min(button === 2 ? 1 : this.cursor.count, ITEMS.get(this.cursor.id).maxStack - (stack?.count ?? 0));
        this.slots[index] = { ...this.cursor, count: (stack?.count ?? 0) + amount };
        this.cursor.count -= amount;
        if (!this.cursor.count) this.cursor = null;
      } else [this.slots[index], this.cursor] = [this.cursor, stack];
    }
    this.changed();
  }
  dragPlan(indices, button) {
    const plan = new Map();
    if (!this.cursor) return plan;
    const eligible = [...new Set(indices)].filter(i => this.accepts(i, this.cursor.id)
      && (!this.slots[i] || sameStack(this.slots[i],this.cursor)) && (this.slots[i]?.count ?? 0) < ITEMS.get(this.cursor.id).maxStack);
    const share = button === 2 ? 1 : Math.floor(this.cursor.count / (eligible.length || 1));
    let left = this.cursor.count;
    for (const i of eligible) {
      const count = Math.min(share, left, ITEMS.get(this.cursor.id).maxStack - (this.slots[i]?.count ?? 0));
      if (count) { plan.set(i, count); left -= count; }
    }
    return plan;
  }
  drag(indices, button) {
    for (const [i, count] of this.dragPlan(indices, button)) {
      this.slots[i] = { ...this.cursor, count: (this.slots[i]?.count ?? 0) + count };
      this.cursor.count -= count;
    }
    if (this.cursor?.count === 0) this.cursor = null;
    this.changed();
  }
  shift(index) {
    const stack = this.slots[index];
    if (!stack) return;
    let target = index < 9 ? MAIN : index < 36 ? HOTBAR : STORAGE;
    if (!this.furnace && !this.chest && index < 36) {
      const armor = ITEMS.get(stack.id)?.armor;
      const equipment = 36 + ARMOR.indexOf(armor?.gearSlot);
      if (armor && !this.slots[equipment] && this.accepts(equipment, stack.id)) {
        this.slots[equipment] = stack; this.slots[index] = null; this.changed(); return;
      }
    }
    if (this.furnace && index < 36) {
      if (SMELTING.has(stack.id)) target = [FURNACE_INPUT]; else if (FUELS.has(stack.id)) target = [FURNACE_FUEL];
    }
    if (this.chest && index < CHEST_START) target = this.chestIndices;
    const remaining = this.insert(stack.id, stack.count, target, stack);
    this.slots[index] = remaining ? { ...stack, count: Number(remaining) } : null;
    this.changed();
  }
  shiftMatching(id, fromHotbar, fromCraft = false) {
    for (const i of fromCraft ? this.crafting.indices : fromHotbar ? HOTBAR : MAIN) if (this.slots[i]?.id === id) this.shift(i);
  }
  collect(id = this.cursor?.id) {
    if (!id || (this.cursor && this.cursor.id !== id)) return;
    for (const i of [...STORAGE, OFFHAND, 36, 37, 38, 39, ...(this.crafting.active ? this.crafting.indices : []),
      ...(this.furnace ? [FURNACE_INPUT, FURNACE_FUEL, FURNACE_OUTPUT] : []), ...this.chestIndices]) {
      const stack = this.slots[i];
      if (stack?.id !== id) continue;
      if(!this.cursor)this.cursor={...stack,count:0};
      if(!sameStack(stack,this.cursor))continue;
      const amount = Math.min(stack.count, ITEMS.get(id).maxStack - this.cursor.count);
      this.cursor.count += amount; stack.count -= amount;
      if (!stack.count) this.slots[i] = null;
    }
    if (!this.cursor?.count) this.cursor = null;
    this.changed();
  }
  swap(a, b) {
    if (!this.isSlot(a) || !this.isSlot(b)) return false;
    const left = this.slots[a], right = this.slots[b];
    if ((left && !this.accepts(b, left.id)) || (right && !this.accepts(a, right.id))) return false;
    [this.slots[a], this.slots[b]] = [right, left]; this.changed(); return true;
  }
  drop(index, whole = false) {
    const stack = this.slots[index];
    if (!stack) return;
    const count = whole ? stack.count : 1;
    this.onDrop({ ...stack, count }); stack.count -= count;
    if (!stack.count) this.slots[index] = null;
    this.changed();
    return true;
  }
  dropCursor(whole = false) {
    if (!this.cursor) return;
    const count = whole ? this.cursor.count : 1;
    this.onDrop({ ...this.cursor, count }); this.cursor.count -= count;
    if (!this.cursor.count) this.cursor = null;
    this.changed();
  }
  close() {
    this.closeFurnace();
    this.closeChest();
    this.crafting.end();
    if (this.cursor) {
      const { id, count } = this.cursor;
      const remainder = this.insert(id, count, STORAGE, this.cursor);
      if (remainder) this.onDrop({ ...this.cursor, id, count: remainder });
      this.cursor = null;
    }
    this.changed();
  }
  dropCarried(onDrop = this.onDrop) {
    // Slot 50 is a computed crafting result; 51+ belong to the open furnace.
    // Clear ownership before notifying listeners or emitting any world items.
    const stacks = this.slots.slice(0,50).filter(Boolean).map(copyStack);
    if (this.cursor) stacks.push(copyStack(this.cursor));
    for (let i=0;i<50;i++) this.slots[i] = null;
    this.cursor = null; this.changed();
    for (const stack of stacks) onDrop(stack);
  }
  save() {return {slots:this.slots.slice(0,50).map(copyStack),cursor:copyStack(this.cursor),selected:this.selected};}
  load(data) {
    this.closeFurnace();this.closeChest();this.crafting.active=false;this.cursor=null;this.slots=Array(50).fill(null);
    const overflow=[];
    const read=stack=>{
      if(!ITEMS.has(stack?.id)||!Number.isSafeInteger(stack.count)||stack.count<=0)return null;
      const cap=ITEMS.get(stack.id).maxStack,n=Math.min(cap,stack.count),copy={...stack,count:n};
      if(stack.count>n)overflow.push({...copy,count:stack.count-n});
      return copy;
    };
    for(let i=0;i<50;i++)this.slots[i]=read(data.slots?.[i]);
    this.cursor=read(data.cursor);this.selected=Number.isInteger(data.selected)?Math.max(0,Math.min(8,data.selected)):0;
    this.crafting.end();
    for(const stack of overflow){const left=this.insert(stack.id,stack.count,STORAGE,stack);if(left)this.onDrop({...stack,count:left});}
    this.changed();
  }
  openFurnace(entity) {
    this.closeChest(); this.closeFurnace(); this.crafting.end(); this.furnace = entity;
    for (let n = 0; n < 3; n++) Object.defineProperty(this.slots, FURNACE_INPUT + n, {
      configurable: true, enumerable: true, get: () => entity.slots[n], set: value => { entity.slots[n] = value; },
    });
    this.changed();
  }
  closeFurnace() {
    if (!this.furnace) return;
    for (let n = FURNACE_INPUT; n <= FURNACE_OUTPUT; n++) delete this.slots[n];
    this.slots.length = 50; this.furnace = null;
  }
  openChest(chest) {
    this.closeFurnace(); this.closeChest(); this.crafting.end(); this.chest = chest;
    for (let i=0; i<chest.size; i++) Object.defineProperty(this.slots,CHEST_START+i,{
      configurable:true, enumerable:true, get:()=>chest.slot(i), set:stack=>chest.setSlot(i,stack),
    });
    this.changed();
  }
  closeChest() {
    if (!this.chest) return;
    this.chest = null;
    this.slots.length = 50;
  }
  takeFurnaceOutputTo(index) {
    const out = this.furnace?.slots[2], target = this.slots[index];
    if (!out || !this.accepts(index, out.id) || target && target.id !== out.id) return false;
    const n = Math.min(out.count, ITEMS.get(out.id).maxStack - (target?.count ?? 0)); if (!n) return false;
    this.slots[index] = { id: out.id, count: (target?.count ?? 0) + n }; out.count -= n;
    if (!out.count) this.furnace.slots[2] = null; this.changed(); return true;
  }
  fillFurnaceInput(maximum = false, recipe = SMELTING.get('sand')) {
    const entity = this.furnace; if (!entity || !recipe) return { ok: false, reason: 'No furnace is open.' };
    const slots = this.slots.map(copyStack), old = copyStack(entity.slots[0]);
    const available = STORAGE.reduce((n, i) => n + (slots[i]?.id === recipe.input ? slots[i].count : 0), old?.id === recipe.input ? old.count : 0);
    if (!available) return { ok: false, reason: `Missing ${ITEMS.get(recipe.input).name}.` };
    const count = maximum ? Math.min(64, available) : 1; let need = count;
    if (old?.id === recipe.input) { const n = Math.min(need, old.count); need -= n; old.count -= n; }
    for (const i of STORAGE) if (slots[i]?.id === recipe.input && need) { const n = Math.min(need, slots[i].count); need -= n; slots[i].count -= n; if (!slots[i].count) slots[i] = null; }
    if (old?.count && insertItemStacks(slots, STORAGE, old, ITEMS)) return { ok: false, reason: 'Not enough inventory space to move the old input.' };
    for (const i of STORAGE) this.slots[i] = slots[i]; entity.slots[0] = { id: recipe.input, count }; this.changed(); return { ok: true };
  }
  pick(id, { creative = false } = {}) {
    if (!ITEMS.has(id)) return false;
    let index = HOTBAR.find(i => this.slots[i]?.id === id);
    if (index !== undefined) { this.select(index); return true; }
    if (creative) {
      index = HOTBAR.find(i => !this.slots[i]) ?? this.selected;
      const displaced = this.slots[index]; this.slots[index] = null;
      if (displaced) {
        const remaining = this.insert(displaced.id, displaced.count, MAIN, displaced);
        if (remaining) this.onDrop({ ...displaced, count: remaining });
      }
      this.slots[index] = { id, count: 1 }; this.select(index); return true;
    }
    index = MAIN.find(i => this.slots[i]?.id === id);
    return index !== undefined ? this.swap(index, this.selected) : false;
  }
}
