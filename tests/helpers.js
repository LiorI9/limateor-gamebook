// Shared helpers for the gamebook tests.
// The page keeps its data (SECTIONS, POSTS, KEYS...) as top-level consts, so page.evaluate can read them,
// and it saves progress in localStorage under "lm:game".

const { expect } = require("@playwright/test");

const GAME_KEY = "lm:game";

/** A rolled adventure card, as the engine stores it after section 9. */
const rolledGame = (sec, extra = {}) => ({
  sec, init: { s: 9, h: 9, a: 9 }, cur: { s: 9, h: 9, a: 9 }, roll: [3, 3, 3],
  keys: [], items: [], visited: [1, 9, sec], read: [], hist: [], used: [], ...extra,
});

/**
 * Makes every die land on the given face (1 means every check passes).
 * Must run before the page loads.
 * @param {import('@playwright/test').Page} page
 */
async function fixDice(page, face = 1) {
  await page.addInitScript((f) => { Math.random = () => (f - 1) / 6; }, face);
}

/** Opens the page with a saved game already in localStorage. */
async function openWithGame(page, game) {
  await page.addInitScript(([k, v]) => {
    if (!sessionStorage.getItem("seeded")) { localStorage.setItem(k, v); sessionStorage.setItem("seeded", "1"); }
  }, [GAME_KEY, JSON.stringify(game)]);
  await page.goto("/");
}

/** Reads the saved game straight from localStorage. */
async function readGame(page) {
  return page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), GAME_KEY);
}

/** Collects uncaught page errors and console errors, for a final assertion. */
function trackErrors(page) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  return errors;
}

/** Records every request that leaves localhost. */
function trackExternal(page) {
  const external = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (!["localhost", "127.0.0.1"].includes(u.hostname) && !["data:", "blob:", "about:"].includes(u.protocol)) external.push(r.url());
  });
  return external;
}

/**
 * Clicks something in the game the way a reader reaches it: focus first, which turns the book
 * to the page that holds it, then click. (A bare click scrolls the page sideways under the pointer.)
 * @param {import('@playwright/test').Locator} locator
 */
async function press(locator) {
  await locator.focus();
  await locator.click();
}

/** Waits until the game page shows section n. */
async function expectSection(page, n) {
  await expect(page.locator("#g-num")).toHaveText(`סעיף ${n}`);
}

module.exports = { GAME_KEY, rolledGame, fixDice, openWithGame, readGame, trackErrors, trackExternal, expectSection, press };
