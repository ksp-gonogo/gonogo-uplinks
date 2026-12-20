// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Collections.Generic;

namespace Gonogo.KosUplink
{
    /// <summary>
    /// Builds the wire shape of <c>kos.editor.power</c> and
    /// <c>kos.vessel.power</c>: one <see cref="Sitrep.Contract.KosProcessorDraw"/>-shaped
    /// dictionary per processor, keys camelCase to match the generated TS shape.
    /// KSP-free, so it is exercised headlessly.
    /// </summary>
    /*
     * kOS charges a processor that is on, every physics step, its current
     * volume's standing cost for the step plus the cost of each instruction it
     * ran in the step, counting at least one. The instructions are charged by
     * the step and not by the second, so they cost less a second of game time
     * over a longer step. The current volume is the processor's own disk or the
     * Archive, which kOS bills as a disk of ArchiveBytes.
     */
    public static class KosPowerBuilder
    {
        /// <summary>The size in bytes kOS bills the Archive as while it is a processor's current volume.</summary>
        public const int ArchiveBytes = 50_000;

        /// <summary>
        /// The least charge per second a processor that is on draws: the
        /// standing cost of the smaller of its disk and the Archive, plus one
        /// instruction every physics step of <paramref name="step"/> seconds.
        /// Null when a figure is missing or the step is not positive.
        /// </summary>
        public static double? LeastDraw(double? diskSpace, double? perBytePerSecond, double? perInstruction, double step)
        {
            if (diskSpace == null || perBytePerSecond == null || perInstruction == null || !(step > 0))
            {
                return null;
            }

            return Math.Min(diskSpace.Value, ArchiveBytes) * perBytePerSecond.Value + perInstruction.Value / step;
        }

        /// <summary>
        /// The most charge per second a processor draws: the standing cost of
        /// the larger of its disk and the Archive, plus
        /// <paramref name="instructionsPerUpdate"/> instructions, the most kOS
        /// lets a processor run in a physics step, every step of
        /// <paramref name="step"/> seconds. Null when a figure is missing or the
        /// step is not positive.
        /// </summary>
        public static double? MostDraw(double? diskSpace, double? perBytePerSecond, double? perInstruction, int instructionsPerUpdate, double step)
        {
            if (diskSpace == null || perBytePerSecond == null || perInstruction == null || !(step > 0))
            {
                return null;
            }

            return Math.Max(diskSpace.Value, ArchiveBytes) * perBytePerSecond.Value
                + Math.Max(instructionsPerUpdate, 1) * perInstruction.Value / step;
        }

        /// <summary>A measured draw, brought to <paramref name="least"/> or <paramref name="most"/> where it lies outside them.</summary>
        public static double Within(double rate, double least, double most) =>
            Math.Max(least, Math.Min(most, rate));

        /// <summary>One processor's row.</summary>
        public static Dictionary<string, object?> Row(string partId, double rate, double least, double most, bool running, bool on) =>
            new Dictionary<string, object?>
            {
                ["partId"] = partId,
                ["rate"] = rate,
                ["least"] = least,
                ["most"] = most,
                ["running"] = running,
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
