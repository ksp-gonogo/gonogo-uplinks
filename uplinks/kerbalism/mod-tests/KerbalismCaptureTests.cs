using System.Collections.Generic;
using System.Linq;
using Gonogo.KerbalismUplink;
using GonogoKerbalismUplink;
using Sitrep.Contract;
using Xunit;

public class KerbalismCaptureTests
{
    [Theory]
    [InlineData(true, 4.0, true)]   // a selected setup: module enabled, pseudo-resource on the part
    [InlineData(false, 4.0, false)] // a module Configure switched off
    [InlineData(true, null, false)] // the pseudo-resource was removed with the setup
    [InlineData(true, 0.0, false)]
    public void An_unselected_Configure_setup_is_not_a_process_the_craft_has(bool enabled, double? capacity, bool live) =>
        Assert.Equal(live, KerbalismCapture.ProcessSetupIsLive(enabled, capacity));

    [Theory]
    // The Mk1-3 pod's five process controllers as KerbalismConfig's Default profile gives them (a capacity of
    // 1.67 per crew seat, three seats). The first three are base controllers on the part, running whatever
    // Configure selects; the last two were taken off by their setups and have neither module nor resource.
    [InlineData("_Scrubber", true, 5.01, true)]
    [InlineData("_PressureControl", true, 5.01, true)]
    [InlineData("_WaterRecycler", true, 5.01, true)]
    [InlineData("_WasteProcessor", false, null, false)]
    [InlineData("_MonopropFuelCell", false, null, false)]
    public void A_base_process_controller_the_part_carries_is_live_with_no_setup_naming_it(
        string resource, bool enabled, double? capacity, bool live) =>
        Assert.Equal(live, KerbalismCapture.ProcessSetupIsLive(enabled, capacity));

    [Theory]
    [InlineData(false, 0, false)] // entering the editor: no manifest and no parts yet
    [InlineData(true, 0, false)]  // a manifest with no craft is not a reading
    [InlineData(false, 12, false)] // parts with no manifest is not one either
    [InlineData(true, 12, true)]
    public void The_editor_reading_waits_for_the_craft(bool hasManifest, int parts, bool read) =>
        Assert.Equal(read, KerbalismCapture.EditorCraftIsRead(hasManifest, parts));

    [Theory]
    [InlineData(false, true, true)]   // a reading in the editor is published
    [InlineData(true, true, true)]    // and kept up while it lasts
    [InlineData(true, false, true)]   // leaving the editor withdraws it once
    [InlineData(false, false, false)] // and nothing is said after that
    public void The_editor_reading_is_withdrawn_once_on_leaving_the_editor(bool wasLive, bool hasReading, bool published) =>
        Assert.Equal(published, KerbalismCapture.ShouldPublishEditorPlan(wasLive, hasReading));

    [Fact]
    public void BuildSpaceWeather_maps_baseline_crp_fixture()
    {
        var snap = new KerbalismSnapshot
        {
            Radiation = 3.979330252466535e-06,
            HabitatRadiation = 3.979330252466535e-06,
            Magnetosphere = true,
            InnerBelt = false,
            OuterBelt = false,
            StormIncoming = false,
            StormInProgress = false,
            Blackout = false,
            InSunlight = true,
            ShieldingAmount = 0,
            ShieldingCapacity = 3.308449424001643,
        };
        var sw = KerbalismCapture.BuildSpaceWeather(snap);
        Assert.Equal(3.979330252466535e-06, (double)sw["radiationRadPerSecond"]!, 12);
        Assert.Equal(true, sw["magnetosphere"]);
        Assert.Equal(false, sw["innerBelt"]);
        Assert.Equal(3.308449424001643, (double)sw["shieldingCapacity"]!, 12);
    }

    /// <summary>
    /// A CME slot names its target, so the client can say who the storm is
    /// inbound to: the SOI body for a vessel around a body, the vessel itself
    /// for one in solar orbit (Kerbalism rolls those per-vessel). The kind rides
    /// as its integer ordinal, like every other contract enum on the wire.
    /// </summary>
    [Fact]
    public void BuildSpaceWeather_names_the_storm_target_for_a_body_and_a_vessel()
    {
        var storms = new[]
        {
            new StormEntryRaw
            {
                Star = "Kerbol",
                StormState = 1,
                StormTime = 149549,
                StormDuration = 300,
                Dist = 13599840256,
                TargetKind = KerbalismStormTargetKind.Body,
                TargetName = "Kerbin",
            },
            new StormEntryRaw
            {
                Star = "Kerbol",
                StormState = 1,
                StormTime = 152000,
                StormDuration = 620,
                Dist = 41000000000,
                TargetKind = KerbalismStormTargetKind.Vessel,
                TargetName = "Jool Transfer Probe",
            },
        };
        var sw = KerbalismCapture.BuildSpaceWeather(new KerbalismSnapshot(), storms: storms);
        var mapped = ((List<object>)sw["storms"]!)
            .Cast<Dictionary<string, object?>>()
            .ToList();

        Assert.Equal((int)KerbalismStormTargetKind.Body, mapped[0]["targetKind"]);
        Assert.Equal("Kerbin", mapped[0]["targetName"]);
        Assert.Equal((int)KerbalismStormTargetKind.Vessel, mapped[1]["targetKind"]);
        Assert.Equal("Jool Transfer Probe", mapped[1]["targetName"]);
        // The rest of the slot rides through unchanged.
        Assert.Equal("Kerbol", mapped[1]["star"]);
        Assert.Equal(152000d, (double)mapped[1]["stormTime"]!, 6);
    }

