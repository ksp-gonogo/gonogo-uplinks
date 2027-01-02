import {
  Badge,
  Button,
  ButtonGroup,
  Card,
  Cluster,
  Disclosure,
  EmptyState,
  Notice,
  Row,
  Stack,
  Tag,
  Text,
} from "@ksp-gonogo/ui-kit";
import { useState } from "react";
import {
  type CameraNetwork,
  MAX_MEMBERS,
  memberStateLabel,
  type NetworkMember,
  refusalLabel,
  ruleLabel,
} from "./model.js";

export interface NetworkListProps {
  networks: readonly CameraNetwork[];
  /** The camera the feed that opened the list shows. */
  shownFlightId: number | null;
  /** False where the game takes no change: outside flight and the Space Center. */
  editable: boolean;
  onShow: (network: CameraNetwork) => void;
  onEdit: (network: CameraNetwork) => void;
  /** Deletes the network; resolves with Kerbcast's code when it is refused, else null. */
  onDelete: (network: CameraNetwork) => Promise<string | null>;
}

/**
 * Every camera network the game has: what each watches, which member gives the
 * picture and what the others see. Useful for the operator to pick a network
 * for the feed, or to change or delete one. Used by the camera feed's networks
 * dialog.
 */
export function NetworkList(props: Readonly<NetworkListProps>) {
  const { networks, editable } = props;
  return (
    <Stack gap="related">
      {!editable && <Notice tone="info" title="Read only outside flight and the Space Center" />}
      {networks.length === 0 ? (
        <EmptyState>No camera networks</EmptyState>
      ) : (
        networks.map((network) => <NetworkCard key={network.id} network={network} {...props} />)
      )}
    </Stack>
  );
}

function NetworkCard({
  network,
  shownFlightId,
  editable,
  onShow,
  onEdit,
  onDelete,
}: Readonly<NetworkListProps & { network: CameraNetwork }>) {
  const [confirming, setConfirming] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const shown = network.flightId !== undefined && network.flightId === shownFlightId;
  const unseen =
    network.members.some((m) => m.state !== undefined) && !network.members.some((m) => m.state === "ok");
  const changeable = editable && network.owner === undefined;
  const remove = async () => {
    setConfirming(false);
    setRefused(await onDelete(network));
  };

  return (
    <Card
      title={network.name}
      titleRight={
        <>
          {network.owner !== undefined && <Tag label={`Made by ${network.owner}`} />}
          {shown && <Badge tone="info">On this feed</Badge>}
        </>
      }
      footer={
        confirming ? (
          <Cluster justify="between">
            <Text>Delete {network.name}?</Text>
            <ButtonGroup>
              <Button size="sm" autoFocus onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button size="sm" tone="nogo" onClick={() => void remove()}>
                Delete
              </Button>
            </ButtonGroup>
          </Cluster>
        ) : (
          <ButtonGroup>
            {!shown && network.flightId !== undefined && (
              <Button size="sm" aria-label={`Show ${network.name}`} onClick={() => onShow(network)}>
                Show
              </Button>
            )}
            {changeable && (
              <>
                <Button size="sm" aria-label={`Edit ${network.name}`} onClick={() => onEdit(network)}>
                  Edit
                </Button>
                <Button
                  size="sm"
                  aria-label={`Delete ${network.name}`}
                  onClick={() => setConfirming(true)}
                >
                  Delete
                </Button>
              </>
            )}
          </ButtonGroup>
        )
      }
    >
      <Stack gap="related">
        <Cluster justify="between">
          <Text level="muted">Watches {network.watch?.name ?? "the active craft"}</Text>
          {unseen && <Badge tone="warn">No member can see it</Badge>}
        </Cluster>
        {network.rule && <Text level="muted">Takes {ruleLabel(network.rule)}</Text>}
        {refused !== null && <Notice tone="nogo" title="Not deleted">{refusalLabel(refused)}</Notice>}
        {network.rule && network.members.length === 0 ? (
          <div>
            <Badge>Waiting for craft</Badge>
          </div>
        ) : (
          <Disclosure
            variant="inline"
            panelHeight="auto"
            defaultOpen={shown}
            label={network.members.length === 1 ? "1 member" : `${network.members.length} members`}
          >
            <Stack as="ul" gap="rows" style={LIST_STYLE}>
              {network.members.map((member) => (
                <MemberRow key={member.key} member={{ ...member, onAir: member.onAir && !unseen }} />
              ))}
            </Stack>
          </Disclosure>
        )}
        {(network.ruleOmitted ?? 0) > 0 && (
          <Text level="muted">
            {network.ruleOmitted} more match, past the {MAX_MEMBERS} member limit
          </Text>
        )}
      </Stack>
    </Card>
  );
}

function MemberRow({ member }: Readonly<{ member: NetworkMember }>) {
  return (
    <Row wrap>
      <Row.Name title={member.name}>{member.name}</Row.Name>
      {member.byRule && <Tag label="Matched" />}
      {member.onAir ? (
        <Badge tone="go">ON AIR</Badge>
      ) : (
        member.state !== undefined && <Badge>{memberStateLabel(member)}</Badge>
      )}
    </Row>
  );
}

const LIST_STYLE = { listStyle: "none", margin: 0, padding: 0 } as const;
