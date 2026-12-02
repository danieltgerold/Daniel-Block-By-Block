import { FLOWER_DYES } from './flower-dye-art.js';
import { hasGrowingLight } from './world-light.js';

const chunkSize = 16;
export const flowerAtRandom = random => FLOWER_DYES[Math.floor(random() * FLOWER_DYES.length)].id;

function hash(x, z) {
  const n = Math.imul(x ^ 0x49be7d2d, 0x9e3779b1) ^ Math.imul(z ^ 0x39e433b3, 0x85ebca77);
  return (n ^ (n >>> 16)) >>> 0;
}

// The uniform flat terrain is implicit. Decorate nearby columns once as they
// are discovered, so picking a generated flower never makes it grow back.
export function decorateFlowers(world, player) {
  if (!player || world.layers.at(-1) !== 'grass.block') return;
  const cx = Math.floor(player.x / chunkSize), cz = Math.floor(player.z / chunkSize);
  const center = cx + ',' + cz;
  if (world.flowerChunkCenter === center) return;
  world.flowerChunkCenter = center;
  const y = world.topY;
  world.batchEdits(() => {
    for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) {
      const seed = hash(x, z), key = x + ',' + z;
      if (seed % 7 || world.flowerPatches.has(key)) continue;
      world.flowerPatches.add(key);
      const ox = x * chunkSize + 3 + (seed >>> 6) % 10, oz = z * chunkSize + 3 + (seed >>> 12) % 10;
      for (let i = 0; i < 4; i++) {
        const variant = hash(ox + i, oz), px = ox + variant % 5 - 2, pz = oz + (variant >>> 9) % 5 - 2;
        if (world.blockIdAt(px,y-1,pz) === 'grass.block' && !world.hasBlock(px,y,pz) && hasGrowingLight(world,px,y,pz)) {
          world.setBlock(px,y,pz,FLOWER_DYES[(seed >>> 17) % FLOWER_DYES.length].id);
        }
      }
    }
  });
}
