// Stand-ins for what RP-1's launch reaches, in RP-1's own namespaces so the
// production walk resolves these exactly as it resolves the real assembly. Rp0Fixture's
// header states what they can and cannot prove.
//
// VesselProject.Launch records the steps RP-1 4.9's own Launch takes, in its
// order, together with what the space centre held when it was called: RP-1's
// post-launch handler reads LaunchedVessel and LaunchedCrew after the scene
// loads, so a launch that set them after the call would retire nothing and seat
// nobody, and only the order shows it.
using System.Collections.Generic;

namespace RP0
{
    public partial class VesselProject
    {
        /// <summary>The ship node's parts, as <c>GetPseudoParts</c> reads them.</summary>
        public List<PseudoPart> PseudoParts = new List<PseudoPart>();

        public List<PseudoPart> GetPseudoParts() => new List<PseudoPart>(PseudoParts);

        public void Launch(bool fillFuel = false)
        {
            var scm = SpaceCenterManagement.Instance!;
            LaunchLog.Launched.Add(new LaunchLog.Entry(
                this,
                fillFuel,
                ReferenceEquals(scm.LaunchedVessel, this),
                new List<PartCrewAssignment>(scm.LaunchedCrew)));
            BackupSaves.Create(BackupSaves.Kind.Launch, shipName);
            Programs.StrategyCallLog.Calls.Add("UpdateRFTanks " + shipName);
            Programs.StrategyCallLog.Calls.Add("StartWithNewLaunch " + shipName);
            if (LaunchLog.ThrowOnLaunch)
            {
                throw new System.InvalidOperationException("the launch site is blocked");
            }
        }
    }

    /// <summary>What each call to <see cref="VesselProject.Launch"/> saw.</summary>
    public static class LaunchLog
    {
        public sealed class Entry
        {
            public Entry(VesselProject vessel, bool fillFuel, bool wasLaunchedVessel, List<PartCrewAssignment> crew)
            {
                Vessel = vessel;
                FillFuel = fillFuel;
                WasLaunchedVessel = wasLaunchedVessel;
                Crew = crew;
            }

            public VesselProject Vessel { get; }

            public bool FillFuel { get; }

            /// <summary>Whether <c>LaunchedVessel</c> was this vehicle when Launch ran.</summary>
            public bool WasLaunchedVessel { get; }

            /// <summary><c>LaunchedCrew</c> as Launch found it.</summary>
            public List<PartCrewAssignment> Crew { get; }
        }

        public static readonly List<Entry> Launched = new List<Entry>();

        public static bool ThrowOnLaunch;

        public static void Reset()
        {
            Launched.Clear();
            ThrowOnLaunch = false;
        }
    }

    public class PseudoPart
    {
        public string Name;

        public uint Uid;

        public PseudoPart(string PartName, uint ID)
        {
            Name = PartName;
            Uid = ID;
        }
    }

    /// <summary>
    /// The seats for one part. Two two-argument constructors, as RP-1 declares
    /// them, so a match on arity alone could take the one keyed by a flight part.
    /// </summary>
    public class PartCrewAssignment
    {
        public List<CrewMemberAssignment> CrewList = new List<CrewMemberAssignment>();

        public uint PartID;

        public PartCrewAssignment()
        {
        }

        public PartCrewAssignment(uint ID, List<CrewMemberAssignment> crew)
        {
            PartID = ID;
            CrewList = crew;
        }

        public PartCrewAssignment(global::Part part, List<CrewMemberAssignment> crew)
        {
            PartID = part.craftID;
            CrewList = crew;
        }
    }

    public class CrewMemberAssignment
    {
        public bool HasChute;

        public bool HasJetpack;

        public ProtoCrewMember? PCM { get; set; }

        public CrewMemberAssignment()
        {
        }

        public CrewMemberAssignment(ProtoCrewMember pcm)
        {
            PCM = pcm;
        }
    }

    public partial class SpaceCenterManagement
    {
        public VesselProject LaunchedVessel = new VesselProject();

        public ROUtils.DataTypes.PersistentList<PartCrewAssignment> LaunchedCrew =
            new ROUtils.DataTypes.PersistentList<PartCrewAssignment>();
    }
}

namespace ROUtils.DataTypes
{
    public class PersistentList<T> : List<T>
    {
    }
}
