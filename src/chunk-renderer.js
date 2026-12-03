import * as THREE from 'three';
import { CHUNK_SIZE, chunkKey } from './voxel-world.js';
import { chooseLod } from './voxel-mesh.js';
import { getFaceMaterial } from './block-assets.js';
import { liquidMeshData, terrainMeshData } from './terrain-mesh-data.js';
import { TerrainMeshPool } from './terrain-mesh-pool.js';
import { BLOCK_TYPES } from './block-types.js';
import { blockOpaque } from './block-shapes.js';
import { terrainMaterial, waterMaterial } from './terrain-materials.js';

const geometryAttributes=[['position','positions',3],['normal','normals',3],['uv','uvs',2],
  ['color','colors',3],['voxelLight','lights',2],['biomeTint','tints',3]];
const disposeMesh=mesh=>{mesh.removeFromParent();mesh.geometry.dispose();};

function attributesFor(data) {
  const attributes={};
  for (const [attr,field,size] of geometryAttributes) if (data[field]) {
    attributes[attr]=new THREE.BufferAttribute(data[field],size);
  }
  return attributes;
}

function chunkMesh(attributes,indices,material,cx,cz,bounds) {
  const geometry=new THREE.BufferGeometry();
  for (const [name,attribute] of Object.entries(attributes)) geometry.setAttribute(name,attribute);
  geometry.setIndex(new THREE.BufferAttribute(indices,1));
  const half=(bounds.maxY-bounds.minY)/2;
  geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(8,bounds.minY+half,8),Math.hypot(8,8,half)+.025);
  const mesh=new THREE.Mesh(geometry,material);
  mesh.position.set(cx*CHUNK_SIZE,0,cz*CHUNK_SIZE);
  return mesh;
}

export class ChunkRenderer {
  constructor(world, scene, material, {viewDistance=160, buildsPerFrame=4, terrainMillisecondsPerFrame=5,
    waterBuildsPerFrame=2, maxUploadBytes=1024*1024, workerMeshes=typeof globalThis.Worker==='function', createWorker}={}) {
    Object.assign(this,{world,scene,viewDistance,buildsPerFrame,waterBuildsPerFrame,maxUploadBytes});
    this.workMilliseconds=terrainMillisecondsPerFrame;
    this.createWorker=createWorker;
    this.workerMeshes=workerMeshes;
    this.frame=0;this.jobSerial=0;
    this.chunks=new Map();
    this.pendingLight=new Map();
    this.candidates=new Map();
    this.visibleCandidates=[];
    this.frustum=new THREE.Frustum();
    this.projectionView=new THREE.Matrix4();
    this.lastProjectionView=new THREE.Matrix4();
    this.needsCulling=true;
    this.pendingWork=true;
    this.terrainLayers=world.layers;
    this.terrainBaseY=world.baseY;
    this.stats={visibleChunks:0,visibleQuads:0,loadedChunks:0,lods:[0,0,0],
      drawCalls:{opaque:0,cutout:0,blend:0},processingMs:0,uploadBytes:0,buildMs:0,prepareMs:0,uploadMs:0,pendingJobs:0};
    this.startPool();
    this.unsubscribe=world.subscribe(change=>this.worldChanged(change));
  }

  startPool() {
    this.pool?.dispose();
    this.pool=this.workerMeshes?new TerrainMeshPool(this.world,()=>{this.pendingWork=true;},{createWorker:this.createWorker}):null;
  }

  get backgroundMeshes() {return this.pool && !this.pool.failed;}

  affectedChunks(x,z,corners=false) {
    const cx=Math.floor(x/CHUNK_SIZE),cz=Math.floor(z/CHUNK_SIZE),dx=x-cx*CHUNK_SIZE,dz=z-cz*CHUNK_SIZE;
    const xs=[cx],zs=[cz];
    if (dx===0) xs.push(cx-1); if (dx===15) xs.push(cx+1);
    if (dz===0) zs.push(cz-1); if (dz===15) zs.push(cz+1);
    return xs.flatMap(a=>zs.filter(b=>corners || a===cx || b===cz).map(b=>[a,b]));
  }

  markWater(chunk) {
    if (!chunk) return;
    chunk.waterDirty=true;
    chunk.waterVersion++;
    this.pendingWork=true;
  }

