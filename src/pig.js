import { playerBounds } from './voxel-world.js';
import { angleDifference } from './player-animation.js';
import { guardMobTravel, hazardCost, invalidateMobRoute, mobInHazard } from './mob-navigation.js';
import { livingFluid, moveLivingMob } from './living-movement.js';

const WALK_PER_TICK = 2.75 / 20;
const FLEE_PER_TICK = 4.30 / 20;
const FOLLOW_PER_TICK = 4 / 20;
const STEP_HEIGHT = .6;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
function walkEdge(world, at, dx, dz, half, height, { escape = false, water = false } = {}) {
  if(at.grounded && !escape) {
    const to={...at,x:at.x+dx,z:at.z+dz,grounded:true,risk:0};
    const {min,max}=playerBounds(at,half,height);
    min.x+=Math.min(0,dx);min.z+=Math.min(0,dz);
    max.x+=Math.max(0,dx);max.z+=Math.max(0,dz);
    // A supported, unobstructed level edge can use one sweep instead of
    // checking the same dry floor and clearance four times.
    if(!world.hasSolidInBox(min,max) && !world.fluids.intersects(min,max)
      && hazardCost(world,at,to,half,height,{danger:true})===0
      && world.supportedPath(at,dx,dz,.015,half))return to;
  }
  let risk = 0;
  // Sample a grid edge in short sweeps so stairs can step more than once and
  // the search cannot skip a gap, water, or a narrow collision shape.
  for (let step = 0; step < 4; step++) {
    const from = at;
    at = world.movePlayer(at, { x: dx / 4, y: 0, z: dz / 4 }, half, height, STEP_HEIGHT);
    if (at.blocked.x || at.blocked.z) return null;
    if (!at.grounded) at = world.moveRaw(at, { x: 0, y: -STEP_HEIGHT, z: 0 }, half, height);
    const escaping = escape && hazardCost(world,from,from,half,height) === Infinity;
    const higher = Math.max(from.y, at.y);
    const rise = { ...from, y:higher }, across = { ...at, y:higher };
    const allowance = { escaping, danger: true };
    const cost = Math.max(hazardCost(world,from,rise,half,height,allowance),
      hazardCost(world,rise,across,half,height,allowance), hazardCost(world,across,at,half,height,allowance));
    if (!Number.isFinite(cost)) return null;
    risk += cost / 4;
    const { min, max } = playerBounds(at, half, height);
    if (world.fluids.intersects(min,max)) return water ? { ...at, inWater:true, risk } : null;
    if (!at.grounded) return null;
  }
  return { ...at, risk };
}

export function clearShortcut(world, mob, to) {
  if (Math.abs(to.y - mob.y) > .015) return false;
  const dx = to.x - mob.x, dz = to.z - mob.z, half = mob.width / 2;
  const { min, max } = mob.bounds;
  const low = { x: min.x + Math.min(dx, 0), y: min.y, z: min.z + Math.min(dz, 0) };
  const high = { x: max.x + Math.max(dx, 0), y: max.y, z: max.z + Math.max(dz, 0) };
  if (world.fluids.intersects(low, high) || hazardCost(world,mob,to,half,mob.height,{ danger:true })) return false;
  const extent = { x: half, y: mob.height / 2, z: half };
  const center = { x: mob.x, y: mob.y + extent.y, z: mob.z };
  return world.sweepBox(center, { x: dx, y: 0, z: dz }, extent) === 1
    && world.supportedPath(mob, dx, dz, .08, half);
}

// Local graph edges use the same swept box and step rules as real travel.
// Bound both search radius and node visits, even when terrain is completely open.
export function planPath(mob, world, goal) {
  const half = mob.width / 2, height = mob.height;
  const origin = { x: mob.x, y: mob.y, z: mob.z, grounded: mob.grounded };
  const nodeKey = (x,z,y) => x + ',' + z + ':' + Math.round(y*16);
  const start = nodeKey(0,0,origin.y);
  const queue = [{ x:0, z:0, at:origin, parent:null, distance:0, risk:0, key:start }];
  const visited = new Map([[start, 0]]);
  let best = null, bestScore = goal.score(origin);
  // Hosted worlds can be servicing several regions. Follow the best safe
  // partial route when a search reaches the smaller online planning budget.
  const visits=world.onlineSimulation?24:64;
  for (let i = 0; queue.length && i < visits; i++) {
    // Weighted local Dijkstra search, limited by the existing path budget.
    let nearest = 0;
    for (let k=1;k<queue.length;k++) if (queue[k].distance + queue[k].risk < queue[nearest].distance + queue[nearest].risk) nearest = k;
    const [node] = queue.splice(nearest,1);
    if (node.distance + node.risk !== visited.get(node.key)) continue;
    if (node.parent) {
      const score = goal.score(node.at) - node.risk * .36 - node.distance * .01;
      if (score > bestScore) { bestScore = score; best = node; }
    }
    if (node.at.inWater) continue;
    for (const [dx, dz] of SIDES) {
      const x = node.x + dx, z = node.z + dz;
      if (Math.hypot(x, z) > 10) continue;
      const distance = node.distance + 1;
      if (visited.get(nodeKey(x,z,node.at.y)) <= distance + node.risk) continue;
      const at = walkEdge(world, node.at, dx, dz, half, height, goal);
      if (!at) continue;
      const key = nodeKey(x,z,at.y), risk = node.risk + at.risk;
      if (visited.get(key) <= distance + risk) continue;
      visited.set(key, distance + risk);
      queue.push({ x, z, at, parent:node, distance, risk, key });
    }
  }
  const path = [];
  for (let node = best; node?.parent; node = node.parent) path.push(node.at);
  return path.reverse();
}

