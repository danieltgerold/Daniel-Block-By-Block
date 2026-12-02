const brown = '#5c422c', brownLight = '#674c34', brownShade = '#4b3528';
const gray = '#c9c7c3', grayShade = '#aba8a5';
const beige = '#d4b69a', beigeLight = '#e2c6a6', beigeShade = '#b4997e';
const eye = '#272129', eyeRim = '#f1e5d5';

function patch(rect,color,areas) {
  for (const [x,y,w,h] of areas) rect(x,y,w,h,color);
}
function eyes(rect) {
  for (const x of [3,10]) {
    rect(x-1,5,4,2,eyeRim);
    rect(x,5,2,2,eye);
  }
}
function hoof(rect,base,edge) {
  rect(0,12,16,4,base);
  rect(0,12,16,1,edge);
}

export const animalSkin = {
  'cow.east': [brown, r => patch(r,gray,[[0,1,5,8],[5,2,3,4],[2,9,2,1],[10,9,6,5],[12,7,4,2]])],
  'cow.west': [brown, r => patch(r,gray,[[0,10,5,6],[5,12,3,4],[8,1,7,4],[10,5,6,4],[13,9,3,2]])],
  'cow.backtop': [brownLight, r => patch(r,gray,[[1,0,7,4],[0,4,6,3],[3,7,3,2],[10,9,6,5],[12,14,4,2]])],
  'cow.belly': [brownShade, r => patch(r,grayShade,[[0,2,5,6],[2,8,3,2],[12,9,4,7]])],
  'cow.rump': [brown, r => patch(r,gray,[[0,3,5,7],[3,4,5,3],[12,11,4,5]])],
  'cow.chest': [brown, r => patch(r,grayShade,[[11,0,5,5],[12,5,4,2]])],
  'cow.face': [brown, r => {
    patch(r,gray,[[7,0,3,4],[8,4,2,2]]);
    eyes(r);
    r(1,9,14,6,'#c88d90');
    r(1,14,14,1,'#ab777c');
    for (const x of [3,10]) r(x,10,3,2,'#895d63');
  }],
  'cow.head.east': [brown, r => r(0,0,16,3,brownLight)],
  'cow.head.west': [brown, r => r(0,0,16,3,brownLight)],
  'cow.poll': [brownLight],
  'cow.leg': [brown, r => { patch(r,gray,[[0,0,6,5],[2,5,3,2]]); hoof(r,'#423234','#59423d'); }],
  'cow.leg.inner': [brownShade, r => hoof(r,'#423234','#59423d')],
  'cow.horn': ['#e4d5bd', r => r(0,12,16,4,'#bfb199')],
  'cow.udder': ['#c68e92', r => { r(3,10,10,3,'#ac7479'); r(4,13,3,3,'#94666c'); r(9,13,3,3,'#94666c'); }],
  'hoof.sole': ['#3e3030'],

  'sheep.fleece': [beige, r => patch(r,beigeLight,[[1,1,6,4],[3,5,4,2],[11,9,5,4]])],
  'sheep.fleece.back': [beige, r => patch(r,beigeLight,[[1,7,5,3],[8,2,6,3],[11,5,3,2]])],
  'sheep.fleece.top': [beigeLight, r => patch(r,beige,[[3,2,4,3],[9,10,6,3]])],
  'sheep.fleece.belly': [beigeShade],
  'sheep.face': [beige, r => {
    r(0,0,16,2,beigeLight);
    eyes(r);
    r(6,10,4,3,'#cf9296');
    r(7,12,2,1,'#b1767e');
  }],
  'sheep.head.east': [beige, r => r(0,0,16,3,beigeLight)],
  'sheep.head.west': [beige, r => r(0,0,16,3,beigeLight)],
  'sheep.leg': [beige, r => hoof(r,'#655149','#806958')],
  'sheep.leg.inner': [beigeShade, r => hoof(r,'#655149','#806958')],
};
