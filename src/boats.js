import { isWater, isWaterSource, fluidSurfacePlanes } from './fluid-surface.js';
import { playerBounds } from './player-bounds.js';
import { angleDifference, wrapAngle } from './player-animation.js';
import { rayBox } from './voxel-world.js';
import { WOOD_FAMILIES } from './wood-families.js';

export const BOAT_HALF_WIDTH = 11 / 16;
export const BOAT_HEIGHT = 9 / 16;
const SEAT_HEIGHT = 3 / 16;
const EPSILON = 1e-7;
const TURN = Math.PI / 180;
const STROKE_STEP = Math.PI / 8;
const FULL_STROKE = 2 * Math.PI;
const BOARDING_ANIMALS = new Set(['pig', 'cow', 'sheep', 'chicken']);
const WOODS = new Set(WOOD_FAMILIES.map(([id]) => id));
const axes = ['x', 'y', 'z'];
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const point = ({ x, y, z }) => ({ x, y, z });
const overlaps = (a, b) => axes.every(axis => a.min[axis] < b.max[axis] - EPSILON && a.max[axis] > b.min[axis] + EPSILON);
const forward = yaw => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });
const boatBounds = at => playerBounds(at, BOAT_HALF_WIDTH, BOAT_HEIGHT);

export function boatLookYaw(heading, aim) {
  return wrapAngle(heading + clamp(angleDifference(heading, aim), -105 * TURN, 105 * TURN));
}

// These two planes use the same diagonal as the world water mesh.
function surfacePlanes(world, { x, y, z }) {
  return fluidSurfacePlanes(world,x,y,z);
}

function waterTarget(world, origin, direction, reach) {
  if (!world.fluids.hasWater || !direction.y) return null;
  const end = Object.fromEntries(axes.map(axis => [axis, origin[axis] + direction[axis] * reach]));
  const min = Object.fromEntries(axes.map(axis => [axis, Math.min(origin[axis], end[axis]) - 1]));
  const max = Object.fromEntries(axes.map(axis => [axis, Math.max(origin[axis], end[axis]) + EPSILON]));
  let nearest = null;
  for (const block of world.fluids.inBox(min,max)) {
    const { x, y, z } = block;
    if (isWater(world.blockAt(x, y + 1, z))) continue;
    const u = origin.x - x, v = origin.z - z;
    for (const [index, [base, a, b]] of surfacePlanes(world, block).entries()) {
      const denominator = direction.y - a * direction.x - b * direction.z;
      if (Math.abs(denominator) < EPSILON) continue;
      const distance = (base + a * u + b * v - origin.y) / denominator;
      if (distance < 0 || distance > reach || nearest && distance >= nearest.distance) continue;
      const dx = u + direction.x * distance, dz = v + direction.z * distance;
      if (dx < -EPSILON || dx > 1 + EPSILON || dz < -EPSILON || dz > 1 + EPSILON) continue;
      if (index === 0 ? dx > dz + EPSILON : dz > dx + EPSILON) continue;
      nearest = { distance, point: { x: x + dx, y: base + a * dx + b * dz, z: z + dz } };
    }
  }
  return nearest;
}

function footprint({ min, max }) {
  const cells = [];
  if (![min.x, max.x, min.z, max.z].every(v => Number.isSafeInteger(Math.floor(v)))) return cells;
  for (let x = Math.floor(min.x + EPSILON); x < max.x - EPSILON; x++) {
    for (let z = Math.floor(min.z + EPSILON); z < max.z - EPSILON; z++) cells.push({ x, z });
  }
  return cells;
}

