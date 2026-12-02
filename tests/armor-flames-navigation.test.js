import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, PerspectiveCamera, Raycaster, Scene, Vector3 } from 'three';
import { MovementController } from '../src/movement.js';
import { VoxelWorld, playerBounds } from '../src/voxel-world.js';
import { MobRenderer } from '../src/mob-renderer.js';
import { EntityFlames, ScreenFlames } from '../src/entity-flames.js';
import { showsFlames } from '../src/living-effects.js';
import { InventoryPreview, InventoryPreviewPose } from '../src/inventory-preview.js';
import { animatePlayerModel, createPlayerModel, MODEL_SCALE, renderPlayerScene, syncEquipment } from '../src/player-visuals.js';
import { hazardCost, mobInHazard } from '../src/mob-navigation.js';

const stack = id => ({ id, count: 1 });
const feet = { x:0, y:0, z:0, size:1 };
const pose = { torsoYaw:0, aimPitch:0, headYaw:0, phase:0, amount:0, crouch:0, swingActive:false, swingProgress:0 };
const cameraAt = (x,y,z) => {
  const camera = new PerspectiveCamera(75, 1, .05, 100);
  camera.position.set(x,y,z);
  camera.lookAt(0,1,0);
  camera.updateMatrixWorld();
  return camera;
};

test('worn armor has its own mesh per joint, shares atlas geometry with preview, and swaps by slot', () => {
  const model = createPlayerModel(), previewModel = createPlayerModel();
  const inventory = { slots: Array(40).fill(null) };
  inventory.slots[37] = stack('diamond.chestplate');
  const chest = () => model.userData.equipment.armor.get('chest').meshes;
  for (const mode of [1,2]) {
    animatePlayerModel(model, feet, { ...pose, crouch:mode === 1 ? 1 : 0, amount:.5, phase:2 }, mode, inventory);
    syncEquipment(model,inventory);
    assert.ok(model.visible);
    assert.deepEqual([...model.userData.equipment.armor.keys()], ['chest']);
    assert.equal(chest().length,3);
    for (const mesh of chest()) {
      assert.ok(mesh.visible && mesh.parent.name.endsWith('Joint'));
      assert.equal(mesh.material.map.name,'diamond worn armor');
      assert.ok(mesh.geometry.attributes.uv.count > 0);
      if (mesh.parent.name.includes('Arm')) {
        mesh.geometry.computeBoundingBox();
        assert.ok(mesh.geometry.boundingBox.min.y > 0, 'the forearm remains exposed');
      }
    }
  }

  let rendered = false;
  InventoryPreview.prototype.render.call({ model:previewModel, inventory, pose:new InventoryPreviewPose(),
    renderer:{ render() { rendered = true; } }, scene:new Scene(), camera:cameraAt(0,1,-4) });
  assert.ok(rendered);
  const previewArmor = previewModel.userData.equipment.armor.get('chest').meshes;
  assert.equal(previewArmor[0].geometry,chest()[0].geometry);
  assert.equal(previewArmor[0].material,chest()[0].material);

  inventory.slots[36] = stack('iron.helmet');
  inventory.slots[37] = stack('chainmail.chestplate');
  inventory.slots[38] = stack('leather.leggings');
  inventory.slots[39] = stack('diamond.boots');
  animatePlayerModel(model,feet,pose,2,inventory);
  syncEquipment(model,inventory);
  assert.equal(chest()[0].material.alphaTest,.5);
  assert.ok(chest()[0].material.depthWrite);
  const pixels = chest()[0].material.map.image.data;
  assert.ok(pixels.some((value,index) => index%4 === 3 && !value && pixels[index-1] === 0));
  model.updateMatrixWorld(true);
  const [helmet] = model.userData.equipment.armor.get('head').meshes;
  const eyeLine = new Raycaster(new Vector3(1.8*MODEL_SCALE,29*MODEL_SCALE,-2),new Vector3(0,0,1));
  assert.ok(eyeLine.intersectObject(helmet).at(0)?.point.z > 0, 'the brow and guards leave the eye open');
  const boots = model.userData.equipment.armor.get('feet').meshes[0];
  const leggings = model.userData.equipment.armor.get('legs').meshes[1];
  assert.equal(boots.parent,leggings.parent);
  assert.ok(new Box3().setFromObject(boots).max.y < 6 * MODEL_SCALE);
  inventory.slots[37] = null;
  syncEquipment(model,inventory);
  assert.ok(chest().every(mesh=>!mesh.visible) && helmet.visible && boots.visible);
});

