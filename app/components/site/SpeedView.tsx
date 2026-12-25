import CwvPanel from "../CwvPanel";
import LighthouseRings from "../LighthouseRings";
import Panel from "../Panel";
import { latestCwv } from "../../lib/db";
import type { SiteConfig } from "../../lib/db";

/**
 * How fast the homepage loads. Both panels read the SAME cwv_snapshots row,
 * so one date covers the pair and they can never describe different moments.
 */
export default function SpeedView({ config }: { config: SiteConfig }) {
  const row = latestCwv(config.property);
  const measured = row ? `Homepage, ${row.captured_at.slice(0, 10)}` : undefined;

  return (
    <>
      <Panel title="Core Web Vitals" note={measured}>
        <CwvPanel row={row} />
      </Panel>
      <Panel title="Lighthouse" note={measured}>
        <LighthouseRings row={row} />
      </Panel>
    </>
  );
}
