using System.Collections.Generic;

namespace GonogoRp1Uplink
{
    /// <summary>
    /// One avionics unit read off a part of the craft in the vehicle editor.
    /// KSP-free, so the mapper and its tests never pull in the reflection.
    /// </summary>
    /// <remarks>
    /// Every figure is nullable and null means RP-1 did not answer: a unit whose
    /// rating cannot be read is reported with the rest of its row rather than
    /// dropped, so the craft still shows it has one.
    /// </remarks>
    public sealed class Rp1EditorAvionicsUnitRaw
    {
        /// <summary>The part's persistent id, which is its id in <c>editor.parts</c>.</summary>
        public string PartId = "";

        /// <summary>The craft mass the unit controls, in tonnes: RP-1's <c>CurrentMassLimit</c>.</summary>
        public double? MassLimitTons;

        /// <summary>The draw while enabled, in kilowatts.</summary>
        public double? EnabledKilowatts;

        /// <summary>The draw while disabled, in kilowatts.</summary>
        public double? DisabledKilowatts;

        public bool? Toggleable;

        public bool? Interplanetary;

        /// <summary>The unit is not dead and RP-1 lets it keep forward and reverse translation when the craft is over its mass.</summary>
        public bool? AllowsAxial;

        /// <summary>A kerbal is assigned to the part in the editor's crew manifest; null when the manifest could not be read.</summary>
        public bool? Crewed;

        public bool? SystemEnabled;

        public bool? Dead;
    }

    /// <summary>
    /// The avionics of the craft in the vehicle editor, with the home world's
    /// near-Earth range and the command parts that carry no avionics.
    /// </summary>
    public sealed class Rp1EditorAvionicsRaw
    {
        public string? NearBody;

        /// <summary>Metres above the home world's datum past which a unit not rated interplanetary controls nothing.</summary>
        public double? NearAltitudeMetres;

        public List<Rp1EditorAvionicsUnitRaw> Units = new List<Rp1EditorAvionicsUnitRaw>();

        /// <summary>Parts with a command module and no avionics that will work in flight, which control the craft at any mass.</summary>
        public List<string> CommandPartIds = new List<string>();

        /// <summary>Parts with a command module and no avionics whose crew, or whose module's need for crew, could not be read.</summary>
        public List<string> UnknownCommandPartIds = new List<string>();
    }
}
