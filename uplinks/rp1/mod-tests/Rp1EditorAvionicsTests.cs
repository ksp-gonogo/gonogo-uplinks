using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using GonogoRp1Uplink;
using RP0;
using Xunit;

namespace GonogoRp1Uplink.Tests
{
    /// <summary>
    /// The avionics of the craft in the editor, from RP-1's module to the wire.
    /// The figures are RP-1's own and nothing here weighs a craft: what can go
    /// wrong is the walk (which module, which part id, which of two draws) and
    /// the dict going out under names nothing but a test connects to the
    /// declared payload.
    /// </summary>
    public class Rp1EditorAvionicsTests
    {
        private static EditorAvionicsPart Part(uint id, params object[] modules)
        {
            var part = new EditorAvionicsPart { persistentId = id, craftID = id + 1000 };
            part.Modules.AddRange(modules);
            return part;
        }

        private static Rp1EditorAvionicsRaw Read(params EditorAvionicsPart[] parts) => ReadWith(new VesselCrewManifest(), parts);

        private static Rp1EditorAvionicsRaw ReadWith(VesselCrewManifest? manifest, params EditorAvionicsPart[] parts)
        {
            FlightGlobals.Bodies.Clear();
            FlightGlobals.Bodies.Add(new CelestialBody { bodyName = "Moon", isHomeWorld = false });
            FlightGlobals.Bodies.Add(new CelestialBody
            {
                bodyName = "Earth",
                isHomeWorld = true,
                scienceValues = new ScienceValues { spaceAltitudeThreshold = 140_000f },
            });
            return new Rp1EditorAvionicsReflection().ReadParts(parts.ToList(), manifest)!;
        }

        [Fact]
        public void A_unit_is_read_with_its_mass_its_two_draws_and_its_part_id()
        {
            var raw = Read(Part(
                4294967295u,
                new ModuleAvionics
                {
                    massLimit = 2.5f,
                    enabledkW = 0.03f,
                    disabledkW = 0.005f,
                    toggleable = true,
                    interplanetary = false,
                }));

            var unit = Assert.Single(raw.Units);
            Assert.Equal("4294967295", unit.PartId);
            Assert.Equal(2.5, unit.MassLimitTons);
            Assert.Equal(0.03, unit.EnabledKilowatts!.Value, 6);
            Assert.Equal(0.005, unit.DisabledKilowatts!.Value, 6);
            Assert.True(unit.Toggleable);
            Assert.False(unit.Interplanetary);
            Assert.True(unit.AllowsAxial);
            Assert.False(unit.Crewed);
            Assert.True(unit.SystemEnabled);
            Assert.False(unit.Dead);
        }

        /// <summary>
        /// The procedural unit computes its draws, so the field a plain read
        /// would take is its unset default.
        /// </summary>
        [Fact]
        public void The_draws_come_from_the_module_s_own_methods_and_not_its_fields()
        {
            var raw = Read(Part(1, new ProceduralAvionicsStandIn { enabledkW = -1f, disabledkW = -1f }));

            var unit = Assert.Single(raw.Units);
            Assert.Equal(0.25, unit.EnabledKilowatts!.Value, 6);
            Assert.Equal(0.05, unit.DisabledKilowatts!.Value, 6);
        }

        [Fact]
        public void A_dead_unit_controls_nothing_and_keeps_no_roll()
        {
            var raw = Read(Part(1, new ModuleAvionics { massLimit = 4f, dead = true }));

            var unit = Assert.Single(raw.Units);
            Assert.Equal(0.0, unit.MassLimitTons);
            Assert.False(unit.AllowsAxial);
            Assert.False(unit.Toggleable);
            Assert.True(unit.Dead);
        }

        [Fact]
        public void A_part_with_a_command_module_and_no_avionics_is_listed_as_controlling_at_any_mass()
        {
            var raw = Read(
                Part(10, new ModuleCommand()),
                Part(11, new ModuleCommand(), new ModuleAvionics { massLimit = 1f }),
                Part(12));

            Assert.Equal(new[] { "10" }, raw.CommandPartIds);
            Assert.Equal(new[] { "11" }, raw.Units.Select(u => u.PartId));
            Assert.Empty(raw.UnknownCommandPartIds);
        }

        [Fact]
        public void A_command_part_short_of_the_crew_it_needs_does_not_control_the_craft()
        {
            var manifest = new VesselCrewManifest();
            manifest.Parts[1011] = Seated(Kerbal(ProtoCrewMember.KerbalType.Crew));
            manifest.Parts[1012] = Seated(Kerbal(ProtoCrewMember.KerbalType.Tourist));

            var raw = ReadWith(
                manifest,
                Part(10, new ModuleCommand { minimumCrew = 1 }),
                Part(11, new ModuleCommand { minimumCrew = 1 }),
                Part(12, new ModuleCommand { minimumCrew = 1 }));

            Assert.Equal(new[] { "11" }, raw.CommandPartIds);
            Assert.Empty(raw.UnknownCommandPartIds);
        }

