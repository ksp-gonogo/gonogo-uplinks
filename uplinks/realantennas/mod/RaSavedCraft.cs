using System.Collections.Generic;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>
    /// Which of a saved craft's stored antennas RealAntennas gives it while it is
    /// not loaded, and whether the craft holds any charge, as the vehicle editor
    /// reads the save's other craft for the link model. KSP-free.
    /// <internal>
    /// The antenna rule is RealAntennas' own for an unloaded craft
    /// (RACommNetVessel.DiscoverAntennas): a stored ModuleRealAntenna counts when
    /// its Condition is Enabled or not stored, the stock transmitter's
    /// CanCommUnloaded says so, and a part with a ModuleDeployableAntenna is
    /// stored as EXTENDED.
    /// </internal>
    /// </summary>
    internal static class RaSavedCraft
    {
        /// <summary>The name a save stores a RealAntennas antenna module under.</summary>
        internal const string AntennaModule = "ModuleRealAntenna";

        /// <summary>The name a save stores a deployable antenna's module under.</summary>
        internal const string DeployableModule = "ModuleDeployableAntenna";

        /// <summary>
        /// True where RealAntennas links through the stored antenna.
        /// </summary>
        /// <param name="condition">The stored <c>Condition</c>, null where none is stored.</param>
        /// <param name="canCommUnloaded">What the part's own transmitter module answers for the stored module.</param>
        /// <param name="hasDeployable">Whether the part stores a deployable antenna's module.</param>
        /// <param name="deployState">That module's stored <c>deployState</c>, null where none is stored.</param>
        internal static bool Carries(string? condition, bool canCommUnloaded, bool hasDeployable, string? deployState) =>
            (condition == null || condition == "Enabled")
            && canCommUnloaded
            && (!hasDeployable || deployState == "EXTENDED");

        /// <summary>True where the craft's stored electric charge, summed over its parts, is more than nothing. A craft that stores none has none.</summary>
        internal static bool HasCharge(IEnumerable<double> stored)
        {
            var total = 0.0;
            foreach (var amount in stored)
            {
                total += amount;
            }
            return total > 1e-6;
        }
    }
}
