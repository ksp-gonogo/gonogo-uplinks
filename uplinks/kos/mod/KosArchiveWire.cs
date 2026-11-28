// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.KosUplink
{
    /// <summary>
    /// The wire form of <see cref="KosArchiveResult"/> and
    /// <see cref="KosArchiveChange"/>, flattened at the publish boundary as
    /// <see cref="KosRunResultBuilder"/> flattens a run's result.
    /// </summary>
    public static class KosArchiveWire
    {
        public static Dictionary<string, object?> Result(string requestId, Dictionary<string, object?>? fields, string? error) =>
            new Dictionary<string, object?>
            {
                ["requestId"] = requestId ?? "",
                ["fields"] = error == null ? fields : null,
                ["error"] = error,
            };

        public static Dictionary<string, object?> Change(KosArchiveChange change) =>
            new Dictionary<string, object?>
            {
                ["op"] = change.Op,
                ["path"] = change.Path,
                ["newPath"] = change.NewPath,
                ["rev"] = change.Rev,
                ["hash"] = change.Hash,
                ["by"] = change.By,
                ["ut"] = change.Ut,
            };
    }
}
