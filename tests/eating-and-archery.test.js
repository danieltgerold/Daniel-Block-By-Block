import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene } from 'three';
import { VoxelWorld } from '../src/voxel-world.js';
import { MovementController } from '../src/movement.js';
import { BlockPlacement } from '../src/block-placement.js';
import { BlockParticles } from '../src/block-particles.js';
import { MobRenderer } from '../src/mob-renderer.js';
import { createEmptyHand, updateEmptyHand } from '../src/player-visuals.js';
import { OFFHAND } from '../src/inventory.js';

function fixture() {
  const world=new VoxelWorld({random:()=>.5});
  world.doMobSpawning=false;
  world.clock.set('midnight');
  const controller=new MovementController(world), aim={yaw:0,pitch:0};
  controller.getAim=()=>aim;
  const placement=new BlockPlacement({world,controller,getAim:()=>aim,canInteract:()=>true});
  controller.onTick=()=>placement.tick();
  const tick=count=>{ for (let i=0;i<count;i++) controller.update(.05,aim); };
  return {world,controller,placement,tick};
}

test('interrupted eating stops new bites and a complete meal uses its own sprite at tick 32', () => {
  const {world,controller,placement,tick}=fixture();
  controller.particles=new BlockParticles(world,{random:()=>.5});
  controller.inventory.slots[0]={id:'bread',count:1};
  controller.inventory.changed();
  controller.vitals.hunger=8;
  const effects=[];
  const crumbs=controller.particles.foodCrumbs.bind(controller.particles);
  controller.particles.foodCrumbs=(texture,at,direction,count)=>{
    effects.push([controller.eating.active?.age ?? (count===16?32:-1),texture,count]);
    crumbs(texture,at,direction,count);
  };
  const audio=[];
  controller.eating.onBite=kind=>audio.push(kind);
  placement.press();
  tick(12);
  placement.release();
  tick(25);
  assert.deepEqual(effects,[[8,'bread',5],[12,'bread',5]]);
  assert.equal(controller.inventory.mainHand.count,1);
  assert.equal(controller.vitals.hunger,8);
  effects.length=audio.length=0;
  placement.press();
  tick(32);
  assert.deepEqual(effects,[[8,'bread',5],[12,'bread',5],[16,'bread',5],[20,'bread',5],[24,'bread',5],[28,'bread',5],[32,'bread',16]]);
  assert.equal(audio.at(-1),'finish');
  assert.equal(controller.inventory.mainHand,null);
  assert.equal(controller.vitals.hunger,13);
  assert.ok(controller.particles.active.some(i=>controller.particles.pool[i].kind==='crumb'));
});

test('a full bow draw persists until mouse release and a wall wins over a mob behind it', () => {
  const {world,controller,placement,tick}=fixture();
  controller.inventory.slots[0]={id:'bow',count:1};
  controller.inventory.slots[OFFHAND]={id:'arrow',count:2};
  controller.inventory.slots[1]={id:'arrow',count:5};
  controller.inventory.changed();
  const here=controller.player;
  const target=world.mobs.spawn('zombie',{x:here.x,y:here.y,z:-4.5});
  world.setBlock(0,5,-2,'stone');
  placement.press();
  tick(30);
  assert.equal(controller.bow.active.ticks,20);
  assert.equal(world.arrows.entities.length,0);
  const hand=createEmptyHand(16/9), pose=controller.renderState().animation;
  updateEmptyHand(hand,pose,controller.inventory);
  assert.equal(hand.mainItem.material.map.name,'bow.pull.2');
  placement.release();
  assert.equal(controller.inventory.mainHand.damage,1);
  assert.equal(controller.inventory.offhand.count,1);
  assert.equal(controller.inventory.slots[1].count,5);
  const [arrow]=world.arrows.entities;
  assert.equal(arrow.speed,3);
  assert.ok(arrow.critical);
  tick(4);
  assert.deepEqual(arrow.lodged,{x:0,y:5,z:-2});
  assert.equal(target.health,20);
  world.setBlock(0,5,-2,false);
  tick(1);
  assert.equal(arrow.lodged,null);
});

