import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';
import { PerspectiveCamera, Scene } from 'three';
import { BlockBreaking } from '../src/block-breaking.js';
import { BlockParticles } from '../src/block-particles.js';
import { applyCommand, commandCompletions } from '../src/chat-commands.js';
import { ChatUI } from '../src/chat-ui.js';
import { EntityHitboxes } from '../src/entity-hitboxes.js';
import { RenderPreferences } from '../src/render-preferences.js';
import { MobRenderer } from '../src/mob-renderer.js';
import { MovementController } from '../src/movement.js';
import { VoxelWorld } from '../src/voxel-world.js';
import { captureWorld, restoreWorld, trimLegacySavedMobs } from '../src/world-save.js';

const tick = (controller, count = 1, input = {}) => {
  for (let i = 0; i < count; i++) controller.update(.05, input);
};

function combatFixture(item = 'diamond.sword') {
  const world = new VoxelWorld({ random: () => .5 });
  const controller = new MovementController(world);
  controller.teleport({ x: .5, y: 4, z: .5 });
  controller.inventory.slots[0] = item ? { id: item, count: 1 } : null;
  controller.melee.startCharged();
  controller.particles = new BlockParticles(world);
  const effects = [];
  controller.melee.onImpact = effect => effects.push(effect);
  function hit(pig) {
    const { origin } = controller.interactionRay();
    const yaw = Math.atan2(origin.x - pig.x, origin.z - pig.z);
    const pitch = Math.atan2(pig.y + pig.height / 2 - origin.y, Math.hypot(origin.x - pig.x, origin.z - pig.z));
    return controller.melee.press(yaw, pitch);
  }
  return { world, controller, effects, hit };
}

test('fresh pigs take 8 from a grounded or rising sword and 12 during descent', () => {
  for (const phase of ['ground', 'rising', 'falling', 'falling with sprint']) {
    const { world, controller, effects, hit } = combatFixture();
    if (phase !== 'ground') tick(controller, 1, { jump: true });
    if (phase.startsWith('falling')) {
      for (let i = 0; !controller.player.fallDistance && i < 12; i++) tick(controller);
      assert.ok(controller.player.fallDistance > 0);
      assert.equal(controller.player.grounded, false);
    } else assert.equal(controller.player.fallDistance, 0);

    controller.player.sprinting = phase === 'falling with sprint';
    const pig = world.mobs.spawn('pig', { x: .5, y: 4, z: -1.15 });
    assert.equal(hit(pig), true);
    assert.equal(effects[0].critical, phase === 'falling');
    assert.equal(effects[0].damage, phase === 'falling' ? 12 : 8);
    assert.equal(pig.health, phase === 'falling' ? 0 : 2);
    assert.equal(controller.inventory.mainHand.damage, 1);
    assert.equal(controller.particles.active.length > 0, phase === 'falling');
    if (phase === 'falling') {
      assert.equal(controller.drops.piles.length, 1);
      assert.equal(controller.drops.piles[0].item, 'raw.porkchop');
      assert.equal(controller.drops.total(), 2n);
      assert.equal(world.mobs.takeDamage(pig, 10, controller.player), 0);
      assert.equal(controller.drops.total(), 2n);
      tick(controller);
      assert.ok(pig.y > 4, 'lethal knockback carries the death pose');
      tick(controller, 18);
      assert.ok(world.mobs.entities.includes(pig));
      tick(controller);
      assert.equal(world.mobs.entities.includes(pig), false);
    }
  }
});

test('recharge, protection, durability and block occlusion share the input path', () => {
  const { world, controller, hit, effects } = combatFixture('wood.shovel');
  const pig = world.mobs.spawn('pig', { x: .5, y: 4, z: -1.5 });
  assert.equal(hit(pig), true);
  assert.equal(pig.health, 8);
  assert.equal(hit(pig), true);
  assert.equal(pig.health, 8);
  assert.equal(controller.inventory.mainHand.damage, 2);

  assert.equal(world.mobs.takeDamage(pig, 4, controller.player), 2);
  assert.equal(pig.health, 6);
  tick(controller, 10);
  controller.teleport({ x: pig.x, y: 4, z: pig.z + 1.55 });
  assert.equal(hit(pig), true);
  const expected = 2 * (.2 + .8 * (10.5 / 20) ** 2);
  assert.ok(Math.abs(effects.at(-1).damage - expected) < 1e-10);

  const next = combatFixture();
  next.world.mobs.spawn('pig', { x: .5, y: 4, z: -1.5 });
  next.world.setBlock(0, 5, -1, 'dirt');
  const breaking = new BlockBreaking({ world: next.world, controller: next.controller, getAim: () => ({ yaw: 0, pitch: -.4 }) });
  assert.equal(breaking.press(), true);
  assert.equal(next.controller.miningHeld, true);
  assert.equal(next.effects.length, 0);
  next.world.setBlock(0, 5, -1, null);
  next.controller.setMining(false);
  assert.equal(breaking.press(), true);
  assert.equal(next.controller.miningHeld, false);
  assert.equal(next.effects.length, 1);
  assert.equal(breaking.progress, 0);
});

