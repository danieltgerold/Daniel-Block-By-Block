import * as THREE from 'three';
import { BOAT_HALF_WIDTH, BOAT_HEIGHT } from './boats.js';
import { EntityVisibility } from './entity-visibility.js';
import { getFaceMaterial } from './block-assets.js';
import { shadeEntity } from './daylight-material.js';
import { blockShade } from './block-appearance.js';
import { lerpAngle } from './player-animation.js';
import { playerBounds } from './player-bounds.js';

const PIXEL = 1 / 16;
const visibilitySettings={bounds:{radius:1.75,offset:{y:.25}},detail:{distance:64,hysteresis:5}};
const blend = (a,b,t) => a + (b - a) * t;
let geometry;

function shaded(shape) {
  const normals = shape.getAttribute('normal'), colors = [];
  for (let i = 0; i < normals.count; i++) {
    const y = normals.getY(i), x = normals.getX(i);
    const shade = blockShade(Math.abs(y) > .5 ? 1 : Math.abs(x) > .5 ? 0 : 2, y < 0 ? -1 : 1);
    colors.push(shade, shade, shade);
  }
  shape.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return shape;
}

function plank(points, height) {
  const path = new THREE.Shape();
  points.forEach(([x,z], i) => path[i ? 'lineTo' : 'moveTo'](x * PIXEL, -z * PIXEL));
  path.closePath();
  return shaded(new THREE.ExtrudeGeometry(path, { depth:height * PIXEL, bevelEnabled:false, steps:1 }).rotateX(-Math.PI / 2));
}

function createGeometry() {
  const side = [[7,-12], [8,-12], [10,-10], [10,10], [8,12], [7,12], [8,10], [8,-10]];
  return {
    floor:plank([[-8,-10], [-7,-12], [7,-12], [8,-10], [8,10], [7,12], [-7,12], [-8,10]], 2),
    sides:[plank(side,6), plank(side.map(([x,z]) => [-x,z]),6)],
    end:shaded(new THREE.BoxGeometry(14 * PIXEL, 6 * PIXEL, 2 * PIXEL)),
    shaft:shaded(new THREE.BoxGeometry(14 * PIXEL, PIXEL, PIXEL)),
    blade:shaded(new THREE.BoxGeometry(6 * PIXEL, PIXEL, 3.5 * PIXEL)),
  };
}

function createBoat(wood) {
  geometry ??= createGeometry();
  const root = new THREE.Group();
  const visual = new THREE.Group();
  root.add(visual);
  const hull = getFaceMaterial(wood + '.boat.hull'), floor = getFaceMaterial(wood + '.boat.floor');
  const paddle = getFaceMaterial(wood + '.boat.paddle');
  const part = (shape, material, x, y, z, parent = visual) => {
    const mesh = new THREE.Mesh(shape, material);
    mesh.position.set(x * PIXEL,y * PIXEL,z * PIXEL);
    parent.add(mesh);
    return mesh;
  };
  part(geometry.floor, floor, 0, 0, 0);
  for (const side of geometry.sides) part(side, hull, 0, 1.6, 0);
  const paddles = [-1,1].map(sign => {
    part(geometry.end, hull, 0, 4.6, sign * 11);
    const pivot = new THREE.Group();
    pivot.position.set(sign * 8.5 * PIXEL, 6 * PIXEL, -.5 * PIXEL);
    visual.add(pivot);
    part(geometry.shaft, paddle, sign * 4, 0, 0, pivot);
    part(geometry.blade, paddle, sign * 12, 0, 0, pivot);
    return pivot;
  });
  return { root, visual, paddles };
}

export class BoatRenderer {
  constructor(scene) {
    this.scene = scene;
    this.entries = new Map();
    this.visibility = new EntityVisibility();
  }
  update(system, entityAlpha, camera, animationStep = 4) {
    this.visibility.beginFrame(camera);
    for (const boat of system.entities) {
      const alpha=boat===system.localBoat?system.localAlpha:entityAlpha;
      let entry = this.entries.get(boat);
      if (!entry) { entry = {}; this.entries.set(boat, entry); }
      const pose = Object.fromEntries(['x','y','z'].map(axis => [axis, blend(boat.previous[axis], boat[axis], alpha)]));
      entry.pose = pose;
      this.visibility.evaluate(pose, visibilitySettings, entry);
      if (entry.visible && !entry.rig) {
        entry.rig = createBoat(boat.wood);
        this.scene.add(entry.rig.root);
      }
      if (!entry.rig) continue;
      const { root, visual, paddles } = entry.rig;
      root.visible = entry.visible;
      if (!entry.visible) continue;
      root.position.set(pose.x,pose.y,pose.z);
      root.rotation.y = lerpAngle(boat.previous.yaw, boat.yaw, alpha);
      if (!this.visibility.updateCosmetics(entry,animationStep)) continue;
      const t = Math.max(0, boat.hurtTicks - alpha), damage = Math.max(0, boat.damage - alpha);
      visual.rotation.x = THREE.MathUtils.degToRad(Math.sin(t) * t * damage * boat.hurtSign / 10);
      paddles.forEach((pivot,i) => {
        const key = i === 0 ? 'leftPhase' : 'rightPhase', side = i === 0 ? -1 : 1;
        const p = lerpAngle(boat.previous[key], boat[key], alpha);
        const dip = -Math.PI / 3 + (Math.PI / 4) * (1 - Math.sin(p)) / 2;
        const sweep = (Math.PI / 4) * Math.sin(1 - p);
        pivot.rotation.set(0, side * sweep, side * dip, 'YXZ');
      });
      shadeEntity(root, system.world, pose);
    }
    for (const [boat, entry] of this.entries) if (!system.entities.has(boat)) {
      entry.rig?.root.removeFromParent();
      this.entries.delete(boat);
    }
  }
  *hitboxEntries() {
    for (const [boat, { pose }] of this.entries) yield { id:'boat:' + boat.id, bounds:playerBounds(pose, BOAT_HALF_WIDTH, BOAT_HEIGHT) };
  }
  clear() {
    for (const { rig } of this.entries.values()) rig?.root.removeFromParent();
    this.entries.clear();
  }
}
