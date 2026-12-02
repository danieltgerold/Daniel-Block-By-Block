export const CONTROL_GROUPS = [
  ['Movement', [
    ['forward', 'Forward', 'KeyW'], ['left', 'Left', 'KeyA'], ['back', 'Back', 'KeyS'], ['right', 'Right', 'KeyD'],
    ['jump', 'Jump / fly up', 'Space'], ['sneak', 'Sneak / fly down', 'ShiftLeft'], ['sprint', 'Sprint', 'KeyR'],
  ]],
  ['Gameplay', [
    ['attack', 'Attack / break', 'Mouse0'], ['use', 'Use / place', 'Mouse2'], ['pick', 'Pick block', 'Mouse1'],
    ['swap', 'Swap offhand', 'KeyF'], ['drop', 'Drop', 'KeyQ'],
  ]],
  ['Inventory', [
    ['inventory', 'Inventory', 'KeyE'], ...Array.from({ length: 9 }, (_, i) => [`hotbar${i + 1}`, `Hotbar ${i + 1}`, `Digit${i + 1}`]),
  ]],
  ['Chat and view', [
    ['chat', 'Chat', 'KeyT'], ['command', 'Open command', 'Slash'], ['camera', 'Cycle camera', 'F5'], ['hitboxes', 'Toggle hitboxes', 'KeyB'],
  ]],
];
const controls = CONTROL_GROUPS.flatMap(([, rows]) => rows);
export const DEFAULT_BINDINGS = Object.freeze(Object.fromEntries(controls.map(([id, , code]) => [id, code])));
export const CONTROL_NAMES = Object.fromEntries(controls.map(([id, name]) => [id, name]));
const storageKey = 'block-by-block.key-bindings';
const keyboardCodes = /^(?:Key[A-Z]|Digit[0-9]|Numpad(?:[0-9]|Add|Subtract|Multiply|Divide|Decimal|Comma|Equal|Enter)|F(?:[1-9]|1[0-9]|2[0-4])|Arrow(?:Up|Down|Left|Right)|(?:Shift|Control|Alt|Meta)(?:Left|Right)|Space|Enter|Tab|Backspace|Delete|Insert|Home|End|Page(?:Up|Down)|CapsLock|NumLock|ScrollLock|Pause|PrintScreen|ContextMenu|Backquote|Minus|Equal|Bracket(?:Left|Right)|Backslash|Semicolon|Quote|Comma|Period|Slash|Intl(?:Backslash|Ro|Yen))$/;
export const inputCode = event => Number.isInteger(event.button) && !event.code ? `Mouse${event.button}` : event.code;
export const validBinding = code => typeof code === 'string' && code !== 'F3' && (/^Mouse[0-4]$/.test(code) || keyboardCodes.test(code));
export function describeBinding(code, action) {
  if (!code) return 'Unbound';
  const labels = { Mouse0: 'Left Mouse', Mouse1: 'Middle Mouse', Mouse2: 'Right Mouse', Mouse3: 'Mouse 4', Mouse4: 'Mouse 5', Slash: '/', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift' };
  const name = labels[code] ?? code.replace(/^(?:Key|Digit)/, '').replace(/(Arrow|Numpad)(?=.)/, '$1 ');
  return action === 'hitboxes' ? `F3 + ${name}` : name;
}

export class KeyBindings {
  constructor(storage) {
    this.storage = storage;
    let saved;
    try { saved = JSON.parse(storage?.getItem(storageKey) ?? '{}'); } catch { /* Use defaults if storage fails. */ }
    this.values = {};
    const used = new Set();
    for (const action of Object.keys(DEFAULT_BINDINGS)) {
      const code = saved?.[action];
      if (code === null) this.values[action] = null;
      else if (validBinding(code) && !used.has(code)) { this.values[action] = code; used.add(code); }
    }
    for (const [action, code] of Object.entries(DEFAULT_BINDINGS)) if (!Object.hasOwn(this.values, action)) {
      this.values[action] = used.has(code) ? null : code;
    }
    this.index();
  }
  index() {
    this.byCode = new Map(Object.entries(this.values).filter(([action, code]) => code && action !== 'hitboxes').map(([action, code]) => [code, action]));
  }
  action(code, f3 = false) {
    if (f3 && this.values.hitboxes === code) return 'hitboxes';
    const exact = this.byCode.get(code);
    if (exact || this.values.hitboxes === code) return exact;
    if (/^Numpad[1-9]$/.test(code)) {
      const slot = code.at(-1), action = `hotbar${slot}`;
      if (this.values[action] === `Digit${slot}`) return action;
    }
  }
  conflict(action, code) {
    return Object.keys(this.values).find(other => other !== action && this.values[other] === code);
  }
  set(action, code, replace = false) {
    if (!Object.hasOwn(DEFAULT_BINDINGS, action) || !validBinding(code)) return false;
    const conflict = this.conflict(action, code);
    if (conflict && !replace) return false;
    if (conflict) this.values[conflict] = null;
    this.values[action] = code;
    this.save();
    return true;
  }
  reset() { this.values = { ...DEFAULT_BINDINGS }; this.save(); }
  save() {
    this.index();
    try { this.storage?.setItem(storageKey, JSON.stringify(this.values)); } catch { /* Keep session bindings. */ }
  }
}
