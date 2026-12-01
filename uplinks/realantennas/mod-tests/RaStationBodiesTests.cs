using Gonogo.RealAntennasUplink;
using Xunit;

namespace Gonogo.RealAntennasUplink.Tests
{
    public class RaStationBodiesTests
    {
        private static readonly string Sun = new string("Sun".ToCharArray());
        private static readonly string Kerbin = new string("Kerbin".ToCharArray());
        private static readonly string Mun = new string("Mun".ToCharArray());
        private static readonly string[] Bodies = { Sun, Kerbin, Mun };

        [Fact]
        public void AStationOnTheMunIsOnTheMunAndNotOnTheHomeBody()
        {
            Assert.Equal(2, RaStationBodies.IndexOf(Mun, Bodies));
            Assert.NotEqual(1, RaStationBodies.IndexOf(Mun, Bodies));
        }

        [Fact]
        public void AStationOnTheHomeBodyKeepsItsIndex()
        {
            Assert.Equal(1, RaStationBodies.IndexOf(Kerbin, Bodies));
        }

        [Fact]
        public void AStationWithNoBodyIsNull()
        {
            Assert.Null(RaStationBodies.IndexOf<string>(null, Bodies));
        }

        [Fact]
        public void ABodyTheGameDoesNotListIsNull()
        {
            Assert.Null(RaStationBodies.IndexOf(new string("Gilly".ToCharArray()), Bodies));
            Assert.Null(RaStationBodies.IndexOf(Mun, null));
        }
    }
}
