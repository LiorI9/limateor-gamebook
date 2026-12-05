// @ts-check
// Google Tag Manager loads only on the live site, with every advertising signal denied,
// and the game reports a few plain events (sections, volumes, keys) with nothing about the reader.
const fs = require("fs");
const path = require("path");
const { test, expect } = require("@playwright/test");
const { fixDice, rolledGame, openWithGame, expectSection, press } = require("./helpers");

const ROOT = path.join(__dirname, "..");
const GTM = "https://www.googletagmanager.com/gtm.js?id=GTM-WRHLS962";

/** Serves the local files under a live address, and records (without sending) every call to Google. */
async function serveAs(page, origin) {
  const google = [];
  await page.route(`${origin}/**`, (route) => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\/limateor-gamebook\//, "/").replace(/^\/$/, "/index.html");
    const file = path.join(ROOT, rel === "/" ? "index.html" : rel);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({ path: file });
  });
  await page.route(/google(tagmanager|-analytics)\.com/, (route) => { google.push(route.request().url()); return route.fulfill({ status: 204, body: "" }); });
  return google;
}

/** The events the game pushed, without GTM's own entries. */
const gameEvents = (page) => page.evaluate(() => window.dataLayer.filter((e) => e && e.event && !String(e.event).startsWith("gtm.")).map((e) => ({ ...e })));

test("locally, nothing is loaded from Google", async ({ page }) => {
  const google = [];
  page.on("request", (r) => { if (/google/.test(new URL(r.url()).hostname)) google.push(r.url()); });
  await page.goto("/");
  await expect(page.locator("#g-num")).toBeVisible();
  expect(await page.locator('script[src*="googletagmanager"]').count()).toBe(0);
  expect(google).toEqual([]);
});

for (const origin of ["https://liori9.github.io", "https://www.limateor.com"]) {
  test(`on ${new URL(origin).hostname}, GTM loads with advertising denied`, async ({ page }) => {
    const google = await serveAs(page, origin);
    await page.goto(`${origin}/limateor-gamebook/`);
    await expect(page.locator("#g-num")).toBeVisible();
    await expect.poll(() => google).toContain(GTM);

    const consent = await page.evaluate(() => { const e = window.dataLayer.find((x) => x && x[0] === "consent"); return e && Array.from(e); });
    expect(consent).toEqual(["consent", "default", { analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" }]);
  });
}

test("a look-alike host does not load GTM", async ({ page }) => {
  const google = await serveAs(page, "https://limateor.com.example.org");
  await page.goto("https://limateor.com.example.org/");
  await expect(page.locator("#g-num")).toBeVisible();
  expect(google).toEqual([]);
});

test("the game reports start, sections, volumes, keys and the ending", async ({ page }) => {
  await fixDice(page, 1);
  await openWithGame(page, rolledGame(19, { keys: ["arch", "dream"], visited: [1, 9, 19, 55, 56, 57] }));
  await page.evaluate(() => { window.dataLayer.length = 0; });

  await press(page.locator("#gpage .volume"));
  await page.locator("#reader [data-close]").click();
  await press(page.locator('#gpage .choice[data-go="53"]'));
  await expectSection(page, 53);

  const events = await gameEvents(page);
  expect(events).toContainEqual({ event: "volume_read", post: await page.evaluate(() => SECTIONS[19].post), from: "game", first_read: true });
  expect(events).toContainEqual({ event: "section_view", section: 53, region: "team", first_visit: true });

  // Every event carries only numbers, regions, keys and post slugs.
  const allowed = new Set(["event", "section", "region", "first_visit", "post", "from", "first_read", "key", "stamp", "keys_total", "sections_visited", "volumes_read"]);
  for (const e of events) for (const k of Object.keys(e)) expect(allowed, `unexpected field ${k} in ${e.event}`).toContain(k);
});

/** Replaces the saved game and reloads, for a second state within one test. */
async function load(page, game) {
  await page.evaluate((g) => localStorage.setItem("lm:game", g), JSON.stringify(game));
  await page.goto("/");
  await page.evaluate(() => { window.dataLayer.length = 0; });
}

test("rolling the card starts the adventure", async ({ page }) => {
  await fixDice(page, 1);
  await page.goto("/");
  await page.locator("#go-1").click();
  await press(page.locator('#gpage .choice[data-go="9"]'));
  await press(page.locator("#roll-stats"));
  await expect(page.locator("#gpage .rollres li")).toHaveCount(3);
  expect((await gameEvents(page)).map((e) => e.event)).toContain("adventure_start");
});

test("a new key and the ending are reported", async ({ page }) => {
  await page.goto("/");
  // Section 23 holds the architect's key; a choice in the section before it leads there.
  const from = await page.evaluate(() => Number(Object.entries(SECTIONS).find(([, S]) => (S.c || []).some((c) => c.to === 23))[0]));
  await load(page, rolledGame(from));
  await press(page.locator('#gpage .choice[data-go="23"]').first());
  await expectSection(page, 23);
  expect(await gameEvents(page)).toContainEqual({ event: "key_collected", key: "arch", section: 23, keys_total: 1 });

  await load(page, rolledGame(44, { keys: ["arch", "dream", "team"] }));
  await press(page.locator('#gpage .choice[data-go="50"]'));
  await expectSection(page, 50);
  const end = (await gameEvents(page)).find((e) => e.event === "adventure_complete");
  expect(end).toMatchObject({ sections_visited: 4, volumes_read: 0 });
});
