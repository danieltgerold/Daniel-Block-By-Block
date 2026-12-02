import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NearestFilter, PerspectiveCamera, Raycaster, Scene, SRGBColorSpace, Texture, TextureLoader, Vector3 } from 'three';
import { applyCommand, commandCompletions } from '../src/chat-commands.js';
import { MobRenderer } from '../src/mob-renderer.js';
import { MovementController } from '../src/movement.js';
import { createPlayerModel, MODEL_SCALE } from '../src/player-visuals.js';
import { playerBounds, VoxelWorld } from '../src/voxel-world.js';

test('Jenny summons, wears the supplied front-facing atlas, and carries her nametag while wandering', t => {
  let loads = 0;
  t.mock.method(TextureLoader.prototype,'load',url => {
    loads++;
    const png = readFileSync(new URL(url));
    assert.ok(url.endsWith('/assets/jenny-skin.png'));
    assert.equal(png.readUInt32BE(16),96);
    assert.equal(png.readUInt32BE(20),96);
    return new Texture({ width:96, height:96 });
  });
  const world = new VoxelWorld({ random:()=>0 });
  world.doMobSpawning = false;
  const controller = new MovementController(world), replies = [];
  assert.deepEqual(commandCompletions('/summon jen'),['/summon jenny ']);
  applyCommand({ controller, reply:message=>replies.push(message) },'/summon jenny ~ ~ ~-3');
  assert.equal(replies.at(-1),'Summoned Jenny.');
  const [mob] = world.mobs.entities;
  assert.equal(mob.z,controller.player.z-3);
  assert.deepEqual(mob.bounds,playerBounds(mob));

  const renderer = new MobRenderer(new Scene()), camera = new PerspectiveCamera(70,1,.05,40);
  camera.position.set(0,6,-7);
  camera.lookAt(mob.x,5,mob.z);
  renderer.update(world.mobs,1,camera);
  const { rig, visible } = renderer.entries.get(mob);
  assert.ok(visible && rig.root.visible && rig.label.isSprite);
  assert.equal(loads,1);
  const original = createPlayerModel();
  const parts = Object.entries(rig.root.userData.parts);
  assert.equal(parts.length,6);
  for (const [row,[name,mesh]] of parts.entries()) {
    assert.equal(mesh.children.length,0);
    assert.deepEqual(mesh.position.toArray(),original.userData.parts[name].position.toArray());
    assert.equal(mesh.material.color.getHex(),0xffffff);
    assert.equal(mesh.material.map.colorSpace,SRGBColorSpace);
    assert.equal(mesh.material.map.magFilter,NearestFilter);
    assert.equal(mesh.material.map.minFilter,NearestFilter);
    assert.ok(mesh.material.map.flipY && mesh.material.userData.daylight);
    const uv = mesh.geometry.attributes.uv;
    for (let face=0;face<6;face++) {
      const vertex = face*4;
      assert.ok(Math.abs(uv.getX(vertex)*96-(face*16+.5)) < .00001);
      assert.ok(Math.abs(uv.getY(vertex)*96-((5-row)*16+15.5)) < .00001);
    }
  }
  rig.root.updateMatrixWorld(true);
  const head = rig.root.userData.parts.Head;
  const origin = head.localToWorld(new Vector3(0,0,-2));
  const ray = new Raycaster(origin,head.getWorldPosition(new Vector3()).sub(origin).normalize());
  const hit = ray.intersectObject(head)[0];
  assert.equal(hit.face.normal.z,-1);
  assert.ok(hit.uv.x > 5/6 && hit.uv.y > 5/6);
  assert.equal(rig.label.position.y,32*MODEL_SCALE+.2);
  assert.ok(rig.label.material.depthTest);

  const started = mob.x;
  for (let i=0;i<45;i++) world.step(.05);
  renderer.update(world.mobs,.5,camera);
  assert.ok(mob.x > started+.5);
  assert.ok(rig.root.userData.joints['Right Leg'].rotation.x !== 0);
  assert.equal(rig.label.getWorldPosition(new Vector3()).x,(mob.x+mob.previous.x)/2);
  camera.lookAt(0,6,-20);
  renderer.update(world.mobs,.5,camera);
  assert.equal(rig.root.visible,false);

  const restored = new VoxelWorld();
  restored.load(JSON.parse(JSON.stringify(world.save())));
  assert.ok(restored.mobs.entities.some(mob=>mob.definition.id==='jenny'));
});