  worldChanged({x,y,z,id,previousId,state,previousState,regions}) {
    if(regions){
      const dirty=new Map();
      for(const [key,{minY,maxY,terrain}] of regions){
        const [cx,cz]=key.split(',').map(Number);
        this.pool?.updateRegion(cx,cz);
        const candidate=this.candidates.get(key);
        if(candidate){
          candidate.exact=false;
          candidate.box.min.y=Math.min(candidate.box.min.y,minY);
          candidate.box.max.y=Math.max(candidate.box.max.y,maxY+1.5);
        }
        for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){
          const neighbor=chunkKey(cx+dx,cz+dz);
          dirty.set(neighbor,terrain||dirty.get(neighbor));
        }
      }
      for(const [key,terrain] of dirty){
        const chunk=this.chunks.get(key);
        if(chunk){if(terrain)this.markTerrain(chunk);this.markWater(chunk);}
      }
      this.needsCulling=this.pendingWork=true;
      return;
    }
    const next=BLOCK_TYPES.get(id),previous=BLOCK_TYPES.get(previousId);
    this.pool?.updateRegion(Math.floor(x/16),Math.floor(z/16));
    const opaqueChanged=blockOpaque(next?{definition:next,state:state??next.defaultState}:null)
      !==blockOpaque(previous?{definition:previous,state:previousState??previous.defaultState}:null);
    const presenceChanged=Boolean(id)!==Boolean(previousId);
    const shape=next?.collisionShape;
    const connectionChanged=shape!==previous?.collisionShape || ['stairs','trapdoor','fence.gate','snow','wall'].includes(shape)
      || shape==='fence' && next.fenceGroup!==previous?.fenceGroup;
    const liquidChanged=shape==='fluid' || previous?.collisionShape==='fluid';
    const key=chunkKey(Math.floor(x/16),Math.floor(z/16));
    const candidate=this.candidates.get(key);
    if (candidate) {
      candidate.exact=false;
      candidate.box.max.y=Math.max(candidate.box.max.y,y+1.5);
      candidate.box.min.y=Math.min(candidate.box.min.y,y);
      this.needsCulling=true;
    }
    if (!liquidChanged && (next?.solid || previous?.solid || next?.selectable || previous?.selectable)) this.invalidateBlock(x,z,false,false,
      presenceChanged || opaqueChanged || connectionChanged || Boolean(next?.solid)!==Boolean(previous?.solid)
      || id!==previousId && (next?.cullSameType || previous?.cullSameType));
    if ((next?.lightEmission??0)!==(previous?.lightEmission??0)) {
      const cx=Math.floor(x/16),cz=Math.floor(z/16);
      for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){
        const entry=this.chunks.get(chunkKey(cx+dx,cz+dz));
        if(entry){this.markTerrain(entry);if(entry.hasLiquid)this.markWater(entry);}
      }
    }
    if (!liquidChanged && !presenceChanged && !opaqueChanged) return;
    if (liquidChanged) this.markWater(this.chunks.get(key));
    for (const [cx,cz] of this.affectedChunks(x,z,true)) {
      const chunk=this.chunks.get(chunkKey(cx,cz));
      if (!chunk) continue;
      if(this.backgroundMeshes){
        if(liquidChanged||chunk.hasLiquid||chunk.job?.water)this.markWater(chunk);
        continue;
      }
      const probeX=Math.max(cx*16,Math.min(x,cx*16+15)),probeZ=Math.max(cz*16,Math.min(z,cz*16+15));
      for (let dy=-1;dy<=1;dy++) {
        if ([this.world.fluids,this.world.lava].some(fluid=>fluid.hasCell(probeX,y+dy,probeZ))) {
          this.markWater(chunk);
          break;
        }
      }
    }
  }

  invalidateBlock(x,z,priority=false,fluid=false,neighbors=true) {
    for (const [cx,cz] of neighbors?this.affectedChunks(x,z,fluid):[[Math.floor(x/16),Math.floor(z/16)]]) {
      const chunk=this.chunks.get(chunkKey(cx,cz));
      if (!chunk) continue;
      if (fluid) this.markWater(chunk);
      else {
        this.markTerrain(chunk,priority);
      }
    }
  }

  markTerrain(entry,priority=false) {
    entry.terrainDirty=true;
    entry.terrainVersion++;
    entry.urgent||=priority;
    this.pendingWork=true;
  }

  createEntry(cx,cz,level) {
    return { get quads() {return this.terrainQuads+this.waterQuads;}, get dirty() {return this.terrainDirty||this.waterDirty;},
      cx,cz,mesh:null,terrain:[],waterMesh:null,lavaMesh:null,level,visible:false,far:false,
      terrainQuads:0,waterQuads:0,terrainDirty:true,urgent:false,terrainVersion:0,waterVersion:0,
      waterDirty:this.backgroundMeshes||[this.world.fluids,this.world.lava].some(fluid=>fluid.hasChunk(cx,cz))};
  }

  rebuildTerrain(cx,cz,level,entry) {
    const started=performance.now();
    const bounds=this.world.chunkBounds(cx,cz);
    const data=terrainMeshData(this.world,cx,cz,level);
    this.stats.buildMs+=performance.now()-started;
    return this.applyTerrain(cx,cz,level,entry,data,bounds);
  }

  applyTerrain(cx,cz,level,entry,data,bounds,lightRevision=this.world.light.revision) {
    const started=performance.now();
    const attributes=attributesFor(data);
    attributes.tile=new THREE.BufferAttribute(data.tiles,4);
    const terrain=[];
    for(const [pass,indices] of Object.entries(data.indices)){
      const mesh=chunkMesh(attributes,indices,terrainMaterial(pass,entry.far&&pass!=='opaque'),cx,cz,bounds);
      mesh.userData.sourcePass=pass;
      mesh.visible=entry.visible;
      this.scene.add(mesh);
      terrain.push(mesh);
    }
    for(const old of entry.terrain)disposeMesh(old);
    Object.assign(entry,{terrain,mesh:terrain[0]??null,level,terrainQuads:data.quads,
      terrainDirty:false,urgent:false,terrainLightRevision:lightRevision});
    const bytes=Object.values(attributes).reduce((sum,attr)=>sum+attr.array.byteLength,0);
    this.stats.uploadMs+=performance.now()-started;
    return bytes+terrain.reduce((sum,mesh)=>sum+mesh.geometry.index.array.byteLength,0);
  }

  rebuildWater(cx,cz,entry) {
    const started=performance.now();
    const bounds=this.world.chunkBounds(cx,cz);
    const liquids=liquidMeshData(this.world,cx,cz);
    this.stats.buildMs+=performance.now()-started;
    return this.applyWater(cx,cz,entry,liquids,bounds);
  }

  applyWater(cx,cz,entry,liquids,bounds,lightRevision=this.world.light.revision) {
    const started=performance.now();
    let bytes=0;
    entry.waterQuads=0;
    entry.hasLiquid=Object.keys(liquids).length>0;
    for(const id of ['water','lava']){
      const data=liquids[id], key=id+'Mesh';
      const material=id==='water'?waterMaterial():getFaceMaterial(id);
      const attributes=data?attributesFor(data):null;
      const mesh=data?.indices.length?chunkMesh(attributes,data.indices,material,cx,cz,bounds):null;
      if(mesh){
        mesh.renderOrder=id==='water'?2:0;
        mesh.visible=entry.visible;
        this.scene.add(mesh);
        bytes+=data.indices.byteLength+Object.values(attributes).reduce((sum,attr)=>sum+attr.array.byteLength,0);
      }
      if(entry[key])disposeMesh(entry[key]);
      entry[key]=mesh;
      entry.waterQuads+=(data?.indices.length??0)/6;
    }
    entry.waterDirty=false;
    entry.waterLightRevision=lightRevision;
    this.stats.uploadMs+=performance.now()-started;
    return bytes;
  }

  rebuild(cx,cz,level,old) {
    const entry=old??this.chunks.get(chunkKey(cx,cz))??this.createEntry(cx,cz,level);
    if (entry.terrainDirty || entry.level!==level) this.rebuildTerrain(cx,cz,level,entry);
    if (entry.waterDirty) this.rebuildWater(cx,cz,entry);
    this.chunks.set(chunkKey(cx,cz),entry);
    return entry;
  }

  setVisible(entry,visible) {
    if (entry.visible===visible) return;
    entry.visible=visible;
    for (const mesh of entry.terrain) mesh.visible=visible;
    if (entry.waterMesh) entry.waterMesh.visible=visible;
    if (entry.lavaMesh) entry.lavaMesh.visible=visible;
  }

  updateDetail(entry,distance) {
    const far=entry.far ? distance>=92 : distance>100;
    if (entry.far!==far) {
      entry.far=far;
      for (const mesh of entry.terrain) {
        const pass=mesh.userData.sourcePass;
        if (pass!=='opaque') mesh.material=terrainMaterial(pass,far);
      }
    }
  }

  refreshCandidates(cx,cz) {
    const radius=Math.ceil(this.viewDistance/CHUNK_SIZE), reach=this.viewDistance+Math.SQRT2*CHUNK_SIZE;
    const previous=this.candidates;
    const nearby=[];
    if ([cx-radius-2,cx+radius+2,cz-radius-2,cz+radius+2].every(Number.isSafeInteger)) {
      for (let dz=-radius-1;dz<=radius+1;dz++) for (let dx=-radius-1;dx<=radius+1;dx++) {
        const distance=Math.hypot(dx,dz)*CHUNK_SIZE;
        if (distance>reach) continue;
        const x=cx+dx,z=cz+dz,id=chunkKey(x,z);
        const item=previous.get(id)??{x,z,id,exact:false,box:new THREE.Box3(
          new THREE.Vector3(x*CHUNK_SIZE,this.world.baseY,z*CHUNK_SIZE),
          new THREE.Vector3((x+1)*CHUNK_SIZE,this.world.topY,(z+1)*CHUNK_SIZE))};
        item.order=distance;
        nearby.push(item);
      }
    }
    nearby.sort((a,b)=>a.order-b.order);
    this.candidates=new Map(nearby.map(item=>[item.id,item]));
    this.world.generator?.retainNear(cx,cz,radius+2);
    for (const [id,entry] of this.chunks) if (!this.candidates.has(id)) this.release(id,entry);
    for (const item of this.visibleCandidates) if (!this.candidates.has(item.id)) item.visible=false;
    this.centerX=cx;this.centerZ=cz;
    this.previousDistance=this.viewDistance;
    this.needsCulling=true;
  }

  updateBounds(candidate) {
    const {minY,maxY}=this.world.chunkBounds(candidate.x,candidate.z);
    candidate.box.min.y=minY;
    candidate.box.max.y=maxY;
    candidate.exact=true;
  }

  updateRange(center) {
    const limit=this.viewDistance**2;
    for (const item of this.candidates.values()) {
      const dx=item.x*CHUNK_SIZE+CHUNK_SIZE/2-center.x,dz=item.z*CHUNK_SIZE+CHUNK_SIZE/2-center.z;
      item.inRange=dx*dx+dz*dz<=limit;
    }
    this.playerX=center.x;this.playerZ=center.z;
    this.needsCulling=true;
  }

  cull() {
    this.frustum.setFromProjectionMatrix(this.projectionView);
    const visible=[];
    for (const candidate of this.candidates.values()) {
      const inView=candidate.inRange && this.frustum.intersectsBox(candidate.box);
      candidate.visible=inView;
      const entry=this.chunks.get(candidate.id);
      if (entry) this.setVisible(entry,inView);
      if (inView) visible.push(candidate);
    }
    this.visibleCandidates=visible;
    this.needsCulling=false;
  }

  collectLightChanges() {
    for (const [id,revision] of this.world.light.takeDirty()) {
      if(this.chunks.has(id))this.pendingLight.set(id,revision);
    }
    for (const [id,revision] of this.pendingLight) {
      const entry=this.chunks.get(id);
      if (!entry) {this.pendingLight.delete(id);continue;}
      // Coalesce diffusion waves. Rebuilding on every intermediate light tick
      // repeatedly cancels mesh jobs and uploads buffers that immediately age.
      // Keep the old visible mesh until the surrounding light frontier settles.
      if (!this.world.light.readyAt(entry.cx*CHUNK_SIZE,entry.cz*CHUNK_SIZE)) continue;
      this.pendingLight.delete(id);
      if (entry.terrainLightRevision<revision || entry.job?.terrain) this.markTerrain(entry);
      if (entry.waterLightRevision<revision && entry.hasLiquid || entry.job?.water) this.markWater(entry);
    }
  }

  update(camera,center=camera.position,{ workScale = 1 } = {}) {
    const started=performance.now();
    this.stats.buildMs=this.stats.prepareMs=this.stats.uploadMs=0;
    this.frame++;
    this.collectLightChanges();
    if (this.terrainLayers!==this.world.layers || this.terrainBaseY!==this.world.baseY) {
      this.pendingLight.clear();
      this.terrainLayers=this.world.layers;
      this.terrainBaseY=this.world.baseY;
      this.centerX=undefined;
      this.candidates.clear();
      this.startPool();
      for(const [id,entry] of this.chunks)this.release(id,entry);
    }
    const cx=Math.floor(center.x/CHUNK_SIZE),cz=Math.floor(center.z/CHUNK_SIZE);
    if (cx!==this.centerX || cz!==this.centerZ || this.viewDistance!==this.previousDistance) {
      this.refreshCandidates(cx,cz);
      this.playerX=undefined;
    }
    if (center.x!==this.playerX || center.z!==this.playerZ) this.updateRange(center);
    camera.updateMatrixWorld();
    this.projectionView.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const cameraChanged=!this.lastProjectionView.equals(this.projectionView);
    if (cameraChanged || this.needsCulling) {
      this.cull();
      this.lastProjectionView.copy(this.projectionView);
    } else if (!this.pendingWork) {
      this.stats.processingMs=performance.now()-started; this.stats.uploadBytes=0;
      return;
    }
    if(this.backgroundMeshes){
      this.updateJobs(camera,workScale,started);
      return;
    }
    const terrain=[],urgent=[],water=[];
    for (const item of this.visibleCandidates) {
      if (!item.visible) continue;
      const entry=this.chunks.get(item.id);
      const distance=Math.hypot(camera.position.x-item.x*16-8,camera.position.z-item.z*16-8);
      const level=chooseLod(distance,entry?.level);
      item.level=level;
      if (entry) this.updateDetail(entry,distance);
      if (!entry || entry.terrainDirty || entry.level!==level || !item.exact) {
        (entry?.urgent && distance<48?urgent:terrain).push(item);
      }
      if (entry?.waterDirty) water.push(item);
    }
    const queue=urgent.concat(terrain);
    let terrainIndex=0,waterIndex=0,builds=0,liquids=0,bytes=0;
    const workStarted=performance.now();
    const terrainLimit=Math.max(1,Math.floor(this.buildsPerFrame*workScale));
    const waterLimit=Math.max(1,Math.floor(this.waterBuildsPerFrame*workScale));
    while ((!builds && !liquids || performance.now()-workStarted<this.workMilliseconds*workScale) && bytes<this.maxUploadBytes*workScale) {
      const nextTerrain=builds<terrainLimit?queue[terrainIndex]:null;
      const nextWater=liquids<waterLimit?water[waterIndex]:null;
      if (!nextTerrain && !nextWater) break;
      if (nextWater && (!nextTerrain || terrainIndex>=urgent.length && nextWater.order<=nextTerrain.order)) {
        const entry=this.chunks.get(nextWater.id);
        bytes+=this.rebuildWater(nextWater.x,nextWater.z,entry);
        waterIndex++;liquids++;
        continue;
      }
      const item=nextTerrain;
      if (!item.exact) this.updateBounds(item);
      if (!this.frustum.intersectsBox(item.box)) {
        item.visible=false;
        const old=this.chunks.get(item.id);
        if (old) this.setVisible(old,false);
        terrainIndex++;builds++;
        continue;
      }
      let entry=this.chunks.get(item.id);
      if (!entry) {
        entry=this.createEntry(item.x,item.z,item.level);
        this.setVisible(entry,true);
        this.updateDetail(entry,Math.hypot(camera.position.x-item.x*16-8,camera.position.z-item.z*16-8));
        this.chunks.set(item.id,entry);
        if (entry.waterDirty) water.push(item);
      }
      if (entry.terrainDirty || entry.level!==item.level) bytes+=this.rebuildTerrain(item.x,item.z,item.level,entry);
      terrainIndex++;builds++;
    }
    this.pendingWork=terrainIndex<queue.length || waterIndex<water.length;
    this.updateStats(started,bytes);
  }

  updateJobs(camera,scale,started) {
    const available=[];
    const aiming=camera.getWorldDirection(new THREE.Vector3());
    for(const item of this.visibleCandidates){
      if(!item.visible)continue;
      let entry=this.chunks.get(item.id);
      const dx=item.x*16+8-camera.position.x,dz=item.z*16+8-camera.position.z,distance=Math.hypot(dx,dz);
      item.level=chooseLod(distance,entry?.level);
      if(entry)this.updateDetail(entry,distance);
      if(!entry||entry.terrainDirty||entry.waterDirty||item.level!==entry.level||!item.exact)
        available.push({item,entry,priority:distance-(aiming.x*dx+aiming.z*dz)*.18-(entry?.urgent?64:0)});
    }
    let bytes=0,uploaded=0;
    const ready=this.pool.results();
    for(const slot of ready){
      if(uploaded&&(bytes+(slot.result.transferBytes??0)>this.maxUploadBytes*scale
        ||performance.now()-started>this.workMilliseconds*scale))break;
      const {job,bounds,solid,liquid,buildMs,preparedMs,syncMs}=this.pool.consume(slot);
      const {entry,item}=job;
      entry.job=null;
      if(this.chunks.get(item.id)!==entry||!item.visible)continue;
      const terrainValid=entry.terrainVersion===job.terrainVersion&&item.level===job.level;
      const waterValid=entry.waterVersion===job.waterVersion;
      if(terrainValid&&waterValid){
        item.box.min.y=bounds.minY;
        item.box.max.y=bounds.maxY;
        item.exact=true;
        item.visible=this.frustum.intersectsBox(item.box);
        this.setVisible(entry,item.visible);
        if(!item.visible)continue;
      }
      if(terrainValid&&solid)bytes+=this.applyTerrain(item.x,item.z,job.level,entry,solid,bounds,job.lightRevision);
      if(waterValid&&liquid)bytes+=this.applyWater(item.x,item.z,entry,liquid,bounds,job.lightRevision);
      this.stats.buildMs+=buildMs;
      this.stats.prepareMs+=preparedMs+syncMs;
      uploaded++;
    }
    if(this.pool.free){
      available.sort((a,b)=>a.priority-b.priority);
      for(const {item,entry:existing} of available){
        if(!this.pool.free)break;
        if(existing?.job)continue;
        if(item.exact&& !this.frustum.intersectsBox(item.box))continue;
        const entry=existing??this.createEntry(item.x,item.z,item.level);
        const terrain=entry.terrainDirty||entry.level!==item.level, water=Boolean(entry.waterDirty);
        if(!terrain&&!water&&item.exact)continue;
        if(!existing){
          this.chunks.set(item.id,entry);
          this.setVisible(entry,true);
          this.updateDetail(entry,item.order);
        }
        entry.job={id:++this.jobSerial,item,entry,x:item.x,z:item.z,level:item.level,terrain,water,
          terrainVersion:entry.terrainVersion,waterVersion:entry.waterVersion,lightRevision:this.world.light.revision};
        this.pool.start(entry.job);
      }
    }
    this.stats.pendingJobs=this.pool.pending;
    this.pendingWork=this.pool.results().length>0;
    this.updateStats(started,bytes);
  }

  updateStats(started,bytes) {
    const draws={opaque:0,cutout:0,blend:0},lods=[0,0,0];
    let visibleChunks=0,visibleQuads=0;
    for (const item of this.visibleCandidates) {
      const entry=this.chunks.get(item.id);
      if (!item.visible || !entry) continue;
      visibleChunks++;
      visibleQuads+=entry.terrainQuads+entry.waterQuads;
      lods[entry.level===1?0:entry.level===2?1:2]++;
      for (const mesh of entry.terrain) draws[mesh.material.userData.terrainPass]++;
      if (entry.waterMesh) draws[entry.waterMesh.material.transparent?'blend':'opaque']++;
      if (entry.lavaMesh) draws.opaque++;
    }
    Object.assign(this.stats,{visibleChunks,visibleQuads,loadedChunks:this.chunks.size,lods,
      drawCalls:draws,processingMs:performance.now()-started,uploadBytes:bytes});
  }

  release(id,entry) {
    this.pendingLight.delete(id);
    for (const mesh of entry.terrain) disposeMesh(mesh);
    if (entry.waterMesh) disposeMesh(entry.waterMesh);
    if (entry.lavaMesh) disposeMesh(entry.lavaMesh);
    this.chunks.delete(id);
  }

  dispose() {
    this.unsubscribe();
    this.pool?.dispose();
    for (const [id,entry] of this.chunks) this.release(id,entry);
    this.candidates.clear();
    this.visibleCandidates.length=0;
  }
}

