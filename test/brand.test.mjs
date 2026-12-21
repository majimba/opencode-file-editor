import assert from "node:assert/strict";
import test from "node:test";
import {
  BRAND_CANDIDATES,
  brandCss,
  contrastGrade,
  contrastRatio,
  isCssColor,
  parseBrandJson,
  parseHexColor,
  pickBrandFile,
  relativeLuminance,
  sampleBrandKit,
} from "./.build/brand.mjs";

const approx = (actual, expected, tolerance = 1e-6) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `expected ${actual} to be within ${tolerance} of ${expected}`,
  );
};

test("BRAND_CANDIDATES is the documented priority list", () => {
  assert.deepEqual(
    [...BRAND_CANDIDATES],
    [
      "brand.json",
      "brand/brand.json",
      "brand/tokens.json",
      ".opencode/brand.json",
      "design/brand.json",
      "design/tokens.json",
    ],
  );
});

test("parseBrandJson reads the object color shape with fonts, tagline and logo", () => {
  const { kit, errors } = parseBrandJson(
    JSON.stringify({
      name: "  Luminary  ",
      tagline: "  Light for stories worth keeping. ",
      logo: "assets/logo.svg",
      colors: { ink: "#101418", cream: "#F5EFE4", amber: "#E8A33D" },
      fonts: {
        heading: "Georgia, serif",
        body: "  system-ui, sans-serif  ",
        mono: "ui-monospace",
      },
    }),
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(kit, {
    name: "Luminary",
    tagline: "Light for stories worth keeping.",
    logo: "assets/logo.svg",
    colors: { ink: "#101418", cream: "#F5EFE4", amber: "#E8A33D" },
    fonts: {
      heading: "Georgia, serif",
      body: "system-ui, sans-serif",
      mono: "ui-monospace",
    },
  });
});

test("parseBrandJson accepts array colors: strings, {name,value} and {name,hex}", () => {
  const { kit, errors } = parseBrandJson(
    JSON.stringify({
      name: "Array Co",
      colors: [
        "#fff",
        { name: "Ink", value: "#000000" },
        { name: "Amber", hex: "rgb(232, 163, 61)" },
        "hsl(180, 40%, 30%)",
      ],
    }),
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(kit.colors, {
    "color-1": "#fff",
    Ink: "#000000",
    Amber: "rgb(232, 163, 61)",
    "color-2": "hsl(180, 40%, 30%)",
  });
  assert.deepEqual(kit.fonts, {});
});

test("parseBrandJson falls back to tokens.colors and theme.colors", () => {
  const tokens = parseBrandJson(
    JSON.stringify({
      name: "Tokens",
      tokens: { colors: { ink: "#111", paper: "white" } },
    }),
  );
  assert.deepEqual(tokens.errors, []);
  assert.deepEqual(tokens.kit.colors, { ink: "#111", paper: "white" });

  const theme = parseBrandJson(
    JSON.stringify({
      name: "Theme",
      theme: { colors: [{ name: "teal", value: "#1F7A73" }] },
      typography: { heading: "Playfair Display", body: "Inter" },
    }),
  );
  assert.deepEqual(theme.errors, []);
  assert.deepEqual(theme.kit.colors, { teal: "#1F7A73" });
  assert.deepEqual(theme.kit.fonts, {
    heading: "Playfair Display",
    body: "Inter",
  });
});

test("parseBrandJson reports invalid JSON and returns no kit", () => {
  const result = parseBrandJson("{ not json");
  assert.equal("kit" in result, false);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /^Invalid JSON: /);
});

test("parseBrandJson rejects non-object top levels", () => {
  for (const text of ['["#fff"]', '"#fff"', "42", "null", "true"]) {
    const result = parseBrandJson(text);
    assert.equal("kit" in result, false, text);
    assert.ok(result.errors.length > 0, text);
  }
});

test("parseBrandJson requires at least one valid color", () => {
  const missing = parseBrandJson('{"name":"No Colors"}');
  assert.equal("kit" in missing, false);
  assert.match(missing.errors.join(" "), /colors/i);

  const wrongType = parseBrandJson('{"colors":"#fff"}');
  assert.equal("kit" in wrongType, false);
  assert.match(wrongType.errors.join(" "), /object or an array/);

  const allBad = parseBrandJson(
    '{"colors":{"ink":"#xyz","cream":"red; } body {","paper":12}}',
  );
  assert.equal("kit" in allBad, false);
  assert.equal(allBad.errors.length, 4);
  assert.match(allBad.errors.join("\n"), /ink/);
  assert.match(allBad.errors.join("\n"), /cream/);
  assert.match(allBad.errors.join("\n"), /paper/);
  assert.match(allBad.errors.join("\n"), /No valid colors/);
});

test("parseBrandJson drops bad individual colors but keeps the valid kit", () => {
  const { kit, errors } = parseBrandJson(
    JSON.stringify({
      name: "Partial",
      colors: {
        good: "#123456",
        "bad-hex": "#12",
        "bad-fn": "rgb(300, 0, 0)",
        "bad-name": "chartreuse",
        "bad-type": ["#fff"],
        injected: "red; } </style><script>alert(1)</script>",
      },
    }),
  );
  assert.deepEqual(kit?.colors, { good: "#123456" });
  assert.equal(errors.length, 5);
  for (const name of ["bad-hex", "bad-fn", "bad-name", "bad-type", "injected"]) {
    assert.ok(
      errors.some((message) => message.includes(name)),
      `expected an error naming ${name}: ${errors.join(" | ")}`,
    );
  }
});

test("parseBrandJson array errors are reported and skipped", () => {
  const { kit, errors } = parseBrandJson(
    JSON.stringify({
      colors: [
        { name: "missing" },
        { name: "bad", value: "notacolor" },
        42,
        "#abc",
        { hex: "#000000" },
      ],
    }),
  );
  assert.equal(errors.length, 3);
  assert.deepEqual(kit?.colors, {
    "color-1": "#abc",
    "color-2": "#000000",
  });
  assert.equal(kit.name, "Untitled brand");
});

test("parseBrandJson falls back to 'Untitled brand' and omits empty optionals", () => {
  for (const input of [
    { colors: { ink: "#000" } },
    { name: "   ", colors: { ink: "#000" }, tagline: "   ", logo: "" },
    { name: 7, colors: { ink: "#000" } },
  ]) {
    const { kit, errors } = parseBrandJson(JSON.stringify(input));
    assert.deepEqual(errors, []);
    assert.equal(kit.name, "Untitled brand");
    assert.equal("tagline" in kit, false);
    assert.equal("logo" in kit, false);
  }
});

test("parseBrandJson sanitizes fonts: strips CSS-dangerous characters and caps length", () => {
  const longName = `Font${"x".repeat(300)}`;
  const { kit, errors } = parseBrandJson(
    JSON.stringify({
      colors: { ink: "#000" },
      fonts: {
        heading: "  Evil; } </style><script>  ",
        body: longName,
        mono: 42,
      },
      logo: "logo.svg",
    }),
  );
  assert.deepEqual(errors, []);
  assert.equal(kit.fonts.heading, "Evil /stylescript");
  assert.equal(/[{};<>]/.test(kit.fonts.heading), false);
  assert.equal(kit.fonts.body.length, 120);
  assert.equal(kit.fonts.body, longName.slice(0, 120));
  assert.equal("mono" in kit.fonts, false);
  assert.equal(kit.logo, "logo.svg");
});

test("isCssColor accepts strict hex, rgb/hsl functions and the small named set", () => {
  const valid = [
    "#fff",
    "#FFF",
    "#ffff",
    "#123456",
    "#12345678",
    "rgb(0, 0, 0)",
    "rgb(255, 128, 0)",
    "rgba(255, 128, 0, 0.5)",
    "rgba(255, 128, 0, 50%)",
    "rgb(100%, 0%, 0%)",
    "hsl(210, 50%, 40%)",
    "hsla(210, 50%, 40%, 0.8)",
    "hsl(210deg, 50%, 40%)",
    "RGB(1,2,3)",
    "black",
    "WHITE",
    "Red",
    "green",
    "blue",
    "gray",
    "grey",
    "transparent",
    "currentColor",
  ];
  for (const value of valid) {
    assert.equal(isCssColor(value), true, `${value} should be valid`);
  }

  const invalid = [
    "",
    "   ",
    "#12",
    "#12345",
    "#1234567",
    "#123456789",
    "#ggg",
    "fff",
    "rgb(1, 2)",
    "rgb(1, 2, 3, 4, 5)",
    "rgb(300, 0, 0)",
    "rgb(-1, 0, 0)",
    "rgb(0, 0, 0, 1.5)",
    "rgba(0, 0, 0, nope)",
    "hsl(10, 20, 30)",
    "hsl(400, 20%, 30%)",
    "hsl(10, 120%, 30%)",
    "hsla(10, 20%, 30%, 2)",
    "rgb(0 0 0)",
    "url(#x)",
    "chartreuse",
    "orange",
    "red; } body { background: url(x)",
    "#fff; x: y",
    "expression(alert(1))",
  ];
  for (const value of invalid) {
    assert.equal(isCssColor(value), false, `${value} should be invalid`);
  }
});

test("parseHexColor expands 3/4 digits, ignores alpha, and rejects non-hex", () => {
  assert.deepEqual(parseHexColor("#fff"), { r: 255, g: 255, b: 255 });
  assert.deepEqual(parseHexColor("fff"), { r: 255, g: 255, b: 255 });
  assert.deepEqual(parseHexColor("#0f8"), { r: 0, g: 255, b: 136 });
  assert.deepEqual(parseHexColor("#0f8c"), { r: 0, g: 255, b: 136 });
  assert.deepEqual(parseHexColor("#112233"), { r: 17, g: 34, b: 51 });
  assert.deepEqual(parseHexColor("#11223380"), { r: 17, g: 34, b: 51 });
  assert.deepEqual(parseHexColor("  #A1B2C3  "), { r: 161, g: 178, b: 195 });
  for (const bad of ["", "#", "#12", "#12345", "#1234567", "#123456789", "#gggggg", "red", "rgb(0,0,0)", "##fff", "0xffffff"]) {
    assert.equal(parseHexColor(bad), null, bad);
  }
});

test("relativeLuminance follows the WCAG sRGB formula", () => {
  approx(relativeLuminance("#ffffff"), 1);
  assert.equal(relativeLuminance("#000000"), 0);
  approx(relativeLuminance("#fff"), 1);
  approx(relativeLuminance("#808080"), 0.2158605, 1e-6);
  approx(relativeLuminance("#ff0000"), 0.2126, 1e-6);
  approx(relativeLuminance("#00ff00"), 0.7152, 1e-6);
  approx(relativeLuminance("#0000ff"), 0.0722, 1e-6);
  assert.equal(relativeLuminance("white"), null);
  assert.equal(relativeLuminance("#12"), null);
});

test("contrastRatio: white on black is 21, symmetric, null on invalid input", () => {
  approx(contrastRatio("#ffffff", "#000000"), 21);
  approx(contrastRatio("#000000", "#ffffff"), 21);
  approx(contrastRatio("#123456", "#123456"), 1);
  const forward = contrastRatio("#101418", "#F5EFE4");
  const backward = contrastRatio("#F5EFE4", "#101418");
  assert.ok(forward > 15);
  approx(forward, backward);
  assert.equal(contrastRatio("white", "#000"), null);
  assert.equal(contrastRatio("#000", "nope"), null);
  assert.equal(contrastRatio("nope", "nope"), null);
  // 3-digit and 6-digit forms agree.
  approx(contrastRatio("#fff", "#000"), contrastRatio("#ffffff", "#000000"));
});

test("contrastGrade thresholds are inclusive at 7, 4.5 and 3", () => {
  assert.equal(contrastGrade(21), "AAA");
  assert.equal(contrastGrade(7), "AAA");
  assert.equal(contrastGrade(6.999), "AA");
  assert.equal(contrastGrade(4.5), "AA");
  assert.equal(contrastGrade(4.499), "AA Large");
  assert.equal(contrastGrade(3), "AA Large");
  assert.equal(contrastGrade(2.999), "Fail");
  assert.equal(contrastGrade(1), "Fail");
  assert.equal(contrastGrade(0), "Fail");
  assert.equal(contrastGrade(Number.NaN), "Fail");
});

test("pickBrandFile prefers candidates in BRAND_CANDIDATES order", () => {
  // Every candidate wins over every later candidate, regardless of listing order.
  for (let index = 0; index < BRAND_CANDIDATES.length; index += 1) {
    const best = BRAND_CANDIDATES[index];
    const later = BRAND_CANDIDATES.slice(index + 1);
    if (later.length === 0) continue;
    const found = pickBrandFile([...later, best]);
    assert.equal(found, best, `${best} should beat ${later.join(", ")}`);
  }
  assert.equal(
    pickBrandFile(["README.md", "src/index.ts", "design/tokens.json", "brand/tokens.json"]),
    "brand/tokens.json",
  );
  assert.equal(
    pickBrandFile([
      "design/brand.json",
      ".opencode/brand.json",
      "brand/tokens.json",
    ]),
    "brand/tokens.json",
  );
  assert.equal(
    pickBrandFile(["design/brand.json", ".opencode/brand.json"]),
    ".opencode/brand.json",
  );
  assert.equal(
    pickBrandFile(["brand/tokens.json", "brand/brand.json"]),
    "brand/brand.json",
  );
  assert.equal(
    pickBrandFile(["brand/brand.json", "brand.json"]),
    "brand.json",
  );
});

test("pickBrandFile matches absolute, Windows and ./-prefixed paths by suffix", () => {
  assert.equal(pickBrandFile(["/repo/docs/a.md", "/repo/brand/tokens.json"]), "/repo/brand/tokens.json");
  assert.equal(pickBrandFile(["C:\\repo\\design\\brand.json", "C:\\repo\\README.md"]), "C:\\repo\\design\\brand.json");
  assert.equal(pickBrandFile(["./brand.json"]), "./brand.json");
  assert.equal(pickBrandFile(["src/./brand.json"]), "src/./brand.json");
  assert.equal(pickBrandFile(["/repo/.opencode/brand.json"]), "/repo/.opencode/brand.json");
  assert.equal(pickBrandFile(["docs/brand.json"]), "docs/brand.json");
  assert.equal(pickBrandFile(["mybrand.json"]), undefined);
  assert.equal(pickBrandFile(["brand.json.bak"]), undefined);
  assert.equal(pickBrandFile(["brand/tokens.json.md"]), undefined);
  assert.equal(pickBrandFile([]), undefined);
  assert.equal(pickBrandFile(["README.md", "src/a.ts"]), undefined);
});

test("brandCss emits :root custom properties ending in a newline", () => {
  const css = brandCss({
    name: "Luminary",
    colors: { ink: "#101418", "Ink Black": "#000000", "ink_black": "#111111" },
    fonts: { heading: "Georgia, serif", body: "system-ui, sans-serif" },
  });
  assert.ok(css.startsWith(":root {\n"));
  assert.ok(css.endsWith("}\n"));
  assert.ok(css.includes('  --brand-name: "Luminary";\n'));
  assert.ok(css.includes("  --brand-color-ink: #101418;\n"));
  assert.ok(css.includes("  --brand-color-ink-black: #000000;\n"));
  assert.ok(css.includes("  --brand-color-ink-black-2: #111111;\n"));
  assert.ok(css.includes("  --brand-font-heading: Georgia, serif;\n"));
  assert.ok(css.includes("  --brand-font-body: system-ui, sans-serif;\n"));
  assert.equal(css.includes("--brand-font-mono"), false);
});

test("brandCss contains hostile names, color keys, values and fonts", () => {
  const css = brandCss({
    name: 'Evil"; } body { display: none } </style><script>alert(1)</script>',
    colors: {
      'x"; } body { color: red': "#123456",
      "braces{and}quotes\"and'apostrophes": "rgb(1, 2, 3)",
      semic: "#fff",
      "evil-value": "red; } </style>",
      "url-value": "url(javascript:alert(1))",
    },
    fonts: {
      heading: 'Inter; } </style><script>alert(1)</script>',
      body: "Arial\\}\"",
      mono: "ui-monospace, monospace",
    },
  });
  assert.equal(css.toLowerCase().includes("</style"), false);
  assert.equal(css.toLowerCase().includes("<script"), false);
  // Only the real :root braces survive: every token's braces were stripped.
  assert.equal(css.split("{").length - 1, 1);
  assert.equal(css.split("}").length - 1, 1);
  assert.equal(css.includes("--brand-color-evil-value"), false);
  assert.equal(css.includes("--brand-color-url-value"), false);
  assert.ok(css.includes("--brand-color-semic: #fff;"));
  assert.ok(css.includes("--brand-color-x-body-color-red: #123456;"));
  assert.ok(css.includes("--brand-color-braces-and-quotes-and-apostrophes: rgb(1, 2, 3);"));
  const inner = css.slice(":root {\n".length, -"}\n".length);
  assert.equal(/[{}]/.test(inner), false);
  assert.equal(inner.includes("</style"), false);
});

test("sampleBrandKit is a fresh, valid Luminary kit", () => {
  const kit = sampleBrandKit();
  assert.equal(kit.name, "Luminary");
  assert.deepEqual(Object.keys(kit.colors), ["ink", "cream", "amber", "teal"]);
  for (const value of Object.values(kit.colors)) assert.equal(isCssColor(value), true);
  assert.match(kit.fonts.heading, /Georgia/);
  assert.match(kit.fonts.body, /system-ui/);
  assert.match(kit.fonts.mono, /ui-monospace/);

  const other = sampleBrandKit();
  assert.notEqual(other, kit);
  other.colors.ink = "#000000";
  assert.notEqual(kit.colors.ink, "#000000");

  const css = brandCss(kit);
  assert.ok(css.includes('--brand-name: "Luminary";'));
  for (const key of ["ink", "cream", "amber", "teal"]) {
    assert.ok(css.includes(`--brand-color-${key}: ${kit.colors[key]};`));
  }
});

test("sampleBrandKit round-trips through parseBrandJson, including a BOM-prefixed file", () => {
  const kit = sampleBrandKit();
  const parsed = parseBrandJson(JSON.stringify(kit));
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.kit, kit);
  assert.deepEqual(parseBrandJson(`\uFEFF${JSON.stringify(kit)}`).kit, kit);
});
