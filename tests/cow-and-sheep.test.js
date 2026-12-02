import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, NearestFilter, PerspectiveCamera, Raycaster, Scene, Vector3 } from 'three';
import { VoxelWorld } from '../src/voxel-world.js';
import { MovementController } from '../src/movement.js';
import { MobRenderer } from '../src/mob-renderer.js';
import { cowVisual, sheepVisual } from '../src/animal-visuals.js';

const tick = (world, count = 1) => { for (let i=0;i<count;i++) world.step(.05); };
const openWorld = () => new VoxelWorld({ random:() => 0 });
function facePixel(mesh,face,x,y) {
  const uv = mesh.geometry.attributes.uv, image = mesh.material.map.image;
  const left = Math.floor(uv.getX(face*4) * image.width);
  const top = Math.floor(uv.getY(face*4) * image.height);
  const i = ((top-y)*image.width + left+x)*4;
  return [...image.data.slice(i,i+3)];
}

test('the 400th tick naturally spawns and renders pigs beside twelve saved sheep', () => {
  let seed = 89;
  const random = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
  const old = new VoxelWorld();
  const player = { x:.5,y:4,z:.5,size:1 };
  const other = { ...player,x:16.5 };
  old.getPlayers = () => [player,other];
  for (let n=0;n<12;n++) {
    assert.ok(old.mobs.spawn('sheep',{x:2.5+n*2,y:4,z:4.5}));
  }
  old.mobs.tickCount = 395;
  const world = new VoxelWorld({random});
  world.load(JSON.parse(JSON.stringify(old.save())));
  world.getPlayers = () => [player,other];
  assert.equal(world.mobs.entities.length,0);
  tick(world,4);
  world.getPlayers = () => [player];
  for (let x=320;x<=512;x+=32) world.setBlock(x,4,320,'glowstone');
  assert.equal(world.mobs.entities.length,12);
  tick(world);
  assert.equal(world.mobs.tickCount,400);
  assert.equal(world.light.settled,false);
  assert.equal(world.mobs.entities.filter(mob=>mob.definition.id==='sheep').length,12);
  const pigs = world.mobs.entities.filter(mob=>mob.definition.id==='pig');
  assert.equal(pigs.length,4);
  for (const mob of pigs) {
    assert.ok(Math.hypot(mob.x-player.x,mob.z-player.z)>=24);
    assert.equal(world.blockIdAt(Math.floor(mob.x),mob.y-1,Math.floor(mob.z)),'grass.block');
  }
  const scene = new Scene(), renderer = new MobRenderer(scene);
  const camera = new PerspectiveCamera(70,1,.05,180), animal = pigs[0];
  camera.position.set(animal.x,animal.y+1.4,animal.z-4);
  camera.lookAt(animal.x,animal.y+.7,animal.z);
  renderer.update(world.mobs,.5,camera);
  assert.ok(renderer.entries.get(animal).rig.root.visible);
  assert.equal(renderer.entries.get(animal).rig.legs.length,4);
});

test('passive candidates find tall grass platforms and reject fire in the spawn space', () => {
  const world = new VoxelWorld({layers:['bedrock','stone'],baseY:0,random:()=>.5});
  world.getPlayers = () => [{x:.5,y:2,z:.5}];
  world.setBlock(-73,18,0,'grass.block');
  world.setBlock(-73,19,0,'fire');
  world.mobs.tickCount=399;
  tick(world);
  assert.equal(world.mobs.entities.length,0);
  world.setBlock(-73,19,0,false);
  world.mobs.tickCount=799;
  tick(world);
  const [mob] = world.mobs.entities;
  assert.ok(mob?.definition.passive);
  assert.equal(mob.y,19);
});

