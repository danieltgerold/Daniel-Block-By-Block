import assert from 'node:assert/strict';
import test from 'node:test';
import { HostedSimulation } from '../server/hosted-simulation.js';
import { CHEST_START, ITEMS, PlayerInventory } from '../src/inventory.js';
import { createLocalWorld } from '../src/local-worlds.js';
import { RECIPES } from '../src/recipes.js';
import { VoxelWorld } from '../src/voxel-world.js';
import { captureWorld, parseWorldExport, restoreWorld } from '../src/world-save.js';

function hosted(type='superflat') {
  const snapshot = captureWorld(createLocalWorld({name:'Container and mob test',type,seed:'Templecraft'}));
  const room = new HostedSimulation({snapshot,owner:'owner',ownerName:'Host',key:'K7MX-P4DR',profiles:{},bans:{}});
  const connect = (id,name) => {
    const messages = [];
    const member = room.connect(id,name,packet => messages.push(packet),() => {});
    room.mode(member,'playing');
    return {member,messages};
  };
  return {room,host:connect('owner','Host'),guest:connect('guest','Guest')};
}

function coveredCaves(world) {
  const columns = new Map();
  for (const [x, floor] of [[0,12],[25,12],[25,35]]) {
    const chunk = Math.floor(x/16);
    if (!columns.has(chunk)) columns.set(chunk,new Map());
    const data = columns.get(chunk), column = x&15;
    if (!data.has(column)) data.set(column,new Uint32Array(7));
    for (let y=floor; y<floor+4; y++) data.get(column)[y>>5] |= 1<<(y&31);
  }
  world.generator.caveData = (cx,cz) => ({columns:cz===0 ? columns.get(cx)??new Map() : new Map(),pools:new Map(),lowest:12});
  world.random = () => 0;
  world.mobs.spawnPass = () => {};
}

function runSpawnTick(world) {
  world.mobs.tickCount = 399;
  world.mobs.tick();
}

test('covered cave spawns activate at the player depth, ignore distant light work and respect torches', () => {
  const world = new VoxelWorld({type:'generated',seed:'Templecraft'});
  coveredCaves(world);
  const player = {x:.5,y:world.generator.surface(0,0)+1,z:.5,size:1};
  world.getPlayers = () => [player];
  runSpawnTick(world);
  assert.equal(world.mobs.entities.length,0,'daylight surface player does not activate the cave');
  player.y = 12;
  world.light.enqueue(1000,12,1000);
  assert.equal(world.light.settled,false);
  runSpawnTick(world);
  assert.ok(world.mobs.entities.length>0,'underground player activates the cave');
  assert.ok(world.mobs.entities.every(mob => mob.y===12),'uses the lower floor near the player');
  world.mobs.replaceEntities([]);
  world.mobs.active = [];
  world.setBlock(25,12,0,'torch');
  while (!world.light.settled) world.light.tick();
  assert.ok(world.light.blockAt(25,12,0)>0);
  runSpawnTick(world);
  assert.equal(world.mobs.entities.length,0,'torch blocks spawning');
});

test('an underground guest can activate a nearby cave despite a full surface budget', () => {
  const {room,host,guest} = hosted('generated');
  const {world} = room;
  coveredCaves(world);
  const surfaceY = world.generator.surface(0,0)+1;
  Object.assign(host.member.controller.player,{x:.5,y:surfaceY,z:.5});
  Object.assign(guest.member.controller.player,{x:.5,y:12,z:.5});
  for (let x=-10; x<-2; x++) {
    world.mobs.spawn('zombie',{x:x+.5,y:world.generator.surface(x,0)+1,z:.5},{force:true});
  }
  runSpawnTick(world);
  assert.equal(world.mobs.entities.some(mob => mob.x===25.5 && mob.y===12), false,
    'generated spawn work services only one candidate per tick');
  world.mobs.tick();
  assert.ok(world.mobs.entities.some(mob => mob.x===25.5 && mob.y===12),
    'the next tick services the underground guest');
  world.mobs.replaceEntities([]);
  world.mobs.active = [];
  room.disconnect(guest.member);
  runSpawnTick(world);
  assert.equal(world.mobs.entities.length,0);
});

