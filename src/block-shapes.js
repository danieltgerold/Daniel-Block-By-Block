import { CHEST_BOUNDS } from './chests.js';
import { cropHeight } from './crop-data.js';
import { BLOCK_TYPES } from './block-types.js';
export const CUBE = Object.freeze([[0, 0, 0, 1, 1, 1]]);
export const DIRECTIONS = Object.freeze({ north: [0, 0, -1], east: [1, 0, 0], south: [0, 0, 1], west: [-1, 0, 0] });
const turns = Object.keys(DIRECTIONS);
export const turnFacing = (facing, amount) => turns[(turns.indexOf(facing) + amount + 4) % 4];
export const facingFromYaw = yaw => turns[((Math.round(-yaw / (Math.PI / 2)) % 4) + 4) % 4];
export const oppositeFacing = facing => turns[(turns.indexOf(facing) + 2) % 4];
const panelThickness = 3 / 16;
const verticalPanel = {
  north: [[0, 0, 1 - panelThickness, 1, 1, 1]], south: [[0, 0, 0, 1, 1, panelThickness]],
  east: [[0, 0, 0, panelThickness, 1, 1]], west: [[1 - panelThickness, 0, 0, 1, 1, 1]],
};
const horizontalPanel = {
  bottom: [[0, 0, 0, 1, panelThickness, 1]], top: [[0, 1 - panelThickness, 0, 1, 1, 1]],
};
const stairBoxCache = new Map();
export function stairShapeAt(block, world) {
  const facing = block.state.facing ?? 'north', half = block.state.half ?? 'bottom';
  const at = direction => { const [x, , z] = DIRECTIONS[direction]; return world.blockAt(block.x + x, block.y, block.z + z); };
  const compatible = other => other?.definition.collisionShape === 'stairs' && (other.state.half ?? 'bottom') === half;
  const guarded = direction => { const side = at(direction); return compatible(side) && side.state.facing === facing; };
  const perpendicular = other => (DIRECTIONS[other.state.facing][0] !== 0) !== (DIRECTIONS[facing][0] !== 0);
  const front = at(facing);
  if (compatible(front) && perpendicular(front) && !guarded(oppositeFacing(front.state.facing))) {
    return front.state.facing === turnFacing(facing, -1) ? 'outer-left' : 'outer-right';
  }
  const back = at(oppositeFacing(facing));
  if (compatible(back) && perpendicular(back) && !guarded(back.state.facing)) {
    return back.state.facing === turnFacing(facing, -1) ? 'inner-left' : 'inner-right';
  }
  return 'straight';
}
export function stairBoxes(state = {}) {
  const facing = state.facing ?? 'north', half = state.half ?? 'bottom', shape = state.shape ?? 'straight';
  const key = `${facing}:${half}:${shape}`; if (stairBoxCache.has(key)) return stairBoxCache.get(key);
  const boxes = [half === 'top' ? [0, .5, 0, 1, 1, 1] : [0, 0, 0, 1, .5, 1]];
  const inHalf = (direction, x, z) => direction === 'north' ? z === 0 : direction === 'south' ? z === 1 : direction === 'west' ? x === 0 : x === 1;
  const side = turnFacing(facing, shape.endsWith('left') ? -1 : 1);
  for (let x = 0; x < 2; x++) for (let z = 0; z < 2; z++) {
    const front = inHalf(facing, x, z), lateral = inHalf(side, x, z);
    const raised = shape.startsWith('outer') ? front && lateral : shape.startsWith('inner') ? front || lateral : front;
    if (raised) boxes.push([x / 2, half === 'top' ? 0 : .5, z / 2, (x + 1) / 2, half === 'top' ? .5 : 1, (z + 1) / 2]);
  }
  boxes.forEach(Object.freeze); Object.freeze(boxes); stairBoxCache.set(key, boxes); return boxes;
}
export function fullCube(block) {
  return Boolean(block?.definition.solid && (block.definition.collisionShape === 'cube'
    || block.definition.collisionShape === 'slab' && block.state?.type === 'double'));
}
export const blockOpaque = block => Boolean(fullCube(block) && (block.definition.opaque || block.definition.collisionShape === 'slab'));
const fenceGroup = block => block.definition.fenceGroup ?? 'wood';
export function fenceConnections(block, world) {
  const group = fenceGroup(block);
  return Object.fromEntries(Object.entries(DIRECTIONS).map(([name, [x, , z]]) => {
    const neighbor = world?.blockAt(block.x + x, block.y, block.z + z);
    const shape = neighbor?.definition.collisionShape;
    if (shape === 'fence') return [name, fenceGroup(neighbor) === group];
    if (shape === 'fence.gate') return [name, group === 'wood' && gateConnects(neighbor, x, z)];
    return [name, blockOpaque(neighbor) || (group === 'nether' && shape === 'stairs' && coversSide(neighbor, x, z))];
  }));
}
function coversSide(block, x, z) {
  const axis = x ? 0 : 2, across = x ? 2 : 0;
  const face = x > 0 || z > 0 ? 0 : 1;
  const boxes = blockBoxes(block, 'selection');
  return [.25, .75].every(y => [.25, .75].every(u => boxes.some(b => b[axis] <= face && b[axis + 3] >= face
    && y > b[1] && y < b[4] && u > b[across] && u < b[across + 3])));
}
export function wallConnections(block,world) {
  return Object.fromEntries(Object.entries(DIRECTIONS).map(([name,[x,,z]])=>{
    const neighbor=world?.blockAt(block.x+x,block.y,block.z+z);
    const shape = neighbor?.definition.collisionShape;
    if (shape === 'wall' || neighbor?.id === 'iron.bars') return [name, true];
    if (shape === 'fence.gate') return [name, gateConnects(neighbor, x, z)];
    const axis = x ? 0 : 2;
    return [name, fullCube(neighbor) || coversRectangle(blockBoxes(neighbor), axis, x + z > 0 ? 0 : 1, [0, 0, 1, 1])];
  }));
}
function gateConnects(block, x, z) {
  const [dx,,dz] = DIRECTIONS[block.state.facing ?? 'north'];
  return dx * x + dz * z === 0;
}
export function coversRectangle(boxes, axis, face, [u0, v0, u1, v1]) {
  const [u, v] = [0, 1, 2].filter(a => a !== axis);
  const touching = boxes.filter(b => b[axis] <= face && b[axis + 3] >= face);
  const cuts = (a, min, max) => [min, ...new Set(touching.flatMap(b => [b[a], b[a+3]]).filter(n => n > min && n < max)), max].sort((a,b) => a-b);
  const us = cuts(u, u0, u1), vs = cuts(v, v0, v1);
  for (let i = 1; i < us.length; i++) for (let j = 1; j < vs.length; j++) {
    const p = (us[i-1]+us[i])/2, q = (vs[j-1]+vs[j])/2;
    if (!touching.some(b => p > b[u] && p < b[u+3] && q > b[v] && q < b[v+3])) return false;
  }
  return true;
}
const wallRanges = { north: [5,0,11,9], south: [5,7,11,16], west: [0,5,9,11], east: [7,5,16,11] };
const wallTests = { north: [7,0,9,9], south: [7,7,9,16], west: [0,7,9,9], east: [7,7,16,9] };
const pixels = values => values.map(n => n / 16);
function turnWallBox([x0,y0,z0,x1,y1,z1],facing) {
  if (facing === 'south') return [1-x1,y0,1-z1,1-x0,y1,1-z0];
  if (facing === 'east') return [1-z1,y0,x0,1-z0,y1,x1];
  if (facing === 'west') return [z0,y0,1-x1,z1,y1,1-x0];
  return [x0,y0,z0,x1,y1,z1];
}
const ladderParts = [[2,0,14,5,16,16],[11,0,14,14,16,16],
  ...[1,5,9,13].map(y => [4,y,13,12,y+2,15])].map(pixels);
