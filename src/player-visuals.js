import * as THREE from 'three';
import { bowTexture, DRAW_TICKS } from './bow-use.js';
import { EATING_TICKS } from './food-use.js';
import { syncArmor } from './armor-visuals.js';
import { litMaterial } from './daylight-material.js';
import { MOVEMENT } from './movement.js';
import { swingCurves } from './player-animation.js';
import { ITEMS, ARMOR } from './inventory.js';
import { texturePixels } from './block-textures.js';
import { createSharedBlock, getItemGeometry } from './block-assets.js';
import { createItemMesh, setItemAppearance } from './item-assets.js';
import { bowPalmPosition, displayProfile, firstPersonItemTransform, thirdPersonBowDrawTransform, thirdPersonItemTransform } from './item-display.js';

export const MODEL_SCALE = 0.9375 / 16;
export const PLAYER_RENDER_SCALE = 0.9375;
export const THIRD_PERSON_DISTANCE = 4;
export const PLAYER_COLORS = Object.freeze({ Head: '#32f45d', Chest: '#ffe529',
  'Left Arm': '#ff3434', 'Right Arm': '#ff35da', 'Left Leg': '#285cff', 'Right Leg': '#16deff' });
export const PLAYER_PART_DIMENSIONS = Object.freeze({
  Head: [8,8,8], Chest: [8,12,4], 'Left Arm': [4,12,4], 'Right Arm': [4,12,4],
  'Left Leg': [4,12,4], 'Right Leg': [4,12,4],
});

