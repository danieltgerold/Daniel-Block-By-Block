import * as THREE from 'three';
import { registerDistantTexture } from './daylight-material.js';

const PIXEL = 1 / 16;
const TILE = 16;

export function createAnimalAtlas(tiles) {
  const entries = Object.entries(tiles), columns = Math.min(8, entries.length);
  const width = columns * TILE, height = Math.ceil(entries.length / columns) * TILE;
  const data = new Uint8Array(width * height * 4), regions = new Map();
  entries.forEach(([name, [base, paint]], i) => {
    const left = (i % columns) * TILE, bottom = Math.floor(i / columns) * TILE;
    const rect = (x,y,w,h,hex) => {
      const rgb = Number.parseInt(hex.slice(1), 16);
      for (let row=y;row<y+h;row++) for (let col=x;col<x+w;col++) {
        data.set([rgb>>16,rgb>>8&255,rgb&255,255], ((bottom+15-row)*width+left+col)*4);
      }
    };
    rect(0,0,TILE,TILE,base);
    paint?.(rect);
    regions.set(name, [left,bottom]);
  });
  const texture = new THREE.DataTexture(data,width,height);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  // Box-filter only within each 16px tile. The half-resolution atlas
  // has the same UV layout and never samples a neighboring mob's face.
  const reduced=new Uint8Array(data.length/4), halfWidth=width/2;
  for (let y=0;y<height/2;y++) for (let x=0;x<halfWidth;x++) {
    const i=(y*2*width+x*2)*4, out=(y*halfWidth+x)*4;
    for (let channel=0;channel<3;channel++) {
      const p=i+channel;
      reduced[out+channel]=Math.round((data[p]+data[p+4]+data[p+4*width]+data[p+4*width+4])/4);
    }
    reduced[out+3]=255;
  }
  const detail=new THREE.DataTexture(reduced,halfWidth,height/2);
  detail.colorSpace=THREE.SRGBColorSpace;
  detail.minFilter=detail.magFilter=THREE.NearestFilter;
  detail.needsUpdate=true;
  registerDistantTexture(texture,detail);
  return { texture, regions };
}

export function animalBoxGeometry(width, height, depth, tiles, atlas) {
  const geometry = new THREE.BoxGeometry(width*PIXEL,height*PIXEL,depth*PIXEL);
  const uv = geometry.attributes.uv, color = [];
  const { width:atlasWidth, height:atlasHeight } = atlas.texture.image;
  // Three's local face order is east, west, top, bottom, back, front.
  for (let face=0;face<6;face++) {
    const [left,bottom] = atlas.regions.get(typeof tiles === 'string' ? tiles : tiles[face]);
    const shade = [.90,.90,1,.70,.84,.95][face];
    for (let vertex=face*4;vertex<(face+1)*4;vertex++) {
      uv.setXY(vertex,(left+.01+uv.getX(vertex)*15.98)/atlasWidth,(bottom+.01+uv.getY(vertex)*15.98)/atlasHeight);
      color.push(shade,shade,shade);
    }
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color,3));
  return geometry;
}