function shoreTarget(mob, world) {
  let nearest, best = Infinity;
  for (let radius = 1; radius <= 4; radius++) for (const [dx, dz] of SIDES) {
    for (const side of [-1, 0, 1]) {
      const at = { x: mob.x + dx * radius + dz * side, y: mob.y + .6, z: mob.z + dz * radius + dx * side };
      const landed = world.moveRaw(at, { x: 0, y: -1.8, z: 0 }, mob.width / 2, mob.height);
      const bounds = playerBounds(landed, mob.width / 2, mob.height);
      const length = distance(landed, mob);
      if (length >= best || !landed.grounded || world.hasSolidInBox(bounds.min, bounds.max)
        || world.fluids.sample(bounds.min, bounds.max).inWater) continue;
      // Check the approach at the higher end of the route. This rejects a dry
      // destination on the far side of a tall wall or continuous fence.
      const rise = world.moveRaw(mob, { x: 0, y: Math.max(0, landed.y - mob.y) + .06, z: 0 }, mob.width / 2, mob.height);
      const across = world.moveRaw(rise, { x: landed.x - mob.x, y: 0, z: landed.z - mob.z }, mob.width / 2, mob.height);
      if (rise.blocked.y || across.blocked.x || across.blocked.z
        || hazardCost(world,mob,rise,mob.width/2,mob.height) === Infinity
        || hazardCost(world,rise,across,mob.width/2,mob.height,{danger:true}) === Infinity
        || hazardCost(world,across,landed,mob.width/2,mob.height) === Infinity) continue;
      nearest = landed;
      best = length;
    }
    if (nearest) return nearest;
  }
  return nearest;
}

const willing = pig => pig.definition.feed && pig.alive && !pig.baby && pig.loveTicks > 0 && pig.breedingCooldown === 0;
const breedingDistance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const panicking = (mob, system) => mob.panicUntil > system.tickCount;

function mateFor(mob, system) {
  if (!willing(mob)) return null;
  let nearest = 8, mate = null;
  for (const other of system.active) {
    if (other === mob || other.definition !== mob.definition || !willing(other) || panicking(other, system)) continue;
    const distance = breedingDistance(other, mob);
    if (distance > nearest || livingFluid(system.world, other).inWater) continue;
    mate = other;
    nearest = distance;
  }
  return mate;
}

function goalFor(mob, system, inWater) {
  mob.mate = null;
  const world = system.world;
  if (mobInHazard(world,mob)) return 'escape';
  if (inWater) return 'shore';
  if (mob.definition.passive && mob.burnTicks > 0 && world.fluids.intersects(
    { x:mob.x-5,y:mob.y-.6,z:mob.z-5 }, { x:mob.x+5,y:mob.y+mob.height,z:mob.z+5 })) return 'douse';
  if (panicking(mob, system) && mob.attacker) return 'panic';
  mob.mate = mateFor(mob, system);
  if (mob.mate) return 'breed';
  const player = system.player;
  if (player && (mob.definition.foods ?? [mob.definition.food]).some(id => id && (world.hasHeldFood?.(id)
    ?? (mob.definition.id === 'pig' && world.hasCarrotHolder?.()))) && breedingDistance(mob, player) <= 10) return 'carrot';
  if (mob.baby) {
    const parent = mob.parent;
    if (parent?.alive && distance(parent, mob) > 2 && distance(parent, mob) <= 12) return 'parent';
  }
  return 'wander';
}

