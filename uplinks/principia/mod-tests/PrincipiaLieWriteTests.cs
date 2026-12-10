using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;
using Xunit;

namespace GonogoPrincipiaUplink.Tests
{
    public enum FakeActuator : byte
    {
        ACTIVE_ENGINES = 1,
        ACTIVE_RCS = 2,
        INSTANT_IMPULSE = 3,
    }

    /// <summary>The frame descriptor of 2026110907-Lie: bodies by the city of their name.</summary>
    public sealed class FakeCityFrame
    {
#pragma warning disable CS0649, IDE1006
        public int extension;
        public ulong centre_city;
        private ulong primary_city;
        private ulong secondary_city;
#pragma warning restore CS0649, IDE1006

        public (ulong Primary, ulong Secondary) Pair => (primary_city, secondary_city);
    }

    /// <summary>The burn of 2026110907-Lie, with its actuator unset as a fresh one is.</summary>
    public sealed class FakeLieBurn
    {
#pragma warning disable CS0649, IDE1006
        public FakeActuator actuator;
        public double thrust_in_kilonewtons;
        public double specific_impulse_in_seconds_g0;
        public FakeCityFrame? frame;
        public double initial_time;
        public FakeIntensity intensity = new FakeIntensity();
        public bool is_inertially_fixed;
#pragma warning restore CS0649, IDE1006
    }

    /// <summary>City slots with no actuator, which no analysed build has.</summary>
    public sealed class FakeCityBurnWithoutActuator
    {
#pragma warning disable CS0649, IDE1006
        public double thrust_in_kilonewtons;
        public double specific_impulse_in_seconds_g0;
        public FakeCityFrame? frame;
        public double initial_time;
        public FakeIntensity intensity = new FakeIntensity();
        public bool is_inertially_fixed;
#pragma warning restore CS0649, IDE1006
    }

    /// <summary>Index slots with an actuator, the shape of 2026101016-Lichnerowicz,
    /// whose writes were not analysed.</summary>
    public sealed class FakeIndexBurnWithActuator
    {
#pragma warning disable CS0649, IDE1006
        public FakeActuator actuator;
        public double thrust_in_kilonewtons;
        public double specific_impulse_in_seconds_g0;
        public FakeBurnFrameParameters? frame;
        public double initial_time;
        public FakeIntensity intensity = new FakeIntensity();
        public bool is_inertially_fixed;
#pragma warning restore CS0649, IDE1006
    }

    /// <summary>
    /// The flight-plan write path on the shape 2026110907-Lie hands over: frame bodies
    /// named by city, and a required actuator with no zero member.
    /// </summary>
    public class PrincipiaLieWriteTests
    {
        private const string Lie = "2026110907-Lie-0-g242a88d95867b9d39557ed1a40269f51d979cdea";
        private const string LeviCivita =
            "2026081218-Levi-Civita-0-gc6615048e8fc76722b081bb3f1f4536afcf66870";
        private const string Lichnerowicz =
            "2026101016-Lichnerowicz-0-g759238feafbefab3c5382215ed19322048cf8467";
        private const string Lindelof =
            "2026120901-Lindel\u00f6f-0-gefa6ded93dd2453b3b08bccdef79af947648f0b7";

        private static readonly IReadOnlyCollection<int> Bodies = new[] { 0, 1, 2 };

        private static readonly Dictionary<int, ulong> Cities = new Dictionary<int, ulong>
        {
            [0] = CityHash.Hash64("Sun"),
            [1] = CityHash.Hash64("Kerbin"),
            [2] = CityHash.Hash64("Mun"),
        };

        private static ulong? CityOf(int index) =>
            Cities.TryGetValue(index, out var city) ? city : (ulong?)null;

        private static ComposedBurnRequest Request(
            int extension = 6000, int centre = 1, int primary = -1, int secondary = -1) =>
            new ComposedBurnRequest(
                ignitionUt: 1000,
                deltaVTangent: 30,
                deltaVNormal: 4,
                deltaVBinormal: 0,
                inertiallyFixed: true,
                thrustKilonewtons: 5000,
                specificImpulseSeconds: 1000,
                frameExtension: extension,
                centreBodyIndex: centre,
                primaryBodyIndex: primary,
                secondaryBodyIndex: secondary);

        private static object? Compose(Type type, ComposedBurnRequest request, out string? refusal) =>
            new PrincipiaBurnComposer(new PrincipiaBurnStruct())
                .Compose(type, request, Bodies, out refusal, CityOf);