function waterHeights(world, block, { min, max }) {
  const { x, z } = block;
  const u0 = Math.max(0, min.x - x), u1 = Math.min(1, max.x - x);
  const v0 = Math.max(0, min.z - z), v1 = Math.min(1, max.z - z);
  if (u0 >= u1 || v0 >= v1) return [];
  const planes = surfacePlanes(world, block);
  const points = [[u0,v0], [u0,v1], [u1,v0], [u1,v1]];
  // The shared diagonal can be a ridge or a valley inside the hull's footprint.
  const start = Math.max(u0, v0), end = Math.min(u1, v1);
  if (start < end) points.push([start,start], [end,end]);
  return points.map(([u,v]) => {
    const [base,a,b] = planes[u <= v ? 0 : 1];
    return base + a * u + b * v;
  });
}

function* waterCells(world, bounds, low, high) {
  if (!world.fluids.hasWater) return;
  const { min, max } = bounds;
  const area = (Math.ceil(max.x) - Math.floor(min.x)) * (Math.ceil(max.z) - Math.floor(min.z));
  // Normal movement probes a few cells. Long sweeps visit the sparse index.
  if (area * (high - low + 1) <= 32) {
    for (const { x,z } of footprint(bounds)) for (let y = low; y <= high; y++) {
      const block = world.blockAt(x,y,z);
      if (isWater(block)) yield block;
    }
    return;
  }
  for (const { x,y,z } of world.fluids.inBox({ ...min, y:low }, { ...max, y:high+1 })) {
    if (y >= low && y <= high) yield world.blockAt(x,y,z);
  }
}

function highestWater(world, bounds, low, high, visit = () => {}) {
  let highest = -Infinity;
  for (const block of waterCells(world, bounds, low, high)) {
    const surface = Math.max(...waterHeights(world, block, bounds));
    highest = Math.max(highest, surface);
    visit(block, surface);
  }
  return highest;
}

function fullySubmerged(world, boat) {
  const bounds = boat.bounds;
  return footprint(bounds).every(({ x,z }) => {
    for (let y = Math.floor(bounds.min.y + EPSILON); y < bounds.max.y - EPSILON; y++) {
      const block = world.blockAt(x,y,z);
      if (!isWater(block) || Math.min(...waterHeights(world, block, bounds)) < Math.min(y + 1, bounds.max.y) - EPSILON) return false;
    }
    return true;
  });
}

const SURFACE_TRIANGLES = [[[0,0], [0,1], [1,1]], [[0,0], [1,1], [1,0]]];
function clipPolygon(points, insideDistance) {
  const clipped = [];
  for (const [i, current] of points.entries()) {
    const previous = points[(i + points.length - 1) % points.length];
    const a = insideDistance(previous), b = insideDistance(current);
    if ((a < 0) !== (b < 0)) {
      const t = a / (a - b);
      clipped.push([previous[0] + (current[0] - previous[0]) * t, previous[1] + (current[1] - previous[1]) * t]);
    }
    if (b >= 0) clipped.push(current);
  }
  return clipped;
}

// Sweep one horizontal component through intervals where the hull has water
// at its base. The intervals come from the actual two surface triangles, so
// neither a thin dry gap nor a high spot on a flowing slope is skipped.
function limitToWater(world, at, axis, motion, baseY) {
  const { min, max } = boatBounds(at), other = axis === 'x' ? 'z' : 'x';
  const index = axis === 'x' ? 0 : 1, sign = Math.sign(motion), intervals = [];
  min[axis] += Math.min(0, motion);
  max[axis] += Math.max(0, motion);
  for (const cell of waterCells(world, { min, max }, Math.floor(baseY - EPSILON), Math.floor(baseY))) {
    const low = min[other] - cell[other] + EPSILON, high = max[other] - cell[other] - EPSILON;
    for (const [i, [base, a, b]] of surfacePlanes(world, cell).entries()) {
      if (base + Math.max(0,a) + Math.max(0,b) < baseY - EPSILON) continue;
      let wet = clipPolygon(SURFACE_TRIANGLES[i], p => p[1-index] - low);
      wet = clipPolygon(wet, p => high - p[1-index]);
      wet = clipPolygon(wet, ([u,v]) => base + a*u + b*v - baseY + EPSILON);
      if (!wet.length) continue;
      const distances = wet.map(p => (cell[axis] + p[index] - at[axis]) * sign);
      intervals.push([Math.min(...distances) - BOAT_HALF_WIDTH + 2 * EPSILON,
        Math.max(...distances) + BOAT_HALF_WIDTH - 2 * EPSILON]);
    }
  }
  let safe = 0;
  for (const [start,end] of intervals.sort((a,b) => a[0] - b[0])) {
    if (start > safe + EPSILON) break;
    safe = Math.max(safe, end);
    if (safe >= Math.abs(motion)) return motion;
  }
  return safe * sign;
}

