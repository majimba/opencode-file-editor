// Brand-kit parsing, WCAG contrast math and CSS custom-property output.
// Pure window code: no Node builtins, no DOM APIs. Every string that reaches
// the generated CSS is either validated against a strict color grammar or
// stripped/escaped so a hostile token cannot close the rule or a <style> tag.

export type BrandKit = {
  name: string;
  tagline?: string;
  colors: Record<string, string>;
  fonts: { heading?: string; body?: string; mono?: string };
  logo?: string;
};

export type BrandParse = { kit?: BrandKit; errors: string[] };

/** Workspace-relative files that may hold a brand kit, highest priority first. */
export const BRAND_CANDIDATES: readonly string[] = [
  "brand.json",
  "brand/brand.json",
  "brand/tokens.json",
  ".opencode/brand.json",
  "design/brand.json",
  "design/tokens.json",
];

const FALLBACK_NAME = "Untitled brand";
const MAX_FONT_LENGTH = 120;

// Intentionally small: the names a brand kit is likely to use, nothing that
// needs a full CSS color table. Case-insensitive compare via toLowerCase().
const NAMED_COLORS: ReadonlySet<string> = new Set([
  "black",
  "white",
  "red",
  "green",
  "blue",
  "gray",
  "grey",
  "transparent",
  "currentcolor",
]);

const NUMBER_PATTERN = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;
const PERCENT_PATTERN = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)%$/;
const DEGREE_PATTERN = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:deg)?$/i;
const HEX_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

type Rgb = { r: number; g: number; b: number };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Replaces C0 controls and DEL without a control-character regex literal. */
function stripControls(value: string, replacement: string): string {
  let out = "";
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    out += code < 32 || code === 127 ? replacement : value.charAt(index);
  }
  return out;
}

/** Collapses control characters and runs of whitespace; empty strings vanish. */
function cleanText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = stripControls(value, " ").replace(/\s+/g, " ").trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

function inRange(value: number, min: number, max: number): boolean {
  return Number.isFinite(value) && value >= min && value <= max;
}

function isRgbColor(value: string): boolean {
  const match = /^rgba?\(([^()]*)\)$/i.exec(value);
  if (!match) return false;
  const raw = match[1] ?? "";
  const parts = raw.split(",").map((part) => part.trim());
  if (parts.length !== 3 && parts.length !== 4) return false;
  for (let index = 0; index < 3; index += 1) {
    const part = parts[index] ?? "";
    if (PERCENT_PATTERN.test(part)) {
      if (!inRange(Number.parseFloat(part), 0, 100)) return false;
    } else if (NUMBER_PATTERN.test(part)) {
      if (!inRange(Number.parseFloat(part), 0, 255)) return false;
    } else {
      return false;
    }
  }
  if (parts.length === 4) {
    const alpha = parts[3] ?? "";
    if (PERCENT_PATTERN.test(alpha)) {
      if (!inRange(Number.parseFloat(alpha), 0, 100)) return false;
    } else if (NUMBER_PATTERN.test(alpha)) {
      if (!inRange(Number.parseFloat(alpha), 0, 1)) return false;
    } else {
      return false;
    }
  }
  return true;
}

function isHslColor(value: string): boolean {
  const match = /^hsla?\(([^()]*)\)$/i.exec(value);
  if (!match) return false;
  const raw = match[1] ?? "";
  const parts = raw.split(",").map((part) => part.trim());
  if (parts.length !== 3 && parts.length !== 4) return false;
  const hue = parts[0] ?? "";
  if (!DEGREE_PATTERN.test(hue)) return false;
  if (!inRange(Number.parseFloat(hue), 0, 360)) return false;
  for (let index = 1; index <= 2; index += 1) {
    const part = parts[index] ?? "";
    if (!PERCENT_PATTERN.test(part)) return false;
    if (!inRange(Number.parseFloat(part), 0, 100)) return false;
  }
  if (parts.length === 4) {
    const alpha = parts[3] ?? "";
    if (PERCENT_PATTERN.test(alpha)) {
      if (!inRange(Number.parseFloat(alpha), 0, 100)) return false;
    } else if (NUMBER_PATTERN.test(alpha)) {
      if (!inRange(Number.parseFloat(alpha), 0, 1)) return false;
    } else {
      return false;
    }
  }
  return true;
}

