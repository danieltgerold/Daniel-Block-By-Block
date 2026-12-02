const DRY_TICKS_BEFORE_SPLASH = 5;
const HEAVY_ENTRY_SPEED = .62;

export class PlayerMotionAudio {
  constructor(world, audio, player) {
    this.world = world;
    this.audio = audio;
    this.reset(player);
  }

  reset({ x,y,z,inWater }) {
    Object.assign(this,{ x,y,z,inWater,dryTicks:inWater ? 0 : DRY_TICKS_BEFORE_SPLASH,travel:0,nextStep:0,strideScale:1 });
  }

  tick(player, sleeping, tick) {
    const { x,y,z,inWater,size } = player;
    const horizontal = Math.hypot(x-this.x,z-this.z);
    const distance = Math.hypot(horizontal,y-this.y);
    const enteredWater = inWater && !this.inWater && this.dryTicks >= DRY_TICKS_BEFORE_SPLASH;
    this.dryTicks = inWater ? 0 : Math.min(this.dryTicks + 1, DRY_TICKS_BEFORE_SPLASH);
    this.x = x;
    this.y = y;
    this.z = z;
    this.inWater = inWater;
    if (tick % 45 === 0) this.nearbyBlocks(player);
    if (sleeping || player.flying || player.riding || distance > 24 * size) {
      this.travel = 0;
      return;
    }
    if (enteredWater) {
      this.audio.play(player.waterEntrySpeed >= HEAVY_ENTRY_SPEED ? 'water.splash.heavy' : 'water.splash');
      this.travel = 0;
      this.nextStep = tick + 8;
      return;
    }
    if (!inWater && !player.grounded) {
      this.travel = 0;
      return;
    }
    if (!inWater && player.landingFallDistance >= .25 * size) {
      const block = this.world.supportingBlock(player);
      if (block) this.audio.play('block.land',undefined,block.id);
      this.travel = 0;
      this.nextStep = tick + 5;
      return;
    }
    const stride = size * (inWater ? 1.35 : 1 / .6) * this.strideScale;
    this.travel = Math.min(stride * 1.5,this.travel + (inWater ? distance : horizontal));
    if (this.travel < stride || tick < this.nextStep || distance <= .001 * size) return;
    if (inWater) this.audio.play('water.swim');
    else {
      const block = this.world.supportingBlock(player);
      if (block && !player.crouching) this.audio.play('block.step',undefined,block.id);
    }
    this.travel = Math.max(0,this.travel - stride);
    this.strideScale = .93 + Math.random() * .14;
    this.nextStep = tick + 4;
  }

  nearbyBlocks(player) {
    const { world } = this;
    if (!(world.fire?.pending.size || world.lava?.cells.size || world.fluids?.cells.size || world.furnaces?.size)) return;
    const x = Math.floor(player.x), y = Math.floor(player.y), z = Math.floor(player.z);
    const nearest = new Map();
    for (let dy=-1;dy<=2;dy++) for (let dz=-3;dz<=3;dz++) for (let dx=-3;dx<=3;dx++) {
      const at = world.blockAt(x+dx,y+dy,z+dz);
      if (!at) continue;
      let event;
      if (at.id === 'fire') event = 'fire.crackle';
      else if (at.id === 'lava') event = 'lava.pop';
      else if (at.id === 'water' && !world.fluids.source(at)) event = 'water.flow';
      else if (at.id === 'furnace' && at.state.lit) event = 'furnace.crackle';
      if (!event) continue;
      const distance = (at.x+.5-player.x)**2+(at.y+.5-player.y)**2+(at.z+.5-player.z)**2;
      if (distance < (nearest.get(event)?.distance ?? Infinity)) nearest.set(event,{ at,distance });
    }
    for (const [event,{at}] of nearest) this.audio.play(event,{ x:at.x+.5,y:at.y+.5,z:at.z+.5 });
  }
}
