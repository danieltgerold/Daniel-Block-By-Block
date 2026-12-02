import { safeBedExit, tickSleep, wakePlayer } from './bed.js';
import { tickHazards } from './living-effects.js';
import { takePlayerHit } from './armor-combat.js';
import { PLAYER_STANDING_HEIGHT, playerBounds } from './voxel-world.js';
import { Melee } from './melee.js';
// Position is in blocks (1 block = 1 meter); velocity is blocks per physics tick.
// y is always the player's feet. Constants follow the requested Java rules.
import { createPlayerAnimation, lerpAngle, tickPlayerAnimation, tickHeldItemAnimation, interpolatePlayerAnimation } from './player-animation.js';
import { boatLookYaw } from './boats.js';
import { DEFAULT_SETTINGS, DEFAULT_WALK_SPEED, effectiveSettings, jumpVelocityForHeight } from './player-settings.js';
import { protectSneakingEdge } from './player-posture.js';
import { PlayerInventory } from './inventory.js';
import { DroppedItems } from './dropped-items.js';
import { PlayerVitals } from './player-vitals.js';
import { BowUse } from './bow-use.js';
import { FoodUse } from './food-use.js';
import { PlayerReactions } from './player-reactions.js';
import { canEscapeWater, WATER_EDGE } from './water-edge.js';
import { DIRECTIONS } from './block-shapes.js';
export { DEFAULT_WALK_SPEED };
export const MOVEMENT = Object.freeze({
  ticksPerSecond: 20,
  fixedStep: 1 / 20,
  groundWalkAcceleration: 0.098,
  groundSprintAcceleration: 0.1274,
  airWalkAcceleration: 0.0196,
  airSprintAcceleration: 0.02548,
  diagonalAdjustment: 0.98,
  groundDrag: 0.546,
  airDrag: 0.91,
  jumpVelocity: 0.42,
  sprintJumpImpulse: 0.20,
  jumpCooldownTicks: 10,
  doubleTapTicks: 7,
  gravity: 0.08,
  verticalDrag: 0.98,
  sprintFovMultiplier: 1.15,
  flyingSpeed: 0.05,
  flyingSprintSpeed: 0.10,
  flyingVerticalAcceleration: 0.15,
  flyingVerticalDrag: 0.60,
  flyingFovMultiplier: 1.1,
  playerHeight: PLAYER_STANDING_HEIGHT,
  eyeHeight: 1.62,
  crouchHeight: 1.5,
  crouchEyeHeight: 1.27,
});

export function createPlayer() {
  return {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    grounded: true, sprinting: false, flying: false, speed: 0, size: 1, crouching: false, eyeOffset: 1.62,
    jumpCooldown: 0, jumpTicks: 0, jumpApex: 0, jumpStartY: 0, jumpInProgress: false,
    jumpCount: 0, sprintImpulseCount: 0, lastJump: null,
    fovMultiplier: 1,
    fallDistance: 0, landingFallDistance: 0, damageFallDistance: 0, landingDamageDistance: 0,
    animation: createPlayerAnimation(),
  };
}

