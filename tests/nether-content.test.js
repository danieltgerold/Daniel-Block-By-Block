import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene } from 'three';
import { getFaceMaterial } from '../src/block-assets.js';
import { placeBlock } from '../src/block-actions.js';
import { fenceConnections, wallConnections } from '../src/block-shapes.js';
import { texturePixels } from '../src/block-textures.js';
import { blockDrops } from '../src/block-types.js';
import { miningProgress } from '../src/breaking-properties.js';
import { ChunkRenderer } from '../src/chunk-renderer.js';
import { commandCompletions } from '../src/chat-commands.js';
import { CreativeInventory } from '../src/creative-inventory.js';
import { ITEMS, PlayerInventory } from '../src/inventory.js';
import { RECIPES } from '../src/recipes.js';
import { FurnaceEntity } from '../src/smelting.js';
import { VoxelWorld } from '../src/voxel-world.js';

const stack = (id, count = 1) => ({ id, count });

test('Nether recipes match in the existing grids and both smelts finish on tick 200', () => {
  const masonry = (id, pattern, output, size = 3) => {
    const ingredients = { M: id, B: 'nether.brick', W: 'nether.wart', D: 'glowstone.dust', S: 'nether.bricks.slab' };
    const grid = pattern.join('').padEnd(size * size).split('').map(key => ingredients[key] ? stack(ingredients[key]) : null);
    assert.deepEqual(RECIPES.match(grid, size, ITEMS)?.recipe.output, output);
  };
  for (const id of ['nether.bricks', 'red.nether.bricks']) {
    masonry(id, ['MMM'], stack(id + '.slab', 6));
    masonry(id, ['  M', ' MM', 'MMM'], stack(id + '.stairs', 4));
    masonry(id, ['   ', 'MMM', 'MMM'], stack(id + '.wall', 6));
  }
  masonry('nether.bricks', ['MBM', 'MBM'], stack('nether.bricks.fence', 6));
  masonry(null, ['BB', 'BB'], stack('nether.bricks'), 2);
  masonry(null, ['WB', 'BW'], stack('red.nether.bricks'), 2);
  masonry(null, [' S', ' S'], stack('chiseled.nether.bricks'), 2);
  masonry(null, ['DD', 'DD'], stack('glowstone'), 2);

  for (const [input, output] of [['netherrack', 'nether.brick'], ['nether.bricks', 'cracked.nether.bricks']]) {
    const furnace = new FurnaceEntity({ slots: [stack(input), stack('coal'), null] });
    for (let tick = 0; tick < 199; tick++) furnace.tick();
    assert.equal(furnace.slots[2], null);
    furnace.tick();
    assert.deepEqual(furnace.slots[2], stack(output));
  }
});

test('Nether fences use their own connection group, update across chunks, and retain separate rail and collision boxes', () => {
  const world = new VoxelWorld({ depth: 0 });
  const renderer = new ChunkRenderer(world, new Scene(), getFaceMaterial('dirt'));
  const fence = 'nether.bricks.fence';
  world.setBlock(15, 0, 1, fence);
  world.setBlock(16, 0, 1, fence);
  world.setBlock(14, 0, 1, 'stone');
  world.setBlock(15, 0, 2, 'pine.fence');

  const at = () => world.blockAt(15, 0, 1);
  assert.deepEqual(fenceConnections(at(), world), { north: false, east: true, south: false, west: true });
  assert.equal(fenceConnections(world.blockAt(15, 0, 2), world).north, false);
  const rails = world.boxesFor(at(), 'selection');
  assert.equal(rails.length, 5);
  assert.ok(rails.some(box => box.min.x > 15 && box.max.x === 16 && box.min.y === .375));
  assert.ok(world.boxesFor(at()).every(box => box.max.y === 1.5));

  const chunk = renderer.createEntry(0, 0, 1);
  renderer.chunks.set('0,0', chunk);
  renderer.rebuildTerrain(0, 0, 1, chunk);
  world.setBlock(16, 0, 1, 'oak.fence');
  assert.equal(chunk.terrainDirty, true);
  assert.equal(fenceConnections(at(), world).east, false);

  world.setBlock(16, 0, 1, 'nether.bricks.stairs', { facing: 'west' });
  assert.equal(fenceConnections(at(), world).east, true);
  renderer.rebuildTerrain(0, 0, 1, chunk);
  world.setBlock(16, 0, 1, 'nether.bricks.stairs', { facing: 'east' });
  assert.equal(chunk.terrainDirty, true);
  assert.equal(fenceConnections(at(), world).east, false);

  world.setBlock(4, 0, 0, 'red.nether.bricks.wall');
  world.setBlock(5, 0, 0, 'nether.bricks.wall');
  assert.equal(wallConnections(world.blockAt(4, 0, 0), world).east, true);
  assert.equal(world.boxesFor(world.blockAt(4, 0, 0))[0].max.y, 1.5);
  renderer.dispose();
});