function coloredBox(size, color) {
  const geometry = new THREE.BoxGeometry(...size);
  const normals = geometry.getAttribute('normal');
  const colors = [];
  for (let i = 0; i < normals.count; i++) {
    const shade = normals.getY(i) > 0 ? 1 : normals.getY(i) < 0 ? 0.6 : normals.getX(i) ? 0.85 : 0.72;
    colors.push(shade, shade, shade);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Mesh(geometry, litMaterial(new THREE.MeshBasicMaterial({ color, vertexColors: true, depthTest: true, depthWrite: true })));
}

function thirdPersonHeldBlock(handSign) {
  const item = createSharedBlock(1); // Centered unit cube; scale lives in the attachment matrix.
  item.matrixAutoUpdate = false;
  item.matrix.copy(thirdPersonItemTransform('block', handSign));
  item.userData.handSign = handSign; item.userData.displayProfile = 'block';
  item.matrixWorldNeedsUpdate = true;
  return item;
}

function addPlayerFace(head, undead) {
  // An original five-rectangle face on -Z, using no imported skins or artwork.
  function faceRect(w, h, x, y, color, layer = 0) {
    const rect = new THREE.Mesh(new THREE.PlaneGeometry(w * MODEL_SCALE, h * MODEL_SCALE), litMaterial(new THREE.MeshBasicMaterial({ color })));
    rect.rotation.y = Math.PI;
    rect.position.set(x * MODEL_SCALE, y * MODEL_SCALE, -4 * MODEL_SCALE - 0.001 - layer * 0.001);
    head.add(rect);
  }
  for (const x of [-1.8, 1.8]) {
    faceRect(1.8, 1.3, x, 1, undead ? '#38463e' : '#fffdf0');
    faceRect(0.7, 0.9, x + 0.2, 0.9, undead ? '#192721' : '#203346', 1);
  }
  faceRect(2.6, 0.4, 0, -1.5, '#264b38');
}

export function createPlayerModel(colors = PLAYER_COLORS, undead = false, { proceduralFace = true } = {}) {
  const model = new THREE.Group();
  model.name = 'Player';
  const parts = {}, joints = {};
  function part(name, center, pivot = center) {
    const joint = new THREE.Group();
    joint.name = `${name} Joint`;
    joint.position.fromArray(pivot).multiplyScalar(MODEL_SCALE);
    joint.rotation.order = 'YXZ';
    const mesh = coloredBox(PLAYER_PART_DIMENSIONS[name].map(n => n * MODEL_SCALE), colors[name]);
    mesh.name = name;
    mesh.position.set(...center.map((n, i) => (n - pivot[i]) * MODEL_SCALE));
    joint.add(mesh);
    model.add(joint);
    parts[name] = mesh;
    joints[name] = joint;
  }
  part('Head', [0, 28, 0], [0, 24, 0]);
  part('Chest', [0, 18, 0], [0, 24, 0]);
  // With forward -Z and right +X, negative X is the player's left.
  part('Left Arm', [-6, 18, 0], [-5, 22, 0]);
  part('Right Arm', [6, 18, 0], [5, 22, 0]);
  part('Left Leg', [-2, 6, 0], [-2, 12, 0]);
  part('Right Leg', [2, 6, 0], [2, 12, 0]);
  if (proceduralFace) addPlayerFace(parts.Head, undead);
  model.userData.faceDetails = [...parts.Head.children];
  model.userData.parts = parts;
  model.userData.joints = joints;
  const rightItem = thirdPersonHeldBlock(1), leftItem = thirdPersonHeldBlock(-1);
  rightItem.visible = leftItem.visible = false;
  joints['Right Arm'].add(rightItem); joints['Left Arm'].add(leftItem);
  model.userData.equipment = { rightItem, leftItem, armor: new Map() };
  return model;
}

const down = new THREE.Vector3(0,-1,0), armRotation = new THREE.Quaternion();
const bowHoldTarget = new THREE.Vector3(), bowPullTarget = new THREE.Vector3(), bowDirection = new THREE.Vector3();
function aimArm(joint, target, strength) {
  armRotation.setFromUnitVectors(down,target.sub(joint.position).normalize());
  joint.quaternion.slerp(armRotation,strength);
}
function useArmPose(joints, pose) {
  const mouth = new THREE.Vector3(0,1.5,-4.8).multiplyScalar(MODEL_SCALE)
    .applyQuaternion(joints.Head.quaternion).add(joints.Head.position);
  const { approach, bob } = eatMotion(pose);
  if (approach) {
    mouth.y += -.09 + bob*.035;
    aimArm(joints[pose.eatHand === -1 ? 'Left Arm' : 'Right Arm'],mouth,approach);
  }
  if (!pose.bowHand) return;
  const draw = THREE.MathUtils.clamp(pose.bowTicks / DRAW_TICKS, 0, 1);
  const sign = pose.bowHand, rightHand = sign > 0;
  const bowArm = joints[rightHand ? 'Right Arm' : 'Left Arm'];
  const pullArm = joints[rightHand ? 'Left Arm' : 'Right Arm'];
  // Reach forward with the bow arm, slightly in toward the center of the body.
  bowHoldTarget.set(-sign * .27, -.07, -1).applyQuaternion(joints.Head.quaternion).add(bowArm.position);
  aimArm(bowArm, bowHoldTarget, 1);
  // Draw the other hand back along the arrow, toward the moving string.
  playerLookDirection(pose.headYaw, pose.aimPitch, bowDirection);
  bowPalmPosition(sign, bowPullTarget).applyQuaternion(bowArm.quaternion).add(bowArm.position)
    .addScaledVector(bowDirection, -(.16 + .24 * draw));
  aimArm(pullArm, bowPullTarget, 1);
}
function eatMotion(pose, hand = pose.eatHand ?? 1) {
  if (hand !== (pose.eatHand ?? 1)) return { approach: 0, bob: 0 };
  const weight = pose.eatWeight ?? (pose.eating ? 1 : 0);
  const remaining = Math.max(0,EATING_TICKS-(pose.eatAge ?? 0)), ratio = remaining/EATING_TICKS;
  return { approach:(1-ratio**27)*weight,
    bob:ratio<.8 && !pose.drinking ? Math.abs(Math.cos(remaining*Math.PI/4))*weight : 0 };
}

export function animatePlayerModel(model, feet, pose, cameraMode = 0, inventory = null) {
  model.scale.setScalar(feet.size ?? 1);
  model.position.set(feet.x, feet.y, feet.z);
  if (pose.seated) model.position.y -= 12 * MODEL_SCALE * (feet.size ?? 1);
  model.rotation.set(0, pose.torsoYaw, 0);
  const deathAngle = (pose.deathProgress??0)*Math.PI/2;
  model.rotation.z = deathAngle;
  model.position.y += Math.sin(deathAngle)*8*MODEL_SCALE*(feet.size??1);
  model.visible = cameraMode !== 0;
  const j = model.userData.joints;
  j.Head.visible = cameraMode !== 0;
  j['Right Arm'].visible = cameraMode !== 0;
  const s = Math.cos(pose.phase * 0.6662) * pose.amount;
  // Held-item base pose in MC coordinates, before crouch and attack offsets.
  // The base yaw is zero; the action yaw below is layered on afterward.
  const rightWalkMC = inventory?.mainHand ? s * .5 - Math.PI / 10 : s;
  const leftWalkMC = inventory?.offhand ? -s * .5 - Math.PI / 10 : -s;
  const c = pose.crouch ?? 0;
  const p = pose.swingActive ? pose.swingProgress : 0;
  const rightSwing = pose.swingHand !== -1;
  const t = pose.swingActive ? (rightSwing ? .20 : -.20) * Math.sin(2 * Math.PI * Math.sqrt(p)) : 0;
  const headPitchMC = -pose.aimPitch;
  const u = 1 - (1 - p) ** 4;
  const attack = pose.swingActive ? 1.2 * Math.sin(Math.PI * u)
    + 0.75 * Math.sin(Math.PI * p) * (0.7 - headPitchMC) : 0;
  // Build in MC (+Y down, right shoulder -X), then convert X/Y rotations once.
  j.Chest.position.set(0, (24 - 3.2 * c) * MODEL_SCALE, 0);
  j.Chest.rotation.set(-0.5 * c, -t, 0);
  j.Head.position.set(0, (24 - 4.2 * c) * MODEL_SCALE, 0);
  j.Head.rotation.set(pose.aimPitch, pose.headYaw, 0);
  j['Right Arm'].position.set(5 * Math.cos(t) * MODEL_SCALE, (22 - 3.2 * c) * MODEL_SCALE, 5 * Math.sin(t) * MODEL_SCALE);
  j['Left Arm'].position.set(-5 * Math.cos(t) * MODEL_SCALE, (22 - 3.2 * c) * MODEL_SCALE, -5 * Math.sin(t) * MODEL_SCALE);
  const roll = .4 * Math.sin(Math.PI * p);
  j['Right Arm'].rotation.set(-(rightWalkMC + .4 * c - (rightSwing ? attack : t)), -(rightSwing ? 3 : 1) * t, rightSwing ? -roll : 0);
  j['Left Arm'].rotation.set(-(leftWalkMC + .4 * c + (rightSwing ? t : -attack)), -(rightSwing ? 1 : 3) * t, rightSwing ? 0 : roll);
  j['Right Leg'].position.set(2 * MODEL_SCALE, 12 * MODEL_SCALE, 4 * c * MODEL_SCALE);
  j['Left Leg'].position.set(-2 * MODEL_SCALE, 12 * MODEL_SCALE, 4 * c * MODEL_SCALE);
  j['Right Leg'].rotation.set(pose.seated ? Math.PI / 2 : 1.4 * s, 0, 0);
  j['Left Leg'].rotation.set(pose.seated ? Math.PI / 2 : -1.4 * s, 0, 0);
  if (pose.eating || pose.eatWeight || pose.bowHand) useArmPose(j,pose);
}
export function nextCameraMode(mode, repeat = false) {
  return repeat ? mode : (mode + 1) % 3;
}

export function playerLookDirection(yaw, pitch, result = new THREE.Vector3()) {
  return result.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
}

const headTarget = new THREE.Vector3();
const forward = new THREE.Vector3();
const path = new THREE.Vector3();
export function updatePlayerCamera(camera, mode, feet, yaw, pitch, world = null) {
  headTarget.set(feet.x, feet.y + (feet.eyeHeight ?? feet.eyeOffset ?? MOVEMENT.eyeHeight * (feet.size ?? 1)), feet.z);
  camera.position.copy(headTarget);
  camera.rotation.order = 'YXZ';
  if (mode === 0) {
    camera.rotation.set(pitch, yaw, 0);
    return 0;
  }
  playerLookDirection(yaw, pitch, forward);
  const size = feet.size ?? 1;
  const distance = THIRD_PERSON_DISTANCE * size;
  path.copy(forward).multiplyScalar(mode === 1 ? -distance : distance);
  const fraction = world ? world.sweepBox(headTarget, path, 0.1 * size) : 1;
  camera.position.addScaledVector(path, fraction);
  camera.rotation.set(mode === 2 ? -pitch : pitch, mode === 2 ? yaw + Math.PI : yaw, 0);
  return distance * fraction;
}

export function createEmptyHand(aspect = 1) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, aspect, 0.01, 10);
  const rig = new THREE.Group();
  rig.name = 'First Person Right Arm';
  const arm = coloredBox([4, 12, 4].map(n => n * MODEL_SCALE), PLAYER_COLORS['Right Arm']);
  arm.name = 'Right Arm';
  // The stock first-person alignment points +Y away from the viewer. Turn
  // the Y-up sleeve so its lower end (the wrist) leads into the scene.
  arm.rotation.x = Math.PI;
  arm.position.y = 10 * MODEL_SCALE;
  rig.add(arm);
  rig.userData.parts = { 'Right Arm':arm };
  const addFrame = child => {
    const frame = new THREE.Group();
    frame.matrixAutoUpdate = false;
    frame.add(child);
    scene.add(frame);
    return frame;
  };
  const hand = { scene, camera, rig, arm, armFrame:addFrame(rig) };
  hand.mainItem = createBlockItem(); hand.offhandItem = createBlockItem();
  hand.mainItem.userData.displayContext = hand.offhandItem.userData.displayContext = 'firstperson';
  hand.mainItem.visible = hand.offhandItem.visible = false;
  hand.equipHeight = 1;
  // One animation parent per hand, shared by every held-item profile.
  // Empty-hand rendering remains on its existing independent rig.
  hand.itemHands = [hand.mainItem, hand.offhandItem].map((item, i) => {
    const wrist = new THREE.Group(); wrist.name = i === 0 ? 'Main Hand Item Frame' : 'Offhand Item Frame';
    wrist.matrixAutoUpdate = false; wrist.visible = false; wrist.add(item); return wrist;
  });
  hand.layoutFrames = hand.itemHands.map(addFrame);
  updateEmptyHand(hand, { swingActive: false, swingProgress: 0 });
  return hand;
}

