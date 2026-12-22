using Sitrep.Contract;

namespace GonogoRealFuelsUplink
{
    /// <summary>One engine's throttle response fields as read off its module, null where a member did not resolve.</summary>
    public sealed class RealFuelsThrottleRaw
    {
        public double? ResponseRate { get; set; }
        public double? IgniteLevelMultiplier { get; set; }
        public double? StartupMultiplier { get; set; }
        public double? StartedMultiplier { get; set; }
        public double? Clamp { get; set; }
        public double? PressureFedStartupMultiplier { get; set; }
        public bool? PressureFed { get; set; }
    }

    /// <summary>What RealFuels' throttle fields say about how an engine's thrust builds.</summary>
    public static class RealFuelsThrottle
    {
        /// <summary>The response rate from which RealFuels opens a throttle in one frame.</summary>
        private const double InstantRate = 1E6;

        /// <summary>
        /// The response, or null when any figure is missing or the rate is not above zero, which is
        /// an engine RealFuels has not worked it out for yet. Null is unknown, never "opens at once".
        /// </summary>
        public static EngineThrottleResponse? Build(RealFuelsThrottleRaw? raw)
        {
            if (raw?.ResponseRate is not double rate || !(rate > 0)
                || raw.IgniteLevelMultiplier is not double igniteLevel
                || raw.StartupMultiplier is not double startup
                || raw.StartedMultiplier is not double started
                || raw.Clamp is not double clamp
                || raw.PressureFedStartupMultiplier is not double pressureFedStartup
                || raw.PressureFed is not bool pressureFed)
            {
                return null;
            }

            return new EngineThrottleResponse
            {
                ResponseRate = rate,
                IgniteLevelMultiplier = igniteLevel,
                StartupMultiplier = startup,
                StartedMultiplier = started,
                Clamp = clamp,
                PressureFedStartupMultiplier = pressureFedStartup,
                PressureFed = pressureFed,
                Instant = rate >= InstantRate,
            };
        }
    }
}
