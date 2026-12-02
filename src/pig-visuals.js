import * as THREE from 'three';
import { animalBoxGeometry, createAnimalAtlas } from './animal-atlas.js';
import { litMaterial } from './daylight-material.js';

const PIXEL = 1 / 16;
const tileNames = ['body', 'hide', 'face', 'snout', 'leg', 'ear'];
const paints = {
  body(rect) {
    rect(1, 2, 5, 3, '#e79592'); rect(11, 10, 5, 4, '#e79592');
    rect(7, 7, 4, 2, '#f6afa4'); rect(0, 13, 3, 2, '#f6afa4');
  },
  hide(rect) {
    rect(1, 3, 4, 2, '#dfa397'); rect(10, 11, 5, 3, '#e18e90');
  },
  face(rect) {
    rect(2, 5, 3, 3, '#fff0df'); rect(11, 5, 3, 3, '#fff0df');
    rect(3, 6, 2, 2, '#502c39'); rect(11, 6, 2, 2, '#502c39');
    rect(1, 10, 2, 2, '#e78d8e'); rect(13, 10, 2, 2, '#e78d8e');
  },
  snout(rect) {
    rect(0, 0, 16, 2, '#ffd1b9'); rect(0, 14, 16, 2, '#df8d88');
    rect(3, 5, 3, 5, '#8a4a54'); rect(10, 5, 3, 5, '#8a4a54');
  },
  leg(rect) {
    rect(0, 11, 16, 5, '#6d474a'); rect(7, 12, 2, 4, '#55383c');
    rect(0, 11, 16, 1, '#965e5c');
  },
  ear(rect) { rect(4, 3, 8, 9, '#cb777d'); },
};
const baseColors = { body: '#eea29a', hide: '#f2ada1', face: '#f0a499', snout: '#f6b2a2', leg: '#eca49b', ear: '#efa095' };

let assets;
function sharedAssets() {
  if (assets) return assets;
  const atlas = createAnimalAtlas(Object.fromEntries(tileNames.map(name => [name, [baseColors[name],paints[name]]])));
  const box = (width,height,depth,tiles) => animalBoxGeometry(width,height,depth,tiles,atlas);
  const material = new THREE.MeshBasicMaterial({ map: atlas.texture, vertexColors: true });
  const hurt = material.clone();
  hurt.color.set('#ff7974');
  litMaterial(material);
  litMaterial(hurt);
  const skin = Array(6).fill('hide'), snout = [...skin], head = [...skin];
  head[5] = 'face';
  snout[5] = 'snout';
  assets = {
    material, hurt,
    body: box(10, 8, 16, ['body', 'body', 'hide', 'body', 'body', 'body']),
    head: box(8, 8, 8, head),
    snout: box(4, 3, 1, snout),
    leg: box(4, 6, 4, ['leg', 'leg', 'hide', 'leg', 'leg', 'leg']),
    ear: box(2.25, 2, 1.4, Array(6).fill('ear')),
  };
  return assets;
}

export function createPigRig() {
  const shared = sharedAssets(), root = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group();
  const meshes = [];
  const part = (name, parent, x, y, z) => {
    const mesh = new THREE.Mesh(shared[name], shared.material);
    mesh.name = name;
    mesh.position.set(x * PIXEL, y * PIXEL, z * PIXEL);
    parent.add(mesh);
    meshes.push(mesh);
  };
  root.add(body);
  part('body', body, 0, 10, 1);
  head.position.set(0, 12 * PIXEL, -7 * PIXEL);
  body.add(head);
  part('head', head, 0, 0, -2);
  part('snout', head, 0, -1.6, -6.5);
  for (const x of [-2.7, 2.7]) part('ear', head, x, 4, -.5);
  const legs = [[-3, -5], [3, -5], [-3, 7], [3, 7]].map(([x, z]) => {
    const joint = new THREE.Group();
    joint.position.set(x * PIXEL, 6 * PIXEL, z * PIXEL);
    part('leg', joint, 0, -3, 0);
    body.add(joint);
    return joint;
  });
  return { root, body, head, legs, meshes };
}

export const pigVisual = {
  create: createPigRig,
  pose(rig, mob, pose) {
    const { root, body, head, legs, meshes } = rig, shared = sharedAssets();
    const scale = mob.baby ? .5 : 1, death = Math.min(1, pose.deathTicks / 20);
    root.scale.setScalar(scale);
    root.rotation.y = pose.yaw;
    body.rotation.z = Math.sqrt(death) * Math.PI / 2;
    body.position.y = Math.sin(body.rotation.z) * .31;
    head.scale.setScalar(mob.baby ? 1.35 : 1);
    head.rotation.set(pose.headPitch, pose.headYaw, 0, 'YXZ');
    const swing = Math.cos(pose.phase * (mob.baby ? 3 : 1) * .6662) * 1.4 * pose.walkAmount * (1 - death);
    legs.forEach((leg, i) => { leg.rotation.x = (i === 0 || i === 3) ? swing : -swing; });
    const material = mob.hurtTicks ? shared.hurt : shared.material;
    for (const mesh of meshes) mesh.material = material;
  },
};