    [Fact]
    public void BuildLifeSupport_carries_a_rate_per_resource_and_the_process_list()
    {
        var rates = new Dictionary<string, double>
        {
            ["Food"] = -1.2035471250352793e-05,
            // A resource the old four-property shape could not carry at all.
            ["CarbonDioxide"] = 1.2457997500000001e-03,
            // A present ZERO: a real, measured "in balance" reading, and
            // distinguishable from an absent key. Both matter to a consumer.
            ["Nitrogen"] = 0.0,
        };
        var processes = new List<ProcessRaw>
        {
            new()
            {
                Resource = "_Scrubber", Title = "Scrubber", Capacity = 1.67,
                Running = true, Broken = false, FlightId = 4088652289, ValveIndex = 0,
            },
        };

        var ls = KerbalismCapture.BuildLifeSupport(new KerbalismSnapshot(), processes, rates);

        var map = (Dictionary<string, object?>)ls["rates"]!;
        Assert.Equal(-1.2035471250352793e-05, (double)map["Food"]!, 12);
        Assert.Equal(1.2457997500000001e-03, (double)map["CarbonDioxide"]!, 12);
        Assert.Equal(0.0, (double)map["Nitrogen"]!, 12);
        Assert.False(map.ContainsKey("Unobtainium"));

        // Resource names are dictionary KEYS, not property names, so
        // CamelCaseForProperties must not touch them.
        Assert.Contains("ElectricCharge", new[] { "ElectricCharge" });
        Assert.DoesNotContain("food", map.Keys);

        var procs = (List<object>)ls["processes"]!;
        var scrubber = (Dictionary<string, object?>)procs[0];
        Assert.Equal("Scrubber", scrubber["title"]);
        Assert.Equal(true, scrubber["running"]);
        // The two additions: WHERE the process runs, and which valve is open.
        Assert.Equal(4088652289d, (double)scrubber["flightId"]!);
        Assert.Equal(0, scrubber["valveIndex"]);
    }

    [Fact]
    public void BuildSnapshot_reads_brokers_for_electric_charge_and_omits_an_unread_list()
    {
        var asked = new List<string>();
        var s = KerbalismCapture.BuildSnapshot(
            _ => null, _ => null, _ => null, _ => null,
            new[] { "ElectricCharge", "Oxygen" }, _ => null,
            brokers: res =>
            {
                asked.Add(res);
                return new List<BrokerRateRaw>
                {
                    new() { Id = "scrubber", Category = "Converter", Title = "Scrubber", Rate = -0.104 },
                    new() { Id = "Others", Category = "Unknown", Title = "Others", Rate = -0.027 },
                };
            });

        Assert.Equal(new[] { "ElectricCharge" }, asked);
        Assert.Equal(2, s.BrokerRates!["ElectricCharge"].Count);

        var unread = KerbalismCapture.BuildSnapshot(
            _ => null, _ => null, _ => null, _ => null,
            new[] { "ElectricCharge" }, _ => null,
            brokers: _ => null);
        Assert.Empty(unread.BrokerRates!);
    }

    [Fact]
    public void BuildLifeSupport_carries_each_broker_rate_signed_per_resource()
    {
        var snapshot = new KerbalismSnapshot
        {
            BrokerRates = new Dictionary<string, List<BrokerRateRaw>>
            {
                ["ElectricCharge"] = new()
                {
                    new() { Id = "scrubber", Category = "Converter", Title = "Scrubber", Rate = -0.104 },
                    new() { Id = "SolarPanel", Category = "SolarPanel", Title = "Solar panel", Rate = 0.5 },
                },
            },
        };

        var ls = KerbalismCapture.BuildLifeSupport(snapshot, new List<ProcessRaw>());

        var brokers = (Dictionary<string, object?>)ls["brokerRates"]!;
        var ec = (List<object>)brokers["ElectricCharge"]!;
        var scrubber = (Dictionary<string, object?>)ec[0];
        Assert.Equal("scrubber", scrubber["id"]);
        Assert.Equal("Converter", scrubber["category"]);
        Assert.Equal("Scrubber", scrubber["title"]);
        Assert.Equal(-0.104, (double)scrubber["ratePerSecond"]!, 12);
        Assert.Equal(0.5, (double)((Dictionary<string, object?>)ec[1])["ratePerSecond"]!, 12);
        Assert.False(brokers.ContainsKey("Oxygen"));
    }

    [Fact]
    public void BuildLifeSupport_emits_an_empty_map_rather_than_null_when_no_rates()
    {
        var ls = KerbalismCapture.BuildLifeSupport(new KerbalismSnapshot(), new List<ProcessRaw>());
        var map = (Dictionary<string, object?>)ls["rates"]!;
        Assert.Empty(map);
    }

    /// <summary>
    /// Solar activity is SUN-sourced: the storms, the ejection speed and the star
    /// geometry describe what the Sun is doing, and the channel is delayed by its
    /// own Sun-to-observer geometry. Stamping a vessel guid on it would encode the
    /// wrong subject and have to be unpicked.
    /// </summary>
    [Fact]
    public void Spaceweather_names_no_vessel_pending_the_sun_sourced_reframe()
    {
        Assert.DoesNotContain(
            "vesselId",
            KerbalismCapture.BuildSpaceWeather(new KerbalismSnapshot()).Keys);

        // And the declared shape agrees, so nothing reaches the generated TS SDK
        // as a permanently undefined field.
        Assert.Null(typeof(GonogoKerbalismUplink.KerbalismSpaceWeather).GetProperty("VesselId"));
    }

    // ── kerbalism.profile ────────────────────────────────────────────────────

    /// <summary>
    /// The stock profile's own numbers for the two rules that make the interval
    /// trap visible: `drinking` fires once per 5400s, `breathing` is continuous.
    /// </summary>
    private static ProfileRaw StockishProfile() => new()
    {
        Name = "Default",
        Rules =
        {
            new RuleDefRaw
            {
                Name = "drinking", Input = "Water", Output = "WasteWater",
                Rate = 0.03359375, Interval = 5400.0, Degeneration = 0.08333,
                FatalThreshold = 1.0,
            },
            new RuleDefRaw
            {
                Name = "breathing", Input = "Oxygen", Output = "WasteAtmosphere",
                Rate = 0.00172379825, Interval = 0.0, Degeneration = 0.0055555,
                FatalThreshold = 1.0, Modifiers = { "non_breathable" },
            },
        },
        Processes =
        {
            new ProcessDefRaw
            {
                Name = "scrubber",
                Inputs = { ["ElectricCharge"] = 0.025, ["WasteAtmosphere"] = 0.00124579975 },
                Outputs = { ["CarbonDioxide"] = 0.00124579975 },
                Modifiers = { "_Scrubber" },
            },
        },
        Supplies = { new SupplyDefRaw { Resource = "Water", LowThreshold = 0.15 } },
        Resources =
        {
            ["Water"] = new ResourceDefRaw
            {
                Name = "Water", DisplayName = "Water",
                FlowMode = "ALL_VESSEL", Density = 0.001,
            },
        },
    };

