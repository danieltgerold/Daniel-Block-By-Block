import { meshBuffers } from './terrain-mesh-data.js';
import { TerrainMeshWorld } from './terrain-mesh-world.js';

let replica;
let worldId;
self.onmessage=({data})=>{
  if(data.header){worldId=data.worldId;replica=new TerrainMeshWorld(data.header);return;}
  if(data.worldId!==worldId||!replica)return;
  const started=performance.now();
  replica.sync(data.regions);
  const syncMs=performance.now()-started;
  const mesh={...replica.build(data),syncMs};
  const buffers=meshBuffers(mesh);
  mesh.transferBytes=buffers.reduce((total,buffer)=>total+buffer.byteLength,0);
  self.postMessage({worldId,id:data.id,mesh},buffers);
};