function tryBreed(mob, system) {
  const mate = mob.mate;
  if (!mate || mob.launched) { mob.breedProgress = 0; mob.breedPartner = null; return; }
  if (mob.breedPartner !== mate.id) {
    mob.breedPartner = mate.id;
    mob.breedProgress = 0;
  }
  mob.breedProgress = Math.min(60, (mob.breedProgress ?? 0) + 1);
  if (mob.id > mate.id || mob.breedProgress < 60 || mate.mate !== mob || !willing(mate) || mate.launched
    || !mob.grounded || !mate.grounded || breedingDistance(mob, mate) > 3) return;
  const world = system.world;
  const dx = mate.x - mob.x, dz = mate.z - mob.z;
  if (!clearShortcut(world, mob, mate)) {
    const at = walkEdge(world, mob, dx, dz, mob.width / 2, mob.height);
    if (!at || Math.abs(at.y - mate.y) > .12) return;
  }

  const center = { x: (mob.x + mate.x) / 2, y: Math.max(mob.y, mate.y), z: (mob.z + mate.z) / 2 };
  for (const [x, z] of [[0, 0], ...SIDES]) {
    const at = { x: center.x + x * .75, y: center.y, z: center.z + z * .75 };
    const half = mob.definition.width / 4, height = mob.definition.height / 2;
    const standing = world.moveRaw(at, { x: 0, y: -.6, z: 0 }, half, height);
    if (!standing.grounded || hazardCost(world,center,standing,half,height) === Infinity) continue;
    const start = { x: center.x, y: center.y + height / 2, z: center.z };
    if (world.sweepBox(start, { x: standing.x - center.x, y: standing.y - center.y, z: standing.z - center.z },
      { x: half, y: height / 2, z: half }) !== 1) continue;
    const baby = system.spawn(mob.definition.id, standing, { baby: true });
    if (!baby) continue;
    // The newborn and both parent updates are made in the same tick.
    for (const parent of [mob, mate]) {
      parent.loveTicks = 0;
      parent.breedingCooldown = 6000;
      parent.bredOnTick = system.tickCount;
      parent.breedProgress = 0;
      parent.mate = null;
    }
    world.onMobEffect?.(mob, 'heart');
    world.onMobEffect?.(mate, 'heart');
    return;
  }
}

function dryPath(mob, system, goal) {
  const { world } = system;
  if (goal === 'escape' || goal === 'douse') {
    const water = mob.definition.passive && mob.burnTicks > 0;
    return planPath(mob, world, { escape: goal === 'escape', water, score: at => {
      if (at.inWater) return 12 - distance(at,mob);
      if (hazardCost(world,at,at,mob.width/2,mob.height) === Infinity) return -Infinity;
      return goal === 'escape' ? 6 - distance(at,mob) : -Infinity;
    } });
  }
  if (goal === 'panic') {
    let dx = mob.x - mob.attacker.x, dz = mob.z - mob.attacker.z;
    if (Math.hypot(dx, dz) < 1e-8) {
      dx = -Math.sin(mob.yaw);
      dz = -Math.cos(mob.yaw);
    }
    const length = Math.hypot(dx, dz);
    const target = { x: mob.x + dx / length * 9, y: mob.y, z: mob.z + dz / length * 9 };
    if (clearShortcut(world, mob, target)) return [target];
    return planPath(mob, world, { score: at => distance(at, mob.attacker) });
  }
  if (goal === 'parent' || goal === 'carrot' || goal === 'breed') {
    const target = goal === 'parent' ? mob.parent : goal === 'carrot' ? system.player : mob.mate;
    const stop = goal === 'carrot' ? 2.45 : goal === 'breed' ? 1.65 : 1.5;
    const separation = distance(mob, target);
    if (separation <= stop) return [];
    const ratio = (separation - stop) / separation;
    const point = { x: mob.x + (target.x - mob.x) * ratio, y: target.y, z: mob.z + (target.z - mob.z) * ratio };
    if (clearShortcut(world, mob, point)) return [point];
    return planPath(mob, world, { score: at => -Math.abs(distance(at, target) - stop) });
  }

  const { minDistance = 3, maxDistance = 10 } = mob.definition.wander ?? {};
  const angle = world.random() * Math.PI * 2;
  const radius = minDistance + world.random() * (maxDistance - minDistance);
  const destination = { x: mob.x + Math.cos(angle) * radius, z: mob.z + Math.sin(angle) * radius };
  return planPath(mob, world, {
    score: at => -distance(at, destination)
      + (!mob.definition.wander && world.blockIdAt(Math.floor(at.x), Math.ceil(at.y - 1e-6) - 1, Math.floor(at.z)) === 'grass.block' ? .75 : 0),
  });
}

