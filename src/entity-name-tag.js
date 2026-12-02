import * as THREE from 'three';

const glyphs = {
  J: ['..###','...#.','...#.','...#.','#..#.','.##..','.....'],
  V: ['#...#','#...#','#...#','.#.#.','.#.#.','..#..','.....'],
  e: ['....','....','.##.','#..#','####','#...','.###'],
  i: ['.#.','...','##.','.#.','.#.','.#.','###'],
  n: ['....','....','###.','#..#','#..#','#..#','#..#'],
  r: ['....','....','#.##','##..','#...','#...','#...'],
  t: ['.#..','.#..','###.','.#..','.#..','.#..','..##'],
  y: ['....','....','#..#','#..#','.###','...#','.##.'],
};
const materials = new Map();

function labelMaterial(name) {
  if (materials.has(name)) return materials.get(name);
  const letters = [...name].map(letter => glyphs[letter]);
  const width = 2 + letters.reduce((total, letter) => total + letter[0].length + 1, 0);
  const height = 11, pixels = new Uint8Array(width*height*4);
  for (let i=0;i<pixels.length;i+=4) pixels.set([18,20,25,178],i);
  let x = 2;
  for (const letter of letters) {
    letter.forEach((row,y) => {
      for (let col=0;col<row.length;col++) {
        if (row[col] === '#') pixels.set([255,255,255,255],((height-3-y)*width+x+col)*4);
      }
    });
    x += letter[0].length + 1;
  }
  const texture = new THREE.DataTexture(pixels,width,height);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  const material = new THREE.SpriteMaterial({ map:texture, transparent:true, depthTest:true, depthWrite:false });
  materials.set(name,material);
  return material;
}

export function createNameTag(name, modelHeight) {
  const material = labelMaterial(name), label = new THREE.Sprite(material);
  label.name = name + ' nametag';
  label.center.set(.5,0);
  label.scale.set(material.map.image.width*.02,.22,1);
  label.position.y = modelHeight + .2;
  return label;
}
