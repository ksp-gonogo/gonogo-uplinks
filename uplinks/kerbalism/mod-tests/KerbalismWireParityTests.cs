using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Reflection;
using Gonogo.KerbalismUplink;
using Sitrep.Contract.TestSupport;
using Xunit;

/// <summary>
/// The POCO-to-wire parity gate for the Kerbalism value tree: every property
/// declared on a <c>GonogoKerbalismUplink.Contract</c> payload type must be a
/// key that <see cref="KerbalismCapture"/> actually emits. A field declared and
/// never mapped reaches the generated TS SDK (produced from the C# shape) and
/// never reaches the wire, so a widget codes against something permanently
/// undefined with nothing red anywhere.
///
/// <para>These types are hand-flattened to nested
/// <c>Dictionary&lt;string, object?&gt;</c> / <c>List&lt;object&gt;</c> trees
/// before Publish, so no serializer reflects them and nothing else checks the
/// two shapes still agree. <c>KerbalismCaptureTests</c> is the behavioural
/// suite next door: it asserts particular values are mapped correctly, never
/// that the property set is complete, which is the gap this closes.</para>
///
/// <para>The core-side siblings, covering the same bug class for the other
/// payload families, are
/// <c>Sitrep.Core.Tests.JsonWriterFlattenerParityTests</c> (raw-published
/// POCOs), <c>Sitrep.Host.Tests.ScienceContractShapeTests</c> /
/// <c>BreakingGroundContractShapeTests</c> (the science and deployed families)
/// and <c>VesselViewProviderTests</c> (<c>vessel.*</c>).</para>
///
/// <para><b>Polarity: everything in by default.</b> The required set is not a
/// list, it is the transitive closure of the seven <c>[SitrepTopic]</c> payload
/// roots over their own property types. A new nested shape hung off any payload
/// enrols itself, and must then either be located in a built tree below or be
/// given a documented reason in <see cref="NoWireInstance"/>. That is also why
/// <c>KerbalismResource</c> needs no entry: nothing references it any more, so
/// the closure does not reach it, which is the same fact
/// <c>KerbalismCaptureTests.KerbalismLifeSupport_declares_no_per_resource_property</c>
/// asserts from the other direction.</para>
/// </summary>
public class KerbalismWireParityTests
{
    /// <summary>
    /// Payload types that are reachable from a Topic root but have no emitted
    /// instance anywhere in the capture, with the reason. Same polarity and same
    /// rule as <c>Sitrep.Core.Tests.WirePayloadCoverageTests</c>'s
    /// <c>FlattenedByProducer</c>: in by default, every exclusion argued for in
    /// one line.
    /// </summary>
    private static readonly Dictionary<string, string> NoWireInstance = new()
    {
        // Declared ahead of its producer, in its own words: "NOT YET POPULATED
        // by GonogoKerbalismUplink's capture pipeline as of this field's
        // addition, reflecting Kerbalism's Greenhouses(Vessel) API into the wire
        // capture is separate mod-side work. This field defines the honest
        // forward-looking wire shape so the widget-side augment can be built and
        // fixture-tested against it now." BuildLifeSupport therefore emits no
        // "greenhouses" key and there is no entry to check the element shape
        // against. Both halves of that go when the capture lands.
        ["KerbalismLifeSupport.Greenhouses"] =
            "declared ahead of its producer (see the field's own doc comment); no Greenhouses(Vessel) capture yet",
        ["KerbalismGreenhouseEntry"] =
            "the element type of KerbalismLifeSupport.Greenhouses, which is not populated yet",
    };

