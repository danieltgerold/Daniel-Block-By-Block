import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Window } from 'happy-dom';
import { HostedSimulation } from '../server/hosted-simulation.js';
import { TitleMenu } from '../src/title-menu.js';
import { captureWorld, restoreWorld } from '../src/world-save.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const types = ['jenny', 'verity'];

function assertStarters(world, player) {
  const starters = world.mobs.entities.filter(mob => types.includes(mob.definition.id) && mob.id !== world.temples?.jenny);
  assert.deepEqual(starters.map(mob => mob.definition.id), types);
  for (const mob of starters) {
    assert.ok(mob.grounded);
    assert.ok(Math.hypot(mob.x - player.x, mob.y - player.y, mob.z - player.z) <= 15);
  }
  return starters.map(mob => mob.id);
}

for (const hosting of [false, true]) {
  test(`starter companions survive ${hosting ? 'hosting' : 'a singleplayer save'}`, async t => {
    const window = new Window({ settings: { disableJavaScriptEvaluation: true, disableJavaScriptFileLoading: true, disableCSSFileLoading: true } });
    t.after(() => { window.happyDOM.abort(); window.close(); });
    window.document.write(html);
    let saved, entered, hosted;
    const store = {
      list: async () => [],
      create: async (slot, snapshot) => {
        saved = snapshot;
        return { slot, id: 'starter-fixture', revision: 1 };
      },
    };
    const menu = new TitleMenu(window.document, {
      store, onPlay: session => { entered = session; },
      onHost: (record, snapshot) => { hosted = snapshot; },
    });
    if (hosting) await menu.openPage('host');
    await menu.openPage('create', 1);
    menu.fields.type.value = hosting ? 'superflat' : 'generated';
    menu.fields.seed.value = 'Templecraft';
    menu.fields.doMobSpawning.checked = false;
    await menu.create();
    assert.ok(saved, menu.formStatus.textContent);

    if (hosting) {
      assert.equal(hosted, saved);
      const room = new HostedSimulation({ snapshot: hosted, owner: 'owner', ownerName: 'Host', key: 'K7MX-P4DR', profiles: {}, bans: {} });
      const owner = room.connect('owner', 'Host', () => {}, () => {});
      const ids = assertStarters(room.world, owner.controller.player);
      room.connect('guest', 'Guest', () => {}, () => {});
      assert.deepEqual(assertStarters(room.world, owner.controller.player), ids);
    } else {
      const ids = assertStarters(entered.world, entered.controller.player);
      const restored = restoreWorld(saved);
      restored.controller.respawn();
      assert.deepEqual(assertStarters(restored.world, restored.controller.player), ids);

      const verity = restored.world.mobs.entities.find(mob => mob.definition.id === 'verity');
      verity.health = 0;
      const afterDeath = restoreWorld(captureWorld(restored));
      assert.deepEqual(afterDeath.world.mobs.entities.map(mob => mob.definition.id), ['jenny']);
    }
  });
}
