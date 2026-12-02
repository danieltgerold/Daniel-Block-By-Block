import * as THREE from 'three';
import { createSharedBlock } from './block-assets.js';
import { BOOMER_TILES } from './boomer-art.js';
import { animalBoxGeometry, createAnimalAtlas } from './animal-atlas.js';
import { litMaterial, shadeEntity } from './daylight-material.js';
import { EntityVisibility } from './entity-visibility.js';

const pixel = 1 / 16;
const flashMaterial = opacity => new THREE.MeshBasicMaterial({ color: 'white', transparent: true, opacity,
  depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, toneMapped: false });
function addFlash(mesh, material) {
  const flash = new THREE.Mesh(mesh.geometry, material);
  flash.visible = false;
  mesh.add(flash);
  return flash;
}

let assets;
function boomerAssets() {
  if (assets) return assets;
  const atlas = createAnimalAtlas(BOOMER_TILES);
  const side = 'boomer.head.side', body = 'boomer.torso.side';
  assets = {
    material: litMaterial(new THREE.MeshBasicMaterial({ map: atlas.texture, vertexColors: true })),
    head: animalBoxGeometry(8, 8, 7, [side, side, 'boomer.head.top', side, 'boomer.head.back', 'boomer.head.front'], atlas),
    torso: animalBoxGeometry(7, 12, 5, [body, body, body, body, 'boomer.torso.back', 'boomer.torso.front'], atlas),
    foot: animalBoxGeometry(4, 6, 4, 'boomer.foot', atlas),
  };
  return assets;
}

export const boomerVisual = {
  create() {
    const { head, torso, foot, material } = boomerAssets();
    const root = new THREE.Group(), model = new THREE.Group(), neck = new THREE.Group();
    const parts = [], legs = [];
    root.add(model);
    const part = (parent, geometry, x, y, z) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x * pixel, y * pixel, z * pixel);
      parent.add(mesh);
      parts.push(mesh);
    };
    neck.position.y = 18 * pixel;
    model.add(neck);
    part(neck, head, 0, 4, -.5);
    part(model, torso, 0, 12, 0);
    for (const z of [-3.5, 3.5]) for (const x of [-2.5, 2.5]) {
      const joint = new THREE.Group();
      joint.position.set(x * pixel, 6 * pixel, z * pixel);
      model.add(joint);
      part(joint, foot, 0, -3, 0);
      legs.push({ joint, sign: Math.sign(x * z) });
    }
    return { root, model, neck, legs, parts };
  },
  pose(rig, mob, pose) {
    rig.root.rotation.y = pose.yaw;
    rig.model.rotation.z = -Math.PI / 2 * Math.min(1, pose.deathTicks / 12);
    rig.neck.rotation.set(pose.headPitch, pose.headYaw, 0, 'YXZ');
    const swing = Math.cos(pose.phase * .6662) * 1.4 * pose.walkAmount;
    for (const { joint, sign } of rig.legs) joint.rotation.x = sign * swing;
    const f = mob.alive ? pose.fuse / 28 : 0;
    const w = 1 + Math.sin(100 * f) * f * .01, swell = Math.min(1, f) ** 4;
    const xz = (1 + .4 * swell) * w;
    rig.model.scale.set(xz, (1 + .1 * swell) / w, xz);
    const flashing = Math.floor(f * 10) % 2 === 1;
    if (flashing && !rig.flash) {
      rig.flash = flashMaterial(0);
      rig.overlays = rig.parts.map(mesh => addFlash(mesh, rig.flash));
    }
    if (rig.flash) {
      rig.flash.opacity = Math.min(1, f * .2);
      for (const overlay of rig.overlays) overlay.visible = flashing;
    }
  },
  dispose(rig) { rig.flash?.dispose(); },
};

const TNT_VISIBILITY = { bounds: { radius: 1.13, offset: { y: .5 } } };
export class PrimedTntRenderer {
  constructor(scene) {
    this.scene = scene;
    this.entries = new Map();
    this.visibility = new EntityVisibility();
    this.flash = flashMaterial(.8);
  }
  update(explosions, alpha, camera) {
    this.visibility.beginFrame(camera);
    for (const tnt of explosions.primed) {
      let entry = this.entries.get(tnt);
      if (!entry) { entry = {}; this.entries.set(tnt, entry); }
      const at = {};
      for (const axis of ['x', 'y', 'z']) at[axis] = tnt.previous[axis] + (tnt[axis] - tnt.previous[axis]) * alpha;
      this.visibility.evaluate(at, TNT_VISIBILITY, entry);
      if (entry.visible && !entry.mesh) {
        entry.mesh = createSharedBlock(1, 'tnt');
        entry.overlay = addFlash(entry.mesh, this.flash);
        this.scene.add(entry.mesh);
      }
      if (!entry.mesh) continue;
      entry.mesh.visible = entry.visible;
      if (!entry.visible) continue;
      const fuse = tnt.previousFuse + (tnt.fuse - tnt.previousFuse) * alpha;
      entry.mesh.position.set(at.x, at.y + .5, at.z);
      entry.mesh.scale.setScalar(1 + .3 * Math.max(0, 1 - fuse / 10) ** 4);
      entry.overlay.visible = Math.floor(tnt.fuse / 5) % 2 === 0;
      shadeEntity(entry.mesh, explosions.world, entry.mesh.position);
    }
    for (const [tnt, entry] of this.entries) if (!explosions.primed.has(tnt)) {
      entry.mesh?.removeFromParent();
      this.entries.delete(tnt);
    }
  }
}
