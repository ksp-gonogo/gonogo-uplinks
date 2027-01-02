import { NetworkIcon } from "@ksp-gonogo/kerbcast-react";
import { Button, IconButton, ModalProvider, useModal, useModalChrome } from "@ksp-gonogo/ui-kit";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { RuleCraft } from "./definitions.js";
import { toRuleDraft } from "./model.js";
import type { CameraNetwork, MemberChoice, NetworkDraft, WatchedCraft } from "./model.js";
import { NetworkForm } from "./NetworkForm.js";
import { NetworkList } from "./NetworkList.js";

/** The camera networks there are, what can go in one, and how one is changed. */
export interface NetworksSource {
  networks: readonly CameraNetwork[];
  editable: boolean;
  choices: readonly MemberChoice[];
  craft: readonly WatchedCraft[];
  /** One-way delay to where a change of a network's target is sent, in seconds; null when nothing carries it. */
  targetDelaySeconds: (network: CameraNetwork) => number | null;
  /**
   * Saves over the network, or makes a new one from null; resolves with
   * Kerbcast's code when it is refused, else null. Tries of one form share an
   * `attempt`, so a network made by a try that got no answer is not made twice.
   */
  /** What a rule is counted over; null where Kerbcast takes no rules. */
  ruleCraft: RuleCraft | null;
  save: (network: CameraNetwork | null, draft: NetworkDraft, attempt: string) => Promise<string | null>;
  remove: (network: CameraNetwork) => Promise<string | null>;
}

interface FeedNetworks {
  source: NetworksSource;
  shownFlightId: number | null;
  onShow: (flightId: number) => void;
}

export interface NetworksButtonProps extends FeedNetworks {
  /** False where something else opens the dialog, through `openRef`; the button is then not drawn. */
  button: boolean;
  /** Filled with the function that opens the dialog. */
  openRef: { current: (() => void) | null };
}

/* The dialogs read this rather than props, since a dialog keeps the element it was opened with. */
const FeedNetworksContext = createContext<FeedNetworks | null>(null);

function useFeedNetworks(): FeedNetworks {
  const value = useContext(FeedNetworksContext);
  if (!value) throw new Error("the networks dialog needs a NetworksButton above it");
  return value;
}

/**
 * The button that opens the camera networks: a list of them, and the form that
 * makes or changes one. Useful for the operator to build a network without
 * leaving the picture. Used by the camera feed's header.
 */
export function NetworksButton({ button, openRef, ...props }: Readonly<NetworksButtonProps>) {
  return (
    <FeedNetworksContext.Provider value={props}>
      <ModalProvider>
        <OpenButton button={button} openRef={openRef} />
      </ModalProvider>
    </FeedNetworksContext.Provider>
  );
}

function OpenButton({ button, openRef }: Readonly<Pick<NetworksButtonProps, "button" | "openRef">>) {
  const { open, close } = useModal();
  const id = useRef<string | null>(null);
  const show = () => {
    id.current = open(<ListDialog onClose={() => id.current && close(id.current)} />, {
      title: "Camera Networks",
    });
  };
  useEffect(() => {
    openRef.current = show;
    return () => {
      openRef.current = null;
    };
  });
  if (!button) return null;
  return (
    <IconButton
      aria-label="Camera Networks"
      aria-haspopup="dialog"
      onClick={show}
    >
      <NetworkIcon />
    </IconButton>
  );
}

function ListDialog({ onClose }: Readonly<{ onClose: () => void }>) {
  const { source, shownFlightId, onShow } = useFeedNetworks();
  const { open, close } = useModal();
  const formId = useRef<string | null>(null);
  const openForm = useRef((network: CameraNetwork | null) => {
    const closeForm = () => formId.current && close(formId.current);
    formId.current = open(
      <FormDialog
        network={network}
        onClose={closeForm}
        onSaved={() => {
          closeForm();
          if (network === null) onClose();
        }}
      />,
      { title: network ? "Edit network" : "New network" },
    );
  });
  const footer = useMemo(
    () => (
      <Button variant="primary" disabled={!source.editable} onClick={() => openForm.current(null)}>
        New network
      </Button>
    ),
    [source.editable],
  );
  useModalChrome(footer, false);
  return (
    <NetworkList
      networks={source.networks}
      shownFlightId={shownFlightId}
      editable={source.editable}
      onShow={(network) => {
        if (network.flightId === undefined) return;
        onShow(network.flightId);
        onClose();
      }}
      onEdit={openForm.current}
      onDelete={source.remove}
    />
  );
}

function FormDialog({
  network: opened,
  onClose,
  onSaved,
}: Readonly<{ network: CameraNetwork | null; onClose: () => void; onSaved: () => void }>) {
  const { source } = useFeedNetworks();
  const [network, setNetwork] = useState(opened);
  const [stale, setStale] = useState(false);
  const attempt = useRef(newAttempt());
  const newest = source.networks.find((n) => n.id === network?.id);
  /* A refused save moves the form on to the version it lost to, so that saving again can succeed. */
  if (stale && network && newest && newest.revision !== network.revision) {
    setStale(false);
    setNetwork(newest);
  }
  const saved = useMemo(
    () =>
      network && {
        name: network.name,
        watch: network.watch?.persistentId ?? null,
        members: network.members.filter((m) => !m.byRule).map((m) => m.key),
        rule: toRuleDraft(network.rule),
      },
    [network],
  );
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const cancel = useRef(() => closeRef.current());
  /* A member the command centre no longer lists stays in the form, so saving does not drop it unseen. */
  const listed = new Set(source.choices.map((c) => c.key));
  const unlisted = network?.members.filter((m) => !m.byRule && !listed.has(m.key)) ?? [];
  const watch = network?.watch;
  const craft =
    watch && !source.craft.some((c) => c.persistentId === watch.persistentId)
      ? [...source.craft, watch]
      : source.craft;
  return (
    <NetworkForm
      saved={saved}
      choices={[...source.choices, ...unlisted]}
      craft={craft}
      ruleCraft={source.ruleCraft}
      targetDelaySeconds={network ? source.targetDelaySeconds(network) : null}
      onSave={async (draft) => {
        const code = await source.save(network, draft, attempt.current);
        if (code === null) onSaved();
        /* Only a try with no answer may be repeated under its own name. */
        else if (code !== "timeout") attempt.current = newAttempt();
        setStale(code === "stale");
        return code;
      }}
      onCancel={cancel.current}
    />
  );
}

const newAttempt = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
