import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BIOMES } from '../../src/biome-terrain.js';
import { seedHash } from '../../src/generated-terrain.js';
import { VoxelWorld } from '../../src/voxel-world.js';

export function generateTerrain(out) {
  const rows = ['seed,hash,x,y,z,id,biome'];
  for (const seed of ['Templecraft','Temple 17','-0042','Moss 🌱']) {
    const world = new VoxelWorld({type:'generated',seed});
    const seen = new Set();
    const add = (x,y,z) => {
      const at = [x,y,z].join(',');
      if (!seen.has(at)) rows.push([seed,seedHash(seed),at,world.blockIdAt(x,y,z) ?? 'air', world.generator.biomeAt(x,z)].join(','));
      seen.add(at);
    };
    for (const [x,z] of [[-17,15],[-16,15],[-1,-1],[0,-1],[15,16],[16,16],[1_000_000,-1_000_000],[-1_000_000,1_000_000]]) {
      const h = world.generator.surface(x,z);
      for (const y of [0,h-4,h-3,h,h+1]) add(x,y,z);
    }
    const found = new Set();
    for (const [cx,cz] of [[-1,-1],[0,-1],[-1,0],[0,0],[-2,-2],[1,1],[62500,-62500]]) {
      world.blockIdAt(cx*16,1,cz*16);
      const [positions] = world.generator.chunk(cx,cz).ores;
      let borderSamples = 0;
      for (const pos of positions) {
        const xLocal=pos&15, zLocal=(pos>>>4)&15, x=cx*16+xLocal, z=cz*16+zLocal, y=pos>>>8;
        const id = world.blockIdAt(x,y,z);
        if (!found.has(id) || (xLocal === 0 || xLocal === 15) && borderSamples++ < 4) add(x,y,z);
        found.add(id);
      }
    }
    const generator=world.generator, {x,z}=generator.spawn;
    for (const [dx,dz] of [[10,0],[0,10],[-10,0]]) {
      const tx=x+dx,tz=z+dz, h=generator.surface(tx,tz);
      for (let y=h;y<=h+8;y++) add(tx,y,tz);
    }
    if (seed==='Templecraft') {
      // Cave mouth, dry cave, underground pools, surface lava, and a river seam.
      for (const [x,z,low,high] of [[-343,-367,72,81],[-343,-379,61,66],[-291,-416,9,14],[-295,-416,9,14],
        [-224,-420,40,45],[-169,-423,79,85],[-1,331,57,64],[0,331,57,64]]) {
        for (let y=low;y<=high;y++) add(x,y,z);
      }
      // Columns on both sides of a shoreline patch's chunk boundary.
      for (const [x,z] of [[-2261,-3297],[-2262,-3297],[-2266,-3296],[-2373,-3074]]) {
        for (let y=62;y<=67;y++) add(x,y,z);
      }
      const sites=new Map();
      for (let z=-3200;z<=3200 && sites.size<BIOMES.length;z+=24) for (let x=-3200;x<=3200;x+=24) {
        const {biome}=generator.raw(x,z);
        if (!sites.has(biome)) sites.set(biome,[x,z]);
      }
      if (sites.size!==BIOMES.length) throw new Error('Biome sample is missing one or more regions');
      const features=new Set();
      for (const [x,z] of sites.values()) {
        const h=generator.surface(x,z), cx=Math.floor(x/16), cz=Math.floor(z/16);
        for (const y of [h-2,h,h+1,61,62,63]) add(x,y,z);
        for (const [nx,nz] of [[cx,cz],[cx+1,cz],[cx,cz+1]]) {
          for (const column of generator.features(nx,nz).values()) for (const block of column.values()) {
            if (!features.has(block.id) || (block.x&15)===0 && block.y%3===1 && block.z%5===0) add(block.x,block.y,block.z);
            features.add(block.id);
          }
        }
      }
    }
  }
  const dir = join(out,'terrain');
  mkdirSync(dir,{recursive:true});
  writeFileSync(join(dir,'blocks.csv'),rows.join('\n')+'\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  generateTerrain(process.argv[2] ?? fileURLToPath(new URL('../../tests/golden/',import.meta.url)));
}
