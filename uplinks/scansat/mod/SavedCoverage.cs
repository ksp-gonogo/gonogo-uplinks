using System;

namespace Gonogo.ScansatUplink
{
    /// <summary>What the save says of one body's SCANsat coverage.</summary>
    public enum SavedReading
    {
        /// <summary>The save cannot say: no readable SCANsat scenario, a coverage that is not in the format this reads, or one that does not decode. Never to be taken as no coverage.</summary>
        Unknown,

        /// <summary>SCANsat's own scenario is readable and holds no coverage node for the body, which is how SCANsat itself records a body it has never scanned. A true zero.</summary>
        Zero,

        /// <summary>The body's coverage as the save holds it.</summary>
        Plane,
    }

    /// <summary>
    /// Reads a body's coverage from the save, for the scenes where SCANsat's own
    /// controller does not exist (the editor), so the same plane is published
    /// there as in flight. KSP- and SCANsat-type-free: the caller passes in what
    /// it found in the save and how to decode the packed map.
    /// </summary>
    public static class SavedCoverage
    {
        /// <summary>The cells of SCANsat's own coverage grid, one degree each, in longitude and latitude.</summary>
        public const int Longitudes = 360;

        /// <summary>See <see cref="Longitudes"/>.</summary>
        public const int Latitudes = 180;

        /// <summary>
        /// Whether the grids of a body, whose elevation is tiered by what the body's coverage holds, must wait: in the
        /// editor, where SCANsat has no controller, the tiers come from the save's plane, so a grid built before that
        /// plane has been read would be built from coverage nobody read and published as if it were known.
        /// </summary>
        public static bool MustWaitForPlane(bool controllerMissing, bool editor, bool planeRead) =>
            controllerMissing && editor && !planeRead;

        /// <summary>
        /// Resolves one body. <paramref name="scenarioReadable"/> is whether the save's SCANsat scenario could be read at all, <paramref name="storageUpgraded"/> its own flag for the current packed format, <paramref name="bodyNodePresent"/> whether it holds a node for the body, and <paramref name="map"/> that node's packed map. <paramref name="decode"/> turns a packed map into the coverage grid, or returns <c>null</c> where it cannot.
        /// </summary>
        public static SavedReading Resolve(
            bool scenarioReadable,
            bool storageUpgraded,
            bool bodyNodePresent,
            string? map,
            Func<string, short[,]?> decode,
            out short[,]? plane)
        {
            plane = null;
            if (!scenarioReadable)
            {
                return SavedReading.Unknown;
            }

            if (!bodyNodePresent)
            {
                plane = new short[Longitudes, Latitudes];
                return SavedReading.Zero;
            }

            if (!storageUpgraded || string.IsNullOrEmpty(map))
            {
                return SavedReading.Unknown;
            }

            short[,]? decoded;
            try
            {
                decoded = decode(map!);
            }
            catch (Exception)
            {
                return SavedReading.Unknown;
            }

            if (decoded == null)
            {
                return SavedReading.Unknown;
            }

            plane = decoded;
            return SavedReading.Plane;
        }
    }
}
