import { playerBounds, rayBox } from './voxel-world.js';

const axes = ['x','y','z'];
const pointAt = (at, direction, distance) => ({
  x:at.x+direction.x*distance, y:at.y+direction.y*distance, z:at.z+direction.z*distance,
});
const within = (point,{ min,max },padding=0) => axes.every(axis =>
  point[axis]>=min[axis]-padding && point[axis]<=max[axis]+padding);
const solid = { solidOnly:true, collisionShapes:true };
const throwTypes = new Set(['egg', 'snowball', 'ender.pearl']);
const targets = world => world.getPlayerTargets?.() ?? [world.getPlayerTarget?.()].filter(Boolean);
function projectileImpact(world, projectile, from, direction, speed, radius = 0) {
  const players = targets(world);
  const local = projectile.playerShot ? world.getPlayers?.().find(player=>!projectile.shooter?.networkId||player.networkId===projectile.shooter.networkId) : null;
  const life = projectile.shooter?.projectileLife;
  const shooter = local && (!projectile.kind || life !== undefined && life === local.projectileLife) ? local : projectile.shooter;
  const expand = bounds => radius ? {
    min: Object.fromEntries(axes.map(a=>[a,bounds.min[a]-radius])), max: Object.fromEntries(axes.map(a=>[a,bounds.max[a]+radius])),
  } : bounds;
  if (!projectile.clearShooter && (!shooter || !within(from, shooter.bounds ?? playerBounds(shooter), radius + .05))) projectile.clearShooter = true;
  const fraction = radius ? world.sweepBox(from, pointAt({x:0,y:0,z:0}, direction, speed), radius) : 1;
  const block = radius ? fraction < 1 && { distance: fraction * speed } : world.raycastRaw(from,direction,speed,solid);
  let nearest = block?.distance ?? speed, entity = null;
  const check = (candidate,bounds) => {
    if (!projectile.clearShooter && candidate === shooter) return;
    const {min,max} = expand(bounds);
    const hit = rayBox(from,direction,min,max,nearest);
    if (hit && (!block && !entity || hit.distance < nearest)) { nearest = hit.distance; entity = candidate; }
  };
  for (const player of players) check(player,playerBounds(player));
  for (const mob of world.mobs.entities) if (mob.alive) check(mob,mob.bounds);
  return { players, shooter, block, entity, nearest };
}
export class Arrows {
  constructor(world) { this.world = world; this.entities = []; this.serial = 0; }
  spawn(origin, aim, { shooter, speed, critical=false, playerShot=false, pickup=false, spread=1, burning=false }) {
    const length = Math.hypot(aim.x,aim.y,aim.z);
    if (!length || !Number.isFinite(length) || !Number.isFinite(speed) || speed <= 0
      || !axes.every(axis=>Number.isFinite(origin[axis]))) return null;
    const jitter = () => (this.world.random()-this.world.random())*.0075*spread;
    const direction = { x:aim.x/length+jitter(), y:aim.y/length+jitter(), z:aim.z/length+jitter() };
    const arrow = { id:++this.serial, ...origin, previous:{...origin}, direction, speed, critical,
      shooter, playerShot, pickup, burning, clearShooter:false, lodged:null, lodgedTicks:0, age:0,
      vx:direction.x*speed, vy:direction.y*speed, vz:direction.z*speed };
    this.entities.push(arrow);
    return arrow;
  }
  throw(kind, origin, aim, shooter) {
    if (!throwTypes.has(kind)) return null;
    const projectile = this.spawn(origin, aim, { shooter, speed: 1.5, playerShot: true });
    if (!projectile) return null;
    Object.assign(projectile, { kind, vx: projectile.vx + (shooter.vx??0), vz: projectile.vz + (shooter.vz??0),
      vy: projectile.vy + (shooter.grounded ? 0 : shooter.vy??0) });
    this.world.onSound?.('projectile.' + kind + '.throw',origin);
    return projectile;
  }
  tick() { this.entities = this.entities.filter(arrow => this.move(arrow)); }
  move(arrow) {
    const world = this.world;
    const from = arrow.previous = { x:arrow.x,y:arrow.y,z:arrow.z };
    if (arrow.y < -64 || !arrow.lodged && ++arrow.age > 2400) return false;
    if (arrow.kind) return this.moveThrown(arrow,from);
    if (arrow.lodged) {
      const before = pointAt(arrow,arrow.direction,-.02);
      const support = world.raycastRaw(before,arrow.direction,.04,solid);
      const same = support && axes.every(axis => support[axis] === arrow.lodged[axis]);
      if (same) {
        if (++arrow.lodgedTicks >= 1200) return false;
        if (arrow.pickup && targets(world).some(player=>within(arrow,playerBounds(player),.18)&&world.pickupArrow?.(player))) {
          world.onSound?.('item.pickup');
          return false;
        }
        return true;
      }
      arrow.lodged = null;
      arrow.lodgedTicks = 0;
      arrow.vx = arrow.direction.x*.08;
      arrow.vy = -.05;
      arrow.vz = arrow.direction.z*.08;
    }

    const speed = Math.hypot(arrow.vx,arrow.vy,arrow.vz);
    if (!speed) { arrow.vy = -.05; return true; }
    const direction = arrow.direction = { x:arrow.vx/speed,y:arrow.vy/speed,z:arrow.vz/speed };
    const { players, block, shooter, entity, nearest } = projectileImpact(world,arrow,from,direction,speed);

    Object.assign(arrow,pointAt(from,direction,nearest));
    const wet = world.fluids.touchesPath(from,arrow,.015,.03);
    arrow.burning = !wet && (arrow.burning || this.crossesFire(from, arrow, direction, nearest));
    if (entity) {
      if (entity.definition?.avoidProjectile?.(entity,world)) return false;
      const base = Math.ceil(speed*2);
      const damage = base + (arrow.critical ? Math.floor(world.random()*(Math.floor(base/2)+2)) : 0);
      const applied = players.includes(entity) ? world.hitPlayer?.(damage,'projectile',shooter,direction,entity)
        : world.mobs.takeDamage(entity,damage,shooter,direction,'projectile');
      if (applied > 0) { world.onSound?.('arrow.entity',arrow); return false; }
      arrow.vx *= -.1; arrow.vy *= -.1; arrow.vz *= -.1;
      Object.assign(arrow,pointAt(arrow,direction,-.001));
      arrow.critical = false;
      return true;
    }
    if (block) {
      if (arrow.burning && world.explosions.prime(block.x, block.y, block.z, { owner: shooter })) return false;
      world.onSound?.('arrow.hit',arrow);
      arrow.lodged = { x:block.x,y:block.y,z:block.z };
      arrow.vx = arrow.vy = arrow.vz = 0;
      return true;
    }
    if (arrow.critical) world.onArrowTrail?.(arrow);
    const drag = wet ? .60 : .99;
    arrow.vx *= drag; arrow.vy = arrow.vy*drag-.05; arrow.vz *= drag;
    return true;
  }
  moveThrown(projectile,from) {
    const {world} = this, speed = Math.hypot(projectile.vx,projectile.vy,projectile.vz);
    if (!speed) { projectile.vy = -.03; return true; }
    const direction = {x:projectile.vx/speed,y:projectile.vy/speed,z:projectile.vz/speed};
    const { block, entity, shooter, nearest } = projectileImpact(world,projectile,from,direction,speed,.125);
    const at = pointAt(from,direction,nearest);
    Object.assign(projectile,at,{direction});
    if (block || entity) {
      const {kind} = projectile;
      entity?.definition?.avoidProjectile?.(entity,world);
      world.onThrowableImpact?.(kind,at);
      if (kind === 'ender.pearl') world.teleportFromPearl?.(shooter,at,direction);
      if (kind === 'snowball' && entity?.definition?.id === 'blaze') world.mobs.takeDamage(entity,3,shooter,direction,'projectile');
      if (kind === 'egg' && world.random() < 1/8) {
        const count = world.random() < 1/32 ? 4 : 1, back = pointAt(at,direction,-.2);
        for (let i=0;i<count;i++) {
          for (const [x,y,z] of [[0,0,0],[.24,0,0],[-.24,0,0],[0,0,.24],[0,0,-.24],[0,.3,0]]) {
            if (world.mobs.spawn('chicken',{x:back.x+x,y:back.y+y,z:back.z+z},{baby:true})) break;
          }
        }
      }
      return false;
    }
    const drag = world.fluids.touchesPath(from,at,.125,.25) ? .8 : .99;
    projectile.vx *= drag; projectile.vz *= drag; projectile.vy = projectile.vy*drag-.03;
    return true;
  }
  crossesFire(from, to, direction, length) {
    const pending = this.world.fire.pending;
    if (!pending.size) return false;
    const min = {}, max = {};
    for (const axis of axes) {
      min[axis] = Math.floor(Math.min(from[axis], to[axis]));
      max[axis] = Math.floor(Math.max(from[axis], to[axis]));
      if (!Number.isSafeInteger(min[axis]) || !Number.isSafeInteger(max[axis])) return false;
    }
    for (let x = min.x; x <= max.x; x++) for (let y = min.y; y <= max.y; y++) for (let z = min.z; z <= max.z; z++) {
      if (pending.has(`${x},${y},${z}`) && rayBox(from, direction, { x, y, z }, { x: x + 1, y: y + 1, z: z + 1 }, length)) return true;
    }
    return false;
  }
}
