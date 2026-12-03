import assert from 'node:assert/strict';
import test from 'node:test';
import { VoxelWorld } from '../src/voxel-world.js';
import { MovementController } from '../src/movement.js';
import { installTemples, talkTemple, useTemple, travelTemple } from '../src/temple-progression.js';
import { captureWorld, restoreWorld, parseWorldExport } from '../src/world-save.js';
import { HostedSimulation } from '../server/hosted-simulation.js';
import { templeSites } from '../src/temple-structures.js';
import { THIRD_TEMPLE } from '../src/temple-content.js';

function rig() {
  const world=new VoxelWorld(),controller=new MovementController(world);
  world.doMobSpawning=false;
  installTemples(world);
  return {name:'Temple test',world,controller};
}
function use(session,key) {
  const {world,controller}=session,s=world.temples;
  const at=s.dimension===THIRD_TEMPLE?s.third[key]:s.altars[key];
  controller.teleport({...at,x:at.x+2,y:at.y-1});
  return useTemple(controller,world.blockAt(at.x,at.y,at.z));
}
function restoreSanctuary(session) {use(session,'ruin');use(session,'jenny');}
function defeat(session,key) {
  const w=session.world,mob=w.mobs.entities.find(m=>m.id===w.temples.bosses[key]);
  w.mobs.takeDamage(mob,1000,session.controller.player);
}
function travel(session) {return travelTemple(session.world,[session.controller],options=>new VoxelWorld(options));}

test('temples are deterministic, installed once and never overwrite edited footprints',()=>{
  const a=new VoxelWorld(),b=new VoxelWorld();
  assert.deepEqual(templeSites(a),templeSites(b));
  const original=templeSites(a).jenny;
  a.setBlock(original.x,original.y,original.z,'diamond.block');
  const s=installTemples(a),count=[...a.edits()].length;
  assert.notEqual(s.sites.jenny.x,original.x);
  assert.equal(a.blockIdAt(original.x,original.y,original.z),'diamond.block');
  assert.equal(installTemples(a),s);assert.equal([...a.edits()].length,count);
  assert.equal(a.mobs.entities.filter(m=>m.definition.id==='jenny').length,1);
});

test('Jenny needs the offering, full inventory does not consume it, and lost seals are recoverable',()=>{
  const session=rig(),{world,controller}=session,s=world.temples;
  use(session,'jenny');assert.equal(s.restored,false);
  use(session,'ruin');
  controller.inventory.slots.fill(null);
  for(let i=0;i<36;i++)controller.inventory.slots[i]={id:'stone',count:64};
  controller.inventory.slots[40]={id:'temple.offering',count:1};
  use(session,'jenny');assert.equal(s.restored,false);assert.equal(controller.inventory.slots[40].id,'temple.offering');
  controller.inventory.slots[0]=null;use(session,'jenny');assert.equal(s.restored,true);
  assert.equal(controller.inventory.slots[40],null);
  assert.equal(controller.inventory.slots[0].id,'temple.jenny.seal');
  use(session,'jenny');assert.equal(controller.inventory.slots.filter(x=>x?.id==='temple.jenny.seal').length,1);
  controller.inventory.slots[0]=null;use(session,'jenny');assert.equal(controller.inventory.slots[0].id,'temple.jenny.seal');
  controller.teleport({x:0,y:4,z:0});assert.equal(talkTemple(controller,world.mobs.entities[0]),false);
});

test('Verity companion remains separate; boss attacks have a windup and can be avoided',()=>{
  const {world,controller}=rig(),s=world.temples;
  const boss=world.mobs.entities.find(m=>m.id===s.bosses.verity);
  const companion=world.mobs.summon('verity',controller);
  assert.equal(companion.definition.companion,true);assert.equal(boss.definition.companion,undefined);
  controller.teleport({...s.sites.verity,x:s.sites.verity.x+1});
  const hits=[];world.hitPlayer=(...args)=>hits.push(args);
  for(let i=0;i<20;i++)boss.definition.tick(boss,world.mobs);
  assert.equal(boss.bossState.phase,'windup');assert.equal(hits.length,0);
  controller.player.y=boss.y+1;
  for(let i=0;i<32;i++)boss.definition.tick(boss,world.mobs);
  assert.equal(hits.length,0);assert.equal(boss.bossState.phase,'recover');
  controller.player.y=boss.y;
  boss.bossState={phase:'windup',ticks:1,attack:1,x:controller.player.x,z:controller.player.z};
  boss.definition.tick(boss,world.mobs);assert.equal(hits.length,1);
});