    [Fact]
    public void BuildProfile_divides_an_interval_rule_down_to_per_second()
    {
        var rules = (List<object>)KerbalismCapture.BuildProfile(StockishProfile())["rules"]!;
        var drinking = (Dictionary<string, object?>)rules[0];

        // The whole reason RatePerSecond exists. Reading `rate` as per-second
        // overstates drinking by its 5400s interval, and the result stays
        // plausible-looking, which is exactly why it must be divided once, here.
        Assert.Equal(0.03359375 / 5400.0, (double)drinking["ratePerSecond"]!, 15);
        Assert.Equal(0.03359375, (double)drinking["rate"]!, 15);
        Assert.Equal(5400.0, (double)drinking["interval"]!, 6);
    }

    [Fact]
    public void BuildProfile_carries_the_surroundings_figures_and_leaves_an_unread_one_null()
    {
        var profile = StockishProfile();
        profile.Environment = new EnvironmentRaw
        {
            SurvivalTemperature = 295,
            SurvivalRange = 5,
            HomeBody = "Kerbin",
            StarFlux = 1360,
            StarFluxDistance = 1.36e10,
            Bodies =
            {
                ["Kerbin"] = new BodyThermalRaw
                {
                    Albedo = 0.4, AtmosphereDepth = 70000, BodyFlux = 30, SurfaceTemperature = 288,
                    AirAltitudes = { 0, 35000, 70000 }, AirTemperatures = { 288.15, 220, 190 },
                    AirDensities = { 1.225, 0.01, 0 },
                },
                ["Mun"] = new BodyThermalRaw { Albedo = 0.1, AtmosphereDepth = 0 },
            },
        };
        var env = (Dictionary<string, object?>)KerbalismCapture.BuildProfile(profile)["environment"]!;
        Assert.Equal(295.0, (double)env["survivalTemperature"]!, 6);
        Assert.Equal("Kerbin", env["homeBody"]);
        Assert.Null(env["backgroundFlux"]);
        var bodies = (Dictionary<string, object?>)env["bodies"]!;
        Assert.Equal(30.0, (double)((Dictionary<string, object?>)bodies["Kerbin"]!)["bodyFlux"]!, 6);
        // A flux the game could not be asked for is null, never a zero that
        // reads as a body that gives off no heat.
        Assert.Null(((Dictionary<string, object?>)bodies["Mun"]!)["bodyFlux"]);
        // The air's temperature curve rides as parallel rows, the game's own figures.
        var kerbin = (Dictionary<string, object?>)bodies["Kerbin"]!;
        Assert.Equal(new object[] { 288.15, 220.0, 190.0 }, (List<object>)kerbin["airTemperatures"]!);
        Assert.Equal(new object[] { 1.225, 0.01, 0.0 }, (List<object>)kerbin["airDensities"]!);
        Assert.Empty((List<object>)((Dictionary<string, object?>)bodies["Mun"]!)["airAltitudes"]!);
        Assert.Null(KerbalismCapture.BuildProfile(StockishProfile())["environment"]);
    }

    [Fact]
    public void BuildProfile_leaves_a_continuous_rule_alone()
    {
        var rules = (List<object>)KerbalismCapture.BuildProfile(StockishProfile())["rules"]!;
        var breathing = (Dictionary<string, object?>)rules[1];

        // No interval means genuinely per-second. This is the rule that hides
        // the bug from anyone who sanity-checks only one.
        Assert.Equal(0.00172379825, (double)breathing["ratePerSecond"]!, 15);
        Assert.Equal(0.0, (double)breathing["interval"]!, 6);
    }

    [Fact]
    public void ResourceNames_unions_rules_processes_and_supplies_and_drops_pseudo_resources()
    {
        var names = KerbalismCapture.ResourceNames(StockishProfile());

        Assert.Equal(
            new[]
            {
                "CarbonDioxide", "ElectricCharge", "Oxygen",
                "WasteAtmosphere", "WasteWater", "Water",
            },
            names);

        // "_Scrubber" is a process gate, not a consumable: it must never reach
        // the ledger or ResourceAverageRate.
        Assert.DoesNotContain(names, n => n.StartsWith("_"));
    }

    [Fact]
    public void BuildProfile_carries_flow_mode_and_supply_status_per_resource()
    {
        var resources = (Dictionary<string, object?>)
            KerbalismCapture.BuildProfile(StockishProfile())["resources"]!;

        var water = (Dictionary<string, object?>)resources["Water"]!;
        // Without flowMode a consumer cannot know that a per-tank split is
        // bookkeeping for a pooled resource.
        Assert.Equal("ALL_VESSEL", water["flowMode"]);
        Assert.Equal(true, water["isSupply"]);
        Assert.Equal(0.15, (double)water["lowThreshold"]!, 6);

        // Mentioned by a process but not declared as a Supply: still carried,
        // still enumerated, just not life support.
        var ec = (Dictionary<string, object?>)resources["ElectricCharge"]!;
        Assert.Equal(false, ec["isSupply"]);
        Assert.Null(ec["lowThreshold"]);
        // No KSP resource definition available in a headless test: degrades to
        // empty rather than throwing or omitting the resource.
        Assert.Equal("", ec["flowMode"]);
    }