const cocoaSizes = [[4,5],[6,7],[8,9]];
const gatePosts = [[0,5,7,2,16,9],[14,5,7,16,16,9]];
const closedGatePanels = [
  [6,6,7,10,15,9],
  [2,6,7,6,9,9], [2,12,7,6,15,9],
  [10,6,7,14,9,9], [10,12,7,14,15,9],
];
const openGatePanels = [
  [0,6,13,2,15,15], [14,6,13,16,15,15],
  [0,6,9,2,9,13], [0,12,9,2,15,13],
  [14,6,9,16,9,13], [14,12,9,16,15,13],
];
const gateBoxCache = new Map();
function gateSelectionBoxes({ facing = 'north', open = false }) {
  const key = `${facing}:${open}`;
  if (!gateBoxCache.has(key)) {
    const boxes = [...gatePosts, ...(open ? openGatePanels : closedGatePanels)].map(([x0,y0,z0,x1,y1,z1]) => {
      if (facing === 'north') return pixels([16-x1,y0,16-z1,16-x0,y1,16-z0]);
      if (facing === 'east') return pixels([z0,y0,16-x1,z1,y1,16-x0]);
      if (facing === 'west') return pixels([16-z1,y0,x0,16-z0,y1,x1]);
      return pixels([x0,y0,z0,x1,y1,z1]);
    });
    gateBoxCache.set(key, boxes);
  }
  return gateBoxCache.get(key);
}
const wallBoxes = ({ post, sides }, collision = false) => {
  const boxes = post ? [[.25,0,.25,.75,collision ? 1.5 : 1,.75]] : [];
  for (const [side, state] of Object.entries(sides)) if (state !== 'none') {
    const [x0,z0,x1,z1] = pixels(wallRanges[side]);
    boxes.push([x0,0,z0,x1,collision ? 1.5 : state === 'tall' ? 1 : 14/16,z1]);
  }
  return boxes;
};
export function wallState(block, world) {
  const stack = [block];
  let above = world?.blockAt(block.x, block.y + 1, block.z), aboveState = null;
  while (above?.definition.collisionShape === 'wall') {
    stack.push(above);
    above = world.blockAt(above.x, above.y + 1, above.z);
  }
  let underside = blockBoxes(above, 'collision', world);
  const forcesPost = above?.definition.forcesWallPost;
  for (let i = stack.length - 1; i >= 0; i--) {
    const links = wallConnections(stack[i], world);
    const covers = area => coversRectangle(underside, 1, 0, pixels(area));
    const sides = Object.fromEntries(Object.keys(links).map(side => [side, !links[side] ? 'none' : covers(wallTests[side]) ? 'tall' : 'low']));
    const isolated = !Object.values(links).some(Boolean);
    const unmatched = links.north !== links.south || links.east !== links.west;
    const tallPair = sides.north === 'tall' && sides.south === 'tall' || sides.east === 'tall' && sides.west === 'tall';
    const post = Boolean(aboveState?.post || isolated || unmatched || !tallPair && (covers([7,7,9,9]) || !aboveState && forcesPost));
    aboveState = { sides, post };
    underside = wallBoxes(aboveState, true);
  }
  return aboveState;
}
export function blockBoxes(block, kind = 'collision', world = null) {
  const shapeType=block?.definition.collisionShape;
  if (shapeType === 'chest') return [CHEST_BOUNDS];
  if (shapeType === 'ladder' && kind !== 'collision') {
    const facing = block.state.facing ?? 'north';
    return kind === 'render' ? ladderParts.map(box => turnWallBox(box,facing)) : verticalPanel[facing];
  }
  if (shapeType === 'cocoa' && kind !== 'collision') {
    const [width,height] = cocoaSizes[block.state.age] ?? cocoaSizes[0];
    const box = pixels([8-width/2,12-height,15-width,8+width/2,12,15]);
    return [turnWallBox(box,oppositeFacing(block.state.facing ?? 'north'))];
  }
  if (kind==='selection' && ['sign','hanging.sign'].includes(shapeType)) {
    const {facing='north',mount='standing'}=block.state;
    const [dx,,dz]=DIRECTIONS[facing], wall=mount==='wall', hanging=shapeType==='hanging.sign';
    const x=.5-(wall?dx*.4375:0),z=.5-(wall?dz*.4375:0), y=hanging?.30:wall?.25:.44;
    const width=.47, thick=.06;
    const boxes=[[x-(dx?thick:width),y,z-(dz?thick:width),x+(dx?thick:width),y+.39,z+(dz?thick:width)]];
    if (mount==='standing') boxes.push([.45,0,.45,.55,y,.55]);
    if (mount==='ceiling') for (const sign of [-1,1]) {
      const tx=x+(dz?sign*.31:0),tz=z+(dx?sign*.31:0);
      boxes.push([tx-.023,y+.39,tz-.023,tx+.023,1,tz+.023]);
    }
    return boxes;
  }
  if (kind === 'selection' && block?.definition.collisionShape === 'crop') {
    return [[.16, -1 / 16, .16, .84, cropHeight(block.id, block.state.age), .84]];
  }
  if (kind === 'selection' && block?.definition.collisionShape === 'plant') {
    if (block.definition.tags.includes('small.flowers')) return [[.25, 0, .25, .75, .75, .75]];
    if (block.id === 'tall.grass') return [[.125,0,.125,.875,block.state.half === 'lower' ? 1 : 13/16,.875]];
    return [[.14, 0, .14, .86, block.id === 'sugar.cane' ? 1 : block.id === 'fire' ? .94 : .80, .86]];
  }
  if (kind === 'selection' && block?.definition.collisionShape === 'vine') {
    const wall = block.state.facing ?? 'north';
    const box = [...verticalPanel[wall][0]], [x,,z] = DIRECTIONS[wall];
    if (x) box[x > 0 ? 3 : 0] = x > 0 ? .035 : .965;
    if (z) box[z > 0 ? 5 : 2] = z > 0 ? .035 : .965;
    return [box];
  }
  if (kind === 'selection' && block?.definition.collisionShape === 'torch') {
    const face = block.state.face;
    if (face === 2) return [[.435,0,.435,.565,.625,.565]];
    const dx = face === 0 ? 1 : face === 1 ? -1 : 0;
    const dz = face === 4 ? 1 : face === 5 ? -1 : 0;
    return Array.from({ length:4 }, (_, i) => {
      const shift = .435 - i * .063, x = .5 - dx * shift, z = .5 - dz * shift, y = .158 + i * .133;
      return [x-.065,y,z-.065,x+.065,y+.181,z+.065];
    });
  }
  if (!block?.definition.solid) return [];
  const shape = block.definition.collisionShape, state = block.state ?? {};
  if (shape === 'snow') {
    const height = ((state.layers ?? 1) - Number(kind === 'collision')) / 8;
    return height ? [[0,0,0,1,height,1]] : [];
  }
  if (shape === 'cactus') return [[1/16,0,1/16,15/16,kind === 'collision' ? 15/16 : 1,15/16]];
  if (shape === 'bed') {
    const toward = state.part === 'head' ? state.facing : oppositeFacing(state.facing);
    const legs = toward === 'north' ? [[.04,.06],[.80,.06]] : toward === 'south' ? [[.04,.78],[.80,.78]]
      : toward === 'east' ? [[.78,.04],[.78,.80]] : [[.06,.04],[.06,.80]];
    const boxes = [[0,.1875,0,1,.5625,1], ...legs.map(([x,z]) => [x,0,z,x+.16,.1875,z+.16])];
    if (kind === 'selection' && state.part === 'head') {
      const pillow = {
        north:[.125,0,.875,.36], south:[.125,.64,.875,1],
        east:[.64,.125,1,.875], west:[0,.125,.36,.875],
      }[toward];
      if (pillow) boxes.push([pillow[0],.5625,pillow[1],pillow[2],.625,pillow[3]]);
    }
    return boxes;
  }
  if(shape==='farmland')return [[0,0,0,1,15/16,1]];
  if (shape === 'carpet') return [[0, 0, 0, 1, 1/16, 1]];
  if (shape === 'wall') return wallBoxes(wallState(block, world), kind === 'collision');
  if (shape === 'fence.gate') {
    if (kind !== 'collision') return gateSelectionBoxes(state);
    if (state.open) return [];
    return DIRECTIONS[state.facing ?? 'north'][0] ? [[.375,0,0,.625,1.5,1]] : [[0,0,.375,1,1.5,.625]];
  }
  if (shape === 'slab') return state.type === 'double' ? CUBE : state.type === 'top' ? [[0, .5, 0, 1, 1, 1]] : [[0, 0, 0, 1, .5, 1]];
  if (shape === 'stairs') return stairBoxes(state);
  if (shape === 'trapdoor') return state.open ? verticalPanel[state.facing ?? 'north'] : horizontalPanel[state.half ?? 'bottom'];
  if (shape === 'door') {
    let facing = state.facing ?? 'north';
    if (state.open) facing = turns[(turns.indexOf(facing) + (state.hinge === 'right' ? 3 : 1)) % 4];
    return verticalPanel[facing];
  }
  if (shape === 'fence') {
    const connections = world ? fenceConnections(block, world) : { east: true, west: true };
    const collision = kind === 'collision', boxes = [[.375, 0, .375, .625, collision ? 1.5 : 1, .625]];
    for (const [name, on] of Object.entries(connections)) if (on) {
      const ranges = { north: [.4375, 0, .5625, .375], south: [.4375, .625, .5625, 1], west: [0, .4375, .375, .5625], east: [.625, .4375, 1, .5625] };
      const [x0, z0, x1, z1] = ranges[name];
      if (collision) boxes.push([x0, 0, z0, x1, 1.5, z1]);
      else for (const y of [.375, .75]) boxes.push([x0, y, z0, x1, y + .1875, z1]);
    }
    return boxes;
  }
  return CUBE;
}
export function worldBoxes(block, kind = 'collision', world = null) {
  return blockBoxes(block, kind, world).map(b => ({
    min: { x: block.x + b[0], y: block.y + b[1], z: block.z + b[2] },
    max: { x: block.x + b[3], y: block.y + b[4], z: block.z + b[5] }, block,
  }));
}
export function itemBlock(id) {
  const definition = BLOCK_TYPES.get(id);
  const state = id==='chest' ? {facing:'south'} : definition?.defaultState ?? {};
  return {id,x:0,y:0,z:0,definition,state};
}
