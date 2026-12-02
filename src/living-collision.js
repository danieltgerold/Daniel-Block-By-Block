import { playerBounds } from './voxel-world.js';

const axes = ['x', 'y', 'z'];
const cell = value => Math.floor(value / 2);
const key = (x, z) => x + ',' + z;
const overlaps = (a, b) => axes.every(axis => a.min[axis] < b.max[axis] && a.max[axis] > b.min[axis]);

// Resolve the pairs from a single snapshot so iteration order cannot change
// which neighbors overlap. Block collision clips the queued horizontal nudges.
export function pushLivingEntities(world, mobs, players) {
  const buckets = new Map();
  const actors = mobs.filter(mob => mob.alive && !mob.riding).map(mob => ({
    entity: mob, id: mob.id, half: mob.width / 2, height: mob.height, bounds: mob.bounds, dx: 0, dz: 0,
  }));
  for (const actor of actors) {
    const { x, z } = actor.entity, name = key(cell(x), cell(z));
    if (!buckets.has(name)) buckets.set(name, []);
    buckets.get(name).push(actor);
  }
  const pair = (a, b) => {
    if (!overlaps(a.bounds, b.bounds)) return;
    let x = a.entity.x - b.entity.x, z = a.entity.z - b.entity.z;
    let length = Math.hypot(x, z);
    if (length < 1e-8) {
      const angle = (a.id * 19 + b.id * 11) % 64 * Math.PI / 32;
      x = Math.cos(angle); z = Math.sin(angle); length = 1;
    }
    const xx = x / length * .04, zz = z / length * .04;
    a.dx += xx; a.dz += zz; b.dx -= xx; b.dz -= zz;
  };
  for (const actor of actors) {
    const x = cell(actor.entity.x), z = cell(actor.entity.z);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      for (const neighbor of buckets.get(key(x + dx, z + dz)) ?? []) if (neighbor.id > actor.id) pair(actor, neighbor);
    }
  }
  const occupants=Array.isArray(players) ? players : players ? [players] : [];
  for (const player of occupants) {
    if (player.riding) continue;
    const half = .3 * player.size, height = (player.crouching ? 1.5 : 1.8) * player.size;
    const bounds = playerBounds(player, half, height);
    const local = { entity: player, id: 0, half, height, bounds, dx: 0, dz: 0 };
    const x0 = cell(bounds.min.x - .5), x1 = cell(bounds.max.x + .5);
    const z0 = cell(bounds.min.z - .5), z1 = cell(bounds.max.z + .5);
    if ((x1 - x0 + 1) * (z1 - z0 + 1) > 64 || ![x0,x1,z0,z1].every(Number.isSafeInteger)) {
      for (const bucket of buckets.values()) for (const other of bucket) pair(local, other);
    } else for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      for (const other of buckets.get(key(x, z)) ?? []) pair(local, other);
    }
    actors.push(local);
  }
  for (const actor of actors) {
    const { dx, dz, entity, half, height } = actor, length = Math.hypot(dx, dz);
    if (!length) continue;
    const ratio = Math.min(1, .05 / length);
    const move = world.moveRaw(entity, { x: dx * ratio, y: 0, z: dz * ratio }, half, height);
    entity.x = move.x; entity.z = move.z;
    entity.grounded = move.grounded;
  }
}
