import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene } from 'three';
import { VoxelWorld } from '../src/voxel-world.js';
import { MovementController } from '../src/movement.js';
import { ChunkRenderer } from '../src/chunk-renderer.js';
import { getFaceMaterial } from '../src/block-assets.js';
import { placeBlock } from '../src/block-actions.js';
import { bedParts, trySleep } from '../src/bed.js';
import { ITEMS } from '../src/inventory.js';
import { commandCompletions } from '../src/chat-commands.js';
import { zombieSpawnLight } from '../src/zombie.js';
import { FurnaceEntity } from '../src/smelting.js';

const hitTop = (x,z) => ({ x, y:3, z, normal:{ x:0, y:1, z:0 } });
const settle = world => { for (let tick=0;tick<60 && !world.light.settled;tick++) world.light.tick(); assert.ok(world.light.settled); };

test('torch removal crosses chunk boundaries and preserves a surviving source', () => {
  const world = new VoxelWorld();
  assert.ok(placeBlock(world,'torch',hitTop(15,0),0));
  assert.ok(placeBlock(world,'torch',hitTop(20,0),0));
  settle(world);
  assert.deepEqual(world.light.levels(16,4,0),[15,13]);
  world.setBlock(15,3,0,false);
  assert.equal(world.blockIdAt(15,4,0),null);
  settle(world);
  assert.deepEqual(world.light.levels(16,4,0),[15,10]);
  world.setBlock(20,3,0,false);
  settle(world);
  assert.deepEqual(world.light.levels(16,4,0),[15,0]);
  assert.equal(world.pendingDrops.filter(entry => entry.stack.id === 'torch').length,2);
});

test('lava creates classic contact products, has a mesh, retracts, and returns its bucket as furnace fuel', () => {
  const world = new VoxelWorld({ random: () => .99 });
  world.setBlock(0,4,0,'lava');
  world.setBlock(1,4,0,'water');
  assert.equal(world.blockIdAt(0,4,0),'obsidian');
  world.setBlock(10,4,0,'lava',{level:2});
  world.setBlock(10,5,0,'water');
  assert.equal(world.blockIdAt(10,4,0),'cobblestone');
  world.setBlock(40,5,0,'water');
  world.setBlock(40,6,0,'lava');
  world.step(1.5);
  assert.equal(world.blockIdAt(40,5,0),'stone');

  world.setBlock(65,4,0,'lava');
  world.step(4.5);
  for (const [offset,level] of [[1,2],[2,4],[3,6]]) assert.equal(world.blockAt(65+offset,4,0)?.state.level,level);
  assert.equal(world.blockIdAt(69,4,0),null);
  const renderer = new ChunkRenderer(world,new Scene(),getFaceMaterial('dirt'));
  assert.equal(renderer.rebuild(4,0,1).lavaMesh.material.map.name,'lava');
  renderer.dispose();
  world.setBlock(65,4,0,false);
  world.step(12);
  assert.ok(!world.lava.cells.has('66,4,0') && !world.lava.cells.has('68,4,0'));

  const furnace = new FurnaceEntity({slots:[{id:'potato',count:1},{id:'lava.bucket',count:1},null]});
  furnace.tick();
  assert.equal(furnace.burnDuration,20000);
  assert.deepEqual(furnace.slots[1],{id:'bucket',count:1});
  for (let tick=1;tick<200;tick++) furnace.tick();
  assert.deepEqual(furnace.slots[2],{id:'baked.potato',count:1});
});

