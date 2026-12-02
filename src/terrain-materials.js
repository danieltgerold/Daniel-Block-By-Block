import * as THREE from 'three';
import { BLOCK_TYPES } from './block-types.js';
import { BLOCK_TEXTURES, textureHasAlpha, texturePixels } from './block-textures.js';
import { tintTexture } from './biome-terrain.js';
import { getFaceMaterial } from './block-assets.js';
import { litMaterial } from './daylight-material.js';

// WebGL2 guarantees at least 256 array layers. Each tile has its own mip chain
// and repeats independently, including when a greedy face spans many blocks.
const ARRAY_LAYERS=256, TILE=16;
const layers=new Map();
const materials=new Map();
let atlases, palette;
const fireLayer={value:0};
const plant=id=>/^(carrot|wheat|potato)\.stage\.|\.stem\.|\.sapling$|^short\.grass$|^tall\.grass\.|^sugar\.cane$|^vine$/.test(id)
  || BLOCK_TYPES.get(id)?.tags.includes('small.flowers');

function prepareTiles() {
  if (atlases) return;
  const ids=[...BLOCK_TEXTURES.keys()];
  const averages=new Uint8Array(ids.length*4);
  atlases=[];
  const pixelsPerTile=TILE*TILE*4;
  for (let base=0;base<ids.length;base+=ARRAY_LAYERS) {
    const count=Math.min(ARRAY_LAYERS,ids.length-base);
    const data=new Uint8Array(count*pixelsPerTile);
    for (let index=0;index<count;index++) {
      const i=base+index, id=ids[i], pixels=texturePixels(id);
      const sum=[0,0,0];let weight=0;
      for (let y=0;y<TILE;y++) {
        const row=pixels.subarray(y*TILE*4,(y+1)*TILE*4);
        data.set(row,index*pixelsPerTile+(TILE-y-1)*TILE*4);
        for (let x=0;x<row.length;x+=4) {
          const alpha=row[x+3];
          sum[0]+=row[x]*alpha;sum[1]+=row[x+1]*alpha;sum[2]+=row[x+2]*alpha;
          weight+=alpha;
        }
      }
      averages.set([...sum.map(value=>Math.round(value/(weight||1))),255],i*4);
      layers.set(id,i);
    }
    const texture=new THREE.DataArrayTexture(data,TILE,TILE,count);
    texture.colorSpace=THREE.SRGBColorSpace;
    texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
    texture.magFilter=THREE.NearestFilter;
    texture.minFilter=THREE.NearestMipmapNearestFilter;
    texture.generateMipmaps=true;
    texture.needsUpdate=true;
    atlases.push(texture);
  }
  palette=new THREE.DataTexture(averages,ids.length,1);
  palette.colorSpace=THREE.SRGBColorSpace;
  palette.needsUpdate=true;
  updateTerrainFlame('fire');
}

export function updateTerrainFlame(texture) {
  if (atlases) fireLayer.value=layers.get(texture)??layers.get('fire');
}

export function terrainTile(id) {
  prepareTiles();
  const plantTile=plant(id), leaf=id.endsWith('.leaves'), fire=id==='fire';
  const pass=BLOCK_TYPES.get(id)?.renderMode==='blend'?'blend'
    : textureHasAlpha(id)?'cutout':'opaque';
  return {pass, attributes:[layers.get(id)??layers.get('dirt'),
    tintTexture(id)?(id==='grass.side'?2:1):0, plantTile?3:fire?4:leaf?1:id==='glass'?2:0,
    Number(BLOCK_TYPES.get(id)?.lightEmission===15 || ['torch.placed','pumpkin.lit.front','fire'].includes(id))]};
}

export function terrainMaterial(pass, distant=false) {
  prepareTiles();
  const key=pass+'-'+distant;
  if (materials.has(key)) return materials.get(key);
  const blend=pass==='blend' && !distant;
  const material=litMaterial(new THREE.MeshBasicMaterial({
    vertexColors:true, transparent:blend, depthWrite:!blend,
    side:pass==='cutout'?THREE.DoubleSide:THREE.FrontSide,
    alphaTest:pass==='cutout'?.5:0,forceSinglePass:true,
  }));
  material.userData.terrainPass=blend?'blend':pass==='cutout'?'cutout':'opaque';
  material.customProgramCacheKey=()=>key;
  const compile=material.onBeforeCompile;
  material.onBeforeCompile=shader=>{
    compile(shader);
    const samplers=atlases.map((texture,i)=>{
      const name='terrainTiles'+i;
      shader.uniforms[name]={value:texture};
      return name;
    });
    shader.uniforms.terrainPalette={value:palette};
    shader.uniforms.terrainFlame=fireLayer;
    shader.vertexShader = 'attribute vec4 tile; attribute vec3 biomeTint; varying vec2 terrainUV; varying vec3 grassTint; flat varying vec4 tileInfo;\n'
      +shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nterrainUV=uv; grassTint=biomeTint; tileInfo=tile;');
    const sample=pass==='cutout'
      ? `if (!gl_FrontFacing && tileInfo.z < 3.0) discard;
        #ifdef USE_FOG
          if (tileInfo.z == 3.0 && vFogDepth > 76.0) {
            float noise = fract(dot(floor(gl_FragCoord.xy), vec2(.7548777,.5698403)));
            if (noise < smoothstep(76.0, 98.0, vFogDepth)) discard;
          }
        #endif` : '';
    const simplify=distant && pass==='blend'
      ? 'texel = vec4(mix(average, texel.rgb, .28 * texel.a), 1.0);'
      : distant && pass==='cutout' ? `
        if (tileInfo.z == 3.0) discard;
        if (tileInfo.z == 2.0) texel = vec4(mix(mix(average, vec3(.68,.79,.85), .55), texel.rgb, .52 * texel.a), 1.0);`
      : '';
    shader.fragmentShader='uniform highp sampler2DArray '+samplers.join(',')+'; uniform sampler2D terrainPalette; uniform float terrainFlame; varying vec2 terrainUV; varying vec3 grassTint; flat varying vec4 tileInfo;\n'
      +shader.fragmentShader.replace('#include <map_fragment>',`
        ${sample}
        float layer = tileInfo.z == 4.0 ? terrainFlame : tileInfo.x;
        vec2 dx = dFdx(terrainUV), dy = dFdy(terrainUV);
        vec4 texel;
        ${samplers.map((name,i)=>(i?'else ':'')+
          (i<samplers.length-1?'if (layer < '+((i+1)*ARRAY_LAYERS)+'.0) ':'')+
          'texel=textureGrad('+name+', vec3(terrainUV, layer-'+(i*ARRAY_LAYERS)+'.0), dx, dy);').join(' ')}
        ${simplify ? 'vec3 average = texelFetch(terrainPalette, ivec2(int(layer),0), 0).rgb;' : ''}
        ${simplify}
        if (tileInfo.y == 1.0 || tileInfo.y == 2.0 && texel.g > max(texel.r,texel.b)) texel.rgb *= grassTint;
        diffuseColor *= texel;
      `).replace('outgoingLight *= .065','if (tileInfo.w < .5) outgoingLight *= .065');
  };
  materials.set(key,material);
  return material;
}

export function waterMaterial() {
  const material=getFaceMaterial('water');
  material.forceSinglePass=true;
  return material;
}
