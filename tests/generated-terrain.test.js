import assert from 'node:assert/strict';
import test from 'node:test';
import { DIRECTIONS } from '../src/block-shapes.js';
import { BIOMES } from '../src/biome-terrain.js';
import { useBucket } from '../src/bucket-use.js';
import { buildWaterMesh } from '../src/fluid-mesh.js';
import { ITEMS } from '../src/inventory.js';
import { createLocalWorld } from '../src/local-worlds.js';
import { MovementController } from '../src/movement.js';
import { buildChunkMesh } from '../src/voxel-mesh.js';
import { VoxelWorld } from '../src/voxel-world.js';

const generated = seed => new VoxelWorld({ type:'generated',seed });

test('signed chunks generate identical hills and ores in opposite orders', () => {
  const a = generated('Temple 17'), b = generated('Temple 17');
  const chunks = [[-2,-1],[-1,-1],[0,-1],[1,-1]];
  const read = (world,cx,cz) => {
    world.blockIdAt(cx*16,1,cz*16);
    world.generator.features(cx,cz);
    return world.generator.chunk(cx,cz);
  };
  for (const [cx,cz] of chunks) read(a,cx,cz);
  for (const [cx,cz] of chunks.toReversed()) read(b,cx,cz);
  for (const [cx,cz] of chunks) assert.deepEqual(read(a,cx,cz),read(b,cx,cz));
  for (const x of [-17,-1,15]) for (let z=-16;z<0;z++) {
    assert.ok(Math.abs(a.generator.surface(x,z)-a.generator.surface(x+1,z)) <= 1);
  }
  assert.ok(buildChunkMesh(a,-1,-1).quads > 0);
  assert.ok(a.meshBands(-1,-1,1).every(band => band.maxY-band.minY < 32));
});

test('ore removal survives eviction and exact seed survives a snapshot', () => {
  const world = generated('test.block'), original = generated(world.seed);
  world.blockIdAt(-16,1,-16);
  const chunk = world.generator.chunk(-1,-1), cell = chunk.ores[0][0];
  const x = -16+(cell&15), y = cell>>>8, z = -16+((cell>>>4)&15);
  const id = world.blockIdAt(x,y,z);
  assert.match(id,/\.ore$/);
  assert.ok(world.destroyBlock(x,y,z,{gameMode:'survival',toolDefinition:ITEMS.get('diamond.pickaxe')}));
  world.generator.retainNear(62500,-62500,8);
  assert.ok(!world.generator.chunks.has('-1,-1'));
  assert.equal(world.blockIdAt(x,y,z),null);
  assert.equal(original.blockIdAt(x,y,z),id);
  const restored = new VoxelWorld();
  restored.load(world.save());
  assert.equal(restored.seed,'test.block');
  assert.equal(restored.blockIdAt(x,y,z),null);
});

test('spawn and far terrain collision require no render meshes, and Superflat still opens at Y=4', () => {
  const world = generated('Templecraft');
  const spawn = world.findSpawn();
  assert.ok(world.isSupported(spawn));
  assert.ok(!world.intersectsPlayer(spawn));
  const treeX=world.generator.spawn.x+10, treeZ=world.generator.spawn.z;
  assert.equal(world.blockIdAt(treeX,world.generator.surface(treeX,treeZ)+1,treeZ),'oak.log');
  const player = new MovementController(world);
  player.teleport({x:1_000_005.5,y:125,z:-999_999.5});
  const ground = world.generator.surface(1_000_005,-1_000_000)+1;
  assert.equal(world.raycastRaw(player.player,{x:0,y:-1,z:0},150)?.y,ground-1);
  for (let tick=0;tick<80;tick++) player.update(.05);
  assert.equal(player.player.y,ground);
  assert.ok(player.player.grounded);
  assert.equal(createLocalWorld().controller.player.y,4);
});