const fixedArmAlignment = new THREE.Matrix4().makeTranslation(-1, 3.6, 3.5)
  .multiply(new THREE.Matrix4().makeRotationZ(120 * Math.PI / 180))
  .multiply(new THREE.Matrix4().makeRotationX(200 * Math.PI / 180))
  .multiply(new THREE.Matrix4().makeRotationY(-135 * Math.PI / 180))
  .multiply(new THREE.Matrix4().makeTranslation(5.6, 0, 0));
const handRotation = new THREE.Matrix4(), eatingTransform = new THREE.Matrix4();
const handMirror = new THREE.Matrix4().makeScale(-1, 1, 1);
const foodScale = new THREE.Vector3();
function updateHeldItemFrame(frame, profile, sign, pose, equipHeight) {
  const swing = pose.swingActive && (pose.swingHand ?? 1) === sign;
  const p = swing ? pose.swingProgress : 0;
  const { inward: q, vertical: r, reach: a } = swingCurves(p, swing);
  const b = Math.sin(Math.PI * p * p);
  frame.matrix.makeTranslation(.56 - .4 * q, -.52 + .2 * r - .6 * (1 - equipHeight), -.72 - .2 * a)
    .multiply(handRotation.makeRotationY((45 - 20 * b) * Math.PI / 180))
    .multiply(handRotation.makeRotationZ(-20 * q * Math.PI / 180)).multiply(handRotation.makeRotationX(-80 * q * Math.PI / 180));
  // The modern swing returns to an unrotated camera frame at rest. The
  // established block pose uses the original frame and model settings.
  if (profile !== 'block') frame.matrix.multiply(handRotation.makeRotationY(-Math.PI / 4));
  const { approach, bob } = eatMotion(pose, sign);
  if (approach || bob) {
    frame.matrix.premultiply(eatingTransform.makeTranslation(-.54*approach,.06*approach+.026*bob,.045*approach));
    frame.matrix.multiply(handRotation.makeRotationY(.95*approach));
  }
  if (profile === 'bow') {
    if (pose.bowHand === sign) {
      const draw = THREE.MathUtils.clamp(pose.bowTicks / DRAW_TICKS, 0, 1);
      frame.matrix.makeTranslation(.29 - .06 * draw, -.29 + .11 * draw, -.88 + .07 * draw);
    } else {
      frame.matrix.premultiply(eatingTransform.makeTranslation(-.02, .06, -.1));
    }
  }
  // Reflect the hand's motion. The flat item's own left-hand pose is selected
  // separately, without reflecting the sprite geometry.
  if (sign < 0) frame.matrix.premultiply(handMirror).multiply(handMirror);
  frame.position.setFromMatrixPosition(frame.matrix); frame.matrixWorldNeedsUpdate = true;
}
function emptyArmMatrix(matrix, pose, equipHeight) {
  const swing = pose.swingActive && pose.swingHand !== -1;
  const p = swing ? pose.swingProgress : 0;
  const { inward: q, vertical: r, reach: a } = swingCurves(p, swing);
  return matrix.makeTranslation(.64-.30*q,-.60+.40*r-.6*(1-equipHeight),-.72-.40*a)
    .multiply(handRotation.makeRotationY((45+70*q)*Math.PI/180))
    .multiply(handRotation.makeRotationZ(-20*Math.sin(Math.PI*p*p)*Math.PI/180))
    .multiply(fixedArmAlignment);
}