/**
 * True for the CSS color forms a brand file may carry: 3/4/6/8-digit hex,
 * comma-form rgb()/rgba()/hsl()/hsla(), and a small named set. Anything with a
 * semicolon, brace or angle bracket is rejected by construction.
 */
export function isCssColor(value: string): boolean {
  if (typeof value !== "string") return false;
  const text = value.trim();
  if (!text) return false;
  if (NAMED_COLORS.has(text.toLowerCase())) return true;
  if (HEX_PATTERN.test(text)) return true;
  return isRgbColor(text) || isHslColor(text);
}

/** Parses 3/4/6/8-digit hex with an optional `#`; alpha digits are ignored. */
export function parseHexColor(value: string): Rgb | null {
  if (typeof value !== "string") return null;
  const hex = value.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]+$/.test(hex)) return null;
  if (hex.length === 3 || hex.length === 4) {
    const r = Number.parseInt(`${hex.charAt(0)}${hex.charAt(0)}`, 16);
    const g = Number.parseInt(`${hex.charAt(1)}${hex.charAt(1)}`, 16);
    const b = Number.parseInt(`${hex.charAt(2)}${hex.charAt(2)}`, 16);
    return { r, g, b };
  }
  if (hex.length === 6 || hex.length === 8) {
    const r = Number.parseInt(hex.slice(0, 2), 16);
    const g = Number.parseInt(hex.slice(2, 4), 16);
    const b = Number.parseInt(hex.slice(4, 6), 16);
    return { r, g, b };
  }
  return null;
}