export function boatEnvironment(world, boat) {
  const bounds = boatBounds(boat);
  let submerged = null;
  const surface = highestWater(world, bounds, Math.floor(boat.y - EPSILON), Math.floor(bounds.max.y),
    (block, height) => {
      if (height <= bounds.max.y + EPSILON) return;
      if (!isWaterSource(block)) submerged = 'flowing';
      else submerged ??= 'source';
    });
  if (submerged) return { state: submerged, surface, retention: submerged === 'source' ? .45 : .90 };
  if (surface >= boat.y - EPSILON) return { state: 'floating', surface, retention: .90 };
  let sum = 0, count = 0;
  for (const { x, z } of footprint(bounds)) for (let y = Math.floor(boat.y - 1.5); y < boat.y; y++) {
    const block = world.blockAt(x, y, z);
    if (!block?.definition.solid) continue;
    const supported = world.boxesFor(block).some(box => Math.abs(boat.y - box.max.y) < EPSILON * 2
      && bounds.min.x < box.max.x - EPSILON && bounds.max.x > box.min.x + EPSILON
      && bounds.min.z < box.max.z - EPSILON && bounds.max.z > box.min.z + EPSILON);
    if (supported) { sum += block.definition.slipperiness ?? .60; count++; }
  }
  return count ? { state: 'land', retention: sum / count } : { state: 'air', retention: .90 };
}

function boatSnapshot(boat) {
  return { ...point(boat), yaw: boat.yaw, leftPhase: boat.leftPhase, rightPhase: boat.rightPhase };
}

function createBoat(id, wood, at, yaw) {
  const boat = { id, wood, ...point(at), yaw: wrapAngle(yaw), vx:0, vy:0, vz:0,
      turnRate:0, leftPhase:0, rightPhase:0, submergedTicks:0, damage:0, hurtTicks:0, hurtSign:1, riders:[],
      get bounds() { return boatBounds(this); } };
  boat.previous = boatSnapshot(boat);
  return boat;
}

export class BoatSystem {
  constructor(world) {
    this.world = world;
    this.entities = new Set();
    this.serial = 0;
  }

  spawn(wood, at, yaw = 0) {
    if (!WOODS.has(wood) || !axes.every(axis => Number.isSafeInteger(Math.floor(at[axis])))) return null;
    const boat = createBoat(++this.serial, wood, at, yaw);
    const bounds = boat.bounds;
    if (this.world.hasSolidInBox(bounds.min, bounds.max)
      || this.overlaps(bounds)
      || (this.world.getPlayers?.() ?? []).some(player => overlaps(bounds, playerBounds(player)))
      || this.world.mobs.entities.some(mob => mob.alive && overlaps(bounds, mob.bounds))) return null;
    this.entities.add(boat);
    return boat;
  }

  overlaps(bounds) {
    for (const boat of this.entities) if (overlaps(bounds, boat.bounds)) return true;
    return false;
  }

  place(wood, { origin, direction, reach }, yaw) {
    const solid = this.world.raycast(origin, direction, reach, { solidOnly:true, collisionShapes:true });
    const water = waterTarget(this.world, origin, direction, solid?.distance ?? reach);
    const at = water?.point ?? (solid?.normal.y > 0 ? solid.point : null);
    return at ? this.spawn(wood, at, yaw) : null;
  }