test('chests craft, share both halves, preserve 54 full slots and spill only the removed half', () => {
  const grid = Array.from({length:9},(_,i)=>i===4?null:{id:i%2?'pine.planks':'oak.planks',count:1});
  assert.equal(RECIPES.match(grid,3,ITEMS)?.recipe.id,'chest');
  const local = createLocalWorld({name:'Double Chest',type:'superflat'});
  const {world} = local, left = {x:16,y:4,z:14}, right = {x:17,y:4,z:14};
  world.setBlock(left.x,left.y,left.z,'chest');
  world.setBlock(right.x,right.y,right.z,'chest');
  const chest = world.chests.open(right);
  assert.equal(chest.size,54);
  assert.deepEqual(chest.halves.map(half=>half.at),[left,right]);
  world.setBlock(17,5,14,'stone');
  assert.equal(world.chests.open(left),null);
  world.setBlock(17,5,14,null);
  const inv = new PlayerInventory();
  inv.openChest(chest);
  chest.setSlot(0,{id:'dirt',count:7});
  inv.click(CHEST_START,2);
  assert.equal(inv.cursor.count,4);
  assert.equal(chest.slot(0).count,3);
  inv.click(CHEST_START+27,2);
  assert.equal(chest.slot(27).count,1);
  inv.shift(CHEST_START);
  assert.equal(inv.slots[0].count,3);
  for (let i=0; i<54; i++) chest.setSlot(i,i===28?{id:'wood.sword',count:1,damage:5}:{id:i<27?'dirt':'stone',count:64});
  const raw = captureWorld(local);
  const restored = restoreWorld(parseWorldExport(JSON.stringify(raw)));
  const both = restored.world.chests.open(left);
  assert.equal(both.size,54);
  assert.deepEqual(both.snapshot(),chest.snapshot());
  const spilled = [];
  restored.world.onDrop = stack => spilled.push(stack);
  restored.world.destroyBlock(left.x,left.y,left.z,{gameMode:'survival'});
  assert.equal(restored.world.chests.open(right).size,27);
  assert.deepEqual(restored.world.chests.open(right).snapshot(),chest.snapshot().slice(27));
  assert.equal(spilled.filter(stack=>stack.id==='dirt').reduce((n,s)=>n+s.count,0),27*64);
  restored.world.destroyBlock(left.x,left.y,left.z,{gameMode:'survival'});
  assert.equal(spilled.filter(stack=>stack.id==='dirt').length,27);
});

test('explosions spill the stored contents through the same chest removal path', () => {
  const world = new VoxelWorld({random:()=>.5});
  const at = {x:16,y:4,z:14};
  world.setBlock(at.x,at.y,at.z,'chest');
  world.chests.get(at).slots[0] = {id:'dirt',count:63};
  const drops = [];
  world.onDrop = stack=>drops.push(stack);
  const origin={x:16.5,y:4.2,z:14.5};
  world.explosions.blast(origin,4);
  assert.equal(world.chests.open(at),null);
  assert.ok(drops.some(stack => stack.id==='dirt' && stack.count===63));
  world.explosions.blast(origin,4);
  assert.equal(drops.filter(stack=>stack.id==='dirt'&&stack.count===63).length,1);
});

test('shared chest transfers serialize at the last item and breaking an open chest closes both viewers', () => {
  const {room,host,guest} = hosted();
  const at = {x:16,y:5,z:14}, {world} = room;
  world.setBlock(at.x,at.y,at.z,'chest');
  const chest = world.chests.get(at);
  chest.slots[0] = {id:'dirt',count:1};
  for (const {member} of [host,guest]) {
    Object.assign(member.controller.player,{x:16.5,y:4,z:16.5});
    member.placement.attempt({yaw:0,pitch:0});
    assert.equal(member.controller.inventory.chest.size,27);
  }
  const attempt = ({member}) => room.receive(member,{type:'inventory',method:'click',args:[CHEST_START,0],chestToken:member.chestSession.token});
  attempt(host);
  attempt(guest);
  assert.equal(chest.slots[0],null);
  assert.equal(host.member.controller.inventory.cursor.count,1);
  assert.equal(guest.member.controller.inventory.cursor,null);
  room.publish();
  assert.ok(guest.messages.some(packet => packet.chest?.slots?.[0]===null));
  world.destroyBlock(at.x,at.y,at.z,{gameMode:'survival'});
  for (const {member,messages} of [host,guest]) {
    assert.equal(member.controller.inventory.chest,null);
    assert.ok(messages.some(packet=>packet.type==='closeChest'));
  }
  assert.equal(host.member.controller.inventory.slots.filter(s=>s?.id==='dirt').length,1);
});
