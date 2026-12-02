import * as THREE from 'three';
import { createPlayerModel, animatePlayerModel, syncEquipment } from './player-visuals.js';
import { createPlayerAnimation } from './player-animation.js';
import { animalBoxGeometry, createAnimalAtlas } from './animal-atlas.js';
import { animalSkin } from './animal-skins.js';
import { DYE_COLORS } from './flower-dye-art.js';
import { SHEEP_GRAZE_TICKS, SHEEP_GRAZE_TRANSITION } from './animals.js';
import { litMaterial } from './daylight-material.js';

const PIXEL = 1 / 16, boxes = new Map(), materials = new Map();
const material = color => {
  if (!materials.has(color)) materials.set(color, litMaterial(new THREE.MeshBasicMaterial({ color })));
  return materials.get(color);
};
function box(parent, size, center, color) {
  const key = size.join(',');
  if (!boxes.has(key)) boxes.set(key, new THREE.BoxGeometry(...size.map(n => n * PIXEL)));
  const mesh = new THREE.Mesh(boxes.get(key), material(color));
  mesh.position.fromArray(center).multiplyScalar(PIXEL);
  parent.add(mesh);
  return mesh;
}
const shapes = {
  cow: {
    torso: [[12,10,18], ['cow.east','cow.west','cow.backtop','cow.belly','cow.rump','cow.chest']],
    head: [[8,8,6], ['cow.head.east','cow.head.west','cow.poll','cow.belly','cow.poll','cow.face']],
    leg: [[4,12,4], ['cow.leg','cow.leg','cow.poll','hoof.sole','cow.leg.inner','cow.leg']],
    horn: [[1,3,1], 'cow.horn'],
    udder: [[4,2.5,4], 'cow.udder'],
  },
  sheep: {
    torso: [[8,6,16], ['sheep.fleece','sheep.fleece.back','sheep.fleece.top','sheep.fleece.belly','sheep.fleece.back','sheep.fleece']],
    head: [[6,6,8], ['sheep.head.east','sheep.head.west','sheep.fleece.top','sheep.fleece.belly','sheep.fleece','sheep.face']],
    leg: [[4,12,4], ['sheep.leg','sheep.leg','sheep.fleece.top','hoof.sole','sheep.leg.inner','sheep.leg']],
    coat: [[11.5,9.5,19.5], 'wool'],
    cap: [[6.8,2.5,5.45], 'wool'],
    cuff: [[5,6,5], 'wool'],
  },
};
const isFleece = new Set(['coat','cap','cuff']);
const shapeAssets = new Map(), fleeceMaterials = new Map();
let skin;

