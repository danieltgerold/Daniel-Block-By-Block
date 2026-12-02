import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { ITEMS, PlayerInventory } from '../src/inventory.js';
import { TOOL_SPRITES } from '../src/tool-art.js';
import { texturePixels } from '../src/block-textures.js';
import { displayProfile } from '../src/item-display.js';
import { MODEL_SCALE, createEmptyHand, updateEmptyHand, createPlayerModel, animatePlayerModel, syncEquipment } from '../src/player-visuals.js';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
const rest={torsoYaw:0,headYaw:0,aimPitch:0,amount:0,phase:0,crouch:0,swingActive:false,swingProgress:0,equipHeight:1};
const examples=['diamond.sword','diamond.axe','diamond.shovel','bucket','oak.door','grass.block'];
const stack=id=>({id,count:1});

test('all 26 offline sprites register synchronously and preserve the supplied RGBA artwork exactly',()=>{
  assert.equal(Object.keys(TOOL_SPRITES).length,26);
  for(const [id,art] of Object.entries(TOOL_SPRITES)) {
    assert.ok(ITEMS.get(id).icon);assert.equal(ITEMS.get(id).maxStack,1);
    const expected=art.rows.flatMap(row=>[...row].flatMap(c=>art.palette[parseInt(c,36)].slice(1).match(/../g).map(n=>parseInt(n,16))));
    assert.deepEqual([...texturePixels(id)],expected);assert.equal(expected.length,1024);
  }
  // Digests of the user-supplied source pixels, independent of its conversion.
  for(const [id,digest] of [
    ['diamond.sword','b990e3883da59480cba929bf332ff54ea1bc75bfb410b3e53ec4c071b9424fbd'],
    ['diamond.axe','d5739c93e9007fc3522baa3f793c81e84184d70eb1e06c0130dabcdabce50a2e'],
    ['diamond.shovel','bc5519bbdf889b3e2f6e84b1aee4efba46d39fa54902f09c639e42a8fb4d74c6'],
    ['shears','74e73226b10c5325b18252510a9c85f6796c533ccbbbb34dd4afb98372966c7d'],
  ])assert.equal(createHash('sha256').update(texturePixels(id)).digest('hex'),digest);
});

test('sword, axe, shovel, bucket, door and block follow real arm ends in rear/front views, including both hands, size, walking, crouch and swing',()=>{
  const inventory=new PlayerInventory(),model=createPlayerModel();
  for(const id of examples) {
    inventory.slots[0]=inventory.slots[40]=stack(id);const profile=displayProfile(ITEMS.get(id));
    for(const size of [.5,1,2])for(const pose of [rest,{...rest,phase:2,amount:.8,crouch:1},{...rest,swingActive:true,swingProgress:.4}]) {
      let rear;
      for(const view of [1,2]) {
        animatePlayerModel(model,{x:2,y:4,z:-3,size},pose,view,inventory);syncEquipment(model,inventory);model.updateMatrixWorld(true);
        const matrices=[];
        for(const [name,arm,sign] of [['rightItem','Right Arm',1],['leftItem','Left Arm',-1]]) {
          const item=model.userData.equipment[name],joint=model.userData.joints[arm];
          assert.equal(item.parent,joint);assert.deepEqual(item.matrixWorld.elements,joint.matrixWorld.clone().multiply(item.matrix).elements);
          if(profile==='block') {
            assert.equal(item.geometry.type,'BoxGeometry');near(item.matrix.getMaxScaleOnAxis(),.3515625);
            if(pose===rest)assert.ok(new THREE.Vector3(0,1,0).transformDirection(item.matrixWorld).y>.98);
          } else {
            const palmPoint = profile === 'handheld' ? new THREE.Vector3(-5/16,-5/16,0) : new THREE.Vector3(0,-.35,0);
            const grip=palmPoint.applyMatrix4(item.matrix);
            near(grip.x,sign*MODEL_SCALE);
            assert.ok(grip.y>=-11*MODEL_SCALE&&grip.y<=-7*MODEL_SCALE,'within the end of the actual arm');
            assert.ok(Math.abs(grip.z)<=2*MODEL_SCALE+1e-8);
            near(new THREE.Vector3().setFromMatrixScale(item.matrixWorld).x,.9375*(profile==='handheld'?.85:.55)*size);
          }
          matrices.push([...item.matrixWorld.elements]);
        }
        if(view===1)rear=matrices;else assert.deepEqual(matrices,rear,'changing camera cannot change the grip');
        if(profile==='handheld'&&pose===rest) {
          const direction=new THREE.Vector3(1,1,0).transformDirection(model.userData.equipment.rightItem.matrixWorld);
          assert.ok(direction.z<-.7,'working end points ahead of the hand, never back toward the player');
        }
      }
    }
  }
});

