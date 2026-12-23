type Rgb = [number, number, number];

/** Reads the color forms that VS Code themes and computed styles give; null for anything else. */
function parseColor(value: string): { rgb: Rgb; alpha: number } | null {
  const text = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(text)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex;
    const [r, g, b, a = 255] = full.match(/../g)!.map((part) => parseInt(part, 16));
    return { rgb: [r!, g!, b!], alpha: a / 255 };
  }
  const fn = /^(rgba?\(|color\(srgb )([^)]+)\)$/.exec(text);
  if (!fn) return null;
  const parts = fn[2]!.split(/[\s,/]+/).filter(Boolean).map(Number);
  if (parts.length < 3 || parts.some(Number.isNaN)) return null;
  const scale = fn[1]!.startsWith('color') ? 255 : 1;
  return { rgb: [parts[0]! * scale, parts[1]! * scale, parts[2]! * scale], alpha: parts[3] ?? 1 };
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** WCAG contrast ratio (1 to 21) of a fill on an opaque background; null when a color cannot be read. */
export function contrastRatio(fill: string, background: string): number | null {
  const top = parseColor(fill);
  const base = parseColor(background);
  if (!top || !base) return null;
  const shown = top.rgb.map((v, i) => v * top.alpha + base.rgb[i]! * (1 - top.alpha)) as Rgb;
  const [hi, lo] = [luminance(shown), luminance(base.rgb)].sort((a, b) => b - a);
  return (hi! + 0.05) / (lo! + 0.05);
}
