import * as THREE from 'three';
import { EntityVisibility } from './entity-visibility.js';
import { litMaterial, shadeEntity } from './daylight-material.js';
import { getFaceTexture } from './block-assets.js';

const settings = {bounds:{radius:.65}};
const forward = new THREE.Vector3(0,0,1);
let parts;
const throwableMaterials = new Map();
function makeThrowable(kind) {
  if (!throwableMaterials.has(kind)) throwableMaterials.set(kind, new THREE.SpriteMaterial({map:getFaceTexture(kind),alphaTest:.5,transparent:false}));
  const root = new THREE.Sprite(throwableMaterials.get(kind));
  root.scale.setScalar(.27);
  return {root,state:{}};
}
function makeArrow() {
  parts ??= [
    [new THREE.BoxGeometry(.025,.025,.57),'#98704a',-.31,0],
    [new THREE.ConeGeometry(.034,.11,4).rotateX(Math.PI/2),'#afb8ba',-.05,0],
    [new THREE.BoxGeometry(.02,.085,.13),'#e5ddc5',-.50,0],
    [new THREE.BoxGeometry(.02,.085,.13),'#f0ead7',-.50,Math.PI/2],
  ].map(([geometry,color,z,roll])=>({geometry,material:litMaterial(new THREE.MeshBasicMaterial({color})),z,roll}));
  const root=new THREE.Group(), shaft=new THREE.Group();
  for (const {geometry,material,z,roll} of parts) {
    const mesh=new THREE.Mesh(geometry,material);
    mesh.position.z=z;mesh.rotation.z=roll;shaft.add(mesh);
  }
  root.add(shaft);
  return {root,shaft,state:{}};
}
export class ArrowRenderer {
  constructor(scene) {
    this.scene=scene;
    this.visibility=new EntityVisibility();
    this.entries=new Map();
    this.direction=new THREE.Vector3();
  }
  update(arrows,alpha,camera) {
    this.visibility.beginFrame(camera);
    const live=new Set();
    for (const arrow of arrows.entities) {
      live.add(arrow);
      const at=Object.fromEntries(['x','y','z'].map(axis=>[axis,THREE.MathUtils.lerp(arrow.previous[axis],arrow[axis],alpha)]));
      let entry=this.entries.get(arrow);
      const {visible}=this.visibility.evaluate(at,settings,entry?.state ?? {});
      if (visible && !entry) {
        entry=arrow.kind ? makeThrowable(arrow.kind) : makeArrow();this.entries.set(arrow,entry);this.scene.add(entry.root);
      }
      if (!entry) continue;
      entry.root.visible=visible;
      if (!visible) continue;
      entry.root.position.set(at.x,at.y,at.z);
      if (arrow.kind) continue;
      this.direction.set(arrow.direction.x,arrow.direction.y,arrow.direction.z).normalize();
      entry.root.quaternion.setFromUnitVectors(forward,this.direction);
      const jitter=arrow.lodged ? Math.max(0,7-arrow.lodgedTicks-alpha) : 0;
      entry.shaft.rotation.x=Math.sin(jitter*2)*jitter*.035;
      shadeEntity(entry.root,arrows.world,at);
    }
    for (const [arrow,entry] of this.entries) if (!live.has(arrow)) {
      entry.root.removeFromParent();
      this.entries.delete(arrow);
    }
  }
}
