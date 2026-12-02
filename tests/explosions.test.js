import assert from 'node:assert/strict';
import test from 'node:test';
import { VoxelWorld } from '../src/voxel-world.js';
import { BLAST_RAYS, blastExposure } from '../src/explosions.js';

const worldOnFlatGround = () => new VoxelWorld({ depth: 1, random: () => .5 });

test('a Boomer starts its fuse once, then cools when the player is behind cover', () => {
  const world = worldOnFlatGround();
  const player = { x: 2.5, y: 0, z: .5 };
  world.getPlayerTarget = () => player;
  const boomer = world.mobs.spawn('boomer', { x: .5, y: 0, z: .5 });
  let hisses = 0;
  world.onFuse = () => hisses++;
  world.step(.2);
  assert.equal(boomer.fuse, 4);
  assert.equal(hisses, 1);
  world.setBlock(1, 1, 0, 'stone');
  world.step(.1);
  assert.equal(boomer.fuse, 2);
  assert.equal(boomer.swelling, false);
  world.step(.1);
  assert.equal(boomer.fuse, 0);
  assert.equal(hisses, 1);
  world.setBlock(1, 1, 0, false);
  world.step(.05);
  assert.equal(boomer.fuse, 1);
  assert.equal(hisses, 2);
});

test('TNT chains once with a shortened fuse and moves starting on the next tick', () => {
  const world = worldOnFlatGround();
  const igniter = { x: 30, y: 0, z: 0 };
  world.getPlayers = () => [igniter];
  world.setBlock(0, 0, 0, 'tnt');
  world.setBlock(1, 0, 0, 'tnt');
  const first = world.explosions.prime(0, 0, 0, { owner: igniter });
  assert.equal(first.fuse, 80);
  assert.equal(world.explosions.prime(0, 0, 0), null);
  first.fuse = 0;
  const blasts = [];
  world.onBlast = (at, power) => blasts.push({ at, power });
  world.step(.05);
  assert.equal(blasts.length, 1);
  assert.equal(blasts[0].power, 4);
  assert.ok(blasts[0].at.y > .98 / 16);
  assert.equal(world.blockIdAt(1, 0, 0), null);
  assert.equal(world.explosions.primed.size, 1);
  const [chain] = world.explosions.primed;
  assert.equal(chain.fuse, 20);
  assert.equal(chain.y, 0);
  assert.deepEqual(chain.owner, { player: true });
  assert.ok(!world.pendingDrops.some(({ stack }) => stack.id === 'tnt'));
  world.step(.05);
  assert.equal(chain.fuse, 19);
  assert.ok(chain.y > 0);
  const restored = worldOnFlatGround();
  restored.load(world.save());
  assert.deepEqual(restored.explosions.save(), world.explosions.save());
  assert.equal(blasts.length, 1);
});

test('submerged TNT detonates and leaves terrain and liquid intact', () => {
  assert.equal(BLAST_RAYS.length, 1352);
  for (const submerged of [false, true]) {
    const world = worldOnFlatGround();
    world.setBlock(0, 0, 0, 'tnt');
    world.setBlock(1, 0, 0, 'dirt');
    const tnt = world.explosions.prime(0, 0, 0);
    if (submerged) world.setBlock(0, 0, 0, 'water');
    tnt.fuse = 0;
    let blasts = 0;
    world.onBlast = () => blasts++;
    world.step(.05);
    assert.equal(blasts, 1);
    assert.equal(world.explosions.primed.size, 0);
    assert.equal(world.blockIdAt(0, 0, 0), submerged ? 'water' : null);
    assert.equal(world.blockIdAt(1, 0, 0), submerged ? 'dirt' : null);
  }
});

test('exposure passes through water and respects full and partial solid shapes', () => {
  const world = worldOnFlatGround();
  const at = { x: .5, y: .4, z: .5 };
  const bounds = { min: { x: 2.2, y: .01, z: .2 }, max: { x: 2.8, y: 1.8, z: .8 } };
  world.setBlock(1, 0, 0, 'water');
  assert.equal(blastExposure(world, bounds, at), 1);
  world.setBlock(1, 0, 0, 'oak.slab');
  const partial = blastExposure(world, bounds, at);
  assert.ok(partial > 0 && partial < 1);
  world.setBlock(1, 0, 0, 'glass');
  world.setBlock(1, 1, 0, 'glass');
  assert.equal(blastExposure(world, bounds, at), 0);
});
