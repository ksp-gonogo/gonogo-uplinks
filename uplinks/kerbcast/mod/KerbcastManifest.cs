using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.KerbcastUplink
{
    /// <summary>
    /// What <c>KerbcastUplink</c> declares, kept apart from it because
    /// the Uplink itself touches live KSP types and so cannot compile in the
    /// headless Tests project, and the declarations are worth checking there.
    /// </summary>
    public static class KerbcastManifest
    {
        public const string AvailableTopic = "kerbcast.available";
        public const string CamerasTopic = "kerbcast.cameras";
        public const string CraftKnowledgeTopic = "kerbcast.craftKnowledge";
        public const string FlownCraftTopic = "kerbcast.flownCraft";
        public const string NetworksTopic = "kerbcast.networks";
        public const string RecordEndsTopic = "kerbcast.recordEnds";
        public const string CameraSitesTopic = "kerbcast.cameraSites";
        public const string SetFieldOfViewCommand = "kerbcast.setFieldOfView";
        public const string SetPanCommand = "kerbcast.setPan";

        public const string SetCommandAimCommand = "kerbcast.setCommandAim";
        public const string LaunchCountdownCommand = "kerbcast.launchCountdown";
        public const string LensSubject = KerbcastLensSites.Prefix + "{args.LensKey}";

        public static UplinkManifest Build() => new UplinkManifest
        {
            Id = "kerbcast",
            Version = UplinkBuildVersion.Value,
            // Null when the generated const is empty so the loader degrades to the
            // two-way check; a real sha256-... once the release build bakes it.
            Name = Provenance.Name,
            Author = Provenance.Author,
            Repo = Provenance.Repo,
            ExpectedClientHash = string.IsNullOrEmpty(ExpectedClientHash.Value) ? null : ExpectedClientHash.Value,
            // DevPath is null unless a dev build supplied one: the loader prefers it,
            // so a released DLL carrying one points every user at another machine.
            ClientSource = new UplinkClientSource
            {
                Url = ClientSource.Url,
                DevPath = string.IsNullOrEmpty(ClientSource.DevPath) ? null : ClientSource.DevPath,
            },
            Channels = new List<ChannelDeclaration>
            {
                // Whether the kerbcast mod is installed at all, a GROUND-side
                // fact about the INSTALL, not vessel telemetry, so TrueNow:
                // the same disposition every other mod-presence and uplink-health
                // channel carries. This is the presence gate a client augment
                // declares `requires: "kerbcast"` against.
                new ChannelDeclaration
                {
                    Topic = AvailableTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.TrueNow,
                },
                // The camera inventory IS vessel telemetry, an observation of
                // hardware on the craft, learned over the comms link, so it is
                // Delayed like any other vessel channel. This is also what keeps
                // the control plane honest against the WebRTC video: the feed is
                // played out through the same delay authority, so the camera list
                // and the picture it describes reveal together rather than the
                // list racing ahead of the image.
                new ChannelDeclaration
                {
                    Topic = CamerasTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.Delayed,
                },
                // Which craft is flown is the operator's own switch, not news
                // from the craft, so it is not delayed. A screen needs it to
                // tell the new craft's cameras from the old one's before the
                // delayed list above has reached the switch. Ids only.
                new ChannelDeclaration
                {
                    Topic = FlownCraftTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.TrueNow,
                },
                // How each command centre knows each craft is a fact the centre
                // holds on the ground, already as of the instant its knowledge
                // has reached it, so it is not delayed again on the way to the
                // screen. The age a screen shows is measured from the instant
                // it carries.
                // Where a camera's record stands is the newest instant a command
                // centre has heard, ground knowledge like the above, so it is
                // not delayed a second time.
                new ChannelDeclaration
                {
                    Topic = RecordEndsTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.TrueNow,
                },
                // The delay a picture is held for has to be known before the
                // picture it applies to, so it is never itself delayed. Ids
                // and path lengths only.
                new ChannelDeclaration
                {
                    Topic = CameraSitesTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.TrueNow,
                },
                new ChannelDeclaration
                {
                    Topic = CraftKnowledgeTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.TrueNow,
                },
                // Each member's state as it is now: the screen holds it for that
                // member's delay from CameraSitesTopic, as it holds the picture.
                new ChannelDeclaration
                {
                    Topic = NetworksTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.TrueNow,
                },
            },
            Commands = new List<CommandDeclaration>
            {
                // Delay disposition lives on each args class's own
                // [SitrepCommand] tag in KerbcastPayloads.cs (default
                // DelayRole.Delayed: aiming or zooming a camera is an
                // instruction to hardware on the craft, so it rides the
                // signal-delay Courier exactly like a staging or SAS
                // command). Restating it here is banned by
                // styleguide-command-delay-single-source.test.ts.
                //
                // Each names its lens as Subject, so the order is delayed by the
                // signal delay to the craft that lens rides, whichever craft is
                // active.
                new CommandDeclaration { Command = SetFieldOfViewCommand, Subject = LensSubject },
                new CommandDeclaration { Command = SetPanCommand, Subject = LensSubject },
                new CommandDeclaration { Command = SetCommandAimCommand, Subject = LensSubject },
                new CommandDeclaration { Command = LaunchCountdownCommand },
            },
        };
    }
}
