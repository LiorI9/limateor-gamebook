// @ts-check
// The volume window behaves differently inside the game (the section's choices)
// and in the full library at the bottom of the page (previous / next).
const { test, expect } = require("@playwright/test");
const { rolledGame, openWithGame, expectSection, press } = require("./helpers");

test.describe("reader inside the game", () => {
  test("shows the section's choices instead of previous / next, and a choice moves the game", async ({ page }) => {
    await openWithGame(page, rolledGame(19));
    await press(page.locator("#gpage .volume"));

    await expect(page.locator("#reader")).toBeVisible();
    await expect(page.locator("#r-game")).toBeVisible();
    await expect(page.locator("#r-game .rg-h")).toHaveText("המשך ההרפתקה");
    await expect(page.locator("#r-free")).toBeHidden();
    await expect(page.locator("#r-back")).toHaveText("חזרה לסעיף 19");

    const inGame = await page.locator("#gpage .choices .choice").count();
    await expect(page.locator("#r-game .choice")).toHaveCount(inGame);
    await expect(page.locator('#r-game .choice[data-rgo="44"]')).toBeDisabled();

    await page.locator('#r-game .choice[data-rgo="5"]').click();
    await expect(page.locator("#reader")).toBeHidden();
    await expectSection(page, 5);
  });

  test("in a section with a check, the reader sends you back to roll", async ({ page }) => {
    await page.goto("/");
    const sec = await page.evaluate(() => Number(Object.entries(SECTIONS).find(([, S]) => S.test && S.post)[0]));
    await openWithGame(page, rolledGame(sec));
    await press(page.locator("#gpage .volume"));
    await expect(page.locator("#r-game")).toContainText("כדי להמשיך צריך לגלגל קוביות");
    await page.locator("#r-game [data-back]").click();
    await expect(page.locator("#reader")).toBeHidden();
    await expect(page.locator("#roll")).toBeVisible();
  });
});

test.describe("reader in the full library", () => {
  test("has previous / next and no game choices", async ({ page }) => {
    await page.goto("/");
    await page.locator("#view [data-open]").first().click();

    await expect(page.locator("#reader")).toBeVisible();
    await expect(page.locator("#r-free")).toBeVisible();
    await expect(page.locator("#r-game")).toBeHidden();
    await expect(page.locator("#r-pos")).toContainText("מתוך 42");

    const first = await page.locator("#r-title").textContent();
    await page.locator("#r-next").click();
    await expect(page.locator("#r-title")).not.toHaveText(first || "");
    await page.locator("#r-prev").click();
    await expect(page.locator("#r-title")).toHaveText(first || "");
  });

  test("the three layers grow: sentence, paragraph, depth", async ({ page }) => {
    await page.goto("/");
    await page.locator("#view [data-open]").first().click();
    const layer = page.locator("#r-layer");
    const len = async () => ((await layer.textContent()) || "").length;

    await page.locator('#r-step [data-d="1"]').click();
    await expect(page.locator('#r-step [data-d="1"]')).toHaveAttribute("aria-pressed", "true");
    const one = await len();
    await page.locator('#r-step [data-d="2"]').click();
    const two = await len();
    await page.locator('#r-step [data-d="3"]').click();
    const three = await len();
    expect(one).toBeGreaterThan(0);
    expect(two).toBeGreaterThan(one);
    expect(three).toBeGreaterThan(two);
  });

  test("a #post-<slug> link opens that post, and closing clears the address", async ({ page }) => {
    await page.goto("/");
    const slug = await page.evaluate(() => POSTS[5].s);
    await page.goto("about:blank"); // a fresh load: the page reads the address once, when it opens
    await page.goto(`/#post-${slug}`);
    await expect(page.locator("#reader")).toBeVisible();
    await expect(page.locator("#r-go")).toHaveAttribute("href", `https://www.limateor.com/${slug}/`);
    await expect(page.locator("#r-go")).toHaveAttribute("target", "_blank");

    await page.keyboard.press("Escape");
    await expect(page.locator("#reader")).toBeHidden();
    await expect.poll(() => new URL(page.url()).hash).toBe("");
  });

  test("search narrows the list", async ({ page }) => {
    await page.goto("/");
    const all = await page.locator("#view [data-open]").count();
    await page.locator("#q").fill("שקשוקה");
    await expect.poll(() => page.locator("#view [data-open]").count()).toBeLessThan(all);
    await expect(page.locator("#count")).not.toBeEmpty();
  });
});
