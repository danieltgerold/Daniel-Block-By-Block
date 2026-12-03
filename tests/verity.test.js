import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Window } from 'happy-dom';
import { PerspectiveCamera, Raycaster, Scene, Vector3 } from 'three';
import { applyCommand, commandCompletions } from '../src/chat-commands.js';
import { ChatUI } from '../src/chat-ui.js';
import { EntityHitboxes } from '../src/entity-hitboxes.js';
import { MobRenderer } from '../src/mob-renderer.js';
import { MovementController } from '../src/movement.js';
import { VoxelWorld } from '../src/voxel-world.js';

test('summoned Verity has a forward-facing sphere and an axis-aligned unit F3+B outline', t => {
  const eyes = [], curves = [];
  const ink = {
    fillRect(x,y,w,h) { assert.deepEqual([this.fillStyle,x,y,w,h],['#EBC729',0,0,512,256]); },
    beginPath() {}, fill() {}, stroke() { assert.equal(this.lineWidth,4); assert.equal(this.lineCap,'round'); },
    ellipse(x,y,rx,ry) { eyes.push([x,y,rx,ry]); },
    moveTo(x,y) { curves.push([x,y]); },
    quadraticCurveTo(...points) { curves.push(points); },
  };
  const canvas = { getContext:() => ink };
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis,'document');
  Object.defineProperty(globalThis,'document',{ configurable:true, value:{ createElement:()=>canvas } });
  t.after(() => {
    if (previousDocument) Object.defineProperty(globalThis,'document',previousDocument);
    else delete globalThis.document;
  });

  const world = new VoxelWorld({random:()=>0}), controller = new MovementController(world);
  const window = new Window({url:'http://localhost:5173',settings:{disableJavaScriptEvaluation:true,disableJavaScriptFileLoading:true,disableCSSFileLoading:true}});
  const { document } = window;
  document.write(readFileSync(new URL('../index.html',import.meta.url),'utf8'));
  let enabled = false;
  const ui = new ChatUI({ document, window, controller, clearInput:()=>{}, requestCapture:()=>{}, requestUnlock:()=>{},
    onHitboxToggle:()=>{ enabled = !enabled; } });
  const scene = new Scene(), renderer = new MobRenderer(scene), outlines = new EntityHitboxes(scene);
  t.after(() => { ui.dispose(); outlines.dispose(); window.happyDOM.abort(); window.close(); });
  ui.onPointerLockChange(true);
  for (const [code,key] of [['F3','F3'],['KeyB','b']]) {
    document.body.dispatchEvent(new window.KeyboardEvent('keydown',{code,key,bubbles:true,cancelable:true}));
  }
  assert.ok(enabled);

  assert.deepEqual(commandCompletions('/summon ver'),['/summon verity ', '/summon verity.boss ']);
  const replies = [];
  applyCommand({ controller, reply:message=>replies.push(message) },'/summon verity');
  assert.deepEqual(replies,['Summoned Verity.']);
  const [verity] = world.mobs.entities, center = new Vector3(verity.x,verity.y+.5,verity.z);
  const camera = new PerspectiveCamera(70,1,.05,30);
  camera.position.copy(center).add(new Vector3(0,0,-3));
  camera.lookAt(center);
  renderer.update(world.mobs,1,camera);
  const { rig } = renderer.entries.get(verity);
  const { sphere, label } = rig, { radius, widthSegments, heightSegments } = sphere.geometry.parameters;
  assert.deepEqual([radius,widthSegments,heightSegments,sphere.position.y],[.5,32,24,.5]);
  assert.equal(sphere.material.map.image,canvas);
  assert.deepEqual([canvas.width,canvas.height],[512,256]);
  assert.deepEqual(eyes,[[370,109,4.5,7.5],[398,109,4.5,7.5]]);
  assert.deepEqual(curves,[[345,130],[384,171,423,130]]);
  assert.ok(sphere.material.map.isCanvasTexture && sphere.material.userData.daylight && sphere.material.map.flipY);
  assert.equal(label.name,'Verity nametag');
  assert.ok(label.isSprite && label.material.depthTest);
  assert.equal(label.position.y,1.2);
  rig.root.updateMatrixWorld(true);
  const face = new Raycaster(camera.position,new Vector3(0,0,1)).intersectObject(sphere)[0];
  assert.ok(Math.abs(face.uv.x*512-384)<1e-5 && Math.abs((1-face.uv.y)*256-128)<1e-5);

  verity.yaw = Math.PI/3;
  renderer.update(world.mobs,1,camera);
  assert.ok(Math.abs(rig.root.rotation.y-Math.PI/3)<1e-9);
  outlines.update([...renderer.hitboxEntries()],0,enabled);
  const line = outlines.lines.get('mob:'+verity.id);
  assert.ok(line.visible);
  assert.deepEqual(line.scale.toArray(),[1,1,1]);
  assert.deepEqual(line.position.toArray(),center.toArray());
  assert.deepEqual(line.rotation.toArray().slice(0,3),[0,0,0]);

  const reloaded = new VoxelWorld();
  reloaded.load(JSON.parse(JSON.stringify(world.save())));
  assert.equal(reloaded.mobs.entities[0].definition.id,'verity');
});