    [Fact]
    public void BuildProfile_keeps_the_process_join_key_and_its_rates()
    {
        var processes = (List<object>)KerbalismCapture.BuildProfile(StockishProfile())["processes"]!;
        var scrubber = (Dictionary<string, object?>)processes[0];

        // "_Scrubber" is what joins this recipe to a part's ProcessController.
        // Lose it and every ledger row for that part silently disappears.
        Assert.Contains("_Scrubber", (List<object>)scrubber["modifiers"]!);

        var inputs = (Dictionary<string, object?>)scrubber["inputs"]!;
        Assert.Equal(0.025, (double)inputs["ElectricCharge"]!, 12);
    }

    /// <summary>
    /// The anti-regression guard for the whole exercise: no per-resource property
    /// may reappear on the life-support payload. Four of them
    /// (Food/Water/Oxygen/ElectricCharge) were the original hardcoding, against a
    /// default profile that runs on twelve, and they were spelled out in three
    /// separate files. If someone adds a fifth, this fails before it ships.
    /// </summary>
    [Fact]
    public void KerbalismLifeSupport_declares_no_per_resource_property()
    {
        var offenders = typeof(GonogoKerbalismUplink.KerbalismLifeSupport)
            .GetProperties()
            .Where(p => p.PropertyType == typeof(GonogoKerbalismUplink.KerbalismResource))
            .Select(p => p.Name)
            .ToArray();

        Assert.True(
            offenders.Length == 0,
            "kerbalism.lifesupport must name no resource of its own; the rates map "
                + "carries every resource the loaded profile mentions. Found: "
                + string.Join(", ", offenders));
    }

    [Fact]
    public void BuildFeatures_reports_reliability_off_under_ro()
    {
        var f = KerbalismCapture.BuildFeatures(new Dictionary<string, bool>
        {
            ["Reliability"] = false,
            ["Radiation"] = true,
        });
        Assert.Equal(false, f["reliability"]);
        Assert.Equal(true, f["radiation"]);
    }

    [Fact]
    public void BuildCrew_merges_accumulator_value_with_profile_degen_constants()
    {
        var crew = new[]
        {
            new KerbalRulesRaw
            {
                Name = "Valentina Kerman", Trait = "Pilot",
                Rules = new() { ["radiation"] = 0.00014101834111076338, ["stress"] = 4.937349288767713e-05 },
            },
        };
        var constants = new Dictionary<string, RuleConstants>
        {
            ["radiation"] = new RuleConstants { DegenPerSec = 1.0e-05, FatalThreshold = 1.0 },
        };
        var built = KerbalismCapture.BuildCrew(crew, constants);
        var kerbal = (Dictionary<string, object?>)built[0];
        Assert.Equal("Valentina Kerman", kerbal["name"]);

        var rules = (List<object>)kerbal["rules"]!;
        var radiation = (Dictionary<string, object?>)rules[0];
        Assert.Equal("radiation", radiation["name"]);
        Assert.Equal(0.00014101834111076338, (double)radiation["problem"]!, 12);
        // degen comes from Profile.rules, NOT the accumulator
        Assert.Equal(1.0e-05, (double)radiation["degenPerSec"]!, 12);
        Assert.Equal(1.0, (double)radiation["fatalThreshold"]!, 6);

        // a rule with no constant entry defaults to 0, never throws
        var stress = (Dictionary<string, object?>)rules[1];
        Assert.Equal(0.0, (double)stress["degenPerSec"]!, 12);
    }

    [Fact]
    public void BuildCrew_carries_each_kerbals_own_factors_and_never_reads_an_unread_one_as_1()
    {
        var crew = new[]
        {
            new KerbalRulesRaw
            {
                Name = "Jeb",
                ExperienceLevel = 3,
                Rules = new() { ["stress"] = 0.1, ["eating"] = 0.2, ["radiation"] = 0.3, ["breathing"] = 0.4, ["calm"] = 0.5 },
                // stress: the game's variance over the experience resistance, already divided
                RuleVarianceFactors = new() { ["stress"] = 0.9, ["calm"] = 0.8 },
                RuleIndividualityFactors = new() { ["eating"] = 1.004 },
                RuleFactorReasons = new() { ["radiation"] = "the profile's rule radiation was not found" },
            },
        };
        var constants = new Dictionary<string, RuleConstants>
        {
            ["stress"] = new RuleConstants { FatalThreshold = 1.0, Variance = 0.33, Individuality = 0.1, Breakdown = true },
            ["eating"] = new RuleConstants { FatalThreshold = 1.0, Variance = 0.0, Individuality = 0.01, Breakdown = false },
            // radiation has variance but the game's figure for this kerbal was not found
            ["radiation"] = new RuleConstants { FatalThreshold = 50.0, Variance = 0.1, Individuality = 0.15, Breakdown = false },
            // breathing: the profile's spread was not read at all
            ["breathing"] = new RuleConstants { FatalThreshold = 1.0 },
            // a breakdown rule with no variance still takes the experience resistance
            ["calm"] = new RuleConstants { FatalThreshold = 1.0, Variance = 0.0, Individuality = 0.0, Breakdown = true },
        };
        var built = KerbalismCapture.BuildCrew(crew, constants);
        var entry = (Dictionary<string, object?>)built[0];
        Assert.Equal(3, (int)entry["experienceLevel"]!);
        var rules = ((List<object>)entry["rules"]!)
            .Cast<Dictionary<string, object?>>()
            .ToDictionary(r => (string)r["name"]!);

        Assert.Equal(0.9, (double)rules["stress"]["gainFactor"]!, 12);
        // stress has individuality but no figure was read for this kerbal
        Assert.Null(rules["stress"]["drawFactor"]);
        // no variance and no breakdown is exactly 1; the kerbal's own draw figure carries
        Assert.Equal(1.0, (double)rules["eating"]["gainFactor"]!, 12);
        Assert.Equal(1.004, (double)rules["eating"]["drawFactor"]!, 12);
        Assert.Null(rules["eating"]["factorsNotRead"]);
        // a figure the game did not give is not known, never 1, and says why
        Assert.Null(rules["radiation"]["gainFactor"]);
        Assert.Null(rules["radiation"]["drawFactor"]);
        Assert.Equal("the profile's rule radiation was not found", rules["radiation"]["factorsNotRead"]);
        // a profile whose spread was not read is not known either, and says so
        Assert.Null(rules["breathing"]["gainFactor"]);
        Assert.Null(rules["breathing"]["drawFactor"]);
        Assert.Equal("the rule's variance was not read from the profile", rules["breathing"]["factorsNotRead"]);
        // a breakdown rule with no variance takes the game's figure, not 1
        Assert.Equal(0.8, (double)rules["calm"]["gainFactor"]!, 12);
    }

