export const CHEST_SIZE = 27;
export const CHEST_BOUNDS = [1/16,0,1/16,15/16,14/16,15/16];
const key = ({x,y,z}) => `${x},${y},${z}`;

export class Chest {
  constructor(at = {}, facing = 'north', saved = {}) {
    this.at = at;
    this.facing = facing;
    this.slots = Array.from({length:CHEST_SIZE}, (_, i) => saved.slots?.[i] ? {...saved.slots[i]} : null);
    this.partner = saved.partner ?? null;
    this.listeners = new Set();
    this.removed = false;
  }
  subscribe(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  changed() { for (const listener of this.listeners) listener(); }
  toJSON() { return { slots:this.slots.map(stack => stack && {...stack}), partner:this.partner }; }
}

export class ChestView {
  constructor(halves) {
    this.halves = halves;
    this.size = halves.length * CHEST_SIZE;
  }
  get removed() { return this.halves.some(half => half.removed); }
  slot(index) { return this.halves[Math.floor(index / CHEST_SIZE)].slots[index % CHEST_SIZE]; }
  setSlot(index, stack) { this.halves[Math.floor(index / CHEST_SIZE)].slots[index % CHEST_SIZE] = stack; }
  changed() { for (const half of this.halves) half.changed(); }
  subscribe(listener) {
    const remove = this.halves.map(half => half.subscribe(listener));
    return () => remove.forEach(unsubscribe => unsubscribe());
  }
  snapshot() { return this.halves.flatMap(half => half.toJSON().slots); }
  update(slots) {
    for (let i=0; i<this.size; i++) this.setSlot(i, slots[i] ?? null);
    this.changed();
  }
  static fromSlots(slots) {
    const halves = [];
    for (let start=0; start<slots.length; start+=CHEST_SIZE) {
      halves.push(new Chest({},'north',{slots:slots.slice(start,start+CHEST_SIZE)}));
    }
    return new ChestView(halves);
  }
}

export class Chests {
  constructor(world) { this.world = world; this.byCell = new Map(); }
  get(at) { return this.byCell.get(key(at)); }
  neighbor(chest, sign) {
    const {x,y,z} = chest.at, runsAlongX = chest.facing === 'north' || chest.facing === 'south';
    const other = this.get({x:x+(runsAlongX?sign:0), y, z:z+(runsAlongX?0:sign)});
    return other?.facing === chest.facing ? other : null;
  }
  pair(chest) {
    if (chest.partner !== null) return;
    for (const sign of [-1,1]) {
      const other = this.neighbor(chest,sign);
      if (other?.partner !== null) continue;
      chest.partner = sign; other.partner = -sign;
      break;
    }
  }
  unpair(chest) {
    if (chest.partner === null) return;
    const other = this.neighbor(chest,chest.partner);
    if (other?.partner === -chest.partner) other.partner = null;
    chest.partner = null;
    other?.changed();
  }
  place(at, facing, pair) {
    let chest = this.get(at);
    if (!chest) { chest = new Chest(at,facing); this.byCell.set(key(at),chest); }
    else if (chest.facing !== facing) { this.unpair(chest); chest.facing = facing; }
    if (pair) this.pair(chest);
    return chest;
  }
  remove(at, spill) {
    const chest = this.get(at);
    if (!chest) return;
    this.byCell.delete(key(at));
    chest.removed = true;
    this.unpair(chest);
    const stacks = chest.slots.splice(0,CHEST_SIZE,...Array(CHEST_SIZE).fill(null));
    if (spill) for (const stack of stacks) if (stack) {
      this.world.emitDrop(stack,{x:at.x+.5,y:at.y+.4,z:at.z+.5},{retainContents:true});
    }
    chest.changed();
  }
  restorePairs() {
    for (const chest of this.byCell.values()) {
      if (chest.partner !== null && this.neighbor(chest,chest.partner)?.partner !== -chest.partner) chest.partner = null;
    }
  }
  open(at) {
    const chest = this.get(at);
    if (!chest) return null;
    const other = chest.partner !== null && this.neighbor(chest,chest.partner);
    const halves = other ? chest.partner < 0 ? [other,chest] : [chest,other] : [chest];
    return this.covered(halves) ? null : new ChestView(halves);
  }
  covered(halves) {
    return halves.some(({at:{x,y,z}}) => this.world.blockAt(x,y+1,z)?.definition.solid);
  }
  canUse(view, eye, reach) {
    if (view.removed || this.covered(view.halves)) return false;
    const [first,second] = view.halves;
    if (second ? first.partner!==1 || this.neighbor(first,1)!==second : first.partner!==null) return false;
    return view.halves.some(({at}) => {
      const [x0,y0,z0,x1,y1,z1] = CHEST_BOUNDS;
      const dx = Math.max(at.x+x0-eye.x,0,eye.x-at.x-x1);
      const dy = Math.max(at.y+y0-eye.y,0,eye.y-at.y-y1);
      const dz = Math.max(at.z+z0-eye.z,0,eye.z-at.z-z1);
      return Math.hypot(dx,dy,dz) <= reach;
    });
  }
  clear() {
    for (const chest of this.byCell.values()) { chest.removed = true; chest.changed(); }
    this.byCell.clear();
  }
}
