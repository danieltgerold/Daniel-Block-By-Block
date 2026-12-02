import { BIOMES } from './biome-terrain.js';

// Rates apply to eligible soil before the local patch and canopy weights.
const GROUND_COVER_DENSITY = .125;
const profile = (grass,tall,flowers,...species) => ({
  grass: grass * GROUND_COVER_DENSITY, tall, flowers: flowers * GROUND_COVER_DENSITY, species,
});
const forest = profile(.043,.08,.040,'rose.clover','rose.clover','violet.spire','violet.spire','cloud.daisy');
const taiga = profile(.027,.07,.019,'blue.star','blue.star','violet.spire','violet.spire','moss.bloom');
const hills = profile(.020,.06,.010,'blue.star','rust.yarrow');
export const BANK_VEGETATION = profile(.026,.06,.022,'cloud.daisy','rose.clover');

const byBiome = {
  plains: profile(.064,.08,.046,'cloud.daisy','ember.poppy','honey.cup','sky.bells'),
  'oak.forest': forest,
  'birch.forest': profile(.043,.08,.040,'cloud.daisy','cloud.daisy','blue.star','blue.star','violet.spire'),
  'mixed.forest': forest,
  'dark.oak.forest': profile(.014,.05,.009,'moss.bloom','moss.bloom','ink.thistle'),
  taiga,
  'mega.taiga': taiga,
  savanna: profile(.075,.10,.022,'honey.cup','copper.lantern','rust.yarrow'),
  jungle: profile(.077,.10,.026,'copper.lantern','magenta.aster','moss.bloom'),
  'extreme.hills': hills,
  mountains: hills,
  beach: BANK_VEGETATION,
  river: BANK_VEGETATION,
};
export const VEGETATION_PROFILES = BIOMES.map(([id])=>byBiome[id]);

export const GRASS_PATCH_SCALE = 15, FLOWER_PATCH_SCALE = 8;

export function canopyCover(column, ground) {
  if (!column) return 0;
  let leaves=0;
  for (const block of column.values()) {
    if (block.y<=ground+14 && block.id.endsWith('.leaves') && ++leaves===2) break;
  }
  return leaves;
}
