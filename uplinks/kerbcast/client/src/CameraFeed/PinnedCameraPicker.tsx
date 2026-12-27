import type { CameraState } from "@ksp-gonogo/kerbcast";
import {
  isCameraDestroyed,
  isNetworkCamera,
  useNetworks,
} from "@ksp-gonogo/kerbcast-react";
import {
  ActionMenu,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  Floating,
} from "@ksp-gonogo/ui-kit";
import { useRef, useState } from "react";
import { styled } from "styled-components";
import { buildCameraLabeler } from "../cameraLabels.js";

export interface PinnedCameraPickerProps {
  /** The cameras that can be chosen now, in registry order. */
  cameras: readonly CameraState[];
  onSelect: (flightId: number) => void;
}

/*
 * The shared feed offers its own picker only for a list it is also showing a
 * camera of, so a tile that must show none has to offer the choice itself.
 */

/**
 * The camera picker in the title of a tile whose saved camera it cannot show:
 * the title, opening a list of the cameras there are now. Useful for moving such
 * a tile to another camera without opening its settings. Used by the camera
 * feed.
 */
export function PinnedCameraPicker({
  cameras,
  onSelect,
}: Readonly<PinnedCameraPickerProps>) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // gonogo:reads none
  const networks = useNetworks();
  const labelOf = buildCameraLabeler(cameras);
  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  return (
    <>
      <Trigger
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        Camera Feed
        <ChevronDownIcon aria-hidden="true" />
      </Trigger>
      {open && (
        <Floating
          anchor={() => {
            const box = buttonRef.current?.getBoundingClientRect();
            return box ? { x: box.left, y: box.bottom } : null;
          }}
        >
          <ActionMenu
            aria-label="Camera"
            style={{ position: "static" }}
            items={cameras.map((c) => ({
              key: String(c.flightId),
              label: `${isNetworkCamera(c, networks) ? labelOf(c) : `${labelOf(c)} (${c.vesselName})`}${
                isCameraDestroyed(c) ? " - signal lost" : ""
              }`,
            }))}
            onSelect={(key) => {
              onSelect(Number(key));
              close();
            }}
            onDismiss={close}
          />
        </Floating>
      )}
    </>
  );
}

/**
 * The previous and next camera buttons of a tile whose saved camera it cannot
 * show, for the feed's action bar. They stay in the bar however crowded it is.
 * Used by the camera feed.
 */
export function pinStepActions(step: (delta: 1 | -1) => void) {
  const button = (id: string, label: string, delta: 1 | -1) => ({
    id,
    label,
    icon:
      delta === 1 ? (
        <ChevronRightIcon aria-hidden="true" />
      ) : (
        <ChevronLeftIcon aria-hidden="true" />
      ),
    stateful: true,
    onClick: () => step(delta),
  });
  return [button("pin-previous", "Previous camera", -1), button("pin-next", "Next camera", 1)];
}

const Trigger = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  background: none;
  border: none;
  cursor: pointer;
  color: inherit;
  font: inherit;
  letter-spacing: inherit;
  text-transform: inherit;
  text-shadow: inherit;

  > svg {
    width: 12px;
    height: 12px;
  }

  &:focus-visible {
    outline: 2px solid #00ff88;
    outline-offset: 2px;
  }
`;