test('a sword leaves offhand blocks eligible, and a held click stops after placing the last one', () => {
  const { world, controller, placement, tick } = fixture();
  controller.teleport({ x: .5, y: 4, z: 2.5 });
  world.setBlock(0, 5, -1, 'stone');
  const { inventory } = controller, slots = [];
  slots[0] = { id: 'wood.sword', count: 1 };
  slots[OFFHAND] = { id: 'dirt', count: 2 };
  inventory.load({ slots });
  assert.equal(inventory.rightClickHand, -1);
  placement.press();
  tick(2);
  assert.equal(world.blockIdAt(0, 5, 0), 'dirt');
  assert.equal(inventory.offhand.count, 1);
  assert.equal(controller.player.animation.swingHand, -1);
  tick(3);
  assert.equal(world.blockIdAt(0, 5, 1), 'dirt');
  assert.equal(inventory.offhand, null);
  assert.equal(inventory.rightClickHand, 0);
  assert.deepEqual(inventory.mainHand, { id: 'wood.sword', count: 1 });
});

test('food keeps main-hand priority at full hunger, even on held-click repeats', () => {
  const { world, controller, placement, tick } = fixture();
  controller.teleport({ x: .5, y: 4, z: 2.5 });
  world.setBlock(0, 5, -1, 'stone');
  const { inventory } = controller;
  inventory.insert('bread', 1, [0]);
  inventory.insert('dirt', 2, [OFFHAND]);
  placement.press();
  tick(10);
  assert.equal(controller.vitals.hunger, 20);
  assert.equal(controller.eating.active, null);
  assert.equal(inventory.rightClickHand, 1);
  assert.equal(inventory.offhand.count, 2);
  assert.equal(world.blockIdAt(0, 5, 0), null);
});

test('swapping a drawn bow with another bow cancels it even when the cached hand stays the same', () => {
  const { world, controller, placement, tick } = fixture();
  const { inventory } = controller;
  inventory.insert('bow', 1, [0]);
  inventory.insert('bow', 1, [OFFHAND], { damage: 7 });
  inventory.insert('arrow', 3, [1]);
  placement.press();
  tick(12);
  assert.equal(controller.bow.active.stack, inventory.mainHand);
  assert.ok(inventory.swap(0, OFFHAND));
  assert.equal(inventory.rightClickHand, 1);
  assert.equal(controller.bow.active, null);
  placement.release();
  tick(5);
  assert.equal(world.arrows.entities.length, 0);
  assert.equal(inventory.slots[1].count, 3);
  assert.equal(inventory.mainHand.damage, 7);
  assert.equal(inventory.offhand.damage, undefined);
});

test('a skeleton equips a visibly drawing bow and cannot finish a shot behind cover', () => {
  const {world,controller,tick}=fixture();
  const skeleton=world.mobs.spawn('skeleton',{x:controller.player.x,y:4,z:-9.5});
  for (let i=0;i<60 && skeleton.bowTicks<13;i++) tick(1);
  assert.ok(skeleton.bowTicks>=13 && skeleton.bowTicks<20);
  const renderer=new MobRenderer(new Scene());
  renderer.update(world.mobs,1,null);
  const {rig}=renderer.entries.get(skeleton);
  assert.equal(rig.root.userData.equipment.rightItem.material.map.name,'bow.pull.1');
  for (let x=-12;x<=12;x++) for (let y=4;y<=6;y++) world.setBlock(x,y,-2,'stone');
  tick(65);
  assert.equal(world.arrows.serial,0);
  assert.equal(controller.vitals.health,20);
  assert.equal(skeleton.bowTicks,-1);
  for (let x=-12;x<=12;x++) for (let y=4;y<=6;y++) world.setBlock(x,y,-2,false);
  tick(60);
  assert.ok(world.arrows.serial>0, 'the skeleton can shoot after sight is restored');
});
