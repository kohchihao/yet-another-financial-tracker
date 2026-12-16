/**
 * Playwright drive for the signed-in app. Screenshots go to
 * $VERIFY_STATEMENTS_EVIDENCE (default /tmp/verify-statements) only.
 *
 *   node drive-ui.cjs signed-in   shots 01-05, fails unless /dashboard renders signed in
 *   node drive-ui.cjs refused     flag off: test sign-in refused, shot 06 + JSON log
 *   node drive-ui.cjs keys [dir]  AI access dialog: scope picker at 1280 and 390, Read only badge
 *   node drive-ui.cjs spending [dir]  Settings > Cards in the UI, statements over MCP, Spending page
 *                                 (drive.sh spending empties the statement tables first)
 *
 * Signs in through the app's own /auth/signin proxy, the same call the
 * browser makes for GitHub, so the session lands in the httpOnly cookie.
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const evidence = process.argv[3] || process.env.VERIFY_STATEMENTS_EVIDENCE || "/tmp/verify-statements";
const origin = process.env.VERIFY_CSPX_ORIGIN || "http://localhost:3000";
const username = process.env.TEST_USERNAME;
const password = process.env.TEST_PASSWORD;
const mode = process.argv[2];

const DESKTOP = { width: 1280, height: 800 };
const MOBILE = { width: 390, height: 844 };

function check(name, ok, detail) {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (detail !== undefined) console.log(JSON.stringify(detail));
  if (!ok) throw new Error(`${name} failed`);
}

async function shot(page, name, fullPage = true) {
  const file = path.join(evidence, name);
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity,
      ),
  );
  await page.screenshot({ path: file, fullPage });
  console.log(`shot ${file}`);
}

async function testSignIn(page) {
  return await page.evaluate(
    async (args) => {
      const response = await fetch("/auth/signin?path=/api/mutation", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          path: "auth:signInWithUsernamePassword",
          format: "convex_encoded_json",
          args: [args],
        }),
      });
      return { httpStatus: response.status, body: await response.json() };
    },
    { username, password },
  );
}

async function assertSignedInDashboard(page) {
  await page.goto(`${origin}/dashboard`, { waitUntil: "networkidle", timeout: 60000 });
  await page.getByRole("heading", { name: "Transactions", exact: true }).waitFor({ timeout: 30000 });
  const url = new URL(page.url());
  const header = await page.getByText("CSPX Tracker", { exact: true }).first().isVisible();
  check(`signed-in-dashboard-${page.viewportSize().width}`, url.pathname === "/dashboard" && header, {
    url: page.url(),
  });
}

async function signedIn(browser) {
  const desktop = await browser.newContext({ viewport: DESKTOP });
  const page = await desktop.newPage();
  await page.goto(`${origin}/sign-in`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Sign in with GitHub", exact: true }).waitFor();
  await shot(page, "01-sign-in-1280.png");

  const result = await testSignIn(page);
  check("test-sign-in", result.httpStatus === 200 && result.body.value?.status === "complete", {
    httpStatus: result.httpStatus,
    status: result.body.status,
    signIn: result.body.value?.status,
  });

  await assertSignedInDashboard(page);
  const sidebar = page.locator('[data-slot="sidebar"][data-state]');
  check("desktop-sidebar-expanded", (await sidebar.getAttribute("data-state")) === "expanded");
  await shot(page, "02-dashboard-1280.png");

  await page.getByRole("button", { name: "Toggle Sidebar" }).first().click();
  await page.locator('[data-slot="sidebar"][data-state="collapsed"]').waitFor();
  await shot(page, "05-dashboard-sidebar-collapsed-1280.png", false);

  const mobile = await browser.newContext({
    viewport: MOBILE,
    isMobile: true,
    hasTouch: true,
    storageState: await desktop.storageState(),
  });
  const phone = await mobile.newPage();
  await assertSignedInDashboard(phone);
  await shot(phone, "03-dashboard-390.png");

  await phone.getByRole("button", { name: "Toggle Sidebar" }).first().click();
  const sheet = phone.locator('[data-mobile="true"]');
  await sheet.waitFor({ state: "visible" });
  check("mobile-sheet-open", await sheet.getByText("CSPX", { exact: false }).first().isVisible());
  await shot(phone, "04-mobile-sheet-390.png", false);
}

async function openKeysDialog(page) {
  await page.getByRole("button", { name: "AI access" }).click();
  const dialog = page.locator('[data-slot="dialog-content"]');
  await dialog.getByLabel("Key access").waitFor();
  return dialog;
}

async function keys(browser) {
  const desktop = await browser.newContext({ viewport: DESKTOP });
  const page = await desktop.newPage();
  await page.goto(`${origin}/sign-in`, { waitUntil: "networkidle" });
  check("test-sign-in", (await testSignIn(page)).body.value?.status === "complete");
  await assertSignedInDashboard(page);

  let dialog = await openKeysDialog(page);
  const picker = dialog.getByLabel("Key access");
  check("scope picker defaults to write", (await picker.inputValue()) === "write");
  await shot(page, "keys-dialog-1280.png", false);
  await picker.selectOption("read");
  await dialog.getByLabel("Key name").fill("Read-only agent");
  await shot(page, "keys-dialog-read-only-selected-1280.png", false);
  await dialog.getByRole("button", { name: "Create key" }).click();
  await dialog.getByText("Copy your new key now").waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  dialog = await openKeysDialog(page);
  const badge = dialog.locator("li", { hasText: "Read-only agent" }).locator('[data-slot="badge"]', { hasText: "Read only" });
  await badge.first().waitFor();
  check("Read only badge on the new key", (await badge.count()) > 0);
  await shot(page, "keys-dialog-badge-1280.png", false);

  const mobile = await browser.newContext({ viewport: MOBILE, isMobile: true, hasTouch: true, storageState: await desktop.storageState() });
  const phone = await mobile.newPage();
  await assertSignedInDashboard(phone);
  await openKeysDialog(phone);
  await shot(phone, "keys-dialog-390.png", false);
}

// --- spending: cards through the UI, six months of statements over MCP ---

const pad = (n) => String(n).padStart(2, "0");
const addMonths = (month, delta) => {
  const [y, m] = month.split("-").map(Number);
  const i = y * 12 + m - 1 + delta;
  return `${Math.floor(i / 12)}-${pad((i % 12) + 1)}`;
};
const money = (c) => `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100)}.${pad(Math.abs(c) % 100)}`;

/** Rows for one card-month: [day ("03" in the month, "p20" = 20th of the previous month), description, cents, kind, category, foreign?]. */
function monthRows(card, i, last) {
  if (card === "UOB") {
    return [
      ["p20", "SP DIGITAL UTILITIES", 12000 + i * 500, "purchase", "Bills"],
      ["03", "GRAB* RIDES SINGAPORE", 1840, "purchase", "Transport"],
      ...(i === last ? [["03", "GRAB* RIDES SINGAPORE", 1840, "purchase", "Transport"]] : []),
      ["06", "FAIRPRICE FINEST ORCHARD", 8625 + i * 300, "purchase", "Groceries"],
      ["09", "TOAST BOX RAFFLES PLACE", 960, "purchase", "Dining"],
      ["12", "PAYMENT - THANK YOU", -50000, "payment", "Other"],
    ];
  }
  return [
    ["04", "SHOPEE SINGAPORE MP", 6415 + i * 1000, "purchase", "Shopping"],
    ["10", "NETFLIX.COM", i === last ? 2598 : 2298, "purchase", "Subscriptions"],
    ...(i === 3 ? [["11", "UNIQLO ION ORCHARD - REFUND", -3990, "refund", "Shopping"]] : []),
    ...(i === last
      ? [
          ["09", "AGODA.COM", 42190, "purchase", "Travel", { currency: "USD", amountMinor: 31200 }],
          ["09", "FOREIGN TXN FEE", 1308, "fee", "Fees"],
        ]
      : []),
  ];
}

