#if SITREP_CODEGEN
using Reinforced.Typings.Attributes;
#endif
using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.KosUplink;

/// <summary>
/// What one kOS CPU is running and the scripts that ended on it lately, one row
/// of <c>kos.scripts</c> for each CPU in flight. Useful for showing the operator
/// which script each CPU runs, what it waits for and how the last ones ended,
/// without opening a terminal. A script is a program the CPU runs from a file,
/// however it was started: a boot file, <c>kos.run</c> or a <c>RUN</c> typed at
/// the terminal. A command typed at the prompt is not a script.
///
/// <para>The row changes when the CPU's state does. A script that starts and
/// ends within one frame of the game shows only if it ended on an error. A CPU
/// that is no longer loaded has no row, and its recent scripts go with it, as
/// they do when a save is loaded or the flight is reverted.</para>
/// </summary>
/// <category>kOS</category>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kos.scripts", isArray: true)]
public class KosCpuScripts
{
    /// <summary>The CPU, by its <see cref="KosProcessorInfo.CoreId"/>.</summary>
    [SitrepUnit(Units.Id)]
    public int CoreId { get; set; }

    /// <summary>
    /// <c>idle</c> when the CPU runs no script, including a CPU that is off or
    /// without power; <c>running</c> while one runs; <c>waiting</c> once the
    /// script has stayed at one <c>WAIT</c> for a second of game time. Null
    /// when the CPU's state could not be read: neither running nor ended.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string? Activity { get; set; }

    /// <summary>
    /// The file the CPU's program was started from, as kOS names it, such as
    /// <c>0:/launch.ks</c> or <c>1:/boot/launch.ks</c>. Null while idle or
    /// unknown, and for the moment before kOS has compiled the file.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string? Script { get; set; }

    /// <summary>
    /// The file the script is in now, when it has been in another one that
    /// <see cref="Script"/> ran for half a second of game time. Null otherwise.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string? InScript { get; set; }

    /// <summary>What the script waits for while <see cref="Activity"/> is <c>waiting</c>; null otherwise.</summary>
    public KosScriptWait? WaitingFor { get; set; }

    /// <summary>The scripts that ended on this CPU lately, newest first, five at most.</summary>
    public List<KosScriptEnd> Recent { get; set; } = new List<KosScriptEnd>();
}

/// <summary>What a waiting kOS script waits for.</summary>
/// <category>kOS</category>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KosScriptWait
{
    /// <summary>
    /// <c>time</c> for <c>WAIT</c> with a number of seconds. For
    /// <c>WAIT UNTIL</c>: <c>actionGroups</c> when the condition asks only for
    /// custom action groups to be on, <c>maneuverNode</c> when it asks only for
    /// <c>HASNODE</c>, <c>target</c> when it asks only for <c>HASTARGET</c>, and
    /// <c>condition</c> for every other condition, a negated one included.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string Kind { get; set; } = "";

    /// <summary>The numbers of the action groups the condition reads, in order, when <see cref="Kind"/> is <c>actionGroups</c>; null otherwise.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public List<int>? ActionGroups { get; set; }
}

/// <summary>One script that ended on a kOS CPU.</summary>
/// <category>kOS</category>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KosScriptEnd
{
    /// <summary>The file the program was started from; null when kOS stopped it before the file was known.</summary>
    [SitrepUnit(Units.Text)]
    public string? Script { get; set; }

    /// <summary>
    /// <c>error</c> when kOS stopped it on an error; <c>poweredOff</c> when the
    /// CPU was off or without power as it ended; <c>ended</c> otherwise, which
    /// covers a script that finished and one stopped with Ctrl-C, as kOS does
    /// not tell the two apart.
    /// </summary>
    [SitrepUnit(Units.Text)]
    public string How { get; set; } = "";

    /// <summary>When it was seen to end, in game time.</summary>
    [SitrepUnit(Units.UniversalTime)]
    public double At { get; set; }

    /// <summary>The file the error was in, which a script run by <see cref="Script"/> may be; null unless <see cref="How"/> is <c>error</c> and kOS names one.</summary>
    [SitrepUnit(Units.Text)]
    public string? ErrorFile { get; set; }

    /// <summary>The line of the error, counting from 1; null unless <see cref="How"/> is <c>error</c> and kOS names one.</summary>
    [SitrepUnit(Units.NotApplicable)]
    public int? Line { get; set; }

    /// <summary>kOS's own error message, cut at 500 characters; null unless <see cref="How"/> is <c>error</c>.</summary>
    [SitrepUnit(Units.Text)]
    public string? Message { get; set; }
}
