using System;
using System.Collections.Generic;
using Gonogo.KerbalismUplink;
using Sitrep.Contract;
using Sitrep.Core;
using Xunit;

namespace Gonogo.KerbalismUplink.Tests;

public class KerbalismEditorPlanHoldTests
{
    private sealed class Craft
    {
        public double Solar = 5, Body = 4, Average = 3, Area = 20, Emissivity = 0.5;
        public double? Least = 2, Most = 8, Mean = 4;
        public double ScienceLeft = 12, BiomeLeft = 6, FileSpace = 500;
        public int Habitats = 1;

        public Dictionary<string, object?> Read()
        {
            var habitats = new List<KeyValuePair<string, EditorHabitatRaw>>();
            for (var i = 0; i < Habitats; i++)
                habitats.Add(new KeyValuePair<string, EditorHabitatRaw>(i.ToString(), new EditorHabitatRaw { Pressurizable = true }));
            var experiment = new EditorExperimentRaw
            {
                Ordinal = 0,
                Subjects = new List<ExperimentSubjectRaw>
                {
                    new() { Body = "Kerbin", Situation = "SrfLanded", BiomeSplit = false, Remaining = ScienceLeft, Max = 20 },
                    new()
                    {
                        Body = "Mun", Situation = "SrfLanded", BiomeSplit = true, BiomeKind = "map",
                        Biomes = new() { ("Midlands", BiomeLeft, 8) },
                    },
                },
            };
            return KerbalismCapture.BuildEditorPlan(
                "flight", 1, 1,
                experiments: new[] { new KeyValuePair<string, EditorExperimentRaw>("7", experiment) },
                drives: new EditorDrivesRaw { FileCapacity = FileSpace, SampleCapacity = 200, FileUnlimited = false, SampleUnlimited = false },
                thermal: new VesselThermalRaw { SolarCrossSection = Solar, BodyCrossSection = Body, BodyCrossSectionOrbitAverage = Average, SurfaceArea = Area, Emissivity = Emissivity, CrossSectionLeast = Least, CrossSectionMost = Most, CrossSectionMean = Mean },
                habitats: habitats);
        }
    }

    /// <summary>The Topic as the channel engine runs it: captures 0.25 s apart, each through the hold and then the change gate the channel declares.</summary>
    private sealed class Channel
    {
        private double _now;
        private readonly EditorPlanHold _hold = new();
        private readonly ChannelEmitter _emitter;

