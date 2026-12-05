// @ts-check
// The adventure fills exactly one screen under the menu. The page never scrolls there:
// only the section page and the adventure card scroll, each inside itself.
const { test, expect, devices } = require("@playwright/test");
const { rolledGame, openWithGame, expectSection } = require("./helpers");

const SCREENS = { desktop: { width: 1440, height: 900 }, laptop: { width: 1280, height: 720 }, phone: devices["Pixel 7"].viewport };

/** Scrolls the adventure into place, the way the menu link does, and measures it. */
const measure = (page) => page.evaluate(() => {
  document.getElementById("game").scrollIntoView({ block: "start", behavior: "instant" });
  const box = (s) => document.querySelector(s).getBoundingClientRect();
  const g = document.getElementById("gpage");
  return {
    viewport: innerHeight, navBottom: box(".booknav").bottom,
    gameTop: box("#game").top, gameBottom: box("#game").bottom,
    sheetBottom: box("#sheet").bottom,
    pageScrolls: g.scrollHeight > g.clientHeight, pageOverflow: getComputedStyle(g).overflowY,
  };
});

for (const [name, viewport] of Object.entries(SCREENS)) {
  test(`the adventure fits one screen on ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openWithGame(page, rolledGame(19));
    const m = await measure(page);

    expect(Math.abs(m.gameTop - m.navBottom)).toBeLessThanOrEqual(1); // starts right under the menu
    expect(m.gameBottom).toBeLessThanOrEqual(m.viewport + 1);          // and ends on screen
    expect(m.sheetBottom).toBeLessThanOrEqual(m.viewport + 1);
    expect(m.pageOverflow).toBe("auto");
  });
}

test("the last choice is reached by scrolling the section page, not the window", async ({ page }) => {
  await page.setViewportSize(SCREENS.laptop);
  await openWithGame(page, rolledGame(19));
  const m = await measure(page);
  expect(m.pageScrolls).toBe(true);

  const windowY = await page.evaluate(() => scrollY);
  const last = page.locator("#gpage .choices .choice").last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  expect(await page.evaluate(() => scrollY)).toBe(windowY);
  expect(await page.locator("#gpage").evaluate((g) => g.scrollTop)).toBeGreaterThan(0);
});

test("a new section opens at its top, even after scrolling down the previous one", async ({ page }) => {
  await page.setViewportSize(SCREENS.laptop);
  await openWithGame(page, rolledGame(19));
  await measure(page);
  const choice = page.locator('#gpage .choice[data-go="27"]');
  await choice.scrollIntoViewIfNeeded();
  await choice.click();
  await expectSection(page, 27);
  expect(await page.locator("#gpage").evaluate((g) => g.scrollTop)).toBe(0);
  await expect(page.locator("#g-num")).toBeInViewport();
});

test("on a very short screen the adventure falls back to the normal page flow", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 420 });
  await openWithGame(page, rolledGame(19));
  expect(await page.locator("#gpage").evaluate((g) => getComputedStyle(g).overflowY)).toBe("visible");
});
