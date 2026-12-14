/**
 * The outreach message draft and its WhatsApp click-to-chat link.
 *
 * Pure functions only, no I/O: this module is also imported by the client
 * component that rebuilds the link as the draft is edited. Nothing in the
 * leads module sends a message. The link is a plain URL the operator opens
 * and sends from their own WhatsApp.
 */

const DEFAULT_COUNTRY_CODE = "381"; // Serbia

/**
 * A phone number as the digits-only international form wa.me wants, or null
 * when it can't be one. Local Serbian numbers (`064 123 4567`, `64 123 4567`)
 * get +381; `+` and `00` prefixes are read as an explicit country code.
 */
export function normalizePhone(raw: string, countryCode: string = DEFAULT_COUNTRY_CODE): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/[^\d\s()+./-]/.test(trimmed)) return null;
  let digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+")) {
    // already international
  } else if (digits.startsWith("00")) {
    digits = digits.slice(2);
  } else if (digits.startsWith("0")) {
    digits = countryCode + digits.slice(1);
  } else if (digits.length <= 9) {
    digits = countryCode + digits;
  }
  return digits.length >= 8 && digits.length <= 15 && !digits.startsWith("0") ? digits : null;
}

export interface MessageInput {
  business: string;
  contactName: string;
  source: string;
  /** Who is writing, e.g. "Aleksandar iz Deimos agencije". Empty: no intro line. */
  sender: string;
}

/**
 * The default Serbian (Latin script) message: a free demo site within 24
 * hours, no obligation, and an easy way to say no. The operator edits it
 * before sending; the niche is tracked on the lead but deliberately not
 * inflected into the text, since Serbian grammar would make it wrong.
 */
export function defaultMessage(input: MessageInput): string {
  const business = input.business.trim();
  const name = input.contactName.trim();
  const sender = input.sender.trim();
  const greeting = name ? `Dobar dan, ${name}.` : "Dobar dan.";
  const intro = sender ? `Ja sam ${sender}. ` : "";
  const found = /google\s*maps|google\s*mape/i.test(input.source)
    ? `Naišao sam na ${business} na Google mapama.`
    : `Javljam Vam se u vezi sa ${business}.`;
  return [
    `${greeting} ${intro}${found}`,
    `Izrađujem sajtove za lokalne firme i rado bih Vam besplatno napravio demo sajt za ${business}, gotov u roku od 24 sata. Bez ikakve obaveze: ako Vam se ne dopadne, nema ništa od toga.`,
    `Ako Vas zanima, samo odgovorite na ovu poruku i šaljem Vam ga. Ako Vam ovo nije potrebno, slobodno mi javite i neću Vas dalje uznemiravati.`,
  ].join("\n\n");
}

/** `https://wa.me/<digits>?text=<encoded>`, or null when the phone isn't usable. */
export function whatsappLink(phone: string, text: string): string | null {
  const digits = normalizePhone(phone);
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
