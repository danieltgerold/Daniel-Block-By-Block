import { seedHash } from './generated-terrain.js';

const sameFootprint = (at,x,z,r) => Math.abs(at.x-x)<=r && Math.abs(at.z-z)<=r;
// Sample all columns so the courts have a level, dry foundation.
function site(world,x,z,r) {
  let y=world.topY;
  if(world.generator) {
    y=64;
    for(let dx=-r;dx<=r;dx++)for(let dz=-r;dz<=r;dz++)y=Math.max(y,world.generator.heightAt(x+dx,z+dz)+1);
  }
  return {x,y,z};
}
export function templeSites(world) {
  const hash=seedHash(world.seed??'templecraft'), turn=hash%4;
  const rotate=([x,z])=>[[x,z],[-z,x],[-x,-z],[z,-x]][turn];
  const result={};
  for(const [id,offset,r] of [['jenny',[64,32],9],['ruin',[112,64],4],['verity',[-96,-64],12]]) {
    const [baseX,baseZ]=rotate(offset);
    let found;
    for(let attempt=0;attempt<128;attempt++) {
      const x=baseX+attempt*48,z=baseZ;
      if([...world.edits()].some(at=>sameFootprint(at,x,z,r+24))
        ||Object.values(result).some(at=>sameFootprint(at,x,z,r+24)))continue;
      found=site(world,x,z,r);break;
    }
    if(!found)throw new Error('No untouched site is available for the temples.');
    result[id]=found;
  }
  return result;
}

export function buildSanctuary(world,at,{radius=8,height=6,third=false,ruin=false}={}) {
  const {x,y,z}=at, stone=third?'polished.diorite':'diorite';
  const put=(dx,dy,dz,id)=>world.setBlock(x+dx,y+dy,z+dz,id);
  world.batchEdits(()=>{
    for(let dx=-radius;dx<=radius;dx++)for(let dz=-radius;dz<=radius;dz++) {
      // Clear only the chosen footprint; ordinary terrain outside is untouched.
      for(let dy=0;dy<=height+2;dy++)if(world.blockIdAt(x+dx,y+dy,z+dz))put(dx,dy,dz,null);
      if(!third&&world.generator)for(let dy=world.generator.heightAt(x+dx,z+dz)-y;dy<-2;dy++)put(dx,dy,dz,stone);
      put(dx,-2,dz,third?'bedrock':stone);
      put(dx,-1,dz,Math.abs(dx)===radius||Math.abs(dz)===radius?'gold.block':stone);
      if((Math.abs(dx)===radius||dz===-radius) && !(dz===radius&&Math.abs(dx)<=2)) {
        for(let dy=0;dy<(ruin?1:2);dy++)put(dx,dy,dz,stone);
      }
    }
    for(const dx of [-radius+2,radius-2])for(let dz=-radius+2;dz<=radius-2;dz+=4) {
      for(let dy=0;dy<(ruin?2:height);dy++)put(dx,dy,dz,stone);
      put(dx,ruin?2:height,dz,'gold.block');
      if(!ruin)for(let oz=-1;oz<=1;oz++)put(dx,height+1,dz+oz,stone);
    }
    if(!ruin) {
      // A roofed inner sanctuary with a blue veil and a lit altar.
      for(let dx=-3;dx<=3;dx++)for(let dz=-radius+1;dz<=-radius+5;dz++)put(dx,height,dz,third?'gold.block':'pine.planks');
      for(const dx of [-3,3])for(let dy=0;dy<height;dy++)put(dx,dy,-radius+5,third?'blue.wool':'purple.wool');
    }
    put(0,0,-radius+3,'gold.block');
    put(0,1,-radius+3,'temple.altar');
    // A broad processional stair makes a raised sanctuary reachable on foot.
    if(!third&&world.generator)for(let step=0;step<24;step++) {
      const dz=radius+1+step,dy=-1-step;
      if(y+dy<=world.generator.heightAt(x,z+dz))break;
      for(let dx=-2;dx<=2;dx++) {
        put(dx,dy,dz,stone);
        for(let clear=1;clear<=3;clear++)put(dx,dy+clear,dz,null);
      }
    }
  });
  return {x,y:y+1,z:z-radius+3};
}

export function buildThirdTemple(world) {
  const center={x:0,y:33,z:0};
  const altar=buildSanctuary(world,center,{radius:24,height:14,third:true});
  // Gates and a gold processional aisle lead from outer court to sanctuary.
  world.batchEdits(()=>{
    for(let z=-18;z<=22;z++)for(const x of [-2,2])world.setBlock(x,32,z,'gold.block');
    for(const x of [-5,5])for(let y=33;y<=48;y++)world.setBlock(x,y,10,'polished.diorite');
    for(let x=-5;x<=5;x++)world.setBlock(x,49,10,'gold.block');
    world.setBlock(0,33,22,'temple.altar');
    world.setBlock(3,33,20,'oak.sign',{facing:'south',mount:'floor',front:['THE THIRD TEMPLE','RESTORE · JUDGE · ENTER','THE ORACLE AWAITS','Outer altar: return home']});
  });
  return {terry:{...center,z:-12},crown:altar,return:{x:0,y:33,z:22}};
}
