import { DIFFICULTIES } from './difficulty.js';
import { MovementController } from './movement.js';
import { VoxelWorld } from './voxel-world.js';
import { DEFAULT_DAY_TIME, WORLD_RULE_DEFAULTS, WorldClock, validRandomTickSpeed } from './world-clock.js';

export const WORLD_TYPES = Object.freeze({
  superflat:{ label:'Superflat',generate:() => new VoxelWorld() },
  generated:{ label:'Generated Terrain',generate:seed => new VoxelWorld({type:'generated',seed}) },
});
export const GAME_MODES = Object.freeze({ survival: 'Survival', creative: 'Creative' });
export const CREATION_RULES = Object.freeze({
  doDaylightCycle: 'Daylight cycle',
  doMobSpawning: 'Mob spawning',
  mobGriefing: 'Mob griefing',
  naturalRegeneration: 'Natural regeneration',
});

export function createLocalWorld(options = {}) {
  const { type = 'superflat', gameMode = 'survival', difficulty = 2, dayTime = DEFAULT_DAY_TIME, rules = {} } = options;
  const name = options.name?.trim() || 'New World';
  if (!Object.hasOwn(WORLD_TYPES, type) || !Object.hasOwn(GAME_MODES, gameMode)
    || !Number.isInteger(difficulty) || !DIFFICULTIES[difficulty]) {
    throw new Error('Choose a valid world type, game mode, and difficulty.');
  }
  if (!Number.isSafeInteger(dayTime) || dayTime < 0) throw new Error('Starting time must be a nonnegative whole number of ticks.');
  const world = WORLD_TYPES[type].generate(options.seed);
  world.clock = new WorldClock(dayTime);
  world.setDifficulty(difficulty);
  for (const key of Object.keys(CREATION_RULES)) world[key] = rules[key] ?? WORLD_RULE_DEFAULTS[key];
  world.randomTickSpeed = validRandomTickSpeed(rules.randomTickSpeed) ? rules.randomTickSpeed : WORLD_RULE_DEFAULTS.randomTickSpeed;
  const controller = new MovementController(world);
  controller.setGameMode(gameMode);
  controller.respawn(world.findSpawn());
  return { name, type, world, controller };
}
