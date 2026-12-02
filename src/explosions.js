import { BLOCK_TYPES } from './block-types.js';
import { playerBounds } from './voxel-world.js';

const axes = ['x', 'y', 'z'];
const radius = .49;
const rayStep = .30;
const solidShapes = { solidOnly: true, collisionShapes: true };
const point = ({ x, y, z }) => ({ x, y, z });
export const BLAST_RAYS = [];
for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) {
  if (x > 0 && x < 15 && y > 0 && y < 15 && z > 0 && z < 15) continue;
  const dx = x / 15 * 2 - 1, dy = y / 15 * 2 - 1, dz = z / 15 * 2 - 1;
  const length = Math.hypot(dx, dy, dz);
  BLAST_RAYS.push([dx / length, dy / length, dz / length]);
}

function affectedBlocks(world, origin, power) {
  const cells = new Map(), affected = [];
  for (const [dx, dy, dz] of BLAST_RAYS) {
    let energy = power * (.7 + .6 * world.random());
    let { x, y, z } = origin;
    while (energy > 0) {
      const bx = Math.floor(x), by = Math.floor(y), bz = Math.floor(z), key = `${bx},${by},${bz}`;
      let cell = cells.get(key);
      if (cell === undefined) {
        const id = world.blockIdAt(bx, by, bz), definition = BLOCK_TYPES.get(id);
        cell = definition ? { x: bx, y: by, z: bz, id, definition } : null;
        cells.set(key, cell);
      }
      if (cell) {
        energy -= (cell.definition.blastResistance + .3) * rayStep;
        if (energy > 0 && !cell.affected && !cell.definition.unbreakable && cell.definition.collisionShape !== 'fluid') {
          cell.affected = true;
          affected.push(cell);
        }
      }
      energy -= .225;
      x += dx * rayStep; y += dy * rayStep; z += dz * rayStep;
    }
  }
  return affected;
}

function sampleAxis(min, max, centered) {
  const length = max - min;
  // Developer sizes can be enormous. Keep sampling bounded for those boxes.
  const step = 1 / Math.min(32, 2 * length + 1);
  const intervals = Math.floor(1 / step);
  const offset = centered ? (1 - intervals * step) / 2 : 0;
  return Array.from({ length: intervals + 1 }, (_, i) => min + length * (i * step) + offset);
}

export function blastExposure(world, bounds, origin) {
  const { min, max } = bounds;
  const xs = sampleAxis(min.x, max.x, true), ys = sampleAxis(min.y, max.y, false), zs = sampleAxis(min.z, max.z, true);
  let clear = 0;
  for (const x of xs) for (const y of ys) for (const z of zs) {
    const dx = origin.x - x, dy = origin.y - y, dz = origin.z - z;
    const length = Math.hypot(dx, dy, dz);
    if (length <= 1e-6 || !world.raycastRaw({ x, y, z }, { x: dx / length, y: dy / length, z: dz / length }, length - 1e-6, solidShapes)) clear++;
  }
  return clear / (xs.length * ys.length * zs.length);
}

const paired = block => ['door', 'bed'].includes(block.definition.collisionShape);

