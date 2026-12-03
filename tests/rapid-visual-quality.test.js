import assert from 'node:assert/strict';
import test from 'node:test';
import { AdaptiveVisualQuality } from '../src/visual-quality.js';

function replay(quality) {
  let time=0;
  return (frames, options={}) => {
    for (const frame of frames) {
      time+=frame;
      quality.recordFrame(time,options);
    }
  };
}

test('sustained severe frame drops quickly lower world resolution and distance', () => {
  const quality=new AdaptiveVisualQuality();
  const frames=replay(quality);
  frames(Array(15).fill(1000/29));
  assert.equal(quality.pixelRatio(1),.75);
  assert.equal(quality.distance(10),8);
  frames(Array(58).fill(1000/29));
  assert.equal(quality.pixelRatio(1),.5);
  assert.equal(quality.distance(10),4);
  frames(Array(240).fill(1000/60));
  assert.equal(quality.pixelRatio(1),.5);
  assert.equal(quality.distance(10),4);
  frames(Array(160).fill(1000/60));
  assert.equal(quality.distance(10),6);
});

test('an isolated stall stays at full quality, while repeated uneven frames receive help', () => {
  const quality=new AdaptiveVisualQuality();
  const frames=replay(quality);
  frames([16,16,420,...Array(30).fill(1000/60)]);
  assert.equal(quality.level,0);
  assert.equal(quality.pixelRatio(1),1);
  frames(Array.from({length:36},(_,i)=>i%2===0 ? 50 : 16));
  assert.equal(quality.pixelRatio(1),.75);
});

test('a 30 FPS cap and focus gaps do not count as sustained slowdown', () => {
  const capped=new AdaptiveVisualQuality({frameRateCap:30});
  replay(capped)(Array(80).fill(1000/30));
  assert.equal(capped.pixelRatio(1),1);
  assert.equal(capped.distance(10),10);
  const quality=new AdaptiveVisualQuality();
  const frames=replay(quality);
  frames(Array(7).fill(1000/29));
  frames([250],{active:false});
  frames(Array(7).fill(1000/29));
  assert.equal(quality.pixelRatio(1),1);
});
