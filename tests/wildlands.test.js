import test from 'node:test';
import assert from 'node:assert/strict';
import { VoxelWorld } from '../src/voxel-world.js';
import { blockBoxes, wallState } from '../src/block-shapes.js';
import { shapeQuads } from '../src/shape-mesh.js';
import { MovementController } from '../src/movement.js';
import { PlayerVitals } from '../src/player-vitals.js';
import { difficultyDamage, regionalSpecial } from '../src/difficulty.js';
import { ITEMS, OFFHAND } from '../src/inventory.js';
import { RECIPES } from '../src/recipes.js';
import { advanceSapling } from '../src/tree-growth.js';
import { tickHazards } from '../src/living-effects.js';

const at = (x,y,z) => ({x,y,z});
const cell = (world,x,y,z) => world.blockAt(x,y,z);
const stack = id => ({id,count:1});

test('wall runs lose their center posts, join across chunk boundaries and retain taller collision', () => {
  const world = new VoxelWorld();
  for (const x of [15,16,17]) world.setBlock(x,4,0,'cobblestone.wall');
  const middle = cell(world,16,4,0);
  assert.deepEqual(wallState(middle,world),{sides:{north:'none',east:'low',south:'none',west:'low'},post:false});
  assert.equal(wallState(cell(world,15,4,0),world).post,true);
  assert.ok(blockBoxes(middle,'selection',world).every(box=>box[4]===14/16));
  assert.ok(blockBoxes(middle,'collision',world).every(box=>box[4]===1.5));
  assert.ok(!shapeQuads(middle,world).some(q=>q.axis===0&&q.corners[0][0]===Number(q.sign>0)));
  world.setBlock(16,5,0,'stone.slab',{type:'bottom'});
  assert.deepEqual(wallState(middle,world),{sides:{north:'none',east:'tall',south:'none',west:'tall'},post:false});
  world.setBlock(16,5,0,'stone.slab',{type:'top'});
  assert.equal(wallState(middle,world).sides.east,'low');
  world.setBlock(16,5,0,'stone.wall');
  assert.equal(wallState(middle,world).post,true,'an upper post propagates down');
});

test('eggs resolve their first swept block impact once and hatch safe chicks', () => {
  const world=new VoxelWorld({random:()=>0}), controller=new MovementController(world);
  world.doMobSpawning=false; controller.teleport(at(.5,4,3.5));
  world.setBlock(0,5,0,'stone');
  controller.inventory.insert('egg',2,[OFFHAND]);
  let impacts=0;
  world.onThrowableImpact=(kind,point)=>{assert.equal(kind,'egg');assert.ok(point.z>1);impacts++;};
  assert.ok(controller.throwProjectile(OFFHAND,-1,0,0));
  assert.equal(controller.inventory.offhand.count,1);
  world.step(.2);
  assert.equal(impacts,1);
  assert.equal(world.arrows.entities.length,0);
  assert.equal(world.mobs.entities.length,4);
  assert.ok(world.mobs.entities.every(chick=>chick.baby&&chick.definition.id==='chicken'));
});

test('pearls spend one item, reject repeat during cooldown, and deal fixed damage on safe contact', () => {
  const world=new VoxelWorld({random:()=>.5}), controller=new MovementController(world);
  controller.teleport(at(.5,4,3.5)); world.setBlock(0,5,0,'stone');
  controller.inventory.insert('ender.pearl',2,[0]); controller.player.fallDistance=9;
  assert.ok(controller.throwProjectile(0,1,0,0));
  assert.equal(controller.throwProjectile(0,1,0,0),false);
  world.step(.2);
  assert.equal(controller.inventory.mainHand.count,1);
  assert.equal(controller.vitals.health,15);
  assert.equal(controller.player.fallDistance,0);
  assert.ok(controller.player.z<3 && !world.intersectsPlayer(controller.player));
});

test('wildland recipes require matching materials and produce the registered outputs', () => {
  const recipes = [
    ['birch.trapdoor',['birch.planks','birch.planks','birch.planks','birch.planks','birch.planks','birch.planks'],2],
    ['dark.oak.hanging.sign',['chain',null,'chain',...Array(6).fill('dark.oak.log')],6],
    ['jungle.planks',['jungle.stripped.wood'],4],['pumpkin.pie',['pumpkin','sugar','egg'],1],
    ['packed.ice',Array(9).fill('ice'),1],['blue.ice',Array(9).fill('packed.ice'),1],
  ];
  for (const [id,pattern,count] of recipes) {
    const grid=Array.from({length:9},(_,i)=>pattern[i]?stack(pattern[i]):null);
    assert.deepEqual(RECIPES.match(grid,3,ITEMS)?.recipe.output,{id,count});
    assert.ok(ITEMS.get(id)?.icon);
  }
  const mixed=Array.from({length:9},(_,i)=>i<6?stack(i===3?'pine.planks':'birch.planks'):null);
  assert.equal(RECIPES.match(mixed,3,ITEMS),null);
});