        [Theory]
        [InlineData(LeviCivita, true)]
        [InlineData(Lie, true)]
        [InlineData(Lindelof, true)]
        [InlineData(Lichnerowicz, false)]
        [InlineData("2026120100-Next-0-gdeadbeef", false)]
        public void WritesOpenOnlyOnAnAnalysedBuild(string version, bool available)
        {
            var authority = new PrincipiaWriteAuthority(version, true, "");

            Assert.Equal(available, authority.Available);
        }

        [Fact]
        public void TheWireNamesTheAnalysedBuildTheSessionIsOn()
        {
            Assert.Equal(LeviCivita, new PrincipiaWriteAuthority(LeviCivita, true, "").AnalysedVersion);
            Assert.Equal(Lie, new PrincipiaWriteAuthority(Lie, true, "").AnalysedVersion);
            Assert.Equal(Lindelof, new PrincipiaWriteAuthority(Lindelof, true, "").AnalysedVersion);
        }

        [Fact]
        public void ACentredBurnNamesItsBodyByCityAndTheOtherSlotsByNoCity()
        {
            var burn = (FakeLieBurn)Compose(typeof(FakeLieBurn), Request(), out var refusal)!;

            Assert.Null(refusal);
            Assert.Equal(Cities[1], burn.frame!.centre_city);
            Assert.Equal((ulong.MaxValue, ulong.MaxValue), burn.frame.Pair);
        }

        [Fact]
        public void ADirectionBurnNamesItsPairByCityAndItsCentreByNoCity()
        {
            var burn = (FakeLieBurn)Compose(
                typeof(FakeLieBurn),
                Request(extension: 6002, primary: 2, secondary: 1),
                out var refusal)!;

            Assert.Null(refusal);
            Assert.Equal(ulong.MaxValue, burn.frame!.centre_city);
            Assert.Equal((Cities[2], Cities[1]), burn.frame.Pair);
        }

        [Fact]
        public void AComposedBurnNeverCrossesWithAnActuatorOutsideTheEnum()
        {
            var burn = (FakeLieBurn)Compose(typeof(FakeLieBurn), Request(), out _)!;

            Assert.Equal(FakeActuator.INSTANT_IMPULSE, burn.actuator);
        }

        [Fact]
        public void ABodyWithNoCityIsRefusedRatherThanSentToALookupThatEndsTheProcess()
        {
            var burn = new PrincipiaBurnComposer(new PrincipiaBurnStruct()).Compose(
                typeof(FakeLieBurn), Request(), Bodies, out var refusal, _ => null);

            Assert.Null(burn);
            Assert.Contains("frame", refusal);
        }

        [Theory]
        [InlineData(typeof(FakeCityBurnWithoutActuator), "actuator")]
        [InlineData(typeof(FakeIndexBurnWithActuator), "centre_city")]
        public void AShapeNoAnalysedBuildHasIsANamedRefusal(Type type, string named)
        {
            var burn = Activator.CreateInstance(type)!;

            Assert.Equal(named, new PrincipiaBurnStruct().MissingBurnField(burn));
        }

        [Fact]
        public void TheLeviCivitaShapeStillPasses()
        {
            Assert.Null(new PrincipiaBurnStruct().MissingBurnField(FreshLeviBurn()));
        }

        private static FakeBurn FreshLeviBurn()
        {
            var burn = new FakeBurn { frame = new FakeBurnFrameParameters(6000, 1, -1, -1) };
            return burn;
        }

        [Fact]
        public void AnActuatorThatCameBackDifferentIsADifference()
        {
            var went = (FakeLieBurn)Compose(typeof(FakeLieBurn), Request(), out _)!;
            var came = (FakeLieBurn)Compose(typeof(FakeLieBurn), Request(), out _)!;
            Assert.Null(PrincipiaLayoutProbe.DescribeBurnDifference(went, came));

            came.actuator = FakeActuator.ACTIVE_ENGINES;

            Assert.Contains("actuator", PrincipiaLayoutProbe.DescribeBurnDifference(went, came));
        }

        [Fact]
        public void ACityThatCameBackDifferentIsADifference()
        {
            var went = (FakeLieBurn)Compose(typeof(FakeLieBurn), Request(centre: 1), out _)!;
            var came = (FakeLieBurn)Compose(typeof(FakeLieBurn), Request(centre: 2), out _)!;

            Assert.Contains("centre_body", PrincipiaLayoutProbe.DescribeBurnDifference(went, came));
        }