  target(origin, direction, reach, excluded, obstruction) {
    let nearest = null, distance = reach;
    for (const boat of this.entities) {
      if (boat === excluded) continue;
      const { min, max } = boat.bounds;
      const hit = rayBox(origin, direction, min, max, distance);
      if (!hit || obstruction && hit.distance >= obstruction.distance) continue;
      nearest = boat;
      distance = hit.distance;
    }
    return nearest ? { boat:nearest, distance } : null;
  }

  seat(boat, index) {
    const f = forward(boat.yaw), offset = index > 0 ? -.6 : boat.riders.length > 1 ? .2 : 0;
    return { x:boat.x + f.x * offset, y:boat.y + SEAT_HEIGHT, z:boat.z + f.z * offset };
  }

  board(boat, rider) {
    if (!this.entities.has(boat) || boat.riders.length >= 2 || boat.submergedTicks >= 60
      || rider.player.riding || rider.vitals.dead || rider.sleeping) return false;
    // A player taking over a boat with an animal occupies the driver seat.
    if (boat.riders.length === 1 && !boat.riders[0].player) boat.riders.unshift(rider);
    else boat.riders.push(rider);
    rider.player.riding = boat;
    this.syncRiders(boat);
    return true;
  }

  syncRiders(boat) {
    boat.riders.forEach((rider, index) => rider.followBoat(this.seat(boat, index), boat.yaw));
  }

  boardAnimals(boat) {
    if (boat.riders.length >= 2 || boat.riders[0]?.player || boat.submergedTicks >= 60) return;
    const area = playerBounds({ ...point(boat), y:boat.y + .01 }, BOAT_HALF_WIDTH + .2, BOAT_HEIGHT - .02);
    let canBoard;
    for (const mob of this.world.mobs.entities) {
      if (!mob.alive || mob.riding || mob.boatRemountAt > this.world.mobs.tickCount || !BOARDING_ANIMALS.has(mob.definition.id)
        || mob.width >= BOAT_HALF_WIDTH * 2 || !overlaps(area, mob.bounds)) continue;
      canBoard ??= ['floating', 'land'].includes(boatEnvironment(this.world, boat).state);
      if (!canBoard) break;
      boat.riders.push(mob);
      mob.riding = boat;
      mob.path.length = 0;
      if (boat.riders.length === 2) break;
    }
  }

  exitPosition(boat, rider) {
    const { world } = this, body = rider.player ?? rider;
    const half = rider.player ? .3 * body.size : body.width / 2;
    const height = rider.player ? 1.8 * body.size : body.height;
    const distance = BOAT_HALF_WIDTH + half + .16;
    const ahead = forward(boat.yaw);
    const options = [[-ahead.z,ahead.x], [ahead.z,-ahead.x], [ahead.x,ahead.z], [-ahead.x,-ahead.z]];
    let fallback = null;
    for (const [dx,dz] of options) {
      const r = distance / Math.max(Math.abs(dx), Math.abs(dz));
      const at = { x:boat.x + dx*r, y:body.y, z:boat.z + dz*r };
      const clear = position => {
        const bounds = playerBounds(position, half, height);
        return !world.hasSolidInBox(bounds.min,bounds.max) && !this.overlaps(bounds)
          && !world.lava.sample(bounds.min,bounds.max).inWater
          && !(world.getPlayers?.() ?? []).some(other => other !== body && overlaps(bounds, playerBounds(other)))
          && !world.mobs.entities.some(other => other !== body && other.alive && overlaps(bounds, other.bounds));
      };
      const raised = { ...at, y:at.y + .6 };
      if (clear(raised)) {
        const ground = world.moveRaw(raised, { x:0,y:-1,z:0 }, half, height);
        if (ground.grounded && clear(ground)) return ground;
      }
      if (!fallback && clear(at)) fallback = at;
    }
    return fallback;
  }

