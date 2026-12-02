import { DIRECTIONS } from './block-shapes.js';
import { sturdyFace } from './fire-system.js';

export function woodenSignSupported(world, {x,y,z,state}) {
  const [dx,dy,dz] = state.mount==='ceiling' ? [0,-1,0] : state.mount==='wall' ? DIRECTIONS[state.facing] : [0,1,0];
  return sturdyFace(world,x-dx,y-dy,z-dz,dx,dy,dz);
}

export const woodenSign = {
  neighborChanged(world,block) {
    if (!world.loading && !woodenSignSupported(world,block)) world.destroyBlock(block.x,block.y,block.z,{gameMode:world.getGameMode?.()});
  },
};
