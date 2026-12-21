// Brand preview tab: reads the workspace's brand token file (brand.json,
// brand/brand.json, brand/tokens.json, .opencode/brand.json, design/...), shows
// the palette with WCAG contrast checks, typography specimens and copy-ready CSS
// variables. Falls back to a sample kit so the preview is useful before a brand
// file exists; "Create brand.json" writes that template on request.
import { For, Show, createMemo, createSignal, onMount } from "solid-js";
import type { System, Ui } from "@opencode/plugin/gui";
import {
  BRAND_CANDIDATES,
  brandCss,
  contrastGrade,
  contrastRatio,
  parseBrandJson,
  parseHexColor,
  sampleBrandKit,
  type BrandKit,
} from "./brand";
import type { FsClient } from "./contract";
import { relativeTo } from "./paths";
import { explain } from "./status";

function contrastLabel(value: string, background: string) {
  const ratio = contrastRatio(value, background);
  if (ratio === null) return "—";
  return `${ratio.toFixed(2)} · ${contrastGrade(ratio)}`;
}

function templateJson() {
  return `${JSON.stringify(
    {
      name: "Luminary",
      tagline: "Creative intelligence, grounded in Lusaka.",
      colors: {
        ink: "#141413",
        cream: "#f4efe4",
        amber: "#d9a441",
        teal: "#1f6f6a",
      },
      fonts: {
        heading: "Georgia, serif",
        body: "system-ui, sans-serif",
        mono: "ui-monospace, monospace",
      },
    },
    null,
    2,
  )}\n`;
}

