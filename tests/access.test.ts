import { describe, expect, it } from "vitest";
import { accountEmail, checkAccount, isAllowedEmail, loginErrorMessage } from "@/lib/access";

describe("isAllowedEmail", () => {
  it("accepts the corporate domains and the listed addresses, in any case", () => {
    expect(isAllowedEmail("persona@somllar.cat")).toBe(true);
    expect(isAllowedEmail("Persona@ProHabitatge.org")).toBe(true);
    expect(isAllowedEmail("secretariadq@gmail.com")).toBe(true);
  });

  it("rejects other domains, look-alike domains and empty values", () => {
    expect(isAllowedEmail("persona@outlook.com")).toBe(false);
    expect(isAllowedEmail("persona@somllar.cat.example.com")).toBe(false);
    expect(isAllowedEmail("persona@notsomllar.cat")).toBe(false);
    expect(isAllowedEmail("")).toBe(false);
    expect(isAllowedEmail(null)).toBe(false);
  });
});

describe("accountEmail", () => {
  it("uses the user's e-mail, or the provider's when Microsoft leaves it empty", () => {
    expect(accountEmail({ email: "A@somllar.cat" })).toBe("a@somllar.cat");
    expect(accountEmail({ email: null, providerData: [{ email: null }, { email: "B@prohabitatge.org" }] })).toBe("b@prohabitatge.org");
    expect(accountEmail({ email: null, providerData: [] })).toBe("");
    expect(accountEmail(null)).toBe("");
  });
});

describe("checkAccount", () => {
  it("lets in corporate accounts with the e-mail on the user", () => {
    expect(checkAccount({ email: "a@somllar.cat" })).toEqual({ ok: true });
  });

  it("turns away other domains", () => {
    expect(checkAccount({ email: "a@outlook.com" })).toEqual({ ok: false, email: "a@outlook.com", motiu: "domini" });
  });

  it("turns away accounts whose e-mail is only in the provider data (the Firestore rules can't see it)", () => {
    expect(checkAccount({ email: null, providerData: [{ email: "b@prohabitatge.org" }] }))
      .toEqual({ ok: false, email: "b@prohabitatge.org", motiu: "sense_correu" });
  });
});

describe("loginErrorMessage", () => {
  it("stays silent when the person closes the window", () => {
    expect(loginErrorMessage("auth/popup-closed-by-user", "microsoft")).toBeNull();
  });

  it("names the provider that is not enabled yet", () => {
    expect(loginErrorMessage("auth/operation-not-allowed", "microsoft")).toContain("Microsoft");
  });

  it("points to the other button when the e-mail already uses another method", () => {
    expect(loginErrorMessage("auth/account-exists-with-different-credential", "microsoft")).toContain("Google");
    expect(loginErrorMessage("auth/account-exists-with-different-credential", "google")).toContain("Microsoft");
  });

  it("falls back to the original message", () => {
    expect(loginErrorMessage("auth/something-else", "google", "Detall")).toBe("Detall");
  });
});

describe("vinculació de Microsoft", () => {
  it("detecta si el compte ja té Microsoft", async () => {
    const { hasProvider } = await import("@/lib/access");
    expect(hasProvider({ providerData: [{ providerId: "google.com" }] }, "microsoft.com")).toBe(false);
    expect(hasProvider({ providerData: [{ providerId: "google.com" }, { providerId: "microsoft.com" }] }, "microsoft.com")).toBe(true);
    expect(hasProvider(null, "microsoft.com")).toBe(false);
  });
  it("dona missatges comprensibles per als errors de vinculació", async () => {
    const { linkMicrosoftErrorMessage } = await import("@/lib/access");
    expect(linkMicrosoftErrorMessage("auth/popup-closed-by-user")).toBeNull();
    expect(linkMicrosoftErrorMessage("auth/credential-already-in-use")).toMatch(/ja està associat a un altre usuari/);
    expect(linkMicrosoftErrorMessage("auth/provider-already-linked")).toMatch(/ja té Microsoft vinculat/);
    expect(linkMicrosoftErrorMessage("auth/unknown", "detall")).toBe("detall");
  });
});
