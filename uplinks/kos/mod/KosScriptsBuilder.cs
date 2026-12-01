// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System.Collections.Generic;
using System.Linq;

namespace Gonogo.KosUplink
{
    /// <summary>Builds the <c>kos.scripts</c> wire shape, camelCase to match the generated TypeScript.</summary>
    public static class KosScriptsBuilder
    {
        public static List<Dictionary<string, object?>> Build(IReadOnlyList<KosCpuScripts> rows) =>
            rows.Select(row => new Dictionary<string, object?>
            {
                ["coreId"] = row.CoreId,
                ["activity"] = row.Activity,
                ["script"] = row.Script,
                ["inScript"] = row.InScript,
                ["waitingFor"] = row.WaitingFor == null ? null : new Dictionary<string, object?>
                {
                    ["kind"] = row.WaitingFor.Kind,
                    ["actionGroups"] = row.WaitingFor.ActionGroups?.ToArray(),
                },
                ["recent"] = row.Recent.Select(end => new Dictionary<string, object?>
                {
                    ["script"] = end.Script,
                    ["how"] = end.How,
                    ["at"] = end.At,
                    ["errorFile"] = end.ErrorFile,
                    ["line"] = end.Line,
                    ["message"] = end.Message,
                }).ToArray(),
            }).ToList();
    }
}