function statement(card, month, rows) {
  const prev = addMonths(month, -1);
  const total = rows.reduce((sum, r) => sum + r[2], 0);
  return {
    card,
    statementMonth: month,
    periodStart: `${prev}-16`,
    periodEnd: `${month}-15`,
    printedTotal: money(total),
    source: { kind: "pdf", sha256: require("crypto").randomBytes(32).toString("hex") },
    rows: rows.map(([day, description, cents, kind, category, foreign]) => ({
      txnDate: day.startsWith("p") ? `${prev}-${day.slice(1)}` : `${month}-${day}`,
      description,
      amount: money(cents),
      kind,
      category,
      ...(foreign ? { foreign } : {}),
    })),
  };
}

/** A write key made with a page's fresh access token (no extra sign-in: the password is rate limited per user). */
async function createWriteKey(accessToken) {
  const { ConvexHttpClient } = require("convex/browser");
  const { anyApi } = require("convex/server");
  const convex = new ConvexHttpClient("http://127.0.0.1:3210");
  convex.setAuth(accessToken);
  return (await convex.action(anyApi.apiKeys.createApiKey, { name: "spending-seed", scope: "write" })).key;
}

async function importStatements(key, cards) {
  const { Client, StreamableHTTPClientTransport } = require("@modelcontextprotocol/client");
  const client = new Client({ name: "verify-statements-spending", version: "0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/api/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${key}` } },
    }),
  );
  const current = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 7);
  const results = [];
  for (let i = 0; i < 6; i++) {
    const month = addMonths(current, i - 5);
    for (const card of cards) {
      const result = await client.callTool({
        name: "import_statement",
        arguments: statement(card, month, monthRows(card.issuer, i, 5)),
      });
      results.push(`${card.issuer} ${month}: ${result.structuredContent?.status ?? result.structuredContent?.error}`);
    }
  }
  await client.close();
  return { current, results };
}