function passedWaypoint(mob, point) {
  const from = mob.routeStart;
  const x = point.x - from.x, z = point.z - from.z;
  const length = Math.hypot(x, z);
  if (length < .001) return true;
  const dx = mob.x - point.x, dz = mob.z - point.z;
  return dx * x + dz * z >= 0 && Math.abs(dx * z - dz * x) / length < .12;
}

export function steerRoute(mob, world, tick) {
  const route = mob.path;
  if (!route.length) return null;
  if (tick >= mob.lookAheadAt) {
    mob.lookAheadAt = tick + 4;
    const farthest = Math.min(route.length - 1, 4);
    for (let i = farthest; i > 0; i--) {
      if (!clearShortcut(world, mob, route[i])) continue;
      route.splice(0, i);
      mob.routeStart = { x: mob.x, z: mob.z };
      break;
    }
  }
  const point = route[0];
  const separation = distance(mob, point), sameLevel = Math.abs(mob.y - point.y) < .12;
  if (separation < .04 && !sameLevel) {
    // The surface changed or the pig landed on a different level.
    route.length = 0;
    return null;
  }
  if (sameLevel && (separation < .04 || passedWaypoint(mob, point))) {
    mob.routeStart = route.shift();
    mob.lookAheadAt = tick;
  }
  const next = route[0];
  if (next && !mobInHazard(world,mob) && hazardCost(world,mob,next,mob.width/2,mob.height) === Infinity) {
    invalidateMobRoute(mob,tick);
    return null;
  }
  return next ?? null;
}

function planRoute(mob, system, goal, medium) {
  const tick = system.tickCount;
  if (mob.launched && !medium.inWater) return null;
  if (goal === 'shore') {
    if (tick >= mob.planAt && system.requestPath()) {
      mob.shore = shoreTarget(mob, system.world);
      mob.planAt = tick + 16;
    }
    if (mob.shore && hazardCost(system.world,mob,mob.shore,mob.width/2,mob.height) === Infinity) invalidateMobRoute(mob,tick);
    return mob.shore;
  }
  if (!mob.grounded && goal !== 'escape') return null;
  if (!mob.path.length && tick >= mob.planAt && system.requestPath()) {
    mob.path = dryPath(mob, system, goal);
    mob.routeStart = { x: mob.x, z: mob.z };
    mob.lookAheadAt = tick;
    mob.planAt = tick + (goal === 'wander' ? 22 + Math.floor(system.world.random() * 42) : 20);
  }
  const point = steerRoute(mob, system.world, tick);
  if (!point && mob.routeStart && !mob.path.length) {
    mob.routeStart = null;
    const pause = goal === 'wander' ? mob.definition.wander?.pause ?? 15 : 5;
    mob.planAt = Math.max(mob.planAt, tick + pause);
  }
  return point;
}