function fleeceMaterial(color) {
  color = Object.hasOwn(DYE_COLORS,color) ? color : 'white';
  if (!fleeceMaterials.has(color)) {
    // The shared face shading carries the depth of the nearly solid coat.
    const base = color === 'white' ? '#f2eee5' : DYE_COLORS[color];
    const atlas = createAnimalAtlas({ wool:[base] });
    atlas.texture.name = 'sheep wool - ' + color;
    const material = litMaterial(new THREE.MeshBasicMaterial({ map:atlas.texture, vertexColors:true }));
    fleeceMaterials.set(color, { atlas, material });
  }
  return fleeceMaterials.get(color);
}
function sharedAnimalAssets(species) {
  if (!shapeAssets.has(species)) {
    if (!skin) {
      const atlas = createAnimalAtlas(animalSkin);
      atlas.texture.name = 'cow and sheep skin atlas';
      skin = { atlas, material:litMaterial(new THREE.MeshBasicMaterial({ map:atlas.texture, vertexColors:true })) };
    }
    const fleece = species === 'sheep' ? fleeceMaterial('white') : null;
    const geometries = Object.fromEntries(Object.entries(shapes[species]).map(([part,[size,tiles]]) =>
      [part, animalBoxGeometry(...size,tiles,isFleece.has(part) ? fleece.atlas : skin.atlas)]));
    shapeAssets.set(species,{ material:skin.material, geometries });
  }
  return shapeAssets.get(species);
}
function animalRig(species) {
  const cow = species === 'cow', assets = sharedAnimalAssets(species);
  const root = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group(), coat = [];
  const part = (name, parent, x, y, z) => {
    const wool = isFleece.has(name);
    const mesh = new THREE.Mesh(assets.geometries[name], wool ? fleeceMaterial('white').material : assets.material);
    mesh.name = species + ' ' + name;
    mesh.position.set(x*PIXEL,y*PIXEL,z*PIXEL);
    parent.add(mesh);
    if (wool) coat.push(mesh);
  };
  const bodyY = cow ? 16.5 : 14.75, headY = cow ? 17.25 : 16.1;
  root.add(body);
  part('torso',body,0,bodyY,1);
  if (cow) part('udder',body,0,11.8,5.75);
  else part('coat',body,0,bodyY,1);
  head.position.set(0,headY*PIXEL,(cow ? -7 : -6.2)*PIXEL);
  body.add(head);
  part('head',head,0,0,cow ? -2.2 : -2.7);
  if (cow) {
    part('horn',head,-3.65,4.1,.05);
    part('horn',head,3.65,4.1,.05);
  } else part('cap',head,0,2.1,-1.25);

  // Inset the cow's outer leg faces slightly where they meet the torso.
  const x = cow ? 3.95 : 3;
  const legs = [[-x,-6],[x,-6],[-x,7],[x,7]].map(([x,z]) => {
    const joint = new THREE.Group();
    joint.position.set(x*PIXEL,12*PIXEL,z*PIXEL);
    body.add(joint);
    part('leg',joint,0,-6,0);
    if (!cow) part('cuff',joint,0,-3,0);
    return joint;
  });
  return { root, body, head, headY, coat, legs, woolColor:'white' };
}
function animalPose(rig, mob, pose) {
  const { root, body, head, headY, legs, coat } = rig;
  const death = Math.min(1,pose.deathTicks/20);
  root.scale.setScalar(mob.baby ? .5 : 1);
  root.rotation.y = pose.yaw;
  body.rotation.z = Math.sqrt(death)*Math.PI/2;
  body.position.y = Math.sin(body.rotation.z)*.37;
  head.scale.setScalar(mob.baby ? 1.35 : 1);

  const remaining = death ? 0 : pose.grazeTicks;
  const elapsed = SHEEP_GRAZE_TICKS - remaining;
  const graze = Math.max(0,Math.min(1,elapsed/SHEEP_GRAZE_TRANSITION,remaining/SHEEP_GRAZE_TRANSITION));
  const chewing = elapsed >= SHEEP_GRAZE_TRANSITION && remaining > SHEEP_GRAZE_TRANSITION;
  const nod = chewing ? Math.sin(elapsed*1.6)*.055 : 0;
  // Keep the lamb's larger muzzle clear of the ground during the bite.
  const bitePitch = mob.baby ? -.38 : -.63;
  const grazingHeight = headY + (mob.baby && coat.length ? .6 : 0) - 9*graze;
  head.position.y = grazingHeight*PIXEL;
  head.rotation.set(pose.headPitch*(1-graze) + bitePitch*graze + nod,pose.headYaw*(1-graze),0,'YXZ');

  const swing = Math.cos(pose.phase*(mob.baby ? 3 : 1)*.6662)*1.4*pose.walkAmount*(1-death)*(1-graze);
  legs.forEach((leg,i) => { leg.rotation.x = (i === 0 || i === 3 ? 1 : -1)*swing; });
  for (const mesh of coat) {
    mesh.visible = !mob.sheared;
    if (rig.woolColor !== mob.woolColor) mesh.material = fleeceMaterial(mob.woolColor).material;
  }
  rig.woolColor = mob.woolColor;
}
export const cowVisual = { create: () => animalRig('cow'), pose: animalPose };
export const sheepVisual = { create: () => animalRig('sheep'), pose: animalPose };

const undead = { Head:'#66855b', Chest:'#727966', 'Left Arm':'#729066', 'Right Arm':'#729066', 'Left Leg':'#57596c', 'Right Leg':'#57596c' };
export const zombieVisual = {
  create() {
    const root = createPlayerModel(undead, true);
    const pose = createPlayerAnimation();
    const equipment = { slots: Array(40).fill(null) };
    const { parts } = root.userData;
    box(parts.Chest,[1.8,4.4,.028],[-1.5,-1,-1.89],'#657f56');
    box(parts.Chest,[3.5,1.2,.03],[1.2,-3.6,-1.89],'#4d5c54');
    box(parts['Left Leg'],[1.7,2.5,.05],[.45,-2,-1.89],'#747966');
    return { root, pose, equipment };
  },
  pose(rig, mob, pose) {
    const anim = rig.pose;
    Object.assign(anim, { amount:pose.walkAmount, phase:pose.phase, torsoYaw:pose.yaw,
      headYaw:pose.headYaw, aimPitch:pose.headPitch, deathProgress:Math.min(1,pose.deathTicks/20) });
    animatePlayerModel(rig.root, pose, anim, 1,mob.gear);
    if (mob.pursuing || pose.attackPose > 0) {
      const joints = rig.root.userData.joints;
      const attack = Math.sin(Math.PI * Math.max(0,Math.min(1,pose.attackPose/8))) * .7;
      const sway = Math.sin(pose.phase*.6662) * pose.walkAmount * .10;
      joints['Right Arm'].rotation.x = Math.PI/2 + sway + attack;
      joints['Left Arm'].rotation.x = Math.PI/2 - sway + attack*.65;
    }
    rig.equipment.slots[36] = mob.helmet > 0 ? { id:'iron.helmet',count:1 } : null;
    syncEquipment(rig.root, mob.gear ?? rig.equipment);
  },
};