function linearChannel(channel: number): number {
  const srgb = channel / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance for a hex color, or null for a non-hex input. */
export function relativeLuminance(hex: string): number | null {
  const rgb = parseHexColor(hex);
  if (!rgb) return null;
  return (
    0.2126 * linearChannel(rgb.r) +
    0.7152 * linearChannel(rgb.g) +
    0.0722 * linearChannel(rgb.b)
  );
}

/** WCAG contrast ratio (1..21), symmetric in its arguments; null on non-hex. */
export function contrastRatio(a: string, b: string): number | null {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  if (la === null || lb === null) return null;
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/** WCAG grade for normal text, large text, or failure. */
export function contrastGrade(ratio: number): "AAA" | "AA" | "AA Large" | "Fail" {
  if (ratio >= 7) return "AAA";
  if (ratio >= 4.5) return "AA";
  if (ratio >= 3) return "AA Large";
  return "Fail";
}

/** POSIX-normalizes a path string for candidate matching (never for display). */
function normalizeForMatch(path: string): string {
  let value = path.trim().replace(/\\/g, "/");
  value = value.replace(/\/{2,}/g, "/");
  while (value.startsWith("./")) value = value.slice(2);
  return value.replace(/\/+$/, "");
}

/**
 * Picks the highest-priority brand file from a workspace listing.
 *
 * Candidates are tried in `BRAND_CANDIDATES` order. A path matches a candidate
 * when it equals it or ends with `/<candidate>` (so absolute paths work). When
 * one path matches several candidates (`brand/brand.json` also ends with
 * `/brand.json`), the most specific, longest candidate owns that path, so the
 * shorter suffix cannot shadow a higher-priority nested candidate.
 */
export function pickBrandFile(paths: readonly string[]): string | undefined {
  const owner = new Map<number, string>();
  for (const raw of paths) {
    const normalized = normalizeForMatch(raw);
    if (!normalized) continue;
    let best = -1;
    let bestLength = -1;
    for (let index = 0; index < BRAND_CANDIDATES.length; index += 1) {
      const candidate = BRAND_CANDIDATES[index] ?? "";
      const matches =
        normalized === candidate || normalized.endsWith(`/${candidate}`);
      if (matches && candidate.length > bestLength) {
        best = index;
        bestLength = candidate.length;
      }
    }
    if (best !== -1 && !owner.has(best)) owner.set(best, raw);
  }
  for (let index = 0; index < BRAND_CANDIDATES.length; index += 1) {
    const found = owner.get(index);
    if (found !== undefined) return found;
  }
  return undefined;
}

function sanitizeFont(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = stripControls(value, " ")
    .replace(/[{};<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const limited = cleaned.slice(0, MAX_FONT_LENGTH).trim();
  return limited.length > 0 ? limited : undefined;
}

function hasOwn(record: Record<string, string>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function collectColors(
  source: unknown,
  label: string,
  errors: string[],
): Record<string, string> {
  const colors: Record<string, string> = {};
  let unnamed = 0;

  const nextUnnamed = () => {
    let name: string;
    do {
      unnamed += 1;
      name = `color-${unnamed}`;
    } while (hasOwn(colors, name));
    return name;
  };

  const uniqueName = (raw: string) => {
    let name = raw;
    let suffix = 2;
    while (hasOwn(colors, name)) {
      name = `${raw}-${suffix}`;
      suffix += 1;
    }
    return name;
  };

  const addNamed = (rawName: string, rawValue: string, where: string) => {
    const name = rawName || nextUnnamed();
    const value = rawValue.trim();
    if (!isCssColor(value)) {
      errors.push(
        `Invalid color "${name}" at ${where}: ${JSON.stringify(value)} is not a supported CSS color`,
      );
      return;
    }
    // Reserve the unnamed slot before uniquifying so two invalid entries still
    // advance the color-N sequence deterministically.
    const finalName = hasOwn(colors, name) ? uniqueName(name) : name;
    colors[finalName] = value;
  };

  if (Array.isArray(source)) {
    source.forEach((entry, index) => {
      const where = `${label}[${index}]`;
      if (typeof entry === "string") {
        addNamed(nextUnnamed(), entry, where);
        return;
      }
      if (!isRecord(entry)) {
        errors.push(
          `Invalid color entry at ${where}: expected a CSS color string or { name, value }`,
        );
        return;
      }
      const name = cleanText(entry.name) ?? nextUnnamed();
      const candidate =
        typeof entry.value === "string"
          ? entry.value
          : typeof entry.hex === "string"
            ? entry.hex
            : typeof entry.color === "string"
              ? entry.color
              : undefined;
      if (candidate === undefined) {
        errors.push(`Color "${name}" at ${where} is missing a color value`);
        return;
      }
      addNamed(name, candidate, where);
    });
    return colors;
  }

  if (isRecord(source)) {
    for (const [key, value] of Object.entries(source)) {
      const where = `${label}.${key}`;
      const name = cleanText(key) ?? nextUnnamed();
      if (typeof value !== "string") {
        errors.push(`Color "${name}" at ${where} must be a string CSS color`);
        continue;
      }
      addNamed(name, value, where);
    }
    return colors;
  }

  errors.push(`${label} must be an object or an array of colors`);
  return colors;
}

function findColorSource(
  root: Record<string, unknown>,
): { value: unknown; label: string } | undefined {
  if (root.colors !== undefined) return { value: root.colors, label: "colors" };
  for (const key of ["tokens", "theme"] as const) {
    const nested = root[key];
    if (isRecord(nested) && nested.colors !== undefined) {
      return { value: nested.colors, label: `${key}.colors` };
    }
  }
  return undefined;
}

/**
 * Parses a brand JSON file. Tolerant of `{colors: {...}}`, `{colors: [...]}`
 * and `{tokens: {colors}}` / `{theme: {colors}}` shapes. A bad individual color
 * is reported in `errors` and dropped; a kit is returned only when at least one
 * valid color survives and the document itself was usable.
 */
export function parseBrandJson(text: string): BrandParse {
  let parsed: unknown;
  try {
    const source = typeof text === "string" ? text.replace(/^\uFEFF/, "") : text;
    parsed = JSON.parse(source);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { errors: [`Invalid JSON: ${message}`] };
  }

  if (!isRecord(parsed)) {
    return {
      errors: ["Brand file must be a JSON object at the top level"],
    };
  }

  const errors: string[] = [];
  const source = findColorSource(parsed);
  let colors: Record<string, string> = {};
  if (!source) {
    errors.push(
      "Missing colors: expected a colors object/array, tokens.colors or theme.colors",
    );
  } else {
    colors = collectColors(source.value, source.label, errors);
    if (Object.keys(colors).length === 0) {
      errors.push("No valid colors found in brand kit");
    }
  }
  if (Object.keys(colors).length === 0) return { errors };

  const fontSource = isRecord(parsed.fonts)
    ? parsed.fonts
    : isRecord(parsed.typography)
      ? parsed.typography
      : undefined;
  const fonts: BrandKit["fonts"] = {};
  if (fontSource) {
    const heading = sanitizeFont(fontSource.heading);
    const body = sanitizeFont(fontSource.body);
    const mono = sanitizeFont(fontSource.mono);
    if (heading) fonts.heading = heading;
    if (body) fonts.body = body;
    if (mono) fonts.mono = mono;
  }

  const kit: BrandKit = {
    name: cleanText(parsed.name) ?? FALLBACK_NAME,
    colors,
    fonts,
  };
  const tagline = cleanText(parsed.tagline);
  if (tagline) kit.tagline = tagline;
  const logo = cleanText(parsed.logo);
  if (logo) kit.logo = logo;
  return { kit, errors };
}

/** Escapes a string for the inside of a double-quoted CSS string. */
function cssStringContent(value: string): string {
  return stripControls(value, " ")
    .replace(/[{};<>]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\s+/g, " ")
    .trim();
}

function slugifyColorName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "color";
}

/** Makes a font value safe to sit between `:` and `;` in a CSS declaration. */
function safeFontToken(value: string): string | undefined {
  const cleaned = stripControls(value, " ")
    .replace(/[{};<>\\]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_FONT_LENGTH)
    .trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

/**
 * Serializes a kit as `:root { --brand-*: ... }` custom properties ending in a
 * newline. Colors that fail `isCssColor` are omitted and every token is stripped
 * or escaped, so `}`, `;` and `</style` cannot break out of the rule.
 */
export function brandCss(kit: BrandKit): string {
  const lines: string[] = [];
  const name = typeof kit.name === "string" ? kit.name : "";
  lines.push(`  --brand-name: "${cssStringContent(name)}";`);

  const used = new Set<string>();
  const colorEntries = isRecord(kit.colors) ? Object.entries(kit.colors) : [];
  for (const [rawName, rawValue] of colorEntries) {
    if (typeof rawValue !== "string") continue;
    const value = rawValue.trim();
    if (!isCssColor(value)) continue;
    const base = slugifyColorName(String(rawName));
    let slug = base;
    let suffix = 2;
    while (used.has(slug)) {
      slug = `${base}-${suffix}`;
      suffix += 1;
    }
    used.add(slug);
    lines.push(`  --brand-color-${slug}: ${value};`);
  }

  const fonts = isRecord(kit.fonts) ? kit.fonts : {};
  for (const key of ["heading", "body", "mono"] as const) {
    const raw = fonts[key];
    if (typeof raw !== "string") continue;
    const value = safeFontToken(raw);
    if (value) lines.push(`  --brand-font-${key}: ${value};`);
  }

  return `:root {\n${lines.join("\n")}\n}\n`;
}

/** A fresh, Lusaka/Luminary-flavoured example kit for previews and tests. */
export function sampleBrandKit(): BrandKit {
  return {
    name: "Luminary",
    tagline: "Light for stories worth keeping.",
    colors: {
      ink: "#101418",
      cream: "#F5EFE4",
      amber: "#E8A33D",
      teal: "#1F7A73",
    },
    fonts: {
      heading: "Georgia, serif",
      body: "system-ui, sans-serif",
      mono: "ui-monospace, monospace",
    },
  };
}
