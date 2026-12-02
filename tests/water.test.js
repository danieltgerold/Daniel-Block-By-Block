import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { VoxelWorld } from '../src/voxel-world.js';
import { readFileSync } from 'node:fs';
import { createPlayer, MovementController, stepPlayer } from '../src/movement.js';
import { PlayerMotionAudio } from '../src/movement-audio.js';
import { BlockParticles } from '../src/block-particles.js';
import { PlayerVitals } from '../src/player-vitals.js';
import { ImpactAudio } from '../src/impact-audio.js';
import { actionSamples } from '../src/sound-cues.js';
import { ITEMS, OFFHAND } from '../src/inventory.js';
import { BlockPlacement } from '../src/block-placement.js';
import { placeBlock } from '../src/block-actions.js';
import { isWaterSource, waterCorner, waterSurfaceAt } from '../src/fluid-surface.js';
import { buildWaterMesh } from '../src/fluid-mesh.js';
import { ChunkRenderer } from '../src/chunk-renderer.js';
import { getFaceMaterial } from '../src/block-assets.js';
import { createEmptyHand, updateEmptyHand, createPlayerModel, animatePlayerModel, syncEquipment } from '../src/player-visuals.js';
import { commandCompletions } from '../src/chat-commands.js';
import { RECIPES, BUCKET_RECIPE } from '../src/recipes.js';
const tick = (w, n = 5) => { for (let i = 0; i < n; i++) w.step(.05); };
const stack = (id, count = 1) => ({ id, count });
const source = (w, x, y = 0, z = 0) => w.setBlock(x, y, z, 'water');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
function bucketFixture() {
  const w = new VoxelWorld({ depth: 3 }), c = new MovementController(w); c.teleport({ x: .5, y: 0, z: 2.5 });
  const p = new BlockPlacement({ controller: c, world: w, getAim: () => ({ yaw: 0, pitch: -.4 }), canInteract: () => true });
  // Aim directly down for exact source/ground targeting from the current eye.
  p.getAim = () => ({ yaw: 0, pitch: -Math.PI / 2 });
  return { w, c, p };
}

test('Door arms stay hidden through equip/swing in both hands; buckets use independent flat icons, stacks and item poses', () => {
  const c = new MovementController(new VoxelWorld({ depth: 3 })), hand = createEmptyHand(), model = createPlayerModel();
  for (const id of ['oak.door', 'pine.door']) for (const p of [0, .35, .8]) {
    c.inventory.slots[0] = stack(id); c.inventory.slots[OFFHAND] = stack(id);
    const pose = { swingActive: p > 0, swingProgress: p, equipHeight: .4, phase: 0, amount: 0, crouch: 0, torsoYaw: 0, headYaw: 0, aimPitch: 0 };
    updateEmptyHand(hand, pose, c.inventory); assert.equal(hand.rig.visible, false);
    for (const wrist of hand.itemHands) assert.equal(wrist.children.length, 1, 'held item has no duplicate arm');
    animatePlayerModel(model, { x: 0, y: 0, z: 0 }, pose, 1, c.inventory); syncEquipment(model, c.inventory);
    assert.equal(model.userData.parts['Right Arm'].visible, true); assert.equal(model.userData.parts['Left Arm'].visible, true);
  }
  c.inventory.slots[0] = null; updateEmptyHand(hand, { swingActive: false }, c.inventory); assert.equal(hand.rig.visible, true);
  for (const [id, cap] of [['bucket', 16], ['water.bucket', 1]]) {
    assert.equal(ITEMS.get(id).maxStack, cap); assert.ok(commandCompletions('/give ').includes(`/give ${id} `));
    c.inventory.slots[0] = stack(id); updateEmptyHand(hand, { swingActive: false }, c.inventory);
    assert.equal(hand.mainItem.geometry.type, 'BufferGeometry'); near(hand.mainItem.geometry.boundingBox.max.z-hand.mainItem.geometry.boundingBox.min.z,1/16); assert.equal(hand.itemHands[0].visible, true);
  }
  assert.notEqual(ITEMS.get('bucket').icon, ITEMS.get('water.bucket').icon);
  assert.equal(RECIPES.recipes.has('bucket'), true); assert.deepEqual(BUCKET_RECIPE.output, stack('bucket'));
});

