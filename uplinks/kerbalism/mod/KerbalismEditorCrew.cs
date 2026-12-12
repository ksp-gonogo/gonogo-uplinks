using System.Collections.Generic;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// The crew the editor has seated on the craft being built, read without disturbing it.
    /// The crew assignment dialog's own getters clone the manifest and re-seat every kerbal,
    /// which raises the editor's crew-modified event and makes every open part menu rebuild,
    /// so a reading taken on a timer must go through this seam instead. No KSP access.
    /// </summary>
    /// <typeparam name="TCrew">The game's crew member type.</typeparam>
    internal interface IEditorCrewManifest<TCrew>
    {
        /// <summary>Whether the editor has a manifest to read.</summary>
        bool IsRead { get; }

        /// <summary>Kerbals seated on the craft.</summary>
        int SeatedCount();

        /// <summary>Seats on the craft, taken or empty.</summary>
        int SeatCount();

        /// <summary>The kerbals seated in the part with this craft id, empty when it has none.</summary>
        IReadOnlyList<TCrew> PartCrew(uint craftId);
    }

    /// <summary>The seated and total crew counts of the craft in the editor.</summary>
    internal readonly struct EditorCrewCounts
    {
        public EditorCrewCounts(int crew, int capacity)
        {
            Crew = crew;
            Capacity = capacity;
        }

        public int Crew { get; }
        public int Capacity { get; }

        /// <summary>The counts, or null when the editor has no manifest.</summary>
        public static EditorCrewCounts? Read<TCrew>(IEditorCrewManifest<TCrew>? manifest) =>
            manifest == null || !manifest.IsRead
                ? null
                : new EditorCrewCounts(manifest.SeatedCount(), manifest.SeatCount());
    }
}
