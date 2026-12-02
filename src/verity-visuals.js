import * as THREE from 'three';
import { litMaterial } from './daylight-material.js';
import { createNameTag } from './entity-name-tag.js';

const radius = .5;
const mouthSheet = new URL('./assets/verity-mouths.png',import.meta.url).href;
let assets;

function faceMaterial(sheet, frame = 0) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ink = canvas.getContext('2d');
  ink.fillStyle = '#EBC729';
  ink.fillRect(0,0,canvas.width,canvas.height);
  ink.fillStyle = ink.strokeStyle = '#201917';
  for (const x of [370,398]) {
    ink.beginPath();
    ink.ellipse(x,109,4.5,7.5,0,0,Math.PI*2);
    ink.fill();
  }
  if (sheet) ink.drawImage(sheet,frame*96,0,96,56,336,120,96,56);
  else {
    ink.lineWidth = 4;
    ink.lineCap = 'round';
    ink.beginPath();
    ink.moveTo(345,130);
    ink.quadraticCurveTo(384,171,423,130);
    ink.stroke();
  }

  const map = new THREE.CanvasTexture(canvas);
  map.name = 'Verity face ' + frame;
  map.colorSpace = THREE.SRGBColorSpace;
  return litMaterial(new THREE.MeshBasicMaterial({ map, vertexColors:true }));
}

function sharedAssets() {
  if (assets) return assets;
  const closed = faceMaterial();
  const geometry = new THREE.SphereGeometry(radius,32,24);
  const position = geometry.attributes.position;
  const color = new Float32Array(position.count*3);
  for (let i=0;i<position.count;i++) {
    const height = (position.getY(i)+radius)/(radius*2);
    const brightness = .75+.25*height;
    color.fill(brightness,i*3,i*3+3);
  }
  geometry.setAttribute('color',new THREE.BufferAttribute(color,3));
  assets = { geometry, faces:[closed,closed,closed,closed] };
  if (typeof Image === 'function') {
    const sheet = new Image();
    sheet.onload = () => { assets.faces = [0,1,2,3].map(frame => faceMaterial(sheet,frame)); };
    sheet.src = mouthSheet;
  }
  return assets;
}

export const verityVisual = {
  create() {
    const { geometry, faces } = sharedAssets();
    const root = new THREE.Group(), sphere = new THREE.Mesh(geometry,faces[0]);
    root.name = 'Verity';
    sphere.position.y = radius;
    const label = createNameTag('Verity',radius*2);
    root.add(sphere,label);
    return { root, sphere, label };
  },
  pose({ root,sphere }, mob, pose) {
    root.rotation.set(0,pose.yaw+pose.headYaw,0);
    const material = assets.faces[mob.mouthFrame] ?? assets.faces[0];
    if (sphere.userData.face !== material) {
      sphere.userData.face = material;
      sphere.material = material;
    }
    sphere.position.y = radius + (mob.companionSwing > 0 ? Math.sin(Math.PI * mob.companionSwing/6)*.08 : 0);
  },
};
