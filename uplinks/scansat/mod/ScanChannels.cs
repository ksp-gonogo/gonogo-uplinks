using System;
using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.ScansatUplink
{
    /// <summary>
    /// Pure (SCANsat/KSP-type-free) channel-topic conventions for the
    /// dynamic SCANsat channels: the sub-topic strings and the SCANtype
    /// set the client actually consumes.
    ///
    /// <para><b>The sub-topic type component is the numeric SCANtype bit
    /// value, not the enum name.</b> The client subscribes to
    /// <c>scansat.coverage.Kerbin.1</c> / <c>scansat.mask.Kerbin.256</c>
    /// (see <c>client/src/schema.ts</c>'s <c>SCAN_TYPE</c>
    /// map and <c>packages/components/src/{Scanning,MapView}/index.tsx</c>'s
    /// <c>scansat.coverage.${bodyName}.${scanType}</c>), so the mod must
    /// publish under the same numeric strings: an earlier pass published
    /// <c>.AltimetryLoRes</c> (the name), which no client ever subscribes to.
    /// </para>
    /// </summary>
    public static class ScanChannels
    {
        /// <summary>
        /// The SCANtype bit values the client's <c>SCAN_TYPE</c> map exposes
        /// and the Scanning/MapView widgets request coverage/mask for,
        /// AltimetryLoRes(1), AltimetryHiRes(2), Biome(8), Anomaly(16),
        /// ResourceLoRes(128), ResourceHiRes(256). Kept in sync with
        /// <c>client/src/schema.ts</c>'s <c>SCAN_TYPE</c>
        /// and asserted at the enum-value level by <see cref="VersionGuard"/>
        /// (AltimetryLoRes=1 / ResourceHiRes=256).
        /// </summary>
        public static readonly IReadOnlyList<short> ClientScanTypes = new short[]
        {
            1,   // AltimetryLoRes
            2,   // AltimetryHiRes
            8,   // Biome
            16,  // Anomaly
            128, // ResourceLoRes
            256, // ResourceHiRes
        };

        public const string CoveragePrefix = "scansat.coverage.";
        public const string MaskPrefix = "scansat.mask.";

        /// <summary>
        /// The coverage planes read from the save, for the scenes that have no SCANsat controller of their own (the
        /// editor). Same sub-topics and payload as <see cref="MaskPrefix"/>, but delivered now: a save read is not
        /// telemetry and has no signal delay, and a delayed topic never releases in a scene whose clock does not run.
        /// </summary>
        public const string SavedPrefix = "scansat.saved.";
        public const string HeightPrefix = "scansat.height.";
        public const string BiomePrefix = "scansat.biome.";
        public const string AnomaliesPrefix = "scansat.anomalies.";

        /// <summary>
        /// The body's elevation grid, delivered now, for Planning: the same payload as
        /// <see cref="HeightPrefix"/> on a namespace of its own that rides no delay clock, since a delayed
        /// topic never releases in a scene whose clock does not run (the editor). The client paints only the
        /// cells its coverage gate holds, so nothing a craft has not scanned shows.
        /// </summary>
        public const string SavedHeightPrefix = "scansat.savedheight.";

        /// <summary>The body's biome grid, delivered now, for Planning: see <see cref="SavedHeightPrefix"/>.</summary>
        public const string SavedBiomePrefix = "scansat.savedbiome.";

        /// <summary>
        /// Whether a value of the namespace is a map a craft has scanned and
        /// downlinked, a record the home command holds once it is delivered:
        /// coverage and its mask, height and biome. Such a namespace stays the
        /// live game's in Planning, so the Ground Track keeps its map layers
        /// there and under signal delay. A value is still read at the active
        /// craft's delay, and one the craft has not sent home is not in it.
        /// </summary>
        public static bool IsDownlinkedMap(string prefix) =>
            prefix == CoveragePrefix
            || prefix == MaskPrefix
            || prefix == HeightPrefix
            || prefix == BiomePrefix;

        /// <summary>Whether a namespace is read from the save or the stock game and delivered now, for the scenes whose clock does not run.</summary>
        public static bool IsDeliveredNow(string prefix) =>
            prefix == SavedPrefix || prefix == SavedHeightPrefix || prefix == SavedBiomePrefix;

        /// <summary>
        /// The declaration every topic under a dynamic namespace is registered
        /// with. Every namespace rides the delay clock except the save's own
        /// coverage planes, which are read from the save and delivered now.
        /// </summary>
        public static ChannelDeclaration NamespaceTemplate(SampleKind kind, string prefix) => new ChannelDeclaration
        {
            Kind = kind,
            Delivery = Delivery.LossyLatest,
            Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
            Delay = IsDeliveredNow(prefix) ? DelayRole.TrueNow : DelayRole.Delayed,
            KeptAtHome = IsDownlinkedMap(prefix),
            Requires = RequiresFor(prefix),
        };

        /// <summary>
        /// What the save must have researched before a namespace carries
        /// anything: a scanner reading the scan type the topic names for
        /// coverage and masks, an altimetry scanner of either resolution for
        /// height, a biome scanner for biomes, an anomaly scanner for anomalies.
        /// </summary>
        public static CommandRequirement[] RequiresFor(string prefix)
        {
            switch (prefix)
            {
                case CoveragePrefix:
                case MaskPrefix:
                case SavedPrefix:
                    return new[] { ScanTypeGate.PerTopic() };
                case HeightPrefix:
                case SavedHeightPrefix:
                    return new[] { ScanTypeGate.For(1 | 2) };
                case BiomePrefix:
                case SavedBiomePrefix:
                    return new[] { ScanTypeGate.For(8) };
                case AnomaliesPrefix:
                    return new[] { ScanTypeGate.For(16) };
                default:
                    return Requirement.None;
            }
        }

        /// <summary>
        /// The bodies any client is watching anything of. Grids are captured on
        /// demand, for the bodies someone is looking at, rather than for every
        /// body each tick; SCANsat keeps every body's coverage in the save, so a
        /// body first watched later is captured whole then.
        ///
        /// <para>The trigger is any subscription to one of a body's topics,
        /// read off the engine's own subscription set: a widget, an Uplink
        /// author's code, a script and a station's relay all count the same,
        /// and the active vessel plays no part.</para>
        /// </summary>
        public static IReadOnlyList<string> WatchedBodies(
            IEnumerable<string> bodyNames, Func<string, bool> isAnyTopicSubscribed)
        {
            var watched = new List<string>();
            foreach (var name in bodyNames)
            {
                if (BodyWatched(name, isAnyTopicSubscribed)) watched.Add(name);
            }
            return watched;
        }

        /// <summary>Whether a client is watching anything of one body: see <see cref="WatchedBodies"/>.</summary>
        public static bool BodyWatched(string bodyName, Func<string, bool> isAnyTopicSubscribed) =>
            isAnyTopicSubscribed(CoveragePrefix + bodyName + ".")
                || isAnyTopicSubscribed(MaskPrefix + bodyName + ".")
                || isAnyTopicSubscribed(SavedPrefix + bodyName + ".")
                || isAnyTopicSubscribed(HeightPrefix + bodyName)
                || isAnyTopicSubscribed(BiomePrefix + bodyName)
                || isAnyTopicSubscribed(SavedHeightPrefix + bodyName)
                || isAnyTopicSubscribed(SavedBiomePrefix + bodyName)
                || isAnyTopicSubscribed(AnomaliesPrefix + bodyName);

        /// <summary>Sub-topic (relative to <see cref="CoveragePrefix"/>/<see cref="MaskPrefix"/>) for one (body, numeric type): <c>"&lt;body&gt;.&lt;typeBit&gt;"</c>.</summary>
        public static string BodyTypeSubTopic(string bodyName, short scanTypeBit) => bodyName + "." + scanTypeBit;

        /// <summary>Sub-topic (relative to <see cref="HeightPrefix"/>/<see cref="BiomePrefix"/>/<see cref="AnomaliesPrefix"/>) for one body: just the body name (height/biome/anomalies are per-body, not per-type).</summary>
        public static string BodySubTopic(string bodyName) => bodyName;
    }
}
