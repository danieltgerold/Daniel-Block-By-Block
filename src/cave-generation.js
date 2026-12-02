// Deterministic cave anchors own their routes and pools, even when a
// neighboring chunk is the first to request a piece of either feature.
const CELL=64, CHUNK=16;
const DIRECTIONS=[[1,0],[0,1],[-1,0],[0,-1],[1,1],[-1,1],[-1,-1],[1,-1]];
const SIDES=DIRECTIONS.slice(0,4);
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const ROCK=new Set(['stone','gravel','snow.block']);
const poolBounds=({x,z,r})=>[x-r-1,z-r-1,x+r+1,z+r+1];

const inside=(dx,dz,r)=>dx*dx+dz*dz<=r*r;
const rim=(dx,dz,r)=>!inside(dx,dz,r) && SIDES.some(([x,z])=>inside(dx+x,dz+z,r));

export class CaveGeneration {
  constructor(site,randomFor,spawn,top,version=2) {
    Object.assign(this,{site,randomFor,spawn,top,version});
    this.regions=new Map();
  }

  anchor(ax,az) {
    const id=ax+','+az;
    if (this.regions.has(id)) return this.regions.get(id);
    const {site,randomFor,spawn}=this;
    const random=randomFor(ax,az,0x6dd29119);
    const x=ax*CELL+20+random(24), z=az*CELL+20+random(24);
    const chamber=site(x,z), poolRoll=random(10);
    const y=poolRoll<3 ? 9+random(6) : clamp(chamber.surface-15,22,44)-random(12);
    const enabled=random(5)!==0;
    const paths=[],pools=[];
    let mouth=null;
    if (enabled) {
      const chamberRadius=4+random(4);
      paths.push({points:[[x,y,z,chamberRadius,3+random(3)]],surface:false});
      if (poolRoll<3 || poolRoll===3 || poolRoll===4) {
        const fluid=poolRoll<3?'lava':'water';
        pools.push({x,z,r:2+random(2),level:y-1,depth:1+random(2),fluid,surface:false});
      }
      for (let branch=0;branch<2;branch++) {
        const [dx,dz]=DIRECTIONS[random(DIRECTIONS.length)];
        const points=[[x,y,z,1.8,1.65]];
        for (let i=1;i<=4;i++) {
          const length=i*8, bend=random(11)-5;
          points.push([x+dx*length-dz*bend,clamp(y+random(13)-5,4,chamber.surface-9),
            z+dz*length+dx*bend,1.35+random(5)*.25,1.55+random(4)*.2]);
        }
        paths.push({points,surface:false});
      }
      if (random(4)!==0) {
        const [dx,dz]=DIRECTIONS[random(4)], bend=random(11)-5;
        const mx=x+dx*38-dz*bend,mz=z+dz*38+dx*bend;
        const ground=site(mx,mz);
        const dry=!ground.water && SIDES.every(([sx,sz])=>!site(mx+sx*3,mz+sz*3).water);
        if (dry && Math.max(Math.abs(mx-spawn.x),Math.abs(mz-spawn.z))>24) {
          const shaft=random(7)===0;
          const start=ground.surface+1;
          const midY=Math.max(y+3,start-12);
          const points=shaft
            ? [[mx,start,mz,1.9,1.8],[mx,y+2,mz,1.8,1.75],[x,y,z,1.6,1.7]]
            : [[mx,start,mz,1.7,1.9],
               [mx-dx*9,midY,mz-dz*9,1.9,1.9],
               [x+dx*13+dz*bend,y+4,z+dz*13-dx*bend,2.1,2.0],[x,y,z,1.8,1.7]];
          paths.push({points,surface:true});
          mouth={x:mx,y:start,z:mz,dx,dz,shaft};
        }
      }
    }
    const mouths=mouth ? [mouth] : [];
    if (this.version>=2) this.expandNetwork(ax,az,x,y,z,chamber,paths,mouths);
    // Surface pools have an independent roll, so cave density cannot change
    // their placement. The rim is checked in world coordinates.
    const pitRandom=randomFor(ax,az,0x58328aa9);
    const px=ax*CELL+20+pitRandom(24),pz=az*CELL+20+pitRandom(24);
    if (pitRandom(12)===0 && Math.max(Math.abs(px-spawn.x),Math.abs(pz-spawn.z))>144) {
      const pool=this.surfacePool(px,pz,2+pitRandom(4),1+pitRandom(3));
      if (pool) pools.push(pool);
    }
    const at={paths,pools,mouth:mouths[0]??null,mouths};
    this.regions.set(id,at);
    if (this.regions.size>256) this.regions.delete(this.regions.keys().next().value);
    return at;
  }

