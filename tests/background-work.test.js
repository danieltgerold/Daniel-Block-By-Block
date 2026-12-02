import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Scene } from 'three';
import { VoxelWorld } from '../src/voxel-world.js';
import { ChunkRenderer } from '../src/chunk-renderer.js';
import { terrainMeshData, liquidMeshData } from '../src/terrain-mesh-data.js';
import { TerrainMeshWorld, chunkMeshEdits, meshWorldHeader } from '../src/terrain-mesh-world.js';
import { DroppedItems } from '../src/dropped-items.js';
import { PlayerInventory } from '../src/inventory.js';

test('worker mesh snapshots preserve a shared water boundary and update after removing a torch',()=>{
  const world=new VoxelWorld();
  world.setBlock(15,5,2,'water',{level:1});
  world.setBlock(16,5,2,'water',{level:2});
  world.setBlock(16,4,2,'torch');
  while(!world.light.settled)world.light.tick();
  const replica=new TerrainMeshWorld(meshWorldHeader(world));
  const sync=()=>replica.sync([0,1].map(x=>[x,0,chunkMeshEdits(world,x,0)]));
  sync();
  const wet=replica.build({x:0,z:0,level:1,terrain:true,water:true});
  assert.deepEqual(wet.liquid,liquidMeshData(world,0,0));
  assert.deepEqual(wet.solid,terrainMeshData(world,0,0,1));
  world.setBlock(16,4,2,null);
  while(!world.light.settled)world.light.tick();
  sync();
  const dark=replica.build({x:0,z:0,level:1,terrain:true,water:true});
  assert.deepEqual(dark.solid,terrainMeshData(world,0,0,1));
  assert.notDeepEqual(dark.solid.lights,wet.solid.lights);
});

test('a queued job cannot upload a mesh superseded by an edit or world disposal',()=>{
  const workers=[];
  const createWorker=()=>{
    const worker={
      postMessage(data){
        if(data.header)this.replica=new TerrainMeshWorld(data.header);
        else this.job=data;
      },
      complete(){
        const job=this.job;
        this.replica.sync(job.regions);
        this.onmessage({data:{worldId:job.worldId,id:job.id,mesh:{...this.replica.build(job),syncMs:0}}});
      },
      terminate(){this.terminated=true;},
    };
    workers.push(worker);return worker;
  };
  const world=new VoxelWorld(),scene=new Scene(),camera=new PerspectiveCamera(75,1,.05,128);
  camera.position.set(8,10,8);camera.lookAt(8,4,-10);
  const renderer=new ChunkRenderer(world,scene,null,{workerMeshes:true,createWorker,viewDistance:45});
  renderer.update(camera);
  const id=workers[0].job.x+','+workers[0].job.z;
  const entry=renderer.chunks.get(id);
  world.setBlock(entry.cx*16+2,4,entry.cz*16+2,'stone');
  workers[0].complete();
  renderer.update(camera);
  assert.equal(entry.mesh,null);
  assert.ok(entry.terrainDirty);
  for(const worker of workers)if(worker.job)worker.complete();
  renderer.update(camera);
  assert.ok(entry.mesh);
  renderer.dispose();
  assert.ok(workers.every(worker=>worker.terminated));
  assert.equal(scene.children.length,0);
});

test('an idle furnace wakes on input or fuel and a settled drop wakes when its support is mined',()=>{
  const world=new VoxelWorld();
  world.setBlock(8,4,8,'furnace');
  const furnace=world.furnaceAt(8,4,8);
  assert.equal(world.activeFurnaces.size,0);
  furnace.slots[0]={id:'sand',count:1};
  furnace.slots[1]={id:'coal',count:1};
  world.step(.05);
  assert.ok(furnace.burnTime>0);
  assert.equal(world.blockStateAt(8,4,8).lit,true);
  const drops=world.droppedItems=new DroppedItems(world,new PlayerInventory());
  const pile=drops.spawn('dirt',1,{x:.5,y:4,z:.5});
  for(let tick=0;tick<60;tick++)drops.step(null,{pickup:false});
  assert.ok(pile.resting);
  world.setBlock(0,3,0,null);
  assert.equal(pile.resting,false);
  for(let tick=0;tick<4;tick++)drops.step(null,{pickup:false});
  assert.ok(pile.y<4);
});
