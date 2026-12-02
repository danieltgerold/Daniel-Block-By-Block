import * as THREE from 'three';
import { animalBoxGeometry, createAnimalAtlas } from './animal-atlas.js';
import { WILDLANDS_MOB_TILES } from './wildlands-art.js';
import { litMaterial } from './daylight-material.js';
import { getFaceTexture } from './block-assets.js';
import { createItemMesh, setItemAppearance } from './item-assets.js';

const px=1/16;
let atlas, skin;
const geometry=new Map(), eyes=new Map();
function part(parent,size,at,tiles) {
  atlas ??= createAnimalAtlas(WILDLANDS_MOB_TILES);
  // Voxel lighting shades the atlas without Three.js scene lights.
  skin ??= litMaterial(new THREE.MeshBasicMaterial({map:atlas.texture,vertexColors:true}));
  const key=[...size,tiles].join(':');
  if (!geometry.has(key)) geometry.set(key,animalBoxGeometry(...size,tiles,atlas));
  const mesh=new THREE.Mesh(geometry.get(key),skin);
  mesh.position.set(...at.map(n=>n*px)); parent.add(mesh);
  return mesh;
}
function joint(parent,x,y,z) {
  const group=new THREE.Group(); group.rotation.order='YXZ'; group.position.set(x*px,y*px,z*px); parent.add(group); return group;
}
const headTiles = (shell,front) => [shell,shell,shell,shell,shell,front];
function emissive(head,id) {
  if (!eyes.has(id)) eyes.set(id,{geometry:new THREE.PlaneGeometry(.5,.5),material:new THREE.MeshBasicMaterial({map:getFaceTexture(id),alphaTest:.5,toneMapped:false,side:THREE.DoubleSide})});
  const {geometry,material}=eyes.get(id), mask=new THREE.Mesh(geometry,material);
  mask.position.z=-.251; head.add(mask); return mask;
}
function poseRoot(root,head,pose) {
  root.rotation.set(0,pose.yaw,Math.min(pose.deathTicks/20,1)*1.5);
  head.rotation.set(pose.headPitch,pose.headYaw,0,'YXZ');
}

