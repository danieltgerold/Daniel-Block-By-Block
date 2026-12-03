import * as THREE from 'three';
import { PLAYER_COLORS, PLAYER_PART_DIMENSIONS } from './player-visuals.js';
import { litMaterial } from './daylight-material.js';
import { PLAYER_SKIN_ART } from './player-skin-art.js';

// Same tile order as Jenny's atlas. Each Test Man tile uses one texel per
// model pixel, with an edge texel on each side to guard the UV endpoints.
const TILE = 16;
export const SKIN_ATLAS_SIZE = 6 * TILE;
export const SKIN_STORAGE_KEY = 'block-by-block.player-skin.v1';
export const SKIN_FACES = Object.fromEntries(Object.entries(PLAYER_PART_DIMENSIONS).map(([part,[w,h,d]],row) => [
  part, [[d,h],[d,h],[w,d],[w,d],[w,h],[w,h]].map(([width,height],face) => ({
    part,face,width,height,left:face*TILE+1,top:row*TILE+1,
  })),
]));
const PROFILE_KEY = 'block-by-block.player-skin.v2';
const DEFAULT_PRESET = 'test-man';
const PRESETS = [
  { id:DEFAULT_PRESET, name:'Test Man (Default)' },
  ...Object.entries(PLAYER_SKIN_ART).map(([id, { name }]) => ({ id, name })),
];
const CUSTOM = { id:'custom', name:'Custom skin' };
const isPreset = id => PRESETS.some(preset => preset.id === id);
const faces = Object.values(SKIN_FACES).flat();
const texel = (face,x,y) => (face.top+y)*SKIN_ATLAS_SIZE+face.left+x;
const color = hex => Number.parseInt(hex.slice(1),16);
const clampIndex = (value, length) => Math.max(0,Math.min(length-1,Math.floor(value)));

export function defaultSkin() {
  const pixels = new Uint32Array(SKIN_ATLAS_SIZE ** 2);
  for (const face of faces) for (let y=0;y<face.height;y++) {
    const start = texel(face,0,y);
    pixels.fill(color(PLAYER_COLORS[face.part]),start,start+face.width);
  }
  const front = SKIN_FACES.Head[5];
  // Rasterize Test Man's cream eyes, navy pupils, and green smile on -Z.
  for (const x of [1,2,5,6]) for (const y of [2,3]) pixels[texel(front,x,y)] = 0xfffdf0;
  for (const x of [1,5]) pixels[texel(front,x,3)] = 0x203346;
  for (const x of [3,4]) pixels[texel(front,x,5)] = 0x264b38;
  return pixels;
}

export function presetPixels(id) {
  if (id === DEFAULT_PRESET) return defaultSkin();
  const { palette, parts } = PLAYER_SKIN_ART[id];
  const pixels = new Uint32Array(SKIN_ATLAS_SIZE ** 2);
  for (const face of faces) {
    const rows = parts[face.part][face.face].split(' ');
    for (let y=0;y<face.height;y++) for (let x=0;x<face.width;x++) {
      pixels[texel(face,x,y)] = palette[Number.parseInt(rows[y][x],36)];
    }
  }
  return pixels;
}

export function skinPortrait(document, pixels) {
  const canvas = document.createElement('canvas');
  const face = SKIN_FACES.Head[5];
  canvas.width = face.width;
  canvas.height = face.height;
  canvas.setAttribute('aria-hidden','true');
  const ink = canvas.getContext('2d');
  for (let y=0;y<face.height;y++) for (let x=0;x<face.width;x++) {
    ink.fillStyle = '#' + pixels[texel(face,x,y)].toString(16).padStart(6,'0');
    ink.fillRect(x,y,1,1);
  }
  return canvas;
}

export function skinHitPixel(hit) {
  if (hit?.faceIndex == null || !hit.uv) return null;
  // BoxGeometry has two consecutive triangles per face, even with one material.
  const face = SKIN_FACES[hit.object.name]?.[Math.floor(hit.faceIndex/2)];
  if (!face) return null;
  return {
    face,
    x:clampIndex(hit.uv.x*SKIN_ATLAS_SIZE-face.left,face.width),
    y:clampIndex((1-hit.uv.y)*SKIN_ATLAS_SIZE-face.top,face.height),
  };
}