test('all regions occur on a seed and neighboring forest chunks agree on tint and overhanging trees', () => {
  const a=generated('Templecraft'), b=generated('Templecraft'), regions=new Set();
  for (let z=-3200;z<=3200 && regions.size<BIOMES.length;z+=24) for (let x=-3200;x<=3200;x+=24) {
    regions.add(a.generator.raw(x,z).biome);
  }
  assert.equal(regions.size,BIOMES.length);
  const mountain=Array.from({length:80},(_,i)=>a.generator.raw(-2000+i,-2912));
  assert.ok(mountain.some((at,i)=>i>0 && at.biome===11 && mountain[i-1].biome===10
    && Math.abs(at.surface-mountain[i-1].surface)<=2));
  const cx=-106, cz=-200;
  const near=buildChunkMesh(a,cx,cz), east=buildChunkMesh(a,cx+1,cz);
  assert.ok(near.tints.some(c=>c!==1));
  assert.equal(near.positions.length,near.tints.length);
  const borderTints=(mesh,side)=>{
    const result=new Map();
    mesh.positions.forEach((x,i)=>{
      if (i%3!==0 || x!==side) return;
      const tint=mesh.tints.slice(i,i+3);
      if (tint.some(c=>c!==1)) result.set(mesh.positions[i+2],tint);
    });
    return result;
  };
  const left=borderTints(near,16), right=borderTints(east,0);
  const shared=[...left.keys()].filter(z=>right.has(z));
  assert.ok(shared.length>0);
  for (const z of shared) assert.deepEqual(left.get(z),right.get(z));
  for (const x of [cx+1,cx]) b.generator.features(x,cz);
  for (const x of [cx,cx+1]) assert.deepEqual(a.generator.features(x,cz),b.generator.features(x,cz));
  const westCrown=a.generator.features(cx,cz), eastCrown=a.generator.features(cx+1,cz);
  const leafCrosses=[...westCrown.values()].some(col=>[...col.values()].some(at=>
    (at.x&15)===15 && at.id.endsWith('.leaves') &&
    eastCrown.get((at.z&15)*16)?.get(at.y)?.id===at.id));
  assert.ok(leafCrosses,'a generated canopy crosses the chunk edge');
});

test('generated ocean supports water meshes, swimming, boats and buckets without a standing queue', () => {
  const world=generated('Templecraft');
  const ocean=world.generator.raw(-2386,-3200), beach=world.generator.raw(-2385,-3200);
  assert.equal(BIOMES[ocean.biome][0],'frozen.ocean');
  assert.equal(BIOMES[beach.biome][0],'beach');
  assert.ok(Math.abs(ocean.surface-beach.surface)<=1);
  const x=-3199.5,z=-3199.5, origin={x,y:65,z}, direction={x:0,y:-1,z:0};
  assert.equal(world.fluids.pending.size,0);
  const surface=world.raycast(origin,direction,10,{waterSources:true});
  assert.equal(surface.y,62);
  assert.equal(surface.point.y,63);
  assert.ok(world.fluids.sample({x:x-.3,y:61,z:z-.3},{x:x+.3,y:62.8,z:z+.3}).inWater);
  assert.ok(buildWaterMesh(world,-200,-200).indices.length>0);
  assert.equal(world.fluids.pending.size,0);
  assert.ok(world.boats.place('oak',{origin,direction,reach:10},0));
  const controller=new MovementController(world);
  controller.inventory.slots[0]={id:'bucket',count:1};
  controller.interactionRay=()=>({origin,direction,reach:10});
  assert.equal(useBucket(controller,world,0,0,{slot:0,stack:controller.inventory.slots[0]}).success,true);
  assert.equal(controller.inventory.slots[0].id,'water.bucket');
  assert.equal(world.blockIdAt(surface.x,surface.y,surface.z),null);
  assert.ok(world.fluids.pending.size>0);
  assert.ok(world.fluids.pending.size<=7);
});


function meshQuads(mesh, texture) {
  const group=mesh.groups.find(g=>g.texture===texture);
  const result=[];
  if (!group) return result;
  for (let i=group.start;i<group.start+group.count;i+=6) {
    const vertices=[...new Set(mesh.indices.slice(i,i+6))];
    const points=vertices.map(v=>mesh.positions.slice(v*3,v*3+3)), first=vertices[0];
    result.push({points,normal:mesh.normals.slice(first*3,first*3+3),light:mesh.lights.slice(first*2,first*2+2)});
  }
  return result;
}

test('coarse cubes preserve real trunks and find exposed light beyond the fast samples',()=>{
  const world=new VoxelWorld({depth:3});
  for (const [x,z] of [[5,5],[9,10],[9,11],[10,10],[10,11]]) for (let y=0;y<5;y++) world.setBlock(x,y,z,'oak.log');
  for (let z=5;z<9;z++) for (let x=5;x<9;x++) world.setBlock(x,5,z,'oak.leaves',{persistent:true});
  for (const level of [1,2,4]) {
    const bark=meshQuads(buildChunkMesh(world,0,0,level),'oak.bark');
    const lone=bark.filter(q=>q.points.every(([x,,z])=>x>=5 && x<=6 && z>=5 && z<=6));
    const large=bark.filter(q=>q.points.every(([x,,z])=>x>=9 && x<=11 && z>=10 && z<=12));
    for (const sections of [lone,large]) {
      assert.equal(Math.min(...sections.flatMap(q=>q.points.map(p=>p[1]))),0);
      assert.equal(Math.max(...sections.flatMap(q=>q.points.map(p=>p[1]))),5);
    }
  }
  const hill=new VoxelWorld({depth:0});
  for (let z=5;z<9;z++) for (let x=5;x<9;x++) hill.setBlock(x,0,z,'stone');
  for (const [x,z] of [[5,5],[8,5],[5,8],[8,8],[7,7]]) hill.setBlock(x,1,z,'stone');
  const surface=meshQuads(buildChunkMesh(hill,0,0,4),'stone').filter(q=>q.normal[1]===1 && q.points.every(p=>p[1]===1));
  assert.ok(surface.length>0);
  assert.ok(surface.every(q=>q.light[0]===15 && q.light[1]===0));
});