/** X of each month tick, the vertices of each stacked area's top line, and the y of the zero line. */
async function chartGeometry(chart) {
  // Recharts draws the axis after measuring, a frame after the areas.
  await chart.locator("text.recharts-cartesian-axis-tick-value").first().waitFor();
  return chart.locator("svg.recharts-surface").evaluate((svg) => {
    const ticks = [...svg.querySelectorAll("text.recharts-cartesian-axis-tick-value")].map((t) => ({
      label: t.textContent,
      x: Number(t.getAttribute("x")),
    }));
    // Monotone curves are "M x,y" then "C c1x,c1y,c2x,c2y,x,y" per point; keep the points.
    const curves = [...svg.querySelectorAll("path.recharts-area-curve")].map((path) => {
      const n = (path.getAttribute("d").match(/-?\d+(\.\d+)?(e-?\d+)?/g) ?? []).map(Number);
      const points = [[n[0], n[1]]];
      for (let i = 2; i + 5 < n.length; i += 6) points.push([n[i + 4], n[i + 5]]);
      return points;
    });
    const baseline = Math.max(...[...svg.querySelectorAll(".recharts-cartesian-grid-horizontal line")].map((l) => Number(l.getAttribute("y1"))));
    return { ticks, curves, baseline };
  });
}

async function waitForSpending(page) {
  await page.getByText("Outgoing by month").waitFor({ timeout: 30000 });
}

async function fillCard(page, card) {
  for (const [label, value] of [["Issuer", card.issuer], ["Product", card.product], ["Last 4 digits", card.last4], ["Label", card.label]]) {
    await page.getByLabel(label, { exact: true }).fill(value);
  }
}

async function addCardInUi(page, card) {
  await fillCard(page, card);
  await page.getByRole("button", { name: "Add card" }).click();
}

// Each viewport signs in on its own: sharing one session's cookies between two
// browsers breaks once one of them rotates the refresh token (access tokens last a minute).
async function signedInPage(browser, options) {
  const page = await (await browser.newContext(options)).newPage();
  await page.goto(`${origin}/sign-in`, { waitUntil: "networkidle" });
  const result = await testSignIn(page);
  check(`test-sign-in-${options.viewport.width}`, result.body.value?.status === "complete", result.body.value?.userError);
  return { page, accessToken: result.body.value.tokens.accessToken };
}