test('bucket use exchanges exactly one item, drops full-inventory overflow, obeys reach/obstruction and old Creative rules', () => {
  const { w, c, p } = bucketFixture();
  c.inventory.slots[0] = stack('water.bucket'); c.inventory.changed(); assert.equal(p.attempt(), true); assert.equal(c.inventory.mainHand.id, 'bucket');
  assert.ok(isWaterSource(w.blockAt(0, 0, 2))); assert.equal(w.raycast({ x: .5, y: 2, z: 2.5 }, { x: 0, y: -1, z: 0 }).y, -1);
  assert.equal(p.attempt(), true); assert.equal(c.inventory.mainHand.id, 'water.bucket'); assert.equal(w.blockIdAt(0, 0, 2), null);
  source(w, 0, 0, 2); c.inventory.slots[0] = stack('bucket', 3); c.inventory.changed(); assert.equal(p.attempt(), true);
  assert.equal(c.inventory.slots[0].count, 2); assert.equal(c.inventory.slots[1].id, 'water.bucket');
  for (let i = 1; i < 36; i++) c.inventory.slots[i] = stack('stone', 64);
  source(w, 0, 0, 2); assert.equal(p.attempt(), true); assert.equal(c.drops.total(), 1n); assert.equal(c.drops.piles[0].item, 'water.bucket');
  w.setBlock(0, 0, 2, 'water', { level: 1 }); c.inventory.slots[0] = stack('bucket'); c.inventory.changed(); assert.equal(p.attempt(), false);
  assert.equal(w.blockStateAt(0, 0, 2).level, 1);
  source(w, 0, 0, 2); w.setBlock(0, 1, 2, 'glass'); assert.equal(p.attempt(), false); assert.ok(isWaterSource(w.blockAt(0, 0, 2)));
  w.setBlock(0, 1, 2, false); c.configure('reach', .1); assert.equal(p.attempt(), false);
  c.setGameMode('creative'); assert.equal(p.attempt(), true); assert.equal(c.inventory.mainHand.id, 'bucket');
  c.inventory.slots[0] = stack('water.bucket'); c.inventory.changed(); assert.equal(p.attempt(), true); assert.equal(c.inventory.mainHand.id, 'water.bucket');
  assert.ok(isWaterSource(w.blockAt(0, 0, 2)));
  const placed = placeBlock(w, 'oak.slab', { x: 0, y: -1, z: 2, normal: { x: 0, y: 1, z: 0 }, point: { x: .5, y: 0, z: 2.5 } }, 0);
  assert.ok(placed); assert.equal(w.blockIdAt(0, 0, 2), 'oak.slab');
});

test('water advances only every five ticks, reaches level seven, settles, recedes and resumes identically across frame rates', () => {
  const w = new VoxelWorld({ depth: 3 }); source(w, 0); tick(w, 4); assert.equal(w.fluids.cells.size, 1); tick(w, 1); assert.equal(w.blockStateAt(1, 0, 0).level, 1);
  tick(w, 75); assert.equal(w.blockStateAt(7, 0, 0).level, 7); assert.equal(w.blockIdAt(8, 0, 0), null); assert.equal(w.fluids.pending.size, 0);
  assert.equal(w.fluids.cells.size, 113);
  const restored = new VoxelWorld({ depth: 3 }); restored.load(JSON.parse(JSON.stringify(w.save()))); assert.deepEqual(restored.blockStateAt(7, 0, 0), w.blockStateAt(7, 0, 0));
  w.setBlock(0, 0, 0, false); tick(w, 150); assert.equal(w.fluids.cells.size, 0); assert.equal(w.fluids.pending.size, 0);
  const snapshots = [];
  for (const fps of [2, 30, 144]) { const world = new VoxelWorld({ depth: 3 }), controller = new MovementController(world); source(world, 0); for (let f = 0; f < fps * 3; f++) controller.update(1 / fps, { gameplayEnabled: false }); snapshots.push(JSON.stringify([...world.edits()].map(e => [e.x, e.y, e.z, e.state]).sort())); assert.equal(controller.totalSteps, 60); }
  assert.equal(snapshots[0], snapshots[1]); assert.equal(snapshots[1], snapshots[2]);
});

