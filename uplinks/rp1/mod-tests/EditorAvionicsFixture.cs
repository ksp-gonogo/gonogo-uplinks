using System.Collections.Generic;

// Stand-ins for what the editor avionics read walks: RP-1's avionics module with
// the members it reads and the two protected power virtuals the procedural unit
// overrides, KSP's command module, the body list, the editor's crew manifest
// and a part with its two ids. Names and visibility are the shipped ones; the figures are settable so a
// test can tell which member each wire field came from.
namespace RP0
{
    public class ModuleAvionics
    {
#pragma warning disable IDE1006
        public float massLimit = float.MaxValue;
        public float enabledkW = -1f;
        public float disabledkW = -1f;
        public bool allowAxial = true;
        public bool toggleable;
        public bool dead;
        public bool systemEnabled = true;
        public bool interplanetary = true;
#pragma warning restore IDE1006

        /// <summary>RP-1's own property: zero while the unit is dead, switched off or locked by technology.</summary>
        public float CurrentMassLimit => dead ? 0f : massLimit;

        protected virtual float GetEnabledkW() => enabledkW;

        protected virtual float GetDisabledkW() => disabledkW;

        protected virtual bool GetToggleable() => !dead && toggleable;
    }

    /// <summary>The procedural avionics part, which computes its draws and so overrides both virtuals.</summary>
    public class ProceduralAvionicsStandIn : ModuleAvionics
    {
        public float ComputedEnabled = 0.25f;
        public float ComputedDisabled = 0.05f;

        protected override float GetEnabledkW() => ComputedEnabled;

        protected override float GetDisabledkW() => ComputedDisabled;
    }
}

/// <summary>KSP's command module, read for the crew it needs to work.</summary>
public class ModuleCommand
{
#pragma warning disable IDE1006
    public int minimumCrew;
#pragma warning restore IDE1006
}

/// <summary>KSP's crew assignment for the craft in the editor, keyed by each part's craftID.</summary>
public class VesselCrewManifest
{
    public Dictionary<uint, PartCrewManifest> Parts { get; } = new Dictionary<uint, PartCrewManifest>();

    public PartCrewManifest? GetPartCrewManifest(uint id) => Parts.TryGetValue(id, out var part) ? part : null;
}

/// <summary>The seats of one part, empty seats null.</summary>
public class PartCrewManifest
{
    public ProtoCrewMember?[] Seats { get; set; } = new ProtoCrewMember?[0];

    public ProtoCrewMember?[] GetPartCrew() => Seats;
}

/// <summary>KSP's body, reduced to the members the near-Earth range reads.</summary>
public class CelestialBody
{
#pragma warning disable IDE1006
    public string bodyName = "";
    public bool isHomeWorld;
    public ScienceValues scienceValues = new ScienceValues();
#pragma warning restore IDE1006
}

public class ScienceValues
{
#pragma warning disable IDE1006
    public float spaceAltitudeThreshold;
#pragma warning restore IDE1006
}

public class FlightGlobals
{
    public static List<CelestialBody> Bodies { get; } = new List<CelestialBody>();
}

namespace GonogoRp1Uplink.Tests
{
    /// <summary>
    /// A part of the craft in the editor: its persistent id, the craftID the crew
    /// manifest keys it by, its modules and the kerbals in it, which the editor
    /// leaves empty.
    /// </summary>
    public sealed class EditorAvionicsPart
    {
#pragma warning disable IDE1006
        public uint persistentId;
        public uint craftID;
        public List<object> protoModuleCrew = new List<object>();
#pragma warning restore IDE1006

        public List<object> Modules { get; } = new List<object>();
    }
}