        public Channel() =>
            _emitter = new ChannelEmitter(new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)), () => _now);

        public int Sends { get; private set; }
        public Dictionary<string, object?>? LastSent { get; private set; }

        public void Capture(Dictionary<string, object?>? reading)
        {
            var decision = _emitter.Decide("kerbalism.editorPlan", _hold.Take(reading), _now);
            _now += 0.25;
            if (!decision.ShouldEmit) return;
            Sends++;
            LastSent = (Dictionary<string, object?>?)decision.Value;
        }

        public void Subscribe() => _emitter.NotifySubscribed("kerbalism.editorPlan");
    }

    private static double Thermal(Dictionary<string, object?>? plan, string field) =>
        (double)((Dictionary<string, object?>)plan!["thermal"]!)[field]!;

    private static void Drift(Craft craft, int i)
    {
        var wobble = i % 2 == 0 ? 1 : -1;
        craft.Solar = 5 + wobble * 1e-4 * i / 10;
        craft.Body = 4 - 1e-5 * i;
        craft.Average = 3 + wobble * 1e-7;
        craft.Area = 20 + 1e-6 * i;
        craft.Emissivity = 0.5 + wobble * 1e-5;
        craft.ScienceLeft = 12 - 1e-4 * i;
        craft.BiomeLeft = 6 - 1e-4 * i;
        craft.FileSpace = 500 - 1e-4 * i;
    }

    [Fact]
    public void A_craft_whose_figures_only_drift_is_sent_once_and_each_real_change_once_more()
    {
        var craft = new Craft();
        var channel = new Channel();
        for (var i = 0; i < 40; i++) { Drift(craft, i); channel.Capture(craft.Read()); }
        Assert.Equal(1, channel.Sends);

        craft.Habitats = 2;
        for (var i = 40; i < 70; i++) { Drift(craft, i); channel.Capture(craft.Read()); }
        Assert.Equal(2, channel.Sends);

        Drift(craft, 70);
        craft.FileSpace -= 12;
        channel.Capture(craft.Read());
        Assert.Equal(3, channel.Sends);
    }

    [Fact]
    public void A_hundred_drifting_captures_are_one_send()
    {
        var craft = new Craft();
        var channel = new Channel();
        for (var i = 0; i < 100; i++) { Drift(craft, i); channel.Capture(craft.Read()); }
        Assert.Equal(1, channel.Sends);
    }

    [Theory]
    [InlineData("solar", 0.049, false)]
    [InlineData("solar", 0.051, true)]
    [InlineData("body", 0.041, true)]
    [InlineData("average", 0.031, true)]
    [InlineData("area", 0.19, false)]
    [InlineData("area", 0.21, true)]
    [InlineData("emissivity", 0.004, false)]
    [InlineData("emissivity", 0.006, true)]
    [InlineData("science", -0.09, false)]
    [InlineData("science", -0.11, true)]
    [InlineData("biome", -0.11, true)]
    [InlineData("files", -0.09, false)]
    [InlineData("files", -0.11, true)]
    public void A_figure_is_sent_again_once_it_has_moved_past_its_threshold(string figure, double by, bool sent)
    {
        var craft = new Craft();
        var channel = new Channel();
        channel.Capture(craft.Read());
        switch (figure)
        {
            case "solar": craft.Solar += by; break;
            case "body": craft.Body += by; break;
            case "average": craft.Average += by; break;
            case "area": craft.Area += by; break;
            case "emissivity": craft.Emissivity += by; break;
            case "science": craft.ScienceLeft += by; break;
            case "biome": craft.BiomeLeft += by; break;
            case "files": craft.FileSpace += by; break;
            default: throw new ArgumentOutOfRangeException(nameof(figure));
        }
        channel.Capture(craft.Read());
        Assert.Equal(sent ? 2 : 1, channel.Sends);
    }

    [Fact]
    public void A_slow_drift_is_measured_from_what_was_last_sent_so_it_cannot_creep_away_unsent()
    {
        var craft = new Craft();
        var channel = new Channel();
        channel.Capture(craft.Read());
        for (var i = 1; i <= 30; i++) { craft.ScienceLeft = 12 - 0.01 * i; channel.Capture(craft.Read()); }
        Assert.Equal(3, channel.Sends);
        var subjects = (List<object>)((Dictionary<string, object?>)((List<object>)channel.LastSent!["experiments"]!)[0])["subjects"]!;
        Assert.InRange((double)((Dictionary<string, object?>)subjects[0])["scienceRemaining"]!, 11.7, 11.8);
    }

    [Theory]
    [InlineData("science")]
    [InlineData("files")]
    public void Reaching_nothing_left_is_sent_however_small_the_step(string figure)
    {
        var craft = new Craft { ScienceLeft = 0.05, FileSpace = 0.05 };
        var channel = new Channel();
        channel.Capture(craft.Read());
        if (figure == "science") craft.ScienceLeft = 0; else craft.FileSpace = 0;
        channel.Capture(craft.Read());
        Assert.Equal(2, channel.Sends);
    }

    [Fact]
    public void A_new_subscriber_is_given_the_reading_at_once()
    {
        var craft = new Craft();
        var channel = new Channel();
        channel.Capture(craft.Read());
        channel.Subscribe();
        craft.Solar += 0.001;
        channel.Capture(craft.Read());
        Assert.Equal(2, channel.Sends);
        Assert.Equal(5, Thermal(channel.LastSent, "solarCrossSection"));
    }

    [Fact]
    public void A_measured_area_that_barely_moves_is_held_and_one_that_stops_being_measured_is_sent()
    {
        var craft = new Craft();
        var channel = new Channel();
        channel.Capture(craft.Read());
        channel.Subscribe();
        craft.Least += 0.001;
        craft.Most += 0.001;
        craft.Mean += 0.001;
        channel.Capture(craft.Read());
        Assert.Equal(2, Thermal(channel.LastSent, "crossSectionLeast"));
        Assert.Equal(8, Thermal(channel.LastSent, "crossSectionMost"));
        Assert.Equal(4, Thermal(channel.LastSent, "crossSectionMean"));
        var sends = channel.Sends;
        craft.Least = craft.Most = craft.Mean = null;
        channel.Capture(craft.Read());
        Assert.Equal(sends + 1, channel.Sends);
        Assert.Null(((Dictionary<string, object?>)channel.LastSent!["thermal"]!)["crossSectionMean"]);
    }

    [Fact]
    public void A_withdrawn_reading_is_forgotten()
    {
        var craft = new Craft();
        var channel = new Channel();
        channel.Capture(craft.Read());
        channel.Capture(null);
        craft.Solar += 0.001;
        channel.Capture(craft.Read());
        Assert.Equal(3, channel.Sends);
        Assert.Equal(5.001, Thermal(channel.LastSent, "solarCrossSection"));
    }

    [Fact]
    public void A_figure_that_stops_being_read_is_sent()
    {
        var channel = new Channel();
        channel.Capture(new Craft().Read());
        var unread = new Craft().Read();
        unread["driveFileCapacity"] = null;
        channel.Capture(unread);
        Assert.Equal(2, channel.Sends);
    }

    /* A core that skips comparing after a run of changes sends the held instance no more than any other, because the hold keeps giving back the one it holds for as long as the craft is still. */
    [Fact]
    public void After_four_changes_in_a_row_a_still_craft_is_given_back_as_the_one_instance_held()
    {
        var craft = new Craft();
        var hold = new EditorPlanHold();
        hold.Take(craft.Read());
        Dictionary<string, object?>? held = null;
        for (var i = 0; i < 4; i++)
        {
            craft.FileSpace -= 1;
            var next = hold.Take(craft.Read());
            Assert.NotSame(held, next);
            held = next;
        }
        for (var i = 0; i < 60; i++) Assert.Same(held, hold.Take(craft.Read()));
    }
}