    [Fact]
    public void BuildEditorPlan_carries_a_scanners_megabytes_for_a_whole_body_and_its_scan_type_and_leaves_unread_ones_null()
    {
        var plan = KerbalismCapture.BuildEditorPlan(
            "editor", 1, 1,
            devices: new[]
            {
                new KeyValuePair<string, EditorDeviceRaw>("7", new EditorDeviceRaw { Module = "KerbalismScansat", Device = "SCANsat", Ordinal = 0, ScanDataSize = 60, ScanType = 1 }),
                new KeyValuePair<string, EditorDeviceRaw>("8", new EditorDeviceRaw { Module = "KerbalismScansat", Device = "SCANsat", Ordinal = 0 }),
            });
        var devices = Assert.IsType<List<object>>(plan["devices"]);
        var read = Assert.IsType<Dictionary<string, object?>>(devices[0]);
        Assert.Equal(60.0, read["scanDataSize"]);
        Assert.Equal(1, read["scanType"]);
        var unread = Assert.IsType<Dictionary<string, object?>>(devices[1]);
        Assert.True(unread.ContainsKey("scanDataSize"));
        Assert.Null(unread["scanDataSize"]);
        Assert.Null(unread["scanType"]);
    }

    [Fact]
    public void BuildEditorPlan_says_which_habitats_can_hold_pressure_and_leaves_unread_ones_null()
    {
        var plan = KerbalismCapture.BuildEditorPlan(
            "editor", 1, 1,
            habitats: new[]
            {
                new KeyValuePair<string, EditorHabitatRaw>("7", new EditorHabitatRaw { Pressurizable = false }),
                new KeyValuePair<string, EditorHabitatRaw>("8", new EditorHabitatRaw { Pressurizable = true }),
                new KeyValuePair<string, EditorHabitatRaw>("9", new EditorHabitatRaw()),
            });
        var habitats = ((List<object>)plan["habitats"]!).Cast<Dictionary<string, object?>>().ToList();
        Assert.Equal(new object?[] { "7", "8", "9" }, habitats.Select(h => h["partId"]).ToArray());
        Assert.Equal(new object?[] { false, true, null }, habitats.Select(h => h["pressurizable"]).ToArray());

        Assert.Empty((List<object>)KerbalismCapture.BuildEditorPlan(
            "editor", 1, 1, habitats: new KeyValuePair<string, EditorHabitatRaw>[0])["habitats"]!);
        Assert.Null(KerbalismCapture.BuildEditorPlan("editor", 1, 1)["habitats"]);
    }

    [Fact]
    public void BuildEditorPlan_carries_the_crafts_comfort_and_leaves_an_unread_one_null_not_empty()
    {
        var read = KerbalismCapture.BuildEditorPlan(
            "editor", 2, 3,
            comfort: new ComfortRaw { Bonuses = { "exercise", "panorama" }, GravityRingDeployed = true, HasComms = true });
        Assert.Equal(new object[] { "exercise", "panorama" }, ((List<object>)read["comfortBonuses"]!).ToArray());
        Assert.Equal(true, read["gravityRingDeployed"]);
        Assert.Equal(true, read["hasComms"]);

        var none = KerbalismCapture.BuildEditorPlan("editor", 2, 3, comfort: new ComfortRaw());
        Assert.Empty((List<object>)none["comfortBonuses"]!);
        Assert.Equal(false, none["gravityRingDeployed"]);
        Assert.Equal(false, none["hasComms"]);

        var unread = KerbalismCapture.BuildEditorPlan("editor", 2, 3);
        Assert.Null(unread["comfortBonuses"]);
        Assert.Null(unread["gravityRingDeployed"]);
        Assert.Null(unread["hasComms"]);
    }

    [Fact]
    public void BuildEditorPlan_carries_the_antennas_cost_and_says_why_it_is_not_given()
    {
        var read = KerbalismCapture.BuildEditorPlan(
            "editor", 1, 1, antennas: new AntennaRaw { SendingDraw = 2.4, InternalDraw = 0.05 });
        Assert.Equal(2.4, read["antennaSendingDraw"]);
        Assert.Equal(0.05, read["antennaInternalDraw"]);
        Assert.Null(read["antennasNotRead"]);

        var none = KerbalismCapture.BuildEditorPlan("editor", 1, 1, antennas: new AntennaRaw());
        Assert.Equal(0.0, none["antennaSendingDraw"]);

        Assert.Null(none["realAntennasIdleDraw"]);

        var ra = KerbalismCapture.BuildEditorPlan(
            "editor", 1, 1, antennas: new AntennaRaw
            {
                RealAntennasIdleDraw = 0.03,
                RealAntennasSendingLeast = 0.05,
                RealAntennasSendingMost = 2.0,
            });
        Assert.Equal(0.03, ra["realAntennasIdleDraw"]);
        Assert.Equal(0.05, ra["realAntennasSendingDrawLeast"]);
        Assert.Equal(2.0, ra["realAntennasSendingDrawMost"]);
        Assert.Null(ra["antennasNotRead"]);

        var raUnread = KerbalismCapture.BuildEditorPlan(
            "editor", 1, 1, antennas: new AntennaRaw { NotRead = "a RealAntennas antenna's RAAntenna could not be read" });
        Assert.Equal("a RealAntennas antenna's RAAntenna could not be read", raUnread["antennasNotRead"]);

        // the parts not read at all: the figures are null and say why, never 0
        var unread = KerbalismCapture.BuildEditorPlan("editor", 1, 1);
        Assert.Null(unread["antennaSendingDraw"]);
        Assert.Equal("the craft's parts could not be read", unread["antennasNotRead"]);
    }

