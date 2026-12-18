using Sitrep.Contract;

namespace Gonogo.MechJebUplink
{
    /// <summary>
    /// Refuses a node execution with no node to fly. MechJeb's node executor
    /// reads the first maneuver node without checking there is one.
    /// </summary>
    public static class MechJebNodeGuard
    {
        /// <param name="nodeCount">The vessel's maneuver nodes, or null when it has no conic solver.</param>
        public static CommandResult? Refuse(int? nodeCount) =>
            nodeCount > 0
                ? null
                : CommandResult.Fail(CommandErrorCode.NotFound, "There is no maneuver node to execute.");
    }
}
