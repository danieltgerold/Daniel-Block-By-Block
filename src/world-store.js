export const WORLD_SLOTS = Object.freeze([1, 2, 3]);
const DATABASE = 'templecraft-worlds';

export class WorldStore {
  constructor(indexedDB) { this.indexedDB = indexedDB; }

  open() {
    if (!this.connection) {
      this.connection = new Promise((resolve, reject) => {
        const factory = this.indexedDB ?? globalThis.indexedDB;
        if (!factory) throw new Error('Local world storage is unavailable in this browser.');
        const request = factory.open(DATABASE, 1);
        let blocked = false;
        request.onupgradeneeded = () => {
          request.result.createObjectStore('slots', { keyPath: 'slot' });
          request.result.createObjectStore('snapshots');
        };
        request.onerror = () => reject(request.error);
        request.onblocked = () => {
          blocked = true;
          reject(new Error('World storage is busy. Close other Templecraft tabs and try again.'));
        };
        request.onsuccess = () => {
          const db = request.result;
          if (blocked) { db.close(); return; }
          db.onversionchange = () => { db.close(); this.connection = null; };
          db.onclose = () => { this.connection = null; };
          resolve(db);
        };
      }).catch(error => { this.connection = null; throw error; });
    }
    return this.connection;
  }

  async transaction(mode, run, names = ['slots', 'snapshots']) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(names, mode);
      let result, failure;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure ?? tx.error ?? new Error('World storage could not finish the operation.'));
      const attempt = callback => {
        try { callback(); }
        catch (error) { failure = error; tx.abort(); }
      };
      const read = (request, callback) => { request.onsuccess = () => attempt(() => callback(request.result)); };
      const finish = value => { result = value; };
      attempt(() => run(tx.objectStore('slots'), names.includes('snapshots') ? tx.objectStore('snapshots') : null, read, finish));
    });
  }

  list() {
    return this.transaction('readonly', (slots, _, read, finish) => read(slots.getAll(), finish), ['slots']);
  }

  read(expected) {
    return this.transaction('readonly', (slots, snapshots, read, finish) => {
      read(slots.get(expected.slot), current => {
        sameRevision(current, expected);
        read(snapshots.get(current.id), snapshot => {
          if (!snapshot) throw new Error('This slot is missing its world save.');
          finish(snapshot);
        });
      });
    });
  }

  create(slot, snapshot) {
    if (!WORLD_SLOTS.includes(slot)) throw new Error('Choose an empty world slot first.');
    return this.transaction('readwrite', (slots, snapshots, read, finish) => {
      read(slots.get(slot), occupied => {
        if (occupied) throw new Error('This slot is full. Free a slot before creating or importing a world.');
        const id = globalThis.crypto.randomUUID?.() ?? globalThis.crypto.getRandomValues(new Uint32Array(4)).join('-');
        const record = summary({ slot, id, revision:0, hosted:false }, snapshot, snapshot.lastPlayed);
        slots.add(record);
        snapshots.add(snapshot, id);
        finish(record);
      });
    });
  }

  beginHosting(expected, hostOwner) {
    return this.transaction('readwrite', (slots, _, read, finish) => {
      read(slots.get(expected.slot), current => {
        sameRevision(current, expected);
        if (current.deleting) throw new Error('Finish deleting this world before hosting it.');
        if (current.online) return finish(current);
        const record = { ...current, revision:current.revision+1, online:true, hostOwner };
        slots.put(record); finish(record);
      });
    }, ['slots']);
  }

  finishHosting(expected, snapshot, {missing=false} = {}) {
    return this.transaction('readwrite', (slots, snapshots, read, finish) => {
      read(slots.get(expected.slot), current => {
        sameRevision(current, expected);
        if (!current.online || current.deleting) throw new Error('This world is no longer hosted.');
        const record=summary({...current, hosted:missing ? current.hosted : true},snapshot,snapshot.lastPlayed);
        delete record.online;
        if(missing && record.hosted===false)delete record.hostOwner;
        slots.put(record); snapshots.put(snapshot,record.id); finish(record);
      });
    });
  }

  save(expected, snapshot) {
    return this.mutate(expected, (current, snapshots, _, store) => store(snapshot));
  }

  updateRules(expected, rules) {
    return this.mutate(expected, (current, snapshots, read, store) => {
      read(snapshots.get(current.id), snapshot => {
        if (!snapshot) throw new Error('This slot is missing its world save.');
        store({ ...snapshot, world:{ ...snapshot.world, ...rules } });
      });
    });
  }

  mutate(expected, change) {
    return this.transaction('readwrite', (slots, snapshots, read, finish) => {
      read(slots.get(expected.slot), current => {
        sameRevision(current, expected);
        if (current.online || current.deleting) throw new Error('Finish the hosted operation before changing this slot.');
        change(current, snapshots, read, snapshot => {
          const record = summary(current, snapshot, snapshot.lastPlayed);
          slots.put(record);
          snapshots.put(snapshot, current.id);
          finish(record);
        });
      });
    });
  }

  beginHostedDelete(expected) {
    return this.transaction('readwrite', (slots, _, read, finish) => {
      read(slots.get(expected.slot), current => {
        sameRevision(current, expected);
        if (current.deleting) return finish(current);
        const record = { ...current, deleting:true, revision:current.revision+1 };
        slots.put(record); finish(record);
      });
    }, ['slots']);
  }

  delete(expected, hostedDeleted = false) {
    return this.transaction('readwrite', (slots, snapshots, read) => {
      read(slots.get(expected.slot), current => {
        sameRevision(current, expected);
        if ((current.online || current.hosted || current.deleting) && !hostedDeleted) throw new Error('Delete the hosted copy before deleting this slot.');
        slots.delete(current.slot);
        snapshots.delete(current.id);
      });
    });
  }
}

function sameRevision(current, expected) {
  if (!current || current.id !== expected.id || current.revision !== expected.revision) {
    const error = new Error('This world slot changed in another tab. Reopen the world list to see the latest save.');
    error.name = 'WorldConflictError';
    throw error;
  }
}

function summary(previous, snapshot, lastPlayed) {
  return { ...previous, revision:previous.revision+1, name:snapshot.name, type:snapshot.world.type,
    gameMode:snapshot.gameMode, lastPlayed };
}

// Take the snapshot when each write starts and use the committed revision for the next write.
export class WorldSaveQueue {
  constructor(store, record, capture) { Object.assign(this, { store, record, capture }); }
  save() {
    const next = (this.pending ?? Promise.resolve()).catch(() => {}).then(async () => {
      const record = await this.store.save(this.record, this.capture());
      this.record = record;
      return record;
    });
    this.pending = next;
    const clear = () => { if (this.pending === next) this.pending = null; };
    next.then(clear, clear);
    return next;
  }
}