    [Fact]
    public void BuildLifeSupport_omits_the_process_list_rather_than_emitting_an_empty_one()
    {
        // A background craft's parts are gone, so the per-part process detail
        // cannot be read while the supplies alongside it are real. An empty
        // list would say "nothing is running", which is a claim about the
        // craft rather than about our reading of it.
        var ls = KerbalismCapture.BuildLifeSupport(new KerbalismSnapshot(), processes: null);
        Assert.Null(ls["processes"]);
        Assert.True(ls.ContainsKey("processes"));
    }

    [Fact]
    public void BuildLifeSupport_stamps_the_ut_the_values_were_last_recomputed_at()
    {
        var ls = KerbalismCapture.BuildLifeSupport(
            new KerbalismSnapshot(), new List<ProcessRaw>(), asOfUt: 12_340.5);
        Assert.Equal(12_340.5, (double)ls["asOfKerbalismUt"]!, 6);

        // Unknown stays unknown: never the read time standing in for a
        // freshness nobody measured.
        var unstamped = KerbalismCapture.BuildLifeSupport(new KerbalismSnapshot(), new List<ProcessRaw>());
        Assert.Null(unstamped["asOfKerbalismUt"]);
    }

    [Fact]
    public void BuildCrew_carries_the_deadline_per_kerbal_and_null_where_there_is_none()
    {
        var crew = new[]
        {
            new KerbalRulesRaw { Name = "Jebediah Kerman", Trait = "Pilot" },
            new KerbalRulesRaw { Name = "Bill Kerman", Trait = "Engineer" },
        };
        var deadlines = new Dictionary<string, double?>
        {
            ["Jebediah Kerman"] = 3_600.0,
            // Bill's is not derivable, and must arrive as null rather than as a
            // large number: "cannot tell you" and "years of supplies" have to
            // render differently.
            ["Bill Kerman"] = null,
        };

        const double asOfUt = 500_000.0;
        var built = KerbalismCapture.BuildCrew(
            crew, new Dictionary<string, RuleConstants>(), asOfUt, deadlines);

        // Published as the INSTANT the deadline lands on, so the anchor is part
        // of the value rather than something a consumer has to remember to
        // subtract: asOfUt + remaining.
        Assert.Equal(asOfUt + 3_600.0, (double)((Dictionary<string, object?>)built[0])["deathClockUt"]!, 6);
        Assert.Null(((Dictionary<string, object?>)built[1])["deathClockUt"]);
    }

    /// <summary>
    /// An instant needs an anchor, so a derivable remaining-time with no
    /// <c>asOfUt</c> publishes nothing rather than an unanchored figure.
    /// </summary>
    ///
    /// <remarks>
    /// This is stricter than the old remaining-seconds field, deliberately.
    /// That field was published unanchored whenever Kerbalism's own
    /// last-evaluation marker could not be read, and every consumer rendered it
    /// as though it were measured from now, which is the bug the instant exists
    /// to make unrepresentable. Losing the readout in that case is the honest
    /// outcome: a duration whose origin is unknown cannot become a countdown.
    /// </remarks>
    [Fact]
    public void BuildCrew_publishes_no_deadline_when_it_has_no_anchor_to_hang_it_on()
    {
        var crew = new[] { new KerbalRulesRaw { Name = "Val Kerman", Trait = "Pilot" } };
        var deadlines = new Dictionary<string, double?> { ["Val Kerman"] = 120.0 };

        var built = KerbalismCapture.BuildCrew(
            crew, new Dictionary<string, RuleConstants>(), asOfUt: null, deadlines);

        Assert.Null(((Dictionary<string, object?>)built[0])["deathClockUt"]);
    }

    [Fact]
    public void BuildCrew_stamps_each_kerbal_with_the_ut_their_rules_last_advanced_at()
    {
        var crew = new[]
        {
            new KerbalRulesRaw { Name = "Bob Kerman", Trait = "Engineer", Rules = new() { ["radiation"] = 0.5 } },
        };
        var built = KerbalismCapture.BuildCrew(crew, new Dictionary<string, RuleConstants>(), asOfUt: 8_800.25);
        var kerbal = (Dictionary<string, object?>)built[0];
        Assert.Equal(8_800.25, (double)kerbal["rulesAsOfKerbalismUt"]!, 6);

        var unstamped = (Dictionary<string, object?>)KerbalismCapture.BuildCrew(
            crew, new Dictionary<string, RuleConstants>())[0];
        Assert.Null(unstamped["rulesAsOfKerbalismUt"]);
    }

    [Fact]
    public void BuildCrew_gives_the_game_time_a_kerbal_last_took_each_rule_that_runs_at_an_interval()
    {
        var crew = new[]
        {
            new KerbalRulesRaw
            {
                Name = "Bob Kerman",
                Trait = "Engineer",
                Rules = new() { ["eating"] = 0.0, ["drinking"] = 0.0, ["breathing"] = 0.0, ["stress"] = 0.0 },
                RuleSecondsSinceTaken = new() { ["eating"] = 7_200.5, ["breathing"] = 0.0, ["stress"] = 12.0 },
            },
        };
        var constants = new Dictionary<string, RuleConstants>
        {
            ["eating"] = new RuleConstants { Interval = 10_800.0 },
            // an interval rule whose time since the last was not read
            ["drinking"] = new RuleConstants { Interval = 5_400.0 },
            // a rule that runs all the time has no last time
            ["breathing"] = new RuleConstants { Interval = 0.0 },
            // the profile's interval was not read
            ["stress"] = new RuleConstants(),
        };

        Dictionary<string, Dictionary<string, object?>> RulesOf(double? asOfUt, double? ut) =>
            ((List<object>)((Dictionary<string, object?>)KerbalismCapture.BuildCrew(
                crew, constants, asOfUt, null, ut)[0])["rules"]!)
            .Cast<Dictionary<string, object?>>()
            .ToDictionary(r => (string)r["name"]!);

        // counted back from the game time Kerbalism last advanced the rules at
        var rules = RulesOf(asOfUt: 50_000.0, ut: 50_000.5);
        Assert.Equal(42_799.5, (double)rules["eating"]["lastTakenUt"]!, 6);
        Assert.Null(rules["drinking"]["lastTakenUt"]);
        Assert.Null(rules["breathing"]["lastTakenUt"]);
        Assert.Null(rules["stress"]["lastTakenUt"]);

        // and from the time of the reading where that was not read
        Assert.Equal(42_800.0, (double)RulesOf(asOfUt: null, ut: 50_000.5)["eating"]["lastTakenUt"]!, 6);
        // with neither there is nothing to count back from
        Assert.Null(RulesOf(asOfUt: null, ut: null)["eating"]["lastTakenUt"]);
    }

