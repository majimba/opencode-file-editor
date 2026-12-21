import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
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
} from "./.build/brand.mjs";
import { FUZZ } from "./fixtures/fuzz.mjs";

// Brand tokens are arbitrary workspace text: generated inputs make sure no
// hostile name, key, color or font can break out of the generated CSS, and that
// contrast math stays inside the WCAG range for every color pair.

const hex6 = fc
  .tuple(
    fc.integer({ min: 0, max: 255 }),
    fc.integer({ min: 0, max: 255 }),
    fc.integer({ min: 0, max: 255 }),
  )
  .map(
    ([r, g, b]) =>
      `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`,
  );

const HEX_LIKE = fc.oneof(
  hex6,
  fc.string({ maxLength: 12 }),
  fc.constantFrom("#fff", "#ffff", "#12345678", "fff", "#zzzzzz", "red", ""),
);

test("contrastRatio stays in [1, 21], symmetric, and agrees with its grade", () => {
  fc.assert(
    fc.property(HEX_LIKE, HEX_LIKE, (a, b) => {
      const forward = contrastRatio(a, b);
      const backward = contrastRatio(b, a);
      if (forward === null) {
        assert.equal(backward, null);
        return;
      }
      assert.ok(forward >= 1 && forward <= 21, `${a} vs ${b} = ${forward}`);
      assert.ok(Math.abs(forward - backward) < 1e-12);
      assert.equal(contrastGrade(forward), contrastGrade(backward));
      assert.ok(["AAA", "AA", "AA Large", "Fail"].includes(contrastGrade(forward)));
    }),
    FUZZ,
  );
});

test("relativeLuminance is in [0, 1] and parseHexColor round-trips 6-digit hex", () => {
  fc.assert(
    fc.property(hex6, (hex) => {
      const rgb = parseHexColor(hex);
      assert.ok(rgb !== null);
      assert.equal(
        `#${[rgb.r, rgb.g, rgb.b].map((n) => n.toString(16).padStart(2, "0")).join("")}`,
        hex,
      );
      const luminance = relativeLuminance(hex);
      assert.ok(luminance !== null && luminance >= 0 && luminance <= 1);
      // Alpha digits are dropped, not folded into the color.
      assert.deepEqual(parseHexColor(`${hex}80`), rgb);
      assert.deepEqual(parseHexColor(hex.slice(1)), rgb);
    }),
    FUZZ,
  );
});

test("brandCss has exactly one rule and no token can inject braces or </style", () => {
  fc.assert(
    fc.property(
      fc.anything({ maxDepth: 2, maxKeys: 4 }).map((v) =>
        typeof v === "string" ? v : JSON.stringify(v),
      ),
      fc.dictionary(
        fc.oneof(
          fc.string({ maxLength: 20 }),
          fc.constantFrom("Ink Black", 'a"} b {', "</style>", "ink-black-2", ""),
        ),
        fc.oneof(
          fc.string({ maxLength: 30 }),
          fc.constantFrom("#fff", "#123456", "rgb(1, 2, 3)", "red; } </style>", "url(x)"),
          fc.integer(),
        ),
        { maxKeys: 5 },
      ),
      fc.record(
        {
          heading: fc.oneof(fc.string({ maxLength: 40 }), fc.constant(undefined)),
          body: fc.oneof(fc.string({ maxLength: 40 }), fc.constant(undefined)),
          mono: fc.oneof(fc.string({ maxLength: 40 }), fc.constant(undefined)),
        },
        { requiredKeys: [] },
      ),
      (name, colors, fonts) => {
        const css = brandCss({ name, colors, fonts });
        assert.ok(css.startsWith(":root {\n"));
        assert.ok(css.endsWith("}\n"));
        const inner = css.slice(":root {\n".length, css.length - "}\n".length);
        assert.equal(/[{}]/.test(inner), false, `braces leaked from ${JSON.stringify({ name, colors, fonts })}`);
        assert.equal(css.length - css.replaceAll("{", "").length, 1);
        assert.equal(css.length - css.replaceAll("}", "").length, 1);
        assert.equal(/<\/style/i.test(css), false, `</style leaked: ${css}`);
        assert.equal(css.includes("<"), false);
        assert.equal(css.includes(">"), false);
        for (const line of inner.split("\n").filter((l) => l.length > 0)) {
          assert.match(line, /^ {2}--brand-[a-z0-9-]+: [^;{}<>]+;$/);
        }
      },
    ),
    FUZZ,
  );
});

