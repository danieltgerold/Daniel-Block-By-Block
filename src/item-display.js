import * as THREE from 'three';

const radians = Math.PI / 180;
const renderScale = .9375;
const mirror = new THREE.Matrix4().makeScale(-1, 1, 1);
const armBasis = new THREE.Matrix4().makeScale(-1, -1, 1);
const firstPersonCache = new Map();
const thirdPersonCache = new Map();

// Java's current generated and handheld models share their first-person pose.
// Translations use model pixels. All of this game's item geometry is already centered.
const spriteFirst = { rotation: [0, -90, 25], translation: [1.13, 3.2, 1.13], scale: .68 };
const blockFirst = { rotation: [0, -45, 0], translation: [0, 0, 0], scale: .9375 };
const handheldThird = { rotation: [0, -90, 55], translation: [0, 4, .5], scale: .85 };
const spriteThird = { rotation: [0, 0, 0], translation: [0, 3, 1], scale: .55 };
// The grip is centered at pixel (6, 6) on every 16px bow frame.
const bowGrip = new THREE.Matrix4().makeTranslation(2 / 16, -2 / 16, 0);
// The source art puts the upper limb up-right and the arrow tip up-left.
// Stand the limbs upright and point the arrow along the game's local -Z.
const bowBasis = new THREE.Matrix4().makeRotationY(-Math.PI / 2)
  .multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 4));
const firstBowScale = new THREE.Matrix4().makeScale(.68, .68, .68);
const thirdBowScale = new THREE.Matrix4().makeScale(.75, .75, .75);
const bowAim = new THREE.Matrix4();
const bowAimWorld = new THREE.Matrix4();
const bowAimAngles = new THREE.Euler(0, 0, 0, 'YXZ');
const bowPalm = new THREE.Vector3();

export const displayProfile = item => item?.model !== 'flat' ? 'block'
  : item.id === 'bow' ? 'bow' : item.display === 'handheld' ? 'handheld' : 'item';

function rotation([x, y, z]) {
  return new THREE.Matrix4().makeRotationX(x * radians)
    .multiply(new THREE.Matrix4().makeRotationY(y * radians))
    .multiply(new THREE.Matrix4().makeRotationZ(z * radians));
}

function displayMatrix({ rotation: angles, translation: [x, y, z], scale }, sign = 1, explicitLeftPose = false) {
  // Handheld models specify opposite Y/Z angles for the left slot. Java's
  // left-hand transform flips them back. Generic sprites inherit the right pose.
  const angleSign = explicitLeftPose ? 1 : sign;
  return new THREE.Matrix4().makeTranslation(sign * x / 16, y / 16, z / 16)
    .multiply(rotation([angles[0], angleSign * angles[1], angleSign * angles[2]]))
    .scale(new THREE.Vector3(scale, scale, scale));
}

export function firstPersonItemTransform(profile, sign = 1, drawing = false) {
  const key = `${profile}:${sign}:${drawing}`;
  if (!firstPersonCache.has(key)) {
    const matrix = profile === 'block'
      ? new THREE.Matrix4().makeScale(.4, .4, .4).multiply(displayMatrix(blockFirst))
      : profile === 'bow'
        ? new THREE.Matrix4().makeRotationY(drawing ? 0 : sign * 34 * radians)
          .multiply(new THREE.Matrix4().makeRotationZ(sign * (drawing ? -8 : 22) * radians))
          .multiply(bowBasis).multiply(firstBowScale).multiply(bowGrip)
        : displayMatrix(spriteFirst, sign, profile === 'handheld');
    if (profile === 'block' && sign < 0) matrix.premultiply(mirror);
    firstPersonCache.set(key, matrix);
  }
  return firstPersonCache.get(key);
}

export function thirdPersonItemTransform(profile = 'block', sign = 1) {
  const key = `${profile}:${sign}`;
  if (profile === 'bow' && !thirdPersonCache.has(key)) {
    thirdPersonCache.set(key, setBowPalm(new THREE.Matrix4(), sign)
      .multiply(rotation([0, sign * 35, -sign * 12]))
      .multiply(bowBasis).multiply(thirdBowScale).multiply(bowGrip));
  }
  if (!thirdPersonCache.has(key)) {
    const matrix = new THREE.Matrix4().makeScale(renderScale, renderScale, renderScale)
      .multiply(armBasis).multiply(rotation([-90, 180, 0]))
      .multiply(new THREE.Matrix4().makeTranslation((profile === 'block' ? 1 : sign) / 16, 2 / 16, -10 / 16));
    if (profile === 'block') {
      matrix.multiply(new THREE.Matrix4().makeTranslation(0, 2.5 / 16, 0))
        .multiply(rotation([75, 45, 0])).scale(new THREE.Vector3(.375, .375, .375));
      if (sign < 0) matrix.premultiply(mirror);
    } else {
      const handheld = profile === 'handheld';
      matrix.multiply(displayMatrix(handheld ? handheldThird : spriteThird, sign, handheld));
    }
    thirdPersonCache.set(key, matrix);
  }
  return thirdPersonCache.get(key);
}

function setBowPalm(matrix, sign) {
  return matrix.makeTranslation(bowPalmPosition(sign, bowPalm));
}

export function bowPalmPosition(sign, target) {
  const unit = renderScale / 16;
  return target.set(sign * unit, -9 * unit, -1.7 * unit);
}

export function thirdPersonBowDrawTransform(matrix, sign, armQuaternion, yaw, pitch) {
  // Keep translation on the palm. Express body-space aim in the arm's frame
  // so walk, crouch and shoulder rotation can't turn the bow away from its target.
  bowAim.makeRotationFromQuaternion(armQuaternion).transpose()
    .multiply(bowAimWorld.makeRotationFromEuler(bowAimAngles.set(pitch, yaw, 0)));
  return setBowPalm(matrix, sign).multiply(bowAim).multiply(bowBasis)
    .multiply(thirdBowScale).multiply(bowGrip);
}
