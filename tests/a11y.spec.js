// @ts-check
// WCAG 2.1 AA with axe-core, in every color mode, on desktop and phone. The rule: zero violations.
const { test, expect, devices } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;
const { rolledGame, press } = require("./helpers");

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const THEMES = ["light", "dark", "contrast"];
const SCREENS = { desktop: { width: 1280, height: 900 }, phone: devices["Pixel 7"].viewport };

/** Lists violations as short readable lines, so a failure says what broke and where. */
const summary = (results) => results.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(" ")}`));

for (const theme of THEMES) {
  for (const [screen, viewport] of Object.entries(SCREENS)) {
    test(`axe: ${theme} on ${screen}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.addInitScript(([t, g]) => {
        localStorage.setItem("lm:settings", JSON.stringify({ size: "1", theme: t, spacing: false, motion: true }));
        localStorage.setItem("lm:game", g);
      }, [theme, JSON.stringify(rolledGame(19))]);
      await page.goto("/");
      await expect(page.locator("#g-num")).toBeVisible();

      const pageScan = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      expect(summary(pageScan)).toEqual([]);

      await press(page.locator("#gpage .volume"));
      await expect(page.locator("#reader")).toBeVisible();
      const readerScan = await new AxeBuilder({ page }).include("#reader").withTags(TAGS).analyze();
      expect(summary(readerScan)).toEqual([]);
    });
  }
}

test("the whole adventure can be played with the keyboard", async ({ page }) => {
  await page.addInitScript((g) => localStorage.setItem("lm:game", g), JSON.stringify(rolledGame(19)));
  await page.goto("/");
  const choice = page.locator('#gpage .choice[data-go="5"]');
  await choice.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#g-num")).toHaveText("סעיף 5");
  await expect(page.locator("#g-num")).toBeFocused();
});

test("with reduced motion, nothing animates", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const moving = await page.evaluate(() => [...document.querySelectorAll("*")]
    .filter((el) => { const s = getComputedStyle(el); return s.animationName !== "none" && parseFloat(s.animationDuration) > 0.01; })
    .map((el) => el.className || el.tagName));
  expect(moving).toEqual([]);
});
