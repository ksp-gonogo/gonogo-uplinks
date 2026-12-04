#if SITREP_CODEGEN
using Reinforced.Typings.Attributes;
#endif
using Sitrep.Contract;

namespace Gonogo.KosUplink;

/// <summary>
/// One frame of interactive-terminal output for a single kOS CPU, delivered on
/// the <c>kos.terminal.&lt;coreId&gt;</c> dynamic channel
/// (<c>Delivery.ReliableOrdered</c>, <c>DelayRole.Delayed</c>: the screen
/// downlink is vessel telemetry and rides gonogo's reveal clock exactly like
/// <c>vessel.flight</c>).
///
/// <para>The mod reads the CPU's live <c>kOS.Safe.Screen.ScreenSnapShot</c>,
/// diffs it against the last sent frame, and runs the diff through kOS's own
/// <c>kOS.UserIO.TerminalXtermMapper</c>: so <see cref="Chunk"/> is already
/// xterm-ready output bytes (VT100/xterm escape sequences), the same bytes
/// kOS's telnet server would have sent. The client writes <see cref="Chunk"/>
/// straight into xterm; there is no proxy and no telnet in the path.</para>
///
/// <para><see cref="FullRepaint"/> marks a self-contained repaint frame (the
/// client clears its terminal before applying <see cref="Chunk"/>). The mod
/// emits one on session open, on a new subscriber, and after a CPU
/// reboot/unload/CPU-switch, so a late-joining or reconnecting viewer always
/// resyncs from a clean full screen rather than an orphaned diff. Ordinary
/// incremental frames carry <c>FullRepaint = false</c>.</para>
///
/// <para>The channel's <c>ChannelDeclaration.IsKeyframe</c> predicate
/// (<c>KosExtension.Ksp.cs</c>) is wired to <see cref="FullRepaint"/>: the
/// engine's sticky-keyframe cache (<c>Sitrep.Core.Courier</c>) always
/// replays the last already-REVEALED FullRepaint frame synchronously to a
/// new subscriber, rather than whatever the channel's plain "latest archived
/// sample" happens to be (which, mid-session, is usually an ordinary
/// incremental diff with no baseline of its own to apply it to). This is
/// what lets a late/returning viewer see something immediately instead of
/// waiting out a fresh reveal-delay window for its own forced reseed to
/// mature. A genuinely
/// first-ever subscribe to a CPU's terminal (nothing has ever been recorded
/// for it) still has to wait out that first reseed's own delay window,
/// there is no way around that; there is nothing earlier to be sticky
/// about.</para>
///
/// <para><see cref="CoreId"/> echoes the emitting CPU's
/// <see cref="KosProcessorInfo.CoreId"/> so a client reading several CPUs can
/// disambiguate without parsing the topic string.</para>
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
public class KosTerminalFrame
{
    /// <summary>The emitting CPU's <see cref="KosProcessorInfo.CoreId"/>.</summary>
    [SitrepUnit(Units.Id)]
    public int CoreId { get; set; }

    /// <summary>xterm-ready output bytes (already mapped from kOS's screen diff) to write into the terminal.</summary>
    [SitrepUnit(Units.Text)]
    public string Chunk { get; set; } = "";

    /// <summary>True for a self-contained repaint frame: the client clears the terminal before applying <see cref="Chunk"/>.</summary>
    [SitrepUnit(Units.Flag)]
    public bool FullRepaint { get; set; }
}

/// <summary>
/// Args for <c>kos.keystroke</c>: types input into a CPU's terminal
/// via kOS's public, frozen-signature
/// <c>TermWindow.ProcessOneInputChar(ch, whichTelnet: null, forceQueue: true)</c>.
/// <see cref="Chars"/> may be a single character (char-by-char mode) or a whole
/// composed line (line-mode collapses N signal delay round-trips to one).
/// Any screen may send it at any time; input from several screens reaches the
/// CPU in the order it arrives.
/// Delivered delayed: the keystroke reaches the craft at <c>UT + uplink</c>
/// under gonogo's SignalDelay, which is the sole delay authority (kOS's own
/// input path is immediate, so there is no double-counting).
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kos.keystroke")]
public class KosKeystrokeArgs
{
    /// <summary>Target CPU, identified by its <see cref="KosProcessorInfo.CoreId"/>.</summary>
    [SitrepUnit(Units.Id)]
    public int CoreId { get; set; }

    /// <summary>The character(s) to type: one char, or a whole line in line-mode.</summary>
    [SitrepUnit(Units.Text)]
    public string Chars { get; set; } = "";
}

/// <summary>
/// Args for <c>kos.terminal.resize</c>: sets the CPU screen's column/row count
/// (kOS's NAWS equivalent), via the sanctioned resize input sequence
/// that reaches <c>ScreenBuffer.SetSize</c>. Any screen
/// may send it; a screen sending it also forces a full repaint of the terminal
/// for every viewer. Delivered delayed.
/// </summary>
[SitrepContract]
#if SITREP_CODEGEN
[TsInterface]
#endif
[SitrepCommand("kos.terminal.resize")]
public class KosTerminalResizeArgs
{
    /// <summary>Target CPU, identified by its <see cref="KosProcessorInfo.CoreId"/>.</summary>
    [SitrepUnit(Units.Id)]
    public int CoreId { get; set; }

    /// <summary>Desired column count.</summary>
    [SitrepUnit(Units.Count)]
    public int Cols { get; set; }

    /// <summary>Desired row count.</summary>
    [SitrepUnit(Units.Count)]
    public int Rows { get; set; }
}
