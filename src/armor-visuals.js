import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { litMaterial } from './daylight-material.js';
import { ARMOR_TEXTURE_PALETTES } from './armor-data.js';
import { dyedLeatherPalette, validDyeColor } from './dye-colors.js';

// Coordinates are model pixels relative to each skin piece's center.
// The outer plates reach one pixel past the skin; the inner layer reaches .5.
// Inset the medial edges of leg pieces so they can swing past one another.
const shape = (style, min, max) => ({ style, min, max });
const mirror = ({ style, min, max }) => shape(style, [-max[0], min[1], min[2]], [-min[0], max[1], max[2]]);
const pair = (name, pieces) => ({ ['Right ' + name]: pieces, ['Left ' + name]: pieces.map(mirror) });
const designs = {
  head: { Head: [
    shape('crown', [-5, 2.6, -5], [5, 5, 5]),
    shape('back', [-4, -2.8, 4], [4, 2.6, 5]),
    shape('guard', [4, -3.4, -4.8], [5, 2.6, 5]),
    shape('guard', [-5, -3.4, -4.8], [-4, 2.6, 5]),
    shape('brow', [-4, 1.85, -5], [4, 2.6, -4]),
    shape('guard', [3, -2.7, -5], [4, 1.85, -4]),
    shape('guard', [-4, -2.7, -5], [-3, 1.85, -4]),
  ] },
  chest: {
    Chest: [
      shape('breastplate', [-4.5, -3.4, -3], [4.5, 5.35, -2]),
      shape('breastplate', [-3.4, -5, -3], [3.4, -3.4, -2]),
      shape('back', [-4.5, -4.5, 2], [4.5, 5.1, 3]),
      shape('seam', [4, -3.4, -2], [5, 4, 2]),
      shape('seam', [-5, -3.4, -2], [-4, 4, 2]),
      shape('collar', [-4, 5.35, -2.65], [-2.1, 6.55, 2.52]),
      shape('collar', [2.1, 5.35, -2.65], [4, 6.55, 2.52]),
    ],
    ...pair('Arm', [shape('pauldron', [-1.99, 1.45, -2.85], [3, 7, 2.85]),
      shape('cuff', [-1.99, .6, -2.55], [2.72, 1.45, 2.55])]),
  },
  legs: {
    Chest: [shape('waist', [-4.5, -6.15, -2.5], [4.5, -4.6, 2.5])],
    ...pair('Leg', [shape('greave', [-1.96, -5.85, -2.5], [2.5, 6.1, 2.5])]),
  },
  feet: pair('Leg', [
    shape('cuff', [-1.985, -5, -2.85], [3, -1.65, 2.85]),
    shape('sole', [-1.99, -6.04, -3], [3, -5, 3]),
  ]),
};
const ATLAS_SIZE = 256;
let layout;
const materials = new Map();

function buildLayout(scale) {
  const slots = {}, faces = [];
  let x = 1, y = 1, rowHeight = 0;
  for (const [slot, parts] of Object.entries(designs)) {
    slots[slot] = Object.entries(parts).map(([part, pieces]) => {
      const boxes = pieces.map(({ style, min, max }) => {
        const dimensions = max.map((n, axis) => n - min[axis]);
        const geometry = new THREE.BoxGeometry(...dimensions.map(n => n * scale));
        geometry.translate(...max.map((n, axis) => (n + min[axis]) * scale / 2));
        const uv = geometry.attributes.uv;
        for (const [face, [u, v]] of [[2,1],[2,1],[0,2],[0,2],[0,1],[0,1]].entries()) {
          const width = Math.max(2, Math.ceil(dimensions[u])), height = Math.max(2, Math.ceil(dimensions[v]));
          if (x + width + 1 >= ATLAS_SIZE) { x = 1; y += rowHeight + 2; rowHeight = 0; }
          rowHeight = Math.max(rowHeight, height);
          faces.push({ x, y, width, height, face, style });
          for (let i = face * 4; i < face * 4 + 4; i++) {
            uv.setXY(i, (x + .01 + uv.getX(i) * (width - .02)) / ATLAS_SIZE,
              (y + .01 + uv.getY(i) * (height - .02)) / ATLAS_SIZE);
          }
          x += width + 2;
        }
        return geometry;
      });
      const geometry = mergeGeometries(boxes);
      for (const box of boxes) box.dispose();
      return { part, geometry };
    });
  }
  return { slots, faces };
}