test('either temple can be visited first; both physical seals are needed and consumed only once',()=>{
  const session=rig(),s=session.world.temples;
  use(session,'verity');assert.equal(s.opened,false);
  defeat(session,'verity');assert.equal(s.defeated.verity,true);
  use(session,'verity');use(session,'verity');assert.equal(s.opened,false);
  restoreSanctuary(session);use(session,'verity');assert.equal(s.opened,true);
  assert.equal(session.controller.inventory.slots.some(x=>x?.id.endsWith('.seal')),false);
  assert.equal(travel(session),true);
  assert.equal(session.world.temples.dimension,THIRD_TEMPLE);
});

test('dimension round trip preserves edits, inventory, dropped items, defeat and save validity',()=>{
  let session=rig();restoreSanctuary(session);defeat(session,'verity');use(session,'verity');use(session,'verity');
  session.world.setBlock(0,4,0,'diamond.block');
  session.controller.inventory.insert('bread',3);
  travel(session);
  assert.equal(session.world.blockIdAt(90,0,90),null);
  assert.deepEqual(session.world.findSpawn(),{x:.5,y:33,z:20.5});
  session.world.setBlock(4,33,4,'emerald.block');defeat(session,'terry');use(session,'crown');
  session=restoreWorld(parseWorldExport(JSON.stringify(captureWorld(session))));
  assert.equal(session.world.temples.defeated.terry,true);
  assert.ok(session.controller.inventory.slots.some(x=>x?.id==='temple.crown'));
  use(session,'return');travel(session);
  assert.equal(session.world.temples.dimension,'overworld');
  assert.equal(session.world.blockIdAt(0,4,0),'diamond.block');
  assert.ok(session.controller.inventory.slots.some(x=>x?.id==='bread'&&x.count===3));
  use(session,'verity');travel(session);
  assert.equal(session.world.blockIdAt(4,33,4),'emerald.block');
  assert.equal(session.world.mobs.entities.some(m=>m.definition.id==='terry.boss'&&m.alive),false);
  const damaged=captureWorld(session);damaged.world.temples.worlds.overworld.world.temples={};
  assert.throws(()=>parseWorldExport(JSON.stringify(damaged)),/damaged/);
});

test('hosted party travel is authoritative, checkpoints and returns with each inventory intact',()=>{
  const session=rig();restoreSanctuary(session);defeat(session,'verity');use(session,'verity');use(session,'verity');
  const room=new HostedSimulation({snapshot:captureWorld(session),owner:'owner',ownerName:'Owner',key:'TEST',profiles:{},bans:{}});
  const messages=[];
  const owner=room.connect('owner','Owner',p=>messages.push(p),()=>{});
  const guest=room.connect('guest','Guest',p=>messages.push(p),()=>{});
  guest.controller.inventory.insert('bread',2);
  room.receive(guest,{type:'templeTravel',dimension:THIRD_TEMPLE});
  assert.equal(room.world.templeTravel,undefined);
  use({world:room.world,controller:owner.controller},'verity');room.tick();
  assert.equal(room.world.temples.dimension,THIRD_TEMPLE);
  assert.equal(guest.controller.player.y,33);
  assert.ok(messages.some(p=>p.type==='welcome'&&p.world.temples.dimension===THIRD_TEMPLE));
  const reloaded=new HostedSimulation(room.checkpoint());
  reloaded.connect('owner','Owner',()=>{},()=>{});
  const returnedGuest=reloaded.connect('guest','Guest',()=>{},()=>{});
  assert.equal(reloaded.world.temples.dimension,THIRD_TEMPLE);
  use({world:reloaded.world,controller:returnedGuest.controller},'return');reloaded.tick();
  assert.equal(reloaded.world.temples.dimension,'overworld');
  assert.ok(returnedGuest.controller.inventory.slots.some(x=>x?.id==='bread'&&x.count===2));
});
