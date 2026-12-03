export const VISUAL_QUALITY = Object.freeze([
  Object.freeze({ name:'normal', particleFraction:1, particleCap:1024, particleDistance:64, mergeVisuals:64, mergeStep:0, animationStep:4, workScale:1 }),
  Object.freeze({ name:'reduced', particleFraction:.5, particleCap:768, particleDistance:48, mergeVisuals:24, mergeStep:.1, animationStep:6, workScale:.8 }),
  Object.freeze({ name:'low', particleFraction:.25, particleCap:256, particleDistance:24, mergeVisuals:0, mergeStep:.1, animationStep:10, workScale:.58 }),
]);
export class AdaptiveVisualQuality {
  constructor({ targetFps = 60, frameRateCap = null } = {}) {
    Object.assign(this,{targetFps,frameRateCap,level:0,resolutionSteps:0,distanceSteps:0,changes:[],settleFor:0});
    this.resetTiming();
  }
  get target() { return Math.min(this.targetFps,this.frameRateCap ?? Infinity); }
  get settings() { return VISUAL_QUALITY[this.level]; }
  get chunkWorkScale() { return this.settings.workScale * (this.distanceSteps ? .82 : 1); }
  pixelRatio(ceiling) { return Math.min(ceiling,Math.max(.5,ceiling-this.resolutionSteps*.125)); }
  distance(ceiling) { return Math.max(4,ceiling-this.distanceSteps*2); }
  resetTiming() {
    this.last=null;
    this.frameSeconds=1/this.target;
    this.chunkPressure=this.lowFor=this.severeFor=this.healthyFor=0;
  }
  recordFrame(time, { active=true, chunkMs=0, uploadBytes=0, drawCalls=0, renderMs=0,
    pixelRatio=1, renderDistance=10 } = {}) {
    if (!active) { this.resetTiming(); return; }
    const elapsed=this.last===null ? 0 : (time-this.last)/1000;
    this.last=time;
    if (!(elapsed>0)) return;
    if (elapsed>1) { this.resetTiming(); return; }

    const weight=1-Math.exp(-elapsed/.24), targetSeconds=1/this.target;
    this.frameSeconds+=(elapsed-this.frameSeconds)*weight;
    // A high submit cost with many calls points to draw overhead. Otherwise
    // sustained slowness without chunk pressure is treated as fill-rate load.
    const heavyChunks=chunkMs>=4 || uploadBytes>=384*1024 || (drawCalls>=110 && renderMs>=4);
    this.chunkPressure+=(Number(heavyChunks)-this.chunkPressure)*weight;
    this.severeFor=elapsed>=targetSeconds*1.65
      ? this.severeFor+Math.min(elapsed,.10)
      : Math.max(0,this.severeFor-elapsed*1.5);
    if (this.settleFor>0) { this.settleFor-=elapsed; return; }
    this.lowFor=this.frameSeconds>targetSeconds*1.105 && elapsed>targetSeconds*1.04
      ? this.lowFor+Math.min(elapsed,.10)
      : 0;
    this.healthyFor=this.frameSeconds<=targetSeconds*1.04 ? this.healthyFor+elapsed : 0;
    if (this.severeFor>=.35) this.adjust(this.lowerForSevereLag(pixelRatio,renderDistance));
    else if (this.lowFor>=1) this.adjust(this.lower(pixelRatio,renderDistance));
    else if (this.healthyFor>=5 && this.changes.length) {
      this[this.changes.pop()]--;
      this.adjust(true);
    }
  }
  lowerForSevereLag(pixelRatio,renderDistance) {
    const firstReduction=this.level===0;
    const changesBefore=this.changes.length;
    const scale=firstReduction ? .75 : .5;
    const distance=firstReduction && this.chunkPressure<.35 ? 8 : firstReduction ? 6 : 4;
    const minimums={
      level:firstReduction ? 1 : 2,
      resolutionSteps:Math.ceil((pixelRatio-scale)/.125),
      distanceSteps:Math.ceil((renderDistance-distance)/2),
    };
    for (const [key,minimum] of Object.entries(minimums)) {
      while (this[key]<minimum) {
        this[key]++;
        this.changes.push(key);
      }
    }
    return this.changes.length!==changesBefore;
  }
  lower(pixelRatio,renderDistance) {
    const canReduceDistance=this.distance(renderDistance)>4;
    const canReduceResolution=this.pixelRatio(pixelRatio)>.5;
    const key=this.level<VISUAL_QUALITY.length-1 ? 'level'
      : canReduceDistance && (this.chunkPressure>=.35 || !canReduceResolution) ? 'distanceSteps'
      : canReduceResolution ? 'resolutionSteps' : null;
    if (!key) return false;
    this[key]++;
    this.changes.push(key);
    return true;
  }
  adjust(changed) {
    this.lowFor=this.severeFor=this.healthyFor=0;
    if (changed) this.settleFor=1.25;
  }
}