  expandNetwork(ax,az,x,y,z,chamber,paths,mouths) {
    if (!paths.length && chamber.water) return;
    const random=this.randomFor(ax,az,0x19bc013d);
    if (!paths.length) paths.push({points:[[x,y,z,4.5,3]],surface:false});
    const [bx,bz]=DIRECTIONS[random(DIRECTIONS.length)];
    const branch=[[x,y,z,1.8,1.7]];
    for (let i=1;i<=5;i++) {
      const length=i*7,bend=random(13)-6;
      branch.push([x+bx*length-bz*bend,clamp(y+random(15)-5,4,chamber.surface-8),
        z+bz*length+bx*bend,1.6+random(4)*.25,1.75]);
    }
    paths.push({points:branch,surface:false});

    const {spawn,site}=this;
    const nearSpawn=(x-spawn.x)**2+(z-spawn.z)**2<=96**2;
    if (mouths.some(at=>!at.shaft) && !nearSpawn && random(3)!==0) return;
    const first=random(4);
    let best=null;
    for (let i=0;i<12;i++) {
      const [dx,dz]=SIDES[(first+i)%4], length=28+random(14), bend=random(15)-7;
      const mx=x+dx*length-dz*bend, mz=z+dz*length+dx*bend;
      const ground=site(mx,mz);
      if (ground.water || ground.surface-y>66
        || Math.max(Math.abs(mx-spawn.x),Math.abs(mz-spawn.z))<=24
        || mouths.some(at=>(at.x-mx)**2+(at.z-mz)**2<18**2)
        || SIDES.some(([sx,sz])=>site(mx+sx*3,mz+sz*3).water)) continue;
      const outside=site(mx+dx*4,mz+dz*4), inside=site(mx-dx*4,mz-dz*4);
      if (outside.water || inside.water || Math.abs(ground.surface-outside.surface)>5) continue;
      const inRange=(mx-spawn.x)**2+(mz-spawn.z)**2<=96**2;
      const score=3*clamp(inside.surface-outside.surface,-5,7)
        -2*Math.max(0,Math.abs(ground.surface-outside.surface)-1)+(nearSpawn && inRange ? 8 : 0);
      if (!best || score>best.score) best={x:mx,z:mz,dx,dz,start:outside.surface+1,score};
    }
    if (!best) return;

    const {x:mx,z:mz,dx,dz,start}=best;
    const exitY=y+1.25;
    const shaft=mouths.some(at=>!at.shaft) && !nearSpawn && random(7)===0;
    const points=shaft
      ? [[mx,start,mz,1.9,1.8],[mx,exitY,mz,1.8,1.75],[x,exitY,z,1.8,1.8]]
      : [[mx+dx*4,start,mz+dz*4,1.75,1.85],[mx,start-.75,mz,2.15,2.05]];
    if (!shaft) {
      // Descend along the hillside, using switchbacks for deeper chambers.
      const waypoints=[
        [mx-dx*8,mz-dz*8],
        [x+dx*11-dz*12,z+dz*11+dx*12],
        [x-dx*13-dz*12,z-dz*13+dx*12],
        [x-dx*13+dz*11,z-dz*13-dx*11],
        [x+dx*10+dz*11,z+dz*10-dx*11],
      ];
      const distance=(a,b,c,d)=>Math.sqrt((a-c)**2+(b-d)**2);
      for (const [px,pz] of waypoints) {
        const [lx,ly,lz]=points.at(-1);
        if (ly-exitY<=distance(lx,lz,x,z)*.65) break;
        const py=Math.max(exitY,ly-distance(lx,lz,px,pz)*.65);
        points.push([px,py,pz,1.85,1.95]);
      }
      points.push([x,exitY,z,1.85,1.95]);
    }
    paths.push({points,surface:true});
    mouths.push({x:mx,y:start,z:mz,dx,dz,shaft,new:true});
  }

  surfacePool(x,z,r,depth) {
    const center=this.site(x,z);
    if (!ROCK.has(center.material) || center.water) return null;
    let rimY=Infinity, high=-Infinity, low=Infinity;
    for (let dz=-r-1;dz<=r+1;dz++) for (let dx=-r-1;dx<=r+1;dx++) {
      const interior=inside(dx,dz,r);
      if (!interior && !rim(dx,dz,r)) continue;
      const at=this.site(x+dx,z+dz);
      if (at.water || at.biome>=16) return null;
      if (interior) {high=Math.max(high,at.surface);low=Math.min(low,at.surface);}
      else rimY=Math.min(rimY,at.surface);
    }
    const level=Math.min(center.surface-1,rimY);
    if (level<4 || high-level>3 || low<level-depth) return null;
    return {x,z,r,level,depth,fluid:'lava',surface:true};
  }

