const SIZE = 16;
const ACTIVE_RANGE = 128;
const section = value => Math.floor(value / SIZE);
const key = (x, y, z) => [x, y, z].join(',');

export class RandomBlockTicks {
  constructor(world) {
    this.world = world;
    this.sections = new Map();
    this.coverChecks = new Map();
    this.implicitGrass = world.layers.reduce((levels, id, index) => {
      if (id === 'grass.block') levels.push(world.baseY + index);
      return levels;
    }, []);
  }
  affectedSections(edit) {
    const result = new Set();
    if (!edit) return result;
    const { x, y, z, id, definition } = edit;
    if (definition?.behavior?.randomTick && definition.behavior.randomEligible?.(edit) !== false) result.add(key(section(x), section(y), section(z)));
    for (const level of this.implicitGrass) {
      if (y === level + 1 && (definition?.solid || id === 'water')) result.add(key(section(x), section(level), section(z)));
      // Adjacent default grass can reach edited dirt, including across section edges.
      if ((id !== 'dirt' && id !== null) || y < level - 3 || y > level + 1) continue;
      for (const sx of [section(x - 1), section(x + 1)]) {
        for (const sz of [section(z - 1), section(z + 1)]) result.add(key(sx, section(level), sz));
      }
    }
    if (this.world.generator) {
      if (y === this.world.generator.surface(x,z)+1 && (definition?.solid || id === 'water')) {
        result.add(key(section(x),section(y-1),section(z)));
      }
      if (id === 'dirt' || id === null) for (let dz=-1;dz<=1;dz++) for (let dx=-1;dx<=1;dx++) {
        const h = this.world.generator.surface(x+dx,z+dz);
        if (y >= h-3 && y <= h+1) result.add(key(section(x+dx),section(h),section(z+dz)));
      }
    }
    return result;
  }
  replace(before, after) {
    const previous = this.affectedSections(before), next = this.affectedSections(after);
    for (const id of previous) {
      if (next.has(id)) continue;
      const entry = this.sections.get(id);
      if (entry && --entry.count === 0) this.sections.delete(id);
    }
    for (const id of next) {
      if (previous.has(id)) continue;
      if (!this.sections.has(id)) this.sections.set(id, { count: 0, origin: id.split(',').map(n => Number(n) * SIZE) });
      this.sections.get(id).count++;
    }
  }
  scheduleFarmland(x, y, z) { this.coverChecks.set(key(x, y, z), { x, y, z }); }
  tick() {
    const world = this.world;
    const scheduled = this.coverChecks;
    this.coverChecks = new Map();
    for (const at of scheduled.values()) {
      const block = world.blockAt(at.x, at.y, at.z);
      if (block?.id === 'farmland') block.definition.behavior.scheduledTick(world, block);
    }

    if (!world.randomTickSpeed) return;
    const players = world.getPlayers?.() ?? [];
    for (const { origin: [x, y, z] } of [...this.sections.values()]) {
      if (players.length && !players.some(player => {
        const dx = Math.max(x - player.x, 0, player.x - (x + SIZE));
        const dy = Math.max(y - player.y, 0, player.y - (y + SIZE));
        const dz = Math.max(z - player.z, 0, player.z - (z + SIZE));
        return dx * dx + dy * dy + dz * dz <= ACTIVE_RANGE ** 2;
      })) continue;
      for (let sample = 0; sample < world.randomTickSpeed; sample++) {
        const index = Math.floor(world.random() * 4096);
        const block = world.blockAt(x + (index & 15), y + ((index >>> 4) & 15), z + (index >>> 8));
        const behavior = block?.definition.behavior;
        if (behavior?.randomEligible?.(block) !== false) behavior?.randomTick?.(world, block, world.random);
      }
    }
  }
}