async function spending(browser) {
  fs.mkdirSync(evidence, { recursive: true });
  const desktop = await signedInPage(browser, { viewport: DESKTOP });
  const page = desktop.page;
  const seedKey = await createWriteKey(desktop.accessToken);
  const { page: phone } = await signedInPage(browser, { viewport: MOBILE, isMobile: true, hasTouch: true });
  const both = async (url, name, ready) => {
    for (const [p, width] of [[page, 1280], [phone, 390]]) {
      await p.goto(`${origin}${url}`, { waitUntil: "networkidle" });
      await ready(p);
      await shot(p, `${name}-${width}.png`);
    }
  };

  // Empty states.
  await both("/dashboard/spending", "01-spending-empty", (p) => p.getByText("No statements yet").waitFor());
  await both("/dashboard/settings/cards", "02-cards-empty", (p) => p.getByText("No cards yet.").waitFor());

  // Cards through the UI: filled form, add, validation errors, second card, edit.
  const uob = { issuer: "UOB", product: "PPV", last4: "4821", label: "UOB PPV" };
  const citi = { issuer: "Citi", product: "Rewards", last4: "3318", label: "Citi Rewards" };
  await fillCard(page, uob);
  await shot(page, "03-cards-form-filled-1280.png");
  await page.getByRole("button", { name: "Add card" }).click();
  await page.getByText("UOB PPV ··4821").waitFor();
  check("card added through the UI", true);

  await addCardInUi(page, { ...citi, last4: "33a8" });
  await page.getByText("Last 4 digits must be exactly 4 digits.").waitFor();
  check("bad last4 refused", true);
  await shot(page, "04-cards-error-last4-1280.png");
  await addCardInUi(page, uob);
  await page.getByText("You already have a UOB card ending 4821.").waitFor();
  check("duplicate card refused", true);
  await shot(page, "05-cards-error-duplicate-1280.png");

  await addCardInUi(page, citi);
  await page.getByText("Citi Rewards ··3318").waitFor();
  await shot(page, "06-cards-list-1280.png");
  await page.getByRole("button", { name: "Rename UOB PPV" }).click();
  await page.getByLabel("Card label").fill("UOB PPV (daily)");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByText("UOB PPV (daily)", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Move Citi Rewards up" }).click();
  const yourCards = page.locator('[data-slot="card"]', { hasText: "Your cards" });
  await yourCards.locator("li").first().getByText("Citi Rewards", { exact: true }).waitFor();
  check("label edited and order changed", true);
  await both("/dashboard/settings/cards", "07-cards-edited", (p) => p.getByText("UOB PPV (daily)", { exact: true }).waitFor());

  // Statements over MCP for the cards added above.
  const seeded = await importStatements(seedKey, [{ issuer: "UOB", last4: "4821" }, { issuer: "Citi", last4: "3318" }]);
  console.log(JSON.stringify(seeded.results));
  check("MCP imports for the UI-added cards", seeded.results.every((r) => r.endsWith(": imported")), seeded.results);

  // Populated Spending page.
  await both("/dashboard/spending", "08-spending", waitForSpending);
  const rows = page.locator("section", { hasText: "Transactions ·" });
  check("price_up, FX fee and duplicate flags shown",
    (await rows.getByText("Price up").count()) > 0 &&
      (await rows.getByText("FX fee").count()) > 0 &&
      (await rows.getByText("Possible duplicate").count()) > 0);
  await rows.screenshot({ path: path.join(evidence, "09-spending-flags-1280.png") });
  await phone.locator("section", { hasText: "Transactions ·" }).screenshot({ path: path.join(evidence, "09-spending-flags-390.png") });

  // Chart ranges at both widths: every month's stacked point sits on its own label,
  // and has height exactly in the months with seeded spend (UOB's first bill is in current-6).
  const ranges = [
    ["6 months", "10-spending-chart-6m", "Last 6 months", (i) => addMonths(seeded.current, i - 5)],
    ["YTD", "11-spending-chart-ytd", "to date", (i) => `${seeded.current.slice(0, 4)}-${pad(i + 1)}`],
    ["12 months", "10-spending-chart-12m", "Last 12 months", (i) => addMonths(seeded.current, i - 11)],
  ];
  const spent = (month) => month >= addMonths(seeded.current, -6) && month <= seeded.current;
  for (const [p, width] of [[page, 1280], [phone, 390]]) {
    const chart = p.locator('[data-slot="card"]', { hasText: "Outgoing by month" });
    for (const [button, file, text, monthAt] of ranges) {
      await chart.getByRole("button", { name: button }).click();
      await chart.getByText(text).waitFor();
      const geometry = await chartGeometry(chart);
      const months = geometry.ticks.map((_, i) => monthAt(i));
      const aligned = geometry.curves.every((curve) =>
        curve.length === geometry.ticks.length && curve.every(([x], i) => Math.abs(x - geometry.ticks[i].x) < 0.5));
      const heights = geometry.curves.at(-1).map(([, y], i) => y < geometry.baseline - 0.5 === spent(months[i]));
      check(`chart ${button} at ${width}: ${geometry.ticks.length} months, each point on its label`, aligned && geometry.ticks.length === (button === "6 months" ? 6 : button === "YTD" ? Number(seeded.current.slice(5)) : 12), aligned ? undefined : geometry);
      const ok = heights.every(Boolean);
      check(`chart ${button} at ${width}: spend only in the seeded months`, ok, ok ? undefined : { months, heights });
      await chart.screenshot({ path: path.join(evidence, `${file}-${width}.png`) });
    }
  }
  await page.getByLabel("Month").selectOption(addMonths(seeded.current, -1));
  await page.getByText(`vs ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(addMonths(seeded.current, -2).slice(5)) - 1]}`).first().waitFor();
  await shot(page, "12-spending-previous-month-1280.png");

  // Navigation: desktop sidebar and the mobile sheet.
  await page.goto(`${origin}/dashboard/spending`, { waitUntil: "networkidle" });
  await waitForSpending(page);
  await shot(page, "13-sidebar-1280.png", false);
  await phone.goto(`${origin}/dashboard/spending`, { waitUntil: "networkidle" });
  await phone.getByRole("button", { name: "Toggle Sidebar" }).first().click();
  const sheet = phone.locator('[data-mobile="true"]');
  await sheet.getByText("Cards", { exact: true }).waitFor();
  check("mobile sheet has Spending and Cards, no Import",
    (await sheet.getByText("Spending", { exact: true }).count()) === 1 && (await sheet.getByText("Import").count()) === 0);
  await shot(phone, "14-mobile-menu-390.png", false);

  // Dark mode through the user menu.
  await page.getByRole("button", { name: /Verify Statements/ }).click();
  await page.getByRole("menuitem", { name: "Dark mode" }).click();
  await page.locator("html.dark").waitFor();
  await shot(page, "15-spending-dark-1280.png");
  await phone.reload({ waitUntil: "networkidle" });
  await waitForSpending(phone);
  await phone.evaluate(() => localStorage.setItem("theme", "dark"));
  await phone.reload({ waitUntil: "networkidle" });
  await waitForSpending(phone);
  await shot(phone, "15-spending-dark-390.png");
  for (const p of [page, phone]) await p.evaluate(() => localStorage.setItem("theme", "light"));

  // CSPX dashboard unchanged (compare with 02-dashboard-1280 / 03-dashboard-390 from task 1).
  for (const [p, width] of [[page, 1280], [phone, 390]]) {
    await assertSignedInDashboard(p);
    await shot(p, `16-cspx-dashboard-${width}.png`);
  }
}

async function refused(browser) {
  const page = await (await browser.newContext({ viewport: DESKTOP })).newPage();
  await page.goto(`${origin}/sign-in`, { waitUntil: "networkidle" });
  const result = await testSignIn(page);
  await page.goto(`${origin}/dashboard`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Sign in with GitHub", exact: true }).waitFor();
  const log = {
    flag: "TEST_SIGNIN_ENABLED unset",
    attempt: { username, httpStatus: result.httpStatus, body: result.body },
    dashboardLandedOn: page.url(),
  };
  fs.writeFileSync(path.join(evidence, "06-flag-off-refusal.json"), JSON.stringify(log, null, 2) + "\n");
  await shot(page, "06-flag-off-refused-1280.png");
  check(
    "flag-off-refused",
    result.body.status === "error" &&
      result.body.errorData === "Unauthorized: this application is private." &&
      new URL(page.url()).pathname === "/sign-in",
    log,
  );
}

(async () => {
  fs.mkdirSync(evidence, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    if (mode === "signed-in") await signedIn(browser);
    else if (mode === "refused") await refused(browser);
    else if (mode === "keys") await keys(browser);
    else if (mode === "spending") await spending(browser);
    else throw new Error("usage: drive-ui.cjs signed-in|refused|keys|spending [outDir]");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(`FAIL drive-ui ${mode}: ${error.message}`);
  process.exit(1);
});
