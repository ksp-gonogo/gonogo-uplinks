using System.Collections.Generic;
using System.Linq;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// The editor's crew read straight from <c>ShipConstruction.ShipManifest</c>, the live manifest
    /// the editor itself keeps, which none of these getters change.
    /// </summary>
    internal sealed class ShipManifestCrew : IEditorCrewManifest<ProtoCrewMember>
    {
        private static VesselCrewManifest? Manifest => ShipConstruction.ShipManifest;

        public bool IsRead => Manifest != null;

        public int SeatedCount() => Manifest?.GetAllCrew(false).Count ?? 0;

        public int SeatCount() => Manifest?.GetAllCrew(true).Count ?? 0;

        public IReadOnlyList<ProtoCrewMember> PartCrew(uint craftId) =>
            Manifest?.GetPartCrewManifest(craftId)?.GetPartCrew()?.Where(c => c != null).ToList()
                ?? new List<ProtoCrewMember>();
    }
}