test("brandCss emits only strict CSS colors and unique slugs", () => {
  fc.assert(
    fc.property(
      fc.dictionary(
        fc.string({ maxLength: 16 }),
        fc.oneof(
          fc.string({ maxLength: 24 }),
          fc.constantFrom("#abc", "hsl(10, 20%, 30%)", "rgba(0, 0, 0, 0.5)"),
        ),
        { maxKeys: 6 },
      ),
      (colors) => {
        const css = brandCss({ name: "x", colors, fonts: {} });
        const slugs = [];
        for (const line of css.split("\n")) {
          const match = /^ {2}--brand-color-([a-z0-9-]+): (.+);$/.exec(line);
          if (!match) continue;
          assert.equal(isCssColor(match[2]), true, `unsafe color emitted: ${line}`);
          slugs.push(match[1]);
        }
        assert.equal(new Set(slugs).size, slugs.length, `duplicate slugs: ${slugs.join(", ")}`);
        for (const [key, value] of Object.entries(colors)) {
          if (typeof value === "string" && isCssColor(value)) {
            assert.ok(slugs.length > 0, `valid ${key}=${value} produced no declaration`);
          }
        }
      },
    ),
    FUZZ,
  );
});

test("parseBrandJson never throws and only returns a kit with valid colors", () => {
  fc.assert(
    fc.property(
      fc.oneof(
        fc.string({ maxLength: 80 }),
        fc.jsonValue({ maxDepth: 3 }).map((value) => JSON.stringify(value)),
        fc.record(
          {
            name: fc.oneof(fc.string({ maxLength: 20 }), fc.integer()),
            colors: fc.oneof(
              fc.dictionary(fc.string({ maxLength: 10 }), fc.anything({ maxDepth: 1 }), { maxKeys: 4 }),
              fc.array(fc.anything({ maxDepth: 1 }), { maxLength: 5 }),
            ),
            fonts: fc.dictionary(
              fc.constantFrom("heading", "body", "mono"),
              fc.oneof(fc.string({ maxLength: 200 }), fc.integer()),
              { maxKeys: 3 },
            ),
          },
          { requiredKeys: ["colors"] },
        ).map((value) => JSON.stringify(value)),
      ),
      (text) => {
        const result = parseBrandJson(text);
        assert.ok(Array.isArray(result.errors));
        for (const message of result.errors) assert.equal(typeof message, "string");
        if (!result.kit) return;
        const colorValues = Object.values(result.kit.colors);
        assert.ok(colorValues.length >= 1);
        for (const value of colorValues) assert.equal(isCssColor(value), true);
        assert.equal(typeof result.kit.name, "string");
        assert.ok(result.kit.name.length > 0);
        for (const font of Object.values(result.kit.fonts)) {
          assert.equal(typeof font, "string");
          assert.ok(font.length > 0 && font.length <= 120);
          assert.equal(/[{};<>]/.test(font), false);
        }
        // A kit never carries an empty-colors state.
        const css = brandCss(result.kit);
        assert.equal(/<\/style/i.test(css), false);
      },
    ),
    FUZZ,
  );
});

test("pickBrandFile returns undefined or a listed path, honoring candidate order", () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.oneof(
          fc.constantFrom(...BRAND_CANDIDATES),
          fc.constantFrom(...BRAND_CANDIDATES).map((c) => `/repo/${c}`),
          fc.constantFrom(...BRAND_CANDIDATES).map((c) => `C:\\repo\\${c.replaceAll("/", "\\")}`),
          fc.constantFrom("README.md", "src/app.ts", "mybrand.json", "brand.json.bak", ""),
        ),
        { maxLength: 8 },
      ),
      (paths) => {
        const picked = pickBrandFile(paths);
        if (picked === undefined) return;
        assert.ok(paths.includes(picked), `picked a path that was not listed: ${picked}`);
        const normalized = picked.trim().replaceAll("\\", "/").replace(/^\.\//, "");
        assert.ok(
          BRAND_CANDIDATES.some((c) => normalized === c || normalized.endsWith(`/${c}`)),
          `picked a non-candidate path: ${picked}`,
        );
      },
    ),
    FUZZ,
  );
});

test("pickBrandFile returns the highest-priority candidate when all are present", () => {
  fc.assert(
    fc.property(
      fc.shuffledSubarray([...BRAND_CANDIDATES], { minLength: 1 }),
      fc.constantFrom("", "/repo/", "C:\\repo\\"),
      (present, prefix) => {
        const paths = present.map((c) =>
          prefix.includes("\\") ? prefix + c.replaceAll("/", "\\") : prefix + c,
        );
        const expected = BRAND_CANDIDATES.find((c) => present.includes(c));
        assert.equal(pickBrandFile(paths), paths[present.indexOf(expected)]);
      },
    ),
    FUZZ,
  );
});
