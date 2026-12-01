import { type Browser, expect, type Page, test } from "@playwright/test";
import { USER } from "./daten.ts";
import { authenticatorPruefen } from "./authenticator.ts";
import { axeVerstoesse, einrichten, gehe } from "./einrichtung.ts";

// Der zweite Test baut auf dem neuen Passwort des ersten auf
test.describe.configure({ mode: "serial" });

const NEUES_PASSWORT = "mein-neues-e2e-passwort";

/**
 * Eigener Browser mit eigenem virtuellen Authenticator, also ein eigenes Gerät mit eigenem Passkey. Mit eigener
 * Client-Adresse, sonst greift nach dem ersten Test die Begrenzung auf drei Anmeldeversuche in zehn Sekunden.
 */
async function geraet(browser: Browser, baseURL: string | undefined, adresse: string) {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": adresse } });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true },
  });
  return { context, page };
}

async function anmelden(page: Page, password: string) {
  await gehe(page, "/login");
  await page.getByRole("button", { name: "Passwort verwenden" }).click();
  await page.getByLabel("E-Mail").fill(USER.email);
  await page.getByLabel("Passwort", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Mit Passwort anmelden" }).click();
}

async function mitPasskeyAnmelden(page: Page) {
  await page.getByRole("button", { name: "Mit Passkey anmelden" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("Authenticator schützt die Passwort-Anmeldung, Passkeys melden ohne zweiten Schritt an", async ({ page, browser, baseURL }) => {
  await einrichten(page);
  const second = await browser.newContext({ baseURL });
  try {
    const otherPage = await second.newPage();
    await anmelden(otherPage, USER.password);
    await expect(otherPage).not.toHaveURL(/\/login/);

    // Virtueller Chromium-Authenticator, damit Registrierung und Anmeldung die WebAuthn-Prüfung durchlaufen.
    // https://chromedevtools.github.io/devtools-protocol/tot/WebAuthn/
    const cdp = await second.newCDPSession(otherPage);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true },
    });
    await gehe(otherPage, "/einstellungen?bereich=sicherheit");
    const passkeys = otherPage.getByRole("region", { name: "Passkeys" });
    await passkeys.getByRole("button", { name: "Passkey hinzufügen" }).click();
    await expect(passkeys.getByText("Passkey hinzugefügt.")).toBeVisible();
    await second.clearCookies();
    await gehe(otherPage, "/login");
    await mitPasskeyAnmelden(otherPage);

    await gehe(page, "/einstellungen?bereich=sicherheit");
    const card = page.getByRole("region", { name: "Passwort ändern" });
    const newPassword = NEUES_PASSWORT;
    await card.getByLabel("Bisheriges Passwort").fill("ein-falsches-passwort");
    await card.getByLabel("Neues Passwort", { exact: true }).fill(newPassword);
    await card.getByLabel("Neues Passwort bestätigen").fill(newPassword);
    await card.getByRole("button", { name: "Passwort ändern" }).click();
    await expect(card.getByRole("alert")).toHaveText("Das bisherige Passwort stimmt nicht.");

    await card.getByLabel("Bisheriges Passwort").fill(USER.password);
    await card.getByLabel("Neues Passwort bestätigen").fill("abweichendes-e2e-passwort");
    await card.getByRole("button", { name: "Passwort ändern" }).click();
    await expect(card.getByRole("alert")).toHaveText("Die neuen Passwörter stimmen nicht überein.");

    await card.getByLabel("Neues Passwort bestätigen").fill(newPassword);
    await card.getByRole("button", { name: "Passwort ändern" }).click();
    await expect(page).toHaveURL(/\/login/);
    await gehe(page, "/einstellungen?bereich=sicherheit");
    await expect(page).toHaveURL(/\/login/);

    await gehe(otherPage, "/einstellungen?bereich=sicherheit");
    await expect(otherPage).toHaveURL(/\/login/);
    await mitPasskeyAnmelden(otherPage);

    await cdp.send("WebAuthn.disable");
    await second.clearCookies();
    await anmelden(otherPage, USER.password);
    await expect(otherPage.getByRole("alert")).toBeVisible();
    await anmelden(otherPage, newPassword);
    await expect(otherPage).not.toHaveURL(/\/login/);
    await authenticatorPruefen(otherPage, newPassword);
  } finally {
    await second.close();
  }
});

test("Nur mit Passkey anmelden: ab zwei Passkeys, meldet überall ab, Passwort abgelehnt wie ein falsches (#2280)", async ({ browser, baseURL }) => {
  const laptop = await geraet(browser, baseURL, "192.0.2.10");
  const handy = await geraet(browser, baseURL, "192.0.2.11");
  // Ohne Passkey: In den beiden Geräten wählt das Autofill im Feld E-Mail den Passkey von selbst
  const fremd = await browser.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": "192.0.2.12" } });
  try {
    const { page } = laptop;
    await anmelden(page, NEUES_PASSWORT);
    await expect(page).not.toHaveURL(/\/login/);
    await gehe(page, "/einstellungen?bereich=sicherheit");
    const passkeys = page.getByRole("region", { name: "Passkeys" });
    // Die Passkeys aus dem ersten Test liegen auf Geräten, die es nicht mehr gibt
    let anzahl = await passkeys.getByRole("button", { name: "Entfernen" }).count();
    while (anzahl > 0) {
      await passkeys.getByRole("button", { name: "Entfernen" }).first().click();
      await page.getByRole("dialog").getByRole("button", { name: "Entfernen" }).click();
      anzahl -= 1;
      await expect(passkeys.getByRole("button", { name: "Entfernen" })).toHaveCount(anzahl);
    }
    const nurPasskey = passkeys.getByRole("button", { name: "Nur mit Passkey anmelden" });
    await expect(nurPasskey).toBeDisabled();
    await expect(nurPasskey).toHaveAccessibleDescription(/Lege zwei Passkeys an/);
    await passkeys.getByRole("button", { name: "Passkey hinzufügen" }).click();
    await expect(passkeys.getByText("Passkey hinzugefügt.")).toBeVisible();
    await expect(nurPasskey).toHaveAccessibleDescription(/Lege einen weiteren Passkey an/);

    await anmelden(handy.page, NEUES_PASSWORT);
    await expect(handy.page).not.toHaveURL(/\/login/);
    await gehe(handy.page, "/einstellungen?bereich=sicherheit");
    await handy.page.getByRole("region", { name: "Passkeys" }).getByRole("button", { name: "Passkey hinzufügen" }).click();
    await expect(handy.page.getByText("Passkey hinzugefügt.")).toBeVisible();

    await gehe(page, "/einstellungen?bereich=sicherheit");
    await expect(nurPasskey).toBeEnabled();
    expect(await axeVerstoesse(page), "Sicherheit, Passwort offen").toEqual([]);
    await nurPasskey.click();
    const dialog = page.getByRole("dialog", { name: "Nur mit Passkey anmelden?" });
    await expect(dialog).toContainText("auf allen Geräten abgemeldet");
    await expect(dialog).toContainText("local-owner.ts");
    await dialog.getByRole("button", { name: "Passwort abschalten" }).click();
    await expect(page).toHaveURL(/\/login/);
    await gehe(handy.page, "/einstellungen?bereich=sicherheit");
    await expect(handy.page).toHaveURL(/\/login/);

    // Das richtige Passwort gibt keine Sitzung, und die Meldung gleicht der beim falschen
    const passwortSeite = await fremd.newPage();
    await anmelden(passwortSeite, "ein-falsches-passwort");
    const falsch = await passwortSeite.getByRole("alert").textContent();
    await anmelden(passwortSeite, NEUES_PASSWORT);
    await expect(passwortSeite.getByRole("alert")).toHaveText(falsch!);
    await gehe(passwortSeite, "/einstellungen?bereich=sicherheit");
    await expect(passwortSeite).toHaveURL(/\/login/);
    await gehe(page, "/login");
    await mitPasskeyAnmelden(page);

    await gehe(page, "/einstellungen?bereich=sicherheit");
    await expect(passkeys).toContainText("Abgeschaltet: Du meldest dich nur mit Passkey an.");
    await expect(passkeys).toContainText("Solange du dich nur mit Passkey anmeldest, bleiben mindestens zwei Passkeys.");
    await expect(passkeys.getByRole("button", { name: "Entfernen" })).toHaveCount(0);
    expect(await axeVerstoesse(page), "Sicherheit, nur Passkey").toEqual([]);
    await passkeys.getByRole("button", { name: "Passwort wieder zulassen" }).click();
    await expect(passkeys.getByText("Die Anmeldung mit Passwort geht wieder.")).toBeVisible();
    await expect(passkeys.getByRole("button", { name: "Entfernen" })).toHaveCount(2);

    await anmelden(passwortSeite, NEUES_PASSWORT);
    await expect(passwortSeite).not.toHaveURL(/\/login/);
  } finally {
    await laptop.context.close();
    await handy.context.close();
    await fremd.close();
  }
});

test("Link für neues Passwort: der Inhaber erzeugt ihn, die Steuerberatung setzt damit ein Passwort (#2300)", async ({ browser, baseURL }) => {
  const kanzlei = { name: "Kanzlei Link", email: "kanzlei-link@example.com", password: "kanzlei-altes-passwort" };
  const neuesKanzleiPasswort = "kanzlei-neues-passwort";
  const inhaber = await browser.newContext({
    baseURL,
    extraHTTPHeaders: { "x-forwarded-for": "192.0.2.20" },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const stb = await browser.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": "192.0.2.21" } });
  const fremd = await browser.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": "192.0.2.22" } });
  try {
    const owner = await inhaber.newPage();
    await anmelden(owner, NEUES_PASSWORT);
    await expect(owner).not.toHaveURL(/\/login/);
    await gehe(owner, "/einstellungen?bereich=sicherheit");
    await owner.getByLabel("Bezeichnung").fill(kanzlei.name);
    await owner.getByRole("button", { name: "Einladungslink erzeugen" }).click();
    const einladung = await owner.getByRole("textbox", { name: /Einladungslink für/ }).inputValue();
    const kanzleiSeite = await stb.newPage();
    await gehe(kanzleiSeite, einladung);
    await kanzleiSeite.getByLabel("Name").fill(kanzlei.name);
    await kanzleiSeite.getByLabel("E-Mail").fill(kanzlei.email);
    await kanzleiSeite.getByLabel("Passwort").fill(kanzlei.password);
    await kanzleiSeite.getByRole("button", { name: "Zugang anlegen" }).click();
    await kanzleiSeite.getByRole("link", { name: "Später" }).click();
    await kanzleiSeite.waitForURL(/\/steuerberatung$/);

    // Per Tastatur: Enter auf „⋯“ öffnet das Menü mit dem Fokus auf dem ersten Punkt, Enter darauf erzeugt den Link, danach
    // hat das Feld mit dem Link den Fokus
    await gehe(owner, "/einstellungen?bereich=sicherheit");
    const zeile = owner.locator(".history-row", { hasText: kanzlei.email }).filter({ hasText: "Steuerberatung" });
    await expect(owner.locator(".history-row", { hasText: USER.email }).getByRole("button", { name: /Aktionen für/ })).toHaveCount(0);
    const menue = zeile.getByRole("button", { name: `Aktionen für ${kanzlei.name}` });
    const neuerLink = zeile.getByRole("menuitem", { name: "Link für neues Passwort" });
    await menue.focus();
    await owner.keyboard.press("Enter");
    await expect(neuerLink).toBeFocused();
    expect(await axeVerstoesse(owner), "Zugänge mit offenem Menü").toEqual([]);
    await expect(zeile.getByRole("menuitem")).toHaveText(["Link für neues Passwort", "Sperren", "Entfernen"]);
    await owner.keyboard.press("Enter");
    const feld = zeile.getByRole("textbox", { name: `Link für ein neues Passwort für ${kanzlei.name}` });
    await expect(feld).toBeFocused();
    await expect(feld).toHaveValue(/\/passwort-neu\/[\w-]{43}$/);
    await expect(feld).toHaveAccessibleDescription(/^Wird nur jetzt angezeigt, gültig bis .*Ein neuer Link ersetzt ihn\.$/);
    const link = await feld.inputValue();
    expect(await axeVerstoesse(owner), "Zugänge mit neuem Link").toEqual([]);
    // Tab aus dem Feld trifft „Link kopieren“, nicht „Zurückziehen“; kopiert wird mit Ansage
    await owner.keyboard.press("Tab");
    const kopieren = zeile.getByRole("button", { name: "Link kopieren" });
    await expect(kopieren).toBeFocused();
    await owner.keyboard.press("Enter");
    await expect(zeile.getByRole("button", { name: "Kopiert" })).toBeVisible();
    await expect(zeile.getByRole("status")).toHaveText("Link kopiert.");
    expect(await owner.evaluate(() => navigator.clipboard.readText())).toBe(link);

    // Ein zweiter Link macht den ersten ungültig, „Kopiert“ gilt nicht für ihn; Zurückziehen entwertet auch den zweiten,
    // der Fokus geht zurück auf „⋯“
    await menue.click();
    await neuerLink.click();
    await expect(feld).not.toHaveValue(link);
    await expect(kopieren).toBeVisible();
    await expect(zeile.getByRole("status")).toHaveText("");
    const zweiter = await feld.inputValue();
    await zeile.getByRole("button", { name: `Link für ${kanzlei.name} zurückziehen` }).click();
    await expect(owner.getByText(`Link für ${kanzlei.name} zurückgezogen.`)).toBeVisible();
    await expect(menue).toBeFocused();
    await expect(feld).toHaveCount(0);
    const neuSeite = await fremd.newPage();
    for (const ungueltig of [link, zweiter]) {
      await gehe(neuSeite, ungueltig);
      await expect(neuSeite.getByRole("heading", { name: "Link ungültig" })).toBeVisible();
    }

    // Dritter Link: offen nach dem Neuladen, nur noch mit Frist
    await menue.click();
    await neuerLink.click();
    const dritter = await feld.inputValue();
    await owner.reload();
    await expect(zeile).toContainText("Link für neues Passwort offen");
    await menue.click();
    await expect(neuerLink).toHaveAccessibleDescription(/^gültig bis .*; ein neuer Link ersetzt ihn\.$/);
    await owner.keyboard.press("Escape");
    await expect(menue).toBeFocused();
    await expect(feld).toHaveCount(0);

    // Die Steuerberatung setzt das Passwort, am Handy im dunklen Modus
    await neuSeite.setViewportSize({ width: 375, height: 812 });
    await neuSeite.addInitScript(() => localStorage.setItem("haben-modus", "dunkel"));
    await gehe(neuSeite, dritter);
    await expect(neuSeite.getByRole("heading", { name: "Neues Passwort" })).toBeVisible();
    await expect(neuSeite.locator(".auth-card")).toContainText(kanzlei.email);
    expect(await axeVerstoesse(neuSeite), "Neues Passwort").toEqual([]);
    await neuSeite.getByRole("button", { name: "Passwort setzen" }).click();
    await expect(neuSeite.getByLabel("Neues Passwort", { exact: true })).toBeFocused();
    await expect(neuSeite.getByLabel("Neues Passwort", { exact: true })).toHaveAccessibleDescription("Mindestens 12 Zeichen Gib ein neues Passwort ein.");
    await neuSeite.getByLabel("Neues Passwort", { exact: true }).fill(neuesKanzleiPasswort);
    await neuSeite.getByRole("button", { name: "Passwort setzen" }).click();
    await expect(neuSeite.getByLabel("Neues Passwort bestätigen")).toHaveAccessibleDescription("Gib das neue Passwort noch einmal ein.");
    await neuSeite.getByLabel("Neues Passwort bestätigen").fill("etwas-anderes-passwort");
    await neuSeite.getByRole("button", { name: "Passwort setzen" }).click();
    await expect(neuSeite.getByLabel("Neues Passwort bestätigen")).toHaveAccessibleDescription("Die beiden Passwörter stimmen nicht überein.");
    expect(await axeVerstoesse(neuSeite), "Neues Passwort mit Fehlern").toEqual([]);
    await neuSeite.getByLabel("Neues Passwort bestätigen").fill(neuesKanzleiPasswort);
    await neuSeite.getByRole("button", { name: "Passwort setzen" }).click();
    // Formular und Knopf sind weg: Der Fokus steht auf dem Ergebnis, nicht auf body
    await expect(neuSeite.getByRole("heading", { name: "Passwort gesetzt" })).toBeFocused();
    expect(await axeVerstoesse(neuSeite), "Passwort gesetzt").toEqual([]);

    // Die bisherige Sitzung der Kanzlei ist beendet, das alte Passwort gilt nicht mehr, das neue schon
    await gehe(kanzleiSeite, "/steuerberatung");
    await expect(kanzleiSeite).toHaveURL(/\/login/);
    await neuSeite.getByRole("link", { name: "Zur Anmeldung" }).click();
    await neuSeite.waitForURL(/\/login$/);
    const kanzleiAnmelden = async (password: string) => {
      await gehe(neuSeite, "/login");
      await neuSeite.getByRole("button", { name: "Passwort verwenden" }).click();
      await neuSeite.getByLabel("E-Mail").fill(kanzlei.email);
      await neuSeite.getByLabel("Passwort", { exact: true }).fill(password);
      await neuSeite.getByRole("button", { name: "Mit Passwort anmelden" }).click();
    };
    await kanzleiAnmelden(kanzlei.password);
    await expect(neuSeite.getByRole("alert")).toBeVisible();
    await kanzleiAnmelden(neuesKanzleiPasswort);
    await neuSeite.waitForURL(/\/steuerberatung$/);

    // Ohne Zwischenablage (http:// im Heimnetz): Feld markiert, Satz zum Kopieren von Hand
    const ohne = await browser.newContext({ baseURL, storageState: await inhaber.storageState() });
    await ohne.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: undefined });
      document.execCommand = () => false;
    });
    const ohnePage = await ohne.newPage();
    await gehe(ohnePage, "/einstellungen?bereich=sicherheit");
    const ohneZeile = ohnePage.locator(".history-row", { hasText: kanzlei.email }).filter({ hasText: "Steuerberatung" });
    await ohneZeile.getByRole("button", { name: `Aktionen für ${kanzlei.name}` }).click();
    await ohneZeile.getByRole("menuitem", { name: "Link für neues Passwort" }).click();
    await ohneZeile.getByRole("button", { name: "Link kopieren" }).click();
    await expect(ohneZeile.getByRole("status")).toHaveText(
      "Der Browser lässt nicht in die Zwischenablage schreiben. Der Link ist markiert; kopiere ihn von Hand.",
    );
    await expect(ohneZeile.getByRole("textbox", { name: `Link für ein neues Passwort für ${kanzlei.name}` })).toBeFocused();
    await ohneZeile.getByRole("button", { name: `Link für ${kanzlei.name} zurückziehen` }).click();
    await expect(ohneZeile).not.toContainText("Link für neues Passwort offen");
    await ohne.close();

    // Sperren zieht einen offenen Link zurück, nach dem Freigeben steht er nicht wieder da (Thomas)
    await menue.click();
    await neuerLink.click();
    const vierter = await feld.inputValue();
    await menue.click();
    await zeile.getByRole("menuitem", { name: "Sperren" }).click();
    await expect(zeile).toContainText("Gesperrt");
    await expect(feld).toHaveCount(0);
    await expect(zeile).not.toContainText("Link für neues Passwort offen");
    await menue.click();
    await expect(zeile.getByRole("menuitem")).toHaveText(["Freigeben", "Entfernen"]);
    await zeile.getByRole("menuitem", { name: "Freigeben" }).click();
    await expect(zeile).not.toContainText("Gesperrt");
    await expect(zeile).not.toContainText("Link für neues Passwort offen");
    // Auch der eben erzeugte, beim Sperren zurückgezogene Link steht nach dem Freigeben nicht wieder zum Kopieren da
    await expect(feld).toHaveCount(0);
    await expect(zeile.getByRole("button", { name: `Link für ${kanzlei.name} zurückziehen` })).toHaveCount(0);
    await gehe(kanzleiSeite, vierter);
    await expect(kanzleiSeite.getByRole("heading", { name: "Link ungültig" })).toBeVisible();

    // Der Link gilt nur einmal
    await gehe(kanzleiSeite, dritter);
    await expect(kanzleiSeite.getByRole("heading", { name: "Link ungültig" })).toBeVisible();
    await owner.reload();
    await expect(zeile).not.toContainText("Link für neues Passwort offen");
  } finally {
    await inhaber.close();
    await stb.close();
    await fremd.close();
  }
});
