/**
 * Playwright drive for the signed-in app. Screenshots go to
 * $VERIFY_STATEMENTS_EVIDENCE (default /tmp/verify-statements) only.
 *
 *   node drive-ui.cjs signed-in   shots 01-05, fails unless /dashboard renders signed in
 *   node drive-ui.cjs refused     flag off: test sign-in refused, shot 06 + JSON log
 *   node drive-ui.cjs keys [dir]  AI access dialog: scope picker at 1280 and 390, Read only badge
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
    else throw new Error("usage: drive-ui.cjs signed-in|refused|keys [outDir]");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(`FAIL drive-ui ${mode}: ${error.message}`);
  process.exit(1);
});