test('natural groups, summon, pen collision, hitboxes and snapshots use the same entity state', () => {
  let seed = 89;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const world = new VoxelWorld({ random }), controller = new MovementController(world);
  controller.teleport({ x: .5, y: 4, z: .5 });
  tick(controller, 400, { gameplayEnabled: false });
  assert.equal(world.mobs.entities.length, 4);
  assert.equal(world.mobs.entities[0].baby, false);
  assert.ok(world.mobs.entities.every(mob => Math.hypot(mob.x - .5, mob.z - .5) > 24));
  tick(controller, 800);
  assert.equal(world.mobs.entities.length, 12);
  for (const species of ['pig','cow','sheep']) {
    assert.equal(world.mobs.entities.filter(mob => mob.definition.id === species).length,4);
  }

  for (let x = 6; x <= 10; x++) for (let z = 6; z <= 10; z++) {
    if (x === 6 || x === 10 || z === 6 || z === 10) world.setBlock(x, 4, z, 'oak.fence');
  }
  const pig = world.mobs.spawn('pig', { x: 8.5, y: 4, z: 8.5 });
  assert.ok(pig);
  world.mobs.takeDamage(pig, 1, { x: 7.5, z: 8.5 });
  tick(controller, 180);
  assert.ok(pig.x > 6.825 && pig.x < 10.175 && pig.z > 6.825 && pig.z < 10.175);
  assert.equal(pig.y, 4);
  const scene = new Scene(), hitboxes = new EntityHitboxes(scene), renderer = new MobRenderer(scene);
  hitboxes.update([{ id: pig.id, bounds: pig.bounds }], 0, true);
  assert.ok(hitboxes.lines.get(pig.id).scale.toArray().every(side => Math.abs(side - .9) < 1e-9));
  renderer.update(world.mobs, .5, null);
  assert.equal(renderer.entries.get(pig).rig.legs.length, 4);

  const baby = world.mobs.spawn('pig', { x: 5.5, y: 4, z: 5.5 }, { baby: true });
  assert.equal(baby.width, .45);
  tick(controller, 1);
  const snapshot = JSON.parse(JSON.stringify(world.save())), restored = new VoxelWorld();
  restored.load(snapshot);
  assert.deepEqual(restored.mobs.save(), snapshot.mobs);
  assert.equal(restored.mobs.entities.length,0,'animals stay compact until a player visits the chunk');
  const replies = [];
  applyCommand({ controller, reply: message => replies.push(message) }, '/summon pig 3.5 4 3.5');
  assert.equal(replies.at(-1), 'Summoned a pig.');
  applyCommand({ controller, reply: message => replies.push(message) }, '/summon pig 3.5 4 3.5');
  assert.equal(replies.at(-1), 'Summoned a pig.');
  assert.deepEqual(commandCompletions('/summon p'), ['/summon pig ']);
});


test('a full normal hit launches for 11 ticks and panic settles at 4.30 blocks/s', () => {
  const { world, controller, hit } = combatFixture(null);
  const pig = world.mobs.spawn('pig', { x: .5, y: 4, z: -1.3 });
  assert.equal(hit(pig), true);
  assert.deepEqual([pig.vx, pig.vy, pig.vz], [0, .4, -.4]);
  assert.equal(world.mobs.takeDamage(pig, 2, controller.player), 1);
  assert.deepEqual([pig.vx, pig.vy, pig.vz], [0, .4, -.4], 'difference hit does not replay knockback');
  let airtime = 0, peak = 0;
  do {
    tick(controller);
    peak = Math.max(peak, pig.y - 4);
  } while (++airtime < 20 && !pig.grounded);
  assert.equal(airtime, 11);
  assert.ok(peak > 1.15 && peak < 1.16);
  tick(controller, 8);
  const z = pig.z;
  tick(controller, 8);
  const speed = (z - pig.z) / (8 / 20);
  assert.ok(Math.abs(speed - 4.30) < .01);
  assert.equal(pig.y, 4);
});

