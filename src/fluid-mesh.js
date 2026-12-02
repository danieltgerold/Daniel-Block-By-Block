import { waterCorner } from './fluid-surface.js';
import { fullCube } from './block-shapes.js';
// One buffer per visible chunk, shared material. Neighboring cells use world
// corners even across chunk borders; internal water faces are never emitted.
export function buildWaterMesh(world, cx, cz, fluid = world.fluids) {
  const matches = fluid.matches;
  const positions = [], normals = [], uvs = [], colors = [], lights = [], indices = [];
  const ox = cx * 16, oz = cz * 16;
  const blocks = new Map(), corners = new Map(), flats = new Map();
  const at = (x, y, z) => {
    const key = `${x},${y},${z}`;
    if (!blocks.has(key)) blocks.set(key, world.blockAt(x, y, z)); return blocks.get(key);
  };
  const view = { blockAt: at };
  const height = (x, y, z) => {
    const key = `${x},${y},${z}`;
    if (!corners.has(key)) corners.set(key, waterCorner(view, x, y, z, matches)); return y + corners.get(key);
  };
  const quad = (corners, normal, shade = 1, spanU = 1, spanV = 1, light = [15,0], triangles = 3) => {
    const start = positions.length / 3;
    corners.forEach((p, i) => { positions.push(p[0] - ox, p[1], p[2] - oz); normals.push(...normal); uvs.push(i === 1 || i === 2 ? spanU : 0, i >= 2 ? spanV : 0); colors.push(shade, shade, shade); lights.push(...light); });
    if (triangles & 1) indices.push(start, start + 1, start + 2);
    if (triangles & 2) indices.push(start, start + 2, start + 3);
  };
  for (const { x, y, z } of fluid.meshCells(cx,cz)) {
    const light = fluid.rules.id === 'water' ? world.light.meshLevels(x,y,z) : [0,15];
    const above=at(x,y+1,z);
    const a = height(x, y, z), b = height(x + 1, y, z);
    const c = height(x + 1, y, z + 1), d = height(x, y, z + 1);
    let triangles=matches(above) ? 0 : 3;
    if (triangles && fullCube(above) && a===y+1 && c===y+1) {
      // A sloped surface can still be visible in the gap under a solid roof.
      if (d===y+1) triangles &= ~1;
      if (b===y+1) triangles &= ~2;
    }
    if (triangles) {
      if (a === b && b === c && c === d) {
        const key = [y,a,...light].join(','); if (!flats.has(key)) flats.set(key, { height: a, light, cells: Array(256).fill(false) });
        flats.get(key).cells[(x - ox) + (z - oz) * 16] = true;
      } else quad([[x, a, z], [x, d, z + 1], [x + 1, c, z + 1], [x + 1, b, z]], [0, 1, 0], 1, 1, 1, light, triangles);
    }
    for (const [dx, dz, corners] of [
      [1, 0, [[x + 1, y, z], [x + 1, b, z], [x + 1, c, z + 1], [x + 1, y, z + 1]]],
      [-1, 0, [[x, y, z + 1], [x, d, z + 1], [x, a, z], [x, y, z]]],
      [0, 1, [[x + 1, y, z + 1], [x + 1, c, z + 1], [x, d, z + 1], [x, y, z + 1]]],
      [0, -1, [[x, y, z], [x, a, z], [x + 1, b, z], [x + 1, y, z]]],
    ]) { const neighbor = at(x + dx, y, z + dz); if (!matches(neighbor) && !fullCube(neighbor)) quad(corners, [dx, 0, dz], .92, 1, 1, light); }
    const below = at(x, y - 1, z);
    if (!matches(below) && !fullCube(below)) quad([[x, y, z], [x + 1, y, z], [x + 1, y, z + 1], [x, y, z + 1]], [0, -1, 0], .88, 1, 1, light);
  }
  // Merge only identical flat tops. Repeat UVs once per block, preserving the
  // existing pixel texture orientation; slopes and all height changes stay exact.
  for (const { height: y, cells, light } of flats.values()) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) if (cells[x + z * 16]) {
    let width = 1, depth = 1;
    while (x + width < 16 && cells[x + width + z * 16]) width++;
    outer: while (z + depth < 16) {
      for (let i = 0; i < width; i++) if (!cells[x + i + (z + depth) * 16]) break outer;
      depth++;
    }
    quad([[ox + x, y, oz + z], [ox + x, y, oz + z + depth], [ox + x + width, y, oz + z + depth], [ox + x + width, y, oz + z]], [0, 1, 0], 1, depth, width, light);
    for (let a = 0; a < depth; a++) for (let b = 0; b < width; b++) cells[x + b + (z + a) * 16] = false;
  }
  return { positions, normals, uvs, colors, lights, indices };
}
