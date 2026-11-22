// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.KosUplink
{
    /// <summary>
    /// Builds the <c>kos.run.&lt;coreId&gt;</c> wire shape, one
    /// <see cref="Sitrep.Contract.KosRunResult"/>-shaped dictionary per
    /// completed <c>kos.run</c> dispatch.
    ///
    /// <para>Mirrors <c>KosProcessorInfoBuilder</c>'s same self-flattening
    /// producer pattern: the contract POCO is the typing mirror;
    /// <c>JsonWriter</c> walks this dictionary directly: no hand-written
    /// <c>AppendKosRunResult</c> case needed any more. <paramref name="fields"/>
    /// is itself a <c>Dictionary&lt;string, object?&gt;</c> and reaches
    /// JsonWriter's generic <c>IDictionary&lt;string, object?&gt;</c> case
    /// unchanged: no separate flatten needed for the field map.</para>
    /// </summary>
    public static class KosRunResultBuilder
    {
        /// <summary>
        /// Exactly one of <paramref name="fields"/>/<paramref name="error"/>
        /// is non-null (R7 typed-absence; see
        /// <see cref="Sitrep.Contract.KosRunResult"/>'s own doc comment); both
        /// are written as JSON <c>null</c> when absent, never omitted or
        /// defaulted to an empty object/string. <paramref name="ended"/> marks
        /// the run that printed neither, where both are null.
        /// </summary>
        public static Dictionary<string, object?> Build(
            int coreId, string requestId, Dictionary<string, object?>? fields, string? error, bool ended = false, int logged = 0, int dropped = 0,
            IReadOnlyList<KosTraceFrame>? trace = null) =>
            new Dictionary<string, object?>
            {
                ["coreId"] = coreId,
                ["requestId"] = requestId ?? "",
                ["fields"] = fields,
                ["error"] = error,
                ["ended"] = ended,
                ["logged"] = logged,
                ["dropped"] = dropped,
                ["trace"] = trace == null ? null : TraceOf(trace),
            };

        private static List<Dictionary<string, object?>> TraceOf(IReadOnlyList<KosTraceFrame> trace)
        {
            var frames = new List<Dictionary<string, object?>>();
            foreach (var f in trace)
            {
                frames.Add(new Dictionary<string, object?>
                {
                    ["path"] = f.Path,
                    ["line"] = f.Line,
                    ["column"] = f.Column,
                    ["rev"] = f.Rev,
                    ["savedDuringRun"] = f.SavedDuringRun,
                });
            }
            return frames;
        }

        /// <summary>The wire shape of one <see cref="Sitrep.Contract.KosLogEntry"/>.</summary>
        public static Dictionary<string, object?> BuildLog(int coreId, string requestId, int seq, object? value) =>
            new Dictionary<string, object?>
            {
                ["coreId"] = coreId,
                ["requestId"] = requestId ?? "",
                ["seq"] = seq,
                ["value"] = value,
            };
    }
}
