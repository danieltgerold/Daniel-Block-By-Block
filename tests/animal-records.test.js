import assert from 'node:assert/strict';
import test from 'node:test';
import { createLocalWorld } from '../src/local-worlds.js';
import { captureWorld, parseWorldExport, restoreWorld } from '../src/world-save.js';

const local=()=>createLocalWorld({name:'Compact animal fixture',type:'superflat'});
const count=data=>data.animalChunks.reduce((n,[,,species])=>n+Object.values(species).reduce((m,coords)=>m+coords.length/3,0),0);

test('v1 imports compact 2,000 encountered animals and discard transient hostile snapshots',t=>{
  const game=local(), old=captureWorld(game);
  old.version=1;
  const entities=Array.from({length:2000},(_,i)=>({
    id:i+1,type:['pig','sheep','cow','chicken'][i%4],x:i%80-40+.64,y:4.125,z:Math.floor(i/80)+.1,
    yaw:2.6,health:2,baby:true,growthTicks:2000,vx:.33,vy:.72,vz:.06,deathTicks:0,breedingCooldown:800,eggTimer:789,phase:21,
  }));
  entities.push({...entities[0],type:'zombie',id:2001});
  old.world.mobs={tick:400,serial:2001,encounteredOnly:true,entities};
  const legacy=JSON.stringify(old), compact=parseWorldExport(legacy), compactBytes=Buffer.byteLength(JSON.stringify(compact));
  assert.equal(compact.version,2);
  assert.equal(count(compact.world.mobs),2000);
  assert.equal(compact.world.mobs.entities.length,0);
  assert.ok(compactBytes < Buffer.byteLength(legacy)/4);
  t.diagnostic('Whole-save JSON bytes: '+Buffer.byteLength(legacy)+' → '+compactBytes);
});

test('a blocked animal record restores once on safe ground with defaults and stays removed after death',()=>{
  const first=local(), {world,controller}=first;
  world.doMobSpawning=false;
  controller.teleport({x:33.5,y:4,z:.5});
  const pig=world.mobs.spawn('pig',{x:38.25,y:4,z:1.25},{baby:true});
  pig.health=2;
  world.mobs.recordEncounters();
  controller.teleport({x:16.5,y:4,z:16.5});
  world.setBlock(38,4,1,'stone');

  const resumed=restoreWorld(captureWorld(first));
  const mobs=resumed.world.mobs;
  assert.equal(mobs.entities.length,0);
  mobs.tick();
  assert.equal(mobs.entities.length,0);
  assert.equal(count(mobs.save()),1);
  resumed.controller.teleport({x:33.5,y:4,z:.5});
  resumed.world.getMobEncounterPlayers=()=>[resumed.controller.player,{x:34.5,y:4,z:.5}];
  mobs.tick();
  const [animal]=mobs.entities;
  assert.equal(mobs.entities.length,1);
  assert.equal(animal.health,10);
  assert.equal(animal.baby,false);
  assert.equal(animal.breedingCooldown,0);
  assert.ok(animal.y>=5 || Math.floor(animal.x)!==38 || Math.floor(animal.z)!==1);
  assert.ok(resumed.world.isSupported(animal,animal.width/2));
  assert.equal([...mobs.animalRecords.pending()].length,0);

  for(let i=0;i<3;i++){
    resumed.controller.teleport({x:80.5,y:4,z:.5});mobs.tick();
    resumed.controller.teleport({x:33.5,y:4,z:.5});mobs.tick();
  }
  assert.equal(mobs.entities.length,1);
  assert.equal(count(mobs.save()),1);
  const reopened=restoreWorld(captureWorld(resumed));
  reopened.world.mobs.tick();
  assert.equal(reopened.world.mobs.entities.length,1);
  reopened.world.mobs.takeDamage(reopened.world.mobs.entities[0],50);
  assert.equal(count(reopened.world.mobs.save()),0);
});

test('companion inventory and an ongoing mining job survive and rebuild targeting',()=>{
  const game=local(),{world,controller}=game;
  controller.teleport({x:.5,y:4,z:.5});
  const verity=world.mobs.spawn('verity',{x:2.5,y:4,z:3.5},{force:true});
  world.setBlock(3,4,3,'oak.log');
  const jobs=world.mobs.companions, state=jobs.state(verity);
  state.gifts=[{id:'stone.axe',count:1,damage:4}];
  const {offer}=jobs.plan(verity,'gather','oak.log',2,null);
  assert.ok(offer);
  Object.assign(state,{job:{...offer,done:1,goal:'work',deadline:999,cargo:[{id:'oak.log',count:1}],
    payment:{id:'bread',count:1},loan:{id:'wood.axe',count:1,damage:3},target:world.blockAt(3,4,3),provider:()=>true}});
  const copy=restoreWorld(parseWorldExport(JSON.stringify(captureWorld(game))));
  const restored=copy.world.mobs.entities.find(m=>m.definition.id==='verity'), j=copy.world.mobs.companions;
  const loaded=j.state(restored);
  assert.deepEqual(loaded.gifts,state.gifts);
  assert.equal(loaded.job.done,1);
  assert.deepEqual(loaded.job.loan,state.job.loan);
  assert.deepEqual(loaded.job.payment,state.job.payment);
  assert.deepEqual(loaded.job.cargo,state.job.cargo);
  assert.deepEqual(loaded.recovery,[]);
  j.chooseTarget(restored,loaded.job);
  assert.equal(loaded.job.target.id,'oak.log');
  assert.equal(loaded.job.target.x,3);
});
