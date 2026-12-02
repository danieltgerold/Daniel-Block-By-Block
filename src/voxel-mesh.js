import { CHUNK_SIZE } from './voxel-world.js';

import { blockShade } from './block-appearance.js';
import { BLOCK_TYPES, blockFaceVisible, blockFaceTexture } from './block-types.js';
import { faceUv, shapeQuads } from './shape-mesh.js';
import { DIRECTIONS } from './block-shapes.js';
const BANK_NEIGHBORS = [[0,0],[1,0],[-1,0],[0,1],[0,-1]];
import { tintTexture } from './biome-terrain.js';
// Keep one real block at every chunk edge, including the padded neighbor.
// This makes every detail level meet on the same voxel boundary.
function horizontalEdges(level) {
  if (level===1) return Array.from({length:CHUNK_SIZE+1},(_,i)=>i);
  const edges=[0,1];
  while (edges.at(-1)<CHUNK_SIZE-1) edges.push(Math.min(CHUNK_SIZE-1,edges.at(-1)+level));
  return [...edges,CHUNK_SIZE];
}

function faceLight(origin, span, axis, sign, readLight) {
  const [x,y,z]=origin;
  let sky=0, block=0, count=0;
  const sample=(px,py,pz)=>{
    const light=readLight(px,py,pz);
    if (!light) return;
    sky+=light[0]; block+=light[1]; count++;
  };
  // Use the real face plane. Corners and the midpoint sample the region
  // represented by this face, with no samples from the next coarse cell's far side.
  if (axis===0) {
    const nx=sign>0?x+span[0]:x-1;
    sample(nx,y,z);
    if (span[2]>1) sample(nx,y,z+span[2]-1);
    if (span[2]>2) sample(nx,y,z+(span[2]>>1));
  } else if (axis===2) {
    const nz=sign>0?z+span[2]:z-1;
    sample(x,y,nz);
    if (span[0]>1) sample(x+span[0]-1,y,nz);
    if (span[0]>2) sample(x+(span[0]>>1),y,nz);
  } else {
    const ny=y+sign;
    sample(x,ny,z);
    if (span[0]>1) sample(x+span[0]-1,ny,z);
    if (span[2]>1) {
      sample(x,ny,z+span[2]-1);
      if (span[0]>1) sample(x+span[0]-1,ny,z+span[2]-1);
    }
    if (Math.max(span[0],span[2])>2) sample(x+(span[0]>>1),ny,z+(span[2]>>1));
  }
  if (!count) {
    const nx=axis===0?(sign>0?x+span[0]:x-1):x;
    const ny=axis===1?y+sign:y;
    const nz=axis===2?(sign>0?z+span[2]:z-1):z;
    // No fast sample was exposed. Review the complete boundary (at most 4x4).
    for (let dz=0;dz<(axis===2?1:span[2]);dz++) for (let dx=0;dx<(axis===0?1:span[0]);dx++) {
      sample(nx+dx,ny,nz+dz);
    }
  }
  return count ? [Math.round(sky/count),Math.round(block/count)] : [0,0];
}

