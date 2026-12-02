const size = 16;
const animalTypes = new Set(['pig','cow','sheep','chicken']);
export const ANIMAL_RECORD_VERSION = 1;
export const isOrdinaryAnimal = type => animalTypes.has(type);
export const isSavedCompanion = type => type==='jenny' || type==='verity';
export const animalChunk = ({x,z}) => [Math.floor(x/size),Math.floor(z/size)];
export const animalChunkKey = at => animalChunk(at).join(',');

export function groupAnimalRecords(records) {
  const chunks = new Map();
  for (const {type,x,y,z} of records) {
    const [cx,cz] = animalChunk({x,z}), key = cx+','+cz;
    if (!chunks.has(key)) chunks.set(key,[cx,cz,{}]);
    const species = chunks.get(key)[2];
    (species[type] ??= []).push(Math.floor(x)-cx*size,Math.floor(y),Math.floor(z)-cz*size);
  }
  return [...chunks.values()];
}

export function compactMobSave(data, player) {
  if (data?.animalFormat===ANIMAL_RECORD_VERSION) return data;
  const entities = [], animals = [];
  const playerChunk = player !== undefined && player !== null ? animalChunkKey(player) : undefined;
  for (const record of data?.entities ?? []) {
    if (record.health<=0 || record.deathTicks>0 || ![record.x,record.y,record.z].every(n=>Math.abs(n)<Number.MAX_SAFE_INTEGER-256)) continue;
    if (isSavedCompanion(record.type)) entities.push(record);
    else if (isOrdinaryAnimal(record.type) && (data.encounteredOnly===true || animalChunkKey(record)===playerChunk)) animals.push(record);
  }
  return {animalFormat:ANIMAL_RECORD_VERSION,tick:data?.tick??0,serial:data?.serial??0,
    spawnOrigin:data?.spawnOrigin??null,entities,animalChunks:groupAnimalRecords(animals)};
}

export function validAnimalGroups(groups) {
  if (!Array.isArray(groups)) return false;
  const seen = new Set();
  for (const group of groups) {
    if (!Array.isArray(group) || group.length!==3) return false;
    const [cx,cz,species]=group, key=cx+','+cz;
    if (![cx,cz].every(n=>Number.isSafeInteger(n) && Number.isSafeInteger(n*size+size)) || seen.has(key)
      || !species || typeof species!=='object' || Array.isArray(species)) return false;
    seen.add(key);
    for (const [type,coords] of Object.entries(species)) {
      if (!isOrdinaryAnimal(type) || !Array.isArray(coords) || coords.length%3!==0) return false;
      if (!coords.every((n,i)=>Number.isSafeInteger(n) && (i%3===1 || n>=0 && n<size))) return false;
    }
  }
  return true;
}

export class AnimalRecords {
  constructor(groups = []) {
    this.chunks = new Map();
    this.turn = 0;
    for (const [cx,cz,species] of groups) {
      const records=[];
      for (const [type,coords] of Object.entries(species)) for (let i=0;i<coords.length;i+=3) {
        records.push({type,x:cx*size+coords[i],y:coords[i+1],z:cz*size+coords[i+2]});
      }
      if (records.length) this.chunks.set(cx+','+cz,{records,next:0});
    }
  }
  *pending() {
    for (const {records,next} of this.chunks.values()) for (let i=next;i<records.length;i++) yield records[i];
  }
  visit(players,tick,restore) {
    if (!this.chunks.size || !players.length) return;
    const visited=[...new Set(players.map(animalChunkKey))].filter(key=>this.chunks.has(key));
    if (!visited.length) return;
    let budget=4;
    const perChunk=Math.max(1,Math.floor(budget/visited.length));
    for (let i=0;i<visited.length && budget;i++) {
      const key=visited[(i+this.turn)%visited.length], group=this.chunks.get(key);
      for (let attempt=0;attempt<perChunk && budget && group.next<group.records.length;attempt++) {
        const record=group.records[group.next];
        if (record.retryAt>tick) break;
        group.next++; budget--;
        if (!restore(record)) group.records.push({...record,retryAt:tick+20});
      }
      if (group.next===group.records.length) this.chunks.delete(key);
      else if (group.next>=64 && group.next*2>=group.records.length) {
        group.records=group.records.slice(group.next);group.next=0;
      }
    }
    this.turn=(this.turn+1)%visited.length;
  }
}
