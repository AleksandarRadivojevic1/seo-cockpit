import { describe, expect, it } from "vitest";

import { defaultMessage, normalizePhone, whatsappLink } from "../lib/leadMessage";

describe("normalizePhone", () => {
  it.each([
    ["064 123 4567", "381641234567"],
    ["064/123-4567", "381641234567"],
    ["+381 64 123 4567", "381641234567"],
    ["00381641234567", "381641234567"],
    ["64 123 4567", "381641234567"],
    ["381641234567", "381641234567"],
    ["+49 151 2345 6789", "4915123456789"],
  ])("%s -> %s", (raw, want) => expect(normalizePhone(raw)).toBe(want));

  it.each(["", "   ", "abc", "064 12", "+0 123 4567 890", "064 123 4567 ext 5", "1".repeat(16)])(
    "rejects %j",
    (raw) => expect(normalizePhone(raw)).toBeNull(),
  );
});

describe("defaultMessage", () => {
  const base = { business: "Salon Lepota", contactName: "Marija", source: "Google Maps", sender: "" };

  it("is Serbian and offers a free demo within 24 hours", () => {
    const text = defaultMessage(base);
    expect(text).toContain("Dobar dan, Marija.");
    expect(text).toContain("Naišao sam na Salon Lepota na Google mapama.");
    expect(text).toContain("besplatno");
    expect(text).toContain("24 sata");
    expect(text).toContain("neću Vas dalje uznemiravati");
  });

  it("adapts to a missing name, another source and a sender", () => {
    const text = defaultMessage({ ...base, contactName: "", source: "Referral", sender: "Aleksandar iz Deimosa" });
    expect(text.startsWith("Dobar dan. Ja sam Aleksandar iz Deimosa. Javljam Vam se u vezi sa Salon Lepota.")).toBe(true);
  });
});

describe("whatsappLink", () => {
  it("is a wa.me link with the text percent-encoded", () => {
    const link = whatsappLink("064 123 4567", "Dobar dan & šta ima?\nDrugi red");
    expect(link).toBe(
      `https://wa.me/381641234567?text=${encodeURIComponent("Dobar dan & šta ima?\nDrugi red")}`,
    );
    expect(new URL(link!).searchParams.get("text")).toBe("Dobar dan & šta ima?\nDrugi red");
  });

  it("is null without a usable phone", () => {
    expect(whatsappLink("", "x")).toBeNull();
    expect(whatsappLink("nope", "x")).toBeNull();
  });
});