test('cow, calf and sheep use shared textured parts, alternating legs, and a slimmer body beneath the coat', () => {
  const world = openWorld();
  const cow = world.mobs.spawn('cow',{x:2.5,y:4,z:.5});
  const rig = cowVisual.create(), another = cowVisual.create();
  cowVisual.pose(rig,cow,cow.pose());
  const torso = rig.root.getObjectByName('cow torso');
  assert.equal(torso.geometry,another.root.getObjectByName('cow torso').geometry);
  assert.equal(torso.material,another.root.getObjectByName('cow torso').material);
  assert.equal(torso.material.map.minFilter,NearestFilter);
  assert.deepEqual([torso.geometry.parameters.width,torso.geometry.parameters.height,torso.geometry.parameters.depth],[12/16,10/16,18/16]);
  assert.equal(new Box3().setFromObject(rig.root).min.y,0);
  cowVisual.pose(rig,cow,{...cow.pose(),phase:1,walkAmount:.7});
  assert.equal(rig.legs[0].rotation.x,rig.legs[3].rotation.x);
  assert.equal(rig.legs[0].rotation.x,-rig.legs[1].rotation.x);
  const calf = world.mobs.spawn('cow',{x:5.5,y:4,z:.5},{baby:true});
  cowVisual.pose(another,calf,calf.pose());
  assert.ok(another.root.scale.x < 1 && another.head.scale.x > 1);

  const sheep = world.mobs.spawn('sheep',{x:8.5,y:4,z:.5}), sheepRig = sheepVisual.create();
  sheepVisual.pose(sheepRig,sheep,sheep.pose());
  const body = sheepRig.root.getObjectByName('sheep torso'), coat = sheepRig.root.getObjectByName('sheep coat');
  assert.ok(body.geometry.parameters.width < coat.geometry.parameters.width);
  assert.ok(body.geometry.parameters.height < coat.geometry.parameters.height);
  assert.ok(sheepRig.coat.includes(sheepRig.head.getObjectByName('sheep cap')));
  assert.equal(sheepRig.coat.length,6);
});

test('cow and sheep have exactly two front-facing eyes at zero and both 45-degree head turns', () => {
  const world = openWorld(), eyeColor = '39,33,41';
  for (const [type,visual] of [['cow',cowVisual],['sheep',sheepVisual]]) {
    const mob = world.mobs.spawn(type,{x:2.5,y:4,z:.5},{force:true}), rig = visual.create();
    const head = rig.root.getObjectByName(type+' head');
    for (let face=0;face<6;face++) {
      const eyePixels = [];
      for (let y=0;y<16;y++) for (let x=0;x<16;x++) {
        if (facePixel(head,face,x,y).join(',')===eyeColor) eyePixels.push([x,y]);
      }
      assert.deepEqual(eyePixels,face===5 ? [5,6].flatMap(y=>[3,4,10,11].map(x=>[x,y])) : []);
    }
    const {width,height,depth} = head.geometry.parameters;
    for (const yaw of [-Math.PI/4,0,Math.PI/4]) {
      visual.pose(rig,mob,{...mob.pose(),headYaw:yaw});
      rig.root.updateMatrixWorld(true);
      const origin = new Vector3(0,rig.head.position.y, -4), ray = new Raycaster();
      const trace = (x,y,z) => {
        const target = head.localToWorld(new Vector3(x,y,z));
        ray.set(origin,target.sub(origin).normalize());
        return ray.intersectObjects(rig.head.children.filter(mesh=>mesh.visible),false)[0];
      };
      for (const eye of [3.5,10.5]) {
        const hit = trace((.5-eye/16)*width,(.5-5.5/16)*height,-depth/2);
        assert.equal(hit?.object,head);
        assert.equal(hit.face.normal.z,-1);
      }
      if (yaw) {
        const side = trace(Math.sign(yaw)*width/2,0,0);
        assert.equal(side?.object,head);
        assert.equal(side.face.normal.x,Math.sign(yaw));
      }
    }
  }
});