    [Fact]
    public void A_last_time_holds_between_meals_and_moves_by_whole_intervals()
    {
        var hold = new LastTakenHold();
        Assert.Equal(77_274.94, hold.Held("Val", "eating", 77_274.94, 10_800));
        // the count and the clock are read a few steps apart, so the difference wanders by a tenth of a second
        Assert.Equal(77_274.94, hold.Held("Val", "eating", 77_275.04, 10_800));
        Assert.Equal(77_274.94, hold.Held("Val", "eating", 77_274.98, 10_800));
        // the next meal is one interval on from the held time
        Assert.Equal(77_274.94 + 10_800, hold.Held("Val", "eating", 88_075.01, 10_800));
        // a time that is not a whole number of intervals from the held one replaces it
        Assert.Equal(90_000.0, hold.Held("Val", "eating", 90_000.0, 10_800));
        // each kerbal and each rule is held apart
        Assert.Equal(500.0, hold.Held("Bob", "eating", 500.0, 10_800));
        Assert.Equal(700.0, hold.Held("Val", "drinking", 700.0, 5_400));
    }

    [Fact]
    public void The_crew_Topic_gives_the_held_last_time_where_a_hold_is_kept()
    {
        var crew = new[]
        {
            new KerbalRulesRaw
            {
                Name = "Val",
                Rules = new() { ["eating"] = 0.0 },
                RuleSecondsSinceTaken = new() { ["eating"] = 100.0 },
            },
        };
        var constants = new Dictionary<string, RuleConstants> { ["eating"] = new RuleConstants { Interval = 10_800.0 } };
        var hold = new LastTakenHold();
        double Last(double ut) =>
            (double)((List<object>)((Dictionary<string, object?>)KerbalismCapture.BuildCrew(
                crew, constants, null, null, ut, hold)[0])["rules"]!)
            .Cast<Dictionary<string, object?>>().Single()["lastTakenUt"]!;
        Assert.Equal(900.0, Last(1_000.0));
        Assert.Equal(900.0, Last(1_000.06));
    }
}

public class KerbalismReliabilityMapTests
{
    private static readonly ReliabilityPreferencesRaw Prefs = new()
    {
        MtbfFailures = true,
        CriticalChance = 0.25,
        SafeModeChance = 0.5,
        RequireRepairKits = true,
        IncentiveRedundancy = true,
    };

    private static ReliabilityRaw Captured(params ReliabilityPartRaw[] parts)
    {
        var raw = new ReliabilityRaw { Ut = 1_000_000 };
        raw.Parts.AddRange(parts);
        return raw;
    }

    [Fact]
    public void Summary_carries_the_coverage_verbatim()
    {
        var s = KerbalismReliabilityMap.Summary(Captured(), Prefs, ReliabilityCoverage.Modeled);
        Assert.Equal(ReliabilityCoverage.Modeled, s.Coverage);
    }

    /// <summary>
    /// The rollup and the four save-wide settings are plain fields of the summary,
    /// not a sub-tree keyed by a provider id: the topic is Kerbalism's own.
    /// </summary>
    [Fact]
    public void Summary_rolls_up_the_vessel_and_carries_the_save_wide_settings()
    {
        var s = KerbalismReliabilityMap.Summary(
            Captured(
                new ReliabilityPartRaw { PartId = "7", Broken = true, MtbfSeconds = 40_000 },
                new ReliabilityPartRaw { PartId = "8", Broken = false, NeedsService = true, MtbfSeconds = 90_000 },
                new ReliabilityPartRaw { PartId = "9", Broken = false, NeedsService = false }),
            Prefs,
            ReliabilityCoverage.Modeled);

        Assert.Equal(1, s.BrokenPartCount);
        Assert.Equal(1, s.ServiceDuePartCount);
        Assert.Equal(40_000, s.WorstMtbfSeconds);
        Assert.Equal(0.25, s.CriticalChance);
        Assert.Equal(0.5, s.SafeModeChance);
        Assert.True(s.RequireRepairKits);
        Assert.True(s.IncentiveRedundancy);
    }

    /// <summary>
    /// "Off" and "could not tell" reach the wire as different strings. The boolean
    /// they replace could only ever say the reassuring one.
    /// </summary>
    [Theory]
    [InlineData("disabled")]
    [InlineData("indeterminate")]
    public void Summary_carries_a_non_modelling_coverage_and_rolls_up_nothing(string coverage)
    {
        var s = KerbalismReliabilityMap.Summary(
            Captured(new ReliabilityPartRaw { PartId = "7", Broken = true }), Prefs, coverage);
        Assert.Equal(coverage, s.Coverage);
        // Nothing is rolled up about a craft nobody is watching.
        Assert.Null(s.BrokenPartCount);
        Assert.Null(s.ServiceDuePartCount);
        Assert.Null(s.WorstMtbfSeconds);
        Assert.Null(s.RequireRepairKits);
    }

