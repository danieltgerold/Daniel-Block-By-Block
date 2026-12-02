import test from 'node:test';
import assert from 'node:assert/strict';
import { Fog, PerspectiveCamera, Scene } from 'three';
import { BlockPlacement } from '../src/block-placement.js';
import { blockDrops } from '../src/block-types.js';
import { carrotGrowthSpeed } from '../src/block-behaviors.js';
import { applyCommand, commandCompletions } from '../src/chat-commands.js';
import { getFaceMaterial } from '../src/block-assets.js';
import { itemTooltipLines } from '../src/inventory-ui.js';
import { ITEMS, OFFHAND } from '../src/inventory.js';
import { MovementController } from '../src/movement.js';
import { RECIPES } from '../src/recipes.js';
import { damageMainTool } from '../src/tool-use.js';
import { VoxelWorld } from '../src/voxel-world.js';
import { buildChunkMesh } from '../src/voxel-mesh.js';
import { WorldSky } from '../src/world-sky.js';

const stack = (id, count = 1) => ({ id, count });
const replyWith = controller => text => {
  let reply;
  applyCommand({ controller, reply: value => { reply = value; } }, text);
  return reply;
};
const roundTrip = world => {
  const copy = new VoxelWorld();
  copy.load(JSON.parse(JSON.stringify(world.save())));
  return copy;
};

test('clock, sky and mob spawning commands persist without changing the simulation counter', () => {
  const world = new VoxelWorld(), controller = new MovementController(world), command = replyWith(controller);
  assert.equal(world.clock.dayTime, 1000);
  controller.update(.2, { gameplayEnabled: false });
  assert.equal(world.clock.dayTime, 1004);
  assert.match(command('/time set 24000'), /daytime 0/);
  assert.equal(world.mobs.tickCount, 4);
  assert.match(command('/time set midnight'), /42000/);
  assert.equal(command('/time query daytime'), 'Daytime is 18000.');
  assert.equal(command('/gamerule doMobSpawning false'), 'doMobSpawning is false.');
  controller.update(20, { gameplayEnabled: false });
  assert.equal(world.mobs.entities.length, 0);
  const copy = roundTrip(world);
  assert.equal(copy.clock.dayTime, 42400);
  assert.equal(copy.doMobSpawning, false);
  assert.ok(commandCompletions('/time set mid').includes('/time set midnight'));
  assert.ok(commandCompletions('/gamerule doMobSpawning f').includes('/gamerule doMobSpawning false'));

  const scene = new Scene(); scene.fog = new Fog('#fff', 10, 100);
  const sky = new WorldSky(scene), camera = new PerspectiveCamera();
  sky.update(world.clock, camera);
  assert.ok(sky.moon.visible && sky.stars.visible && sky.brightness < .3);
  world.clock.set('sunrise'); sky.update(world.clock, camera);
  assert.ok(sky.sun.position.x > 0);
  world.clock.set('noon'); sky.update(world.clock, camera);
  assert.ok(sky.sun.visible && !sky.stars.visible && sky.brightness > .9);
  const shader = () => ({ uniforms: {}, vertexShader: '#include <begin_vertex>', fragmentShader: '#include <opaque_fragment>' });
  const dirt = shader(), glow = shader();
  getFaceMaterial('dirt').onBeforeCompile(dirt);
  getFaceMaterial('glowstone').onBeforeCompile(glow);
  assert.ok(dirt.uniforms.skyLoss && !glow.uniforms.skyLoss);
});