test('passive spawns exclude night and zombie spawns exclude torchlight', () => {
  let seed = 801;
  const world = new VoxelWorld({random:() => ((seed = (1664525 * seed + 1013904223) >>> 0) / 2 ** 32)});
  const at = world.findSpawn();
  world.clock.set('18000');
  world.getPlayers = () => [at];
  world.mobs.tickCount = 399;
  for (let i=0; i<9; i++) world.mobs.tick();
  assert.ok(world.mobs.entities.some(mob => !mob.definition.passive));
  assert.ok(world.mobs.entities.every(mob => !mob.definition.passive));
  world.clock.set('25000');
  world.mobs.spawnPass(at);
  assert.ok(world.mobs.entities.some(mob => mob.definition.passive));
  for (let x=31;x<=35;x++) for (let y=4;y<=7;y++) for (let z=0;z<=4;z++) {
    if (x===31 || x===35 || y===7 || z===0 || z===4) world.setBlock(x,y,z,'stone');
  }
  settle(world);
  assert.equal(world.light.skyAt(33,4,2),0);
  assert.equal(zombieSpawnLight(world,33,4,2,()=>.99),true);
  assert.ok(placeBlock(world,'torch',hitTop(32,2),0));
  settle(world);
  assert.equal(zombieSpawnLight(world,33,4,2,()=>.99),false);
  assert.deepEqual(commandCompletions('/summon sh'),['/summon sheep ']);
});

test('equipment wear and bed anchor survive a save, sleep skips only the clock, and broken beds fall back', () => {
  const world = new VoxelWorld();
  const player = new MovementController(world);
  player.respawn({x:1.5,y:4,z:1.5});
  player.inventory.slots[0] = {id:'chainmail.helmet',count:1};
  player.inventory.shift(0);
  assert.equal(player.inventory.slots[36]?.id,'chainmail.helmet');
  assert.ok(ITEMS.get('chainmail.helmet').icon);
  assert.ok(world.hitPlayer(4,'lava') < 4);
  assert.equal(player.inventory.slots[36].damage,1);
  assert.equal(world.hitPlayer(4,'lava'),0);

  assert.ok(placeBlock(world,'bed',hitTop(5,5),0,[player.player]));
  assert.equal(bedParts(world,world.blockAt(5,4,5)).head.z,4);
  assert.equal(trySleep(player,world.blockAt(5,4,5)),false);
  assert.deepEqual(player.bedSpawn,{x:5,y:4,z:4});
  const data = JSON.parse(JSON.stringify(world.save()));
  const restoredWorld = new VoxelWorld();
  const restoredPlayer = new MovementController(restoredWorld);
  restoredWorld.load(data);
  assert.deepEqual(restoredPlayer.inventory.slots[36],{id:'chainmail.helmet',count:1,damage:1});
  assert.deepEqual(restoredPlayer.bedSpawn,player.bedSpawn);
  restoredWorld.clock.set('18000');
  assert.ok(trySleep(restoredPlayer,restoredWorld.blockAt(5,4,4)));
  restoredPlayer.update(5,{gameplayEnabled:false});
  assert.equal(restoredWorld.clock.phase,0);
  assert.equal(restoredWorld.mobs.tickCount,100);
  assert.equal(restoredPlayer.sleeping,null);
  assert.ok(restoredWorld.destroyBlock(5,4,4));
  assert.equal(restoredWorld.blockIdAt(5,4,5),null);
  assert.equal(restoredPlayer.drops.piles.filter(pile=>pile.item==='bed').length,1);
  restoredPlayer.respawn();
  assert.equal(restoredPlayer.player.x, restoredWorld.findSpawn().x);
});

test('explicit reach includes mobs, resets to melee defaults, and coincident living bounds separate', () => {
  const world = new VoxelWorld();
  const controller = new MovementController(world);
  controller.respawn({x:.5,y:4,z:.5});
  const zombie = world.mobs.spawn('zombie',{x:.5,y:4,z:-4.5});
  assert.equal(controller.melee.target(0,0),null);
  assert.ok(controller.configure('reach',5).ok);
  assert.equal(controller.melee.target(0,0),zombie);
  world.setBlock(0,5,-2,'stone');
  assert.equal(controller.melee.target(0,0),null);
  world.setBlock(0,5,-2,false);
  controller.configure('reach',0);
  assert.equal(controller.melee.target(0,0),null);
  controller.configure('reach',controller.defaultReach,true);
  assert.equal(controller.melee.target(0,0),null);
  const pig = world.mobs.spawn('pig',controller.player,{force:true});
  controller.update(.05);
  assert.ok(Math.hypot(pig.x-controller.player.x,pig.z-controller.player.z) > .07);
  assert.equal(pig.y,controller.player.y);
});
