// Original 9 × 9 pixel HUD art.
const pixels = {
  air: ['000111000','001222100','012322210','012322210','012222210','012222210','001222100','000111000','000000000'],
  burst: ['000020000','010000010','000202000','200000002','000000000','001000100','000020000','000000000','000000000'],
  armor: ['011111110','122222221','122222221','122222221','012222210','012222210','001222100','000121000','000010000'],
  health: ['011000110','122101221','122212221','122222221','012222210','001222100','000121000','000010000','000000000'],
  hunger: ['000001110','000013331','000132251','000122551','001225510','011641100','144610000','141461000','010111000'],
};
const hungerFilled = ['', '#2e211b', '#b9683c', '#e39756', '#f5dfb9', '#83482e', '#c19d73'];
const hungerEmpty = ['', '#2e211b', '#4b4e45', '#5c5d50', '#66665a', '#393d35', '#4c5044'];
const cache = new Map();
export function vitalIcon(kind, fill) {
  const key = `${kind}:${fill}`; if (cache.has(key)) return cache.get(key);
  const rects = pixels[kind==='air' && fill===1 ? 'burst' : kind].flatMap((row,y)=>[...row].flatMap((pixel,x)=> {
    if(pixel==='0')return [];
    // Hunger drains from the left, so its half icon keeps the right side filled.
    const filledSide = kind === 'hunger' ? x >= 4 : x < 4;
    const active = fill === 2 || fill === 1 && filledSide;
    let color;
    if (kind === 'hunger') color = (active ? hungerFilled : hungerEmpty)[pixel];
    else if (kind === 'air') color = pixel === '1' ? '#263a51' : pixel === '3' ? '#effdff' : '#7ad9f8';
    else if (pixel === '1') color = '#18251f';
    else if (!active) color = '#647165';
    else color = kind === 'health' ? '#ee5c62' : '#d6dce4';
    return `<rect x="${x}" y="${y}" width="1" height="1" fill="${color}"/>`;
  })).join('');
  const url = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9" shape-rendering="crispEdges">${rects}</svg>`)}`;
  cache.set(key,url); return url;
}