test('water favors a nearby drop, falls before spreading, renews trenches/pools, and cannot occupy partial blocks', () => {
  const w = new VoxelWorld({ depth: 3 }); w.setBlock(2, -1, 0, false); source(w, 0); tick(w);
  assert.equal(w.blockIdAt(1, 0, 0), 'water'); assert.equal(w.blockIdAt(-1, 0, 0), null); tick(w, 20); assert.equal(w.blockStateAt(2, -1, 0).falling, true);
  const falls = new VoxelWorld({ depth: 0 }); falls.setBlock(0, -1, 0, 'stone'); source(falls, 0, 2); tick(falls); assert.equal(falls.blockStateAt(0, 1, 0).falling, true); assert.equal(falls.blockIdAt(1, 2, 0), null);
  tick(falls, 10); assert.equal(falls.blockIdAt(1, 0, 0), 'water');
  const trench = new VoxelWorld({ depth: 3 }); source(trench, 0); source(trench, 2); tick(trench, 10); assert.ok(isWaterSource(trench.blockAt(1, 0, 0)));
  trench.setBlock(1, -1, 0, false); tick(trench); assert.ok(isWaterSource(trench.blockAt(1, 0, 0)), 'renewed source persists without support');
  const pool = new VoxelWorld({ depth: 3 }); source(pool, 0, 0, 0); source(pool, 1, 0, 1); tick(pool, 10); assert.ok(isWaterSource(pool.blockAt(1, 0, 0))); assert.ok(isWaterSource(pool.blockAt(0, 0, 1)));
  for (const id of ['oak.slab', 'oak.stairs', 'oak.fence']) { const world = new VoxelWorld({ depth: 3 }); world.setBlock(1, 0, 0, id); source(world, 0); tick(world, 45); assert.equal(world.blockIdAt(1, 0, 0), id); }
});

