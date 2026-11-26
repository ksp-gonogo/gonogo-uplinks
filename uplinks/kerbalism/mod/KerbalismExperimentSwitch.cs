using System;
using System.Collections.Generic;
using GonogoKerbalismUplink;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// Which of a part's Kerbalism experiments the craft has, and the answer to
    /// switching one it has not. A part can carry more experiment modules than
    /// its configuration fits: Kerbalism's <c>Configure</c> switches the others
    /// off (<c>Experiment.SetEnabled</c> clears <c>isEnabled</c>), and a module
    /// switched off never runs, whatever its part menu or its <c>Toggle</c> is
    /// asked. KSP-free: the live half reads each module's <c>isEnabled</c> and
    /// hands it in.
    /// </summary>
    public static class KerbalismExperimentSwitch
    {
        public const string NotFitted =
            "this experiment is switched off in the part's configuration, so Kerbalism does not run it";

        /// <summary>The modules the part's configuration has left on, in their own order.</summary>
        public static IEnumerable<T> Fitted<T>(IEnumerable<T> modules, Func<T, bool> moduleEnabled)
        {
            foreach (var module in modules)
                if (moduleEnabled(module)) yield return module;
        }

        /// <summary>The refusal for a module the configuration has switched off, or null for one it has left on, which is then switched.</summary>
        public static RunSwitchRaw? RefusalFor(bool moduleEnabled) =>
            moduleEnabled ? null : new RunSwitchRaw { Outcome = RunSwitchOutcome.Unavailable, Reason = NotFitted };
    }
}
