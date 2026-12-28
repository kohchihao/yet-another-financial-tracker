/**
 * Playwright drive for the signed-in app. Screenshots go to
 * $VERIFY_STATEMENTS_EVIDENCE (default /tmp/verify-statements) only.
 *
 *   node drive-ui.cjs signed-in   shots 01-05, fails unless /dashboard renders signed in
 *   node drive-ui.cjs refused     flag off: test sign-in refused, shot 06 + JSON log
 *   node drive-ui.cjs keys [dir]  AI access dialog: scope picker at 1280 and 390, Read only badge
 *   node drive-ui.cjs spending [dir]  Settings > Cards in the UI, statements over MCP, Spending page
 *   node drive-ui.cjs transactions [dir]  statements over MCP, then every Transactions page control
 *   node drive-ui.cjs portfolio [dir]  every CSPX dashboard control: add, sell, delete, CSV, price override
 *   node drive-ui.cjs passkeys [dir]  Settings > Passkeys and passkey sign-in, with Chrome's simulated authenticator
 *   node drive-ui.cjs all [dir]    keys, portfolio, spending, transactions and both MCP drives in one run
 *
 * spending and transactions first empty the statement tables, portfolio the trades, keys the API keys, passkeys the
 * passkeys. Run through
 * drive.sh, which refuses anything but a local anonymous deployment.
 *
 * Signs in through the app's own /auth/signin proxy, the same call the
 * browser makes for GitHub, so the session lands in the httpOnly cookie.
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const exec = require("util").promisify(require("child_process").execFile);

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
  // Key prefixes are random.
  await page.screenshot({ path: file, fullPage, mask: [page.locator('[data-slot="dialog-content"] li code')] });
  fs.writeFileSync(file.replace(/\.png$/, ".html"), await pageHtml(page));
  console.log(`shot ${file}`);
}

/** The page's markup, one tag per line, without scripts and with React's generated ids blanked, for compare.cjs. */
async function pageHtml(page) {
  const html = await page.evaluate(() => {
    const body = document.body.cloneNode(true);
    for (const el of body.querySelectorAll("script, nextjs-portal, next-route-announcer")) el.remove();
    return `<html class="${document.documentElement.className}">${body.outerHTML}`;
  });
  return html
    .replace(/(base-ui-)?(_r_\w+_|«r\w+»|:r\w+:)/gi, "RID")
    .replace(/recharts\d+/g, "recharts")
    .replace(/></g, ">\n<");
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

/** Opens the dashboard and values it at a fixed price, so shots don't depend on the live one. */
async function openAtFixedPrice(page) {
  await assertSignedInDashboard(page);
  await page.getByText("Fetched 12:00:00 pm").waitFor({ timeout: 30_000 });
  const override = page.getByPlaceholder("Override price...");
  await override.fill("700");
  await page.keyboard.press("Enter");
  await page.getByText("override", { exact: true }).waitFor();
  await override.blur();
}

async function openKeysDialog(page) {
  await page.getByRole("button", { name: "AI access" }).click();
  const dialog = page.locator('[data-slot="dialog-content"]');
  await dialog.getByLabel("Key access").waitFor();
  return dialog;
}

async function keys({ page, phone }) {
  await openAtFixedPrice(page);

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

  await openAtFixedPrice(phone);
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
    source: { kind: "pdf", sha256: require("crypto").randomBytes(32).toString("hex"), filename: `${card.issuer.toLowerCase()}-${month}.pdf` },
    rows: rows.map(([day, description, cents, kind, category, foreign]) => ({
      txnDate: day.startsWith("p") ? `${prev}-${day.slice(1)}` : `${month}-${day}`,
      // Posted the next day (days are at most 20, so it stays in the month).
      postDate: day.startsWith("p") ? `${prev}-${Number(day.slice(1)) + 1}` : `${month}-${pad(Number(day) + 1)}`,
      description,
      amount: money(cents),
      kind,
      category,
      ...(foreign ? { foreign } : {}),
    })),
  };
}

/** Convex as the signed-in page's session (no extra sign-in: the password is rate limited per user). */
function convexAs(accessToken) {
  const { ConvexHttpClient } = require("convex/browser");
  const convex = new ConvexHttpClient("http://127.0.0.1:3210");
  convex.setAuth(accessToken);
  return convex;
}

async function createWriteKey(accessToken) {
  const { anyApi } = require("convex/server");
  return (await convexAs(accessToken).action(anyApi.apiKeys.createApiKey, { name: "statements-seed", scope: "write" })).key;
}

async function mcpClient(key) {
  const { Client, StreamableHTTPClientTransport } = require("@modelcontextprotocol/client");
  const client = new Client({ name: "verify-statements-ui", version: "0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/api/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${key}` } },
    }),
  );
  return client;
}