test('body and screen flames follow sunburn and lava, animate without placed fire, and put the overlay after the hand', () => {
  const world = new VoxelWorld({ random:()=>0 });
  world.doMobSpawning = false;
  const mob = world.mobs.spawn('zombie',{ x:.5,y:4,z:.5 });
  world.step(.05);
  assert.ok(mob.burnTicks > 0);
  assert.equal(world.fire.pending.size,0);
  const mobs = new MobRenderer(new Scene()), camera = cameraAt(0,6,-5);
  mobs.update(world.mobs,.5,camera);
  const flame = mobs.entries.get(mob).flames;
  const plane = flame.root.children[0], before = plane.material.map.name;
  assert.ok(flame.root.visible && flame.root.children.length > 1);
  assert.equal(flame.root.rotation.x,0);
  assert.equal(flame.root.rotation.z,0);
  assert.ok(plane.material.depthTest && plane.material.depthWrite);
  world.step(.15);
  mobs.update(world.mobs,0,camera);
  assert.notEqual(plane.material.map.name,before);

  const controller = new MovementController(world);
  controller.setGameMode('creative');
  controller.teleport({ x:8.5,y:4,z:.5 });
  world.setBlock(8,4,0,'lava');
  const playerFlames = () => showsFlames(world,controller.player,playerBounds(controller.player));
  assert.ok(playerFlames(), 'the feet touch lava even though the eye is above it');
  controller.update(.05);
  assert.ok(controller.player.burnTicks > 0);
  assert.equal(controller.vitals.health,20);
  controller.teleport({ x:14.5,y:4,z:.5 });
  assert.ok(playerFlames(), 'burning persists after leaving lava');
  world.setBlock(14,4,0,'water');
  controller.update(.05);
  assert.equal(controller.player.burnTicks,0);
  assert.equal(playerFlames(),false);
  const effect = new EntityFlames();
  effect.update(feet,.45,.45,camera.position,3);
  const babyWidth = effect.root.children[0].scale.x;
  effect.update(feet,.9,.9,camera.position,3);
  assert.equal(effect.root.children[0].scale.x,babyWidth*2);

  const screen = new ScreenFlames();
  screen.update(0,16/9);
  assert.ok(screen.panels.every(panel=>panel.position.y-panel.scale.y/2 < -1));
  assert.ok(screen.panels.every(panel=>!panel.material.depthTest && !panel.material.depthWrite));
  const scene = new Scene(), hand = { scene:new Scene(), camera };
  const draws = [], renderer = { autoClear:true, clear() {}, clearDepth() {}, render(view) { draws.push(view); } };
  renderPlayerScene(renderer,scene,camera,hand,0,null,screen);
  assert.deepEqual(draws,[scene,hand.scene,screen.scene]);
  draws.length=0;
  renderPlayerScene(renderer,scene,camera,hand,2,null,screen);
  assert.deepEqual(draws,[scene]);
});

test('mobs replan around a new fire, avoid fire corners, and can leave a fire they start inside', () => {
  const world = new VoxelWorld({ random:()=>.73 });
  world.doMobSpawning = false;
  world.getPlayers = () => [{x:8.5,y:4,z:.5,size:1}];
  world.hasHeldFood = id => id === 'carrot';
  const pig = world.mobs.spawn('pig',{x:.5,y:4,z:.5});
  for (let i=0;i<7;i++) world.step(.05);
  assert.ok(pig.path.length);
  world.setBlock(3,3,0,'netherrack');
  assert.ok(world.fire.ignite(3,4,0));
  assert.equal(hazardCost(world,{x:2,y:4,z:1.15},{x:4,y:4,z:1.85},.45,1.4),Infinity);
  assert.equal(hazardCost(world,{x:2,y:4,z:1.55},{x:4,y:4,z:2.2},.45,1.4),0);
  world.setBlock(22,4,0,'lava');
  const from = {x:21.5,y:4,z:.5}, to = {x:23.5,y:4,z:.5};
  assert.equal(hazardCost(world,from,to,.45,.9),Infinity);
  world.setBlock(22,4,0,false);
  world.setBlock(22,4,0,'torch');
  assert.equal(hazardCost(world,from,to,.45,.9,{danger:true}),0);
  let detour = 0;
  for (let i=0;i<110;i++) {
    world.step(.05);
    assert.equal(mobInHazard(world,pig),false);
    detour = Math.max(detour,Math.abs(pig.z - .5));
  }
  assert.ok(detour > .95 && pig.x > 5.5);
  const cow = world.mobs.spawn('cow',{x:3.5,y:4,z:.5},{force:true});
  assert.equal(mobInHazard(world,cow),true);
  for (let i=0;i<30;i++) world.step(.05);
  assert.equal(mobInHazard(world,cow),false);
  assert.ok(cow.health < cow.definition.health);

  const corridor = new VoxelWorld({ random:()=>.73 });
  corridor.doMobSpawning = false;
  corridor.clock.set('midnight');
  const target = { x:5.5,y:4,z:.5,size:1 };
  corridor.getPlayers = () => [target];
  corridor.getPlayerTarget = () => target;
  for(let x=-1;x<=7;x++) for(let y=4;y<=5;y++) for(const z of [-1,1]) corridor.setBlock(x,y,z,'stone');
  for(let z=-1;z<=1;z++) for(let y=4;y<=5;y++) {
    corridor.setBlock(-1,y,z,'stone'); corridor.setBlock(7,y,z,'stone');
  }
  corridor.setBlock(3,3,0,'netherrack');
  assert.ok(corridor.fire.ignite(3,4,0));
  const zombie = corridor.mobs.spawn('zombie',{x:.5,y:4,z:.5});
  for (let i=0;i<100;i++) corridor.step(.05);
  assert.ok(zombie.pursuing && zombie.x > 1.5 && zombie.x < 2.71);
  assert.equal(mobInHazard(corridor,zombie),false);
});
