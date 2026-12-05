// @ts-check
// The adventure fills exactly one screen under the menu, and nothing scrolls inside it:
// a section longer than the page turns into pages, like a book.
const { test, expect, devices } = require("@playwright/test");
const { rolledGame, openWithGame, expectSection } = require("./helpers");

const SCREENS = { desktop: { width: 1440, height: 900 }, laptop: { width: 1280, height: 720 }, phone: devices["Pixel 7"].viewport };

/** Brings the adventure into place, the way the menu link does. */
const toGame = (page) => page.evaluate(() => document.getElementById("game").scrollIntoView({ block: "start", behavior: "instant" }));

/** Reads where the book stands: page count, current page, and whether anything scrolls. */
const bookState = (page) => page.evaluate(() => {
  const L = document.getElementById("leaves"), g = document.getElementById("gpage"), sh = document.getElementById("sheet");
  const box = (el) => el.getBoundingClientRect();
  return {
    label: document.getElementById("pg-n").textContent,
    pagerShown: getComputedStyle(document.getElementById("pager")).display !== "none",
    gameTop: box(document.getElementById("game")).top, navBottom: box(document.querySelector(".booknav")).bottom,
    gameBottom: box(document.getElementById("game")).bottom, sheetBottom: box(sh).bottom, viewport: innerHeight,
    overflow: [g, sh, L].map((el) => getComputedStyle(el).overflowY),
    sheetScrolls: sh.scrollHeight > sh.clientHeight + 1,
  };
});

for (const [name, viewport] of Object.entries(SCREENS)) {
  test(`the adventure fits one screen on ${name}, with nothing scrolling inside`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openWithGame(page, rolledGame(19));
    await toGame(page);
    const m = await bookState(page);

    expect(Math.abs(m.gameTop - m.navBottom)).toBeLessThanOrEqual(1);
    expect(m.gameBottom).toBeLessThanOrEqual(m.viewport + 1);
    expect(m.sheetBottom).toBeLessThanOrEqual(m.viewport + 1);
    expect(m.overflow).not.toContain("auto");
    expect(m.overflow).not.toContain("scroll");
    expect(m.sheetScrolls).toBe(false);
  });

  test(`no section is cut between pages or cropped on ${name}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(viewport);
    await page.goto("/");
    const sections = await page.evaluate(() => Object.keys(SECTIONS).map(Number));
    const problems = [];
    for (const n of sections) {
      await page.evaluate((g) => localStorage.setItem("lm:game", g), JSON.stringify(rolledGame(n)));
      await page.goto("/");
      await page.evaluate(() => document.fonts.ready);
      const found = await page.evaluate(() => {
        const L = document.getElementById("leaves"), lr = L.getBoundingClientRect(), out = [];
        for (const el of L.querySelectorAll(".choice, .volume, .test, .obj, .g-head, .jar"))
          if (el.getClientRects().length > 1) out.push(`split ${el.className.split(" ")[0]}`);
        for (const el of L.querySelectorAll("svg, .choice, .volume, .obj, p, .test")) {
          const r = el.getBoundingClientRect();
          if (r.height && (r.bottom > lr.bottom + 2 || r.top < lr.top - 2)) out.push(`cropped ${el.tagName.toLowerCase()}`);
        }
        return [...new Set(out)];
      });
      if (found.length) problems.push(`${n}: ${found.join(", ")}`);
    }
    expect(problems).toEqual([]);
  });
}

test("a long section turns page by page, and the window never scrolls", async ({ page }) => {
  await page.setViewportSize(SCREENS.laptop);
  await openWithGame(page, rolledGame(27));
  await toGame(page);
  const windowY = await page.evaluate(() => scrollY);

  let m = await bookState(page);
  expect(m.pagerShown).toBe(true);
  const total = Number(m.label.match(/מתוך (\d+)/)?.[1]);
  expect(total).toBeGreaterThan(1);
  await expect(page.locator("#pg-n")).toHaveText(`דף 1 מתוך ${total}`);
  await expect(page.locator("#pg-prev")).toHaveAttribute("aria-disabled", "true");

  for (let i = 2; i <= total; i++) {
    await page.locator("#pg-next").click();
    await expect(page.locator("#pg-n")).toHaveText(`דף ${i} מתוך ${total}`);
  }
  await expect(page.locator("#pg-next")).toHaveAttribute("aria-disabled", "true");
  await expect(page.locator('#gpage .choice[data-go="19"]')).toBeInViewport();
  await page.locator("#pg-prev").click();
  await expect(page.locator("#pg-n")).toHaveText(`דף ${total - 1} מתוך ${total}`);
  expect(await page.evaluate(() => scrollY)).toBe(windowY);
});

test("a short section has a single page and no pager", async ({ page }) => {
  await page.setViewportSize(SCREENS.desktop);
  await openWithGame(page, rolledGame(13));
  await toGame(page);
  expect((await bookState(page)).pagerShown).toBe(false);
});

test("tabbing to a choice on another page turns to that page", async ({ page }) => {
  await page.setViewportSize(SCREENS.laptop);
  await openWithGame(page, rolledGame(27));
  await toGame(page);
  const last = page.locator("#gpage .choices .choice").last();
  const target = Number(await last.getAttribute("data-go"));
  await last.focus();
  await expect(last).toBeInViewport();
  await expect(page.locator("#pg-n")).not.toHaveText(/^דף 1 /);
  await page.keyboard.press("Enter");
  await expectSection(page, target);
});

test("a new section opens on its first page", async ({ page }) => {
  await page.setViewportSize(SCREENS.laptop);
  await openWithGame(page, rolledGame(27));
  await toGame(page);
  const back = page.locator('#gpage .choice[data-go="19"]');
  await back.focus();
  await page.keyboard.press("Enter");
  await expectSection(page, 19);
  await expect(page.locator("#pg-n")).toHaveText(/^דף 1 מתוך/);
  await expect(page.locator("#g-num")).toBeInViewport();
});

test("on a phone the card is a bar that opens over the page", async ({ page }) => {
  await page.setViewportSize(SCREENS.phone);
  await openWithGame(page, rolledGame(19));
  await toGame(page);
  await expect(page.locator("#sheet-mini")).toBeVisible();
  await expect(page.locator("#sheet-body")).toBeHidden();
  await page.locator("#sheet-d summary").click();
  await expect(page.locator("#sheet-body")).toBeVisible();
  // It lies over the page, so it has to be solid: the page's text must not show through.
  expect(await page.locator("#sheet-body").evaluate((el) => getComputedStyle(el).backgroundColor)).not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
  const m = await bookState(page);
  expect(m.gameBottom).toBeLessThanOrEqual(m.viewport + 1);
  await page.locator("#sheet-d summary").click();
  await expect(page.locator("#sheet-body")).toBeHidden();
});

test("on a very short screen the adventure falls back to the normal page flow", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 520 });
  await openWithGame(page, rolledGame(27));
  expect((await bookState(page)).pagerShown).toBe(false);
  expect(await page.locator("#leaves").evaluate((L) => getComputedStyle(L).columnCount)).toBe("auto");
});
