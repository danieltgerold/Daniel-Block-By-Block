const TAU = Math.PI * 2;
export const SWING_TICKS = 6;
export const wrapAngle = angle => ((angle + Math.PI) % TAU + TAU) % TAU - Math.PI;
export const angleDifference = (from, to) => wrapAngle(to - from);
export const lerpAngle = (from, to, alpha) => wrapAngle(from + angleDifference(from, to) * alpha);

export function createPlayerAnimation(aimYaw = 0, aimPitch = 0) {
  return { amount: 0, phase: 0, aimYaw, aimPitch, torsoYaw: aimYaw,
    swingAge: -1, swingHand: 1, swingSerial: 0, swingStartedThisTick: false, crouch: 0,
    equipInitialized: false, equippedItem: null, equipHeight: 1,
    offhandEquipInitialized: false, offhandEquippedItem: null, offhandEquipHeight: 1,
    eating: false, eatHand: 1, eatAge: 0, eatRecovery: 0, recoveryAge: 0, drinking: false, bowHand: 0, bowTicks: -1 };
}

// Identity excludes stack count: dropping one from a stack only swings it.
function tickEquip(state, stack, initialized, equipped, height) {
  const target = stack?.id ?? null;
  if (!state[initialized]) {
    state[equipped] = target;
    state[initialized] = true;
  }
  if (state[equipped] !== target) {
    state[height] = Math.max(0, state[height] - .4);
    if (state[height] < .1) state[equipped] = target;
  } else state[height] = Math.min(1, state[height] + .4);
}

export function tickHeldItemAnimation(state, mainHand, offhand) {
  tickEquip(state, mainHand, 'equipInitialized', 'equippedItem', 'equipHeight');
  tickEquip(state, offhand, 'offhandEquipInitialized', 'offhandEquippedItem', 'offhandEquipHeight');
}

export function tickPlayerAnimation(state, { dx = 0, dz = 0, aimYaw = state.aimYaw,
  aimPitch = state.aimPitch, swing = false, mining = false, crouching = false } = {}) {
  state.crouch = crouching ? 1 : 0;
  state.eatRecovery = Math.max(0,(state.eatRecovery ?? 0)-1);
  const distance = Math.hypot(dx, dz);
  state.amount += (Math.min(4 * distance, 1) - state.amount) * 0.4;
  state.phase += state.amount;
  state.aimYaw = wrapAngle(aimYaw);
  state.aimPitch = aimPitch;
  state.swingStartedThisTick = false;
  if (state.swingAge >= 0 && ++state.swingAge >= SWING_TICKS) state.swingAge = -1;
  const hand = swing === -1 ? -1 : 1;
  if ((swing || mining) && (state.swingAge < 0 || state.swingAge >= 3 || state.swingHand !== hand)) {
    state.swingAge = 0;
    state.swingHand = hand;
    state.swingSerial++;
    state.swingStartedThisTick = true;
  }
  let target = state.torsoYaw;
  if (distance > 0.05) {
    target = Math.atan2(-dx, -dz); // Game forward is -Z, right is +X.
    if (Math.abs(angleDifference(state.aimYaw, target)) > 95 * Math.PI / 180) target = wrapAngle(target + Math.PI);
  }
  if (state.swingAge >= 0) target = state.aimYaw;
  state.torsoYaw = lerpAngle(state.torsoYaw, target, 0.3);
  const headYaw = angleDifference(state.torsoYaw, state.aimYaw);
  const limit = 50 * Math.PI / 180;
  if (Math.abs(headYaw) > limit) state.torsoYaw = wrapAngle(state.aimYaw - Math.sign(headYaw) * limit);
  return state;
}

export function interpolatePlayerAnimation(previous, current, alpha) {
  const pose = {
    amount: previous.amount + (current.amount - previous.amount) * alpha,
    phase: previous.phase + (current.phase - previous.phase) * alpha,
    torsoYaw: lerpAngle(previous.torsoYaw, current.torsoYaw, alpha),
    aimYaw: lerpAngle(previous.aimYaw, current.aimYaw, alpha),
    aimPitch: previous.aimPitch + (current.aimPitch - previous.aimPitch) * alpha,
    swingActive: previous.swingAge >= 0 || current.swingAge >= 0,
    swingProgress: 0,
    swingHand: current.swingAge >= 0 ? current.swingHand : previous.swingHand,
    crouch: previous.crouch + (current.crouch - previous.crouch) * alpha,
    equipHeight: previous.equipHeight + (current.equipHeight - previous.equipHeight) * alpha,
    equippedItem: current.equippedItem,
    equipInitialized: current.equipInitialized,
    offhandEquipHeight: previous.offhandEquipHeight + (current.offhandEquipHeight - previous.offhandEquipHeight) * alpha,
    offhandEquippedItem: current.offhandEquippedItem,
    offhandEquipInitialized: current.offhandEquipInitialized,
    bowHand: current.bowHand,
    bowTicks: current.bowHand && previous.bowHand === current.bowHand
      ? previous.bowTicks + (current.bowTicks-previous.bowTicks)*alpha : current.bowTicks,
    bowStage: current.bowTicks,
    eating: current.eating,
    eatHand: current.eatHand,
    drinking: current.drinking,
    eatWeight: current.eating ? 1 : ((previous.eating ? 4 : previous.eatRecovery ?? 0)
      + ((current.eatRecovery ?? 0)-(previous.eating ? 4 : previous.eatRecovery ?? 0))*alpha)/4,
    eatAge: current.eating ? (previous.eating ? previous.eatAge : 0) + (current.eatAge - (previous.eating ? previous.eatAge : 0)) * alpha : current.recoveryAge,
  };
  if (previous.swingAge >= 0 && (current.swingAge < 0 || previous.swingHand === current.swingHand)) {
    // Finish the old cycle toward 1, including when a held click starts a new one.
    const nextAge = current.swingSerial !== previous.swingSerial ? previous.swingAge + 1
      : current.swingAge < 0 ? SWING_TICKS : current.swingAge;
    pose.swingProgress = (previous.swingAge + (nextAge - previous.swingAge) * alpha) / SWING_TICKS;
  } else if (current.swingAge >= 0) {
    pose.swingProgress = current.swingAge * alpha / SWING_TICKS;
  }
  pose.headYaw = angleDifference(pose.torsoYaw, pose.aimYaw);
  return pose;
}

export function swingCurves(progress, active = true) {
  if (!active) return { inward: 0, vertical: 0, reach: 0 };
  const p = Math.max(0, Math.min(progress, 1));
  return { inward: Math.sin(Math.PI * Math.sqrt(p)),
    vertical: Math.sin(2 * Math.PI * Math.sqrt(p)), reach: Math.sin(Math.PI * p) };
}