test('pickaxe requirements, double slabs, quartz and hand-mined Glowstone yield the requested drops and times', () => {
  const world = new VoxelWorld({ depth: 0 });
  const wood = ITEMS.get('wood.pickaxe'), gold = ITEMS.get('gold.pickaxe');
  for (const [id, bareTicks, woodTicks, drop] of [
    ['netherrack', 40, 6, 'netherrack'],
    ['nether.bricks', 200, 30, 'nether.bricks'],
    ['red.nether.bricks.stairs', 200, 30, 'red.nether.bricks.stairs'],
    ['nether.quartz.ore', 300, 45, 'nether.quartz'],
  ]) {
    world.setBlock(0, 0, 0, id);
    const block = world.blockAt(0, 0, 0);
    assert.equal(Math.ceil(1 / miningProgress(block.definition) - 1e-9), bareTicks);
    assert.equal(Math.ceil(1 / miningProgress(block.definition, wood) - 1e-9), woodTicks);
    assert.deepEqual(blockDrops(block), []);
    assert.deepEqual(blockDrops(block, { toolDefinition: ITEMS.get('diamond.axe') }), []);
    for (const toolDefinition of [wood, gold]) assert.deepEqual(blockDrops(block, { toolDefinition }), [stack(drop)]);
    assert.deepEqual(blockDrops(block, { gameMode: 'creative' }), []);
  }
  world.setBlock(0, 0, 0, 'netherrack');
  assert.ok(miningProgress(world.blockAt(0, 0, 0).definition, gold) >= 1);

  const slab = 'red.nether.bricks.slab';
  world.setBlock(4, 0, 0, 'stone');
  placeBlock(world, slab, { x: 4, y: 0, z: 0, normal: { x: 0, y: 1, z: 0 } }, 0);
  placeBlock(world, slab, { x: 4, y: 1, z: 0, normal: { x: 0, y: 1, z: 0 } }, 0);
  const reloaded = new VoxelWorld();
  reloaded.load(JSON.parse(JSON.stringify(world.save())));
  const double = reloaded.blockAt(4, 1, 0);
  assert.equal(double.state.type, 'double');
  assert.deepEqual(blockDrops(double, { toolDefinition: wood }), [stack(slab, 2)]);

  world.setBlock(0, 0, 0, 'glowstone');
  const glow = world.blockAt(0, 0, 0);
  assert.equal(glow.definition.lightEmission, 15);
  assert.equal(getFaceMaterial('glowstone').vertexColors, false);
  assert.equal(Math.ceil(1 / miningProgress(glow.definition) - 1e-9), 9);
  assert.equal(miningProgress(glow.definition, gold), miningProgress(glow.definition));
  for (const [random, count] of [[0, 2], [.34, 3], [.99, 4]]) {
    assert.deepEqual(blockDrops(glow, { random: () => random }), [stack('glowstone.dust', count)]);
  }
});

test('Nether textures share the ore base, and items appear in Creative and /give', () => {
  const rock = texturePixels('netherrack'), ore = texturePixels('nether.quartz.ore');
  let samePixels = 0;
  for (let i = 0; i < rock.length; i += 4) {
    if (rock.slice(i, i + 4).every((value, channel) => value === ore[i + channel])) samePixels++;
  }
  assert.ok(samePixels > 180 && samePixels < 245);
  const catalog = new CreativeInventory(new PlayerInventory(), () => true).items();
  for (const id of ['netherrack', 'nether.brick', 'nether.bricks.fence', 'red.nether.bricks.wall', 'nether.wart', 'glowstone', 'glowstone.dust', 'nether.quartz']) {
    assert.ok(catalog.some(item => item.id === id && item.icon));
    assert.ok(commandCompletions('/give ' + id).includes('/give ' + id + ' '));
  }
});