  *nearAnchors(minX,minZ,maxX,maxZ) {
    // Chamber and route extents are bounded, including the surface ramp.
    for (let az=Math.floor((minZ-48)/CELL);az<=Math.floor((maxZ+48)/CELL);az++) {
      for (let ax=Math.floor((minX-48)/CELL);ax<=Math.floor((maxX+48)/CELL);ax++) yield this.anchor(ax,az);
    }
  }

  bake(chunk) {
    const ox=chunk.cx*CHUNK,oz=chunk.cz*CHUNK,top=this.top;
    const words=Math.ceil(top/32), columns=new Map(), pools=new Map();
    const minAt=new Uint8Array(top);
    const write=(i,y,carve)=>{
      if (y<1 || y>=top) return;
      let bits=columns.get(i);
      if (!carve) {if (bits) bits[y>>5]&=~(1<<(y&31));return;}
      if (!bits) {bits=new Uint32Array(words);columns.set(i,bits);}
      bits[y>>5]|=1<<(y&31);
      minAt[y]=1;
    };
    const stamp=(x,y,z,r,h,surface)=>{
      const x0=Math.max(0,Math.floor(x-r-ox)), x1=Math.min(15,Math.floor(x+r-ox));
      const z0=Math.max(0,Math.floor(z-r-oz)), z1=Math.min(15,Math.floor(z+r-oz));
      for (let dz=z0;dz<=z1;dz++) for (let dx=x0;dx<=x1;dx++) {
        const horizontal=((ox+dx+.5-x)**2+(oz+dz+.5-z)**2)/r**2;
        if (horizontal>=1) continue;
        const i=dx+dz*CHUNK, terrain=chunk.heights[i];
        const roof=chunk.water[i] ? terrain-6 : surface ? terrain : terrain-4;
        const height=h*Math.sqrt(1-horizontal);
        const first=Math.ceil(y-height-.5), last=Math.min(roof,Math.floor(y+height-.5));
        for (let vy=first;vy<=last;vy++) write(i,vy,true);
      }
    };
    const pending=[];
    for (const {paths,pools:at} of this.nearAnchors(ox,oz,ox+15,oz+15)) {
      for (const path of paths) {
        const {points,surface}=path;
        if (points.length===1) {stamp(...points[0],surface);continue;}
        for (let i=1;i<points.length;i++) {
          const a=points[i-1],b=points[i], radius=Math.max(a[3],b[3]);
          if (Math.max(a[0],b[0])+radius<ox || Math.min(a[0],b[0])-radius>=ox+CHUNK
            || Math.max(a[2],b[2])+radius<oz || Math.min(a[2],b[2])-radius>=oz+CHUNK) continue;
          const steps=Math.ceil(Math.max(Math.abs(b[0]-a[0]),Math.abs(b[1]-a[1]),Math.abs(b[2]-a[2])));
          for (let step=0;step<=steps;step++) {
            const t=steps?step/steps:0;
            stamp(...a.map((v,j)=>v+(b[j]-v)*t),surface);
          }
        }
      }
      for (const pool of at) {
        const [x0,z0,x1,z1]=poolBounds(pool);
        if (x1>=ox && z1>=oz && x0<ox+CHUNK && z0<oz+CHUNK) pending.push(pool);
      }
    }

    // Stamp liquids after all tunnels. Restoring the single-block floor and
    // cardinal rim makes every source contained, even where two routes meet.
    for (const {x,z,r,level,depth,fluid,surface} of pending) {
      const base=level-depth;
      for (let dz=Math.max(-r-1,oz-z);dz<=Math.min(r+1,oz+15-z);dz++) {
        for (let dx=Math.max(-r-1,ox-x);dx<=Math.min(r+1,ox+15-x);dx++) {
          const i=x+dx-ox+(z+dz-oz)*CHUNK;
          if (inside(dx,dz,r)) {
            write(i,base,false);
            const ceiling=surface?chunk.heights[i]:level+2;
            for (let y=base+1;y<=ceiling;y++) write(i,y,true);
            if (!pools.has(i)) pools.set(i,[]);
            pools.get(i).push([base+1,level+1,fluid]);
          } else if (rim(dx,dz,r)) {
            for (let y=base;y<=level;y++) write(i,y,false);
          }
        }
      }
    }
    return {columns,pools,levels:minAt,lowest:minAt.indexOf(1)};
  }
}

export const carvedCell=(bits,y)=>Boolean(bits && y>=1 && (bits[y>>5] & (1<<(y&31))));