export function tickGroundMob(mob, system) {
  const { world, tickCount: tick } = system;
  const medium = livingFluid(world, mob);
  if (mob.baby && (!mob.parent?.alive || (tick + mob.id) % 20 === 0)) {
    let nearest = 12;
    mob.parent = null;
    for (const adult of system.active) {
      if (!adult.alive || adult.baby || adult.definition !== mob.definition) continue;
      const separation = distance(adult, mob);
      if (separation < nearest && Math.abs(adult.y - mob.y) <= 3) { nearest = separation; mob.parent = adult; }
    }
  }
  const goal = goalFor(mob, system, medium.inWater);
  if (mob.definition.graze?.(mob, system, goal)) {
    mob.vx = mob.vz = 0;
    moveLivingMob(world, mob, { medium });
    return;
  }
  const target = goal === 'breed' ? mob.mate : goal === 'carrot' ? system.player : goal === 'parent' ? mob.parent : null;
  if (goal !== mob.goal || target !== mob.routeTarget) {
    mob.goal = goal;
    mob.routeTarget = target;
    mob.path.length = 0;
    mob.routeStart = null;
    mob.blockedRouteTicks = 0;
    mob.planAt = goal === 'wander' ? tick + 12 + mob.id % 20 : tick;
    mob.shore = null;
  }

  const close = goal === 'carrot' && breedingDistance(mob, target) <= 2.5
    || goal === 'breed' && breedingDistance(mob, target) <= 1.7;
  if (close) { mob.path.length = 0; mob.routeStart = null; }
  const point = close ? null : planRoute(mob, system, goal, medium);
  const dx = point ? point.x - mob.x : 0, dz = point ? point.z - mob.z : 0;
  const length = Math.hypot(dx, dz);
  if (medium.inWater || (mob.grounded || goal === 'escape') && !mob.launched) {
    const speed = ['panic','escape','douse'].includes(goal) ? mob.definition.panicSpeed ?? FLEE_PER_TICK : goal === 'carrot' ? FOLLOW_PER_TICK : goal === 'parent' ? WALK_PER_TICK * 1.1
      : medium.inWater ? WALK_PER_TICK * .7 : mob.definition.wander?.speed ?? WALK_PER_TICK;
    // Only the destination gets a gradual brake. Intermediate corners carry
    // speed, with a cap at the turn point when there is no safe shortcut.
    const desired = Math.min(speed, mob.path.length > 1 ? length : length * .48);
    const ratio = length ? desired / length : 0;
    const steering = medium.inWater ? .24 : .52;
    mob.vx += (dx * ratio - mob.vx) * steering;
    mob.vz += (dz * ratio - mob.vz) * steering;
  }
  guardMobTravel(world,mob,tick);
  const navigating = mob.grounded && !mob.launched && !medium.inWater && length > .1;
  const move = moveLivingMob(world, mob, { medium, stepHeight: STEP_HEIGHT });
  if (navigating && (move.blocked.x || move.blocked.z)) {
    mob.blockedRouteTicks++;
    if (mob.blockedRouteTicks >= 2) {
      mob.path.length = 0;
      mob.routeStart = null;
      mob.planAt = tick + 8 + mob.id % 5;
    }
  } else mob.blockedRouteTicks = 0;
  if (Math.hypot(move.moved.x, move.moved.z) > .015) {
    mob.yaw += angleDifference(mob.yaw, Math.atan2(-move.moved.x, -move.moved.z)) * .28;
  } else if (goal === 'carrot' || goal === 'breed') {
    mob.yaw += angleDifference(mob.yaw, Math.atan2(mob.x - target.x, mob.z - target.z)) * .16;
  }
  const player = system.player;
  const glance = player && distance(player, mob) <= 6 && Math.abs(player.y - mob.y) < 4 && (tick + mob.id * 7) % 150 < 45;
  const lookAt = goal === 'carrot' || goal === 'breed' ? target : glance ? player : null;
  const look = lookAt ? Math.atan2(mob.x - lookAt.x, mob.z - lookAt.z) : mob.yaw + Math.sin((tick + mob.id * 12) * .04) * (length ? .12 : .45);
  const headYaw = Math.max(-.65, Math.min(.65, angleDifference(mob.yaw, look)));
  mob.headYaw += (headYaw - mob.headYaw) * .18;
  const headPitch = lookAt ? Math.min(.35, Math.atan2(lookAt.y + 1 - mob.y, distance(lookAt, mob))) : 0;
  mob.headPitch += (headPitch - mob.headPitch) * .18;
  tryBreed(mob, system);
  if (mob.y < -64) { mob.health = 0; mob.deathTicks = 20; }
}

export const PIG = Object.freeze({
  id: 'pig', food: 'carrot', passive: true, knockbackResistance: 0, width: .9, height: .9, health: 10, suffocates: true, growthTicks: 24000,
  visibility: { bounds: { radius: 1.2, offset: { y: .45 } } },
  tick: tickGroundMob,
  tickState(mob, system) {
    if (mob.breedingCooldown > 0 && mob.bredOnTick !== system.tickCount) mob.breedingCooldown--;
    if (mob.loveTicks > 0 && --mob.loveTicks % 20 === 0 && mob.loveTicks > 0) system.world.onMobEffect?.(mob, 'heart');
  },
  feed(mob, world) {
    if (!mob.alive) return false;
    if (mob.baby) {
      if (mob.growthTicks <= 0) return false;
      mob.growthTicks = Math.max(0, mob.growthTicks - Math.max(1, Math.floor(mob.growthTicks * .1)));
    } else {
      if (mob.breedingCooldown > 0 || mob.loveTicks > 0) return false;
      mob.loveTicks = 600;
    }
    world.onMobEffect?.(mob, 'heart');
    return true;
  },
  onHurt(mob, attacker, system) {
    if (!attacker) return;
    if (mob.attacker !== attacker || mob.goal !== 'panic' || mob.launched) {
      mob.path.length = 0;
      mob.routeStart = null;
      mob.planAt = 0;
    }
    mob.attacker = attacker;
    mob.panicUntil = (system?.tickCount ?? 0) + 100;
  },
  onDeath(mob, system) {
    if (!mob.baby && system) system.world.emitDrop({ id: mob.burnTicks > 0 ? 'cooked.porkchop' : 'raw.porkchop', count: 1 + Math.floor(system.world.random() * 3) }, { x: mob.x, y: mob.y + .24, z: mob.z });
  },
});
