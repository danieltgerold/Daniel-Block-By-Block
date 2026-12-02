export const SEA_LEVEL = 63;
export const tintTexture = id => id==='grass.top' || id==='grass.side' || id==='short.grass' || (id==='tall.grass.lower' || id==='tall.grass.upper');
export const BIOMES = [
  ['plains','#80ad43'], ['oak.forest','#63a044'], ['birch.forest','#8db961'], ['mixed.forest','#74aa4e'],
  ['dark.oak.forest','#49763b'], ['taiga','#557d5b'], ['mega.taiga','#656f48'], ['savanna','#b4a64b'],
  ['desert','#c0ab56'], ['jungle','#4c9f47'], ['extreme.hills','#71974e'], ['mountains','#788f66'],
  ['snowfields','#8da5a0'], ['snowy.plains','#8faa87'], ['snowy.taiga','#6a9180'], ['ice.spikes','#92afad'],
  ['beach','#a9a56a'], ['ocean','#76a15c'], ['frozen.ocean','#87a7a6'], ['river','#73aa55'], ['frozen.river','#8facaa'],
];
export const smooth = t => t*t*(3-2*t);
export const mix = (a,b,t) => a+(b-a)*t;
const ramp = (a,b,v) => smooth(Math.max(0,Math.min(1,(v-a)/(b-a))));

export function biomeColumn(noise,x,z) {
  const n = (scale,salt) => noise(x/scale,z/scale,salt);
  const variation = .8*n(710,0x152aff07)+.3*n(146,0x59827b35);
  const c = n(715,0x07037a6b)+.23*n(252,0x82bc321)+.08*variation;
  const t = .87*n(672,0x1642bb81)+.25*n(251,0x774ac239)+.11*variation;
  const m = .85*n(517,0x3cbf8977)+.28*n(212,0x608b241)+.09*variation;
  const r = .77*n(465,0x2cd53101)+.32*n(191,0x5c83e199);
  const ridge = 1-.84*Math.abs(n(130,0x71be214f));
  const hill = n(77,0x6a3e8129), detail = n(24,0x5bf0c1ad);
  const rolling = 66+14*Math.max(0,c+.08) + (5+3*ramp(.08,.5,r))*hill+1.8*detail;
  const foothills = ramp(.1,.54,r)*ramp(-.1,.36,c)*(18+14*ridge);
  const peaks = ramp(.34,.74,r)*ramp(.12,.52,c)*(35+59*ridge);
  const shelf = 62-32*ramp(-.23,-.86,c)+hill*2+detail;
  const elevation = mix(shelf,rolling+foothills+peaks,ramp(-.26,-.055,c));
  let h = elevation, water = 0, biome = 0, ice = false, riverBank = false;
  const patch = n(18,0x11022e37);
  if (c < -.165 && h < 62.5) {
    biome = t < -.44 ? 18 : 17;
    water = SEA_LEVEL;
  } else {
    if (elevation < 77 && c > -.27) {
      const meander = (px,pz) => noise(px/195,pz/195,0x5f1c23b7)+.29*noise(px/81,pz/81,0x313b495d)-.045;
      const f = meander(x,z);
      const gradient = Math.sqrt((meander(x+2,z)-meander(x-2,z))**2+(meander(x,z+2)-meander(x,z-2))**2)/4;
      const distance = Math.abs(f)/Math.max(.0025,gradient);
      const wet=1-ramp(71,77,elevation);
      const radius=(4.35+1.25*variation)*(.55+.45*wet);
      const bed=61-2.85*(1-ramp(0,radius,distance));
      const bank=1-ramp(radius,radius+4.5,distance);
      h=mix(elevation,Math.min(elevation,bed),bank*wet);
      riverBank=distance<radius+2.5 && wet>.6 && h<65.5;
      if (distance<=radius && h<61.5) {
        biome = t < -.49 ? 20 : 19;
        water = SEA_LEVEL;
      }
    }
    if (!water) {
      if (c < -.045 && h < 67.5) biome = 16;
      else if (h >= 109 && r > .32) biome = 11;
      else if (h >= 80 && r > .2) biome = 10;
      else if (t < -.61 && variation > .17 && m < .26) biome = 15;
      else if (t < -.49 && (h > 70 || t < -.65) && m < .25) biome = 12;
      else if (t < -.37) biome = m > -.075 ? 14 : 13;
      else if (t < -.16 && m > -.14) biome = m > .27 ? 6 : 5;
      else if (t > .46 && m < -.28) biome = 8;
      else if (t > .34 && m > .28) biome = 9;
      else if (t > .34 && m < -.07) biome = 7;
      else if (m > .38) biome = 4;
      else if (m > -.055) biome = variation < -.19 ? 2 : variation < .17 ? 3 : 1;
    }
  }
  const surface = Math.max(24,Math.min(175,Math.round(h)));
  if (water) ice = (biome === 18 || biome === 20 && surface<=SEA_LEVEL-3) && patch > (biome === 18 ? -.23 : -.04);
  let material = 'grass.block';
  if (biome === 8 || biome === 16 && r < .32) material = 'sand';
  if (riverBank && !water && biome!==8 && biome!==16) material = patch > .15 ? 'sand' : patch < -.22 ? 'gravel' : 'dirt';
  if (water) material = patch+.35*variation > .08 ? 'sand' : biome >= 19 && patch < -.28 ? 'dirt' : 'gravel';
  if (biome === 16 && r >= .32) material = r+patch*.18 > .55 ? 'stone' : 'gravel';
  if (biome === 6) material = patch > -.44 ? 'podzol' : 'dirt';
  if (biome === 5 && patch < -.47) material = 'dirt';
  if (biome === 10 || biome === 11) {
    if (biome === 11 && (surface > 133-25*t+8*patch || surface > 107 && t < -.35)) material = 'snow.block';
    else if (biome === 11 || patch < -.06) material = patch < -.45 ? 'gravel' : 'stone';
  }
  if (biome === 12 || biome === 15) material = patch < -.55 ? 'grass.block' : 'snow.block';
  // A thin turf layer on upper beaches and lower slopes gives plants a foothold.
  const turf=biome===16 && surface>=65 && c>-.12 && r<.42 && patch>-.14
    || biome===11 && material!=='snow.block' && surface<=124 && patch>.25;
  return { surface,biome,material,water,ice,patch,riverBank,turf };
}