function heldItemMatrix(matrix, item, profile, sign, pulling, pose) {
  matrix.copy(firstPersonItemTransform(profile,sign,pulling));
  if (item?.food) matrix.scale(foodScale.setScalar(1-.26*eatMotion(pose,sign).approach));
  return matrix;
}

const envelopes = new Map();
const halfFovTangent = Math.tan(70*Math.PI/360);
const layoutPoint = new THREE.Vector3();
const layoutMatrix = new THREE.Matrix4();

function itemCorners(item, texture) {
  if (item.model !== 'flat') {
    const attributes = getItemGeometry(1,item.id).getAttribute('position');
    return Array.from({length:attributes.count},(_,i)=>new THREE.Vector3().fromBufferAttribute(attributes,i));
  }
  const pixels = texturePixels(texture ?? item.texture), points = new Set();
  for (let y=0;y<16;y++) for (let x=0;x<16;x++) {
    if (pixels[(y*16+x)*4+3]<128) continue;
    for (const offset of [0,1,17,18]) points.add(y*17+x+offset);
  }
  const depths = item.spriteDepth===0 ? [0] : [-1/32,1/32];
  return [...points].flatMap(i=>depths.map(z=>new THREE.Vector3(i%17/16-.5,.5-Math.floor(i/17)/16,z)));
}