test('water chunk surfaces connect, cull internal faces and preserve transparent depth; players/items sink, swim and follow currents', () => {
  const w = new VoxelWorld({ depth: 3 }); source(w, 15); w.setBlock(16, 0, 0, 'water', { level: 1 });
  const corner = waterCorner(w, 16, 0, 0), a = buildWaterMesh(w, 0, 0), b = buildWaterMesh(w, 1, 0);
  assert.ok(a.positions.some((v, i) => i % 3 === 1 && Math.abs(v - corner) < 1e-8)); assert.ok(b.positions.some((v, i) => i % 3 === 1 && Math.abs(v - corner) < 1e-8));
  const water = getFaceMaterial('water'); assert.equal(water.transparent, true); assert.equal(water.depthWrite, false); assert.equal(water.depthTest, true);
  const renderer = new ChunkRenderer(w, new THREE.Scene(), getFaceMaterial('dirt'));
  const chunk = renderer.rebuild(0, 0, 1); assert.equal(chunk.waterMesh.material, water); assert.equal(chunk.waterMesh.renderOrder, 2); renderer.dispose();
  const pool = new VoxelWorld({ depth: 0 });
  for (let x = -2; x < 3; x++) for (let z = -2; z < 3; z++) for (let y = -3; y < 2; y++) source(pool, x, y, z);
  const c = new MovementController(pool); c.teleport({ x: .5, y: 0, z: .5 }); c.update(.05); assert.ok(c.player.y <= 0); assert.ok(c.player.vy < 0);
  c.player.vy = 0; c.update(.05, { jump: true }); assert.ok(c.player.y > 0);
  const item = c.drops.spawn('bucket', 1, { x: 1.5, y: 0, z: 1.5 }, { thrown: true, velocity: { y: 0 } }); c.update(.1); assert.ok(item.y < 0); assert.ok(item.vy < 0);
  assert.equal(pool.fluids.submerged({ x: .5, y: .5, z: .5 }), true); assert.equal(pool.fluids.submerged({ x: .5, y: 3, z: .5 }), false);
  c.setGameMode('creative'); c.player.flying = true; c.player.vy = 0; const y = c.player.y; c.update(.05); near(c.player.y, y);
  const current = w.fluids.current(15, 0, 0); assert.ok(current.x > 0); near(current.z, 0); assert.ok(waterSurfaceAt(w, { x: 15.5, y: .1, z: .5 }) > .1);
  const scaled = [1, 2].map(size => {
    const swimmer = new MovementController(pool); swimmer.configure('size', size); swimmer.configure('speed', 6); swimmer.configure('jump', 2);
    swimmer.teleport({ x: .5, y: 0, z: .5 }); swimmer.update(.05, { forward: true, jump: true }); return swimmer.player;
  });
  near(scaled[1].y, scaled[0].y * 2); near(scaled[1].vy, scaled[0].vy * 2); near(scaled[1].vz, scaled[0].vz * 2);
});


test('water-entry audio uses the pre-drag impact speed and waits for a dry spell before replaying', () => {
  const world=new VoxelWorld({depth:3});
  world.setBlock(0,0,0,'water');
  const sounds=[];
  const dryPlayer=(y,vy)=>({...createPlayer(),x:.5,y,z:.5,vy,grounded:false,inWater:false});
  let player=dryPlayer(1.1,-.4);
  const audio=new PlayerMotionAudio(world,{play:event=>sounds.push(event)},player);
  stepPlayer(player,{},world);
  assert.ok(player.inWater);
  assert.equal(player.waterEntrySpeed,.4);
  audio.tick(player,false,1);
  assert.deepEqual(sounds,['water.splash']);
  audio.tick({...player,inWater:false},false,2);
  audio.tick(player,false,3);
  assert.deepEqual(sounds,['water.splash']);
  for (let tick=4;tick<=8;tick++) audio.tick({...player,inWater:false},false,tick);
  player=dryPlayer(1.22,-.8);
  stepPlayer(player,{},world);
  assert.ok(player.inWater);
  assert.equal(player.waterEntrySpeed,.8);
  audio.tick(player,false,9);
  assert.deepEqual(sounds,['water.splash','water.splash.heavy']);

  const impact=new ImpactAudio();
  for (const cue of sounds) {
    const pool=actionSamples[cue];
    assert.equal(pool.length,cue==='water.splash' ? 3 : 2);
    for (const file of pool) {
      const asset=readFileSync(new URL('../src/assets/audio/foley/'+file,import.meta.url));
      assert.equal(asset.toString('ascii',8,12),'WAVE');
      impact.clips.set(file,{});
    }
    let previous;
    for (let i=0;i<pool.length*3;i++) {
      const next=impact.nextVariant(pool,true);
      assert.notEqual(next,previous);
      previous=next;
    }
  }
});

