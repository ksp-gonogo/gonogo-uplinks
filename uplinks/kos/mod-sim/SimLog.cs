using System;
using kOS.Safe;
using kOS.Safe.Utilities;

namespace Gonogo.KosUplink.Sim
{
    /// <summary>
    /// Keeps the simulation's CPUs out of KSP.log. kOS.Safe writes a line through
    /// its one shared logger each time a program context is pushed and each time
    /// a program is broken off, and a prediction flies many programs. While a
    /// request is being handled, every line written on that thread is dropped;
    /// every other line, the player's own CPUs' included, reaches kOS's logger
    /// unchanged.
    /// </summary>
    static class SimLog
    {
        [ThreadStatic] static int quiet;

        public static T Quiet<T>(Func<T> handle)
        {
            Install();
            quiet++;
            try
            {
                return handle();
            }
            finally
            {
                quiet--;
            }
        }

        /*
         * kOS sets its logger once, at game start, and only while it has none,
         * so the wrapper put in front of it here stays. The swap is a single
         * reference write, so a CPU logging on the main thread meanwhile reaches
         * the old logger or the wrapper, both of which write its line.
         */
        static void Install()
        {
            var current = SafeHouse.Logger;
            if (current == null || current is Muted)
            {
                return;
            }
            SafeHouse.Logger = new Muted(current);
        }

        sealed class Muted : ILogger
        {
            readonly ILogger inner;
            public Muted(ILogger inner) { this.inner = inner; }
            static bool Drop => quiet > 0;
            public void Log(string text) { if (!Drop) inner.Log(text); }
            public void Log(Exception e) { if (!Drop) inner.Log(e); }
            public void SuperVerbose(string s) { if (!Drop) inner.SuperVerbose(s); }
            public void LogWarning(string s) { if (!Drop) inner.LogWarning(s); }
            public void LogWarningAndScreen(string s) { if (!Drop) inner.LogWarningAndScreen(s); }
            public void LogException(Exception exception) { if (!Drop) inner.LogException(exception); }
            public void LogError(string s) { if (!Drop) inner.LogError(s); }
        }
    }
}
