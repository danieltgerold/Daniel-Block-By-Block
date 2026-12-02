import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Window } from 'happy-dom';
import { TitleMenu } from '../src/title-menu.js';
import { VoxelWorld } from '../src/voxel-world.js';
import { MovementController } from '../src/movement.js';
import { buildChunkMesh } from '../src/voxel-mesh.js';
import { buildWaterMesh } from '../src/fluid-mesh.js';
import { CaveAmbience, isInsideGeneratedCave } from '../src/cave-ambience.js';

const place=()=>new VoxelWorld({type:'generated',seed:'Templecraft'});
const walk=(controller,yaw,ticks)=>{
  for (let tick=0;tick<ticks;tick++) controller.update(.05,{yaw,forward:true});
};

test('fresh Create World forms show Generated Terrain and keep a manual choice until closed',async t=>{
  const window=new Window({settings:{disableJavaScriptEvaluation:true,disableJavaScriptFileLoading:true,disableCSSFileLoading:true}});
  t.after(()=>{window.happyDOM.abort();window.close();});
  window.document.write(readFileSync(new URL('../index.html',import.meta.url),'utf8'));
  let session;
  const store={ create:async slot=>({ slot, id:'fixture', revision:1 }) };
  const menu=new TitleMenu(window.document,{store,onPlay:next=>{session=next;}});
  await menu.openPage('create',1);
  assert.equal(menu.fields.type.value,'generated');
  assert.ok(menu.fields.seed.value);
  menu.fields.type.value='superflat';
  menu.syncSeed();
  await menu.openPage('create',1);
  assert.equal(menu.fields.type.value,'superflat');
  await menu.create();
  assert.equal(session.world.type,'superflat');
  await menu.openPage('title');
  await menu.openPage('create',1);
  assert.equal(menu.fields.type.value,'generated');
});

test('walk-in cave uses the same cutouts for collision, mining and both mesh details',()=>{
  const world=place(),player=new MovementController(world);
  world.doMobSpawning=false;
  player.teleport({x:-342.5,y:79,z:-363.5});
  const ambience = new CaveAmbience(() => 0);
  const entrance = player.eyePosition();
  assert.equal(isInsideGeneratedCave(world,entrance),false);
  assert.equal(ambience.update(30,world,entrance),false);
  walk(player,0,150);
  assert.ok(player.player.y<68 && player.player.z<-372);
  const inside = player.eyePosition();
  assert.equal(isInsideGeneratedCave(world,inside),true);
  assert.equal(ambience.update(15,world,inside),false);
  assert.equal(ambience.update(1,world,inside),true);
  assert.equal(ambience.update(10,world,inside),false);
  assert.equal(ambience.update(60,world,entrance),false);
  assert.ok(!world.intersectsPlayer(player.player));
  assert.equal(world.blockIdAt(-343,0,-379),'bedrock');
  const {x,y,z}=player.player;
  const wall=world.raycast({x,y:y+1,z},{x:1,y:0,z:0},6);
  assert.ok(wall && world.blockAt(wall.x,wall.y,wall.z).definition.solid);
  for (const level of [1,4]) {
    const geometry=buildChunkMesh(world,Math.floor(x/16),Math.floor(z/16),level);
    assert.ok(geometry.positions.some((p,i)=>i%3===1 && p>58 && p<68));
  }
});

test('the 6-block-wide river crosses a chunk edge on foot and by boat',()=>{
  const world=place(),player=new MovementController(world);
  world.doMobSpawning=false;
  for (let x=-2;x<=10;x++) assert.equal(world.blockIdAt(x,62,331),'water');
  assert.equal(Array.from({length:15},(_,i)=>world.generator.waterSpan(0,324+i)).filter(Boolean).length,6);
  player.teleport({x:-2.5,y:64,z:327.5});
  walk(player,-Math.PI/2,60);
  assert.ok(player.player.x>0 && player.player.y===64);
  player.teleport({x:-15,y:80,z:320});
  const boat=world.boats.place('oak',{origin:{x:-1.5,y:66,z:331.5},direction:{x:0,y:-1,z:0},reach:6},-Math.PI/2);
  assert.ok(boat && world.boats.board(boat,player));
  walk(player,-Math.PI/2,24);
  assert.ok(boat.x>0 && boat.y>62);
});

test('contained underground pools render, and a natural lava bank wakes only when opened',()=>{
  const world=place();
  assert.equal(world.lava.pending.size,0);
  assert.equal(world.fluids.pending.size,0);
  assert.ok(buildWaterMesh(world,-19,-26,world.lava).indices.length);
  assert.ok(buildWaterMesh(world,-14,-27,world.fluids).positions.some((n,i)=>i%3===1 && n===43));
  assert.deepEqual(world.light.levels(-294,12,-416),[0,13]);
  const source=world.raycast({x:-290.5,y:14,z:-415.5},{x:0,y:-1,z:0},5,{liquidSources:true});
  assert.equal(world.blockIdAt(source.x,source.y,source.z),'lava');
  assert.ok(world.setBlock(-294,11,-416,false));
  assert.equal(world.lava.pending.size,1);
  for (let tick=0;tick<31;tick++) world.lava.tick();
  assert.equal(world.blockIdAt(-294,11,-416),'lava');
  assert.equal(world.blockIdAt(-169,82,-423),'lava');
  assert.equal(world.blockIdAt(-169,83,-423),null);
});


test('new cave routes have dry walk-in entrances near spawn, while version one keeps the old terrain',()=>{
  for(const seed of ['Templecraft','Temple 17','Ridge walk']){
    const world=new VoxelWorld({type:'generated',seed}), generator=world.generator;
    const {x,z}=generator.spawn;
    world.doMobSpawning=false;
    const entrances=[...generator.caves.nearAnchors(x-96,z-96,x+96,z+96)].flatMap(anchor=>anchor.mouths)
      .filter(m=>m.new && !m.shaft && Math.hypot(x-m.x,z-m.z)<=96)
      .sort((a,b)=>Math.hypot(x-a.x,z-a.z)-Math.hypot(x-b.x,z-b.z));
    const player=new MovementController(world);
    let depth=0;
    for(const m of entrances.slice(0,3)){
      const px=m.x+m.dx*6+.5,pz=m.z+m.dz*6+.5;
      const floor=world.raycastRaw({x:px,y:190,z:pz},{x:0,y:-1,z:0},190,{solidOnly:true});
      if(!floor)continue;
      player.teleport({x:px,y:floor.y+1,z:pz});
      for(let tick=0;tick<110;tick++){
        player.update(.05,{yaw:Math.atan2(m.dx,m.dz),forward:true});
        const {x,y,z}=player.player;
        depth=Math.max(depth,generator.surface(Math.floor(x),Math.floor(z))+1-y);
      }
      if(depth>4)break;
    }
    assert.ok(depth>4,seed+' has a walk-in route within 96 blocks');
  }
  const legacy=new VoxelWorld({type:'generated',seed:'Templecraft',generatorVersion:1});
  const copy=new VoxelWorld();
  copy.load(legacy.save());
  assert.equal(copy.generatorVersion,1);
  assert.deepEqual(copy.generator.caveData(0,-2),legacy.generator.caveData(0,-2));
  assert.notDeepEqual(place().generator.caveData(0,-2),legacy.generator.caveData(0,-2));
});