test('flat items take a perspective pose at the screen edge and keep their equip/use/swing animation',()=>{
  const inventory=new PlayerInventory(),hand=createEmptyHand(16/9);
  for(const id of examples) {
    inventory.slots[0]=inventory.slots[40]=stack(id);const profile=displayProfile(ITEMS.get(id));updateEmptyHand(hand,rest,inventory);hand.scene.updateMatrixWorld(true);
    const right=hand.mainItem,left=hand.offhandItem;
    assert.equal(right.parent,hand.itemHands[0]);assert.equal(left.parent,hand.itemHands[1]);assert.equal(hand.rig.visible,false);
    assert.equal(hand.itemHands[0].children.length,1,'no second hand/model transform behind the item');
    if(profile!=='block') {
      for (const [mesh,sign] of [[right,1],[left,-1]]) {
        const pixels=texturePixels(ITEMS.get(id).texture),box=new THREE.Box3();
        for(let y=0;y<16;y++)for(let x=0;x<16;x++)if(pixels[(y*16+x)*4+3]>=128)for(const xx of [x,x+1])for(const yy of [y,y+1]) {
          const projected=new THREE.Vector3(xx/16-.5,.5-yy/16,0).applyMatrix4(mesh.matrixWorld).project(hand.camera);
          projected.x *= sign;
          box.expandByPoint(projected);
        }
        assert.ok(box.min.x>.3&&box.min.x<1&&box.max.y>-.8&&box.min.y<-.75,'the item stays at its own side and remains visible');
        assert.ok(mesh.matrixWorld.determinant()>0,'left-hand display must not reflect the mesh');
        if(id==='diamond.sword') {
          assert.ok(box.max.x>1&&box.max.y>.2&&box.max.y<.55,'sword blade rises along the outer edge and may extend past it');
          const tip = new THREE.Vector3(.44,.44,0).applyMatrix4(mesh.matrixWorld).project(hand.camera);
          const handle = new THREE.Vector3(-.3,-.3,0).applyMatrix4(mesh.matrixWorld).project(hand.camera);
          assert.ok((tip.x-handle.x)*sign>.15&&tip.y-handle.y>.9,'blade projects up and outward from the handle');
        }
      }
    }
    const local=right.matrix.clone(),initial=right.matrixWorld.clone();
    for(const pose of [{...rest,swingActive:true,swingProgress:.35},{...rest,equipHeight:.2},...(id==='bucket'?[{...rest,eating:true,eatAge:8}]:[])]) {
      updateEmptyHand(hand,pose,inventory);hand.scene.updateMatrixWorld(true);assert.ok(right.matrix.equals(local));assert.equal(right.matrixWorld.equals(initial),false);
    }
    updateEmptyHand(hand,rest,inventory);hand.scene.updateMatrixWorld(true);assert.ok(right.matrixWorld.equals(initial),'rest pose restores without accumulating offsets');
  }
  inventory.slots[0]=null;updateEmptyHand(hand,rest,inventory);assert.equal(hand.rig.visible,true);assert.equal(hand.itemHands[0].visible,false);
});
