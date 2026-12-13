// RealAntennas augments for the base CommSignal widget.
//
// Both seats are the framework's own universal segments, which `Panel` mounts
// for every widget: `comm-signal.badges` (a chip beside the COMMNET title) and
// `comm-signal.sections` (a section at the end of the body). CommSignal itself
// neither declares nor positions them, so this enriches the readout without the
// base widget ever importing backend-aware code, and both augments read
// RealAntennas' OWN Topics only.
//
// This is where the RA integration finally RENDERS. The RA-only link channels
// (`comms.dataRate` / `comms.linkMargin`) and the per-hop
// `extensions.realantennas` bag have reached the SDK end to end for a while with
// no reader; these augments are that reader.
//
// Presence-gated on `realantennas.available` via `requires: "realantennas"`: an
// install without RA never sees either augment, and CommSignal composes exactly as
// it did before.

import {
  type CommsHop,
  registerAugment,
  useTelemetry,
} from "@ksp-gonogo/sitrep-sdk";
import {
  Badge,
  DataLine,
  DataLineGroup,
  Stack,
  Text,
  Unit,
} from "@ksp-gonogo/ui-kit";
import { readRealAntennasHopExt } from "../hopExt.js";
import { REALANTENNAS } from "../uplink.js";
// Side-effect import so the RA Topic registrations + the hop-bag hydration
// registration are alive wherever this augment is bundled.
import "../hopExt";

/** The vessel's own first hop, whose antenna carries the link's band/tech facts. */
function primaryHop(
  hops: readonly CommsHop[] | undefined,
): CommsHop | undefined {
  return hops && hops.length > 0 ? hops[0] : undefined;
}

/**
 * Whether the craft's link is reported down. The route, rates and antenna facts
 * a down link still has on the wire describe the last link and not a current
 * one, so neither augment draws them. Only a current report counts: a held one
 * from before a gap says nothing of now.
 */
function useLinkDown(): boolean {
  const link = useTelemetry("comms.link");
  return link.state === "observed" && link.value.connected === false;
}

/** Field-label lettering, the same treatment CommSignal's own detail rows use. */
const LABEL_STYLE = {
  letterSpacing: "0.1em",
  textTransform: "uppercase" as const,
};

/**
 * Compact header chip: the link's band, e.g. "X-band". Renders nothing until RA
 * reports a band, so it never shows an empty chip. The link's data rate is not
 * drawn here: it goes to CommNet Signal's shared rate slot
 * (`../CommSignal/linkRate`), so it reads the same whichever Uplink supplies it.
 */
function CommSignalRaBadges() {
  // Only a current observation is drawn, matching CommSignal's own rule: a band
  // held from before a gap asserts a link that may be gone. No published model
  // carries these values forward, so a held read has nothing to offer here.
  const path = useTelemetry("comms.path");
  const linkDown = useLinkDown();
  const ext = readRealAntennasHopExt(
    primaryHop(path.state === "observed" ? path.value.hops : undefined),
  );

  if (linkDown || !ext?.band) return null;

  return <Badge tone="info">{ext.band}-band</Badge>;
}

/**
 * The fuller RA panel: link margin (dB) and whether it closes, then the negotiated
 * modulation / encoder / tech level, then the reverse-direction rate. Each row
 * drops when its own field is absent, so a thin read never leaves a labelled blank.
 */
function CommSignalRaSection() {
  // Current observations only, for the reason given on the badges above.
  const marginReading = useTelemetry("comms.linkMargin");
  const path = useTelemetry("comms.path");
  const linkDown = useLinkDown();
  const margin =
    marginReading.state === "observed" ? marginReading.value : undefined;
  const ext = readRealAntennasHopExt(
    primaryHop(path.state === "observed" ? path.value.hops : undefined),
  );

  const hasMargin = margin?.decibelMargin !== undefined;
  const hasExt =
    ext !== undefined &&
    (!!ext.band ||
      ext.techLevel != null ||
      ext.modulationBits != null ||
      !!ext.encoder ||
      ext.requiredEbN0 != null ||
      ext.beamwidth != null ||
      ext.reverseBitsPerSec != null);

  if (linkDown || (!hasMargin && !hasExt)) return null;

  return (
    // Labelled "LINK BUDGET", not "RealAntennas": the operator gets the link
    // data this section presents, not which mod computed it.
    <Stack gap="caption" aria-label="Link budget detail">
      <Text size="xs" level="muted" style={LABEL_STYLE}>
        Link budget
      </Text>
      <DataLineGroup>
        {hasMargin ? (
          // A margin that does not close is the failure, so the tone is the
          // verdict. "(open)" says the same without relying on colour
          <DataLine
            aligned
            label="Margin"
            tone={margin?.closesLink ? "go" : "nogo"}
          >
            <Unit value={margin?.decibelMargin} />
            {margin?.closesLink === false ? " (open)" : null}
          </DataLine>
        ) : null}
        {ext?.band ? (
          <DataLine aligned label="Band">
            {ext.band}-band
          </DataLine>
        ) : null}
        {ext?.encoder ? (
          <DataLine aligned label="Encoder">
            {ext.encoder}
          </DataLine>
        ) : null}
        {ext?.modulationBits != null ? (
          <DataLine aligned label="Modulation">
            {ext.modulationBits.magnitude} bit
            {ext.modulationBits.magnitude === 1 ? "" : "s"} per symbol
          </DataLine>
        ) : null}
        {ext?.techLevel != null ? (
          <DataLine aligned label="Tech level">
            <Unit value={ext.techLevel} />
          </DataLine>
        ) : null}
        {ext?.requiredEbN0 != null ? (
          <DataLine aligned label="Req Eb/N0">
            <Unit value={ext.requiredEbN0} />
          </DataLine>
        ) : null}
        {ext?.reverseBitsPerSec != null ? (
          <DataLine aligned label="Uplink rate">
            <Unit value={ext.reverseBitsPerSec} />
          </DataLine>
        ) : null}
      </DataLineGroup>
    </Stack>
  );
}

// Stamped with the client handle, like every other registration this package
// makes. An unstamped augment belongs to nobody: the picker's mod search tags
// do not derive "realantennas" from it, and the render/docs tool reads the
// registries by owner, so it reported this Uplink as registering no augments at
// all while both were live in the bundle.
registerAugment({
  id: "realantennas-comm-signal-badge",
  augments: "comm-signal.badges",
  requires: "realantennas",
  channels: ["comms.path", "comms.link"],
  component: CommSignalRaBadges,
  owner: REALANTENNAS,
});

registerAugment({
  id: "realantennas-comm-signal-section",
  augments: "comm-signal.sections",
  requires: "realantennas",
  channels: ["comms.linkMargin", "comms.path", "comms.link"],
  component: CommSignalRaSection,
  owner: REALANTENNAS,
});

export { CommSignalRaBadges, CommSignalRaSection };