// Exactly one 50 ms physics tick. This snapshot drives both acceleration and
// drag, including takeoff and landing ticks.
export function stepPlayer(player, input = {}, world = null) {
  const previousX = player.x, previousY = player.y, previousZ = player.z;
  player.landingFallDistance = 0;
  player.landingDamageDistance = 0;
  if (!input.canFly) player.flying = false;
  else if (input.toggleFlight) player.flying = !player.flying;
  const flying = player.flying;
  const scale = player.size ?? 1;
  const min = { x: player.x - .3 * scale, y: player.y + .1 * scale, z: player.z - .3 * scale };
  const max = { x: player.x + .3 * scale, y: player.y + (player.crouching ? 1.4 : 1.7) * scale, z: player.z + .3 * scale };
  const medium = world?.fluids?.sample(min, max);
  const lava = !flying && Boolean(world?.lava?.sample(min, max).inWater);
  player.inLava = lava;
  const wet = !flying && Boolean(medium?.inWater); player.inWater = Boolean(medium?.inWater);
  if (wet) { player.jumpInProgress = false; player.fallDistance = 0; }
  if (flying) { player.jumpInProgress = false; player.jumpCooldown = 0; player.fallDistance = 0; }
  if (input.crouch && !flying) player.crouching = true;
  else if (player.crouching && (!world || !world.intersectsPlayer({ ...player, crouching: false }))) player.crouching = false;
  player.eyeOffset += (((player.crouching ? MOVEMENT.crouchEyeHeight : MOVEMENT.eyeHeight) * player.size) - player.eyeOffset) * 0.5;
  // A block edit can remove last tick's support before the next tick begins.
  if (world && player.grounded && !world.isSupported(player)) player.grounded = false;
  const startedGrounded = player.grounded;
  const slipperiness = startedGrounded ? world?.supportingBlock?.(player)?.definition.slipperiness ?? .6 : .6;
  let forward = (input.forward || 0)*(input.useSlowdown ?? 1);
  let right = (input.right || 0)*(input.useSlowdown ?? 1);
  player.sprinting = input.canSprint !== false && forward > 0 && (player.sprinting || ((flying || !player.crouching) && Boolean(input.sprint)));

  if (player.jumpCooldown > 0) player.jumpCooldown--;
  // Java resets the repeat delay when jump is released.
  if (!input.jump) player.jumpCooldown = 0;
  const size = player.size ?? 1;
  const launchVelocity = input.jumpVelocity ?? MOVEMENT.jumpVelocity * size;
  const swimJumpScale = launchVelocity / (MOVEMENT.jumpVelocity * size);
  const canClimb = !flying && !wet && !lava;
  const climbable = canClimb ? world?.climbableAt?.(player) : null;
  const ladder = climbable?.id === 'ladder';
  const takeoff = canClimb && !ladder && Boolean(input.jump) && launchVelocity > 0 && startedGrounded && player.jumpCooldown === 0;
  const yaw = input.yaw || 0;
  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);

  // 1. Jump and the once-per-takeoff sprint impulse, using carried velocity.
  if (takeoff) {
    player.vy = launchVelocity;
    player.jumpCooldown = MOVEMENT.jumpCooldownTicks;
    player.jumpTicks = 0;
    player.jumpApex = 0;
    player.jumpStartY = player.y;
    player.jumpInProgress = true;
    player.jumpCount++;
    if (player.sprinting) {
      player.vx -= sinYaw * MOVEMENT.sprintJumpImpulse * size;
      player.vz -= cosYaw * MOVEMENT.sprintJumpImpulse * size;
      player.sprintImpulseCount++;
    }
  }
  if (flying) player.vy += (Number(Boolean(input.jump)) - Number(Boolean(input.crouch))) * MOVEMENT.flyingVerticalAcceleration * size;
  if (lava && input.jump) player.vy += .04 * size * swimJumpScale;
  if (wet) {
    if (input.jump) player.vy += .04 * size * swimJumpScale;
    player.vx += medium.x * .014 * size; player.vy += medium.y * .014 * size; player.vz += medium.z * .014 * size;
  }

  // 2. Normalize diagonals, preserving Java's small diagonal speed adjustment.
  const sneak = player.crouching && !flying ? 0.30 : 1;
  forward *= sneak * MOVEMENT.diagonalAdjustment;
  right *= sneak * MOVEMENT.diagonalAdjustment;
  const length = Math.sqrt(forward*forward+right*right);
  if (length > 1) { forward /= length; right /= length; }
  let acceleration = startedGrounded
    ? (player.sprinting ? MOVEMENT.groundSprintAcceleration : MOVEMENT.groundWalkAcceleration)
    : (player.sprinting ? MOVEMENT.airSprintAcceleration : MOVEMENT.airWalkAcceleration);
  if (wet || lava) acceleration = .02 * (input.walkSpeedScale ?? size);
  else if (flying) {
    // Flight is a separate ability speed, scaled by size. /speed continues to
    // control walking; the 0.98 input shaping gives 10.8889 blocks/s in flight.
    acceleration = (player.sprinting ? MOVEMENT.flyingSprintSpeed : MOVEMENT.flyingSpeed) * size;
  } else {
    acceleration /= MOVEMENT.diagonalAdjustment;
    acceleration *= input.walkSpeedScale ?? 1;
  }
  // Only new acceleration is rotated by yaw; momentum stays in world space.
  if (startedGrounded && !flying && !wet && !lava) acceleration *= (.6 / slipperiness)**3;
  const moveX = right * cosYaw - forward * sinYaw;
  const moveZ = -right * sinYaw - forward * cosYaw;
  if (climbable && !takeoff) {
    const [nx,,nz] = DIRECTIONS[climbable.state.facing ?? 'north'];
    const intoLadder = ladder && nx*moveX + nz*moveZ < -1e-7;
    if (ladder && input.crouch) player.vy = 0;
    else player.vy = input.jump || intoLadder ? .2*size : Math.max(player.vy,input.crouch ? 0 : -.15*size);
  }
  player.vx += moveX * acceleration;
  player.vz += moveZ * acceleration;

  // 3. Move, resolve the floor, then apply drag using the PREVIOUS grounded state.
  const entrySpeed = Math.max(0, -player.vy);
  let waterCollision = null;
  if (world) {
    let requested = { x: player.vx, z: player.vz };
    if (input.crouch && !wet && !lava && !flying && !takeoff && player.vy <= 0 && (startedGrounded || world.supportProbe(player))) {
      requested = protectSneakingEdge(world, player, requested.x, requested.z);
    }
    const motion = world.movePlayer(player, { ...requested, y: player.vy }, 0.3 * size,
      (player.crouching ? MOVEMENT.crouchHeight : MOVEMENT.playerHeight) * size);
    if(wet && (motion.blocked.x || motion.blocked.z))waterCollision={x:requested.x,z:requested.z,blocked:motion.blocked};
    player.x = motion.x; player.y = motion.y; player.z = motion.z;
    if (motion.blocked.x || requested.x !== player.vx) player.vx = 0;
    if (motion.blocked.y) player.vy = 0;
    if (motion.blocked.z || requested.z !== player.vz) player.vz = 0;
    player.speed = Math.sqrt(motion.moved.x*motion.moved.x+motion.moved.z*motion.moved.z) * MOVEMENT.ticksPerSecond;
    player.grounded = motion.grounded;
  } else {
    player.x += player.vx;
    player.z += player.vz;
    player.y += player.vy;
    player.speed = Math.sqrt(player.vx*player.vx+player.vz*player.vz) * MOVEMENT.ticksPerSecond;
    player.grounded = player.y <= 0 && player.vy <= 0;
    if (player.grounded) player.y = 0;
  }
  if (player.jumpInProgress) {
    player.jumpTicks++;
    player.jumpApex = Math.max(player.jumpApex, player.y - player.jumpStartY);
    if (player.grounded) {
      player.lastJump = {
        height: player.jumpApex,
        ticks: player.jumpTicks,
        airtime: player.jumpTicks * MOVEMENT.fixedStep,
      };
      player.jumpInProgress = false;
    }
  }
  // Landing uses distance accumulated BEFORE the final collision-adjusted tick,
  // then resets. Airborne descent alone contributes; teleports reset via createPlayer.
  if (!flying && !wet) {
    if (player.grounded) {
      if (!startedGrounded) player.landingFallDistance = player.fallDistance;
      player.fallDistance = 0;
    } else player.fallDistance += Math.max(0, previousY - player.y);
  }
  // Damage uses the complete collision-adjusted descent, including landing.
  // Keep the older pre-landing particle distance independent of this value.
  const enteredWater = world?.fluids?.sample({ x: player.x-.3*size, y: player.y+.1*size, z: player.z-.3*size },
    { x: player.x+.3*size, y: player.y+(player.crouching?1.4:1.7)*size, z: player.z+.3*size })?.inWater;
  player.inWater = Boolean(enteredWater ?? player.inWater);
  player.waterEntrySpeed = player.inWater ? entrySpeed : 0;
  player.climbing = canClimb && !player.inWater && Boolean(world?.climbableAt?.(player));
  const touchedWater = (previousY > player.y || player.damageFallDistance > 0) && world?.fluids?.touchesPath?.(
    {x:previousX,y:previousY,z:previousZ},player,.3*size,(player.crouching?1.5:1.8)*size);
  if (flying || lava || wet || player.inWater || touchedWater || climbable || player.climbing) {
    player.damageFallDistance = 0;
    if (wet || player.inWater || touchedWater) player.fallDistance = player.landingFallDistance = 0;
  }
  else {
    player.damageFallDistance = (player.damageFallDistance ?? 0)+Math.max(0,previousY-player.y);
    if (player.grounded) {
      if (!startedGrounded) player.landingDamageDistance = player.damageFallDistance;
      player.damageFallDistance = 0;
    }
  }
  if (flying && player.grounded) player.flying = false;
  const drag = wet ? .8 : lava ? .5 : !flying && startedGrounded ? slipperiness * MOVEMENT.airDrag : MOVEMENT.airDrag;
  player.vx *= drag;
  player.vz *= drag;
  player.vy = wet ? player.vy * .8 - .02 * size : lava ? player.vy * .5 - .02 * size : flying ? player.vy * MOVEMENT.flyingVerticalDrag : (player.vy - MOVEMENT.gravity * size) * MOVEMENT.verticalDrag;
  if (player.grounded && player.vy < 0) player.vy = 0;
  // Java 1.12's edge impulse happens AFTER water retention/gravity. Setting it
  // once (rather than adding .3 before drag) preserves its intended strength.
  if(waterCollision && swimJumpScale>0 && canEscapeWater(world,player,previousY,
    {x:waterCollision.x*drag,z:waterCollision.z*drag},.3*size,(player.crouching?MOVEMENT.crouchHeight:MOVEMENT.playerHeight)*size)) {
    player.vy=Math.max(player.vy,WATER_EDGE.velocity*size*swimJumpScale);
    // Collision clipped this tick's displacement, not a legal pending escape's
    // momentum. Retain it with normal water drag so the next tick can clear the lip.
    if(waterCollision.blocked.x)player.vx=waterCollision.x*drag;
    if(waterCollision.blocked.z)player.vz=waterCollision.z*drag;
  }
  const fovTarget = (player.sprinting ? MOVEMENT.sprintFovMultiplier : 1) * (player.flying ? MOVEMENT.flyingFovMultiplier : 1);
  player.fovMultiplier += (fovTarget - player.fovMultiplier) * 0.5;
  tickPlayerAnimation(player.animation, { dx: player.x - previousX, dz: player.z - previousZ,
    aimYaw: input.yaw, aimPitch: input.pitch, swing: input.swing, mining: input.mining, crouching: player.crouching });
  return player;
}

const supportedKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'KeyR']);
const snapshot = p => ({ x: p.x, y: p.y, z: p.z, eyeOffset: p.eyeOffset, fovMultiplier: p.fovMultiplier, animation: { ...p.animation } });

export class MovementController {
  constructor(world = null, {shared = false} = {}) {
    this.world = world;
    this.sharedSimulation = shared;
    this.player = createPlayer();
    if (world?.topY) Object.assign(this.player, world.findSpawn());
    this.accumulator = 0;
    this.previous = snapshot(this.player);
    this.totalSteps = 0;
    this.projectileLife = 0;
    this.player.projectileLife = 0;
    this.heldKeys = new Set();
    this.lastForwardPressTick = -Infinity;
    this.lastSpacePressTick = -Infinity;
    this.flightToggles = 0;
    this.sprintRequested = false;
    this.miningHeld = false;
    this.placementHeld = false;
    this.placementPresses = 0;
    this.placementRepeat = 0;
    this.inventory = new PlayerInventory({ onDrop: stack => this.throwItem(stack) });
    this.drops = new DroppedItems(world, this.inventory);
    this.melee = new Melee(this);
    if (world && !shared) {
      world.droppedItems = this.drops;
      if (world.mobs?.companions) world.mobs.companions.controller = this;
      world.onDrop = (stack, at) => this.drops.spawn(stack.id, stack.count, at,{stack});
      world.getGameMode = () => this.gameMode;
      world.getPlayers = () => [this.player];
      world.getPlayerAim = () => this.getAim?.() ?? {yaw:this.player.animation.aimYaw,pitch:this.player.animation.aimPitch};
      world.playerWearsPumpkin = () => this.inventory.slots[36]?.id === 'carved.pumpkin';
      world.isPlayerAlive = () => !this.vitals.dead;
      world.hasHeldFood = id => Boolean(id && !this.vitals.dead && [this.inventory.mainHand, this.inventory.offhand].some(stack => stack?.id === id));
      world.getLivingPlayer = () => this.vitals.dead || this.sleeping ? null : this.player;
      world.getPlayerTarget = () => this.gameMode === 'survival' && !this.vitals.dead && !this.sleeping ? this.player : null;
      world.hitPlayer = (damage, source, attacker,direction) => takePlayerHit(this,damage,source,attacker,direction);
      world.teleportFromPearl = (owner, point, direction) => this.landPearl(owner,point,direction);
      world.pickupArrow = () => this.inventory.capacity('arrow') > 0 && this.inventory.insert('arrow',1) === 0n;
      world.onMobEffect = (mob, kind) => this.particles?.burst(kind, { x: mob.x, y: mob.y + mob.height, z: mob.z }, 6);
      for (const drop of world.pendingDrops?.splice(0) ?? []) world.onDrop(drop.stack, drop.at);
    }
    this.swingQueued = false;
    this.onTick = null;
    this.settings = { ...DEFAULT_SETTINGS };
    this.jumpLaunchVelocity = MOVEMENT.jumpVelocity;
    this.developerMode = false;
    this.gameMode = 'survival';
    this.customReach = false;
    this.vitals = new PlayerVitals(); this.eating = new FoodUse(this); this.bow = new BowUse(this); this.deathHandled = false;
    this.reactions = new PlayerReactions(); this.deathEquipment = null;
    this.vitals.onDamage = () => this.reactions.hurt();
    this.vitals.onDrown = () => this.particles?.bubbles(this.eyePosition(),this.size);
    if (world && !shared) {
      world.getPlayerData = () => this.savePlayer();
      const previousLoad = world.onLoad;
      world.onLoad = (data,shift) => { previousLoad?.(data,shift); this.loadPlayer(data.player ?? data.world?.player ?? {}); };
      if (world.playerData) this.loadPlayer(world.playerData);
    }
  }

