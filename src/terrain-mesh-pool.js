import { chunkKey } from './voxel-world.js';
import { meshWorldHeader, chunkMeshEdits } from './terrain-mesh-world.js';

let nextWorldId=0;
const halo=2;

export class TerrainMeshPool {
  constructor(world,onComplete,{count=Math.min(2,Math.max(1,(globalThis.navigator?.hardwareConcurrency??2)-1)),
    createWorker=()=>new Worker(new URL('./terrain-mesh-worker.js',import.meta.url),{type:'module'})}={}) {
    this.world=world;
    this.worldId=++nextWorldId;
    this.onComplete=onComplete;
    this.slots=[];
    const header=meshWorldHeader(world);
    try {
      for(let i=0;i<count;i++){
        const worker=createWorker();
        const slot={worker,known:new Map(),revision:0};
        this.slots.push(slot);
        worker.onmessage=({data})=>{
          if(this.failed||data.worldId!==this.worldId||slot.job?.id!==data.id)return;
          slot.result={job:slot.job,...data.mesh};
          this.onComplete();
        };
        worker.onerror=()=>this.fail();
        worker.onmessageerror=()=>this.fail();
        worker.postMessage({worldId:this.worldId,header});
      }
    } catch {this.fail();}
  }

  revisions=new Map();
  serial=0;
  get pending() {return this.slots.filter(slot=>slot.job).length;}
  get free() {return this.slots.some(slot=>!slot.job);}

  updateRegion(x,z) {
    const key=chunkKey(x,z);
    this.revisions.set(key,++this.serial);
    // An evicted version invalidates a worker's existing token. Only regions
    // close to an in-flight or recent job remain in each replica.
    if(this.revisions.size>2048){
      const oldest=this.revisions.keys().next().value;
      this.revisions.delete(oldest);
      for(const slot of this.slots)if(slot.known.has(oldest))slot.known.get(oldest)[2]=-1;
    }
  }

  start(job) {
    const slot=this.slots.find(candidate=>!candidate.job);
    if(!slot)return false;
    const regions=[];
    for(const [key,[x,z]] of slot.known)if(Math.max(Math.abs(x-job.x),Math.abs(z-job.z))>halo){
      if(this.world.chunkEdits.has(key)||slot.known.get(key)[3])regions.push([x,z,[]]);
      slot.known.delete(key);
    }
    for(let dz=-halo;dz<=halo;dz++)for(let dx=-halo;dx<=halo;dx++){
      const x=job.x+dx,z=job.z+dz,key=chunkKey(x,z);
      const revision=this.revisions.get(key)??0,known=slot.known.get(key);
      const exists=this.world.chunkEdits.has(key);
      if(known?.[2]!==revision&& (exists||known?.[3]))regions.push([x,z,chunkMeshEdits(this.world,x,z)]);
      slot.known.set(key,[x,z,revision,exists]);
    }
    slot.job=job;
    slot.worker.postMessage({worldId:this.worldId,id:job.id,x:job.x,z:job.z,level:job.level,
      terrain:job.terrain,water:job.water,regions});
    return true;
  }

  results() {return this.slots.filter(slot=>slot.result);}
  consume(slot) {
    const result=slot.result;
    slot.job=slot.result=null;
    return result;
  }
  fail() {
    this.failed=true;
    this.dispose();
    this.onComplete();
  }
  dispose() {
    for(const slot of this.slots)slot.worker.terminate();
    this.slots.length=0;
  }
}