async function importStatements(key, cards) {
  const client = await mcpClient(key);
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

// Each viewport has its own session: sharing one session's cookies between two browsers breaks
// once one of them rotates the refresh token. Password sign-in is limited to 5 attempts, then 1 a
// minute, so sessions (they last 5 days) are kept for the next run.
const SESSIONS = path.join(process.env.VERIFY_STATEMENTS_EVIDENCE || "/tmp/verify-statements", "sessions");
const openContexts = [];

async function signedInPage(browser, name, options) {
  const file = path.join(SESSIONS, `${name}.json`);
  const cookies = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : [];
  const context = await browser.newContext(options);
  await context.addCookies(cookies);
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  // The dashboard shows when the live price was fetched.
  await page.addInitScript(() => {
    Date.prototype.toLocaleTimeString = () => "12:00:00 pm";
  });
  openContexts.push([file, context]);

  await page.goto(`${origin}/dashboard`, { waitUntil: "networkidle", timeout: 60_000 });
  if (new URL(page.url()).pathname === "/sign-in") {
    let result = await testSignIn(page);
    for (let i = 0; i < 8 && result.body.value?.status !== "complete"; i++) {
      const { error, retryAfterMs } = result.body.value?.userError ?? {};
      if (error !== "RATE_LIMITED") break;
      console.log(`${name}: sign-in is rate limited, trying again in ${Math.ceil(retryAfterMs / 1000)}s`);
      await page.waitForTimeout(retryAfterMs + 500);
      result = await testSignIn(page);
    }
    check(`test-sign-in-${name}`, result.body.value?.status === "complete", result.body.value?.userError);
  }
  return page;
}

async function saveSessions() {
  fs.mkdirSync(SESSIONS, { recursive: true, mode: 0o700 });
  for (const [file, context] of openContexts) fs.writeFileSync(file, JSON.stringify(await context.cookies()), { mode: 0o600 });
}

/** A signed-in desktop and phone page. Drives that run side by side need pairs with different names. */
async function signedInPair(browser, name) {
  const [page, phone] = await Promise.all([
    signedInPage(browser, `${name}-1280`, { viewport: DESKTOP }),
    signedInPage(browser, `${name}-390`, { viewport: MOBILE, isMobile: true, hasTouch: true }),
  ]);
  return { page, phone };
}

/** The page's current access token (it lasts a minute), for calling Convex as the page's user. */
async function accessToken(page) {
  await page.goto(`${origin}/dashboard`, { waitUntil: "networkidle" });
  const expiry = (token) => JSON.parse(Buffer.from(token.split(".")[1], "base64url")).exp ?? 0;
  const [token] = (await page.context().cookies())
    .map(({ value }) => value)
    .filter((value) => /^eyJ[\w-]*\.[\w-]+\.[\w-]+$/.test(value))
    .sort((a, b) => expiry(b) - expiry(a));
  if (!token) throw new Error("no access token cookie");
  return token;
}

async function spending({ page, phone }) {
  const seedKey = await createWriteKey(await accessToken(page));
  const both = (url, name, ready) =>
    Promise.all(
      [[page, 1280], [phone, 390]].map(async ([p, width]) => {
        await p.goto(`${origin}${url}`, { waitUntil: "networkidle" });
        await ready(p);
        await shot(p, `${name}-${width}.png`);
      }),
    );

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
}

// --- transactions: two cards, six months over MCP, then every Transactions page control ---

const sgd = (cents) => `S$${(cents / 100).toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const cents = (text) => Math.round(Number(text.replace(/[^\d.-]/g, "")) * 100);

/** The seeded outgoing rows (what the page lists), from the same data importStatements sends. */
function seededOutgoing(current) {
  const rows = [];
  for (let i = 0; i < 6; i++) {
    const month = addMonths(current, i - 5);
    for (const [issuer, card] of [["UOB", "UOB PPV ··4821"], ["Citi", "Citi Rewards ··3318"]]) {
      for (const [day, description, amount, kind, category] of monthRows(issuer, i, 5)) {
        if (kind === "payment" || kind === "refund") continue;
        rows.push({ month: day.startsWith("p") ? addMonths(month, -1) : month, card, description, amount, category });
      }
    }
  }
  return rows;
}

async function transactions({ page, phone }) {
  const { anyApi } = require("convex/server");
  const token = await accessToken(page);
  const convex = convexAs(token);
  const key = await createWriteKey(token);
  const pages = [[page, 1280], [phone, 390]];
  const visible = (locator) => locator.filter({ visible: true });
  const open = (p, url = "/dashboard/transactions") => p.goto(`${origin}${url}`, { waitUntil: "networkidle" });
  const shotBoth = (name, prepare) =>
    Promise.all(
      pages.map(async ([p, width]) => {
        await prepare(p, width);
        await shot(p, `${name}-${width}.png`);
      }),
    );
  const pagerTotal = async (p) => Number((await visible(p.getByText(/^Showing \d+–\d+ of \d+/)).first().textContent()).match(/of (\d+)/)[1]);
  const showing = (p, n) =>
    n === 0
      ? p.getByText("No transactions match these filters").waitFor()
      : visible(p.getByText(new RegExp(`^Showing \\d+–\\d+ of ${n} ·`))).first().waitFor();
  const kpi = async (p, label) => (await p.locator('[data-slot="card"]', { hasText: label }).locator("p").nth(1).textContent()).trim();
  const firstRow = (p, width) => (width === 1280 ? p.locator("main tbody tr") : p.locator("main ul > li")).first();
  const setFilters = async (p, width, { search, month, card, category, flagged } = {}) => {
    await open(p);
    await visible(p.getByText(/^Showing 1–/)).first().waitFor({ timeout: 30000 });
    if (search) await p.getByLabel("Search").fill(search);
    if (month) await p.getByLabel("Month", { exact: true }).selectOption(month);
    if (card) await p.getByLabel("Card", { exact: true }).selectOption({ label: card });
    if (category) await p.getByLabel("Category", { exact: true }).selectOption(category);
    if (flagged) await p.getByText(width === 1280 ? "Flagged only" : "Flagged", { exact: true }).click();
  };

  // 1. No statements yet: the empty state, with no import or upload controls.
  await shotBoth("t01-empty", async (p) => {
    await open(p);
    await p.getByText("No statements yet").waitFor();
  });
  check("empty state has no import/upload buttons", (await page.getByRole("button", { name: /import|upload/i }).count()) === 0);

  // 2. Two cards (the Cards page's session mutation) and six months of statements over MCP.
  await convex.mutation(anyApi.cards.addCard, { issuer: "UOB", product: "PPV", last4: "4821", label: "UOB PPV" });
  await convex.mutation(anyApi.cards.addCard, { issuer: "Citi", product: "Rewards", last4: "3318", label: "Citi Rewards" });
  const seeded = await importStatements(key, [{ issuer: "UOB", last4: "4821" }, { issuer: "Citi", last4: "3318" }]);
  check("MCP imports for both cards", seeded.results.every((r) => r.endsWith(": imported")), seeded.results);
  const outgoing = seededOutgoing(seeded.current);
  const count = (f) =>
    outgoing.filter(
      (r) =>
        (!f.month || r.month === f.month) &&
        (!f.card || r.card === f.card) &&
        (!f.category || r.category === f.category) &&
        (!f.search || r.description.includes(f.search)),
    ).length;
  check(`seeded ${outgoing.length} outgoing rows: more than one page`, outgoing.length > 20);

  // 3. Default list (desktop table, mobile list): newest first, page 1 of 2.
  await shotBoth("t02-default", async (p, width) => {
    await setFilters(p, width);
    await showing(p, outgoing.length);
    check(`default list at ${width}: ${outgoing.length} outgoing rows`, (await pagerTotal(p)) === outgoing.length);
    if (width === 1280) check("default sort: date, newest first", await p.getByText("Sorted by date, newest first").isVisible());
  });
  const flaggedCount = Number((await kpi(page, "Needs a look")).match(/\d+/)[0]);

  // 4. Each filter, then combined.
  const UOB = "UOB PPV ··4821";
  const CITI = "Citi Rewards ··3318";
  const filters = [
    ["t03-filter-search", { search: "GRAB" }, count({ search: "GRAB" })],
    ["t04-filter-month", { month: seeded.current }, count({ month: seeded.current })],
    ["t05-filter-card", { card: CITI }, count({ card: CITI })],
    ["t06-filter-category", { category: "Dining" }, count({ category: "Dining" })],
    ["t07-filter-flagged", { flagged: true }, flaggedCount],
    // This month's UOB transport: two GRAB rides, one of them the possible duplicate.
    ["t08-filter-combined", { month: seeded.current, card: UOB, category: "Transport", flagged: true }, 1],
  ];
  for (const [name, f, expected] of filters) {
    await shotBoth(name, async (p, width) => {
      await setFilters(p, width, f);
      await showing(p, expected);
      check(`${name} at ${width}: ${expected} rows`, (await pagerTotal(p)) === expected);
    });
  }

  // 4b. One statement: all its rows, payment included, with the file, period and totals to check.
  const uobRows = monthRows("UOB", 5, 5);
  const uobTotal = uobRows.reduce((sum, r) => sum + r[2], 0);
  const uobSpent = uobRows.filter((r) => r[3] !== "payment").reduce((sum, r) => sum + r[2], 0);
  await shotBoth("t08b-filter-statement", async (p, width) => {
    await setFilters(p, width, { card: CITI });
    const options = await p.getByLabel("Statement", { exact: true }).locator("option").allTextContents();
    await p.getByLabel("Statement", { exact: true }).selectOption({ index: options.findIndex((o) => o.endsWith(UOB)) });
    await showing(p, uobRows.length);
    const details = p.getByRole("region", { name: "Statement details" });
    await details.getByText(`uob-${seeded.current}.pdf`).waitFor();
    const text = await details.textContent();
    check(`statement at ${width}: ${uobRows.length} rows with the payment excluded, totals match, card filter cleared`,
      options.length === 13 &&
        (await visible(p.getByText("PAYMENT - THANK YOU")).count()) === 1 &&
        text.includes(sgd(uobSpent)) &&
        text.includes(`Together they match the total on the statement, ${uobTotal < 0 ? "−" : ""}${sgd(Math.abs(uobTotal))}.`) &&
        (await visible(p.getByText("Excluded", { exact: true })).count()) === 1 &&
        (width === 390 || cents(await kpi(p, "Shown total")) === uobSpent) &&
        (await p.getByLabel("Card", { exact: true }).inputValue()) === "",
      { options: options.length, text });
  });
  const [statementCsv] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).click()]);
  await statementCsv.saveAs(path.join(evidence, "t08b-export-statement.csv"));
  const statementCsvRows = fs.readFileSync(path.join(evidence, "t08b-export-statement.csv"), "utf8").trimEnd().split("\r\n").length - 1;
  check(`statement CSV: ${statementCsvRows} rows`, statementCsvRows === uobRows.length && statementCsv.suggestedFilename() === `transactions-statement-4821-${seeded.current}.csv`);

  // 5. Sorted by amount, largest then smallest first.
  const amounts = outgoing.map((r) => r.amount);
  for (const [name, button, option, want] of [
    ["t09-sort-amount-desc", 1, "amount_desc", Math.max(...amounts)],
    ["t10-sort-amount-asc", 2, "amount_asc", Math.min(...amounts)],
  ]) {
    await shotBoth(name, async (p, width) => {
      await setFilters(p, width);
      if (width === 1280) for (let i = 0; i < button; i++) await p.getByRole("button", { name: "Amount" }).click();
      else await p.getByLabel("Sort", { exact: true }).selectOption(option);
      await firstRow(p, width).getByText(sgd(want), { exact: true }).waitFor();
      check(`${name} at ${width}: first row ${sgd(want)}`, true);
    });
  }

  // 6. Inline category edit: the totals of the category follow the change.
  const groceries = async () => {
    await setFilters(page, 1280, { category: "Groceries" });
    await page.getByText(/^Showing|No transactions match/).first().waitFor();
    return (await page.getByText("No transactions match these filters").count()) ? 0 : cents(await kpi(page, "Shown total"));
  };
  const edits = [
    [page, 1280, "SHOPEE SINGAPORE MP", "Shopping", "Groceries"],
    [phone, 390, "FAIRPRICE FINEST ORCHARD", "Groceries", "Shopping"],
  ];
  for (const [p, width, merchant, from, to] of edits) {
    const groceriesBefore = await groceries();
    await setFilters(p, width);
    const button = visible(p.getByRole("button", { name: `Category for ${merchant}: ${from}` })).first();
    const row = width === 1280 ? p.locator("main tbody tr", { has: button }) : p.locator("main ul > li", { has: button });
    const rowCents = cents(await row.locator(".tabular-nums").first().textContent());
    await button.click();
    await p.getByRole("menuitem", { name: to, exact: true }).waitFor();
    await shot(p, `t11-category-menu-${width}.png`);
    await p.getByRole("menuitem", { name: to, exact: true }).click();
    await visible(p.getByRole("button", { name: `Category for ${merchant}: ${to}` })).first().waitFor();
    await shot(p, `t12-category-changed-${width}.png`);
    const groceriesAfter = await groceries();
    const delta = to === "Groceries" ? rowCents : -rowCents;
    check(`category changed inline at ${width}: ${merchant} ${from} -> ${to}, Groceries total moves by ${sgd(rowCents)}`,
      groceriesAfter - groceriesBefore === delta, { groceriesBefore, groceriesAfter, rowCents });
  }

  // 7. Apply to merchant: the rule is saved, every row of the merchant changes, list_categories returns it.
  const applies = [
    [page, 1280, "NETFLIX.COM", "Subscriptions", "Entertainment"],
    [phone, 390, "TOAST BOX RAFFLES PLACE", "Dining", "Other"],
  ];
  for (const [p, width, merchant, from, to] of applies) {
    const rows = count({ search: merchant });
    await setFilters(p, width);
    await visible(p.getByRole("button", { name: `Category for ${merchant}: ${from}` })).first().click();
    await p.getByRole("menuitemcheckbox", { name: new RegExp(`Apply to every ${merchant.replace(".", "\\.")} row`) }).click();
    await p.locator('[data-slot="dropdown-menu-checkbox-item"][data-checked]').waitFor();
    // Focusing the menu scrolls the page a little; full-page shots of a scrolled page offset the fixed sidebar.
    // Without the pointer over it, no item is highlighted.
    await p.mouse.move(0, 0);
    await p.locator('[data-slot^="dropdown-menu"][data-highlighted]').waitFor({ state: "detached" });
    await p.evaluate(() => window.scrollTo(0, 0));
    await shot(p, `t13-apply-to-merchant-ticked-${width}.png`);
    await p.getByRole("menuitem", { name: to, exact: true }).click();
    await p.getByRole("status").getByText(`${merchant} is now ${to}: ${rows} rows changed`).waitFor();
    await p.evaluate(() => window.scrollTo(0, 0));
    await shot(p, `t14-apply-to-merchant-notice-${width}.png`);
    await setFilters(p, width, { search: merchant });
    await showing(p, rows);
    const changed = await visible(p.getByRole("button", { name: `Category for ${merchant}: ${to}` })).count();
    await shot(p, `t15-apply-to-merchant-rows-${width}.png`);
    check(`apply to merchant at ${width}: all ${rows} ${merchant} rows are ${to}`, changed === rows, { changed, rows });
  }
  const mcp = await mcpClient(key);
  const categories = (await mcp.callTool({ name: "list_categories", arguments: {} })).structuredContent;
  await mcp.close();
  fs.writeFileSync(path.join(evidence, "t15-list_categories.json"), JSON.stringify(categories, null, 2) + "\n");
  check(
    "list_categories over MCP returns both new merchant rules",
    categories.merchantRules.map((r) => `${r.merchantKey} -> ${r.category}`).sort().join("; ") ===
      "NETFLIX.COM -> Entertainment; TOAST BOX RAFFLES PLACE -> Other",
    categories.merchantRules,
  );

  // 8. Row menu, exclude (Spending totals before and after), dismiss a flag.
  await shotBoth("t16-row-menu", async (p, width) => {
    await setFilters(p, width, { search: "GRAB" });
    await visible(p.getByRole("button", { name: "Actions for GRAB* RIDES SINGAPORE" })).first().click();
    await p.getByRole("menuitem", { name: "Exclude from totals" }).waitFor();
  });
  for (const [p] of pages) await p.keyboard.press("Escape");

  const outgoingNow = async (p) => {
    await open(p, "/dashboard/spending");
    await waitForSpending(p);
    return cents(await p.locator('[data-slot="card"]', { hasText: "Outgoing, " }).locator("p.text-3xl").filter({ visible: true }).first().textContent());
  };
  const spendingBefore = await outgoingNow(page);
  await shot(page, "t17-spending-before-exclude-1280.png");
  await outgoingNow(phone);
  await shot(phone, "t17-spending-before-exclude-390.png");
  await setFilters(page, 1280, { search: "AGODA" });
  await showing(page, 1);
  const shownBefore = cents(await kpi(page, "Shown total"));
  await page.getByRole("button", { name: "Actions for AGODA.COM" }).click();
  await page.getByRole("menuitem", { name: "Exclude from totals" }).click();
  await page.locator("main tbody tr", { hasText: "Excluded" }).waitFor();
  await shotBoth("t18-excluded-row", async (p, width) => {
    if (width === 390) await setFilters(p, width, { month: seeded.current });
    await visible(p.getByText("Excluded", { exact: true })).first().waitFor();
  });
  const shownAfter = cents(await kpi(page, "Shown total"));
  const spendingAfter = await outgoingNow(page);
  await shot(page, "t19-spending-after-exclude-1280.png");
  await outgoingNow(phone);
  await shot(phone, "t19-spending-after-exclude-390.png");
  check("exclude drops AGODA S$421.90 from the Transactions and Spending totals", spendingBefore - spendingAfter === 42190 && shownBefore - shownAfter === 42190, {
    spendingBefore,
    spendingAfter,
    shownBefore,
    shownAfter,
  });

  await setFilters(page, 1280, { search: "GRAB" });
  const duplicates = () => visible(page.getByText("Possible duplicate", { exact: true })).count();
  await page.getByText("Possible duplicate", { exact: true }).first().waitFor();
  const before = await duplicates();
  await shot(page, "t20-flag-before-dismiss-1280.png");
  await page.getByRole("button", { name: "Actions for GRAB* RIDES SINGAPORE" }).first().click();
  await page.getByRole("menuitem", { name: "Dismiss “Possible duplicate” flag" }).click();
  await page.waitForFunction(() => ![...document.querySelectorAll("main tbody tr")].some((tr) => tr.textContent.includes("Possible duplicate")));
  await shotBoth("t21-flag-dismissed", async (p, width) => {
    if (width === 390) await setFilters(p, width, { search: "GRAB" });
    await showing(p, count({ search: "GRAB" }));
  });
  check("dismissed flag is gone at both widths", before === 1 && (await duplicates()) === 0 && (await visible(phone.getByText("Possible duplicate", { exact: true })).count()) === 0);

  // 9. Bulk: select rows, set one category.
  for (const [p, width, n, category] of [[page, 1280, 3, "Health"], [phone, 390, 2, "Bills"]]) {
    await setFilters(p, width, { month: seeded.current });
    const boxes = visible(p.getByRole("checkbox", { name: /^Select (?!all)/ }));
    for (let i = 0; i < n; i++) await boxes.nth(i).click();
    await p.getByText(`${n} rows selected`).waitFor();
    await p.getByLabel("Category for selected rows").selectOption(category);
    await shot(p, `t22-bulk-selected-${width}.png`);
    await p.getByRole("button", { name: "Apply" }).click();
    await p.getByRole("status").getByText(`${n} rows set to ${category}`).waitFor();
    const set = await visible(p.getByRole("button", { name: new RegExp(`: ${category}$`) })).count();
    await shot(p, `t23-bulk-applied-${width}.png`);
    check(`bulk re-categorise at ${width}: ${n} rows now ${category}`, set === n, { set });
  }

  // 10. Page 2, filtered-empty, privacy eye.
  await shotBoth("t24-page-2", async (p, width) => {
    await setFilters(p, width);
    await visible(p.getByRole("button", { name: "Next", exact: true })).click();
    await visible(p.getByText(`Showing 21–${outgoing.length} of ${outgoing.length}`, { exact: false })).first().waitFor();
    await visible(p.getByText("Page 2 of 2")).waitFor();
    await p.evaluate(() => window.scrollTo(0, 0));
  });
  await shotBoth("t25-filtered-empty", async (p, width) => {
    await setFilters(p, width, { search: "ZZZZ" });
    await showing(p, 0);
    check(`filtered-empty at ${width} has no import/upload buttons`, (await p.getByRole("button", { name: /import|upload/i }).count()) === 0);
  });
  await shotBoth("t26-privacy-hidden", async (p, width) => {
    await setFilters(p, width);
    await p.getByRole("button", { name: "Hide values" }).click();
    await firstRow(p, width).getByText("S$****").waitFor();
    check(`amounts hidden at ${width}`, (await visible(p.getByText(/S\$\d/)).count()) === 0);
  });
  for (const [p] of pages) await p.getByRole("button", { name: "Show values" }).click();

  // 11. CSV export: the downloaded row count matches the filter.
  const csv = [];
  for (const [name, f] of [["all", {}], ["uob-this-month", { month: seeded.current, card: UOB }], ["search-grab", { search: "GRAB" }]]) {
    await setFilters(page, 1280, f);
    await showing(page, count(f));
    const shown = await pagerTotal(page);
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).click()]);
    const file = path.join(evidence, `t27-export-${name}.csv`);
    await download.saveAs(file);
    const rows = fs.readFileSync(file, "utf8").trimEnd().split("\r\n").length - 1;
    csv.push({ filter: f, shown, csvRows: rows, file });
    check(`CSV export ${name}: ${rows} rows = ${shown} shown`, rows === shown);
  }
  fs.writeFileSync(path.join(evidence, "t27-export.json"), JSON.stringify(csv, null, 2) + "\n");

  // 12. Dark mode, then the desktop sidebar and mobile menu with Transactions.
  for (const [p] of pages) await p.evaluate(() => localStorage.setItem("theme", "dark"));
  await shotBoth("t28-dark", async (p, width) => {
    await setFilters(p, width);
    await p.locator("html.dark").waitFor();
  });
  for (const [p] of pages) await p.evaluate(() => localStorage.setItem("theme", "light"));
  await setFilters(page, 1280);
  check("desktop sidebar has Spending and Transactions under Statements",
    (await page.locator('[data-slot="sidebar"]').getByRole("link", { name: "Transactions" }).count()) === 1);
  await shot(page, "t29-sidebar-1280.png", false);
  await setFilters(phone, 390);
  await phone.getByRole("button", { name: "Toggle Sidebar" }).first().click();
  const sheet = phone.locator('[data-mobile="true"]');
  await sheet.getByText("Transactions", { exact: true }).waitFor();
  check("mobile menu has Spending and Transactions, no Import",
    (await sheet.getByText("Spending", { exact: true }).count()) === 1 && (await sheet.getByText("Import").count()) === 0);
  await shot(phone, "t30-mobile-menu-390.png", false);
}

// --- portfolio: every control of the CSPX dashboard, from no trades ---

const TRADES_CSV_HEADER =
  "Date,Type,Price (USD),Units,Transaction Cost (USD),Invested Capital (USD),Total Capital Output (USD)";

async function portfolio({ page, phone }) {
  const pages = [[page, 1280], [phone, 390]];

  const rows = (p) => p.locator("main tbody tr");
  const shotBoth = (name, prepare, fullPage = true) =>
    Promise.all(
      pages.map(async ([p, width]) => {
        await prepare(p, width);
        await shot(p, `${name}-${width}.png`, fullPage);
      }),
    );
  const sheet = (p) => p.locator('[data-slot="sheet-content"]');
  const fillTrade = async (p, { type, date, price, units, cost }) => {
    await p.getByRole("button", { name: "Add Transaction" }).click();
    await sheet(p).waitFor();
    if (type === "SELL") await sheet(p).getByRole("button", { name: "SELL" }).click();
    await sheet(p).getByLabel("Date").fill(date);
    await sheet(p).getByLabel("Price (USD)").fill(price);
    await sheet(p).getByLabel("Units").fill(units);
    await sheet(p).getByLabel("Transaction Cost (USD)").fill(cost);
  };
  const save = async (p) => {
    await sheet(p).getByRole("button", { name: "Save Transaction" }).click();
    await sheet(p).waitFor({ state: "hidden" });
  };

  // 1. No trades.
  await shotBoth("p01-empty", async (p) => {
    await openAtFixedPrice(p);
    await p.getByText("No transactions yet. Add your first trade.").waitFor();
  });
  check("export disabled with no trades", await page.getByRole("button", { name: "Export CSV" }).isDisabled());

  // 2. Add form: defaults, then a buy from each width.
  await page.getByRole("button", { name: "Add Transaction" }).click();
  check("date defaults to today (UTC)", (await sheet(page).getByLabel("Date").inputValue()) === new Date().toISOString().slice(0, 10));
  check("save disabled until filled", await sheet(page).getByRole("button", { name: "Save Transaction" }).isDisabled());
  await page.keyboard.press("Escape");
  await sheet(page).waitFor({ state: "hidden" });
  const buys = [
    { type: "BUY", date: "2026-01-15", price: "600.25", units: "10.12345", cost: "1.70" },
    { type: "BUY", date: "2026-03-02", price: "640", units: "5", cost: "" },
  ];
  for (const [i, [p, width]] of pages.entries()) {
    await fillTrade(p, buys[i]);
    await shot(p, `p02-buy-filled-${width}.png`, false);
    await save(p);
    await rows(p).nth(i).waitFor();
  }
  check("two buys listed, newest first", (await rows(page).first().textContent()).startsWith("2026-03-02"));
  await fillTrade(page, { ...buys[0], units: "1" });
  await page.keyboard.press("Escape");
  await sheet(page).waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Add Transaction" }).click();
  check("closing the form clears it", (await sheet(page).getByLabel("Units").inputValue()) === "");
  await page.keyboard.press("Escape");
  await sheet(page).waitFor({ state: "hidden" });

  // 3. Selling more than held is refused in the form; a smaller sell is saved.
  await shotBoth("p03-oversell", async (p) => {
    await fillTrade(p, { type: "SELL", date: "2026-04-01", price: "650", units: "99", cost: "1" });
    await p.getByText("You hold 15.1235 units — cannot sell 99.0000.").waitFor();
    check("oversell cannot be saved", await sheet(p).getByRole("button", { name: "Save Transaction" }).isDisabled());
  }, false);
  await phone.keyboard.press("Escape");
  await sheet(page).getByLabel("Units").fill("2.5");
  await save(page);
  await rows(page).nth(2).waitFor();
  await shotBoth("p04-buys-and-sell", async (p) => {
    await openAtFixedPrice(p);
    await rows(p).nth(2).waitFor();
  });

  // 4. CSV import: bad header, bad rows, then a good file.
  const importFile = async (p, name, text) => {
    await p.locator('input[type="file"]').setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(text) });
  };
  await page.getByRole("button", { name: "Import CSV" }).click();
  const [template] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download template CSV" }).click()]);
  check("template file name", template.suggestedFilename() === "cspx-import-template.csv");
  await template.saveAs(path.join(evidence, "p05-template.csv"));
  await shot(page, "p05-import-1280.png", false);
  await importFile(page, "header.csv", "Date,Type\n");
  await page.getByText("1 error found:").waitFor();
  await shot(page, "p06-import-bad-header-1280.png", false);
  const line = (...cells) => cells.join(",");
  await importFile(page, "rows.csv", [
    TRADES_CSV_HEADER,
    line("2026-05-01", "BUY", "660", "1", "1", "660", "661"),
    line("01/05/2026", "BUY", "660", "1", "1", "660", "661"),
    line("2026-05-01", "HOLD", "660", "1", "1", "660", "661"),
    line("2026-05-01", "BUY", "-1", "1", "1", "660", "661"),
    line("2026-05-01", "BUY", "660", "0", "1", "660", "661"),
    line("2026-05-01", "BUY", "660", "1", "-1", "660", "661"),
    line("2026-05-01", "BUY"),
  ].join("\n"));
  await page.getByText("6 errors found:").waitFor();
  await shot(page, "p07-import-bad-rows-1280.png", false);
  await importFile(page, "good.csv", [
    TRADES_CSV_HEADER,
    line("2026-05-01", "BUY", "660.5", "1.5", "1.25", "0", "0"),
    line("2026-06-01", "SELL", "670", "1", "1", "0", "0"),
  ].join("\n") + "\n");
  await page.getByText("2 valid rows ready to import.").waitFor();
  await shot(page, "p08-import-ready-1280.png", false);
  await page.getByRole("button", { name: "Import 2 Transactions" }).click();
  await page.getByText("2 transactions imported successfully.").waitFor();
  await shot(page, "p09-import-done-1280.png", false);
  await page.keyboard.press("Escape");
  // Clicking while its backdrop fades makes Playwright retry and scroll, which moves later shots.
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await rows(page).nth(4).waitFor();

  // 5. Export: file name and exact bytes.
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).click()]);
  check("export file name", download.suggestedFilename() === `cspx-transactions-${new Date().toISOString().slice(0, 10)}.csv`);
  await download.saveAs(path.join(evidence, "p10-export.csv"));

  // 6. Delete: cancel keeps the row, confirm removes it.
  await shotBoth("p11-delete-dialog", async (p) => {
    await rows(p).nth(4).waitFor();
    await rows(p).first().getByRole("button", { name: "Delete transaction" }).click();
    await p.getByRole("alertdialog").waitFor();
  }, false);
  await phone.getByRole("button", { name: "Cancel" }).click();
  await phone.getByRole("alertdialog").waitFor({ state: "hidden" });
  check("cancel keeps the trade", (await rows(phone).count()) === 5);
  await page.context().setOffline(true);
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Deleting…" }).waitFor();
  await page.keyboard.press("Escape");
  check("a delete on its way can't be sent twice or cancelled",
    (await page.getByRole("button", { name: "Deleting…" }).isDisabled()) && (await page.getByRole("button", { name: "Cancel" }).isDisabled()));
  await page.context().setOffline(false);
  await page.getByRole("alertdialog").waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.querySelectorAll("main tbody tr").length === 4);
  check("confirm deletes the trade", true);

  // 7. Price override: Clear goes back to the live price, bad input is ignored.
  const input = page.getByPlaceholder("Override price...");
  await input.fill("abc");
  await page.keyboard.press("Enter");
  check("bad override ignored", (await page.getByText("override", { exact: true }).count()) === 1);
  await input.fill("720");
  await input.blur();
  await page.getByText("$720.00").first().waitFor();
  await page.getByRole("button", { name: "Clear" }).click();
  await page.getByText("override", { exact: true }).waitFor({ state: "detached" });
  check("Clear removes the override", (await input.inputValue()) === "");
  await input.fill("710");
  await page.keyboard.press("Enter");
  await page.getByText("$710.00").first().waitFor();
  await page.keyboard.press("Escape");
  await page.getByText("override", { exact: true }).waitFor({ state: "detached" });
  check("Escape clears the override, and the blur that follows doesn't bring it back", (await input.inputValue()) === "");
  await page.getByRole("button", { name: "Refresh price" }).click();

  // 8. Privacy mode, a loss, then dark mode.
  await shotBoth("p12-privacy", async (p) => {
    await openAtFixedPrice(p);
    await p.getByRole("button", { name: "Hide values" }).click();
    await rows(p).first().getByText("$****").first().waitFor();
  });
  for (const [p] of pages) {
    await p.getByRole("button", { name: "Show values" }).click();
    await p.getByRole("button", { name: "Hide values" }).waitFor();
    await p.mouse.move(0, 0);
  }
  await shotBoth("p13-loss", async (p) => {
    await p.getByPlaceholder("Override price...").fill("500");
    await p.keyboard.press("Enter");
    await p.getByText("$500.00").first().waitFor();
    await p.getByPlaceholder("Override price...").blur();
  });
  for (const [p] of pages) await p.evaluate(() => localStorage.setItem("theme", "dark"));
  await shotBoth("p14-dark", async (p) => {
    await openAtFixedPrice(p);
    await p.locator("html.dark").waitFor();
    await rows(p).nth(3).waitFor();
  });
  for (const [p] of pages) await p.evaluate(() => localStorage.setItem("theme", "light"));
}

// --- passkeys: add, sign in again, sign in, refuse and remove, with Chrome's simulated authenticator ---

const PASSKEYS_URL = `${origin}/dashboard/settings/passkeys`;
const TEST_EMAIL = `${username}@localhost`;

const convexCli = (...args) => exec("npx", ["convex", ...args]);

/** Moves every session's sign-in time, which is what the 10-minute limit reads. */
async function setSessionAge(minutes) {
  const { stdout } = await convexCli("data", "sessions", "--component", "auth", "--format", "jsonLines", "--limit", "1000");
  const createdAt = Date.now() - minutes * 60_000;
  const rows = stdout.split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line));
  const file = path.join(fs.mkdtempSync(path.join(require("os").tmpdir(), "verify-")), "sessions.json");
  fs.writeFileSync(file, JSON.stringify(rows.map((row) => ({ ...row, _creationTime: createdAt }))));
  await convexCli("import", "--component", "auth", "--table", "sessions", "--format", "jsonArray", "--replace", "--yes", file);
}

/** An empty platform authenticator, like Touch ID. `set` changes how it answers prompts. */
async function simulatedAuthenticator(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return {
    answers: (enabled) => cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled }),
    verifies: (isUserVerified) => cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified }),
    count: async () => (await cdp.send("WebAuthn.getCredentials", { authenticatorId })).credentials.length,
  };
}

/** GitHub without GitHub: its page sends the browser straight back, and the test user's session answers for it. */
async function fakeGithub(page) {
  await page.route("https://github.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: `<script>location.replace("${PASSKEYS_URL}?convexAuthCode=fake")</script>` }),
  );
  await page.route("**/auth/signin?**", (route) => {
    const body = route.request().postDataJSON();
    if (!body.path.includes("completeSignInWithGithub")) return route.continue();
    return route.continue({
      postData: JSON.stringify({ ...body, path: "auth:signInWithUsernamePassword", args: [{ username, password }] }),
    });
  });
}

/** From the Passkeys page, because the dashboard shows an error over the menu when the live price can't load. */
async function signOut(page) {
  await page.goto(PASSKEYS_URL, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Verify Statements/ }).click();
  await page.getByRole("menuitem", { name: /sign out|log out/i }).click();
  await page.waitForURL(`${origin}/sign-in`);
}

async function passkeys({ page, phone }) {
  const pages = [[page, 1280], [phone, 390]];
  const both = (name, ready) =>
    Promise.all(
      pages.map(async ([p, width]) => {
        await p.goto(PASSKEYS_URL, { waitUntil: "networkidle" });
        await ready(p);
        await shot(p, `${name}-${width}.png`, false);
      }),
    );
  const authenticator = await simulatedAuthenticator(page);
  const dialog = page.getByRole("dialog");
  const addPasskey = page.getByRole("button", { name: "Add passkey" });
  const again = dialog.getByText("Sign in again to continue");
  const passkeyButton = page.getByRole("button", { name: "Sign in with a passkey" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await setSessionAge(0);
  // The page forgets the old session once Convex has taken the request to end it.
  const replacedSessionEnds = async (way) => {
    await page.waitForFunction(() => sessionStorage.getItem("replacedSessionId") === null);
    check(`signing in again with ${way} ends the replaced session`, true);
  };

  // 1. Empty, then a name, a cancelled prompt and a passkey.
  await both("k01-empty", (p) => p.getByText("No passkeys yet").waitFor());
  await addPasskey.click();
  await dialog.getByLabel("Name").fill("Mac\u200bBook");
  await shot(page, "k02-name-1280.png", false);
  await phone.getByRole("button", { name: "Add passkey" }).click();
  await phone.getByRole("dialog").getByLabel("Name").waitFor();
  await shot(phone, "k02-name-390.png", false);
  await authenticator.answers(false);
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByText("Waiting for your browser…").waitFor();
  await shot(page, "k03-waiting-1280.png", false);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.getByText("Not added. The prompt closed or timed out.").waitFor();
  check("a cancelled prompt adds nothing", (await authenticator.count()) === 0);
  await shot(page, "k04-cancelled-1280.png", false);
  await authenticator.answers(true);
  await dialog.getByRole("button", { name: "Try again" }).click();
  await page.getByText("MacBook added. You can use it the next time you sign in.").waitFor();
  await dialog.waitFor({ state: "hidden" });
  check("a user with no passkey adds a first one", (await authenticator.count()) === 1);
  await shot(page, "k05-added-1280.png", false);

  // 2. One passkey per device.
  await addPasskey.click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByText("This device already has a passkey for this account.").waitFor();
  check("a second passkey on one device is refused", (await authenticator.count()) === 1);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "hidden" });

  // Slow or abandoned requests: they must not touch a dialog opened since.
  const removeDialog = page.getByRole("alertdialog");
  await page.context().setOffline(true);
  await addPasskey.click();
  await page.getByRole("button", { name: "Remove MacBook" }).click();
  await removeDialog.getByText("Remove MacBook?").waitFor();
  await page.context().setOffline(false);
  await page.waitForTimeout(3000);
  check("a late start doesn't replace the dialog", (await removeDialog.isVisible()) && !(await dialog.isVisible()));
  await removeDialog.getByRole("button", { name: "Cancel" }).click();
  await removeDialog.waitFor({ state: "hidden" });

  await addPasskey.click();
  await dialog.getByLabel("Name").waitFor();
  await page.evaluate(() => {
    const now = Date.now;
    window.restoreNow = () => (Date.now = now);
    Date.now = () => now() + 11 * 60_000;
  });
  await page.context().setOffline(true);
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByText("Waiting for your browser…").waitFor();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.getByText("Not added. The prompt closed or timed out.").waitFor({ timeout: 2000 });
  check("an old name dialog fetches new options, and Cancel works while it waits for them", true);
  await page.evaluate(() => window.restoreNow());
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.context().setOffline(false);
  await page.waitForTimeout(3000);
  check("a cancelled add stays closed", !(await dialog.isVisible()));

  // 3. After 10 minutes, adding and removing need a new sign-in: with the passkey, then with GitHub.
  await setSessionAge(11);
  await page.getByRole("button", { name: "Remove MacBook" }).click();
  await page.getByRole("alertdialog").getByText("Remove MacBook?").waitFor();
  await shot(page, "k06-remove-1280.png", false);
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await again.waitFor();
  check("removing with an old sign-in asks to sign in again", true);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "hidden" });
  await addPasskey.click();
  await again.waitFor();
  await page.getByRole("alertdialog").waitFor({ state: "hidden" });
  await shot(page, "k07-sign-in-again-1280.png", false);
  await Promise.all([page.waitForEvent("load"), passkeyButton.click()]);
  await addPasskey.click();
  await dialog.getByLabel("Name").waitFor();
  check("signing in again with the passkey unlocks adding", page.url() === PASSKEYS_URL);
  await replacedSessionEnds("passkey");
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await setSessionAge(11);
  await dialog.waitFor({ state: "hidden" });
  await addPasskey.click();
  await again.waitFor();
  await fakeGithub(page);
  const signedIn = page.waitForResponse((response) => response.url().includes("/auth/signin"));
  await dialog.getByRole("button", { name: "Sign in with GitHub" }).click();
  await page.waitForURL(`${PASSKEYS_URL}?convexAuthCode=fake`);
  await signedIn;
  await page.waitForURL(PASSKEYS_URL);
  await page.getByText("MacBook", { exact: true }).waitFor();
  await addPasskey.click();
  await dialog.getByLabel("Name").waitFor();
  check("signing in again with GitHub returns here and unlocks adding", page.url() === PASSKEYS_URL);
  await replacedSessionEnds("GitHub");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "hidden" });

  // 4. Dark mode and the mobile menu.
  for (const [p] of pages) await p.evaluate(() => localStorage.setItem("theme", "dark"));
  await both("k08-dark", (p) => p.getByText("MacBook", { exact: true }).waitFor());
  for (const [p] of pages) await p.evaluate(() => localStorage.setItem("theme", "light"));
  await both("k09-list", (p) => p.getByText("MacBook", { exact: true }).waitFor());
  await phone.getByRole("button", { name: "Toggle Sidebar" }).first().click();
  await phone.locator('[data-mobile="true"]').getByText("Passkeys", { exact: true }).waitFor();
  await shot(phone, "k10-mobile-menu-390.png", false);

  // 5. Sign in with the passkey: a failed check, then a good one that lasts a reload.
  await signOut(page);
  await page.goto(`${origin}/sign-in`, { waitUntil: "networkidle" });
  await passkeyButton.and(page.locator(":enabled")).waitFor();
  await shot(page, "k11-sign-in-1280.png", false);
  const guest = await (await page.context().browser().newContext({ viewport: MOBILE, isMobile: true })).newPage();
  await guest.goto(`${origin}/sign-in`, { waitUntil: "networkidle" });
  await guest.getByRole("button", { name: "Sign in with a passkey" }).and(guest.locator(":enabled")).waitFor();
  await shot(guest, "k11-sign-in-390.png", false);
  await authenticator.verifies(false);
  await passkeyButton.click();
  await page.getByText("Not signed in. The prompt closed or timed out.").waitFor();
  check("a failed fingerprint leaves GitHub usable", await page.getByRole("button", { name: "Sign in with GitHub" }).isEnabled());
  await authenticator.verifies(true);
  await passkeyButton.click();
  await page.waitForURL(`${origin}/dashboard`);
  await page.reload({ waitUntil: "networkidle" });
  check("a passkey signs in without a username, and the session survives a reload", page.url() === `${origin}/dashboard`);

  // 6. The allowed account changes: its old passkeys stop working.
  await signOut(page);
  await convexCli("env", "set", "ALLOWED_GITHUB_LOGIN", "someone-else@localhost");
  await passkeyButton.click();
  await page.getByText("Unauthorized: this application is private.").waitFor();
  check("a passkey of an account that is no longer allowed is refused", page.url() === `${origin}/sign-in`);
  await convexCli("env", "set", "ALLOWED_GITHUB_LOGIN", TEST_EMAIL);

  // 7. Remove the only passkey, then try it.
  await passkeyButton.click();
  await page.waitForURL(`${origin}/dashboard`);
  await page.goto(PASSKEYS_URL, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Remove MacBook" }).click();
  await page.context().setOffline(true);
  await removeDialog.getByRole("button", { name: "Remove" }).click();
  await page.waitForTimeout(500);
  check("a removal on its way can't be cancelled", await removeDialog.getByRole("button", { name: "Cancel" }).isDisabled());
  await page.context().setOffline(false);
  await page.getByText("No passkeys yet").waitFor();
  await signOut(page);
  await passkeyButton.click();
  await page.getByText("That passkey was removed from this account. Sign in with GitHub instead.").waitFor();
  check("a removed passkey can't sign in", page.url() === `${origin}/sign-in`);
  await shot(page, "k12-removed-passkey-1280.png", false);

  // 8. Any other address: no passkey button, and Settings says where to go.
  await convexCli("env", "set", "PASSKEY_ORIGIN", "https://passkeys.example/");
  await passkeyButton.waitFor({ state: "hidden" });
  check("another address offers GitHub only", await page.getByRole("button", { name: "Sign in with GitHub" }).isVisible());
  await phone.goto(PASSKEYS_URL, { waitUntil: "networkidle" });
  await phone.getByText("Passkeys can only be added at https://passkeys.example.").waitFor();
  check("another address can't add a passkey", await phone.getByRole("button", { name: "Add passkey" }).isDisabled());
  const unexpected = errors.filter((message) => !message.includes("prices:fetchCspxPrice"));
  check("no page errors", unexpected.length === 0, unexpected);
}

/** Runs the passkeys drive with the test user as the allowed account, then puts the settings back. */
async function passkeysDrive(pair) {
  await empty(["passkeys", "handles", "challenges"], "authPasskey");
  const { stdout } = await convexCli("env", "get", "ALLOWED_GITHUB_LOGIN");
  try {
    await convexCli("env", "set", "ALLOWED_GITHUB_LOGIN", TEST_EMAIL);
    await passkeys(pair);
  } finally {
    await convexCli("env", "set", "ALLOWED_GITHUB_LOGIN", stdout.trim());
    await convexCli("env", "remove", "PASSKEY_ORIGIN");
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

/** Empties tables on the local deployment. drive.sh has checked that it is the anonymous one. */
async function empty(tables, component) {
  const file = path.join(fs.mkdtempSync(path.join(require("os").tmpdir(), "verify-")), "empty.json");
  fs.writeFileSync(file, "[]");
  await Promise.all(
    tables.map((table) => exec("npx", ["convex", "import", "--table", table, "--format", "jsonArray", "--replace", "--yes", ...(component ? ["--component", component] : []), file])),
  );
  console.log(`emptied ${tables.join(", ")} on the local deployment`);
}

const TRADE_TABLES = ["transactions"];
const STATEMENT_TABLES = ["spendRows", "statements", "merchantRules", "cards"];
const DRIVES = {
  keys: async (pair) => (await empty(["apiKeys"]), keys(pair)),
  spending: async (pair) => (await empty(STATEMENT_TABLES), spending(pair)),
  transactions: async (pair) => (await empty(STATEMENT_TABLES), transactions(pair)),
  portfolio: async (pair) => (await empty(TRADE_TABLES), portfolio(pair)),
  passkeys: passkeysDrive,
};

/** Every drive. Trades and statements use separate tables, so they run side by side. */
async function all(browser) {
  const [trades, statements] = await Promise.all([signedInPair(browser, "trades"), signedInPair(browser, "statements")]);
  // First, while no other drive is adding keys to the list it shoots.
  await DRIVES.keys(trades);
  await Promise.all([
    DRIVES.portfolio(trades)
      .then(() => mcp("mcp-snapshot.cjs", trades.page)),
    DRIVES.spending(statements)
      .then(() => DRIVES.transactions(statements))
      .then(() => mcp("mcp-statements.cjs", statements.page)),
  ]);
}

/** Runs one of the MCP drives as the page's user. */
async function mcp(script, page) {
  const run = exec(process.execPath, [path.join(__dirname, script), evidence], {
    env: { ...process.env, TEST_ACCESS_TOKEN: await accessToken(page) },
  });
  const { stdout } = await run.catch((error) => error);
  console.log(stdout.trimEnd());
  await run;
}

(async () => {
  fs.mkdirSync(evidence, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    if (mode === "signed-in") await signedIn(browser);
    else if (mode === "refused") await refused(browser);
    else if (mode === "all") await all(browser);
    else if (mode in DRIVES) await DRIVES[mode](await signedInPair(browser, mode === "passkeys" ? "passkeys" : "trades"));
    else throw new Error(`usage: drive-ui.cjs signed-in|refused|all|${Object.keys(DRIVES).join("|")} [outDir]`);
  } finally {
    await saveSessions();
    await browser.close();
  }
})().catch((error) => {
  console.error(`FAIL drive-ui ${mode}: ${error.message}`);
  process.exit(1);
});
