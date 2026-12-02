export function isInsideGeneratedCave(world, position) {
  const terrain = world.generator;
  if (!terrain) return false;
  const x = Math.floor(position.x), y = Math.floor(position.y), z = Math.floor(position.z);
  return y < terrain.surface(x,z) && terrain.isCarved(x,y,z)
    && !world.light.exposed(x,y,z) && !world.blockAt(x,y,z)?.definition.solid;
}

export class CaveAmbience {
  constructor(random = Math.random) {
    this.random = random;
    this.remaining = 16 + random() * 26;
    this.sampleIn = 0;
    this.inside = false;
  }

  update(seconds, world, listener) {
    this.sampleIn -= seconds;
    if (this.sampleIn <= 0) {
      this.sampleIn = 1;
      const inside = isInsideGeneratedCave(world, listener);
      if (this.inside && !inside) this.remaining = 16 + this.random() * 26;
      this.inside = inside;
    }
    if (!this.inside) return false;
    this.remaining -= seconds;
    if (this.remaining > 0) return false;
    if (!isInsideGeneratedCave(world, listener)) return false;
    this.remaining = 55 + this.random() * 65;
    return true;
  }
}
