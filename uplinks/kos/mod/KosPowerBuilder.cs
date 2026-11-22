// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System.Collections.Generic;

namespace Gonogo.KosUplink
{
    /// <summary>
    /// Builds the wire shape of <c>kos.editor.power</c> and
    /// <c>kos.vessel.power</c>: one <see cref="Sitrep.Contract.KosProcessorDraw"/>-shaped
    /// dictionary per processor, keys camelCase to match the generated TS shape.
    /// KSP-free, so it is exercised headlessly.
    /// </summary>
    public static class KosPowerBuilder
    {
        /// <summary>The instructions per physics step a processor's part description rates its draw at.</summary>
        public const int RatedInstructions = 200;

        /// <summary>
        /// The charge per second a processor draws at its rating: the disk's
        /// standing cost plus the cost of <see cref="RatedInstructions"/>
        /// instructions every physics step of <paramref name="fixedDeltaTime"/>
        /// seconds. Null when a figure is missing or the step is not positive.
        /// </summary>
        public static double? RatedDraw(double? diskSpace, double? perBytePerSecond, double? perInstruction, double fixedDeltaTime)
        {
            if (diskSpace == null || perBytePerSecond == null || perInstruction == null || !(fixedDeltaTime > 0))
            {
                return null;
            }

            return diskSpace.Value * perBytePerSecond.Value + RatedInstructions * perInstruction.Value / fixedDeltaTime;
        }

        /// <summary>One processor's row.</summary>
        public static Dictionary<string, object?> Row(string partId, double rate, bool on) =>
            new Dictionary<string, object?>
            {
                ["partId"] = partId,
                ["rate"] = rate,
                ["on"] = on,
            };

        /// <summary>The whole payload, from the rows of every processor on the craft.</summary>
        public static Dictionary<string, object?> Build(IEnumerable<Dictionary<string, object?>> rows) =>
            new Dictionary<string, object?>
            {
                ["processors"] = new List<object?>(rows),
            };
    }
}