export class Explosions {
  constructor(world) {
    this.world = world;
    this.primed = new Set();
  }
  ownerKey(owner) {
    if (owner?.definition) return { mob: owner.id };
    if (owner?.networkId) return { playerId:owner.networkId };
    if (owner && owner === this.world.getPlayers?.()[0]) return { player: true };
    return null;
  }
  resolveOwner(key) {
    if(key?.playerId)return this.world.getPlayers?.().find(player=>player.networkId===key.playerId);
    return key?.player ? this.world.getPlayers?.()[0] : this.world.mobs.entities.find(mob => mob.id === key?.mob);
  }
  prime(x, y, z, { owner = null, chain = false } = {}) {
    const { world } = this;
    if (world.blockIdAt(x, y, z) !== 'tnt' || !world.setBlock(x, y, z, false)) return null;
    const at = { x: x + .5, y, z: z + .5 }, angle = world.random() * 2 * Math.PI;
    const fuse = chain ? 10 + Math.floor(world.random() * 20) : 80;
    const tnt = { ...at, previous: at, fuse, previousFuse: fuse, owner: this.ownerKey(owner),
      vx: .02 * Math.cos(angle), vy: .20, vz: .02 * Math.sin(angle) };
    this.primed.add(tnt);
    world.onFuse?.(at);
    return tnt;
  }
  tick(ready = [...this.primed]) {
    const { world } = this;
    for (const tnt of ready) {
      tnt.previous = point(tnt);
      tnt.previousFuse = tnt.fuse;
      const vy = tnt.vy - .04;
      const moved = world.moveRaw(tnt, { x: tnt.vx, y: vy, z: tnt.vz }, radius, radius * 2);
      Object.assign(tnt, point(moved));
      const landing = vy < 0 && moved.blocked.y;
      const drag = landing ? .98 * .70 : .98;
      tnt.vx = moved.blocked.x ? 0 : tnt.vx * drag;
      tnt.vz = moved.blocked.z ? 0 : tnt.vz * drag;
      tnt.vy = moved.blocked.y ? landing ? -vy * .98 * .5 : 0 : vy * .98;
      if (tnt.fuse === 0) {
        this.primed.delete(tnt);
        this.blast({ x: tnt.x, y: tnt.y + .98 / 16, z: tnt.z }, 4, { owner: this.resolveOwner(tnt.owner) });
      } else {
        if (tnt.fuse % 4 === 0) world.onTntSmoke?.({ x: tnt.x, y: tnt.y + 1, z: tnt.z });
        tnt.fuse--;
      }
    }
  }
  blast(origin, power, { owner = null, source = null, terrain = true } = {}) {
    const { world } = this, range = power * 2, nearby = [];
    const collect = (entity, type, bounds, eyeHeight, hits = nearby) => {
      const dx = entity.x - origin.x, dy = entity.y - origin.y, dz = entity.z - origin.z;
      if (Math.abs(dx) > range || Math.abs(dy) > range || Math.abs(dz) > range) return;
      const separation = Math.hypot(dx, dy, dz);
      if (separation > range) return;
      const impact = (1 - separation / range) * blastExposure(world, bounds(), origin);
      const eyeY = dy + eyeHeight;
      const length = Math.hypot(dx, eyeY, dz), factor = length ? impact / length : 0;
      const damage = Math.floor((impact * impact + impact) / 2 * 8 * range + 1);
      hits.push({ entity, type, damage, x: dx * factor, y: eyeY * factor, z: dz * factor, impact });
    };
    const players=world.getLivingPlayers?.() ?? (world.isPlayerAlive?.()===false ? [] : world.getPlayers?.()??[]);
    for(const player of players) collect(player, 'player', () => playerBounds(player), player.eyeOffset ?? 1.62);
    for (const mob of world.mobs.nearby(origin,range)) if (mob.alive && mob !== source) {
      collect(mob, 'mob', () => mob.bounds, mob.definition.eyeHeight ?? mob.height * .85);
    }
    for (const tnt of this.primed) collect(tnt, 'tnt', () => playerBounds(tnt, radius, radius * 2), radius);
    const drops = world.droppedItems;
    const dropHits = [];
    for (const pile of drops?.nearby?.(origin,range)??drops?.piles??[]) {
      collect(pile, 'drop', () => playerBounds(pile, .125, .25), .25 * .85, dropHits);
    }
    const affected = terrain ? affectedBlocks(world, origin, power) : [];
    // Clear destroyed piles before any mob or block can drop new items.
    if (dropHits.length) drops.applyBlastHits(dropHits);
    for (const { entity, type, damage, x, y, z, impact } of nearby) {
      if (type === 'player') world.hitPlayer?.(damage, 'explosion', owner, undefined, entity);
      if (type === 'mob') world.mobs.takeDamage(entity, damage, owner, null, 'explosion');
      if (impact > 0 && !(type === 'player' && world.getGameMode?.(entity) === 'creative' && entity.flying)) {
        entity.vx = (entity.vx ?? 0) + x;
        entity.vy = (entity.vy ?? 0) + y;
        entity.vz = (entity.vz ?? 0) + z;
        if (type !== 'tnt') entity.launched = true;
      }
    }
    const previous = world.blastDropPower;
    const debris = [];
    world.blastDropPower = power;
    try {
      world.batchEdits(() => {
        // Remove paired blocks before their supports. A removed counterpart is
        // skipped when its own cell comes up, so its loot only rolls once.
        affected.sort((a, b) => Number(paired(b)) - Number(paired(a)));
        for (const block of affected) {
          const { x, y, z, id } = block;
          if (id !== world.blockIdAt(x, y, z)) continue;
          if (id === 'tnt') this.prime(x, y, z, { owner, chain: true });
          else if (world.destroyBlock(x, y, z, { explosion: true }) && debris.length < 10 && block.definition.particles) debris.push(block);
        }
      });
    } finally { world.blastDropPower = previous; }
    world.onBlast?.(origin, power, debris, source?.definition?.id);
  }
  save() {
    return [...this.primed].map(({ x, y, z, vx, vy, vz, fuse, owner }) => ({ x, y, z, vx, vy, vz, fuse, owner }));
  }
  load(saved) {
    this.primed.clear();
    for (const tnt of saved ?? []) if (axes.every(axis => Number.isFinite(tnt[axis]) && Number.isFinite(tnt['v' + axis]))
      && Number.isInteger(tnt.fuse) && tnt.fuse >= 0 && tnt.fuse <= 80) {
      this.primed.add({ ...tnt, previous: point(tnt), previousFuse: tnt.fuse });
    }
  }
}
