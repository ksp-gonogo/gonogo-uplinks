using System;
using System.Collections.Generic;
using System.Linq;
using Sitrep.Contract;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// The elected <c>solarPanelOutput</c> provider on a Kerbalism install: what each part's
    /// <c>SolarPanelFixer</c> reports in place of the stock panel's own flow rate. Registered
    /// unconditionally and answers per call, so a part with no fixer (every part on a vanilla
    /// install) answers nothing and its panel's own figure stands.
    /// </summary>
    internal sealed class KerbalismSolarOutputProvider : ISolarPanelOutputSource
    {
        internal const string ProviderIdValue = "kerbalism";

        private readonly Func<bool> _available;

        internal KerbalismSolarOutputProvider(Func<bool> available)
        {
            _available = available;
        }

        public string ProviderId => ProviderIdValue;

        public SolarPanelOutput? OutputOf(object part)
        {
            if (!_available() || part is not Part p || p.Modules == null) return null;

            var sum = KerbalismSolarPanelOutput.Sum(p.Modules.Cast<object?>());
            return sum == null ? null : new SolarPanelOutput { Resource = sum.Resource, Rate = sum.Rate, Nominal = sum.Nominal };
        }

        internal static void Register(Kernel kernel, Func<bool> available)
        {
            kernel.RegisterProvider(new ProviderRegistration
            {
                Capability = SolarPanelOutputCapability.Id,
                Id = ProviderIdValue,
                Priority = 1.0,
                Factory = _ => new KerbalismSolarOutputProvider(available),
            });
        }
    }
}
