import { CROPS } from './crop-data.js';
import { hasGrowingLight } from './world-light.js';

export const CARROT_CROP = 'carrot.crop';
const coverKillsGrass = (world, x, y, z) => world.isOpaqueSolid(x, y, z)
  || world.blockIdAt(x, y, z) === 'water';

export const grassBehavior = Object.freeze({
  randomTick(world, { x, y, z }, random) {
    if (coverKillsGrass(world, x, y + 1, z)) {
      world.setBlock(x, y, z, 'dirt');
      return;
    }
    if (!hasGrowingLight(world, x, y + 1, z)) return;
    for (let attempt = 0; attempt < 4; attempt++) {
      const gx = x + Math.floor(random() * 3) - 1;
      const gy = y + Math.floor(random() * 5) - 3;
      const gz = z + Math.floor(random() * 3) - 1;
      if (world.blockIdAt(gx, gy, gz) === 'dirt' && !coverKillsGrass(world,gx,gy+1,gz)) world.setBlock(gx, gy, gz, 'grass.block');
    }
  },
});

const hasSolidCover = (world, x, y, z) => world.blockAt(x, y + 1, z)?.definition.solid;
export const farmlandBehavior = Object.freeze({
  neighborChanged(world, { x, y, z }) {
    if (hasSolidCover(world, x, y, z)) world.randomTicks.scheduleFarmland(x, y, z);
  },
  scheduledTick(world, { x, y, z }) {
    if (hasSolidCover(world, x, y, z)) world.setBlock(x, y, z, 'dirt');
  },
  randomTick(world, { x, y, z, state }) {
    for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) for (let dy = 0; dy <= 1; dy++) {
      if (world.blockIdAt(x + dx, y + dy, z + dz) !== 'water') continue;
      if (state.moisture !== 7) world.setBlock(x, y, z, 'farmland', { moisture: 7 });
      return;
    }
    if (state.moisture > 0) world.setBlock(x, y, z, 'farmland', { moisture: state.moisture - 1 });
    else if (!CROPS[world.blockIdAt(x, y + 1, z)]) world.setBlock(x, y, z, 'dirt');
  },
});

export function carrotGrowthSpeed(world, { x, y, z, id = CARROT_CROP }) {
  let speed = 1;
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    if (world.blockIdAt(x + dx, y - 1, z + dz) !== 'farmland') continue;
    const fertility = world.blockStateAt(x + dx, y - 1, z + dz).moisture > 0 ? 3 : 1;
    speed += dx || dz ? fertility / 4 : fertility;
  }
  const carrot = (dx, dz) => world.blockIdAt(x + dx, y, z + dz) === id;
  const crowded = (carrot(-1, 0) || carrot(1, 0)) && (carrot(0, -1) || carrot(0, 1))
    || carrot(-1, -1) || carrot(1, -1) || carrot(-1, 1) || carrot(1, 1);
  return crowded ? speed / 2 : speed;
}

export const carrotBehavior = Object.freeze({
  neighborChanged(world, { x, y, z }) {
    if (!world.loading && world.blockIdAt(x, y - 1, z) !== 'farmland') world.destroyBlock(x, y, z, { gameMode: world.getGameMode?.() });
  },
  randomTick(world, block, random) {
    const { x, y, z, state } = block;
    if (state.age < 7 && hasGrowingLight(world, x, y, z)
      && random() < 1 / (Math.floor(25 / carrotGrowthSpeed(world, block)) + 1)) {
      world.setBlock(x, y, z, block.id, { age: state.age + 1 });
    }
  },
});