  get walkSpeed() { return this.settings.speed; }
  get size() { return this.settings.size; }
  get defaultReach() { return this.gameMode === 'creative' ? 5 : DEFAULT_SETTINGS.reach; }
  get effective() { return effectiveSettings(this.settings); }
  get eyeHeight() {
    return (this.player.riding ? .92 : this.player.crouching ? MOVEMENT.crouchEyeHeight : MOVEMENT.eyeHeight) * this.size;
  }
  eyePosition() {
    const {x,y,z} = this.player;
    return {x,y:y+this.eyeHeight,z};
  }
  limitBoatAim(yaw, alpha = 1) {
    const boat = this.player.riding;
    return boat ? boatLookYaw(lerpAngle(boat.previous.yaw, boat.yaw, alpha), yaw) : yaw;
  }
  enableDeveloperMode() { const changed = !this.developerMode; this.developerMode = true; return changed; }
  setGameMode(mode) {
    if (!['survival', 'creative'].includes(mode)) return false;
    if (!this.configure('reach', mode === 'creative' ? 5 : DEFAULT_SETTINGS.reach, true).ok) return false;
    this.gameMode = mode;
    this.eating?.cancel(); this.bow?.cancel(); this.player.fallDistance = this.player.damageFallDistance = this.player.landingDamageDistance = 0;
    this.breaking?.cancel();
    this.lastSpacePressTick = -Infinity; this.flightToggles = 0;
    if (mode !== 'creative') this.player.flying = false;
    return true;
  }
  configure(key, value, reset = false) {
    const result = this.configureSettings({ [key]: value });
    if (result.ok && key === 'reach') this.customReach = !reset;
    return result;
  }
  resetAllSettings() {
    const result = this.configureSettings({ ...DEFAULT_SETTINGS, reach: this.defaultReach });
    if (result.ok) this.customReach = false;
    return result;
  }
  configureSettings(updates) {
    if (!Object.entries(updates).every(([key, value]) => Object.hasOwn(DEFAULT_SETTINGS, key)
      && Number.isFinite(value) && (key === 'size' ? value > 0 : value >= 0))) {
      return { ok: false, error: 'Use a finite nonnegative number, or a positive size.' };
    }
    const next = { ...this.settings, ...updates };
    const effective = effectiveSettings(next);
    const launch = Object.hasOwn(updates, 'jump') ? jumpVelocityForHeight(next.jump) : this.jumpLaunchVelocity;
    const derived = [...Object.values(effective), effective.speed * 1.3, launch * next.size,
      3.92 * next.size, 1.875 * next.size, this.player.x + 0.3 * next.size,
      this.player.x - 0.3 * next.size, this.player.z + 0.3 * next.size,
      this.player.z - 0.3 * next.size, this.player.y + 1.8 * next.size + effective.jump];
    if (!derived.every(Number.isFinite)) return { ok: false, error: 'Effective values would overflow; the setting was not changed.' };
    if (Object.hasOwn(updates, 'size') && this.world?.intersectsPlayer(this.player, next.size)) {
      return { ok: false, error: 'Cannot resize here: the new collision box would intersect solid blocks.' };
    }
    this.settings = next;
    this.jumpLaunchVelocity = launch;
    this.player.size = next.size;
    if (Object.hasOwn(updates, 'size')) { this.player.eyeOffset = this.eyeHeight; this.previous = snapshot(this.player); }
    return { ok: true, effective };
  }
  setWalkSpeed(value) {
    const result = this.configure('speed', value);
    if (!result.ok) throw new RangeError(result.error);
  }
  resetWalkSpeed() { this.setWalkSpeed(DEFAULT_WALK_SPEED); }
  interactionRay(feet = this.player, yaw = this.player.animation.aimYaw, pitch = this.player.animation.aimPitch) {
    yaw = this.limitBoatAim(yaw);
    return { origin: { x: feet.x, y: feet.y + (feet.eyeHeight ?? feet.eyeOffset ?? this.eyeHeight), z: feet.z },
      direction: { x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) }, reach: this.effective.reach };
  }
  targetBlock(feet, yaw, pitch) {
    const ray = this.interactionRay(feet, yaw, pitch);
    return this.world?.raycast(ray.origin, ray.direction, ray.reach) ?? null;
  }

  setMining(held) { this.miningHeld = held; if (!held) this.breaking?.cancel(); }
  requestSwing(hand = 1) { this.swingQueued = hand; }
  lowerHand(hand) {
    this.player.animation[hand === -1 ? 'offhandEquipHeight' : 'equipHeight'] = 0;
  }
  giveItem(id, count) {
    const remaining = this.inventory.insert(id, count);
    if (remaining) this.drops.spawn(id, remaining, { x: this.player.x, y: this.player.y + .2, z: this.player.z });
  }
  throwItem(stack, random = Math.random) {
    const { yaw, pitch } = this.getAim?.() ?? { yaw: this.player.animation.aimYaw, pitch: this.player.animation.aimPitch };
    const ray = this.interactionRay(this.player, yaw, pitch);
    const angle = random() * Math.PI * 2, spread = random() * .02;
    const dropped = this.drops.spawn(stack.id, stack.count, { x: this.player.x, y: ray.origin.y - .3, z: this.player.z },
      { thrown: true, stack, velocity: { x: ray.direction.x * .3 + Math.cos(angle) * spread,
        y: ray.direction.y * .3 + .1, z: ray.direction.z * .3 + Math.sin(angle) * spread } });
    if (dropped) this.world?.onSound?.('item.drop');
  }
  throwProjectile(slot, hand, yaw, pitch) {
    const stack = this.inventory.slots[slot], kind = stack?.id;
    if (!kind || kind === 'ender.pearl' && this.totalSteps < (this.pearlReadyAt ?? 0)) return false;
    const {origin,direction} = this.interactionRay(this.player,yaw,pitch);
    origin.y -= .1;
    if (!this.world.arrows.throw(kind,origin,direction,this.player)) return false;
    if (kind === 'ender.pearl') this.pearlReadyAt = this.totalSteps + 20;
    if (this.gameMode !== 'creative') this.inventory.consumeSlot(slot);
    this.requestSwing(hand); this.lowerHand(hand);
    return true;
  }
  landPearl(owner, point, direction) {
    if (owner !== this.player || this.vitals.dead) return false;
    const back = {x:point.x-direction.x*.25,y:point.y-direction.y*.25,z:point.z-direction.z*.25};
    for (const [base, dx,dy,dz] of [[point,0,0,0],[back,0,0,0],[back,0,.25,0],[back,.3,0,0],[back,-.3,0,0],[back,0,0,.3],[back,0,0,-.3],[back,0,1,0]]) {
      const at = {...this.player,x:base.x+dx,y:base.y+dy,z:base.z+dz};
      if (this.world.intersectsPlayer(at)) continue;
      this.teleport(at);
      if (this.gameMode !== 'creative') this.world.hitPlayer?.(5,'pearl');
      return true;
    }
    return false;
  }
  pickBlock(yaw, pitch) {
    const hit = this.targetBlock(this.player, yaw, pitch);
    if (!hit) return false;
    const block = this.world.blockAt(hit.x, hit.y, hit.z);
    return block ? this.inventory.pick(block.definition.id, { creative: this.gameMode === 'creative' }) : false;
  }
  clearHeldInputs() {
    this.boatControls = null;
    this.breaking?.cancel();
    this.eating?.cancel(); this.bow?.cancel();
    this.heldKeys.clear(); this.lastForwardPressTick = this.lastSpacePressTick = -Infinity;
    this.flightToggles = 0; this.sprintRequested = false; this.miningHeld = false;
    this.placementHeld = false; this.placementPresses = this.placementRepeat = 0; this.swingQueued = false;
  }

  keyDown(code, repeat = false) {
    // Count actual transitions, not OS repeats or duplicate keydown events.
    if (!supportedKeys.has(code) || repeat || this.heldKeys.has(code)) return;
    this.heldKeys.add(code);
    if (code === 'KeyW') {
      if (this.totalSteps - this.lastForwardPressTick <= MOVEMENT.doubleTapTicks) {
        this.sprintRequested = true;
      }
      this.lastForwardPressTick = this.totalSteps;
    }
    if (code === 'Space' && this.gameMode === 'creative') {
      if (this.totalSteps - this.lastSpacePressTick <= MOVEMENT.doubleTapTicks) {
        this.flightToggles++;
        this.lastSpacePressTick = -Infinity;
      } else this.lastSpacePressTick = this.totalSteps;
    }
    this.cancelSprintWithoutForward();
  }

  keyUp(code) {
    this.heldKeys.delete(code);
    this.cancelSprintWithoutForward();
  }

  cancelSprintWithoutForward() {
    if (!this.heldKeys.has('KeyW') || this.heldKeys.has('KeyS')) {
      this.player.sprinting = false;
      this.sprintRequested = false;
    }
  }

  readInput() {
    return {
      forward: Number(this.heldKeys.has('KeyW')) - Number(this.heldKeys.has('KeyS')),
      right: Number(this.heldKeys.has('KeyD')) - Number(this.heldKeys.has('KeyA')),
      jump: this.heldKeys.has('Space'),
      sprint: this.heldKeys.has('KeyR') || this.sprintRequested,
      crouch: this.heldKeys.has('ShiftLeft'),
    };
  }

  resetBoatMotion() {
    const player = this.player;
    player.vx = player.vy = player.vz = player.speed = 0;
    player.fallDistance = player.landingFallDistance = player.damageFallDistance = player.landingDamageDistance = 0;
    player.flying = player.crouching = player.sprinting = player.climbing = player.jumpInProgress = false;
    player.grounded = false;
    player.eyeOffset = this.eyeHeight;
  }

  followBoat(seat, yaw) {
    const player = this.player;
    Object.assign(player, seat);
    this.resetBoatMotion();
    const { min, max } = playerBounds(player);
    player.inWater = this.world.fluids.sample(min, max).inWater;
    player.animation.torsoYaw = yaw;
    player.animation.aimYaw = boatLookYaw(yaw, player.animation.aimYaw);
  }

  leaveBoat(exit) {
    this.player.riding = null;
    this.boatControls = null;
    if (exit) Object.assign(this.player, { x:exit.x, y:exit.y, z:exit.z });
    this.resetBoatMotion();
    if (exit) this.player.grounded = exit.grounded ?? false;
  }

  update(frameSeconds, input = {}) {
    if (this.vitals.dead) this.die();
    const gameplay = input.gameplayEnabled !== false && !this.vitals.dead && !this.sleeping;
    if (!gameplay) this.clearHeldInputs();
    // Keep every active game tick, including slow rendering frames: dropping
    // elapsed time would silently discard fluid/furnace work. Menus release
    // controls while the world and the living player's carried physics continue.
    this.accumulator += Number.isFinite(frameSeconds) ? Math.max(0, frameSeconds) : 0;
    // Sub-nanosecond rounding must not postpone a tick at a clock boundary.
    while (this.accumulator + 1e-9 >= MOVEMENT.fixedStep) {
      if(this.vitals.dead) {
        this.previous=snapshot(this.player);
        this.accumulator-=MOVEMENT.fixedStep;this.totalSteps++;
        if (!this.sharedSimulation) this.world?.step?.(MOVEMENT.fixedStep);
        this.reactions.advanceDeath(MOVEMENT.fixedStep);
        this.particles?.step();
        if (!this.sharedSimulation) this.drops.step(this.player,{pickup:false});
        continue;
      }
      this.reactions.tick();
      if (this.vitals.protectionTicks > 0) this.vitals.protectionTicks--;
      this.previous = snapshot(this.player);
      const wasFlying = this.player.flying;
      const before = { x: this.player.x, y: this.player.y, z: this.player.z, jumpCount: this.player.jumpCount, sprintImpulseCount: this.player.sprintImpulseCount };
      // Overrides let deterministic measurements exercise this exact controller.
      const controls = gameplay ? { ...this.readInput(), mining: this.miningHeld, swing: this.swingQueued, ...input } : { yaw: input.yaw, pitch: input.pitch };
      if (this.player.riding && controls.crouch) this.world.boats.dismount(this);
      const riding = Boolean(this.player.riding);
      if (riding) {
        this.boatControls = gameplay && input.forward === undefined ? { ...controls,
          forwardHeld:this.heldKeys.has('KeyW'), backHeld:this.heldKeys.has('KeyS') } : controls;
        const aimYaw = this.limitBoatAim(controls.yaw ?? this.player.animation.aimYaw);
        tickPlayerAnimation(this.player.animation, { aimYaw, aimPitch:controls.pitch, swing:controls.swing, mining:controls.mining });
        this.player.fovMultiplier += (1 - this.player.fovMultiplier) * .5;
      } else if (!this.sleeping) stepPlayer(this.player, { ...controls,
        walkSpeedScale: this.effective.speed / DEFAULT_WALK_SPEED,
        useSlowdown: this.eating.active || this.bow.active ? .2 : 1,
        canSprint: !(this.eating.active || this.bow.active) && (this.gameMode === 'creative' || this.vitals.hunger > 6),
        canFly: this.gameMode === 'creative', toggleFlight: this.flightToggles % 2 === 1,
        jumpVelocity: this.jumpLaunchVelocity * this.size }, this.world);
      this.flightToggles = 0;
      if (wasFlying && !this.player.flying) this.lastSpacePressTick = -Infinity;
      this.swingQueued = false;
      this.sprintRequested = false;
      this.accumulator -= MOVEMENT.fixedStep;
      this.totalSteps++;
      if(this.predictOnly) {
        tickHeldItemAnimation(this.player.animation,this.inventory.mainHand,this.inventory.offhand);
        this.particles?.step();
        continue;
      }
      if (!this.sharedSimulation) this.world?.step?.(MOVEMENT.fixedStep);
      tickSleep(this);
      if (this.world?.lava && !this.vitals.dead) {
        tickHazards(this.world, this.player, playerBounds(this.player), (damage, source) => this.world.hitPlayer(damage, source),
          { immune: this.gameMode === 'creative' });
      }
      tickHeldItemAnimation(this.player.animation, this.inventory.mainHand, this.inventory.offhand);
      this.particles?.step();
      this.particles?.playerEffects(this.player);
      this.vitals.tick({ player: this.player, creative: this.gameMode === 'creative',
        eyeSubmerged: !this.sleeping && this.world?.fluids?.submerged(this.eyePosition()),
        distance: riding ? 0 : Math.hypot(this.player.x-before.x,this.player.z-before.z),
        swimDistance: riding ? 0 : Math.hypot(this.player.x-before.x,this.player.y-before.y,this.player.z-before.z),
        jumped: this.player.jumpCount !== before.jumpCount, sprintJump: this.player.sprintImpulseCount !== before.sprintImpulseCount,
        settings:this.settings, difficulty:this.world?.difficulty, naturalRegeneration:this.world?.naturalRegeneration });
      if (this.gameMode === 'survival' && this.vitals.hunger <= 6) this.player.sprinting = false;
      if (this.vitals.dead) this.die();
      else this.onTick?.(this.player);
      if (!this.sharedSimulation) this.drops.step(this.player,{pickup:!this.vitals.dead});
    }
    this.accumulator = Math.max(0, this.accumulator);
  }

  renderState() {
    const alpha = this.accumulator / MOVEMENT.fixedStep;
    const result = {};
    for (const key of ['x', 'y', 'z', 'fovMultiplier']) {
      result[key] = this.previous[key] + (this.player[key] - this.previous[key]) * alpha;
    }
    result.animation = interpolatePlayerAnimation(this.previous.animation, this.player.animation, alpha);
    result.animation.seated = Boolean(this.player.riding);
    result.size = this.size;
    result.crouching = this.player.crouching;
    result.flying = this.player.flying;
    result.eyeHeight = this.previous.eyeOffset + (this.player.eyeOffset - this.previous.eyeOffset) * alpha;
    return result;
  }

  reconcilePosition(state) {
    const p=this.player;
    const dx=state.x-p.x, dy=state.y-p.y, dz=state.z-p.z;
    const distance=Math.hypot(dx,dy,dz);
    if (distance<.12) return;
    const factor=distance>3 ? 1 : .36;
    for (const [axis,delta] of [['x',dx],['y',dy],['z',dz]]) {
      p[axis]+=delta*factor; this.previous[axis]+=delta*factor;
    }
    if (factor===1) for (const axis of ['vx','vy','vz']) p[axis]=state[axis]??0;
  }

  leaveBed() { return wakePlayer(this); }
  respawn(position = (this.world && (safeBedExit(this.world,this.bedSpawn,this.player) ?? this.world.findSpawn(this.size))) ?? {x:0,y:0,z:0}, { resetVitals = true } = {}) {
    this.world?.boats?.dismount(this, { forced:true, move:false });
    const { aimYaw, aimPitch } = this.player.animation;
    if (resetVitals) this.projectileLife++;
    this.player = { ...createPlayer(), ...position, size: this.size, projectileLife:this.projectileLife };
    this.player.eyeOffset = this.eyeHeight;
    this.player.animation = createPlayerAnimation(aimYaw, aimPitch);
    if (resetVitals) { this.vitals.reset(); this.melee.startCharged(); this.deathHandled = false; this.deathEquipment = null; }
    this.reactions.reset();
    this.pause();
    if(resetVitals) {
      if(this.world)this.world.playerData=this.savePlayer();
      this.onRespawn?.();
    }
  }

  teleport(position) {
    if (!['x', 'y', 'z'].every(axis => Number.isFinite(position[axis]))) return false;
    // Deliberately allow air and solid destinations. No collision correction or
    // rounding: the next physics tick resumes normally at these exact feet.
    const { burnTicks, burnPulse } = this.player;
    const wasSleeping=Boolean(this.sleeping);
    this.sleeping = null;
    this.respawn({ x: position.x, y: position.y, z: position.z }, { resetVitals: false });
    Object.assign(this.player, { burnTicks, burnPulse });
    this.player.grounded = this.world ? this.world.isSupported(this.player) : position.y === 0;
    this.onTeleport?.();
    if (wasSleeping) this.onSleepChange?.(false);
    return true;
  }

  pause({ preserveMomentum = false } = {}) {
    this.breaking?.cancel();
    this.eating?.cancel(); this.bow?.cancel();
    if (preserveMomentum) {
      // Inventory releases controls; it does not cancel carried velocity or
      // reset interpolation. Air drag, gravity and collisions keep running.
      this.clearHeldInputs();
      this.player.sprinting = false;
      return;
    }
    this.miningHeld = false;
    this.placementHeld = false;
    this.placementPresses = 0;
    this.placementRepeat = 0;
    this.swingQueued = false;
    this.player.animation.swingAge = -1;
    this.player.animation.amount = 0;
    this.heldKeys.clear();
    this.lastForwardPressTick = -Infinity;
    this.lastSpacePressTick = -Infinity; this.flightToggles = 0;
    this.sprintRequested = false;
    this.accumulator = 0;
    this.player.sprinting = false;
    this.player.fovMultiplier = this.player.flying ? MOVEMENT.flyingFovMultiplier : 1;
    if (this.player.flying) this.player.vy = 0;
    this.player.jumpCooldown = 0;
    this.player.vx = this.player.vz = this.player.speed = 0;
    this.previous = snapshot(this.player);
  }
  die() {
    if (!this.vitals.dead || this.deathHandled) return false;
    const remainingWorldTime=this.accumulator;
    this.deathHandled = true;
    this.world?.boats?.dismount(this, { forced:true, move:false });
    this.deathEquipment = {mainHand:this.inventory.mainHand?{...this.inventory.mainHand}:null,
      offhand:this.inventory.offhand?{...this.inventory.offhand}:null,slots:this.inventory.slots.slice(0,41).map(s=>s?{...s}:null)};
    this.reactions.die(); this.pause();
    const at = {x:this.player.x,y:this.player.y+.2,z:this.player.z};
    this.inventory.dropCarried(stack => this.drops.spawn(stack.id,stack.count,at,{thrown:true,stack}));
    this.onDeath?.();
    // Input/camera cleanup in the death-screen transition must not discard
    // unprocessed world ticks from this render frame.
    if(this.vitals.dead)this.accumulator=remainingWorldTime;
    return true;
  }
  savePlayer({ includeDrops = true } = {}) { return { x:this.player.x,y:this.player.y,z:this.player.z,...this.vitals.toJSON(),settings:{...this.settings},customReach:this.customReach,gameMode:this.gameMode,bedSpawn:this.bedSpawn??null,burnTicks:this.player.burnTicks??0,burnPulse:this.player.burnPulse??20,inventory:this.inventory.save(),...(includeDrops ? {drops:this.drops.save()} : {}) }; }
  loadPlayer(data = {}) {
    this.setGameMode(data.gameMode);
    this.customReach = data.customReach === true;
    this.bedSpawn = ['x','y','z'].every(axis => Number.isSafeInteger(data.bedSpawn?.[axis])) ? data.bedSpawn : null;
    if (['x','y','z'].every(axis=>Number.isFinite(data[axis]))) this.teleport(data);
    if(data.settings) {
      const settings=Object.fromEntries(Object.entries(data.settings).filter(([key,value])=>Object.hasOwn(DEFAULT_SETTINGS,key)&&Number.isFinite(value)&&(key==='size'?value>0:value>=0)));
      const result=this.configureSettings(settings);
      if(!result.ok && settings.falldamage!==undefined)this.configure('falldamage',settings.falldamage);
    }
    if(data.drops)this.drops.load(data.drops);
    if(data.inventory)this.inventory.load(data.inventory);
    this.melee.startCharged();
    this.player.burnTicks = Number.isFinite(data.burnTicks) ? Math.max(0,data.burnTicks) : 0;
    this.player.burnPulse = Number.isFinite(data.burnPulse) ? Math.max(0,data.burnPulse) : 20;
    this.vitals.restore(data.vitals ?? data); this.deathHandled = false;
    this.reactions.reset(); this.deathEquipment=null;
    if (this.vitals.dead) this.die();
  }
}
