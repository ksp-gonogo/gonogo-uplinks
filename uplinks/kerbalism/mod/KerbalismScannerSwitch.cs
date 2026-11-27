using System;
using System.Collections.Generic;
using GonogoKerbalismUplink;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// Starts or stops a Kerbalism-driven SCANsat scanner through whichever
    /// members of Kerbalism's SCANsat bridge the installed build has. KSP-free:
    /// the live half resolves the members and hands them in as delegates, so the
    /// decision is tested for each API shape without a vessel.
    ///
    /// <para>Start and stop are the only members a switch cannot do without.
    /// Reading the scanning state and locating the scanner each have a fallback,
    /// so a build lacking either still switches.</para>
    /// </summary>
    public static class KerbalismScannerSwitch
    {
        public const string NoSwitchBridge =
            "this Kerbalism build has no scanner start or stop, so its scanners cannot be switched";

        public const string HaltNotCleared =
            "Kerbalism has halted this scanner and this build cannot clear the halt, so it would start again by itself";

        public const string NoScannerModule =
            "this part has no SCANsat scanner module for Kerbalism's scanner to drive";

        /// <summary>The class name every scanner's device is named by in a plan, whichever scanner class the part carries.</summary>
        public const string ScannerDeviceName = "SCANsat";

        /// <summary>
        /// The place of one scanner among the scanner modules of its part, in module order,
        /// which with <see cref="ScannerDeviceName"/> is how the SCANsat Uplink names the same
        /// device. SCANsat's scanners are its <c>SCANsat</c> class and the resource scanner
        /// derived from it, and a module that senses nothing is not a scanner. Null when
        /// <paramref name="scanner"/> is not among them.
        /// </summary>
        public static int? ScannerOrdinal<T>(
            IEnumerable<T> modules, T scanner, Func<T, string> className, Func<T, int?> sensorType) where T : class
        {
            var ordinal = 0;
            foreach (var module in modules)
            {
                var name = className(module);
                if (name != ScannerDeviceName && name != "ModuleSCANresourceScanner") continue;
                if (sensorType(module) == 0) continue;
                if (ReferenceEquals(module, scanner)) return ordinal;
                ordinal++;
            }
            return null;
        }

        /// <param name="locate">The SCANsat module on the part, or null when it has none</param>
        /// <param name="start">Kerbalism's start, or null when the build has none</param>
        /// <param name="stop">Kerbalism's stop, or null when the build has none</param>
        /// <param name="isScanning">Whether the scanner module is scanning, or null when that cannot be read</param>
        /// <param name="halted">Whether Kerbalism has stopped the scanner itself, for full drives or for want of charge, and will start it again by itself. Null where the build has no such state</param>
        public static RunSwitchRaw Run(
            Func<object?> locate,
            Action<object>? start,
            Action<object>? stop,
            Func<object, bool?> isScanning,
            bool run,
            Func<bool>? halted = null)
        {
            var switchTo = run ? start : stop;
            if (switchTo == null) return new RunSwitchRaw { Outcome = RunSwitchOutcome.Unavailable, Reason = NoSwitchBridge };

            try
            {
                var scanner = locate();
                if (scanner == null) return new RunSwitchRaw { Outcome = RunSwitchOutcome.Unavailable, Reason = NoScannerModule };

                var before = isScanning(scanner);
                /* A halted scanner is off and starts again by itself, so a stop is still owed: it must clear the halt, as Kerbalism's own device control does. */
                if (!run && before == false && halted?.Invoke() == true)
                {
                    switchTo(scanner);
                    return halted() || isScanning(scanner) == true
                        ? new RunSwitchRaw { Outcome = RunSwitchOutcome.Unavailable, Reason = HaltNotCleared, Running = false }
                        : new RunSwitchRaw { Outcome = RunSwitchOutcome.Switched, Running = false };
                }
                if (before == run) return new RunSwitchRaw { Outcome = RunSwitchOutcome.AlreadyThere, Running = run };

                switchTo(scanner);

                var after = isScanning(scanner);
                if (after == null) return new RunSwitchRaw { Outcome = RunSwitchOutcome.Switched, Running = run };
                return new RunSwitchRaw
                {
                    Outcome = after == run ? RunSwitchOutcome.Switched : RunSwitchOutcome.NotSwitched,
                    Running = after.Value,
                };
            }
            catch
            {
                return new RunSwitchRaw { Outcome = RunSwitchOutcome.NotSwitched };
            }
        }

        /// <summary>
        /// The scanner module among a part's modules, the way Kerbalism's own
        /// scanner module picks it: a SCANsat scanner module, preferring the one
        /// whose sensor type matches when a part carries several.
        /// </summary>
        public static T? Choose<T>(IEnumerable<T> modules, Func<T, string?> moduleName, Func<T, int?> sensorType, int wantedSensorType)
            where T : class
        {
            T? first = null;
            foreach (var module in modules)
            {
                var name = moduleName(module);
                if (name != "SCANsat" && name != "ModuleSCANresourceScanner") continue;
                if (sensorType(module) == wantedSensorType) return module;
                first ??= module;
            }
            return first;
        }
    }
}
