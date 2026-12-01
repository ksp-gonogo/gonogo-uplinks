using Sitrep.Contract;
using Xunit;

namespace GonogoFerramAerospaceResearchUplink.Tests
{
    public class FarAerodynamicsTests
    {
        private sealed class StockAerodynamics : IAerodynamicsModel
        {
            public string ProviderId => "stock";
        }

        private static Kernel CoreKernel()
        {
            var kernel = new Kernel();
            kernel.RegisterCapability(new CapabilityDescriptor
            {
                Id = AerodynamicsCapability.Id,
                Exclusive = true,
                SpineCritical = false,
                Vanilla = _ => new StockAerodynamics(),
            });
            return kernel;
        }

        [Fact]
        public void TakesTheAerodynamicsCapabilityFromTheStockModel()
        {
            var kernel = CoreKernel();
            FarAerodynamics.Register(kernel);
            kernel.Resolve(new ResolveOptions { KernelVersion = "1.0.0" });

            Assert.Equal("far", kernel.Query<IAerodynamicsModel>(AerodynamicsCapability.Id).ProviderId);
        }

        [Fact]
        public void LeavesTheStockModelElectedWhenNothingRegistersIt()
        {
            var kernel = CoreKernel();
            kernel.Resolve(new ResolveOptions { KernelVersion = "1.0.0" });

            Assert.Equal("stock", kernel.Query<IAerodynamicsModel>(AerodynamicsCapability.Id).ProviderId);
        }
    }
}