function chickenHead(parent,baby) {
  const group = joint(parent,0,0,0);
  if (baby) group.scale.setScalar(1.25);
  const side = baby ? 'chick.body' : 'chicken.head.side';
  const front = baby ? 'chick.head.front' : 'chicken.head.front';
  part(group,[4,6,3],[0,3,-.5],headTiles(side,front));
  part(group,[4,2,2],[0,3,-3],'chicken.beak');
  part(group,[2,2,2],[0,1,-2],'chicken.wattle');
  return group;
}
export const chickenVisual = {
  create() {
    const root = new THREE.Group();
    // Model pixels are measured from the soles, with the beak pointing along -Z.
    const head = joint(root,0,9,-4);
    const adult = [chickenHead(head,false), part(root,[6,6,8],[0,8,0],'chicken.body')];
    const chick = [chickenHead(head,true), part(root,[6,6,8],[0,8,0],'chick.body')];
    const wings = [], legs = [];
    for (const side of [-1,1]) {
      const wing = joint(root,side*4,11,0);
      const wingCenter = [-side*.5,-2,0];
      adult.push(part(wing,[1,4,6],wingCenter,'chicken.wing'));
      chick.push(part(wing,[1,4,6],wingCenter,'chick.body'));
      wings.push(wing);
      const leg = joint(root,side*1.5,5,1);
      // Model the visible shin and foot inside the original leg's 3×5×3 envelope.
      part(leg,[1,4,1],[0,-2,-.5],'chicken.leg');
      part(leg,[3,1,3],[0,-4.5,-1.5],'chicken.leg');
      legs.push(leg);
    }
    return {root,head,adult,chick,wings,legs};
  },
  pose(rig,mob,pose) {
    poseRoot(rig.root,rig.head,pose);
    rig.root.scale.setScalar(mob.baby ? .5 : 1);
    for (const part of rig.adult) part.visible = !mob.baby;
    for (const part of rig.chick) part.visible = mob.baby;
    const swing=Math.cos(pose.phase*.6662)*1.4*pose.walkAmount;
    rig.legs[0].rotation.x=swing; rig.legs[1].rotation.x=-swing;
    const flap=mob.grounded || mob.riding?0:.35+Math.abs(Math.sin(pose.tick*.65))*.85;
    rig.wings[0].rotation.z=-flap; rig.wings[1].rotation.z=flap;
  },
};
export const spiderVisual = {
  create() {
    const root=new THREE.Group(), head=joint(root,0,8,-6);
    const skinHead=part(head,[8,8,8],[0,0,0],headTiles('spider.head.shell','spider.head.front'));
    const mask=emissive(head,'spider.eyes'), torso=part(root,[6,6,6],[0,8,0],'spider.thorax');
    const belly=part(root,[10,8,12],[0,8,7],'spider.abdomen');
    const legs=[];
    for (const side of [-1,1]) for (let i=0;i<4;i++) {
      const leg=joint(root,3*side,8,-4+i*2.5); part(leg,[16,2,2],[8*side,0,0],'spider.leg'); legs.push({leg,side,i});
    }
    return {root,head,body:[skinHead,torso,belly,...legs.map(({leg})=>leg)],mask,legs};
  },
  pose(rig,mob,pose) {
    poseRoot(rig.root,rig.head,pose);
    for (const mesh of rig.body) mesh.visible=mob.effect!=='invisibility';
    for (const {leg,side,i} of rig.legs) {
      const phase=pose.phase*.67+i*Math.PI+(side>0?Math.PI:0);
      leg.rotation.y=side*(.65-i*.43+Math.cos(phase)*.26*pose.walkAmount);
      leg.rotation.z=side*(-.44+Math.sin(phase)*.22*pose.walkAmount);
    }
  },
};
export const endermanVisual = {
  create() {
    const root=new THREE.Group(), head=joint(root,0,42,0);
    const neutralFace = part(head,[8,8,8],[0,0,0],headTiles('enderman.head.shell','enderman.head.front'));
    const angryFace = part(head,[8,8,8],[0,0,0],headTiles('enderman.head.shell','enderman.head.angry'));
    angryFace.visible = false;
    emissive(head,'enderman.eyes');
    const shoulders = joint(root,0,0,0);
    part(shoulders,[8,12,4],[0,33,0],'enderman.torso');
    const arms=[],legs=[];
    for (const side of [-1,1]) {
      const arm=joint(shoulders,side*5,38,0); part(arm,[2,30,2],[0,-15,0],'enderman.limb'); arms.push(arm);
      const leg=joint(root,side*2,30,0); part(leg,[2,30,2],[0,-15,0],'enderman.limb'); legs.push(leg);
    }
    const held=createItemMesh(.46,'dirt'); held.position.set(0,1.47,-.5); shoulders.add(held);
    return {root,head,neutralFace,angryFace,shoulders,arms,legs,held};
  },
  pose(rig,mob,pose) {
    poseRoot(rig.root,rig.head,pose);
    rig.neutralFace.visible = !mob.angry;
    rig.angryFace.visible = Boolean(mob.angry);
    rig.head.position.set(mob.angry?Math.sin(pose.tick*19)*.024:0,(42+(mob.angry?5:0))*px,0);
    const clamp = THREE.MathUtils.clamp;
    const swing = clamp(Math.cos(pose.phase*.6662)*pose.walkAmount*.7,-.4,.4);
    rig.legs[0].rotation.x=swing; rig.legs[1].rotation.x=-swing;
    const progress = mob.alive && pose.attackPose > 0 ? clamp(1 - pose.attackPose / mob.definition.swingTicks,0,1) : 0;
    const twist = .2 * Math.sin(2 * Math.PI * Math.sqrt(progress));
    const arc = Math.sin(Math.PI * progress);
    const reach = 1.2 * Math.sin(Math.PI * (1 - (1 - progress) ** 4)) + .75 * arc * (.7 + pose.headPitch);
    rig.shoulders.rotation.y = -twist;
    const [leftArm,rightArm] = rig.arms;
    // A carried block follows both shoulders, using the carry pose during a hit.
    leftArm.rotation.set(mob.carried ? 1.16 : clamp(-swing + twist*.5,-.4,.4),0,0);
    rightArm.rotation.set(mob.carried ? 1.16 : clamp(swing + reach*.5,-.4,.4),mob.carried ? 0 : -2*twist,mob.carried ? 0 : -.4*arc);
    rig.held.visible=Boolean(mob.carried);
    if (mob.carried) {
      setItemAppearance(rig.held,mob.carried.id);
      rig.held.rotation.y=-['north','east','south','west'].indexOf(mob.carried.state?.facing??'north')*Math.PI/2;
    }
  },
};
