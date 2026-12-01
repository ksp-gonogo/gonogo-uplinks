namespace GonogoFerramAerospaceResearchUplink
{
    /// <summary>What a table build does on a tick where the craft or FAR may have moved under it.</summary>
    internal enum AeroBuildVerdict
    {
        Continue,
        AbandonWithoutRestore,
    }

    /// <summary>
    /// Decides whether a running table build still belongs to the craft on the
    /// editor floor. A build holds a snapshot of FAR's part state taken when it
    /// started. Once the craft was edited, FAR's own voxelisation replaces the
    /// shield flags, exposure and area fields of the live parts with values for
    /// the edited craft, so putting the old snapshot back would overwrite them.
    /// </summary>
    internal static class AeroBuildGuard
    {
        /// <summary>
        /// Continue only while the live craft key still equals the key the build
        /// started with and FAR is not voxelising its own instance. Anything else
        /// abandons the build and leaves the part state to FAR's own pass.
        /// </summary>
        public static AeroBuildVerdict Check(string buildKey, string? liveKey, bool farBusy) =>
            farBusy || liveKey == null || liveKey != buildKey
                ? AeroBuildVerdict.AbandonWithoutRestore
                : AeroBuildVerdict.Continue;
    }
}
