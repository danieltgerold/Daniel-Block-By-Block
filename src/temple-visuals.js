import * as THREE from 'three';
import { verityVisual } from './verity-visuals.js';
import { createPlayerModel, animatePlayerModel } from './player-visuals.js';
import { applyPlayerSkin, createSkinTexture, updateSkinTexture, presetPixels } from './player-skin.js';
import { createNameTag } from './entity-name-tag.js';
let terryTexture;
function telegraph() {
  const ring=new THREE.Mesh(new THREE.RingGeometry(.86,1,48),new THREE.MeshBasicMaterial({color:0xffff55,side:THREE.DoubleSide,transparent:true,opacity:.85,depthWrite:false}));
  ring.rotation.x=-Math.PI/2;ring.position.y=.04;
  const cross=new THREE.Group();
  for(const angle of [0,Math.PI/2]) {
    const bar=new THREE.Mesh(new THREE.PlaneGeometry(2,20),ring.material);
    bar.rotation.x=-Math.PI/2;bar.rotation.z=angle;cross.add(bar);
  }
  ring.userData.cross=cross;
  return ring;
}
function signal(rig,mob) {
  const s=mob.bossState,ring=rig.ring;
  const cross=ring.userData.cross;
  if(!cross.parent)rig.root.add(cross);
  cross.visible=false;
  ring.visible=s?.phase==='windup'&&mob.alive;
  if(!ring.visible)return;
  const shock=s.kind==='wave',radius=shock?(mob.definition.id==='terry.boss'?5:3.5):1.5;
  ring.scale.setScalar(radius);
  const dx=shock?0:s.x-mob.x,dz=shock?0:s.z-mob.z,angle=rig.root.rotation.y;
  ring.position.set(dx*Math.cos(angle)-dz*Math.sin(angle),.04,dx*Math.sin(angle)+dz*Math.cos(angle));
  ring.material.color.setHex(s.ticks<10?0xff5555:0xffff55);
  if(s.kind==='cross') {
    cross.visible=true;ring.visible=false;cross.position.copy(ring.position);cross.rotation.y=-angle;
  }
}
const dispose=rig=>{rig.ring.geometry.dispose();for(const bar of rig.ring.userData.cross.children)bar.geometry.dispose();rig.ring.material.dispose();};
export const verityBossVisual={
  create() {
    const rig=verityVisual.create();
    rig.sphere.scale.setScalar(2);
    rig.label.removeFromParent();rig.label=createNameTag('Verity · Keeper of the Threshold',2,document);
    rig.ring=telegraph();rig.root.add(rig.label,rig.ring);return rig;
  },
  pose(rig,mob,pose) {verityVisual.pose(rig,mob,pose);rig.sphere.position.y=1;signal(rig,mob);},dispose,
};
export const terryBossVisual={
  create() {
    if(!terryTexture){terryTexture=createSkinTexture(document);updateSkinTexture(terryTexture,presetPixels('terry-davis'));}
    const root=new THREE.Group(),body=createPlayerModel(undefined,false,{proceduralFace:false});
    applyPlayerSkin(body,terryTexture);body.scale.setScalar(1.44);
    const label=createNameTag('Terry Davis · The Third Temple',2.7,document),ring=telegraph();
    root.add(body,label,ring);return {root,body,label,ring};
  },
  pose(rig,mob,pose) {
    animatePlayerModel(rig.body,pose,{torsoYaw:pose.yaw,aimPitch:pose.headPitch,headYaw:0,
      swingActive:mob.bossState?.phase==='windup',swingProgress:.5,phase:pose.phase,amount:pose.walkAmount,deathProgress:Math.min(1,pose.deathTicks/20)},1);
    signal(rig,mob);
  },dispose,
};