  dismount(rider, { forced = false, move = true } = {}) {
    const boat = (rider.player ?? rider).riding;
    if (!boat) return false;
    const exit = move ? this.exitPosition(boat, rider) : null;
    if (!exit && !forced) return false;
    const index = boat.riders.indexOf(rider);
    if (index !== -1) boat.riders.splice(index, 1);
    rider.leaveBoat(exit);
    if (!rider.player) rider.boatRemountAt = this.world.mobs.tickCount + 60;
    this.syncRiders(boat);
    return true;
  }

  remove(boat, drop = false) {
    if (!this.entities.delete(boat)) return false;
    for (const rider of [...boat.riders]) this.dismount(rider, { forced:true });
    if (drop) this.world.emitDrop({ id:boat.wood + '.boat', count:1 }, { ...point(boat), y:boat.y + .2 });
    return true;
  }

  hit(boat, amount, creative) {
    if (!this.entities.has(boat) || !creative && !(Number.isFinite(amount) && amount > 0)) return false;
    boat.damage += amount * 10;
    if (creative || boat.damage > 40) this.remove(boat, !creative);
    else {
      boat.hurtTicks = 10;
      boat.hurtSign = -boat.hurtSign;
    }
    return true;
  }

  clear() {
    for (const boat of this.entities) for (const rider of [...boat.riders]) this.dismount(rider, { forced:true, move:false });
    this.entities.clear();
  }

  save() {
    return [...this.entities].map(({id,wood,x,y,z,yaw,vx,vy,vz,damage,turnRate,submergedTicks}) =>
      ({id,wood,x,y,z,yaw,vx,vy,vz,damage,turnRate,submergedTicks}));
  }

  networkSnapshot(saved,prior=saved) {
    const baseline=new Map(prior.map(state=>[state.id,state]));
    const existing=new Map([...this.entities].map(boat=>[boat.id,boat]));
    this.entities=new Set(saved.map(state=>{
      const boat=existing.get(state.id)??createBoat(state.id,state.wood,state,state.yaw);
      Object.assign(boat,state,{previous:baseline.get(state.id)??state});
      return boat;
    }));
  }
  load(saved = []) {
    this.clear();
    this.serial = 0;
    for (const at of saved) {
      if (!WOODS.has(at.wood) || !Number.isSafeInteger(at.id) || at.id<=0 || !Number.isFinite(at.yaw)
        || !axes.every(axis=>Number.isSafeInteger(Math.floor(at[axis])))) continue;
      // Restore placed boats even if a solid or entity now overlaps their bounds.
      const boat = createBoat(at.id, at.wood, at, at.yaw);
      for (const key of ['vx','vy','vz','damage','turnRate','submergedTicks']) if (Number.isFinite(at[key])) boat[key]=at[key];
      this.entities.add(boat);
      this.serial=Math.max(this.serial,at.id);
    }
  }

