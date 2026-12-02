export const isWater = block => block?.id === 'water';
export const isWaterSource = block => isWater(block) && !block.state.falling && block.state.level === 0;
export const waterHeight = block => block.generatedFluid || block.state.falling ? 1 : (8 - block.state.level) / 9;
// Every adjoining cell asks for the SAME world-space corner. Sources receive
// Java-style extra weight; air lowers an exposed edge, solid banks do not.
export function waterCorner(world, x, y, z, matches = isWater) {
  let total = 0, weights = 0;
  for (const dx of [-1, 0]) for (const dz of [-1, 0]) {
    if (matches(world.blockAt(x + dx, y + 1, z + dz))) return 1;
    const block = world.blockAt(x + dx, y, z + dz);
    if (matches(block) && block.generatedFluid) return 1;
    if (matches(block)) { const weight = !block.state.falling && block.state.level === 0 ? 10 : 1; total += waterHeight(block) * weight; weights += weight; }
    else if (!block) weights++;
  }
  return weights ? total / weights : 0;
}
// The mesh splits each cell along its northwest?southeast diagonal. Use
// those two planes for queries so the eye cannot cross an invisible saddle.
export function fluidSurfacePlanes(world, x, y, z, matches = isWater) {
  const nw = waterCorner(world,x,y,z,matches), ne = waterCorner(world,x+1,y,z,matches);
  const sw = waterCorner(world,x,y,z+1,matches), se = waterCorner(world,x+1,y,z+1,matches);
  return [[y+nw,se-sw,sw-nw],[y+nw,ne-nw,se-ne]];
}
export function waterSurfaceAt(world, point, matches = isWater) {
  const x = Math.floor(point.x), y = Math.floor(point.y), z = Math.floor(point.z);
  if (!matches(world.blockAt(x, y, z))) return -Infinity;
  const u = point.x - x, v = point.z - z;
  const [base,dx,dz] = fluidSurfacePlanes(world,x,y,z,matches)[u<=v ? 0 : 1];
  return base + dx*u + dz*v;
}
