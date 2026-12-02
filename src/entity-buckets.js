// Spatial index for moving entity centers. Callers perform their own exact
// height, distance or hitbox check after narrowing the horizontal candidates.
export class EntityBuckets {
  constructor(size=16) {this.size=size;this.cells=new Map();this.members=new Map();}
  update(entity) {
    const key=Math.floor(entity.x/this.size)+','+Math.floor(entity.z/this.size);
    if(this.members.get(entity)===key)return;
    this.delete(entity);
    let cell=this.cells.get(key);
    if(!cell){cell=new Set();this.cells.set(key,cell);}
    cell.add(entity);
    this.members.set(entity,key);
  }
  delete(entity) {
    const key=this.members.get(entity);
    if(key===undefined)return;
    const cell=this.cells.get(key);
    cell.delete(entity);
    if(!cell.size)this.cells.delete(key);
    this.members.delete(entity);
  }
  reset(entities) {
    this.cells.clear();this.members.clear();
    for(const entity of entities)this.update(entity);
  }
  *query(minX,minZ,maxX,maxZ) {
    const x0=Math.floor(minX/this.size),z0=Math.floor(minZ/this.size);
    const x1=Math.floor(maxX/this.size),z1=Math.floor(maxZ/this.size);
    if(![x0,x1,z0,z1].every(Number.isSafeInteger)||(x1-x0+1)*(z1-z0+1)>this.cells.size*3+16) {
      for(const entity of this.members.keys())if(entity.x>=minX&&entity.x<=maxX&&entity.z>=minZ&&entity.z<=maxZ)yield entity;
      return;
    }
    for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++)
      yield* this.cells.get(x+','+z)??[];
  }
}