test('air tracks the scaled, crouching eye, drowns every 20 ticks after depletion, and refills on surfacing', () => {
  const world=new VoxelWorld({depth:3});
  world.doMobSpawning=false;
  world.naturalRegeneration=false;
  for(let z=-1;z<4;z++) for(let x=-1;x<4;x++) for(let y=0;y<3;y++){
    if(x===-1 || x===3 || z===-1 || z===3) world.setBlock(x,y,z,'stone');
    else world.setBlock(x,y,z,'water');
  }
  const c=new MovementController(world), hits=[];
  c.vitals.onDamage=event=>hits.push(event);
  c.particles=new BlockParticles(world,{random:()=>.5});
  c.teleport({x:1.5,y:2,z:1.5});
  assert.equal(world.fluids.submerged(c.eyePosition()),false);
  c.configure('size',.5);
  assert.equal(world.fluids.submerged(c.eyePosition()),true);
  c.configure('size',1);
  c.teleport({x:1.5,y:1.55,z:1.5});
  assert.equal(world.fluids.submerged(c.eyePosition()),false);
  c.player.crouching=true;
  assert.equal(world.fluids.submerged(c.eyePosition()),true);

  c.teleport({x:1.5,y:0,z:1.5});
  for(let i=0;i<319;i++) c.update(.05);
  assert.deepEqual([c.vitals.air,c.vitals.health,hits.length],[-19,20,0]);
  c.update(.025);
  assert.equal(c.vitals.air,-19);
  c.update(.025);
  assert.deepEqual([c.vitals.air,c.vitals.health],[0,18]);
  assert.equal(c.particles.active.filter(id=>c.particles.pool[id].kind==='bubble').length,8);
  for(let i=0;i<20;i++) c.update(.05);
  assert.deepEqual(hits,[{amount:2,source:'drowning'},{amount:2,source:'drowning'}]);
  const saved=c.savePlayer();
  assert.equal(new PlayerVitals(saved).air,0);
  assert.equal(new PlayerVitals({health:10}).air,300);
  c.teleport({x:5.5,y:0,z:.5});
  for(let i=0;i<74;i++) c.update(.05);
  assert.equal(c.vitals.air,296);
  c.update(.05);
  assert.equal(c.vitals.air,300);
  c.setGameMode('creative');
  c.teleport({x:1.5,y:0,z:1.5});
  c.update(.05);
  assert.equal(c.vitals.air,300);
  assert.equal(c.vitals.eyesUnderwater,false);
  c.vitals.air=0;
  c.respawn();
  assert.equal(c.vitals.air,300);
});

test('water submersion follows the rendered diagonal and its side faces keep the same heights under stone', () => {
  const w = new VoxelWorld({depth:3});
  w.setBlock(15,0,1,'water');
  w.setBlock(16,0,1,'water',{level:4});
  w.setBlock(16,0,2,'water',{level:6});
  w.setBlock(17,0,1,'stone');
  const top=buildWaterMesh(w,1,0);
  const quadAt=(mesh,normal,x,z)=> {
    for(let i=0;i<mesh.positions.length;i+=12){
      if(mesh.normals[i]!==normal[0] || mesh.normals[i+1]!==normal[1] || mesh.normals[i+2]!==normal[2]) continue;
      if(mesh.positions[i]===x && mesh.positions[i+2]===z) return mesh.positions.slice(i,i+12);
    }
  };
  const quad=quadAt(top,[0,1,0],0,1);
  assert.ok(quad);
  const [a,d,c]=[quad[1],quad[4],quad[7]], u=.25,v=.7;
  const height=a+(c-d)*u+(d-a)*v;
  near(waterSurfaceAt(w,{x:16+u,y:.1,z:1+v}),height);
  assert.equal(w.fluids.submerged({x:16+u,y:height-.00001,z:1+v}),true);
  assert.equal(w.fluids.submerged({x:16+u,y:height+.00001,z:1+v}),false);
  w.setBlock(16,1,1,'stone');
  const covered=buildWaterMesh(w,1,0);
  assert.deepEqual(quadAt(covered,[0,1,0],0,1),quad);
  const face=quadAt(covered,[0,0,-1],0,1);
  assert.ok(face);
  near(face[4],quad[1]);
  near(face[7],quad[10]);
});