test('F3+B and the menu checkbox flag the same smooth, depth-tested pig outlines', t => {
  const { world, controller } = combatFixture();
  const window = new Window({ url: 'http://localhost:5173', settings: { disableJavaScriptEvaluation: true, disableJavaScriptFileLoading: true, disableCSSFileLoading: true } });
  const { document } = window;
  document.write(readFileSync(new URL('../index.html', import.meta.url), 'utf8'));
  const preferences = new RenderPreferences(document, window.localStorage);
  const ui = new ChatUI({ document, window, controller, clearInput: () => {}, requestCapture: () => {}, requestUnlock: () => {},
    onHitboxToggle: () => preferences.setHitboxes(!preferences.showHitboxes) });
  const scene = new Scene(), renderer = new MobRenderer(scene), outlines = new EntityHitboxes(scene);
  t.after(() => { preferences.dispose(); ui.dispose(); outlines.dispose(); window.happyDOM.abort(); window.close(); });
  const key = (code, { up = false, repeat = false } = {}) => {
    const event = new window.KeyboardEvent(up ? 'keyup' : 'keydown', { code, key: code === 'KeyB' ? 'b' : code, repeat, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    return event;
  };
  const field = document.getElementById('show-hitboxes'), status = document.getElementById('hitbox-status');
  ui.onPointerLockChange(true);
  assert.equal(key('F3').defaultPrevented, true);
  key('KeyB');
  key('KeyB', { repeat: true });
  assert.equal(field.checked, true);
  assert.equal(status.textContent, 'Hitboxes: ON');
  window.dispatchEvent(new window.Event('blur'));
  key('KeyB');
  assert.equal(field.checked, true, 'focus loss clears the previously held F3 key');
  key('KeyB', { up: true });
  ui.pause();
  field.checked = false;
  field.dispatchEvent(new window.Event('change'));
  assert.equal(status.textContent, 'Hitboxes: OFF');
  field.checked = true;
  field.dispatchEvent(new window.Event('change'));
  assert.equal(preferences.showHitboxes, true);

  applyCommand({ controller, reply: () => {} }, '/summon pig 0.5 4 -2.5');
  const pig = world.mobs.entities[0];
  assert.ok(pig);
  const baby = world.mobs.spawn('pig', { x: 1.6, y: 4, z: -3 }, { baby: true });
  world.mobs.takeDamage(pig, 1, controller.player);
  tick(controller);
  const camera = new PerspectiveCamera(75, 16 / 9, .05, 140);
  camera.position.set(.5, 5.62, .5);
  camera.lookAt(.5, 4.5, -2.5);
  renderer.update(world.mobs, .5, camera);
  for (const mode of [0, 1, 2]) {
    outlines.update([...renderer.hitboxEntries()], mode, preferences.showHitboxes);
    for (const mob of [pig, baby]) {
      const line = outlines.lines.get('mob:' + mob.id);
      assert.ok(line.visible && line.material.depthTest);
      assert.equal(line.geometry, outlines.geometry);
      const feet = renderer.entries.get(mob).rig.root.position;
      assert.ok(Math.abs(line.position.y - feet.y - mob.height / 2) < 1e-9);
      assert.ok(line.scale.toArray().every(side => Math.abs(side - mob.width) < 1e-9));
    }
  }
});

test('mob saves retain shared chunks and trim never-encountered mobs from legacy uploads', () => {
  const world = new VoxelWorld();
  world.doMobSpawning = false;
  const controller = new MovementController(world);
  controller.teleport({x:-.5,y:4,z:.5});
  const adjacent = world.mobs.spawn('pig',{x:.5,y:4,z:3.5});
  const met = world.mobs.spawn('pig',{x:-5.5,y:4,z:3.5});
  const guestMob = world.mobs.spawn('pig',{x:33.5,y:4,z:3.5});
  assert.deepEqual(world.mobs.save().animalChunks,[[-1,0,{pig:[10,4,3]}]]);
  world.getMobEncounterPlayers = () => [{x:35.5,y:4,z:.5}];
  world.mobs.tick();
  world.getMobEncounterPlayers = () => [];
  controller.teleport({x:100.5,y:4,z:.5});
  const snapshot = captureWorld({name:'Mob persistence',world,controller});
  assert.deepEqual(snapshot.world.mobs.animalChunks.map(([x,z])=>[x,z]),[[-1,0],[2,0]]);
  assert.deepEqual(restoreWorld(snapshot).world.mobs.save(),snapshot.world.mobs);

  const legacy = { ...snapshot,version:1,player:{ ...snapshot.player,x:.5 },
    world:{ ...snapshot.world,mobs:{tick:world.mobs.tickCount,serial:world.mobs.serial,spawnOrigin:world.mobs.spawnOrigin,
      entities:[adjacent.save(),met.save(),guestMob.save()] } } };
  const prepared = trimLegacySavedMobs(legacy);
  assert.deepEqual(prepared.world.mobs.animalChunks,[[0,0,{pig:[0,4,3]}]]);
  assert.equal(legacy.world.mobs.entities.length,3);
  assert.deepEqual(restoreWorld(legacy).world.mobs.save(),prepared.world.mobs);
});