        [Fact]
        public void A_command_part_that_needs_crew_is_not_known_when_the_crew_is_not()
        {
            var raw = ReadWith(
                null,
                Part(10, new ModuleCommand { minimumCrew = 1 }),
                Part(11, new ModuleCommand()));

            Assert.Equal(new[] { "11" }, raw.CommandPartIds);
            Assert.Equal(new[] { "10" }, raw.UnknownCommandPartIds);
        }

        [Fact]
        public void The_crew_is_read_from_the_editor_s_manifest_and_not_the_part()
        {
            var aboard = Part(1, new ModuleAvionics());
            aboard.protoModuleCrew.Add(new object());
            var assigned = Part(2, new ModuleAvionics());
            var manifest = new VesselCrewManifest();
            manifest.Parts[1002] = Seated(null, Kerbal(ProtoCrewMember.KerbalType.Crew));

            var units = ReadWith(manifest, aboard, assigned).Units;

            Assert.Equal(new bool?[] { false, true }, units.Select(u => u.Crewed));
        }

        [Fact]
        public void The_crew_is_not_known_without_a_manifest()
        {
            Assert.Null(Assert.Single(ReadWith(null, Part(1, new ModuleAvionics())).Units).Crewed);
        }

        [Fact]
        public void Every_unit_on_a_part_is_read()
        {
            var raw = Read(Part(
                1,
                new ModuleAvionics { massLimit = 1f },
                new ModuleAvionics { massLimit = 2f, systemEnabled = false }));

            Assert.Equal(new double?[] { 1.0, 2.0 }, raw.Units.Select(u => u.MassLimitTons));
            Assert.Equal(new bool?[] { true, false }, raw.Units.Select(u => u.SystemEnabled));
            Assert.All(raw.Units, u => Assert.Equal("1", u.PartId));
        }

        private static ProtoCrewMember Kerbal(ProtoCrewMember.KerbalType type) => new ProtoCrewMember("Jebediah") { type = type };

        private static PartCrewManifest Seated(params ProtoCrewMember?[] seats) => new PartCrewManifest { Seats = seats };

        [Fact]
        public void The_near_range_is_twice_the_home_world_s_space_altitude_threshold()
        {
            var raw = Read(Part(1, new ModuleAvionics()));

            Assert.Equal("Earth", raw.NearBody);
            Assert.Equal(280_000.0, raw.NearAltitudeMetres);
        }

        [Fact]
        public void A_craft_with_no_parts_reads_as_nothing()
        {
            Assert.Null(new Rp1EditorAvionicsReflection().ReadParts(new List<EditorAvionicsPart>(), new VesselCrewManifest()));
        }

        [Fact]
        public void Outside_the_editor_nothing_is_read()
        {
            HighLogic.Reset();
            EditorLogic.fetch = null;

            Assert.Null(new Rp1EditorAvionicsReflection().Read());
        }

        [Fact]
        public void The_payload_carries_exactly_the_declared_shape()
        {
            var built = Rp1EditorAvionicsCapture.Build(Read(Part(1, new ModuleAvionics { massLimit = 1f }), Part(2, new ModuleCommand())))!;

            Assert.Equal(Declared(typeof(Rp1EditorAvionics)), built.Keys.OrderBy(n => n, System.StringComparer.Ordinal).ToArray());
            var unit = (Dictionary<string, object?>)((List<object>)built["units"]!).Single();
            Assert.Equal(Declared(typeof(Rp1EditorAvionicsUnit)), unit.Keys.OrderBy(n => n, System.StringComparer.Ordinal).ToArray());
            Assert.Equal(new object[] { "2" }, (List<object>)built["commandPartIds"]!);
        }

        [Fact]
        public void No_reading_publishes_no_payload()
        {
            Assert.Null(Rp1EditorAvionicsCapture.Build(null));
        }

        [Theory]
        [InlineData(false, true, true)]
        [InlineData(true, true, true)]
        [InlineData(true, false, true)]
        [InlineData(false, false, false)]
        public void Leaving_the_editor_withdraws_the_topic_once(bool wasLive, bool hasReading, bool published) =>
            Assert.Equal(published, Rp1EditorAvionicsCapture.ShouldPublish(wasLive, hasReading));

        [Fact]
        public void The_channel_is_true_now_and_announces_its_absence()
        {
            var channel = new Rp1ScUplink().Manifest.Channels
                .Single(c => c.Topic == Rp1ScUplink.EditorAvionicsTopic);

            Assert.Equal(Sitrep.Contract.DelayRole.TrueNow, channel.Delay);
            Assert.True(channel.AbsenceIsData);
        }

        private static string[] Declared(System.Type type) => type
            .GetProperties(BindingFlags.Public | BindingFlags.Instance)
            .Select(p => char.ToLowerInvariant(p.Name[0]) + p.Name.Substring(1))
            .OrderBy(n => n, System.StringComparer.Ordinal)
            .ToArray();
    }
}
