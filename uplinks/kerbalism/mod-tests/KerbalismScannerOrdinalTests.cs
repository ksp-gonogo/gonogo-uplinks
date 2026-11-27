using Gonogo.KerbalismUplink;
using Xunit;

namespace GonogoKerbalismUplink.Tests
{
    public class KerbalismScannerOrdinalTests
    {
        private sealed class Module
        {
            public Module(string name, int? sensor) { Name = name; Sensor = sensor; }
            public string Name { get; }
            public int? Sensor { get; }
        }

        private static int? Of(Module[] modules, Module scanner) =>
            KerbalismScannerSwitch.ScannerOrdinal(modules, scanner, m => m.Name, m => m.Sensor);

        [Fact]
        public void AResourceScannerIsCountedWithTheMapScannersAsOneRun()
        {
            var map = new Module("SCANsat", 2);
            var resource = new Module("ModuleSCANresourceScanner", 128);
            var parts = new[] { new Module("KerbalismScansat", 2), map, new Module("ModuleAnimationGroup", null), resource };

            Assert.Equal(0, Of(parts, map));
            Assert.Equal(1, Of(parts, resource));
        }

        [Fact]
        public void AModuleThatSensesNothingTakesNoPlace()
        {
            var scanner = new Module("SCANsat", 8);

            Assert.Equal(0, Of(new[] { new Module("SCANsat", 0), scanner }, scanner));
        }

        [Fact]
        public void AModuleThatIsNoScannerHasNoPlace()
        {
            var other = new Module("ModuleAnimationGroup", null);

            Assert.Null(Of(new[] { new Module("SCANsat", 2), other }, other));
        }

        [Fact]
        public void TheCraftsPlanNamesAScannerThatWay()
        {
            /* Read as source, because the reader takes live part modules. */
            var source = UplinkSource.Read("KerbalismReflection.cs");
            Assert.Contains("deviceName = KerbalismScannerSwitch.ScannerDeviceName;", source);
            Assert.Contains("deviceOrdinal = KerbalismScannerSwitch.ScannerOrdinal(", source);
        }
    }
}