function extendEnvelope(bounds, corners, matrix) {
  for (const corner of corners) {
    const {x,y,z}=layoutPoint.copy(corner).applyMatrix4(matrix);
    if (z<-.01) bounds.expandByPoint(layoutPoint.set(x/(-z*halfFovTangent),y/(-z*halfFovTangent),0));
  }
}

function itemEnvelope(id, sign) {
  const key=id+'/'+sign;
  if (envelopes.has(key)) return envelopes.get(key);
  const item=ITEMS.get(id), profile=displayProfile(item), bounds=new THREE.Box3();
  const frame={matrix:new THREE.Matrix4(),position:new THREE.Vector3()};
  const corners=itemCorners(item);
  function include(pose, variant = corners) {
    const pulling=pose.bowHand===sign;
    updateHeldItemFrame(frame,profile,sign,pose,1);
    heldItemMatrix(layoutMatrix,item,profile,sign,pulling,pose).premultiply(frame.matrix);
    extendEnvelope(bounds,variant,layoutMatrix);
  }
  include({});
  for (let i=1;i<32;i++) include({swingActive:true,swingHand:sign,swingProgress:(i/32)**2});
  if (profile==='bow') {
    const stages=new Map();
    for (let age=0;age<=DRAW_TICKS;age++) {
      const texture=bowTexture(age);
      if (!stages.has(texture)) stages.set(texture,itemCorners(item,texture));
      include({bowHand:sign,bowTicks:age},stages.get(texture));
    }
  }
  if (item.food) for (let age=0;age<=EATING_TICKS;age++) include({eating:true,eatHand:sign,eatAge:age});
  envelopes.set(key,bounds);
  return bounds;
}