test('natural snow coats the hillside and shoreline cane survives reversed loading',()=>{
  const world=generated('Templecraft'), generator=world.generator;
  const cx=58,cz=-200;
  let covered=0;
  for (let z=cz*16;z<(cz+1)*16;z++) for (let x=cx*16;x<(cx+1)*16;x++) {
    const y=generator.surface(x,z)+1, block=world.blockAt(x,y,z);
    assert.ok(block);
    if (block.id==='snow') {assert.equal(block.state.layers,1);covered++;}
    else assert.ok(block.definition.solid,'only occupied ground can interrupt the blanket');
  }
  assert.ok(covered>150);
  for (const level of [1,2,4]) {
    const mesh=buildChunkMesh(world,cx,cz,level);
    const caps=meshQuads(mesh,'snow').filter(q=>q.normal[1]===1 && q.points[0][1]%1===.125);
    assert.ok(caps.length>=covered);
  }

  const reversed=generated('Templecraft');
  const chunks=[[-142,-207],[-142,-206]];
  for (const [x,z] of chunks.toReversed()) reversed.generator.features(x,z);
  for (const [x,z] of chunks) assert.deepEqual(generator.features(x,z),reversed.generator.features(x,z));
  const x=-2261,y=63,z=-3297;
  assert.equal(world.raycast({x:x+.5,y:y+4,z:z+.5},{x:0,y:-1,z:0},6).y,y+2);
  assert.equal(world.blockIdAt(x,y+2,z),'sugar.cane');
  assert.ok([[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dz])=>world.blockIdAt(x+dx,y-1,z+dz)==='water'));
  world.destroyBlock(x,y-1,z);
  for (let dy=0;dy<3;dy++) assert.equal(world.blockIdAt(x,y+dy,z),null);
  assert.ok(world.pendingDrops.some(drop=>drop.stack.id==='sugar.cane'));
});


test('jungle vines and low bushes survive chunk ordering, and savanna clumps keep paired grass', () => {
  const a=generated('Templecraft'), b=generated('Templecraft');
  const chunks=[[164,-142],[165,-142],[-89,-200],[-89,-199]];
  const features=(world,cx,cz)=>[...world.generator.features(cx,cz).values()].flatMap(column=>[...column.values()]);
  for (const [cx,cz] of chunks.toReversed()) features(b,cx,cz);
  const [west,east,,savanna]=chunks.map(([cx,cz])=>{
    const cells=features(a,cx,cz);
    assert.deepEqual(cells,features(b,cx,cz));
    return cells;
  });
  const vines=[...west,...east].filter(block=>block.id==='vine');
  assert.ok(vines.length>20);
  assert.ok(vines.some(block=>a.blockIdAt(block.x,block.y-2,block.z)==='vine'),'a vine trails below a canopy');
  assert.ok(vines.some(vine=>{
    const [dx,,dz]=DIRECTIONS[vine.state.facing];
    const crossesChunk=Math.floor(vine.x/16)!==Math.floor((vine.x-dx)/16)
      || Math.floor(vine.z/16)!==Math.floor((vine.z-dz)/16);
    return crossesChunk && a.blockIdAt(vine.x-dx,vine.y,vine.z-dz)?.startsWith('jungle.');
  }),'a vine reads its supporting tree across a chunk seam');
  for (const vine of vines) {
    const [dx,,dz]=DIRECTIONS[vine.state.facing];
    const support=a.blockAt(vine.x-dx,vine.y,vine.z-dz), above=a.blockAt(vine.x,vine.y+1,vine.z);
    assert.ok(support?.definition.solid || above?.id==='vine' && above.state.facing===vine.state.facing);
  }
  const shrub=west.find(block=>block.state?.shrub && a.blockIdAt(block.x,block.y-1,block.z)==='jungle.log');
  assert.ok(shrub);
  assert.equal(a.blockIdAt(shrub.x,shrub.y-2,shrub.z),'grass.block');
  const distant=buildChunkMesh(a,164,-142,4);
  assert.ok(distant.groups.some(group=>group.texture==='oak.leaves'));
  assert.ok(distant.groups.some(group=>group.texture==='jungle.bark'));
  const near=buildChunkMesh(a,164,-142);
  assert.ok(near.groups.some(group=>group.texture==='vine'));
  const { x,y,z,state }=vines[0], [dx,,dz]=DIRECTIONS[state.facing];
  const player={x:x+.5-.15*dx,y:y+.2,z:z+.5-.15*dz,size:1};
  assert.equal(a.climbableAt(player)?.id,'vine');
  const hit=a.raycastRaw(player,{x:-dx,y:0,z:-dz},1);
  assert.deepEqual([hit.x,hit.y,hit.z],[x,y,z]);
  const drops=[];
  a.destroyBlock(x,y,z,{gameMode:'survival',toolDefinition:ITEMS.get('shears'),collectDrops:drop=>drops.push(drop)});
  assert.deepEqual(drops,[{id:'vine',count:1}]);

  const tall=savanna.filter(block=>block.id==='tall.grass' && block.state.half==='lower');
  assert.ok(tall.length>0 && savanna.filter(block=>block.id==='short.grass').length>tall.length);
  for (const cell of tall) assert.equal(a.blockStateAt(cell.x,cell.y+1,cell.z).half,'upper');
  assert.ok(new Set(savanna.filter(block=>block.id.includes('grass')).map(block=>block.x+','+block.z)).size<256);
  assert.ok(buildChunkMesh(a,-89,-199).tints.some(channel=>channel!==1));
});

