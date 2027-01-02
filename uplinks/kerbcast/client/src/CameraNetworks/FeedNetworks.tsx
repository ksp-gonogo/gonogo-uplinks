import { NetworkRequestError } from "@ksp-gonogo/kerbcast";
import { useKerbcastClient, useNetworks, useSiteCatalog } from "@ksp-gonogo/kerbcast-react";
import { observedValue, useCommand, useTelemetry } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useState } from "react";
import { knownCraft, memberChoices, ruleCraft, toCameraNetwork, toSaveSpec } from "./definitions.js";
import { useNetworkNews } from "./networkNews.js";
import { NetworksButton, type NetworksSource } from "./NetworksButton.js";

export interface FeedNetworksProps {
  shownFlightId: number | null;
  onShow: (flightId: number) => void;
  button: boolean;
  openRef: { current: (() => void) | null };
  /** Told whether Kerbcast takes networks, whenever that changes. */
  onOffered: (offered: boolean) => void;
}

/**
 * The networks button of one feed, reading and saving through Kerbcast. Draws
 * nothing where Kerbcast takes no networks. Used by the camera feed's header.
 */
export function FeedNetworks({
  shownFlightId,
  onShow,
  button,
  openRef,
  onOffered,
}: Readonly<FeedNetworksProps>) {
  // gonogo:reads none
  const client = useKerbcastClient();
  // gonogo:reads none
  const definitions = useNetworks();
  // gonogo:reads none
  const catalog = useSiteCatalog();
  const known = observedValue(useTelemetry("trackingStation.catalog"));
  const { networks, newsOf } = useNetworkNews();
  const { dangerouslySendWithoutInput: aim } = useCommand("kerbcast.setCommandAim");
  const [created, setCreated] = useState<string | null>(null);

  const offered = client?.supportsNetworks === true;
  useEffect(() => onOffered(offered), [offered, onOffered]);

  /* A new network's camera starts a moment after the network is saved. */
  const createdFlightId = definitions.find((d) => d.networkId === created)?.flightId;
  useEffect(() => {
    if (createdFlightId === undefined) return;
    setCreated(null);
    onShow(createdFlightId);
  }, [createdFlightId, onShow]);

  if (!client || !offered) return null;

  const craft = knownCraft(known?.entries, networks);
  const choices = memberChoices(catalog, craft);
  const source: NetworksSource = {
    networks: definitions.map((d) => toCameraNetwork(d, choices, craft, newsOf(d.flightId))),
    editable: client.networksEditable !== false,
    choices,
    craft: craft.filter((c) => !c.lost),
    ruleCraft: client.supportsNetworkRules ? ruleCraft(catalog, craft) : null,
    targetDelaySeconds: (network) => newsOf(network.flightId)?.delaySeconds || null,
    save: (network, draft, attempt) =>
      codeOf(async () => {
        const definition = definitions.find((d) => d.networkId === network?.id) ?? null;
        const { networkId } = await client.saveNetwork(
          toSaveSpec(definition, draft, network),
          { token: attempt },
        );
        if (network === null) {
          setCreated(networkId);
          return;
        }
        /* The saved target is home's own record. The camera turns when this order reaches the member on air. */
        if (network.flightId !== undefined && draft.watch !== (network.watch?.persistentId ?? null)) {
          void aim(
            {
              cameraId: network.flightId,
              lensKey: String(network.flightId),
              subjectPersistentId: draft.watch ?? undefined,
            },
            { label: `Aim ${draft.name.trim() || network.name}` },
          );
        }
      }),
    remove: (network) => codeOf(() => client.deleteNetwork(network.id)),
  };
  return (
    <NetworksButton
      source={source}
      shownFlightId={shownFlightId}
      onShow={onShow}
      button={button}
      openRef={openRef}
    />
  );
}

async function codeOf(request: () => Promise<unknown>): Promise<string | null> {
  try {
    await request();
    return null;
  } catch (error) {
    return error instanceof NetworkRequestError ? error.code : "unknown";
  }
}