    /// <summary>
    /// One emitted wire value per payload type: where an instance of that type
    /// actually lands in the built trees. This is the one thing reflection
    /// cannot derive, so it is written out, and the completeness assertion below
    /// makes forgetting an entry a failure rather than a silent gap.
    /// </summary>
    private static Dictionary<Type, object?> LocatedInstances()
    {
        var spaceWeather = KerbalismCapture.BuildSpaceWeather(
            Snapshot(),
            new[] { new StarInfoRaw { Star = "Sun", DirX = 1, DirY = 0, DirZ = 0, Distance = 1.3e11 } },
            new[] { new StormEntryRaw { Star = "Sun", StormState = 2, StormTime = 120, StormDuration = 3600, Dist = 1.0e10 } },
            stormEjectionSpeed: 1.2e6);

        var lifeSupport = KerbalismCapture.BuildLifeSupport(
            Snapshot(),
            new List<ProcessRaw>
            {
                new ProcessRaw
                {
                    Resource = "_Scrubber", Title = "Scrubber", Capacity = 1.0,
                    Running = true, Broken = false, FlightId = 42, ValveIndex = 0, EnvModifier = 1.0,
                },
            },
            rates: new Dictionary<string, double> { ["Food"] = -0.001 },
            ruleEnvModifiers: new Dictionary<string, double> { ["radiation"] = 1.0 });

        var crew = KerbalismCapture.BuildCrew(
            new[]
            {
                new KerbalRulesRaw
                {
                    Name = "Valentina Kerman", Trait = "Pilot",
                    Rules = new Dictionary<string, double> { ["radiation"] = 0.0001 },
                },
            },
            new Dictionary<string, RuleConstants>
            {
                ["radiation"] = new RuleConstants { DegenPerSec = 1.0e-05, FatalThreshold = 1.0 },
            });

        var features = KerbalismCapture.BuildFeatures(new Dictionary<string, bool>
        {
            ["Reliability"] = true, ["Radiation"] = true, ["SpaceWeather"] = true,
            ["Shielding"] = true, ["LivingSpace"] = true, ["Comfort"] = true,
            ["Poisoning"] = true, ["Pressure"] = true, ["Habitat"] = true,
            ["Supplies"] = true, ["Science"] = true, ["Automation"] = true, ["Deploy"] = true,
        });

        var profileRaw = Profile();
        profileRaw.Environment = new EnvironmentRaw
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
            },
        };
        var profile = KerbalismCapture.BuildProfile(profileRaw);

        var transmission = KerbalismCapture.BuildTransmission(new TransmissionRaw { DataRateBitsPerSecond = 144_000, Target = "DSN: KSC", ScienceTransmitted = 12.5 });

        var kerbal = new KerbalRulesRaw { Name = "Valentina Kerman" };
        kerbal.Rules["radiation"] = 0.25;
        var eva = KerbalismCapture.BuildEva(
            kerbal,
            new Dictionary<string, RuleConstants> { ["radiation"] = new RuleConstants { DegenPerSec = 1e-7, FatalThreshold = 50 } },
            new[] { "ElectricCharge" },
            _ => 1.0,
            _ => 5.0,
            _ => -0.1,
            radiation: 1e-7);

        var editorPlan = KerbalismCapture.BuildEditorPlan(
            "editor", 2, 3, new[] { new KeyValuePair<string, ProcessRaw>("1234", new ProcessRaw { Resource = "_Scrubber", Running = true, ActionLabel = "Start/Stop Scrubber", Module = "ProcessController", Ordinal = 0 }) },
            new[] { new KeyValuePair<string, EditorDeviceRaw>("1234", new EditorDeviceRaw { Module = "Harvester", Device = "Harvester", Ordinal = 0, HarvestType = 0, MinPressure = 1.0, Deployed = true, DeployDevice = "ModuleAnimationGroup", DeployOrdinal = 0, DeployActions = new List<KeyValuePair<string, string>> { new KeyValuePair<string, string>("Deploy Drill", "on") }, ResearcherAboard = null, Title = "Active Shield", EcRate = 0.5, Running = true, ActionLabel = "Toggle Shield" }) },
            new[] { new KeyValuePair<string, EditorExperimentRaw>("1234", new EditorExperimentRaw { Ordinal = 0, Title = "Magnetometer", EcRate = 0.1, State = "Running", Actions = new List<KeyValuePair<string, string>> { new KeyValuePair<string, string>("Start", "on") }, Situations = new List<string> { "InSpaceLow" }, Bodies = new List<string> { "Kerbin" }, Requirements = new List<(string, double?, string?)> { ("AltitudeMax", 250000.0, null) }, DataSize = 10, FullResultSeconds = 100, IsSample = false, Subjects = new List<ExperimentSubjectRaw> { new ExperimentSubjectRaw { Body = "Kerbin", Situation = "InSpaceLow", BiomeSplit = false, Remaining = 4.0, Max = 8.0 }, new ExperimentSubjectRaw { Body = "Kerbin", Situation = "SrfLanded", BiomeSplit = true, BiomeKind = "map", Biomes = new List<(string, double?, double?)> { ("Shores", 3.0, 6.0), ("Grasslands", null, null) } } } }) },
            new EditorDrivesRaw { FileCapacity = 50, SampleCapacity = 1024, FileUnlimited = false, SampleUnlimited = false },
            new VesselThermalRaw { SolarCrossSection = 4, BodyCrossSection = 3.5, BodyCrossSectionOrbitAverage = 3.2, SurfaceArea = 26, Emissivity = 0.9, CrossSectionLeast = 2.5, CrossSectionMost = 6, CrossSectionMean = 4.1 },
            habitats: new[] { new KeyValuePair<string, EditorHabitatRaw>("1234", new EditorHabitatRaw { Pressurizable = false }) });

        var diagnostics = KerbalismCapture.BuildDiagnostics(new DiagnosticsRaw
        {
            Devices = new List<DeviceRaw> { new DeviceRaw { Id = "1", Name = "Scrubber", PartName = "hab", Status = "on", On = true } },
            Scripts = new List<ScriptRaw>
            {
                new ScriptRaw
                {
                    Type = "Landed",
                    DeviceCount = 1,
                    States = new List<ScriptStateRaw> { new ScriptStateRaw { DeviceId = "1", On = true } },
                },
            },
            Log = new List<LogEntryRaw> { new LogEntryRaw { Level = "info", Message = "ok" } },
        });

        var reliabilitySummary = KerbalismCapture.BuildReliabilitySummary(new GonogoKerbalismUplink.KerbalismReliabilitySummary());
        var reliabilityParts = KerbalismCapture.BuildReliabilityParts(new[]
        {
            new GonogoKerbalismUplink.KerbalismReliabilityPart
            {
                RepairCost = new List<GonogoKerbalismUplink.KerbalismRepairCostItem>
                {
                    new GonogoKerbalismUplink.KerbalismRepairCostItem { Name = "evaRepairKit", Quantity = 1 },
                },
                Budgets = new List<GonogoKerbalismUplink.KerbalismReliabilityBudget>
                {
                    new GonogoKerbalismUplink.KerbalismReliabilityBudget(),
                },
            },
        });

        var crewEntry = Entry(crew, 0);
        var contract = typeof(GonogoKerbalismUplink.KerbalismLifeSupport).Assembly;

        Type T(string name) => contract.GetType("GonogoKerbalismUplink." + name, throwOnError: true)!;

        return new Dictionary<Type, object?>
        {
            [T("KerbalismSpaceWeather")] = spaceWeather,
            [T("KerbalismStarInfo")] = Entry(spaceWeather["stars"], 0),
            [T("KerbalismStormEntry")] = Entry(spaceWeather["storms"], 0),

            [T("KerbalismLifeSupport")] = lifeSupport,
            [T("KerbalismHabitat")] = lifeSupport["habitat"],
            [T("KerbalismProcessEntry")] = Entry(lifeSupport["processes"], 0),
            [T("KerbalismBrokerRate")] = Entry(Dict(lifeSupport["brokerRates"])["ElectricCharge"], 0),

            [T("KerbalismCrewEntry")] = crewEntry,
            [T("KerbalismCrewRule")] = Entry(Dict(crewEntry)["rules"], 0),

            [T("KerbalismFeatures")] = features,

            [T("KerbalismTransmission")] = transmission,

            [T("KerbalismEditorPlan")] = editorPlan,
            [T("KerbalismVesselThermal")] = ((Dictionary<string, object?>)editorPlan)["thermal"],

            [T("KerbalismEditorProcess")] = Entry(((Dictionary<string, object?>)editorPlan)["processes"], 0),
            [T("KerbalismEditorDevice")] = Entry(((Dictionary<string, object?>)editorPlan)["devices"], 0),
            [T("KerbalismEditorHabitat")] = Entry(((Dictionary<string, object?>)editorPlan)["habitats"], 0),
            [T("KerbalismEditorExperiment")] = Entry(((Dictionary<string, object?>)editorPlan)["experiments"], 0),
            [T("KerbalismExperimentSubject")] = Entry(((Dictionary<string, object?>)Entry(((Dictionary<string, object?>)editorPlan)["experiments"], 0))["subjects"], 0),
            [T("KerbalismExperimentBiome")] = Entry(((Dictionary<string, object?>)Entry(((Dictionary<string, object?>)Entry(((Dictionary<string, object?>)editorPlan)["experiments"], 0))["subjects"], 1))["biomes"], 0),
            [T("KerbalismRequirement")] = Entry(((Dictionary<string, object?>)Entry(((Dictionary<string, object?>)editorPlan)["experiments"], 0))["requirements"], 0),
            [T("KerbalismEditorAction")] = Entry(((Dictionary<string, object?>)Entry(((Dictionary<string, object?>)editorPlan)["devices"], 0))["deployActions"], 0),

            [T("KerbalismEva")] = eva,
            [T("KerbalismEvaRule")] = Entry(eva["rules"], 0),
            [T("KerbalismResource")] = Dict(eva["resources"]).Values.First(),

            [T("KerbalismDiagnostics")] = diagnostics,
            [T("KerbalismDevice")] = Entry(diagnostics["devices"], 0),
            [T("KerbalismScript")] = Entry(diagnostics["scripts"], 0),
            [T("KerbalismScriptState")] = Entry(Dict(Entry(diagnostics["scripts"], 0))["states"], 0),
            [T("KerbalismLogEntry")] = Entry(diagnostics["log"], 0),

            [T("KerbalismProfile")] = profile,
            [T("KerbalismResourceDef")] = Dict(profile["resources"]).Values.First(),
            [T("KerbalismRuleDef")] = Entry(profile["rules"], 0),
            [T("KerbalismProcessDef")] = Entry(profile["processes"], 0),
            [T("KerbalismEnvironment")] = profile["environment"],
            [T("KerbalismBodyThermal")] = Dict(Dict(profile["environment"])["bodies"]).Values.First(),

            [T("KerbalismReliabilitySummary")] = reliabilitySummary,
            [T("KerbalismReliabilityPart")] = Entry(reliabilityParts, 0),
            [T("KerbalismReliabilityBudget")] = Entry(Dict(Entry(reliabilityParts, 0))["budgets"], 0),
            [T("KerbalismRepairCostItem")] = Entry(Dict(Entry(reliabilityParts, 0))["repairCost"], 0),
        };
    }

    [Fact]
    public void TheReliabilityPayloadsWriteThroughTheRealSerializer()
    {
        var summary = WirePayload.Of(KerbalismCapture.BuildReliabilitySummary(
            new GonogoKerbalismUplink.KerbalismReliabilitySummary { Coverage = "modeled", BrokenPartCount = 2 }));
        Assert.Equal("modeled", summary.GetProperty("coverage").GetString());
        Assert.Equal(2, summary.GetProperty("brokenPartCount").GetInt32());

        var parts = WirePayload.Of(KerbalismCapture.BuildReliabilityParts(new[]
        {
            new GonogoKerbalismUplink.KerbalismReliabilityPart
            {
                PartId = "1:0",
                RepairCost = new List<GonogoKerbalismUplink.KerbalismRepairCostItem>
                {
                    new GonogoKerbalismUplink.KerbalismRepairCostItem { Name = "evaRepairKit", Quantity = 2 },
                },
            },
        }));
        Assert.Equal("1:0", parts[0].GetProperty("partId").GetString());
        Assert.Equal(2, parts[0].GetProperty("repairCost")[0].GetProperty("quantity").GetInt32());
    }

    [Fact]
    public void EveryPayloadTypeReachableFromATopicRootIsEitherEmittedOrExcused()
    {
        var located = LocatedInstances().Keys.Select(t => t.Name).ToHashSet(StringComparer.Ordinal);

        var unaccounted = RequiredTypes()
            .Select(t => t.Name)
            .Where(name => !located.Contains(name) && !NoWireInstance.ContainsKey(name))
            .OrderBy(name => name, StringComparer.Ordinal)
            .ToArray();

        Assert.True(
            unaccounted.Length == 0,
            "These payload types hang off a kerbalism Topic root but no emitted wire value was located for them, so "
                + "their shape is unchecked: " + string.Join(", ", unaccounted)
                + ". Add them to LocatedInstances (pointing at where KerbalismCapture emits one), or to NoWireInstance "
                + "with a reason if the capture genuinely does not produce one yet.");
    }

    [Fact]
    public void EveryPublicReadablePropertyIsEmittedByTheCapture()
    {
        var failures = new List<string>();

        foreach (var (type, value) in LocatedInstances())
        {
            var emitted = Dict(value);

            foreach (var property in type.GetProperties(BindingFlags.Public | BindingFlags.Instance))
            {
                if (!property.CanRead || NoWireInstance.ContainsKey(type.Name + "." + property.Name))
                {
                    continue;
                }

                var key = CamelCase(property.Name);
                if (!emitted.ContainsKey(key))
                {
                    failures.Add($"{type.Name}.{property.Name} (no \"{key}\" key)");
                }
            }
        }

        Assert.True(
            failures.Count == 0,
            "These properties are declared on a kerbalism payload type but never emitted by KerbalismCapture, so they "
                + "are in the generated TS SDK and permanently undefined on the wire: " + string.Join(", ", failures)
                + ". Map the field, or (only if it is knowingly declared ahead of its producer) add "
                + "\"Type.Property\" to NoWireInstance with a reason.");
    }

    /// <summary>
    /// Pins the one allowlisted omission to the one reason it is allowed for. If
    /// the greenhouse capture lands, <c>greenhouses</c> starts being emitted and
    /// this fails, which is the prompt to delete both entries rather than leave a
    /// stale excuse behind.
    /// </summary>
    [Fact]
    public void TheGreenhousesOmissionIsStillTheOnlyOne()
    {
        Assert.Equal(
            new[] { "KerbalismGreenhouseEntry", "KerbalismLifeSupport.Greenhouses" },
            NoWireInstance.Keys.OrderBy(k => k, StringComparer.Ordinal).ToArray());

        var lifeSupport = KerbalismCapture.BuildLifeSupport(Snapshot(), new List<ProcessRaw>());
        Assert.False(
            lifeSupport.ContainsKey("greenhouses"),
            "BuildLifeSupport now emits \"greenhouses\": drop both NoWireInstance entries so the element shape gets "
                + "gated like every other nested type.");
    }

    // ----------------------------------------------------------------
    // the required set: the Topic roots, transitively closed
    // ----------------------------------------------------------------

    private static IEnumerable<Type> RequiredTypes()
    {
        var contract = typeof(GonogoKerbalismUplink.KerbalismLifeSupport).Assembly;
        var roots = new[]
        {
            "KerbalismSpaceWeather", "KerbalismLifeSupport", "KerbalismCrewEntry",
            "KerbalismFeatures", "KerbalismProfile", "KerbalismTransmission",
            "KerbalismReliabilitySummary", "KerbalismReliabilityPart",
            "KerbalismEva", "KerbalismDiagnostics", "KerbalismEditorPlan",
        }.Select(n => contract.GetType("GonogoKerbalismUplink." + n, throwOnError: true)!);

        var seen = new HashSet<Type>();
        var pending = new Stack<Type>(roots);

        while (pending.Count > 0)
        {
            var type = pending.Pop();
            if (!seen.Add(type))
            {
                continue;
            }

            foreach (var property in type.GetProperties(BindingFlags.Public | BindingFlags.Instance))
            {
                foreach (var candidate in ContractTypesIn(property.PropertyType, contract))
                {
                    pending.Push(candidate);
                }
            }
        }

        return seen;
    }

    /// <summary>
    /// The payload types a property's type carries: itself, or the element /
    /// value types of the list and map shapes these payloads use. Deliberately
    /// only reports types from the kerbalism contract assembly, so
    /// <c>Sitrep.Contract</c> shapes it borrows (Vec3) stay that assembly's
    /// business.
    /// </summary>
    private static IEnumerable<Type> ContractTypesIn(Type type, Assembly contract)
    {
        if (type.IsGenericType)
        {
            foreach (var argument in type.GetGenericArguments())
            {
                foreach (var nested in ContractTypesIn(argument, contract))
                {
                    yield return nested;
                }
            }
            yield break;
        }

        if (type.IsClass && !type.IsAbstract && type.Assembly == contract && type != typeof(string))
        {
            yield return type;
        }
    }

    // ----------------------------------------------------------------
    // fixtures + tree navigation
    // ----------------------------------------------------------------

    /// <summary>
    /// Every field filled, none left at its default: a mapper that emits a key
    /// only for a non-default reading would otherwise pass on an empty snapshot
    /// and hide the omission.
    /// </summary>
    private static KerbalismSnapshot Snapshot() => new KerbalismSnapshot
    {
        Radiation = 3.9e-06, HabitatRadiation = 3.9e-06,
        ShieldingAmount = 1.0, ShieldingCapacity = 3.3,
        Magnetosphere = true, InnerBelt = true, OuterBelt = true,
        StormIncoming = true, StormInProgress = true, Blackout = true, InSunlight = true,
        Pressure = 1.0, Poisoning = 0.1, Shielding = 0.5, LivingSpace = 0.9,
        Comfort = 0.8, Volume = 12.0, Surface = 30.0,
        Rates = new Dictionary<string, double> { ["Food"] = -0.001 },
        BrokerRates = new Dictionary<string, List<BrokerRateRaw>>
        {
            ["ElectricCharge"] = new()
            {
                new BrokerRateRaw { Id = "scrubber", Category = "Converter", Title = "Scrubber", Rate = -0.104 },
            },
        },
    };

    private static ProfileRaw Profile() => new ProfileRaw
    {
        Name = "Kerbalism CRP",
        Rules = new List<RuleDefRaw>
        {
            new RuleDefRaw
            {
                Name = "food", Input = "Food", Output = "Waste", Rate = 0.0001, Interval = 0,
                Degeneration = 1.0e-05, FatalThreshold = 1.0, Breakdown = false, Ratio = 1.2,
                Modifiers = new List<string> { "_Scrubber" },
            },
        },
        Processes = new List<ProcessDefRaw>
        {
            new ProcessDefRaw
            {
                Name = "scrubber",
                Inputs = new Dictionary<string, double> { ["ElectricCharge"] = 0.025 },
                Outputs = new Dictionary<string, double> { ["Oxygen"] = 0.001 },
                Modifiers = new List<string> { "_Scrubber" },
                DumpValves = new List<string> { "", "Waste" },
                DumpAlways = true,
            },
        },
        Supplies = new List<SupplyDefRaw> { new SupplyDefRaw { Resource = "Food", LowThreshold = 0.15 } },
        Resources = new Dictionary<string, ResourceDefRaw>
        {
            ["Food"] = new ResourceDefRaw { Name = "Food", DisplayName = "Food", FlowMode = "ALL_VESSEL", Density = 0.001 },
        },
    };

    private static IDictionary<string, object?> Dict(object? value) =>
        Assert.IsAssignableFrom<IDictionary<string, object?>>(value);

    private static object? Entry(object? list, int index)
    {
        var items = Assert.IsAssignableFrom<IEnumerable>(list).Cast<object?>().ToList();
        Assert.True(items.Count > index, $"the fixture emitted {items.Count} entries, expected more than {index}");
        return items[index];
    }

    private static string CamelCase(string name) =>
        string.IsNullOrEmpty(name)
            ? name
            : char.ToLower(name[0], CultureInfo.InvariantCulture) + name.Substring(1);
}