function appendCubeBand(world,cx,cz,level,{minY,maxY},mesh) {
  const horizontal=horizontalEdges(level), dimensions=[CHUNK_SIZE,maxY-minY,CHUNK_SIZE];
  const [ox,oz]=[cx*CHUNK_SIZE,cz*CHUNK_SIZE], padded=dimensions.map(n=>n+2);
  const steps=[1,padded[0],padded[0]*padded[1]], occupancy=new Uint16Array(steps[2]*padded[2]);
  const indexOf=(x,y,z)=>x+1+steps[1]*(y+1)+steps[2]*(z+1);
  const types=[null], typeIndices=new Map();
  const realOpaque=new Uint8Array(occupancy.length);
  const exactColumns=new Uint8Array(CHUNK_SIZE*CHUNK_SIZE);
  const real=level>1?new Uint16Array(occupancy.length):occupancy;
  const markExact=(x,z)=>{
    if (x>=0 && x<CHUNK_SIZE && z>=0 && z<CHUNK_SIZE) exactColumns[x+z*CHUNK_SIZE]=1;
  };
  const sample=(x,y,z)=>{
    const id=world.blockIdAt(ox+x,minY+y,oz+z), definition=BLOCK_TYPES.get(id);
    if (!definition) return 0;
    if (definition.collisionShape!=='cube') {
      if (level>1 && definition.collisionShape==='fluid') {
        for (const [dx,dz] of BANK_NEIGHBORS) markExact(x+dx,z+dz);
      }
      if (definition.collisionShape==='slab' && world.blockStateAt(ox+x,minY+y,oz+z).type==='double') realOpaque[indexOf(x,y,z)]=2;
      return 0;
    }
    if (definition.opaque) realOpaque[indexOf(x,y,z)]=1;
    const log=definition.tags.includes('wood.logs');
    const directional=id==='furnace' || log;
    const state=directional?world.blockStateAt(ox+x,minY+y,oz+z):definition.defaultState;
    const key=directional?id+':'+(state.axis??'y')+':'+(state.facing??'')+':'+Boolean(state.lit):id;
    if (!typeIndices.has(key)) {
      typeIndices.set(key,types.length);
      types.push({id,state,definition,log,leaf:definition.tags.includes('leaves'),textures:Array.from({length:6},(_,face)=>blockFaceTexture(id,face>>1,face%2?1:-1,state))});
    }
    return typeIndices.get(key);
  };
  const counts=[], touched=[], owners=[];
  for (let i=0;i<horizontal.length-1;i++) {
    const x=horizontal[i], width=horizontal[i+1]-x;
    for (let p=x;p<x+width;p++) owners[p]={x,width};
  }
  const edge=(x,z)=>x<=0 || x>=CHUNK_SIZE-1 || z<=0 || z>=CHUNK_SIZE-1;
  for (let y=-1;y<=dimensions[1];y++) {
    for (let z=-1;z<=CHUNK_SIZE;z++) for (let x=-1;x<=CHUNK_SIZE;x++) {
      if (level===1 || edge(x,z)) occupancy[indexOf(x,y,z)]=sample(x,y,z);
    }
    if (level===1) continue;
    for (let j=1;j<horizontal.length-2;j++) for (let i=1;i<horizontal.length-2;i++) {
      const x=horizontal[i],z=horizontal[j],width=horizontal[i+1]-x,depth=horizontal[j+1]-z;
      let total=0,winner=0;
      for (let dz=0;dz<depth;dz++) for (let dx=0;dx<width;dx++) {
        const vx=x+dx,vz=z+dz;
        const id=real[indexOf(vx,y,vz)]=sample(vx,y,vz);
        if (!id) {
          if (world.generator?.isCarved(ox+vx,minY+y,oz+vz)) exactColumns[vx+vz*CHUNK_SIZE]=1;
          continue;
        }
        if (types[id].log || types[id].leaf) {
          exactColumns[vx+vz*CHUNK_SIZE]=1;
          continue;
        }
        total++;
        if (!counts[id]) touched.push(id);
        counts[id]=(counts[id]??0)+1;
      }
      for (const id of touched) if (!winner || counts[id]>counts[winner]) winner=id;
      for (const id of touched) counts[id]=0;
      touched.length=0;
      if (total*2>=width*depth) for (let dz=0;dz<depth;dz++) {
        const first=indexOf(x,y,z+dz);
        occupancy.fill(winner,first,first+width);
      }
    }
  }

  // Preserve trees, cave mouths and the real banks beside liquids at every detail.
  for (let column=0;column<exactColumns.length;column++) if (exactColumns[column]) {
    const x=column%CHUNK_SIZE,z=column/CHUNK_SIZE|0;
    for (let y=-1;y<=dimensions[1];y++) {
      const index=indexOf(x,y,z);
      occupancy[index]=real[index];
    }
  }

  const caps=new Set();
  for (const snow of mesh.snow) {
    const x=snow.x-ox,z=snow.z-oz,expected=snow.y-minY-1;
    if (expected<0 || expected>=dimensions[1]) continue;
    if (!snow.generated || level===1 || edge(x,z) || exactColumns[x+z*CHUNK_SIZE]) {
      caps.add(indexOf(x,expected+1,z));
      if (snow.generated) mesh.renderSnow.push(snow);
      continue;
    }
    const canopy=world.blockAt(snow.x,snow.y-1,snow.z)?.definition.tags.includes('leaves');
    let best=-1,bestDistance=Infinity;
    for (let y=0;y<dimensions[1];y++) {
      const index=indexOf(x,y,z), support=types[occupancy[index]];
      if (!support || occupancy[index+steps[1]] || support.leaf!==canopy) continue;
      if (!canopy && (!support.definition.opaque || support.log)) continue;
      const distance=Math.abs(y-expected);
      if (distance<bestDistance) {best=y;bestDistance=distance;}
    }
    if (best<0) continue;
    const y=minY+best+1;
    caps.add(indexOf(x,best+1,z));
    mesh.renderSnow.push({...snow,y,sourceY:snow.y});
  }

  const {positions,normals,uvs,colors,lights,tints,materialIndices}=mesh;
  const neutral=[1,1,1], darkness=[0,0], faceEntries=new Map(), faceLights=new Map();
  const sampled=new Array(occupancy.length), tintKeys=new Map();
  function exteriorLight(x,y,z) {
    const index=indexOf(x-ox,y-minY,z-oz);
    if (realOpaque[index]) return null;
    return sampled[index]??=world.light.meshLevels(x,y,z);
  }
  let quads=0;
  for (let axis=0;axis<3;axis++) {
    const u=(axis+1)%3,v=(axis+2)%3,width=dimensions[u],height=dimensions[v];
    const mask=new Array(width*height);
    for (const sign of [-1,1]) {
      const shade=blockShade(axis,sign), normal=[0,0,0]; normal[axis]=sign;
      const order=sign>0?[0,1,2,0,2,3]:[0,2,1,0,3,2];
      for (let slice=0;slice<dimensions[axis];slice++) {
        mask.fill(null);
        const cell=[0,0,0];cell[axis]=slice;
        for (let j=0;j<height;j++) {
          cell[v]=j;cell[u]=0;
          const line=indexOf(...cell);
          for (let i=0;i<width;i++) {
            const index=line+i*steps[u], current=occupancy[index], adjacent=occupancy[index+sign*steps[axis]];
            if (!current || current===adjacent || realOpaque[index+sign*steps[axis]]===2) continue;
            const block=types[current];
            if (!blockFaceVisible(block.id,types[adjacent]?.id)) continue;
            cell[u]=i;
            const [x,y,z]=cell;
            const snowy=axis!==1 && caps.has(index+steps[1]);
            const texture=snowy && block.id==='grass.block'?'grass.snowy.side'
              : snowy && block.id==='podzol'?'podzol.snowy.side':block.textures[axis*2+Number(sign>0)];
            let light;
            if (level===1 || edge(x,z) || exactColumns[x+z*CHUNK_SIZE]) {
              light=exteriorLight(ox+x+(axis===0?sign:0),minY+y+(axis===1?sign:0),oz+z+(axis===2?sign:0))??darkness;
            } else {
              const sx=axis===0?{x,width:1}:owners[x],sz=axis===2?{x:z,width:1}:owners[z];
              const lightKey=indexOf(sx.x,y,sz.x)*6+axis*2+Number(sign>0);
              light=faceLights.get(lightKey);
              if (!light) {
                light=faceLight([ox+sx.x,minY+y,oz+sz.x],[sx.width,1,sz.width],axis,sign,exteriorLight);
                faceLights.set(lightKey,light);
              }
            }
            const tinted=Boolean(world.generator && tintTexture(texture));
            let tint='';
            if (tinted) {
              const column=x+z*CHUNK_SIZE;
              if (!tintKeys.has(column)) tintKeys.set(column,world.generator.tintAt(ox+x,oz+z).map(n=>Math.round(n*32)).join(','));
              tint=tintKeys.get(column);
            }
            const key=[texture,block.state.axis??'',...light,tint].join(':');
            faceEntries.set(key,{block,texture,light,tinted});
            mask[i+j*width]=key;
          }
        }
        for (let j=0;j<height;j++) for (let i=0;i<width;) {
          const key=mask[i+j*width];
          if (!key) {i++;continue;}
          const {block,texture,light,tinted}=faceEntries.get(key);
          let w=1,h=1;
          while (i+w<width && mask[i+w+j*width]===key) w++;
          outer:while (j+h<height) {
            for (let k=0;k<w;k++) if (mask[i+k+(j+h)*width]!==key) break outer;
            h++;
          }
          const p=[0,0,0];p[axis]=slice+Number(sign>0);p[u]=i;p[v]=j;p[1]+=minY;
          const corners=[p,[...p],[...p],[...p]];
          corners[1][u]+=w;corners[2][u]+=w;
          corners[2][v]+=h;corners[3][v]+=h;
          const first=positions.length/3;
          for (const corner of corners) {
            positions.push(...corner); normals.push(...normal); uvs.push(...faceUv(corner,axis,block));
            colors.push(shade,shade,shade); lights.push(...light);
            tints.push(...(tinted?world.generator.tintAt(ox+corner[0],oz+corner[2]):neutral));
          }
          if (!materialIndices.has(texture)) materialIndices.set(texture,[]);
          materialIndices.get(texture).push(...order.map(n=>first+n));
          quads++;
          for (let row=0;row<h;row++) mask.fill(null,i+(j+row)*width,i+w+(j+row)*width);
          i+=w;
        }
      }
    }
  }
  return quads;
}