test('shearing and the 40-tick graze update the same rig, including when the viewer turns away', () => {
  const world = openWorld(), controller = new MovementController(world);
  const sheep = world.mobs.spawn('sheep',{x:5.5,y:4,z:.5});
  sheep.woolColor='brown';
  world.setBlock(5,4,0,'short.grass');
  const renderer = new MobRenderer(new Scene()), camera = new PerspectiveCamera(70,1,.05,150);
  camera.position.set(sheep.x,sheep.y+1.25,sheep.z-4);
  const look = () => camera.lookAt(sheep.x,sheep.y+.7,sheep.z);
  look();
  renderer.update(world.mobs,0,camera);
  const rig = renderer.entries.get(sheep).rig, standingHeight = rig.head.position.y;
  const torso = rig.root.getObjectByName('sheep torso');
  assert.ok(rig.coat.every(mesh=>mesh.visible && mesh.material.map.name.endsWith('brown')));
  sheep.hurtTicks=5;
  renderer.update(world.mobs,0,camera);
  assert.ok(torso.material.color.r > torso.material.color.g && torso.material.userData.daylight);
  controller.inventory.slots[0]={id:'shears',count:1};
  assert.ok(sheep.definition.interact(sheep,controller,'shears',0));
  renderer.update(world.mobs,0,camera);
  assert.ok(rig.coat.every(mesh=>!mesh.visible));
  assert.ok(torso.visible);
  assert.equal(controller.inventory.slots[0].damage,1);
  assert.equal(controller.drops.piles[0].item,'brown.wool');
  const snapshot = JSON.parse(JSON.stringify(world.save()));
  const restored = openWorld();
  restored.load(snapshot);
  assert.equal(restored.mobs.entities.length,0);
  assert.ok(restored.mobs.save().animalChunks.some(([, , species])=>species.sheep?.length));

  tick(world);
  assert.equal(sheep.grazeTicks,40);
  renderer.update(world.mobs,.5,camera);
  assert.equal(rig.head.position.y,standingHeight);
  tick(world,4);
  renderer.update(world.mobs,1,camera);
  assert.equal(standingHeight-rig.head.position.y,9/16);

  camera.lookAt(sheep.x,sheep.y+1.25,sheep.z-15);
  renderer.update(world.mobs,0,camera);
  assert.equal(rig.root.visible,false);
  tick(world,31);
  assert.equal(sheep.grazeTicks,5);
  assert.ok(sheep.sheared);
  tick(world);
  assert.equal(sheep.grazeTicks,4);
  assert.equal(world.blockIdAt(5,4,0),null);
  assert.equal(world.blockIdAt(5,3,0),'grass.block');
  assert.equal(sheep.sheared,false);
  look();
  renderer.update(world.mobs,1,camera);
  assert.equal(renderer.entries.get(sheep).rig,rig);
  assert.ok(rig.root.visible && rig.coat.every(mesh=>mesh.visible));
  tick(world,4);
  renderer.update(world.mobs,1,camera);
  assert.equal(rig.head.position.y,standingHeight);
});

test('grazing rolls alternate by ID, rewards lambs once, and requires food at the bite', () => {
  const world = openWorld();
  const lamb = world.mobs.spawn('sheep',{x:5.5,y:4,z:.5},{baby:true});
  lamb.sheared=true;
  tick(world,37);
  assert.equal(lamb.grazeTicks,4);
  assert.equal(lamb.growthTicks,24000-37-1200);
  assert.equal(world.blockIdAt(5,3,0),'dirt');
  assert.equal(lamb.sheared,false);
  tick(world,4);
  assert.equal(lamb.growthTicks,24000-41-1200);

  const sheep = world.mobs.spawn('sheep',{x:8.5,y:4,z:.5});
  sheep.sheared=true;
  let rolls = 0;
  const simulate = { world, tickCount:1 };
  world.random=()=>{ rolls++; return 0; };
  assert.equal(sheep.definition.graze(sheep,simulate,'wander'),false);
  assert.equal(rolls,0);
  simulate.tickCount++;
  assert.equal(sheep.definition.graze(sheep,simulate,'wander'),true);
  assert.equal(rolls,1);
  sheep.grazeTicks=5;
  assert.equal(sheep.definition.graze(sheep,simulate,'carrot'),false);
  assert.equal(sheep.grazeTicks,0);
  assert.ok(sheep.sheared);
  assert.equal(world.blockIdAt(8,3,0),'grass.block');
  sheep.grazeTicks=5;
  world.setBlock(8,3,0,'dirt');
  sheep.definition.graze(sheep,simulate,'wander');
  assert.ok(sheep.sheared);
});