export function paintSkinStroke(pixels, from, to, paint) {
  const { face } = to;
  let { x,y } = from?.face === face ? from : to;
  const dx = Math.abs(to.x-x), dy = -Math.abs(to.y-y);
  const sx = Math.sign(to.x-x), sy = Math.sign(to.y-y);
  let error = dx+dy, changed = false;
  for (;;) {
    const i = texel(face,x,y), next = typeof paint === 'number' ? paint : paint[i];
    if (pixels[i] !== next) { pixels[i] = next; changed = true; }
    if (x === to.x && y === to.y) return changed;
    const step = 2*error;
    if (step >= dy) { error += dy; x += sx; }
    if (step <= dx) { error += dx; y += sy; }
  }
}

export function fillSkinFace(pixels, { face,x,y }, paint) {
  const original = pixels[texel(face,x,y)];
  if (original === paint) return false;
  const pending = [[x,y]];
  pixels[texel(face,x,y)] = paint;
  while (pending.length) {
    const [px,py] = pending.pop();
    for (const [nx,ny] of [[px-1,py],[px+1,py],[px,py-1],[px,py+1]]) {
      if (nx < 0 || ny < 0 || nx >= face.width || ny >= face.height) continue;
      const i = texel(face,nx,ny);
      if (pixels[i] !== original) continue;
      pixels[i] = paint;
      pending.push([nx,ny]);
    }
  }
  return true;
}

export function mirrorSkin(pixels, sourceSide) {
  const destination = sourceSide === 'Left' ? 'Right' : 'Left';
  const original = pixels.slice();
  for (const part of ['Head','Chest',destination+' Arm',destination+' Leg']) {
    const centered = part === 'Head' || part === 'Chest';
    const sourcePart = centered ? part : part.replace(destination,sourceSide);
    for (const face of SKIN_FACES[part]) {
      if (centered && face.face < 2 && face.face !== Number(destination === 'Left')) continue;
      const source = SKIN_FACES[sourcePart][face.face < 2 ? 1-face.face : face.face];
      for (let y=0;y<face.height;y++) for (let x=0;x<face.width;x++) {
        // On -Z, U runs toward -X. On the other faces spanning X, U runs toward +X.
        const rightHalf = (x >= face.width/2) !== (face.face === 5);
        if (centered && face.face >= 2 && rightHalf !== (destination === 'Right')) continue;
        pixels[texel(face,x,y)] = original[texel(source,face.width-1-x,y)];
      }
    }
  }
}

export function createSkinTexture(document) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SKIN_ATLAS_SIZE;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  return texture;
}

export function updateSkinTexture(texture, pixels) {
  const ink = texture.image.getContext('2d');
  const image = ink.createImageData(SKIN_ATLAS_SIZE,SKIN_ATLAS_SIZE);
  for (const face of faces) for (let y=-1;y<=face.height;y++) for (let x=-1;x<=face.width;x++) {
    const rgb = pixels[texel(face,clampIndex(x,face.width),clampIndex(y,face.height))];
    const i = 4*texel(face,x,y);
    image.data[i] = rgb >> 16;
    image.data[i+1] = rgb >> 8 & 255;
    image.data[i+2] = rgb & 255;
    image.data[i+3] = 255;
  }
  ink.putImageData(image,0,0);
  texture.needsUpdate = true;
}