        [Fact]
        public void TheInstantImpulsePresetMarksTheBurnAsOne()
        {
            var burn = (FakeLieBurn)Compose(typeof(FakeLieBurn), Request(), out _)!;
            burn.actuator = FakeActuator.ACTIVE_ENGINES;

            var refused = PrincipiaBurnRules.Apply(
                burn,
                new PrincipiaBurnEditArgs { Profile = PrincipiaBurnProfile.InstantImpulse },
                initialMassTons: 12.5);

            Assert.Null(refused);
            Assert.Equal(FakeActuator.INSTANT_IMPULSE, burn.actuator);
            Assert.Equal(12_500.0, burn.thrust_in_kilonewtons);
        }

        [Fact]
        public void AnEditThatLeavesThePropulsionAloneKeepsTheActuator()
        {
            var burn = (FakeLieBurn)Compose(typeof(FakeLieBurn), Request(), out _)!;
            burn.actuator = FakeActuator.ACTIVE_RCS;

            var refused = PrincipiaBurnRules.Apply(
                burn, new PrincipiaBurnEditArgs { IgnitionUt = 1200 }, initialMassTons: 12.5);

            Assert.Null(refused);
            Assert.Equal(FakeActuator.ACTIVE_RCS, burn.actuator);
        }

        /// <summary>
        /// The shipped Lie adapter declares every field the write path names, read from
        /// its metadata so the assembly never joins this process's AppDomain, which the
        /// version guard's tests inspect. Needs KSP_ROOT on a Lie install.
        /// </summary>
        [Fact]
        public void TheShippedLieAdapterDeclaresTheShapeTheWritePathNames()
        {
            var root = Environment.GetEnvironmentVariable("KSP_ROOT");
            var path = string.IsNullOrEmpty(root)
                ? null
                : Path.Combine(root, "GameData", "Principia", "ksp_plugin_adapter.dll");
            if (path == null || !File.Exists(path))
            {
                Console.WriteLine("Skipped: set KSP_ROOT to an install with Principia Lie.");
                return;
            }

            using var stream = File.OpenRead(path);
            using var pe = new PEReader(stream);
            var reader = pe.GetMetadataReader();
            var burn = FieldsOf(reader, "Burn");
            if (!burn.ContainsKey(PrincipiaBurnStruct.ActuatorField))
            {
                Console.WriteLine("Skipped: KSP_ROOT holds a Principia older than Lie.");
                return;
            }

            foreach (var name in new[]
                     {
                         PrincipiaBurnStruct.ThrustField, PrincipiaBurnStruct.SpecificImpulseField,
                         PrincipiaBurnStruct.FrameField, PrincipiaBurnStruct.InitialTimeField,
                         PrincipiaBurnStruct.IntensityField, PrincipiaBurnStruct.InertiallyFixedField,
                     })
            {
                Assert.True(burn.ContainsKey(name), name);
            }

            var frame = FieldsOf(reader, "NavigationFrameParameters");
            foreach (var stem in new[]
                     {
                         PrincipiaBurnStruct.CentreStem, PrincipiaBurnStruct.PrimaryStem,
                         PrincipiaBurnStruct.SecondaryStem,
                     })
            {
                Assert.True(frame.ContainsKey(PrincipiaBodyKeys.CityField(stem)), stem);
                Assert.False(frame.ContainsKey(PrincipiaBodyKeys.IndexField(stem)), stem);
            }
            Assert.Equal(new byte[] { 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF }, frame["no_city"]);

            var actuator = FieldsOf(reader, "Actuator");
            Assert.Equal(
                new byte[] { PrincipiaBurnStruct.ActuatorInstantImpulse },
                actuator["INSTANT_IMPULSE"]);
            Assert.DoesNotContain(
                actuator.Values, value => value != null && value.Length == 1 && value[0] == 0);
        }

        /// <summary>A type's fields by name, each with its constant's bytes when it has one.</summary>
        private static Dictionary<string, byte[]?> FieldsOf(MetadataReader reader, string typeName)
        {
            var found = new Dictionary<string, byte[]?>(StringComparer.Ordinal);
            foreach (var handle in reader.TypeDefinitions)
            {
                var type = reader.GetTypeDefinition(handle);
                if (reader.GetString(type.Name) != typeName)
                {
                    continue;
                }
                foreach (var fieldHandle in type.GetFields())
                {
                    var field = reader.GetFieldDefinition(fieldHandle);
                    var constant = field.GetDefaultValue();
                    found[reader.GetString(field.Name)] = constant.IsNil
                        ? null
                        : reader.GetBlobBytes(reader.GetConstant(constant).Value);
                }
            }
            return found;
        }
    }
}
