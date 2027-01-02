using System;
using System.Collections.Generic;

namespace Gonogo.KerbcastUplink
{
    /// <summary>One craft home knows of, by both of the ids it goes by.</summary>
    public readonly struct NetworkCraftFact
    {
        public NetworkCraftFact(uint persistentId, Guid vesselId)
        {
            PersistentId = persistentId;
            VesselId = vesselId;
        }

        public uint PersistentId { get; }

        public Guid VesselId { get; }
    }

    /// <summary>One member of a camera network, as its network's fact dates it.</summary>
    public sealed class NetworkMemberFact
    {
        /// <summary>The state said of a craft no signal reaches home from, one that no longer exists included.</summary>
        public const string NoPath = "noPath";

        /// <summary>Kerbcast's word for a craft that no longer exists.</summary>
        public const string Gone = "gone";

        public string SiteKey { get; set; } = "";

        /// <summary>The craft's <c>Vessel.persistentId</c>; 0 for a ground station.</summary>
        public uint CraftId { get; set; }

        /// <summary>Kerbcast's word for what the member sees, or <see cref="NoPath"/>; null when it is not known.</summary>
        public string? State { get; set; }

        public string? Occluder { get; set; }

        public bool OnAir { get; set; }
    }

    /// <summary>One running camera network, as it was <see cref="BehindSeconds"/> ago.</summary>
    public sealed class NetworkFact
    {
        public uint FlightId { get; set; }

        /// <summary>How long ago, in game seconds, what is said here was so; 0 for a network that draws the present.</summary>
        public double BehindSeconds { get; set; }

        /// <summary>The craft the network has been told to watch and no member can see yet, by <c>Vessel.persistentId</c>; 0 for none.</summary>
        public uint AwaitedCraftId { get; set; }

        /// <summary>The craft the operator told the network to watch, by <c>Vessel.persistentId</c>, or <see cref="NetworkChoices.ActiveCraft"/>, as it is now; null when it is not known.</summary>
        public uint? Watches { get; set; }

        public IReadOnlyList<NetworkMemberFact> Members { get; set; } = Array.Empty<NetworkMemberFact>();
    }

    /// <summary>A craft's own command camera, no part of a network, told to watch a craft it does not know yet, as it was <see cref="BehindSeconds"/> ago.</summary>
    public sealed class AwaitingCameraFact
    {
        public AwaitingCameraFact(uint flightId, uint awaitedCraftId, double behindSeconds)
        {
            FlightId = flightId;
            AwaitedCraftId = awaitedCraftId;
            BehindSeconds = behindSeconds;
        }

        public uint FlightId { get; }

        public uint AwaitedCraftId { get; }

        public double BehindSeconds { get; }
    }

    /// <summary>
    /// What <see cref="KerbcastUplink"/> publishes on <c>kerbcast.networks</c>: the wire
    /// value for a tick. Published every tick, changed or not: Gonogo sends a value on only
    /// when it differs, and drops one offered while no screen reads the channel, so a screen
    /// opened later is told by the next.
    /// </summary>
    public static class KerbcastNetworksFeed
    {
        /// <summary>The value to publish.</summary>
        public static Dictionary<string, object?> Value(IReadOnlyList<NetworkCraftFact> craft, IReadOnlyList<NetworkFact> networks, IReadOnlyList<AwaitingCameraFact> awaiting)
        {
            var craftEntries = new List<object?>(craft.Count);
            foreach (var known in craft)
            {
                var vesselId = KerbcastWorldModel.VesselCentrePrefix + known.VesselId;
                craftEntries.Add(new Dictionary<string, object?> { ["craftId"] = (long)known.PersistentId, ["vesselId"] = vesselId });
            }
            var networkEntries = new List<object?>(networks.Count);
            foreach (var network in networks)
            {
                var members = new List<object?>(network.Members.Count);
                foreach (var member in network.Members)
                {
                    members.Add(new Dictionary<string, object?>
                    {
                        ["siteKey"] = member.SiteKey,
                        ["craftId"] = member.CraftId == 0 ? (long?)null : member.CraftId,
                        ["state"] = member.State,
                        ["occluder"] = member.Occluder,
                        ["onAir"] = member.OnAir,
                    });
                }
                networkEntries.Add(new Dictionary<string, object?>
                {
                    ["cameraId"] = (long)network.FlightId,
                    ["behindSeconds"] = network.BehindSeconds,
                    ["members"] = members,
                    ["awaitedCraftId"] = network.AwaitedCraftId == 0 ? (long?)null : network.AwaitedCraftId,
                    ["watchesActiveCraft"] = network.Watches.HasValue ? network.Watches == NetworkChoices.ActiveCraft : (bool?)null,
                    ["watchedCraftId"] = network.Watches > NetworkChoices.ActiveCraft ? network.Watches : (long?)null,
                });
            }
            var awaitingEntries = new List<object?>(awaiting.Count);
            foreach (var camera in awaiting)
            {
                awaitingEntries.Add(new Dictionary<string, object?>
                {
                    ["cameraId"] = (long)camera.FlightId,
                    ["behindSeconds"] = camera.BehindSeconds,
                    ["awaitedCraftId"] = (long)camera.AwaitedCraftId,
                });
            }
            return Wire(craftEntries, networkEntries, awaitingEntries);
        }

        public static Dictionary<string, object?> Empty() => Wire(new List<object?>(), new List<object?>(), new List<object?>());

        private static Dictionary<string, object?> Wire(List<object?> craft, List<object?> networks, List<object?> awaiting) =>
            new Dictionary<string, object?> { ["craft"] = craft, ["networks"] = networks, ["awaitingCameras"] = awaiting };
    }
}
