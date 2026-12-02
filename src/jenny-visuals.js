import * as THREE from 'three';
import { createNameTag } from './entity-name-tag.js';
import { animatePlayerModel, createPlayerModel, MODEL_SCALE } from './player-visuals.js';

const parts = ['Head','Chest','Left Arm','Right Arm','Left Leg','Right Leg'];
const skinUrl = new URL('./assets/jenny-skin.png', import.meta.url).href;
const tileSize = 16, atlasSize = tileSize * 6;
let skin;

function skinTexture() {
  if (!skin) {
    skin = new THREE.TextureLoader().load(skinUrl);
    skin.name = 'Jenny skin';
    skin.colorSpace = THREE.SRGBColorSpace;
    skin.minFilter = skin.magFilter = THREE.NearestFilter;
    skin.generateMipmaps = false;
  }
  return skin;
}
function applySkin(model) {
  const map = skinTexture();
  parts.forEach((name, row) => {
    const mesh = model.userData.parts[name], uv = mesh.geometry.attributes.uv;
    // BoxGeometry stores four vertices per face in the atlas column order.
    // The PNG starts at the top while texture coordinates start at the bottom.
    for (let face=0;face<6;face++) for (let vertex=face*4;vertex<(face+1)*4;vertex++) {
      const u = (face*tileSize + .5 + uv.getX(vertex)*(tileSize-1)) / atlasSize;
      const v = ((5-row)*tileSize + .5 + uv.getY(vertex)*(tileSize-1)) / atlasSize;
      uv.setXY(vertex,u,v);
    }
    mesh.material.color.set(0xffffff);
    mesh.material.map = map;
  });
}
export const jennyVisual = {
  create() {
    const root = createPlayerModel(undefined, false, { proceduralFace:false });
    root.name = 'Jenny';
    applySkin(root);
    const label = createNameTag('Jenny',32*MODEL_SCALE);
    root.add(label);
    return { root, label };
  },
  pose({ root }, mob, pose) {
    animatePlayerModel(root,pose,{
      torsoYaw:pose.yaw, aimPitch:pose.headPitch, headYaw:pose.headYaw,
      swingActive:mob.companionSwing > 0, swingProgress:1 - (mob.companionSwing ?? 0)/6,
      phase:pose.phase, amount:pose.walkAmount, deathProgress:Math.min(1,pose.deathTicks/20),
    },1);
  },
};