export function buildChunkMesh(world, cx, cz, level = 1) {
  if (![1,2,4].includes(level)) throw new Error('Unsupported voxel LOD');
  const { minY,maxY } = world.chunkBounds(cx,cz,false);
  const originX = cx*CHUNK_SIZE, originZ = cz*CHUNK_SIZE;
  const positions = [], normals = [], uvs = [], colors = [], lights = [], tints = [], indices = [];
  const materialIndices = new Map(), groups = [];
  const shapes=[...world.solidEditsInChunk(cx,cz)];
  const snow=shapes.filter(at=>at.id==='snow');
  const mesh = { positions,normals,uvs,colors,lights,tints,materialIndices,snow,renderSnow:[] };
  let quads = 0;
  for (const band of world.meshBands(cx,cz,level)) quads += appendCubeBand(world,cx,cz,level,band,mesh);
  // Place procedural snow on the same surface that the cube mesh displays.
  // Player-placed shapes still use their exact coordinates.
  const snowCells=new Set(mesh.renderSnow.map(at=>[at.x,at.y,at.z].join(',')));
  const ordinaryShapes=shapes.filter(at=>!at.generated || at.id!=='snow');
  const oneLayer=mesh.renderSnow.length?shapeQuads(mesh.renderSnow[0]).filter(q=>q.axis!==1 || q.sign>0):[];
  for (const edit of [...ordinaryShapes,...mesh.renderSnow]) {
    if (!edit.solid || edit.x < originX || edit.x >= originX + CHUNK_SIZE || edit.z < originZ || edit.z >= originZ + CHUNK_SIZE) continue;
    const generatedSnow=edit.generated && edit.id==='snow';
    const block=generatedSnow?edit:world.blockAt(edit.x,edit.y,edit.z);
    if (block.definition.collisionShape==='cube') continue;
    for (const quad of generatedSnow?oneLayer:shapeQuads(block,world)) {
      if (generatedSnow && quad.axis!==1) {
        const neighbor=[edit.x,edit.y,edit.z];neighbor[quad.axis]+=quad.sign;
        if (snowCells.has(neighbor.join(','))) continue;
        if (neighbor[0]<originX || neighbor[0]>=originX+CHUNK_SIZE || neighbor[2]<originZ || neighbor[2]>=originZ+CHUNK_SIZE) {
          if (world.blockAt(...neighbor)?.id==='snow') continue;
        }
      }
      const first = positions.length / 3, normal = [0, 0, 0]; normal[quad.axis] = quad.sign;
      const face = [edit.x, edit.sourceY??edit.y, edit.z];
      const edge = quad.corners[0][quad.axis];
      if (edge === (quad.sign > 0 ? 1 : 0)) face[quad.axis] += quad.sign;
      const light = world.light.meshLevels(...face);
      for (const p of quad.corners) { positions.push(p[0] + edit.x - originX, p[1] + edit.y, p[2] + edit.z - originZ); normals.push(...normal); colors.push(quad.shade, quad.shade, quad.shade); lights.push(...light); uvs.push(...faceUv(p, quad.axis, block)); }
      tints.push(1,1,1,1,1,1,1,1,1,1,1,1);
      if (!materialIndices.has(quad.texture)) materialIndices.set(quad.texture, []);
      const order = quad.sign > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      materialIndices.get(quad.texture).push(...order.map(i => first + i)); quads++;
    }
  }
  for (const crop of world.selectableInChunk(cx,cz)) {
    const light = world.light.meshLevels(crop.x, crop.y, crop.z);
    const texture = blockFaceTexture(crop.id, 1, 1, crop.state);
    if (!materialIndices.has(texture)) materialIndices.set(texture, []);
    const faces = materialIndices.get(texture);
    if (['torch','vine','sign','hanging.sign','ladder','cocoa'].includes(crop.definition.collisionShape)) {
      for (const quad of shapeQuads(crop, world)) {
        const first = positions.length / 3, normal = [0, 0, 0];
        normal[quad.axis] = quad.sign;
        for (const p of quad.corners) {
          positions.push(p[0] + crop.x - originX, p[1] + crop.y, p[2] + crop.z - originZ);
          normals.push(...normal); colors.push(1, 1, 1); lights.push(...light); uvs.push(...faceUv(p, quad.axis, crop));
        }
        tints.push(1,1,1,1,1,1,1,1,1,1,1,1);
        const order = quad.sign > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        faces.push(...order.map(i => first + i)); quads++;
      }
      continue;
    }
    // Crossed cutout leaves scaled by the authored stage's transparent rows.
    for (const reversed of (crop.state.attached ? [false] : [false, true])) {
      const x = crop.x - originX, y = crop.y - (crop.definition.collisionShape === 'crop' ? 1 / 16 : 0), z = crop.z - originZ;
      const a = reversed ? .97 : .03, b = 1 - a, first = positions.length / 3;
      if (crop.state.attached) {
        const [dx,,dz] = DIRECTIONS[crop.state.attached];
        const sx=x+.5-dx*.5,sz=z+.5-dz*.5,ex=sx+dx,ez=sz+dz;
        positions.push(sx,y,sz,ex,y,ez,ex,y+1,ez,sx,y+1,sz);
      } else positions.push(x + .03, y, z + a, x + .97, y, z + b,
        x + .97, y + 1, z + b, x + .03, y + 1, z + a);
      normals.push(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1);
      colors.push(1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1);
      const tint=world.generator && tintTexture(texture) ? world.generator.tintAt(crop.x,crop.z) : [1,1,1];
      tints.push(...tint,...tint,...tint,...tint);
      lights.push(...light, ...light, ...light, ...light);
      uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
      faces.push(first, first + 1, first + 2, first, first + 2, first + 3);
      quads++;
    }
  }
  for (const [texture, faces] of materialIndices) {
    groups.push({ start: indices.length, count: faces.length, texture });
    for (const index of faces) indices.push(index);
  }
  return { positions, normals, uvs, colors, lights, tints, indices, groups, quads, minY, maxY, level };
}

export function chooseLod(distance, current = null) {
  // Hysteresis prevents frequent swaps while walking along a threshold.
  if (current === 1 && distance < 56) return 1;
  if (current === 2 && distance > 40 && distance < 104) return 2;
  if (current === 4 && distance > 88) return 4;
  return distance < 48 ? 1 : distance < 96 ? 2 : 4;
}
