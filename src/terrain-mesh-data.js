import { buildChunkMesh } from './voxel-mesh.js';
import { buildWaterMesh } from './fluid-mesh.js';
import { terrainTile } from './terrain-tiles.js';

const attributes=['positions','normals','uvs','colors','lights','tints'];
function packAttributes(data) {
  const result={};
  for(const field of attributes)if(data[field]){
    // Voxel face normals are signed unit axes. WebGL converts signed bytes to
    // floats without normalization, preserving -1/0/1 exactly at 1/4 the size.
    // Keep arbitrary future normals in float buffers rather than quantizing.
    const Type=field==='normals'&&data[field].every(n=>n===0||n===1||n===-1)?Int8Array:Float32Array;
    result[field]=new Type(data[field]);
  }
  return result;
}

export function terrainMeshData(world,x,z,level) {
  const data=buildChunkMesh(world,x,z,level);
  const tiles=new Uint16Array(data.positions.length/3*4);
  const groups={};
  const parts=data.groups.map(({start,count,texture})=>({start,count,...terrainTile(texture)}));
  for(const {count,pass} of parts)groups[pass]=(groups[pass]??0)+count;
  const indexType=data.positions.length/3<=65536?Uint16Array:Uint32Array;
  const indices={};
  const written={};
  for(const [pass,count] of Object.entries(groups)){indices[pass]=new indexType(count);written[pass]=0;}
  for(const {start,count,pass,attributes:tile} of parts) {
    for(let i=start;i<start+count;i++){
      const index=data.indices[i];
      indices[pass][written[pass]++]=index;
      tiles.set(tile,index*4);
    }
  }
  return {...packAttributes(data),tiles,indices,quads:data.quads};
}

export function liquidMeshData(world,x,z) {
  const result={};
  for(const fluid of [world.fluids,world.lava]){
    if(!fluid.hasChunk(x,z))continue;
    const {indices,...data}=buildWaterMesh(world,x,z,fluid);
    const IndexType=data.positions.length/3<=65536?Uint16Array:Uint32Array;
    result[fluid.rules.id]={...packAttributes(data),indices:new IndexType(indices)};
  }
  return result;
}

export function meshBuffers(result) {
  const buffers=[];
  function scan(node) {
    if(!node||typeof node!=='object')return;
    if(ArrayBuffer.isView(node))buffers.push(node.buffer);
    else for(const value of Object.values(node))scan(value);
  }
  scan(result);
  return buffers;
}