function wristEnvelope(arm) {
  const bounds=new THREE.Box3(), corners=[];
  for (const x of [-2,2]) for (const z of [-2,2]) corners.push(new THREE.Vector3(x,-6,z).multiplyScalar(MODEL_SCALE));
  arm.updateMatrix();
  for (let i=0;i<=32;i++) {
    emptyArmMatrix(layoutMatrix,{swingActive:i>0,swingProgress:(i/32)**2},1).multiply(arm.matrix);
    extendEnvelope(bounds,corners,layoutMatrix);
  }
  return bounds;
}

export function sizeFirstPersonView(hand, width, height, bottomInset) {
  if (!(width>0 && height>0)) return;
  const aspect=width/height;
  if (hand.camera.aspect!==aspect) {
    hand.camera.aspect=aspect;
    hand.camera.updateProjectionMatrix();
  }
  // Widescreen keeps the original framing. Transition into fitted screen
  // space before the canvas reaches a compact width, height or aspect ratio.
  const blend=THREE.MathUtils.clamp(Math.max((1.72-aspect)/.12,(940-width)/100,(560-height)/80),0,1);
  const previous=hand.layout;
  if (previous?.width===width && previous.height===height && previous.bottomInset===bottomInset) return;
  hand.layout={width,height,aspect,bottomInset,blend};
}
const fittedOffset = (low,high,min,max,scale) => THREE.MathUtils.clamp(0,low-min*scale,high-max*scale);

function layoutHand(frame, layout, id, sign, arm = null) {
  if (frame.userData.layout===layout && frame.userData.item===id) return;
  frame.userData.layout=layout;
  frame.userData.item=id;
  frame.matrix.identity();
  if (layout?.blend) {
    const bounds=arm ? (arm.userData.wristEnvelope ??= wristEnvelope(arm)) : itemEnvelope(id,sign);
    const {width,height,aspect,bottomInset,blend}=layout;
    const gap=Math.min(.15,30/width), edge=Math.max(.25,1-24/width);
    const low=sign===1 ? gap : -edge, high=sign===1 ? edge : -gap;
    const top=Math.max(.25,1-24/height), bottom=Math.min(top-.18,-1+2*(arm ? 8 : bottomInset)/height);
    const left=bounds.min.x/aspect, right=bounds.max.x/aspect;
    const scale=Math.min(1,(high-low)/(right-left),(top-bottom)/(bounds.max.y-bounds.min.y));
    const x=fittedOffset(low,high,left,right,scale)*blend;
    const y=(bottom-bounds.min.y*scale)*blend;
    const size=THREE.MathUtils.lerp(1,scale,blend);
    // Translate by depth to make a constant screen offset under perspective.
    // The projection is scaled uniformly in X/Y while the grip and depth stay intact.
    frame.matrix.set(size,0,-x*aspect*halfFovTangent,0, 0,size,-y*halfFovTangent,0, 0,0,1,0, 0,0,0,1);
  }
  frame.matrixWorldNeedsUpdate=true;
}