test('random samples include empty coordinates, implicit grass reacts on its own tick, and farmland keeps dry crops', () => {
  const world = new VoxelWorld();
  world.setBlock(3, 3, 3, 'farmland');
  world.setBlock(4, 3, 3, 'water');
  // Visit an ordinary stone coordinate, a sky coordinate, and the farmland.
  const samples = [0, 3000, 3 + 16 * 3 + 256 * 3];
  let draws = 0;
  world.random = () => (samples[draws++] + .5) / 4096;
  world.step(.05);
  assert.equal(draws, 3);
  assert.equal(world.blockStateAt(3, 3, 3).moisture, 7);
  world.setBlock(4, 3, 3, 'dirt');
  world.setBlock(3, 3, 3, 'farmland', { moisture: 0 });
  world.setBlock(3, 4, 3, 'carrot.crop');
  const farmland = world.blockAt(3, 3, 3);
  farmland.definition.behavior.randomTick(world, farmland);
  assert.equal(world.blockIdAt(3, 3, 3), 'farmland');
  assert.equal(carrotGrowthSpeed(world, world.blockAt(3, 4, 3)), 2);
  world.setBlock(3, 3, 3, 'farmland', { moisture: 7 });
  assert.equal(carrotGrowthSpeed(world, world.blockAt(3, 4, 3)), 4);

  world.setBlock(0, 4, 0, 'stone');
  assert.equal(world.blockIdAt(0, 3, 0), 'grass.block');
  world.random = () => 48.5 / 4096;
  world.step(.05);
  assert.equal(world.blockIdAt(0, 3, 0), 'dirt');
  world.setBlock(0, 4, 0, null);
  const offsets = [.1, .7, .5];
  let calls = 0;
  const grass = world.blockAt(1, 3, 0);
  grass.definition.behavior.randomTick(world, grass, () => offsets[calls++ % 3]);
  assert.equal(calls, 12);
  assert.equal(world.blockIdAt(0, 3, 0), 'grass.block');
});

test('planting, bone meal, crop selection and drops, and eating use the existing item path', () => {
  const world = new VoxelWorld({ random: () => .99 }), controller = new MovementController(world);
  world.doMobSpawning = false;
  controller.teleport({ x: .5, y: 5, z: .5 });
  const placement = new BlockPlacement({ controller, world, getAim: () => ({ yaw: 0, pitch: -Math.PI / 2 }), canInteract: () => true });
  world.setBlock(0, 3, 0, 'farmland', { moisture: 7 });
  controller.inventory.insert('carrot', 2, [0]);
  assert.ok(placement.attempt());
  assert.equal(controller.inventory.mainHand.count, 1);
  assert.deepEqual(world.boxesFor(world.blockAt(0, 4, 0)), []);
  assert.ok(buildChunkMesh(world, 0, 0).groups.some(group => group.texture === 'carrot.stage.0'));
  controller.inventory.slots[0] = stack('bone.meal', 3); controller.inventory.changed();
  assert.ok(placement.attempt());
  assert.equal(world.blockStateAt(0, 4, 0).age, 5);
  assert.ok(placement.attempt());
  assert.equal(world.blockStateAt(0, 4, 0).age, 7);
  assert.equal(placement.attempt(), false);
  assert.equal(controller.inventory.mainHand.count, 1);
  const crop = world.blockAt(0, 4, 0);
  assert.deepEqual(blockDrops(crop, { random: () => .99 }), [stack('carrot', 2)]);
  assert.deepEqual(blockDrops(crop, { random: () => 0 }), [stack('carrot', 5)]);
  const copy = roundTrip(world);
  assert.equal(copy.blockStateAt(0, 4, 0).age, 7);
  world.setBlock(0, 3, 0, 'dirt');
  assert.equal(world.blockIdAt(0, 4, 0), null);
  assert.equal(controller.drops.total(), 2n);
  assert.deepEqual(RECIPES.match([stack('bone'), null, null, null], 2, ITEMS).recipe.output, stack('bone.meal', 3));

  controller.inventory.slots[0] = stack('carrot'); controller.inventory.changed();
  controller.vitals.hunger = 10;
  controller.vitals.saturation = 2;
  assert.ok(controller.eating.start({ hand: 1, slot: 0, stack: controller.inventory.mainHand, item: ITEMS.get('carrot') }));
  for (let i = 0; i < 31; i++) assert.equal(controller.eating.tick(true), false);
  assert.ok(controller.eating.tick(true));
  assert.equal(controller.inventory.mainHand, null);
  assert.equal(controller.vitals.hunger, 13);
  assert.equal(controller.vitals.saturation, 5.6);
});

