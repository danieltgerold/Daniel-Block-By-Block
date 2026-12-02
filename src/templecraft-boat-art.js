// Original Templecraft boat materials and item art. Each tile is 16 × 16.
const woodColors = {
  oak: ['#bd8c54','#996b3e','#d5a768','#795434','#c7995f'],
  pine: ['#795d47','#5f4635','#947554','#4b382c','#86694e'],
  jungle: ['#b57d56','#956045','#cd9568','#78513d','#c38960'],
  birch: ['#e9cf9b','#c4a673','#f3dfb3','#a28a60','#dfc38f'],
  acacia: ['#bb744c','#985438','#d38b5d','#783f29','#c58054'],
  'dark.oak': ['#664632','#503623','#835d40','#3c281c','#75513a'],
};

function tile(palette, paint) {
  const pixels = Array.from({ length: 16 }, () => Array(16).fill(0));
  const rect = (x,y,w,h,color) => {
    for (let row = y; row < y + h; row++) {
      for (let col = x; col < x + w; col++) pixels[row][col] = color;
    }
  };
  const rows = (x,y,pattern) => pattern.forEach((row,dy) => {
    [...row].forEach((pixel,dx) => { if (pixel !== '.') rect(x+dx,y+dy,1,1,Number(pixel)); });
  });
  paint(rect,rows);
  return { palette, rows: pixels.map(row => row.join('')) };
}

const hullIcon = [
  '..........444.',
  '........443534',
  '......44455534',
  '....4455585534',
  '...44558853321',
  '.4455555533221',
  '4455533333221.',
  '444333332221..',
  '.2233322221...',
  '..12222111....',
  '...1111.......',
];

export const BOAT_SPRITES = {};
Object.entries(woodColors).forEach(([wood, colors], index) => {
  const [base, shade, light, dark, grain] = colors;
  BOAT_SPRITES[`${wood}.boat`] = tile(['#00000000',dark,shade,base,light,'#504333',light,dark,grain], (rect,rows) => {
    rows(0,0,['.........7....','........766...','.......766....','......766.....','.....76.......','....76........','...76.........']);
    rows(1,2,hullIcon);
    // This paddle crosses the outer edge of the hull and hangs below it.
    rows(4,8,['....6','...67','..67.','.67..','667..','667..','.7...']);
  });
  BOAT_SPRITES[`${wood}.boat.hull`] = tile([...colors,'#595044'], rect => {
    rect(0,0,16,1,2); rect(0,1,16,2,4); rect(0,3,16,1,1);
    rect(0,8,16,1,1); rect(0,9,16,1,4); rect(0,14,16,2,3);
    rect(2+index,5,5,1,4); rect(9,11,5,1,4); rect(1,13,5,1,1);
    rect(2,3,1,1,5); rect(13,3,1,1,5);
  });
  BOAT_SPRITES[`${wood}.boat.floor`] = tile(colors, rect => {
    for (const [n,y] of [0,4,8,12].entries()) {
      rect(0,y,16,1,1); rect(0,y+1,16,1,4);
      rect(3+(index+n*3)%10,y+1,1,3,1);
      rect((3*index+n*2)%9,y+2,4,1,4);
    }
    rect(0,0,1,16,3); rect(15,0,1,16,3);
  });
  BOAT_SPRITES[`${wood}.boat.paddle`] = tile(colors, rect => {
    rect(0,0,2,16,1); rect(2,0,1,16,2);
    rect(7+index%3,1,2,13,4); rect(12,7,1,8,1);
    rect(15,0,1,16,1); rect(0,14,16,2,3);
  });
});
