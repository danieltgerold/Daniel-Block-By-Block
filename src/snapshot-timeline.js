const TICK_MS=50;
const BUFFER_TICKS=3;
export class SnapshotTimeline {
  frames=[];
  clear(){this.frames.length=0;this.clock=null;this.lastTime=null;this.arrival=null;}
  add(frame,now) {
    if(this.frames.at(-1)?.tick>=frame.tick)return;
    this.frames.push(frame);
    if(this.frames.length>12)this.frames.shift();
    this.arrival=now;
  }
  sample(now) {
    if(!this.frames.length)return null;
    const earliest=this.frames[0], latest=this.frames.at(-1);
    const target=latest.tick-BUFFER_TICKS+Math.min(2,Math.max(0,(now-this.arrival)/TICK_MS));
    if(this.clock==null)this.clock=target;
    else {
      const dt=Math.min(4,Math.max(0,(now-this.lastTime)/TICK_MS));
      const speed=1+Math.max(-.20,Math.min(.20,(target-this.clock)*.12));
      this.clock+=dt*speed;
    }
    this.lastTime=now;
    this.clock=Math.min(latest.tick,Math.max(earliest.tick,this.clock));
    let i=this.frames.findIndex(frame=>frame.tick>=this.clock);
    if(i<0)i=this.frames.length-1;
    const after=this.frames[i],before=this.frames[Math.max(0,i-1)];
    if(i>2)this.frames.splice(0,i-2);
    return {before,after,alpha:before===after?1:(this.clock-before.tick)/(after.tick-before.tick)};
  }
}
