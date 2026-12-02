import { ITEMS, HOTBAR, MAIN, OFFHAND, itemRegistryVersion } from './inventory.js';
import { buildCreativeCatalog } from './creative-categories.js';

export { CREATIVE_CATEGORIES } from './creative-categories.js';

let registrySize = -1, registryVersion = -1;
let catalog;
function currentCatalog() {
  if (registrySize !== ITEMS.size || registryVersion !== itemRegistryVersion) {
    catalog = buildCreativeCatalog(ITEMS.values());
    registrySize = ITEMS.size;
    registryVersion = itemRegistryVersion;
  }
  return catalog;
}

// Catalog templates never own real stacks. All creative-only mutations are
// guarded here as well as in the UI; the same real inventory survives modes.
export class CreativeInventory {
  constructor(inventory, enabled) { this.inventory = inventory; this.enabled = enabled; }
  items(category = 'search', query = '') {
    const term = query.trim().toLowerCase();
    const items = currentCatalog().lists.get(category) ?? [];
    return term ? items.filter(item => `${item.name} ${item.id}`.toLowerCase().includes(term)) : items;
  }
  categoryLabels(id) { return currentCatalog().labels.get(id) ?? []; }
  click(id, button = 0, shift = false) {
    if (!this.enabled() || !currentCatalog().labels.has(id) || ![0, 1, 2].includes(button)) return false;
    const inv = this.inventory, cap = ITEMS.get(id).maxStack, cursor = inv.cursor;
    if (button === 1 && cursor) return false;
    if (!cursor) inv.cursor = { id, count: button === 1 || button === 0 && shift ? cap : 1 };
    else if (button === 2) { if (--cursor.count === 0) inv.cursor = null; }
    else if (cursor.id === id) cursor.count = shift ? cap : Math.min(cap, cursor.count + 1);
    else inv.cursor = null;
    inv.changed(); return true;
  }
  hotbar(id, index) {
    if (!this.enabled() || !currentCatalog().labels.has(id) || !HOTBAR.includes(index)) return false;
    this.inventory.slots[index] = { id, count: ITEMS.get(id).maxStack }; this.inventory.changed(); return true;
  }
  drop(id, whole = false) {
    if (!this.enabled() || !currentCatalog().labels.has(id)) return false;
    this.inventory.onDrop({ id, count: whole ? ITEMS.get(id).maxStack : 1 }); return true;
  }
  clone(index) {
    const inv = this.inventory, stack = inv.slots[index];
    if (!this.enabled() || index < 0 || index > OFFHAND || inv.cursor || !stack) return false;
    inv.cursor = { ...stack, count: ITEMS.get(stack.id).maxStack }; inv.changed(); return true;
  }
  fillPlan(indices) {
    const plan = new Map(), inv = this.inventory;
    if (!this.enabled() || !inv.cursor) return plan;
    for (const i of new Set(indices)) if (i >= 0 && i <= OFFHAND && inv.accepts(i, inv.cursor.id)
      && (!inv.slots[i] || inv.slots[i].id === inv.cursor.id)) {
      const count = ITEMS.get(inv.cursor.id).maxStack - (inv.slots[i]?.count ?? 0);
      if (count > 0) plan.set(i, count);
    }
    return plan;
  }
  fill(indices) {
    for (const [i, count] of this.fillPlan(indices)) this.inventory.slots[i] = { ...this.inventory.cursor, count: (this.inventory.slots[i]?.count ?? 0) + count };
    if (this.enabled()) this.inventory.changed();
  }
  remove(index) {
    if (!this.enabled() || !HOTBAR.includes(index)) return false;
    this.inventory.slots[index] = null; this.inventory.changed(); return true;
  }
  discardCursor(whole = true) {
    if (!this.enabled() || !this.inventory.cursor) return false;
    if (whole || --this.inventory.cursor.count === 0) this.inventory.cursor = null;
    this.inventory.changed(); return true;
  }
  destroy(all = false) {
    if (!this.enabled()) return false;
    if (all) for (const i of [...HOTBAR, ...MAIN, 36, 37, 38, 39, OFFHAND]) this.inventory.slots[i] = null;
    this.inventory.cursor = null; this.inventory.changed(); return true;
  }
}
