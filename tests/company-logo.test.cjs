const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const { JSDOM } = require("jsdom");
const React = require("react");
const { createBusinessPageLoader } = require("./helpers/business-page-loader.cjs");

test("company logo softens only the image rim, preserving arena and fallback backgrounds", async () => {
  const loader = createBusinessPageLoader({
    "@/lib/company-logos": { companyLogoSrc: key => key && "/example.webp" },
  });
  const Logo = loader.load("components/CompanyLogo.tsx").default;
  const { html: image } = await loader.renderElement(React.createElement(Logo, { logoKey: "test", size: 32 }));
  const { html: fallback } = await loader.renderElement(React.createElement(Logo));
  const css = readFileSync(join(__dirname, "../components/company-logo.module.css"), "utf8");
  const { window } = new JSDOM(`<style>${css}</style>${image}<section data-arena-scene="today">${image}</section>${fallback}`);
  const [ranking, arena, missing] = window.document.querySelectorAll("[data-logo-state]");
  assert.match(window.getComputedStyle(ranking).background, /radial-gradient\(closest-side, .*88%, transparent 91%\)/);
  assert.equal(ranking.querySelector("img").width, 32);
  assert.equal(window.getComputedStyle(arena).background, "var(--logo-disc)");
  assert.equal(window.getComputedStyle(missing).background, "var(--muted)");
  assert.ok(missing.querySelector("svg"));
  window.close();
});
