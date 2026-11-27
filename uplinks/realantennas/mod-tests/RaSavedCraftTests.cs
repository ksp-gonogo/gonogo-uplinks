using RealAntennas;
using Xunit;

namespace Gonogo.RealAntennasUplink.Tests
{
    /// <summary>
    /// The save's other craft as the vehicle editor reads them for the link
    /// model: which stored antennas count, whether the craft holds charge, and a
    /// stored antenna rebuilt by RealAntennas' own loader.
    /// </summary>
    public class RaSavedCraftTests
    {
        [Fact]
        public void AStoredAntennaCarriesWhenEnabledAbleToCommAndDeployed()
        {
            Assert.True(RaSavedCraft.Carries("Enabled", true, false, null));
            Assert.True(RaSavedCraft.Carries(null, true, false, null));
            Assert.True(RaSavedCraft.Carries("Enabled", true, true, "EXTENDED"));
        }

        [Fact]
        public void AStoredAntennaDoesNotCarryWhenSwitchedOffUnableToCommOrStowed()
        {
            Assert.False(RaSavedCraft.Carries("Disabled", true, false, null));
            Assert.False(RaSavedCraft.Carries("PermanentShutdown", true, false, null));
            Assert.False(RaSavedCraft.Carries("Enabled", false, false, null));
            Assert.False(RaSavedCraft.Carries("Enabled", true, true, "RETRACTED"));
            Assert.False(RaSavedCraft.Carries("Enabled", true, true, null));
        }

        [Fact]
        public void ACraftHoldsChargeOnlyWhereItsPartsStoreSome()
        {
            Assert.True(RaSavedCraft.HasCharge(new[] { 0.0, 12.5 }));
            Assert.False(RaSavedCraft.HasCharge(new[] { 0.0, 2.7e-20 }));
            Assert.False(RaSavedCraft.HasCharge(new double[0]));
        }

        [Fact]
        public void AStoredAntennaIsRebuiltByRealAntennasOwnLoader()
        {
            var ra = RaReflection.ForAssembly(typeof(RealAntenna).Assembly);
            var stored = new ConfigNode();
            stored.AddValue("TechLevel", "3");
            stored.AddValue("RFBand", "X");
            stored.AddValue("referenceGain", "1.5");
            stored.AddValue("TxPower", "40");

            var antenna = ra.SavedAntenna("Probe core", stored);

            Assert.NotNull(antenna);
            var figures = RaAntennaFigures.Of(ra, antenna!, "0");
            Assert.Equal("X", figures.Band);
            Assert.Equal(3, figures.TechLevel);
            Assert.Equal(40.0, figures.TxPowerDbm);
            Assert.Equal(1.5, figures.GainDbi);
            Assert.Equal(1000.0 * 128.0, figures.SymbolRateHz);
        }

        [Fact]
        public void AStoredAntennaTheLoaderRefusesIsNotRebuilt()
        {
            var ra = RaReflection.ForAssembly(typeof(RealAntenna).Assembly);
            var stored = new ConfigNode();
            stored.AddValue("RFBand", "no such band");

            Assert.Null(ra.SavedAntenna("Probe core", stored));
        }
    }
}