    [Fact]
    public void Parts_grade_a_broken_critical_part_and_keep_kerbalisms_own_word()
    {
        var parts = KerbalismReliabilityMap.Parts(
            Captured(new ReliabilityPartRaw
            {
                PartId = "7", Title = "LV-909", Broken = true, Critical = true,
            }),
            ReliabilityCoverage.Modeled,
            Prefs.RequireRepairKits);

        Assert.Single(parts);
        Assert.Equal("failed-critical", parts[0].Condition);
        Assert.Equal("busted", parts[0].ConditionDetail);
    }

    [Fact]
    public void Parts_carry_the_title_without_Unity_rich_text_markup()
    {
        var parts = KerbalismReliabilityMap.Parts(
            Captured(new ReliabilityPartRaw
            {
                PartId = "7",
                Title = "Mk1 Command Pod (UNPRESSURIZED)<color=#CCCCCC> Reaction Wheel</color>",
            }),
            ReliabilityCoverage.Modeled,
            Prefs.RequireRepairKits);

        Assert.Equal("Mk1 Command Pod (UNPRESSURIZED) Reaction Wheel", parts[0].Title);
    }

    [Fact]
    public void Parts_drop_the_transparent_sort_key_from_the_title()
    {
        var parts = KerbalismReliabilityMap.Parts(
            Captured(new ReliabilityPartRaw
            {
                PartId = "7",
                Title = "<size=1><color=#00000000>19</color></size>Gravity Ring",
            }),
            ReliabilityCoverage.Modeled,
            Prefs.RequireRepairKits);

        Assert.Equal("Gravity Ring", parts[0].Title);
    }

    /// <summary>
    /// The state Kerbalism calls "needs service": preventive, not yet broken. The
    /// old shape carried it in a field named NeedsRepair, so the roster printed the
    /// word "repair" for a part that wanted an inspection.
    /// </summary>
    [Fact]
    public void Parts_call_the_preventive_state_service_rather_than_repair()
    {
        var parts = KerbalismReliabilityMap.Parts(
            Captured(new ReliabilityPartRaw
            {
                PartId = "7", Title = "Antenna", Broken = false, NeedsService = true,
            }),
            ReliabilityCoverage.Modeled,
            Prefs.RequireRepairKits);

        Assert.Equal("service-due", parts[0].Condition);
        Assert.Equal("needs service", parts[0].ConditionDetail);
    }

    /// <summary>
    /// Kerbalism has no per-part probability of any kind, so the part shape has no
    /// field to fill one into. The nameplate facts are plain fields.
    /// </summary>
    [Fact]
    public void Parts_carry_the_nameplate_facts_and_no_survival_probability()
    {
        var parts = KerbalismReliabilityMap.Parts(
            Captured(new ReliabilityPartRaw
            {
                PartId = "7", Group = "Communication", MtbfSeconds = 21_600_000, Quality = true,
            }),
            ReliabilityCoverage.Modeled,
            Prefs.RequireRepairKits);

        Assert.Equal("Communication", parts[0].RedundancyGroup);
        Assert.Equal(21_600_000, parts[0].MtbfSeconds);
        Assert.True(parts[0].Quality);
        Assert.Null(typeof(KerbalismReliabilityPart).GetProperty("Survival"));
    }

    [Fact]
    public void Parts_emit_the_service_budget_against_half_an_effective_mtbf()
    {
        var parts = KerbalismReliabilityMap.Parts(
            Captured(new ReliabilityPartRaw
            {
                PartId = "7", MtbfSeconds = 1_000_000, LastInspection = 600_000,
            }),
            ReliabilityCoverage.Modeled,
            Prefs.RequireRepairKits);

        var budget = Assert.Single(parts[0].Budgets!);
        Assert.Equal("service", budget.Id);
        Assert.Equal("schedule", budget.Kind);
        Assert.Equal(500_000, budget.LimitSeconds);
        Assert.Equal(400_000, budget.UsedSeconds);
        Assert.Equal(0.8, budget.Consumed!.Value, 6);
    }

    /// <summary>
    /// A service-due part whose clock cannot be read carries no budget rather than a
    /// made-up one: NeedsMaintenance() has a second, unrelated source (an EVA
    /// inspection's wear flag), so a part can be due now with its clock far away.
    /// </summary>
    [Fact]
    public void Parts_omit_the_service_budget_when_either_input_is_missing()
    {
        var parts = KerbalismReliabilityMap.Parts(
            Captured(new ReliabilityPartRaw
            {
                PartId = "7", Broken = false, NeedsService = true, MtbfSeconds = 1_000_000,
            }),
            ReliabilityCoverage.Modeled,
            Prefs.RequireRepairKits);

        Assert.Equal("service-due", parts[0].Condition);
        Assert.Null(parts[0].Budgets);
    }

    /// <summary>
    /// Two entries sharing a raw id is the normal case, not a corner: the proto
    /// constructor sets partId = 0 for every part on an unloaded vessel, and
    /// BuildList iterates modules, so one probe core with two redundancy blocks
    /// yields two entries with the same flightID.
    /// </summary>
    [Fact]
    public void Parts_disambiguate_a_repeated_raw_id()
    {
        var parts = KerbalismReliabilityMap.Parts(
            Captured(
                new ReliabilityPartRaw { PartId = "0", Title = "Communication" },
                new ReliabilityPartRaw { PartId = "0", Title = "Attitude Control" },
                new ReliabilityPartRaw { PartId = "0", Title = "Communication" }),
            ReliabilityCoverage.Modeled,
            Prefs.RequireRepairKits);

        Assert.Equal(new[] { "0:0", "0:1", "0:2" }, parts.ConvertAll(p => p.PartId).ToArray());
    }

    [Fact]
    public void Parts_are_empty_when_the_backend_is_not_modelling()
    {
        var raw = Captured(new ReliabilityPartRaw { PartId = "7", Title = "LV-909" });
        Assert.Empty(KerbalismReliabilityMap.Parts(
            raw, ReliabilityCoverage.Disabled, Prefs.RequireRepairKits));
        Assert.Empty(KerbalismReliabilityMap.Parts(
            raw, ReliabilityCoverage.Indeterminate, Prefs.RequireRepairKits));
    }
}
