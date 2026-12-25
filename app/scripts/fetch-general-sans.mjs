/**
 * Downloads General Sans, the client report's typeface, from Fontshare.
 * Runs before `next dev` and `next build` (predev/prebuild in package.json).
 *
 * The file is not in git: its licence (ITF Free Font License) allows
 * self-hosting but not redistribution, and this repository is public.
 * A copy that is already there is kept.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";

const FILE = new URL("../app/fonts/GeneralSans-Variable.woff2", import.meta.url);
const STYLESHEET = "https://api.fontshare.com/v2/css?f[]=general-sans@1";

async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res;
}

async function download() {
  const css = await (await get(STYLESHEET)).text();
  const url = /\/\/[^'")]+\.woff2/.exec(css)?.[0];
  if (!url) throw new Error("Fontshare's stylesheet names no .woff2 file");
  const font = Buffer.from(await (await get(`https:${url}`)).arrayBuffer());
  if (font.toString("latin1", 0, 4) !== "wOF2") throw new Error(`${url} is not a .woff2 file`);
  mkdirSync(new URL(".", FILE), { recursive: true });
  writeFileSync(FILE, font);
}

if (!existsSync(FILE)) {
  try {
    await download();
  } catch (error) {
    console.error(
      `Couldn't download General Sans: ${error.message}\n` +
        "Get it from https://www.fontshare.com/fonts/general-sans and save the variable font as\n" +
        "app/app/fonts/GeneralSans-Variable.woff2, then run this again."
    );
    process.exit(1);
  }
}
