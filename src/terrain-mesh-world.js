import { VoxelWorld } from './voxel-world.js';
import { WORLD_VERSION } from './world-migration.js';
import { terrainMeshData, liquidMeshData } from './terrain-mesh-data.js';

const key=({x,y,z})=>x+','+y+','+z;

export function meshWorldHeader(world) {
  return {version:WORLD_VERSION,type:world.type,seed:world.seed,generatorVersion:world.generatorVersion,
    terrain:{layers:world.layers,baseY:world.baseY},edits:[]};
}

export function chunkMeshEdits(world,cx,cz) {
  return [...world.editsInChunk(cx,cz)].map(({x,y,z,id,state})=>({x,y,z,id,state}));
}

export class TerrainMeshWorld {
  constructor(header) {
    this.world=new VoxelWorld();
    this.world.networkReplica=true;
    this.world.load(header);
  }

  sync(regions) {
    const world=this.world;
    world.batchEdits(()=>{
      for(const [cx,cz,edits] of regions) {
        const final=new Set(edits.map(key));
        for(const {x,y,z} of [...world.editsInChunk(cx,cz)])if(!final.has(key({x,y,z})))
          world.setBlock(x,y,z,world.baseIdAt(y,x,z),world.generator?.decoration(x,y,z)?.state);
        for(const {x,y,z,id,state} of edits)world.setBlock(x,y,z,id,state);
      }
    });
    while(!world.light.settled)world.light.tick();
    world.light.takeDirty();
  }

  build({x,z,level,terrain,water}) {
    const world=this.world;
    const prepared=performance.now();
    const bounds=world.chunkBounds(x,z);
    const preparedMs=performance.now()-prepared;
    const started=performance.now();
    const solid=terrain?terrainMeshData(world,x,z,level):undefined;
    const liquid=water?liquidMeshData(world,x,z):undefined;
    return {bounds,solid,liquid,preparedMs,buildMs:performance.now()-started};
  }
}
