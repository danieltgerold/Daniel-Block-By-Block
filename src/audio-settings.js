const STORAGE_KEY = 'block-by-block.audio.v1';
const defaults = { master:80, music:35, effects:75 };

export function connectAudioSettings(document, storage, audio, music) {
  let saved;
  try { saved = JSON.parse(storage?.getItem(STORAGE_KEY)); } catch { /* Default levels still work. */ }
  const levels = {};
  const sync = () => {
    audio.setVolume(levels.master * levels.effects / 10000);
    music.setVolume(levels.master * levels.music / 10000);
  };
  for (const [name, value] of Object.entries(defaults)) {
    const input = document.getElementById('audio-' + name);
    const output = document.getElementById('audio-' + name + '-value');
    levels[name] = Number.isFinite(saved?.[name]) ? Math.max(0,Math.min(100,saved[name])) : value;
    input.value = levels[name];
    output.value = levels[name] + '%';
    input.addEventListener('input', () => {
      levels[name] = Number(input.value);
      output.value = levels[name] + '%';
      sync();
      try { storage?.setItem(STORAGE_KEY,JSON.stringify(levels)); } catch { /* Session levels still work. */ }
    });
  }
  sync();
}
