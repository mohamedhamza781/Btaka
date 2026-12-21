import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

describe("Story 38: dashboards fit every screen", () => {
  const theme = read("client/src/theme/dashboardTheme.ts");
  const shell = read("client/src/components/DashboardShell.tsx");

  it("ac_38_2: buttons have one height per size and never shrink", () => {
    assert.match(theme, /minHeight: 40/);
    assert.match(theme, /sizeSmall:[\s\S]*minHeight: 36/);
    assert.match(theme, /flexShrink: 0/);
    assert.match(theme, /whiteSpace: "nowrap"/);
  });

  it("ac_38_3: rows wrap and tables scroll inside their own frame", () => {
    assert.match(theme, /flexWrap: "wrap"/);
    assert.match(theme, /overflowX: "auto"/);
  });

  it("ac_38_5: dialogs fit a small phone", () => {
    assert.match(theme, /width: "calc\(100% - 24px\)"/);
  });

  it("ac_38_4/38_6: the shell uses the theme, and the shared theme is untouched", () => {
    assert.match(shell, /ThemeProvider theme=\{dashboardTheme\}/);
    assert.match(shell, /display: \{ xs: "none", sm: "block" \}/);
    assert.equal(read("client/src/App.tsx").includes("dashboardTheme"), false);
  });

  it("keeps the sidebar fixed at 100dvh with internal list scrolling and visible footer", () => {
    const tokens = read("client/src/styles/tokens.css");
    assert.match(shell, /height: "100vh"/);
    assert.match(shell, /"@supports \(height: 100dvh\)"/);
    assert.match(shell, /height: "100dvh"/);
    assert.match(shell, /overflowY: "auto"/);
    assert.match(shell, /overscrollBehavior: "contain"/);
    assert.match(shell, /flexShrink: 0/);
    assert.match(tokens, /min-height: 100dvh/);
    assert.match(tokens, /height: 100dvh/);
    assert.match(tokens, /overscroll-behavior: contain/);
  });
});
