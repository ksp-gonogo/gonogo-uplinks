// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment.

using System;
using System.Globalization;

namespace Gonogo.KosUplink
{
    /// <summary>
    /// How much of the computer the kOS simulations may take, from the
    /// <c>GONOGO_KOS_SIMULATION</c> node in GonogoKosUplink.cfg. A value that
    /// is missing or is not a whole number leaves the choice to the mod, and
    /// one out of range reads as the nearest value in it.
    /// </summary>
    public sealed class KosSimSettings
    {
        public const string NodeName = "GONOGO_KOS_SIMULATION";

        /// <summary>The most threads that can be asked for.</summary>
        public const int MaxThreads = 8;

        /// <summary>The threads asked for, null where the mod is left to choose by the machine's processors.</summary>
        public int? Threads { get; private set; }

        /// <summary>The threads the simulations work on for a machine with <paramref name="processors"/> logical processors.</summary>
        public int ThreadsOn(int processors) => Threads ?? KosSimHost.ThreadsFor(processors);

        /// <summary>The settings whose values <paramref name="value"/> gives by name, null for one it does not have.</summary>
        public static KosSimSettings Read(Func<string, string?> value)
        {
            var settings = new KosSimSettings();
            if (int.TryParse(value("threads"), NumberStyles.Integer, CultureInfo.InvariantCulture, out var threads))
            {
                settings.Threads = Math.Max(1, Math.Min(MaxThreads, threads));
            }
            return settings;
        }
    }
}