test('Peaceful despawns hostiles without loot, and starvation respects difficulty floors', () => {
  const world=new VoxelWorld({random:()=>.5});
  world.mobs.spawn('enderman',at(3,4,3));world.mobs.spawn('spider',at(9,4,3));world.mobs.spawn('chicken',at(1,4,3));
  world.setDifficulty(0);
  assert.deepEqual(world.mobs.entities.map(mob=>mob.definition.id),['chicken']);
  assert.equal(world.pendingDrops.length,0);
  world.setDifficulty(3);
  assert.equal(regionalSpecial(world,at(0,0,0)),.125);
  assert.equal(difficultyDamage(7,1,true,false),4.5);
  assert.equal(difficultyDamage(7,3,false,true),10.5);
  assert.equal(difficultyDamage(7,3,false,false),7);
  for (const [difficulty,health,expected] of [[1,10,10],[2,1,1],[3,1,0]]) {
    const vitals=new PlayerVitals({health,hunger:0,saturation:0});
    for (let i=0;i<80;i++) vitals.tick({player:{y:4},difficulty});
    assert.equal(vitals.health,expected);
  }
});

test('giant pine decorates the planting area and cactus grows on sand', () => {
  const world=new VoxelWorld({random:()=>.5});
  for (const x of [0,1]) for (const z of [0,1]) world.setBlock(x,4,z,'pine.sapling',{stage:Number(x===1&&z===1)});
  assert.ok(advanceSapling(world,cell(world,1,4,1)));
  assert.equal(world.blockIdAt(-1,3,-1),'podzol');
  world.setBlock(10,3,0,'sand');
  world.setBlock(10,4,0,'cactus');
  for (let i=0;i<16;i++) {
    const cactus=cell(world,10,4,0);
    assert.ok(cactus);
    cactus.definition.behavior.randomTick(world,cactus);
  }
  assert.equal(world.blockIdAt(10,5,0),'cactus');
  assert.equal(ITEMS.has('birch.button'),false);
});

test('natural and planted cacti prick on contact and natural cacti destroy dropped items', () => {
  const world = new VoxelWorld({type:'generated',seed:'Templecraft'});
  const x = -2036, y = 73, z = -2037;
  assert.equal(world.blockIdAt(x,y,z),'cactus');
  assert.equal(world.cactusCount,0);
  const entity = { x:x-.25, y, z:z+.5 };
  const bounds = { min:at(x-.5,y,z+.25), max:at(x+1/16,y+.75,z+.75) };
  const damage = [];
  const hit = (...args) => damage.push(args);
  tickHazards(world,entity,bounds,hit);
  tickHazards(world,entity,bounds,hit,{immune:true});
  assert.deepEqual(damage,[[1,'cactus']]);
  const controller = new MovementController(world);
  controller.drops.spawn('stick',1,at(x+.5,y+15/16,z+.5),{velocity:{y:-.08}});
  controller.drops.step(null,{pickup:false});
  assert.equal(controller.drops.piles.some(pile=>pile.item==='stick'),false);
  world.setBlock(x,y,z,false);
  tickHazards(world,entity,bounds,hit);
  assert.deepEqual(damage,[[1,'cactus']]);
  assert.equal(world.cactusCount,0);
  world.setBlock(x,y,z,'cactus',{age:1});
  tickHazards(world,entity,bounds,hit);
  assert.deepEqual(damage,[[1,'cactus'],[1,'cactus']]);
});

test('a player-placed cactus pricks in superflat and stops after breaking', () => {
  const world = new VoxelWorld();
  world.setBlock(0,3,0,'sand');
  world.setBlock(0,4,0,'cactus');
  const entity = at(-.25,4,.5), damage = [];
  const bounds = { min:at(-.5,4,.25), max:at(1/16,4.75,.75) };
  const hit = (...args) => damage.push(args);
  tickHazards(world,entity,bounds,hit);
  world.setBlock(0,4,0,false);
  tickHazards(world,entity,bounds,hit);
  assert.deepEqual(damage,[[1,'cactus']]);
  assert.equal(world.cactusCount,0);
});
