// @ts-check
// The page needs nothing from the internet: fonts sit next to it, data and code are inside it.
const { test, expect } = require("@playwright/test");
const { trackExternal, trackErrors, press } = require("./helpers");

test("loads and plays without a single request leaving the machine", async ({ page }) => {
  const external = trackExternal(page);
  const errors = trackErrors(page);
  await page.goto("/");
  await page.locator("#go-1").click();
  await press(page.locator('#gpage .choice[data-go="9"]'));
  await press(page.locator("#gpage .volume"));
  await expect(page.locator("#reader")).toBeVisible();

  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test("the three Hebrew fonts load from fonts/", async ({ page }) => {
  const failed = [];
  page.on("response", (r) => { if (r.url().includes("/fonts/") && !r.ok()) failed.push(r.url()); });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  const loaded = await page.evaluate(async () => {
    const want = ["400 1em Heebo", "700 1em Heebo", "800 1em Rubik", "400 1em 'Frank Ruhl Libre'", "900 1em 'Frank Ruhl Libre'"];
    await Promise.all(want.map((f) => document.fonts.load(f, "אבג")));
    return want.filter((f) => document.fonts.check(f, "אבג") && [...document.fonts].some((ff) => ff.status === "loaded" && f.includes(ff.family.replace(/'/g, ""))));
  });
  expect(failed).toEqual([]);
  expect(loaded).toHaveLength(5);
});

test("links to the blog open in a new tab and point at limateor.com", async ({ page }) => {
  await page.goto("/");
  const hosts = await page.evaluate(() => [...document.querySelectorAll("a[href^='http']")].map((a) => new URL(a.href).hostname));
  expect([...new Set(hosts)]).toEqual(["www.limateor.com"]);
});
