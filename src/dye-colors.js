export const woolIdForColor = color => color === 'white' ? 'wool' : color + '.wool';
export const bedIdForColor = color => color === 'red' ? 'bed' : color + '.bed';
export const colorName = color => color.split('.').map(word => word[0].toUpperCase() + word.slice(1)).join(' ');
export const validDyeColor = color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);

const rgb = color => [1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16));
const hex = channels => '#' + channels.map(value => Math.min(255, Math.floor(value)).toString(16).padStart(2, '0')).join('');

export function mixDyeColors(colors) {
  const inputs = colors.map(rgb);
  const average = [0, 1, 2].map(channel => Math.floor(inputs.reduce((sum, value) => sum + value[channel], 0) / inputs.length));
  const brightness = inputs.reduce((sum, value) => sum + Math.max(...value), 0) / inputs.length;
  const brightest = Math.max(...average);
  return hex(brightest ? average.map(channel => channel * brightness / brightest) : average);
}

export function dyedLeatherPalette(palette, color) {
  if (!validDyeColor(color)) return palette;
  const channels = rgb(color);
  return [palette[0], hex(channels.map(n => n * .68)), color, hex(channels.map(n => n * .75 + 63.75))];
}
