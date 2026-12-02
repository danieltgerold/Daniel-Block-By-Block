import * as THREE from 'three';
import { animatePlayerModel, createPlayerModel, MODEL_SCALE, syncEquipment } from './player-visuals.js';
import { getFaceMaterial } from './block-assets.js';

const bones = new Map();
function bone(parent,name,size,offset,material) {
  const key = size.join(',');
  if (!bones.has(key)) {
    const geometry = new THREE.BoxGeometry(...size.map(n=>n*MODEL_SCALE));
    const shades = [.85,.85,1,.61,.76,.78], colors = [];
    for (const shade of shades) for (let i=0;i<4;i++) colors.push(shade,shade,shade);
    geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    bones.set(key,geometry);
  }
  const mesh = new THREE.Mesh(bones.get(key),material);
  mesh.name=name;
  mesh.position.fromArray(offset).multiplyScalar(MODEL_SCALE);
  parent.add(mesh);
}
const gear = { mainHand:{id:'bow',count:1}, slots:Array(40).fill(null) };
const skullFaces = Array.from({length:6},(_,i)=>i===5?'skeleton.skull.front':'skeleton.skull.side');
export const skeletonVisual = {
  create() {
    const root=createPlayerModel(undefined,false,{proceduralFace:false});
    root.name='Skeleton';
    const {joints,parts}=root.userData;
    const material=getFaceMaterial('skeleton.bone');
    for (const part of Object.values(parts)) part.visible=false;
    bone(joints.Head,'Skull',[8,8,8],[0,4,0],skullFaces.map(getFaceMaterial));
    bone(joints.Chest,'Spine',[2,10,2],[0,-5,1.05],material);
    for (const y of [-2,-4.6,-7.2]) {
      bone(joints.Chest,'Rib',[7.4,1.05,1.25],[0,y,-1.55],material);
      for (const sign of [-1,1]) bone(joints.Chest,'Rib side',[1.15,1.05,3.65],[sign*3.1,y,.5],material);
    }
    bone(joints.Chest,'Pelvis',[6.8,2.6,3],[0,-10.4,.05],material);
    for (const side of ['Left','Right']) {
      const sign=side==='Left'?-1:1;
      bone(joints[side+' Arm'],'Bone arm',[2,12,2],[sign,-4,0],material);
      bone(joints[side+' Leg'],'Shin',[2,12,2],[0,-6,0],material);
    }
    return {root,gear:{...gear,slots:gear.slots.slice()}};
  },
  pose(rig,mob,pose) {
    const animation={torsoYaw:pose.yaw,headYaw:pose.headYaw,aimPitch:pose.headPitch,phase:pose.phase,amount:pose.walkAmount,
      bowHand:mob.alive && pose.bowTicks>=0?1:0,bowTicks:pose.bowTicks,bowStage:mob.bowTicks,
      deathProgress:Math.min(1,pose.deathTicks/20)};
    animatePlayerModel(rig.root,pose,animation,1,rig.gear);
    rig.root.scale.y = mob.height/1.875;
    rig.gear.slots[36]=mob.helmet>0?{id:'iron.helmet',count:1}:null;
    syncEquipment(rig.root,mob.gear ?? rig.gear,animation);
  },
};
