import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { VoxelWorld } from '../src/voxel-world.js';
import { ChunkRenderer } from '../src/chunk-renderer.js';
import { buildChunkMesh } from '../src/voxel-mesh.js';
import { buildWaterMesh } from '../src/fluid-mesh.js';
import { terrainMeshData,liquidMeshData } from '../src/terrain-mesh-data.js';

test('singleplayer bounds fluid batches and leaves overflowing work queued in FIFO order', () => {
  const world=new VoxelWorld();
  world.doMobSpawning=false;
  world.randomTickSpeed=0;
  const counts=[];
  for (const fluid of [world.fluids,world.lava]) {
    const seen=[];
    fluid.matches=()=>true;
    fluid.at=()=>({});
    fluid.update=x=>seen.push(x);
    const due=new Map();
    for(let i=0;i<1100;i++){
      const key=i+',8,0';
      due.set(key,{x:i,y:8,z:0});fluid.pending.set(key,1);
    }
    fluid.queue.set(1,due);
    counts.push(seen);
  }
  world.step(.05);
  assert.equal(counts[0].length,512);
  assert.equal(counts[1].length,256);
  assert.equal(world.fluids.pending.size,588);
  assert.equal(world.lava.pending.size,844);
  for(let i=0;i<4;i++)world.step(.05);
  assert.deepEqual(counts[0],Array.from({length:1100},(_,i)=>i));
  assert.deepEqual(counts[1],counts[0]);
  assert.equal(world.fluids.pending.size,0);
  assert.equal(world.lava.pending.size,0);
});

test('budgeted fluid waves reach the same settled world as unbudgeted waves',()=>{
  const make=()=>{
    const w=new VoxelWorld();w.doMobSpawning=false;w.randomTickSpeed=0;
    w.setBlock(0,4,0,'water');w.setBlock(2,4,0,'stone');
    return w;
  };
  const limited=make(),unlimited=make();
  for(let i=0;i<400;i++){
    limited.fluids.tick(2);
    unlimited.fluids.tick();
  }
  assert.equal(limited.fluids.pending.size,0);
  const edits=w=>[...w.edits()].map(({x,y,z,id,state})=>[x,y,z,id,state]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  assert.deepEqual(edits(limited),edits(unlimited));
});

test('lighting waves invalidate meshes once after settling and keep existing meshes visible',()=>{
  const world=new VoxelWorld(),scene=new THREE.Scene();
  const renderer=new ChunkRenderer(world,scene,null,{workerMeshes:false});
  const entry=renderer.rebuild(0,0,1);
  entry.visible=true;entry.mesh.visible=true;
  const geometry=entry.mesh.geometry;
  const initial=entry.terrainVersion;
  const originalReady=world.light.readyAt.bind(world.light);
  let settled=false;
  world.light.readyAt=()=>settled;
  for(let i=0;i<12;i++){
    world.light.markDirty('0,0');
    renderer.collectLightChanges();
    assert.equal(entry.terrainVersion,initial);
    assert.equal(entry.mesh.geometry,geometry);
    assert.equal(entry.mesh.visible,true);
  }
  assert.equal(renderer.pendingLight.size,1);
  settled=true;renderer.collectLightChanges();
  assert.equal(renderer.pendingLight.size,0);
  assert.equal(entry.terrainVersion,initial+1);
  renderer.collectLightChanges();
  assert.equal(entry.terrainVersion,initial+1);
  world.light.readyAt=originalReady;
  renderer.dispose();
});

test('unloading a chunk clears its deferred light work',()=>{
  const world=new VoxelWorld(),renderer=new ChunkRenderer(world,new THREE.Scene(),null,{workerMeshes:false});
  const entry=renderer.rebuild(0,0,1);
  world.light.readyAt=()=>false;
  world.light.markDirty('0,0');renderer.collectLightChanges();
  assert.equal(renderer.pendingLight.size,1);
  renderer.release('0,0',entry);
  assert.equal(renderer.pendingLight.size,0);
  renderer.dispose();
});

test('a late worker result cannot acknowledge lighting changes that happened after dispatch',()=>{
  const world=new VoxelWorld(),renderer=new ChunkRenderer(world,new THREE.Scene(),null,{workerMeshes:false});
  const entry=renderer.rebuild(0,0,1),revisionAtDispatch=world.light.revision;
  const data=terrainMeshData(world,0,0,1),bounds=world.chunkBounds(0,0);
  world.light.readyAt=()=>false;
  world.light.markDirty('0,0');renderer.collectLightChanges();
  renderer.applyTerrain(0,0,1,entry,data,bounds,revisionAtDispatch);
  assert.equal(entry.terrainLightRevision,revisionAtDispatch);
  world.light.readyAt=()=>true;renderer.collectLightChanges();
  assert.equal(entry.terrainDirty,true);
  renderer.dispose();
});

test('compact terrain and sloped-water normals preserve exact shader inputs and reduce upload bytes',()=>{
  const world=new VoxelWorld();
  world.setBlock(1,4,1,'oak.stairs');
  world.setBlock(3,4,3,'snow',{layers:3});
  world.setBlock(6,4,6,'water');
  world.setBlock(7,4,6,'water',{level:4,falling:false});
  const terrain=buildChunkMesh(world,0,0),packed=terrainMeshData(world,0,0,1);
  assert.ok(packed.normals instanceof Int8Array);
  assert.deepEqual([...packed.normals],terrain.normals);
  assert.equal(packed.normals.byteLength,terrain.normals.length);
  const water=buildWaterMesh(world,0,0),liquid=liquidMeshData(world,0,0).water;
  assert.ok(liquid.normals instanceof Int8Array);
  assert.deepEqual([...liquid.normals],water.normals);
  assert.ok(water.positions.some((n,i)=>i%3===1 && !Number.isInteger(n)));
  assert.deepEqual([...liquid.lights],[...new Float32Array(water.lights)]);
});
