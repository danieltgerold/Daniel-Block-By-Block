import { FACES } from './world-light.js';
import { blockBoxes, fullCube } from './block-shapes.js';

const key = (x, y, z) => x + ',' + y + ',' + z;
const sample = (box, axis, face) => {
  const a = (axis + 1) % 3, b = (axis + 2) % 3;
  return box[axis] <= face && box[axis + 3] >= face && box[a] <= .25 && box[a + 3] >= .75 && box[b] <= .25 && box[b + 3] >= .75;
};
export function sturdyFace(world, x, y, z, dx, dy, dz) {
  const block = world.blockAt(x, y, z);
  if (fullCube(block)) return true;
  const axis = dx ? 0 : dy ? 1 : 2, face = dx + dy + dz > 0 ? 1 : 0;
  return blockBoxes(block, 'selection', world).some(box => block.definition.solid && sample(box, axis, face));
}
export const torchSupported = (world, { x, y, z, state }) => {
  const [dx, dy, dz] = FACES[state.face ?? 2] ?? FACES[2];
  return sturdyFace(world, x - dx, y - dy, z - dz, dx, dy, dz);
};
export const torchBehavior = Object.freeze({
  neighborChanged(world, block) {
    if (!world.loading && !torchSupported(world, block)) world.destroyBlock(block.x, block.y, block.z);
  },
});
export const lavaBehavior = Object.freeze({
  randomTick(world, block, random) {
    if (random() >= .3) return;
    for (let attempt = 0; attempt < 3; attempt++) {
      const x = block.x + Math.floor(random() * 3) - 1;
      const z = block.z + Math.floor(random() * 3) - 1;
      const y = block.y + 1 + Math.floor(random() * 2);
      if (FACES.some(([dx, dy, dz]) => fuelAt(world, x + dx, y + dy, z + dz))) world.fire.ignite(x, y, z);
    }
  },
});
const fuelAt = (world, x, y, z) => world.blockAt(x, y, z)?.definition.flammability;
const eternal = (world, x, y, z) => world.blockIdAt(x, y - 1, z) === 'netherrack';

export class FireSystem {
  constructor(world) { this.world = world; this.time = 0; this.pending = new Map(); this.due = new Map(); }
  canStay(x, y, z) {
    return sturdyFace(this.world, x, y - 1, z, 0, 1, 0)
      || FACES.some(([dx, dy, dz]) => fuelAt(this.world, x + dx, y + dy, z + dz));
  }
  ignite(x, y, z, age = 0) {
    return !this.world.hasBlock(x, y, z) && this.canStay(x, y, z) && this.world.setBlock(x, y, z, 'fire', { age });
  }
  changed(x, y, z, id) {
    const name = key(x, y, z), old = this.pending.get(name);
    if (id !== 'fire') {
      if (old !== undefined) { this.due.get(old)?.delete(name); this.pending.delete(name); }
      return;
    }
    if (old !== undefined) return;
    const time = this.time + 30 + Math.floor(this.world.random() * 10);
    this.pending.set(name, time);
    if (!this.due.has(time)) this.due.set(time, new Map());
    this.due.get(time).set(name, [x, y, z]);
  }
  tick() {
    const batch = this.due.get(++this.time);
    if (!batch) return;
    this.due.delete(this.time);
    for (const [name, [x, y, z]] of batch) {
      this.pending.delete(name);
      if (this.world.blockIdAt(x, y, z) !== 'fire') continue;
      this.update(x, y, z);
    }
  }
  update(x, y, z) {
    const world = this.world, random = world.random, oldAge = world.blockStateAt(x, y, z).age;
    const age = Math.min(15, oldAge + 1 + Number(random() < .33));
    const hasFuel = FACES.some(([dx, dy, dz]) => fuelAt(world, x + dx, y + dy, z + dz));
    if (!eternal(world, x, y, z) && (!this.canStay(x, y, z) || !hasFuel && age > 7 || age === 15 && random() < .22)) {
      world.setBlock(x, y, z, null);
      return;
    }
    world.setBlock(x, y, z, 'fire', { age });
    this.changed(x, y, z, 'fire');

    for (const [dx, dy, dz] of FACES) {
      const fx = x + dx, fy = y + dy, fz = z + dz;
      const fuel = fuelAt(world, fx, fy, fz);
      if (!fuel || random() * (dy ? 250 : 300) >= fuel.burn) continue;
      const block = world.blockAt(fx, fy, fz);
      if (block.id === 'tnt') { world.explosions.prime(fx, fy, fz); continue; }
      if (block.definition.collisionShape === 'door') world.removeDoor(block);
      else world.setBlock(fx, fy, fz, null);
      if (random() * (age + 10) < 5) this.ignite(fx, fy, fz, age);
    }
    for (let i = 0; i < 6; i++) {
      const ax = x + Math.floor(random() * 3) - 1, ay = y + Math.floor(random() * 6) - 1, az = z + Math.floor(random() * 3) - 1;
      if (world.hasBlock(ax, ay, az)) continue;
      const encouragement = Math.max(...FACES.map(([dx, dy, dz]) => fuelAt(world, ax + dx, ay + dy, az + dz)?.spread ?? 0));
      if (encouragement && random() * (100 + Math.max(0, ay - y - 1) * 100) < encouragement * 2 / (age + 2)) this.ignite(ax, ay, az, age);
    }
  }
  touches(min, max) {
    if (!this.pending.size) return false;
    const low = [min.x,min.y,min.z].map(Math.floor), high = [max.x,max.y,max.z];
    if (high.reduce((volume, edge, i) => volume * (edge - low[i]), 1) > 256
      || ![...low, ...high.map(Math.ceil)].every(Number.isSafeInteger)) {
      for (const id of this.pending.keys()) {
        const coords = id.split(',').map(Number);
        if (coords.every((v, i) => v < high[i] && v >= low[i])) return true;
      }
      return false;
    }
    for (let x = Math.floor(min.x); x < max.x; x++) for (let y = Math.floor(min.y); y < max.y; y++) for (let z = Math.floor(min.z); z < max.z; z++) {
      if (this.pending.has(key(x, y, z))) return true;
    }
    return false;
  }
}
