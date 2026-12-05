// @ts-check
// Plays the whole adventure through the UI: rolls the card, collects three keys, opens the gate, reaches 50.
const { test, expect } = require("@playwright/test");
const { fixDice, rolledGame, openWithGame, readGame, trackErrors, expectSection, press } = require("./helpers");

/**
 * Shortest path from one section to another through choices the player can take right now.
 * Runs in the page, so it reads the real SECTIONS and the saved game.
 */
const planPath = (page, to) => page.evaluate((target) => {
  const G = JSON.parse(localStorage.getItem("lm:game"));
  const keysAll = Object.keys(KEYS).every((k) => G.keys.includes(k));
  const team3 = [55, 56, 57, 58, 59].filter((x) => G.visited.includes(x)).length >= 3;
  const open = (c) => !(c.need === "keysAll" && !keysAll) && !(c.need === "team3" && !team3);
  const next = (n) => {
    const S = SECTIONS[n];
    if (S.test) return [S.test.pass]; // dice are fixed to pass
    return (S.c || []).filter(open).map((c) => c.to);
  };
  const prev = { [G.sec]: null };
  const queue = [G.sec];
  while (queue.length) {
    const n = queue.shift();
    if (n === target) break;
    for (const t of next(n)) if (!(t in prev) && t !== 13) { prev[t] = n; queue.push(t); }
  }
  if (!(target in prev)) return null;
  const path = [];
  for (let n = target; n !== G.sec; n = prev[n]) path.unshift(n);
  return path;
}, to);

/** Walks to a section by clicking choices (and rolling where a section asks for a check). */
async function walkTo(page, target) {
  const path = await planPath(page, target);
  expect(path, `a path to section ${target}`).not.toBeNull();
  for (const n of /** @type {number[]} */ (path)) {
    if (await page.locator("#gpage #roll").count()) await press(page.locator("#gpage #roll"));
    await press(page.locator(`#gpage .choice[data-go="${n}"]`).first());
    await expectSection(page, n);
  }
}

test("a full adventure, from section 1 to the moon at 50", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = trackErrors(page);
  await fixDice(page, 1);
  await page.goto("/");

  await page.locator("#go-1").click();
  await expectSection(page, 1);
  await press(page.locator('#gpage .choice[data-go="9"]'));
  await expectSection(page, 9);

  // Can't leave the card section before rolling.
  await expect(page.locator('#gpage .choice[data-go="19"]')).toBeDisabled();
  await press(page.locator("#roll-stats"));
  await expect(page.locator("#gpage .rollres li")).toHaveCount(3);
  expect((await readGame(page)).init).toEqual({ s: 7, h: 7, a: 7 });
  await press(page.locator('#gpage .choice[data-go="19"]'));
  await expectSection(page, 19);

  // The gate is locked until all three keys are collected.
  const gate = page.locator('#gpage .choice[data-go="44"]');
  await expect(gate).toBeDisabled();
  await expect(gate).toContainText("חסרים 3 מפתחות");

  const keySections = await page.evaluate(() => Object.fromEntries(Object.entries(SECTIONS).filter(([, S]) => S.key).map(([n, S]) => [S.key, Number(n)])));
  await walkTo(page, keySections.arch);
  await walkTo(page, keySections.dream);
  for (const corner of [55, 56, 57]) await walkTo(page, corner);
  await walkTo(page, keySections.team);
  expect((await readGame(page)).keys.sort()).toEqual(["arch", "dream", "team"]);
  await expect(page.locator("#sheet-mini")).toContainText("מפתחות 3/3");

  await walkTo(page, 19);
  await expect(gate).toBeEnabled();
  await walkTo(page, 50);
  await expect(page.locator("#gpage .end-box")).toBeVisible();
  await expect(page.locator("#gpage .end-q")).toHaveText('"מה שלא פשוט, פשוט לא יקרה"');

  expect(errors).toEqual([]);
});

test.describe("rules of the game", () => {
  test("a failed check offers the yellow shirt reroll, once", async ({ page }) => {
    await fixDice(page, 6); // 12 always fails
    const testSec = await (async () => {
      await page.goto("/");
      return page.evaluate(() => Number(Object.entries(SECTIONS).find(([, S]) => S.test)[0]));
    })();
    await openWithGame(page, rolledGame(testSec, { items: ["חולצה צהובה מספר 9"] }));
    await press(page.locator("#roll"));
    await expect(page.locator("#t-r")).toContainText("לא הפעם.");
    await press(page.locator("#reroll"));
    await expect(page.locator("#t-r")).toContainText("לא הפעם.");
    await expect(page.locator("#reroll")).toHaveCount(0);
  });

  test("when persistence runs out, the only way is section 13", async ({ page }) => {
    await openWithGame(page, rolledGame(5, { cur: { s: 9, h: 0, a: 9 } }));
    await expect(page.locator("#gpage .choice")).toHaveCount(1);
    await press(page.locator('#gpage .choice[data-go="13"]'));
    await expectSection(page, 13);
  });

  test("reading a volume for the first time adds one point, the second time adds nothing", async ({ page }) => {
    await openWithGame(page, rolledGame(19));
    const before = (await readGame(page)).cur;
    await press(page.locator("#gpage .volume"));
    await expect(page.locator("#toast")).toContainText("+1");
    await page.locator("#reader [data-close]").click();
    const after = (await readGame(page)).cur;
    const sum = (o) => o.s + o.h + o.a;
    expect(sum(after)).toBe(sum(before) + 1);

    await press(page.locator("#gpage .volume"));
    await page.locator("#reader [data-close]").click();
    expect(sum((await readGame(page)).cur)).toBe(sum(after));
    await expect(page.locator("#gpage .volume .v-go")).toHaveText("לקרוא שוב");
  });

  test("progress survives a reload, and 'back' returns to the previous section", async ({ page }) => {
    await openWithGame(page, rolledGame(19));
    await press(page.locator('#gpage .choice[data-go="5"]'));
    await expectSection(page, 5);
    await page.goto("/");
    await expectSection(page, 5);
    await press(page.locator("#g-back"));
    await expectSection(page, 19);
  });

  test("starting over needs a second click, then goes back to section 1", async ({ page }) => {
    await openWithGame(page, rolledGame(19, { keys: ["arch"] }));
    // On a short or narrow screen the card is a closed bar: open it first, as a reader would.
    if (await page.locator("#sheet-body").isHidden()) await page.locator("#sheet-d summary").click();
    await press(page.locator("#g-reset"));
    await expect(page.locator("#toast")).toContainText("ללחוץ שוב");
    await expectSection(page, 19);
    await press(page.locator("#g-reset"));
    await expectSection(page, 1);
    expect((await readGame(page)).keys).toEqual([]);
  });
});
