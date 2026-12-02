#if SITREP_CODEGEN
using Reinforced.Typings.Attributes;
#endif
using Sitrep.Contract;

namespace Gonogo.KosUplink;

/// <summary>
/// Args for the <c>kos.sim</c> command: one request to the kOS that flies a
/// predicted run of the craft in the VAB or SPH, on the player's own kOS
/// beside the game. It never reaches a craft: the simulation is held at
/// mission control, with the Archive. The answer arrives on
/// <c>kos.sim.result</c> with the same <see cref="RequestId"/>.
///
/// <para>The request is JSON, by its <c>op</c>: <c>open</c> starts a
/// simulation of the craft in the editor, with every kOS CPU on it, its boot
/// file and the files chosen for it, and answers its <c>session</c>;
/// <c>review</c> steps the session's CPUs through <c>states</c> (the predicted
/// craft at successive physics ticks) while their command stands for
/// <c>held</c>, and answers how many it <c>held</c> for, the <c>command</c> at
/// the first it did not, the <c>events</c> up to there and the CPUs
/// <c>running</c> a program; <c>close</c> ends the session.</para>
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kos.sim")]
public class KosSimArgs
{
    /// <summary>Caller-generated correlation token, echoed on the matching <see cref="KosSimResult"/>.</summary>
    [SitrepUnit(Units.Id)]
    public string RequestId { get; set; } = "";

    /// <summary>The request, as JSON.</summary>
    [SitrepUnit(Units.Text)]
    public string Body { get; set; } = "";
}

/// <summary>
/// Args for the <c>kos.sim.session</c> command: requests to simulations
/// <c>kos.sim</c> has already opened, with the same <see cref="Body"/> and the
/// same answers on <c>kos.sim.result</c>. It takes a <c>review</c>, a
/// <c>close</c> and a <c>batch</c> of those, and refuses anything else, an
/// <c>open</c> among them. Useful for stepping a predicted run without the
/// wait a command that checks the save's research has. A simulation's
/// <c>open</c> answers <c>sessions</c> true where this command is there.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kos.sim.session", Delay = DelayRole.TrueNow)]
public class KosSimSessionArgs
{
    /// <summary>Caller-generated correlation token, echoed on the matching <see cref="KosSimResult"/>.</summary>
    [SitrepUnit(Units.Id)]
    public string RequestId { get; set; } = "";

    /// <summary>The request, as JSON.</summary>
    [SitrepUnit(Units.Text)]
    public string Body { get; set; } = "";
}

/// <summary>
/// The answer to one <c>kos.sim</c> or <c>kos.sim.session</c> request, on the <c>kos.sim.result</c>
/// channel. Every screen receives every answer and keeps the ones whose
/// <see cref="RequestId"/> it sent.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepTopic("kos.sim.result")]
public class KosSimResult
{
    /// <summary>Echoes the triggering command's <c>RequestId</c>.</summary>
    [SitrepUnit(Units.Id)]
    public string RequestId { get; set; } = "";

    /// <summary>The answer, as JSON. An answer with an <c>error</c> field is a request that failed.</summary>
    [SitrepUnit(Units.Text)]
    public string Body { get; set; } = "";
}