test('biome ground cover leaves open ground and uses local flower mixes', () => {
  const world=generated('Templecraft'), g=world.generator;
  const cover=(biome,centers)=>{
    const stats={eligible:0,grass:0,tall:0,flowers:0,flowerIds:new Set()};
    const soils=new Set(['dirt','grass.block','podzol']);
    let flowerChunk;
    for (const [x,z] of centers) {
      const centerX=Math.floor(x/16), centerZ=Math.floor(z/16);
      for (let cz=centerZ-1;cz<=centerZ+1;cz++) for (let cx=centerX-1;cx<=centerX+1;cx++) {
        const cells=g.features(cx,cz), chunk=g.chunk(cx,cz);
        for (let i=0;i<256;i++) {
          if (chunk.biomes[i]!==biome || chunk.riverBanks[i]) continue;
          const px=cx*16+(i&15), pz=cz*16+(i>>>4), ground=chunk.heights[i], y=ground+1;
          const eligible=!chunk.ice[i] && chunk.water[i]<=y && (chunk.turf[i] || soils.has(chunk.materials[i]))
            && !g.isCarved(px,ground,pz);
          const column=cells.get(i), id=column?.get(y)?.id;
          const grass=id==='short.grass' || id==='tall.grass';
          const flower=ITEMS.get(id)?.tags?.includes('small.flowers');
          if (grass || flower) assert.ok(eligible);
          if (!eligible || id && !grass && !flower) continue;
          stats.eligible++;
          if (grass) stats.grass++;
          if (id==='tall.grass') {
            stats.tall++;
            assert.equal(column.get(y+1)?.state.half,'upper');
          }
          if (flower) {
            stats.flowers++;
            stats.flowerIds.add(id);
            flowerChunk ??= {cx,cz,id};
          }
        }
      }
    }
    const {cx,cz,id}=flowerChunk;
    assert.ok(buildChunkMesh(world,cx,cz).groups.some(group=>group.texture===id));
    return { grass:stats.grass/stats.eligible, tall:stats.tall/stats.grass,
      flowers:stats.flowers/stats.eligible, ids:[...stats.flowerIds].sort() };
  };
  const savanna=cover(7,[[-1400,-3194],[-964,-3200],[-912,-3148]]);
  const jungle=cover(9,[[2635,-2262],[2780,-2160],[2832,-2108]]);
  const darkOak=cover(4,[[-1692,-3200],[-1640,-3148],[1688,-3148],[856,-2888]]);
  assert.ok(savanna.grass>=.006 && savanna.grass<=.021,JSON.stringify(savanna));
  assert.ok(jungle.grass>=.003 && jungle.grass<=.014,JSON.stringify(jungle));
  assert.ok(darkOak.grass>=.0006 && darkOak.grass<=.004 && darkOak.flowers<.0015,JSON.stringify(darkOak));
  for (const biome of [savanna,jungle]) assert.ok(biome.flowers>=.0008 && biome.flowers<=.005,JSON.stringify(biome));
  assert.ok(savanna.tall>=.03 && savanna.tall<=.15,JSON.stringify(savanna));
  assert.ok(jungle.tall>darkOak.tall && jungle.tall<=.22,JSON.stringify({jungle,darkOak}));
  assert.deepEqual(savanna.ids,['copper.lantern','honey.cup','rust.yarrow']);
  assert.deepEqual(jungle.ids,['copper.lantern','magenta.aster','moss.bloom']);
  assert.ok(darkOak.ids.length>0 && darkOak.ids.every(id=>['ink.thistle','moss.bloom'].includes(id)));
});
