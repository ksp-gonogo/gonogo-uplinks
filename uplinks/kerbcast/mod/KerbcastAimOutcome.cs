using Sitrep.Contract;

namespace Gonogo.KerbcastUplink
{
    /// <summary>
    /// What kerbcast's answer to <c>SetFov</c>/<c>SetPan</c> means on the wire.
    ///
    /// <para>Carved out of <see cref="KerbcastUplink"/> for the same reason
    /// <see cref="KerbcastHealth"/> and <see cref="SidecarDeathDebouncer"/>
    /// were: the uplink itself only compiles against a live KSP, and the
    /// mapping from a mod's refusal to an error code is exactly the sort of
    /// decision an operator reads and so deserves headless tests.</para>
    /// </summary>
    public static class KerbcastAimOutcome
    {
        /// <summary>
        /// False is kerbcast's own refusal, and it refuses when the camera id
        /// does not resolve or the camera is one kept after its part ended, so
        /// <c>NotFound</c> is honest for it.
        ///
        /// <para>Null is the call never having been made (it threw), which is a
        /// fact about a different thing: answering <c>NotFound</c> would tell the
        /// operator their vessel has no camera with that id while they watched
        /// it stream. <c>ModeUnavailable</c> is the code that says the command
        /// cannot be carried out here, which is what happened.</para>
        /// </summary>
        public static CommandResult For(bool? kerbcastAccepted)
        {
            if (kerbcastAccepted == null)
            {
                return CommandResult.Fail(CommandErrorCode.ModeUnavailable);
            }
            return kerbcastAccepted.Value
                ? CommandResult.Ok()
                : CommandResult.Fail(CommandErrorCode.NotFound);
        }

        /// <summary>
        /// What kerbcast's <c>AimResult</c> (by name) means for a command camera's aim. A refusal
        /// about the craft itself (not positioned, stale, too uncertain, refused) is a range
        /// refusal: the camera cannot see that craft now. Null is the call never having been made.
        /// </summary>
        public static CommandResult ForCommandAim(string? aimResult)
        {
            switch (aimResult)
            {
                case null:
                case "NotLockHolder":
                case "NotRunning":
                case "Unknown":
                    return CommandResult.Fail(CommandErrorCode.ModeUnavailable);
                case "Ok":
                    return CommandResult.Ok();
                case "UnknownCraft":
                case "NotCommandFeed":
                    return CommandResult.Fail(CommandErrorCode.NotFound);
                default:
                    return CommandResult.Fail(CommandErrorCode.Range);
            }
        }
    }
}
