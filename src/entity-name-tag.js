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

function canvasMaterial(name, document) {
  const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d');
  ctx.font='bold 18px monospace';
  canvas.width=Math.ceil(ctx.measureText(name).width)+12;
  canvas.height=24;
  ctx.fillStyle='rgba(18,20,25,.70)';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.font='bold 18px monospace';ctx.textBaseline='middle';
  ctx.fillStyle='#fff';ctx.fillText(name,6,13);
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;map.minFilter=map.magFilter=THREE.NearestFilter;
  return new THREE.SpriteMaterial({map,transparent:true,depthTest:true,depthWrite:false});
}

export function createNameTag(name, modelHeight, document) {
  const material = document ? canvasMaterial(name,document) : labelMaterial(name), label = new THREE.Sprite(material);
  label.name = name + ' nametag';
  label.center.set(.5,0);
  label.scale.set(material.map.image.width*.22/material.map.image.height,.22,1);
  label.position.y = modelHeight + .2;
  return label;
}
