using System.Collections.Generic;
using System.Linq;
using GonogoPrincipiaUplink;
using Xunit;

namespace GonogoPrincipiaUplink.Tests
{
    public class PrincipiaCelestialsTests
    {
        private static readonly ulong Kerbin = CityHash.Hash64("Kerbin");

        [Fact]
        public void TheHeldCelestialsAreTheCitiesOfTheNamesThePluginLists()
        {
            var plugin = new FakePrincipiaPlugin();
            var celestials = PrincipiaCelestials.Read(plugin, plugin.Handle);

            Assert.NotNull(celestials);
            Assert.Equal(3, celestials!.Count);
            Assert.True(celestials.Holds(Kerbin));
            Assert.True(celestials.Holds(CityHash.Hash64("Mun")));
            Assert.False(celestials.Holds(CityHash.Hash64("Minmus")));
        }

        [Fact]
        public void EveryNameIsReadOnlyAfterTheIteratorSaysItHasNotEnded_AndTheIteratorIsDisposedOnce()
        {
            var plugin = new FakePrincipiaPlugin();
            PrincipiaCelestials.Read(plugin, plugin.Handle);

            var walk = plugin.Calls.SkipWhile(c => c != "CelestialGetAllNames").Skip(1).ToList();
            for (var i = 0; i < walk.Count; i++)
            {
                if (walk[i] == "IteratorGetCelestialName")
                {
                    Assert.Equal("IteratorAtEnd", walk[i - 1]);
                }
            }
            Assert.Equal("IteratorAtEnd", walk.Last());
            Assert.Equal(1, plugin.NameIterators.Single().Disposals);
        }

        [Fact]
        public void AnUnknownCityNeverReachesTheRotationRead()
        {
            var plugin = new FakePrincipiaPlugin();
            var celestials = PrincipiaCelestials.Read(plugin, plugin.Handle)!;

            var rotation = celestials.RotationOf(plugin, plugin.Handle, CityHash.Hash64("Minmus"));

            Assert.Null(rotation);
            Assert.DoesNotContain("CelestialRotation", plugin.Calls);
            Assert.DoesNotContain("CelestialRotationPeriod", plugin.Calls);
        }

        [Fact]
        public void AHeldCityGivesTheRotationNowAndItsPeriod()
        {
            var plugin = new FakePrincipiaPlugin();
            plugin.Rotations[Kerbin] = new PrincipiaQuaternion(0.5, 0.5, 0.5, 0.5);
            plugin.RotationPeriods[Kerbin] = 21_549.425;
            var celestials = PrincipiaCelestials.Read(plugin, plugin.Handle)!;

            var rotation = celestials.RotationOf(plugin, plugin.Handle, Kerbin);

            Assert.NotNull(rotation);
            Assert.Equal(0.5, rotation!.Value.Rotation.W);
            Assert.Equal(21_549.425, rotation.Value.PeriodSeconds);
        }

        [Fact]
        public void ABuildWithoutTheListHoldsNothingAndReadsNoRotation()
        {
            var plugin = new FakePrincipiaPlugin { Celestials = null };

            Assert.Null(PrincipiaCelestials.Read(plugin, plugin.Handle));
        }

        [Fact]
        public void AnUnreadableNameDropsTheWholeList()
        {
            var plugin = new FakePrincipiaPlugin { Celestials = new List<string> { "Kerbin", "" } };

            Assert.Null(PrincipiaCelestials.Read(plugin, plugin.Handle));
            Assert.Equal(1, plugin.NameIterators.Single().Disposals);
        }
    }
}
