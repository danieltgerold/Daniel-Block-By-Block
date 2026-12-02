import * as THREE from 'three';
import { getFaceTexture } from './block-assets.js';

const geometry = new THREE.PlaneGeometry(1, 1);
const frames = ['fire', 'fire.frame.1', 'fire.frame.2'];
const materials = new Map();
const materialFrames = overlay => {
  if (!materials.has(overlay)) materials.set(overlay, frames.map(name => new THREE.MeshBasicMaterial({
    map: getFaceTexture(name), alphaTest: .5, side: THREE.DoubleSide,
    depthTest: !overlay, depthWrite: !overlay, fog: !overlay,
  })));
  return materials.get(overlay);
};
export const flameFrame = tick => frames[Math.floor(tick / 3) % frames.length];
const animatePlane = (plane, tick, layer, variants) => {
  plane.material = variants[(Math.floor(tick / 3) + layer) % variants.length];
};

const TIER_STEP = .45;
export class EntityFlames {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'Living fire';
    this.root.visible = false;
  }
  update(feet, width, height, cameraPosition, tick) {
    if (!(width > 0 && height > 0)) { this.root.visible = false; return; }
    const base = width * 1.4, ratio = height / base;
    const count = 1 + Math.max(0, Math.ceil((ratio - .9) / TIER_STEP));
    const variants = materialFrames(false);
    this.root.visible = true;
    this.root.position.set(feet.x, feet.y, feet.z);
    if (cameraPosition && (cameraPosition.x !== feet.x || cameraPosition.z !== feet.z)) {
      this.root.rotation.y = Math.atan2(cameraPosition.x - feet.x, cameraPosition.z - feet.z);
    }
    for (let i = 0; i < count; i++) {
      let plane = this.root.children[i];
      if (!plane) { plane = new THREE.Mesh(geometry, variants[0]); this.root.add(plane); }
      const taper = .9 ** i;
      plane.visible = true;
      plane.position.set(0, base * (i * TIER_STEP + .45), width * (.48 - i * .085));
      plane.scale.set(base * taper * (i % 2 ? -1 : 1), base * .9, 1);
      animatePlane(plane, tick, i, variants);
    }
    for (let i = count; i < this.root.children.length; i++) this.root.children[i].visible = false;
  }
}

export class ScreenFlames {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 5);
    this.camera.position.z = 1;
    this.variants = materialFrames(true);
    this.panels = [-1, 1].map(sign => {
      const plane = new THREE.Mesh(geometry, this.variants[0]);
      plane.userData.side = sign;
      this.scene.add(plane);
      return plane;
    });
  }
  update(tick, aspect) {
    this.camera.left = -aspect;
    this.camera.right = aspect;
    this.camera.updateProjectionMatrix();
    this.panels.forEach((plane, i) => {
      const sign = plane.userData.side;
      plane.rotation.z = sign * Math.min(.14, .18 / aspect);
      plane.position.set(sign * .46 * aspect, -.925, 0);
      plane.scale.set(sign * 1.24 * aspect, .90, 1);
      animatePlane(plane, tick, i, this.variants);
    });
  }
}