export function updateEmptyHand(hand, pose, inventory = null) {
  const equipHeight = pose.equipHeight ?? hand.equipHeight;
  hand.rig.matrixAutoUpdate = false;
  emptyArmMatrix(hand.rig.matrix,pose,equipHeight);
  hand.rig.matrixWorldNeedsUpdate = true;
  const main = pose.equipInitialized ? pose.equippedItem : inventory?.mainHand;
  const offhand = pose.offhandEquipInitialized ? pose.offhandEquippedItem : inventory?.offhand;
  const held = [main, offhand];
  hand.rig.visible = !main && !pose.bowHand;
  if (hand.rig.visible) layoutHand(hand.armFrame,hand.layout,'arm',1,hand.arm);
  for (const [i, mesh] of [hand.mainItem, hand.offhandItem].entries()) {
    const sign = i === 0 ? 1 : -1;
    const stack = pose.bowHand === sign ? (i === 0 ? inventory?.mainHand : inventory?.offhand) : held[i];
    const frame = hand.itemHands[i], id = typeof stack === 'string' ? stack : stack?.id;
    frame.visible = mesh.visible = Boolean(id) && (!pose.bowHand || pose.bowHand === sign);
    if (!frame.visible) continue;
    const profile = displayProfile(ITEMS.get(id));
    const pulling = id === 'bow' && pose.bowHand === sign;
    setItemAppearance(mesh,id,pulling ? bowTexture(pose.bowStage ?? pose.bowTicks) : null);
    mesh.matrixAutoUpdate = false;
    heldItemMatrix(mesh.matrix,ITEMS.get(id),profile,sign,pulling,pose);
    layoutHand(hand.layoutFrames[i],hand.layout,id,sign);
    mesh.userData.displayProfile = profile; mesh.matrixWorldNeedsUpdate = true;
    updateHeldItemFrame(frame, profile, sign, pose, i === 0 ? equipHeight : pose.offhandEquipHeight ?? 1);
  }
}

export const createBlockItem = (size = .375, id = 'dirt') => createItemMesh(size, id);

export function syncEquipment(model, inventory, pose = {}) {
  const equipment = model.userData.equipment;
  equipment.rightItem.visible = Boolean(inventory.mainHand);
  equipment.leftItem.visible = Boolean(inventory.offhand);
  for (const [mesh, stack] of [[equipment.rightItem, inventory.mainHand], [equipment.leftItem, inventory.offhand]]) if (stack) {
    const profile = displayProfile(ITEMS.get(stack.id));
    const pulling = stack.id === 'bow' && pose.bowHand === mesh.userData.handSign;
    setItemAppearance(mesh,stack.id,pulling ? bowTexture(pose.bowStage ?? pose.bowTicks) : null);
    if (pulling) {
      thirdPersonBowDrawTransform(mesh.matrix, mesh.userData.handSign, mesh.parent.quaternion, pose.headYaw, pose.aimPitch);
      mesh.matrixWorldNeedsUpdate = true;
    } else if (profile === 'bow' || mesh.userData.displayProfile !== profile) {
      mesh.matrix.copy(thirdPersonItemTransform(profile, mesh.userData.handSign));
      mesh.matrixWorldNeedsUpdate = true;
    }
    mesh.userData.displayProfile = profile;
  }
  const pumpkin = inventory.slots[36]?.id === 'carved.pumpkin';
  if (pumpkin && !equipment.pumpkin) {
    equipment.pumpkin=createItemMesh(.56,'carved.pumpkin');
    equipment.pumpkin.position.y=4*MODEL_SCALE;
    model.userData.joints.Head.add(equipment.pumpkin);
  }
  if (equipment.pumpkin) equipment.pumpkin.visible=pumpkin;
  ARMOR.forEach((slot, index) => {
    const stack = inventory.slots[36 + index];
    syncArmor(model, slot, index === 0 && pumpkin ? null : ITEMS.get(stack?.id), MODEL_SCALE, stack?.color);
  });
}
export function renderPlayerScene(renderer, scene, camera, hand, mode, sky = null, overlay = null) {
  const autoClear = renderer.autoClear;
  renderer.autoClear = false;
  renderer.clear();
  if (sky) renderer.render(sky, camera);
  renderer.render(scene, camera);
  if (mode === 0) {
    if (hand) {
      renderer.clearDepth();
      renderer.render(hand.scene, hand.camera);
    }
    if (overlay) renderer.render(overlay.scene, overlay.camera);
  }
  renderer.autoClear = autoClear;
}