export function applyPlayerSkin(model, texture) {
  const data = model.userData;
  if ((data.skinTexture ?? null) === texture) return;
  data.baseSkinMaterials ??= Object.fromEntries(Object.entries(data.parts).map(([part,mesh]) => [part,mesh.material]));
  if (!data.skinUVsMapped) for (const [part,mesh] of Object.entries(data.parts)) {
    const uvs = mesh.geometry.getAttribute('uv');
    for (const face of SKIN_FACES[part]) {
      for (let vertex=face.face*4;vertex<face.face*4+4;vertex++) {
        const u = (face.left+uvs.getX(vertex)*face.width)/SKIN_ATLAS_SIZE;
        const v = 1-(face.top+(1-uvs.getY(vertex))*face.height)/SKIN_ATLAS_SIZE;
        uvs.setXY(vertex,u,v);
      }
    }
    uvs.needsUpdate = true;
  }
  data.skinUVsMapped = true;
  data.skinTexture = texture;
  if (texture && data.paintSkinMaterial?.map !== texture) {
    data.paintSkinMaterial = litMaterial(new THREE.MeshBasicMaterial({ map:texture, vertexColors:true }));
  }
  for (const [part,mesh] of Object.entries(data.parts)) {
    mesh.material = texture ? data.paintSkinMaterial : data.baseSkinMaterials[part];
  }
  for (const detail of data.faceDetails ?? []) detail.visible = !texture;
}

function encode(pixels) {
  let raw = '';
  for (const face of faces) for (let y=0;y<face.height;y++) for (let x=0;x<face.width;x++) {
    const rgb = pixels[texel(face,x,y)];
    raw += String.fromCharCode(rgb >> 16,rgb >> 8 & 255,rgb & 255);
  }
  return btoa(raw);
}
function decode(value) {
  if (!value) return null;
  const raw = atob(value), count = faces.reduce((sum,f) => sum+f.width*f.height,0);
  if (raw.length !== count*3) return null;
  const pixels = new Uint32Array(SKIN_ATLAS_SIZE ** 2);
  let i = 0;
  for (const face of faces) for (let y=0;y<face.height;y++) for (let x=0;x<face.width;x++) {
    pixels[texel(face,x,y)] = (raw.charCodeAt(i++) << 16) | (raw.charCodeAt(i++) << 8) | raw.charCodeAt(i++);
  }
  return pixels;
}

export class PlayerSkinPreference {
  constructor(document, storage) {
    this.document = document;
    this.storage = storage;
    let profile;
    try { profile = JSON.parse(storage?.getItem(PROFILE_KEY)); } catch { /* The old format can still be read. */ }
    try {
      this.custom = decode(profile?.custom ?? storage?.getItem(SKIN_STORAGE_KEY));
    } catch { this.custom = null; }
    this.customBase = isPreset(profile?.base) ? profile.base : DEFAULT_PRESET;
    this.selection = isPreset(profile?.selection) ? profile.selection : this.custom ? CUSTOM.id : DEFAULT_PRESET;
  }
  get choices() { return this.custom ? [...PRESETS, CUSTOM] : PRESETS; }
  get name() { return this.choices.find(choice => choice.id === this.selection).name; }
  pixelsFor(id) { return id === CUSTOM.id ? this.custom.slice() : presetPixels(id); }
  draft() { return this.pixelsFor(this.selection); }
  original() { return presetPixels(this.selection === CUSTOM.id ? this.customBase : this.selection); }
  get texture() {
    if (this.selection === DEFAULT_PRESET) return null;
    if (!this.selectedTexture) {
      this.selectedTexture = createSkinTexture(this.document);
      this.refreshTexture();
    }
    return this.selectedTexture;
  }
  refreshTexture() {
    if (this.selectedTexture && this.selection !== DEFAULT_PRESET) {
      updateSkinTexture(this.selectedTexture, this.draft());
    }
  }
  store(selection, custom, base) {
    if (!this.storage) return false;
    try {
      this.storage.setItem(PROFILE_KEY,JSON.stringify({ selection, custom:custom && encode(custom), base }));
      return true;
    } catch { return false; }
  }
  select(id) {
    if (!this.choices.some(choice => choice.id === id)) return false;
    this.selection = id;
    this.refreshTexture();
    this.persisted = this.store(id,this.custom,this.customBase);
    return true;
  }
  save(pixels) {
    const base = this.selection === CUSTOM.id ? this.customBase : this.selection;
    if (!this.store(CUSTOM.id,pixels,base)) return false;
    this.custom = pixels.slice();
    this.customBase = base;
    this.selection = CUSTOM.id;
    this.refreshTexture();
    this.persisted = true;
    return true;
  }
}
