import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../../client/${path}`, import.meta.url), "utf8");
const BRAND_BLUE = "#1D41A1";

describe("Story 34: branded launch", () => {
  it("ac_34_2: every manifest starts on the brand blue", () => {
    for (const name of ["manifest", "manifest-courier", "manifest-merchant"]) {
      const manifest = JSON.parse(read(`public/${name}.webmanifest`));
      assert.equal(manifest.background_color, BRAND_BLUE, name);
    }
  });

  it("ac_34_3: the page is brand blue and light before any script runs", () => {
    const html = read("index.html");
    assert.match(html, /<meta name="color-scheme" content="light"/);
    assert.match(html, /id="boot-bg">html,body\{margin:0;background:#1D41A1\}/);
  });

  it("ac_34_1: each iPhone start image exists with the size its name and query claim", () => {
    const html = read("index.html");
    const links = [...html.matchAll(/rel="apple-touch-startup-image" href="(\/splash\/splash-(\d+)x(\d+)\.png)" media="\(device-width: (\d+)px\) and \(device-height: (\d+)px\) and \(-webkit-device-pixel-ratio: (\d)\)/g)];
    assert.ok(links.length >= 11, `only ${links.length} start images are linked`);
    for (const [, href, w, h, dw, dh, ratio] of links) {
      assert.equal(Number(dw) * Number(ratio), Number(w), href);
      assert.equal(Number(dh) * Number(ratio), Number(h), href);
      const file = new URL(`../../client/public${href}`, import.meta.url);
      assert.ok(existsSync(file), `${href} is missing`);
      const png = readFileSync(file);
      assert.equal(png.readUInt32BE(16), Number(w), href);
      assert.equal(png.readUInt32BE(20), Number(h), href);
    }
  });

  it("ac_34_4: the worker serves the logo and build files from the phone, never the API", () => {
    const sw = read("public/sw.js");
    assert.match(sw, /const HASHED = \/\^\\\/assets\\\/\//);
    assert.match(sw, /batka-logo/);
    assert.ok(!/api\//.test(sw.replace(/\/\/.*$/gm, "")), "the worker must not mention the API");
  });
});
