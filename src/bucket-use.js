export function exchangeBucket(controller, slot, result, consumeInCreative = false) {
  if (!consumeInCreative && controller.gameMode === 'creative') return;
  const inventory = controller.inventory, stack = inventory.slots[slot];
  if (stack.count === 1) inventory.slots[slot] = { id: result, count: 1 };
  else {
    stack.count--;
    const overflow = inventory.insert(result, 1);
    if (overflow) inventory.onDrop({ id: result, count: overflow });
  }
  inventory.changed();
}
export function useBucket(controller, world, yaw, pitch, { slot, stack }) {
  const empty = stack.id === 'bucket', ray = controller.interactionRay(controller.player, yaw, pitch);
  const hit = world.raycast(ray.origin, ray.direction, ray.reach, { liquidSources: empty });
  const failed = { handled: true, success: false };
  if (!hit) return failed;
  if (empty) {
    const block = world.blockAt(hit.x, hit.y, hit.z);
    if (!world.fluids.source(block) && !world.lava.source(block)) return failed;
    if (!world.setBlock(hit.x, hit.y, hit.z, false)) return failed;
    exchangeBucket(controller, slot, block.id + '.bucket');
    world.onSound?.('bucket.' + block.id + '.fill',hit);
  } else {
    const id = stack.id.split('.')[0], { normal } = hit;
    const x = hit.x + normal.x, y = hit.y + normal.y, z = hit.z + normal.z;
    const existing = world.blockAt(x, y, z);
    if (!Math.hypot(normal.x, normal.y, normal.z) || !world.isReplaceable(x, y, z)) return failed;
    if (existing?.id === id && existing.state.level === 0 && !existing.state.falling) return failed;
    if (existing?.definition.collisionShape === 'fluid' && existing.id !== id) {
      const lava = existing.id === 'lava' ? existing : null;
      const mixed = lava ? world.lava.source(lava) ? 'obsidian' : lava.state.level <= 4 ? 'cobblestone' : null : 'stone';
      if (!mixed || !world.setBlock(x, y, z, mixed)) return failed;
      world.onWorldEffect?.('fizz', { x: x + .5, y: y + .5, z: z + .5 });
    } else {
      if (!world.setBlock(x, y, z, id, { level: 0, falling: false })) return failed;
      world.onSound?.('bucket.' + id + '.empty',{ x:x+.5,y:y+.5,z:z+.5 });
    }
    exchangeBucket(controller, slot, 'bucket');
  }
  return { handled: true, success: true };
}
