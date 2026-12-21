import {
  type Screen,
  useCommand,
  useLiftoffCountdown,
} from "@ksp-gonogo/sitrep-sdk";
import type { ReactNode } from "react";
import { CameraEndKeeper } from "./CameraEndKeeper.js";
import { useKerbcastMainConnect } from "./hooks/useKerbcastMainConnect.js";
import { useLaunchCountdownSender } from "./hooks/useLaunchCountdownSender.js";
import { kerbcastSource } from "./KerbcastDataSource.js";
import { KERBCAST_EVENTS_TOPIC } from "./KerbcastEventProducer.js";
import { KERBCAST } from "./uplink.js";

/**
 * kerbcast connecting itself, and feeding its own occurrences to the alarm host.
 *
 * <p>Both used to be the app's job: `MainScreen` called this Uplink's connect
 * hook by name and built the alarm host's revealed-events reader out of this
 * Uplink's producer. That put this package in the app's import graph, which no
 * third-party Uplink could ever be, and left the `event` trigger with room for
 * exactly one producer: this one.</p>
 */
function KerbcastMainConnect({ children }: { children: ReactNode }) {
  useKerbcastMainConnect();
  const liftoff = useLiftoffCountdown();
  const { dangerouslySendWithoutInput: send } = useCommand(
    "kerbcast.launchCountdown",
  );
  useLaunchCountdownSender(liftoff, (message) => {
    void send(message);
  });
  return <>{children}</>;
}

/**
 * <p>The eager connect is MAIN-ONLY: a station connects lazily through its
 * station broker once a camera is mounted, negotiating through the main screen
 * (see hooks/useKerbcastStream.ts). `screen` never changes for a mounted tree,
 * so branching on it here is a stable choice of component rather than a
 * conditional hook.</p>
 */
function KerbcastRootProvider({
  screen,
  children,
}: {
  screen: Screen;
  children: ReactNode;
}) {
  /* A station plays the same delayed picture as the main screen, so the ends
     are kept on every screen. */
  const ends = <CameraEndKeeper gate={kerbcastSource.cameraEnds} />;
  if (screen !== "main") {
    return (
      <>
        {ends}
        {children}
      </>
    );
  }
  return (
    <KerbcastMainConnect>
      {ends}
      {children}
    </KerbcastMainConnect>
  );
}

KERBCAST.registerRootProvider({
  id: "main-connect",
  Provider: KerbcastRootProvider,
});

KERBCAST.registerRevealedEventSource({
  id: "events",
  topic: KERBCAST_EVENTS_TOPIC,
  revealedEvents: (viewUt) => kerbcastSource.revealedEvents(viewUt),
});