function shadePixel(material, region, x, y) {
  const { width, height, face, style } = region;
  const bottom = y === 0, top = y === height - 1, side = x === 0 || x === width - 1;
  const front = face === 5, underside = face === 3;
  if (material === 'chainmail') {
    if (top || style === 'sole' && bottom) return x % 3 === 1 ? 3 : 2;
    const link = (x + Math.floor(y / 2) * 2) % 4;
    if (link === (y % 2 ? 3 : 1) && !side) return -1;
    return underside || link === 0 ? 1 : link === 2 && y % 2 ? 3 : 2;
  }
  if (style === 'sole') return top && !underside ? 2 : 0;
  if (material === 'leather') {
    if (side || bottom || underside) return 0;
    if (y === 1 && x % 3 === 1 || y === height - 2 && x % 3 === 0) return 3;
    return y < height * .3 ? 1 : 2;
  }
  if (underside || bottom) return 0;
  if (top) return side ? 1 : 3;
  if (side || style === 'seam') return 1;
  if (front && style === 'breastplate') {
    const fromCenter = Math.abs(x - (width - 1) / 2);
    const shoulderLine = height - 3 + Math.floor(fromCenter / 3);
    if (y === shoulderLine && fromCenter > 1) return 3;
    if (y <= 1 + Math.floor(fromCenter / 3)) return 1;
  }
  if (front && (style === 'greave' || style === 'guard') && x === 1 && y > height * .45) return 3;
  return front || face === 2 || y >= height * .55 ? 2 : 1;
}
function makeTexture(material, palette) {
  const colors = palette.map(hex => [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16)));
  const pixels = new Uint8Array(ATLAS_SIZE * ATLAS_SIZE * 4);
  for (const region of layout.faces) {
    for (let y = 0; y < region.height; y++) for (let x = 0; x < region.width; x++) {
      const shade = shadePixel(material, region, x, y);
      if (shade >= 0) pixels.set([...colors[shade], 255], ((region.y + y) * ATLAS_SIZE + region.x + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(pixels, ATLAS_SIZE, ATLAS_SIZE);
  texture.name = material + ' worn armor';
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}
function armorMaterial(material, color) {
  const key = color ? material + ':' + color : material;
  if (!materials.has(key)) {
    const palette = ARMOR_TEXTURE_PALETTES[material] ?? ARMOR_TEXTURE_PALETTES.iron;
    const map = makeTexture(material, color ? dyedLeatherPalette(palette, color) : palette);
    materials.set(key, litMaterial(new THREE.MeshBasicMaterial({ map, alphaTest: .5, depthWrite: true })));
  }
  return materials.get(key);
}

export function syncArmor(model, slot, item, modelScale, dye) {
  const states = model.userData.equipment.armor;
  let state = states.get(slot);
  const material = item?.armor?.material;
  const color = material === 'leather' && validDyeColor(dye) ? dye : null;
  if ((!state && !material) || (state && state.itemId === item?.id && state.color === color)) return;
  layout ??= buildLayout(modelScale);
  if (!state) {
    const meshes = layout.slots[slot].map(({ part, geometry }) => {
      const skin = model.userData.parts[part];
      const mesh = new THREE.Mesh(geometry, armorMaterial(material, color));
      mesh.name = slot + ' armor on ' + part;
      mesh.position.copy(skin.position);
      skin.parent.add(mesh);
      return mesh;
    });
    state = { meshes };
    states.set(slot, state);
  }
  for (const mesh of state.meshes) {
    mesh.visible = Boolean(material);
    if (material) mesh.material = armorMaterial(material, color);
  }
  state.itemId = item?.id;
  state.color = color;
}