test('relative summoning bypasses obstruction, pigs suffocate only at their eyes, and two fed pigs breed once', () => {
  const world = new VoxelWorld({ random: () => .5 }), controller = new MovementController(world), command = replyWith(controller);
  world.doMobSpawning = false;
  controller.teleport({ x: .5, y: 4, z: .5 });
  world.setBlock(0, 4, -3, 'stone');
  assert.equal(command('/summon pig ~ ~ ~-3'), 'Summoned a pig.');
  const embedded = world.mobs.entities[0];
  assert.deepEqual([embedded.x, embedded.y, embedded.z], [.5, 4, -2.5]);
  assert.equal(roundTrip(world).mobs.save().animalChunks.length,0,'an animal from the other chunk has not been encountered');
  world.step(.05);
  assert.equal(embedded.health, 9);
  world.step(.05);
  assert.equal(embedded.health, 9);
  world.step(5.5);
  assert.equal(world.mobs.entities.length, 0);
  assert.equal(controller.drops.total(), 2n);
  assert.equal(command('/summon pig ~ ~4 ~-1.5'), 'Summoned a pig.');
  const airborne = world.mobs.entities[0];
  world.step(.25);
  assert.ok(airborne.y < 8);

  world.setBlock(0, 4, -3, null);
  const mother = world.mobs.spawn('pig', { x: 4.5, y: 4, z: 2.5 });
  const father = world.mobs.spawn('pig', { x: 7.5, y: 4, z: 2.5 });
  controller.teleport({ x: 4.5, y: 4, z: 4.5 });
  controller.inventory.insert('carrot', 2, [OFFHAND]);
  const placement = new BlockPlacement({ controller, world, getAim: () => ({ yaw: 0, pitch: Math.atan2(-1.17, 2) }), canInteract: () => true });
  assert.ok(placement.attempt());
  assert.equal(controller.inventory.offhand.count, 1);
  assert.equal(mother.loveTicks, 600);
  assert.equal(placement.attempt(), false);
  assert.ok(father.definition.feed(father, world));
  command('/time set night');
  assert.equal(mother.loveTicks, 600);
  world.step(3);
  assert.equal(world.mobs.entities.filter(mob => mob.baby).length, 1);
  assert.equal(mother.breedingCooldown, 6000);
  assert.equal(father.breedingCooldown, 6000);
  const fresh=roundTrip(world);
  fresh.getPlayers=()=>[controller.player];
  fresh.mobs.tick();
  assert.ok(fresh.mobs.entities.length>0);
  assert.ok(fresh.mobs.entities.every(mob=>!mob.baby&&mob.breedingCooldown===0));
  assert.equal(mother.definition.feed(mother, world), false);
});

test('tool information uses combat, mining and the actual usable durability threshold', () => {
  assert.deepEqual(itemTooltipLines({ id: 'diamond.pickaxe' }), [
    'Diamond Pickaxe', 'Attack Damage 6', 'Mining Speed ×8 on effective blocks',
  ]);
  assert.deepEqual(itemTooltipLines({ id: 'shears' }), ['Shears', 'Attack Damage 1', 'Mining Speed ×15 on effective blocks']);
  const used = { ...stack('wood.sword'), damage: 7 };
  assert.ok(itemTooltipLines(used, true).includes('Durability 53/60'));
  assert.ok(itemTooltipLines(used).every(line => !line.startsWith('Durability')));
  const movement = new MovementController(new VoxelWorld());
  movement.inventory.slots[0] = { ...used, damage: 58 };
  damageMainTool(movement);
  assert.ok(itemTooltipLines(movement.inventory.mainHand, true).includes('Durability 1/60'));
  damageMainTool(movement);
  assert.equal(movement.inventory.mainHand, null);
});
