using Sitrep.Contract;

namespace GonogoRealFuelsUplink
{
    /// <summary>
    /// The elected <c>engineThrottleResponse</c> provider on a RealFuels install: how each
    /// <c>ModuleEnginesRF</c> opens its throttle. Registered whether or not RealFuels is loaded and
    /// answers per call, so an engine of any other type is left unstated.
    /// </summary>
    internal sealed class RealFuelsThrottleResponseProvider : IEngineThrottleResponseSource
    {
        internal const string ProviderIdValue = "realfuels";

        private readonly RealFuelsReflection _rf;

        internal RealFuelsThrottleResponseProvider(RealFuelsReflection rf)
        {
            _rf = rf;
        }

        public string ProviderId => ProviderIdValue;

        public EngineThrottleResponse? ResponseOf(object engine) => RealFuelsThrottle.Build(_rf.ReadThrottle(engine));

        internal static void Register(Kernel kernel, RealFuelsReflection rf)
        {
            kernel.RegisterProvider(new ProviderRegistration
            {
                Capability = EngineThrottleResponseCapability.Id,
                Id = ProviderIdValue,
                Priority = 1.0,
                Factory = _ => new RealFuelsThrottleResponseProvider(rf),
            });
        }
    }
}