export function BrandPane(props: {
  ui: Ui;
  fs: FsClient;
  system: System;
  root: string;
}) {
  const [kit, setKit] = createSignal<BrandKit>(sampleBrandKit());
  const [brandPath, setBrandPath] = createSignal("");
  const [errors, setErrors] = createSignal<string[]>([]);
  const [usingSample, setUsingSample] = createSignal(true);
  const [busy, setBusy] = createSignal(false);
  const [status, setStatus] = createSignal("");

  async function load() {
    setBusy(true);
    try {
      const found = await props.fs.findFile({
        root: props.root,
        candidates: [...BRAND_CANDIDATES],
      });
      if (!found) {
        setBrandPath("");
        setKit(sampleBrandKit());
        setErrors([]);
        setUsingSample(true);
        setStatus("No brand.json found — showing the sample kit.");
        return;
      }
      const read = await props.fs.read({ path: found, base: props.root });
      const parsed = parseBrandJson(read.text);
      setBrandPath(found);
      setErrors(parsed.errors);
      if (parsed.kit) {
        setKit(parsed.kit);
        setUsingSample(false);
        setStatus(`Loaded ${relativeTo(props.root, found)}.`);
      } else {
        setKit(sampleBrandKit());
        setUsingSample(true);
        setStatus("Brand file could not be parsed — showing the sample kit.");
      }
    } catch (error) {
      setErrors([explain(error)]);
      setStatus("Could not read the brand file.");
    } finally {
      setBusy(false);
    }
  }

  async function copyCss() {
    try {
      await props.system.copy(brandCss(kit()));
      setStatus("Copied brand CSS variables.");
    } catch {
      setStatus("Could not copy CSS: the clipboard is blocked.");
    }
  }

  async function createTemplate() {
    try {
      if (await props.fs.exists({ path: "brand.json", base: props.root })) {
        setStatus("brand.json already exists.");
        return;
      }
      await props.fs.forceWrite({
        path: "brand.json",
        base: props.root,
        text: templateJson(),
      });
      await load();
      setStatus("Created brand.json — edit it to change this preview.");
    } catch (error) {
      setStatus(`Could not create brand.json: ${explain(error)}`);
    }
  }

  const colors = createMemo(() => Object.entries(kit().colors));
  const fonts = () => kit().fonts;
  const background = "#ffffff";

  onMount(() => void load());

  return (
    <div
      style={{
        display: "flex",
        "flex-direction": "column",
        height: "100%",
        "min-height": "0",
        "box-sizing": "border-box",
      }}
    >
      <div
        style={{
          display: "flex",
          gap: "6px",
          "align-items": "center",
          padding: "6px 10px",
          "border-bottom":
            "1px solid color-mix(in srgb, currentColor 12%, transparent)",
          "flex-wrap": "wrap",
        }}
      >
        <span
          style={{
            flex: "1",
            "min-width": "120px",
            "font-size": "12px",
            "font-weight": "600",
            overflow: "hidden",
            "text-overflow": "ellipsis",
            "white-space": "nowrap",
          }}
        >
          {kit().name}
          <Show when={usingSample()}>
            <span style={{ opacity: "0.45", "font-weight": "400" }}> · sample</span>
          </Show>
        </span>
        <props.ui.Button size="small" variant="ghost" onClick={() => void copyCss()}>
          Copy CSS
        </props.ui.Button>
        <Show when={!brandPath()}>
          <props.ui.Button
            size="small"
            variant="ghost"
            onClick={() => void createTemplate()}
          >
            Create brand.json
          </props.ui.Button>
        </Show>
        <props.ui.IconButton
          icon="outline-rotate-clockwise"
          label="Reload brand tokens"
          size="small"
          busy={busy()}
          onClick={() => void load()}
        />
      </div>

      <div
        style={{
          flex: "1",
          "min-height": "0",
          "overflow-y": "auto",
          padding: "12px 14px",
          display: "flex",
          "flex-direction": "column",
          gap: "16px",
        }}
      >
        <Show when={errors().length > 0}>
          <div
            role="alert"
            style={{
              padding: "7px 9px",
              "border-radius": "7px",
              background: "color-mix(in srgb, var(--color-warning, #d19a3f) 14%, transparent)",
              "font-size": "11.5px",
            }}
          >
            {errors().join(" · ")}
          </div>
        </Show>

        <section
          style={{
            padding: "18px",
            "border-radius": "12px",
            background: kit().colors.cream ?? kit().colors.ink ?? "#f4efe4",
            color: kit().colors.ink ?? kit().colors.cream ?? "#141413",
            border: "1px solid color-mix(in srgb, currentColor 12%, transparent)",
          }}
        >
          <div
            style={{
              "font-family": fonts().heading,
              "font-size": "28px",
              "line-height": "1.15",
              "font-weight": "600",
              "letter-spacing": "-0.01em",
            }}
          >
            {kit().name}
          </div>
          <Show when={kit().tagline}>
            <div
              style={{
                "font-family": fonts().body,
                "font-size": "13px",
                "margin-top": "6px",
                opacity: "0.8",
              }}
            >
              {kit().tagline}
            </div>
          </Show>
          <Show when={kit().logo}>
            <div
              style={{
                "margin-top": "12px",
                display: "inline-flex",
                padding: "5px 9px",
                "border-radius": "999px",
                border: "1px solid currentColor",
                "font-family": fonts().mono,
                "font-size": "11px",
                opacity: "0.75",
              }}
            >
              logo · {kit().logo}
            </div>
          </Show>
        </section>

        <section>
          <div
            style={{
              "font-size": "11px",
              "text-transform": "uppercase",
              "letter-spacing": "0.07em",
              opacity: "0.5",
              "margin-bottom": "8px",
            }}
          >
            Palette · {colors().length} tokens
          </div>
          <div
            style={{
              display: "grid",
              "grid-template-columns": "repeat(auto-fill, minmax(170px, 1fr))",
              gap: "8px",
            }}
          >
            <For each={colors()}>
              {([name, value]) => (
                <div
                  style={{
                    border:
                      "1px solid color-mix(in srgb, currentColor 12%, transparent)",
                    "border-radius": "9px",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      height: "54px",
                      background: value,
                      "border-bottom":
                        "1px solid color-mix(in srgb, currentColor 10%, transparent)",
                    }}
                  />
                  <div style={{ padding: "7px 9px", "font-size": "11.5px" }}>
                    <div style={{ "font-weight": "600" }}>{name}</div>
                    <div
                      style={{
                        "font-family": "var(--font-mono, ui-monospace, monospace)",
                        opacity: "0.65",
                        "font-size": "10.5px",
                      }}
                    >
                      {value}
                    </div>
                    <Show when={parseHexColor(value) !== null}>
                      <div style={{ "margin-top": "5px", opacity: "0.6", "font-size": "10.5px" }}>
                        white {contrastLabel(value, background)}
                      </div>
                      <div style={{ opacity: "0.6", "font-size": "10.5px" }}>
                        black {contrastLabel(value, "#000000")}
                      </div>
                    </Show>
                  </div>
                </div>
              )}
            </For>
          </div>
        </section>

        <section>
          <div
            style={{
              "font-size": "11px",
              "text-transform": "uppercase",
              "letter-spacing": "0.07em",
              opacity: "0.5",
              "margin-bottom": "8px",
            }}
          >
            Type specimen
          </div>
          <div
            style={{
              border: "1px solid color-mix(in srgb, currentColor 12%, transparent)",
              "border-radius": "9px",
              padding: "12px 14px",
              display: "flex",
              "flex-direction": "column",
              gap: "8px",
            }}
          >
            <div style={{ "font-family": fonts().heading, "font-size": "22px", "font-weight": "600" }}>
              Heading · {kit().name}
            </div>
            <div style={{ "font-family": fonts().body, "font-size": "12.5px", opacity: "0.8" }}>
              Body · The quick brown fox tells better stories from Lusaka to the world.
            </div>
            <div style={{ "font-family": fonts().mono, "font-size": "11.5px", opacity: "0.7" }}>
              mono · const brand = "grounded, modern, African";
            </div>
            <div style={{ "font-size": "10.5px", opacity: "0.45" }}>
              heading: {fonts().heading || "system default"} · body:{" "}
              {fonts().body || "system default"} · mono:{" "}
              {fonts().mono || "system default"}
            </div>
          </div>
        </section>

        <section>
          <div
            style={{
              "font-size": "11px",
              "text-transform": "uppercase",
              "letter-spacing": "0.07em",
              opacity: "0.5",
              "margin-bottom": "8px",
            }}
          >
            CSS variables
          </div>
          <pre
            style={{
              margin: "0",
              padding: "10px 12px",
              "border-radius": "9px",
              background: "color-mix(in srgb, currentColor 5%, transparent)",
              "font-family": "var(--font-mono, ui-monospace, monospace)",
              "font-size": "11px",
              "line-height": "1.55",
              "white-space": "pre-wrap",
              "overflow-wrap": "anywhere",
            }}
          >
            {brandCss(kit()).trim()}
          </pre>
        </section>
      </div>

      <Show when={status()}>
        <div
          style={{
            padding: "4px 10px",
            "font-size": "11.5px",
            opacity: "0.6",
            "border-top":
              "1px solid color-mix(in srgb, currentColor 10%, transparent)",
          }}
        >
          {status()}
        </div>
      </Show>
    </div>
  );
}
