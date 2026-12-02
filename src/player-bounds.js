export const PLAYER_HALF_WIDTH = .3;
export const PLAYER_STANDING_HEIGHT = 1.8;

export function playerBounds(player, halfWidth = PLAYER_HALF_WIDTH * (player.size ?? 1), height = (player.crouching ? 1.5 : PLAYER_STANDING_HEIGHT) * (player.size ?? 1)) {
  return {
    min: { x:player.x-halfWidth, y:player.y, z:player.z-halfWidth },
    max: { x:player.x+halfWidth, y:player.y+height, z:player.z+halfWidth },
  };
}