  predictionState(boat,rider) {
    if(!boat)return undefined;
    const {id,wood,x,y,z,yaw,vx,vy,vz,turnRate,leftPhase,rightPhase,submergedTicks,damage,hurtTicks,hurtSign}=boat;
    return {id,wood,x,y,z,yaw,vx,vy,vz,turnRate,leftPhase,rightPhase,submergedTicks,damage,hurtTicks,hurtSign,
      seat:boat.riders.indexOf(rider),occupied:boat.riders.length};
  }
  predictedBoat({seat,occupied,...state},rider) {
    const current=rider.player.riding;
    const boat=current?.id===state.id?current:createBoat(state.id,state.wood,state,state.yaw);
    Object.assign(boat,state);
    boat.previous=boatSnapshot(boat);
    boat.riders=Array(occupied);
    boat.riders[seat]=rider;
    return boat;
  }
  stepBoat(boat,{prediction=false}={}) {
    const {world}=this;
    boat.previous = boatSnapshot(boat);
    boat.damage = Math.max(0, boat.damage - 1);
    boat.hurtTicks = Math.max(0, boat.hurtTicks - 1);
    const medium = boatEnvironment(world, boat);
    const submerged = medium.state === 'source' || medium.state === 'flowing';
    boat.submergedTicks = submerged && fullySubmerged(world, boat) ? boat.submergedTicks + 1 : 0;
    if (!prediction && boat.submergedTicks >= 60) for (const rider of [...boat.riders]) this.dismount(rider, { forced:true });
    const { forward: thrust = 0, right: turn = 0, forwardHeld = thrust > 0, backHeld = thrust < 0 } = boat.riders[0]?.boatControls ?? {};
    if (forwardHeld) {
      boat.leftPhase = boat.rightPhase = advancePaddle(boat.leftPhase || boat.rightPhase, true);
    } else {
      boat.leftPhase = advancePaddle(boat.leftPhase, turn > 0);
      boat.rightPhase = advancePaddle(boat.rightPhase, turn < 0);
    }
    const stroke = (before, after) => after > before && Math.floor((before + Math.PI/2) / (2*Math.PI)) !== Math.floor((after + Math.PI/2) / (2*Math.PI));
    if (!prediction && medium.state !== 'air' && (stroke(boat.previous.leftPhase,boat.leftPhase) || stroke(boat.previous.rightPhase,boat.rightPhase))) {
      world.onSound?.(medium.state === 'land' ? 'boat.land' : 'boat.row',boat);
    }
    boat.turnRate = boat.turnRate * medium.retention + turn * TURN;
    boat.yaw = wrapAngle(boat.yaw - boat.turnRate);
    const f = forward(boat.yaw);
    const acceleration = (forwardHeld ? .04 : 0) - (backHeld ? .005 : 0) + (!forwardHeld && !backHeld && turn ? .005 : 0);
    boat.vx = boat.vx * medium.retention + f.x * acceleration;
    boat.vz = boat.vz * medium.retention + f.z * acceleration;
    boat.vy -= medium.state === 'flowing' ? .0007 : .04;
    const depth = medium.state === 'source' ? .01 : medium.state === 'floating' ? (medium.surface - boat.y) / BOAT_HEIGHT : 0;
    if (depth > 0) boat.vy = (boat.vy + depth * .06153846) * .75;
    const obstacles = [...this.entities].filter(other => other.id !== boat.id).map(other => other.bounds);
    const velocity = { x:boat.vx, y:boat.vy, z:boat.vz };
    const limit = medium.state === 'floating'
      ? (at, axis, motion) => limitToWater(world, at, axis, motion, Math.min(boat.y, at.y)) : null;
    const moved = world.moveRaw(boat, velocity, BOAT_HALF_WIDTH, BOAT_HEIGHT, obstacles, limit);
    let y = moved.y, enteredWater = false;
    if (medium.state === 'air' && y < boat.y) {
      const bounds = boatBounds(moved);
      const surface = highestWater(world, bounds, Math.floor(y), Math.floor(boat.y));
      if (surface >= y && surface <= boat.y && surface > y + EPSILON) {
        const settle = world.moveRaw(moved, { x:0,y:surface-y,z:0 }, BOAT_HALF_WIDTH, BOAT_HEIGHT, obstacles);
        if (!settle.blocked.y) { y = settle.y; enteredWater = true; }
      }
    }
    Object.assign(boat, { x:moved.x, y, z:moved.z,
      vx:moved.blocked.x ? 0 : boat.vx, vz:moved.blocked.z ? 0 : boat.vz,
      vy:moved.blocked.y || enteredWater ? 0 : boat.vy });
    if (!prediction && enteredWater) world.onSound?.('boat.splash',boat);
    if (!prediction) this.boardAnimals(boat);
    this.syncRiders(boat);
  }

  tick() { for(const boat of this.entities)this.stepBoat(boat); }
}

function advancePaddle(phase, active) {
  const next = phase + STROKE_STEP;
  return active && next < FULL_STROKE - EPSILON ? next : 0;
}
