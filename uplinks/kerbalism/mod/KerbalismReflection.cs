using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Reflection;
// The payload shapes live in this Uplink's own contract slice, which declares
// them in `GonogoKerbalismUplink` rather than `Sitrep.Contract`, same as
// KerbalismRawTypes.cs.
using GonogoKerbalismUplink;
using Sitrep.Contract;
using UnityEngine;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// Reflection-only bridge to Kerbalism. No compile-time reference to
    /// Kerbalism.dll: every call degrades to null/empty on a moved/absent
    /// surface, so the uplink loads presence-safe. Mirrors the RaReflection.cs
    /// shape (probe assembly by name; cache handles once; typed-absence readers).
    /// </summary>
    public sealed class KerbalismReflection
    {
        /// <summary>
        /// Every reflection handle, built together against one Kerbalism assembly
        /// and never changed afterwards, so it can be published as a whole.
        /// </summary>
        internal sealed class Handles
        {
            internal static readonly Handles Empty = new();

            internal Assembly? _asm;
            internal KerbalismReadiness? _readiness;
            internal Type? _apiType;
            internal Type? _featuresType;
            internal Type? _dbType;
            internal Type? _profileType;
            internal Type? _reliabilityInfoType;
            internal Type? _stormType;
            internal Type? _modifiersType;
            internal Type? _prefsRadiationType;
            internal Type? _prefsReliabilityType;
            internal Type? _resourceCacheType;
            internal Type? _settingsType;
            internal Type? _ruleType;
            internal MethodInfo? _dbKerbal;
            internal MethodInfo? _buildReliabilityList;
            internal MethodInfo? _dbStorm;
            internal MethodInfo? _stormKeyMethod;
            internal MethodInfo? _isInterplanetaryBody;
            internal MethodInfo? _dbKerbalismData;
            internal MethodInfo? _getStormDataForStar;
            internal MethodInfo? _resourceCacheGet;
            internal MethodInfo? _modifiersEvaluate;
            internal PropertyInfo? _prefsRadiationInstanceProp;
            internal PropertyInfo? _stormEjectionSpeedProp;
            internal readonly Dictionary<string, MethodInfo> _apiVessel = new();
            internal readonly Dictionary<string, MethodInfo> _apiVesselString = new();

            // ── drive actuation (File Manager commands) ─────────────────────────
            internal Type? _driveType;
            internal Type? _scienceDbType;
            internal MethodInfo? _getSubjectDataFromStockId;
            internal MethodInfo? _driveSend;
            internal MethodInfo? _driveDeleteFile;
            internal MethodInfo? _driveDeleteSample;
            internal MethodInfo? _driveAnalyze;
            internal MethodInfo? _driveRecordSample;
            internal MethodInfo? _driveSampleCapacityAvailable;

            // ── run switching (science start and stop commands) ─────────────────
            internal MethodInfo? _scansatFindScanner;
            internal MethodInfo? _scansatStartScan;
            internal MethodInfo? _scansatStopScan;
            internal MethodInfo? _scansatIsScanning;

            private Handles() { }

            /// <summary>Caches every reflection handle against the found assembly.</summary>
            internal Handles(Assembly asm)
            {
                _asm = asm;
                var scenario = FindType("KERBALISM.Kerbalism");
                _readiness = new KerbalismReadiness(
                    scenario, FindType("KERBALISM.Sim"), SceneStands,
                    scenario == null ? null : () => ScenarioMissingFromGame(scenario.Name),
                    SceneRunsKerbalism);

                _apiType = FindType("KERBALISM.API") ?? FindType("Kerbalism.API") ?? FindType("Kerbalism.System.API");
                _featuresType = FindType("KERBALISM.Features") ?? FindType("Kerbalism.Features") ?? FindType("Kerbalism.System.Features");
                _dbType = FindType("KERBALISM.DB") ?? FindType("Kerbalism.DB");
                _profileType = FindType("KERBALISM.Profile") ?? FindType("Kerbalism.Profile");
                _reliabilityInfoType = FindType("KERBALISM.ReliabilityInfo") ?? FindType("Kerbalism.ReliabilityInfo");
                _stormType = FindType("KERBALISM.Storm") ?? FindType("Kerbalism.Storm");
                _modifiersType = FindType("KERBALISM.Modifiers") ?? FindType("Kerbalism.Modifiers");
                _prefsRadiationType = FindType("KERBALISM.PreferencesRadiation") ?? FindType("Kerbalism.PreferencesRadiation");
                _prefsReliabilityType = FindType("KERBALISM.PreferencesReliability") ?? FindType("Kerbalism.PreferencesReliability");
                _resourceCacheType = FindType("KERBALISM.ResourceCache") ?? FindType("Kerbalism.ResourceCache");
                _settingsType = FindType("KERBALISM.Settings") ?? FindType("Kerbalism.Settings");
                _ruleType = FindType("KERBALISM.Rule") ?? FindType("Kerbalism.Rule");
                _dbKerbal = _dbType?.GetMethod("Kerbal", BindingFlags.Public | BindingFlags.Static);
                _buildReliabilityList = _reliabilityInfoType?.GetMethod("BuildList", BindingFlags.Public | BindingFlags.Static);
                _dbStorm = _dbType?.GetMethod("Storm", BindingFlags.Public | BindingFlags.Static, null, new[] { typeof(string) }, null);
                _stormKeyMethod = _stormType?.GetMethod(
                    "StormKey", BindingFlags.Public | BindingFlags.Static, null,
                    new[] { typeof(CelestialBody), typeof(CelestialBody) }, null);
                // Kerbalism's own "does this vessel count as interplanetary" test, the
                // guard on its Storm.Update(Vessel) overload (a sun or a barycenter as
                // mainBody). Looked up NonPublic too since it is an internal helper;
                // Solar falls back to a star-membership test when it moves or goes.
                _isInterplanetaryBody = _stormType?.GetMethod(
                    "IsInterplanetaryBody",
                    BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static, null,
                    new[] { typeof(CelestialBody) }, null);
                _dbKerbalismData = _dbType?.GetMethod(
                    "KerbalismData", BindingFlags.Public | BindingFlags.Static, null, new[] { typeof(Vessel) }, null);
                // VesselData is reached only as DB.KerbalismData's return type: the
                // uplink never names it, so this is where the per-vessel storm slot
                // accessor (Kerbalism's own interplanetary path) comes from.
                _getStormDataForStar = _dbKerbalismData?.ReturnType.GetMethod(
                    "GetStormDataForStar",
                    BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance, null,
                    new[] { typeof(CelestialBody) }, null);
                _resourceCacheGet = _resourceCacheType?.GetMethod(
                    "Get", BindingFlags.Public | BindingFlags.Static, null, new[] { typeof(Vessel) }, null);
                _prefsRadiationInstanceProp = _prefsRadiationType?.GetProperty("Instance", BindingFlags.Public | BindingFlags.Static);
                _stormEjectionSpeedProp = _prefsRadiationType?.GetProperty("StormEjectionSpeed", BindingFlags.Public | BindingFlags.Instance);

                if (_modifiersType != null)
                {
                    // Two overloads named Evaluate exist (the live-vessel one and the
                    // VAB/SPH planner one over EnvironmentAnalyzer/VesselAnalyzer); pick
                    // the one whose first parameter is Vessel and whose last is
                    // List<string>, which uniquely identifies the live-vessel overload.
                    foreach (var m in _modifiersType.GetMethods(BindingFlags.Public | BindingFlags.Static))
                    {
                        if (m.Name != "Evaluate") continue;
                        var ps = m.GetParameters();
                        if (ps.Length == 4 && ps[0].ParameterType == typeof(Vessel) && ps[3].ParameterType == typeof(List<string>))
                        {
                            _modifiersEvaluate = m;
                            break;
                        }
                    }
                }

                if (_apiType != null)
                {
                    foreach (var m in _apiType.GetMethods(BindingFlags.Public | BindingFlags.Static))
                    {
                        var ps = m.GetParameters();
                        if (ps.Length == 1 && ps[0].ParameterType == typeof(Vessel))
                            _apiVessel[m.Name] = m;
                        else if (ps.Length == 2 && ps[0].ParameterType == typeof(Vessel) && ps[1].ParameterType == typeof(string))
                            _apiVesselString[m.Name] = m;
                    }
                }

                // Drive actuation: every method below has exactly one overload in
                // Kerbalism's Drive/ScienceDB (ground-truthed against
                // src/Kerbalism/Science/Drive.cs and ScienceDB.cs), so a plain
                // name lookup is unambiguous, unlike Modifiers.Evaluate above.
                _driveType = FindType("KERBALISM.Drive") ?? FindType("Kerbalism.Drive");
                _scienceDbType = FindType("KERBALISM.ScienceDB") ?? FindType("Kerbalism.ScienceDB");
                _getSubjectDataFromStockId = _scienceDbType?.GetMethod("GetSubjectDataFromStockId", BindingFlags.Public | BindingFlags.Static);
                _driveSend = _driveType?.GetMethod("Send", BindingFlags.Public | BindingFlags.Instance);
                _driveDeleteFile = _driveType?.GetMethod("Delete_file", BindingFlags.Public | BindingFlags.Instance);
                _driveDeleteSample = _driveType?.GetMethod("Delete_sample", BindingFlags.Public | BindingFlags.Instance);
                _driveAnalyze = _driveType?.GetMethod("Analyze", BindingFlags.Public | BindingFlags.Instance);
                _driveRecordSample = _driveType?.GetMethod("Record_sample", BindingFlags.Public | BindingFlags.Instance);
                _driveSampleCapacityAvailable = _driveType?.GetMethod("SampleCapacityAvailable", BindingFlags.Public | BindingFlags.Instance);

                // Kerbalism's own SCANsat bridge: the scanner module has no switch of
                // its own, it drives SCANsat's startScan and stopScan through these.
                var scansat = FindType("KERBALISM.SCANsat") ?? FindType("Kerbalism.SCANsat");
                const BindingFlags publicStatic = BindingFlags.Public | BindingFlags.Static;
                _scansatFindScanner = scansat?.GetMethod("FindScanner", publicStatic, null, new[] { typeof(Part), typeof(string), typeof(int) }, null);
                _scansatStartScan = scansat?.GetMethod("StartScan", publicStatic, null, new[] { typeof(PartModule) }, null);
                _scansatStopScan = scansat?.GetMethod("StopScan", publicStatic, null, new[] { typeof(PartModule) }, null);
                _scansatIsScanning = scansat?.GetMethod("IsScanning", publicStatic, null, new[] { typeof(PartModule) }, null);
            }

            internal Type? FindType(string fullName)
            {
                if (_asm != null) { try { var t = _asm.GetType(fullName); if (t != null) return t; } catch { } }
                foreach (var a in AppDomain.CurrentDomain.GetAssemblies())
                {
                    try { var t = a.GetType(fullName); if (t != null) return t; } catch { }
                }
                return null;
            }
        }

        private readonly KerbalismBindGate<Handles> _gate;

        /// <summary>The bound handles once Kerbalism can be asked, and none before: see <see cref="KerbalismReadiness"/>.</summary>
        private Handles H
        {
            get
            {
                var bound = _gate.Peek;
                return KerbalismReadiness.Usable(bound, bound?._readiness, Handles.Empty);
            }
        }

        /// <summary>Whether the scene has finished loading: always outside flight, and in flight once the active vessel is in.</summary>
        private static bool SceneStands() => !HighLogic.LoadedSceneIsFlight || FlightGlobals.ready;

        /// <summary>Whether the loaded scene is one Kerbalism's scenario runs in.</summary>
        private static bool SceneRunsKerbalism()
        {
            switch (HighLogic.LoadedScene)
            {
                case GameScenes.SPACECENTER:
                case GameScenes.TRACKSTATION:
                case GameScenes.FLIGHT:
                case GameScenes.EDITOR:
                    return true;
                default:
                    return false;
            }
        }

        /// <summary>
        /// Whether a game is loaded, in a scene Kerbalism's scenario runs in, whose
        /// scenario list has no entry for it. The game writes that list when it
        /// loads the save, before the scene starts.
        /// </summary>
        private static bool ScenarioMissingFromGame(string scenarioName)
        {
            var scenarios = HighLogic.CurrentGame?.scenarios;
            if (scenarios == null)
            {
                return false;
            }
            if (!SceneRunsKerbalism())
            {
                return false;
            }
            /* By index, since the Courier thread asks too and the list may be written under it: a failed read is caught by the caller and reads as not missing. */
            for (var i = 0; i < scenarios.Count; i++)
            {
                if (scenarios[i]?.moduleName == scenarioName)
                {
                    return false;
                }
            }
            return true;
        }

        public KerbalismReflection()
            : this(new KerbalismAssemblyLocator(() => AppDomain.CurrentDomain.GetAssemblies()))
        {
        }

        internal KerbalismReflection(KerbalismAssemblyLocator locator)
        {
            _gate = new KerbalismBindGate<Handles>(locator, asm => new Handles(asm));
        }

        /// <summary>
        /// True once Kerbalism's assembly is loaded and its API type resolved,
        /// whether or not Kerbalism has set itself up for the loaded game. Asks
        /// again on each call until it is, as <see cref="IsAvailable"/> does.
        /// </summary>
        public bool IsLoaded => _gate.Resolve()?._apiType != null;

        /// <summary>
        /// True while the loaded game does not run Kerbalism, so
        /// <see cref="IsAvailable"/> stays false for as long as that game is
        /// loaded (see <see cref="KerbalismReadiness.IsMissingFromGame"/>).
        /// </summary>
        public bool IsMissingFromGame => _gate.Resolve()?._readiness?.IsMissingFromGame ?? false;

        /// <summary>
        /// True while a scene Kerbalism runs in has stood past the time limit
        /// without Kerbalism setting itself up (see <see cref="KerbalismReadiness.IsStalled"/>).
        /// </summary>
        public bool IsStalled => _gate.Resolve()?._readiness?.IsStalled ?? false;

        /// <summary>
        /// True once Kerbalism's assembly is loaded, its API type resolved, and
        /// Kerbalism has set itself up for the loaded game (see
        /// <see cref="KerbalismReadiness"/>). Asks again on each call until it is,
        /// because a bootstrap-loaded Kerbalism appears after the plugin is
        /// constructed and sets itself up some frames into the first scene; a
        /// moved or missing Kerbalism stays false. Asked from the main thread and
        /// the Courier thread alike: the handles are published whole, so a true
        /// answer means every handle is bound.
        /// </summary>
        public bool IsAvailable
        {
            get
            {
                var bound = _gate.Resolve();
                return bound?._apiType != null && (bound._readiness == null || bound._readiness.IsReady);
            }
        }

        /// <summary>Invoke a public static (Vessel)->double API method (Radiation, Pressure, Comfort, ...).</summary>
        public double? Api(string method, Vessel v) => AsDouble(InvokeVessel(method, v));

        /// <summary>Invoke a public static (Vessel)->bool API method (Magnetosphere, InnerBelt, StormIncoming, ...).</summary>
        public bool? ApiBool(string method, Vessel v) => InvokeVessel(method, v) as bool?;

        /// <summary>Invoke a public static (Vessel,string)->double API method (ResourceAmount/Capacity/AverageRate).</summary>
        public double? ApiResource(string method, Vessel v, string resource) =>
            AsDouble(InvokeVesselString(method, v, resource));

        /// <summary>
        /// Kerbalism's per-broker rates for one resource, from
        /// <c>API.ResourceBrokers(Vessel, string)</c>, which returns each broker as
        /// <c>KeyValuePair&lt;string[], double&gt;</c> with the info triple
        /// (category, id, title). Null when the method is missing or throws, so
        /// an unread breakdown is never carried as an empty one.
        /// </summary>
        public List<BrokerRateRaw>? ResourceBrokers(Vessel v, string resource)
        {
            if (InvokeVesselString("ResourceBrokers", v, resource) is not IEnumerable<KeyValuePair<string[], double>> list)
                return null;
            var result = new List<BrokerRateRaw>();
            foreach (var kv in list)
            {
                var info = kv.Key;
                result.Add(new BrokerRateRaw
                {
                    Category = info != null && info.Length > 0 ? info[0] ?? "" : "",
                    Id = info != null && info.Length > 1 ? info[1] ?? "" : "",
                    Title = info != null && info.Length > 2 ? info[2] ?? "" : "",
                    Rate = kv.Value,
                });
            }
            return result;
        }

        private object? InvokeVessel(string method, Vessel v)
        {
            if (v == null || !H._apiVessel.TryGetValue(method, out var m)) return null;
            try { return m.Invoke(null, new object[] { v }); } catch { return null; }
        }

        private object? InvokeVesselString(string method, Vessel v, string resource)
        {
            if (v == null || !H._apiVesselString.TryGetValue(method, out var m)) return null;
            try { return m.Invoke(null, new object[] { v, resource }); } catch { return null; }
        }

        /// <summary>KERBALISM.Features.* public static bools (unmodeled-vs-healthy gates).</summary>
        public IReadOnlyDictionary<string, bool> Features()
        {
            var result = new Dictionary<string, bool>();
            if (H._featuresType == null) return result;
            foreach (var f in H._featuresType.GetFields(BindingFlags.Public | BindingFlags.Static))
            {
                if (f.FieldType != typeof(bool)) continue;
                // The ?? is unreachable and substitutes for nothing: the line above admits only bool fields, and a bool always boxes to a value. It exists to satisfy the unbox cast.
                try { result[f.Name] = (bool)(f.GetValue(null) ?? false); } catch { }
            }
            return result;
        }

        /// <summary>Per-kerbal rule accumulator values via KERBALISM.DB.Kerbal(name).rules[name].problem.</summary>
        public IEnumerable<KerbalRulesRaw> CrewRules(Vessel v)
        {
            if (v == null || v.GetVesselCrew() == null) yield break;
            foreach (var c in v.GetVesselCrew())
            {
                var rules = new Dictionary<string, double>();
                var sinceTaken = new Dictionary<string, double>();
                object? kd = null;
                try { kd = H._dbKerbal?.Invoke(null, new object[] { c.name }); } catch { }
                if (kd != null)
                {
                    var rulesField = kd.GetType().GetField("rules",
                        BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance);
                    if (rulesField?.GetValue(kd) is IDictionary dict)
                    {
                        foreach (DictionaryEntry e in dict)
                        {
                            object? problem = null;
                            try { problem = e.Value?.GetType().GetField("problem")?.GetValue(e.Value); } catch { }
                            if (AsDouble(problem) is double d) rules[Convert.ToString(e.Key) ?? ""] = d;
                            object? since = null;
                            try { since = e.Value?.GetType().GetField("time_since")?.GetValue(e.Value); } catch { }
                            if (AsDouble(since) is double s) sinceTaken[Convert.ToString(e.Key) ?? ""] = s;
                        }
                    }
                }
                int? level = null;
                try { level = (int)Math.Round(Convert.ToDouble(c.experienceLevel, CultureInfo.InvariantCulture)); } catch { }
                yield return new KerbalRulesRaw { Name = c.name, Trait = c.trait, Rules = rules, RuleSecondsSinceTaken = sinceTaken, ExperienceLevel = level };
            }
        }

        /// <summary>
        /// Per-rule config constants from the loaded KERBALISM.Profile.rules[],
        /// degeneration (units/s) + fatal_threshold. Static / vessel-independent
        /// (resolved fresh each call; the list is small). These are not in the
        /// KerbalData accumulator the dump tool captured; they feed the stage-2
        /// death-clock. Verified against Kerbalism source (not just inferred):
        /// `Profile.rules` is `public static List&lt;Rule&gt;` (Profile/Profile.cs),
        /// and `Rule.name`/`Rule.degeneration`/`Rule.fatal_threshold` are public
        /// instance fields (Profile/Rule.cs): field names/types below match
        /// exactly. `fatal_threshold` genuinely varies per rule: the default
        /// profile leaves it at the Rule.cs ctor default of 1.0 for every rule
        /// except radiation, which overrides it to 50.0
        /// (GameData/KerbalismConfig/Profiles/Default.cfg's `radiation` Rule
        /// block): confirming the CrewStatus widget's per-rule
        /// value/fatalThreshold normalization is correct, not a hardcoded-1.0 bug.
        /// </summary>
        public IReadOnlyDictionary<string, RuleConstants> RuleConstants()
        {
            var result = new Dictionary<string, RuleConstants>();
            var rulesField = H._profileType?.GetField("rules", BindingFlags.Public | BindingFlags.Static);
            if (rulesField?.GetValue(null) is IEnumerable rules)
            {
                foreach (var rule in rules)
                {
                    if (rule == null) continue;
                    var t = rule.GetType();
                    string? name = null;
                    try { name = t.GetField("name")?.GetValue(rule) as string; } catch { }
                    if (string.IsNullOrEmpty(name)) continue;
                    // Zero here IS the absence signal, not a substituted fact.
                    // Kerbalism's own defaults are non-zero on both (a fatal
                    // threshold of 1.0, a degeneration rate that has to be
                    // positive to count down at all), so KerbalismDeathClock
                    // reads a zero threshold as this read having failed and a
                    // zero degeneration as a rule that is not closing in.
                    double degen = 0, fatal = 0;
                    try { degen = AsDouble(t.GetField("degeneration")?.GetValue(rule)) ?? 0; } catch { }
                    try { fatal = AsDouble(t.GetField("fatal_threshold")?.GetValue(rule)) ?? 0; } catch { }
                    result[name!] = new RuleConstants
                    {
                        DegenPerSec = degen,
                        FatalThreshold = fatal,
                        Variance = FieldNullable(rule, t, "variance"),
                        Individuality = FieldNullable(rule, t, "individuality"),
                        Breakdown = Field<bool?>(rule, t, "breakdown"),
                        Interval = FieldNullable(rule, t, "interval"),
                    };
                }
            }
            return result;
        }

        /// <summary>
        /// ProcessController PartModules on the vessel (scrubber/recycler/fuel cell).
        /// <c>Resource</c> is the PSEUDO-resource the controller gates on ("_Scrubber"),
        /// which joins onto the profile Process whose modifier list contains it;
        /// <c>FlightId</c> is the host part, so a ledger row can say where.
        /// </summary>
        public IEnumerable<ProcessRaw> Processes(Vessel v)
        {
            if (v?.parts == null) yield break;
            foreach (var part in v.parts)
            {
                foreach (var raw in ProcessesOn(part, liveSetupsOnly: true))
                {
                    raw.FlightId = part.flightID;
                    yield return raw;
                }
            }
        }

        /// <summary>
        /// The id a plan names a part by: in the editor its persistent id, which
        /// <c>editor.parts</c> uses, and in flight its flight id, which
        /// <c>vessel.parts</c> and every other flight Topic use.
        /// </summary>
        private static string PlanPartId(Part part, bool inFlight) =>
            (inFlight ? part.flightID : part.persistentId).ToString(System.Globalization.CultureInfo.InvariantCulture);

        /// <summary>
        /// What the parts' antennas cost. A stock antenna is summed as Kerbalism's CommNet handler sums
        /// them (<c>CommHandlerCommNetVessel.UpdateTransmitters</c>): each enabled transmitter that can
        /// communicate adds <c>DataResourceCost x DataRate</c>, to the internal sum if it is an internal
        /// antenna and to the sending sum otherwise. A RealAntennas antenna is read by
        /// <see cref="KerbalismRealAntennaDraw.Add"/>, as RealAntennas' own handler bills it.
        /// Null when the parts could not be read.
        /// </summary>
        public AntennaRaw? EditorAntennas(IEnumerable<Part>? parts)
        {
            if (parts == null) return null;
            var raw = new AntennaRaw();
            try
            {
                foreach (var part in parts)
                {
                    if (part?.Modules == null) continue;
                    foreach (PartModule pm in part.Modules)
                    {
                        if (pm == null || !pm.isEnabled) continue;
                        if (pm.GetType().Name == KerbalismRealAntennaDraw.ModuleName)
                        {
                            KerbalismRealAntennaDraw.Add(raw, pm);
                            continue;
                        }

                        if (pm is not ModuleDataTransmitter transmitter || !transmitter.CanComm()) continue;
                        var product = transmitter.DataResourceCost * (double)transmitter.DataRate;
                        if (transmitter.antennaType == AntennaType.INTERNAL) raw.InternalDraw += product;
                        else raw.SendingDraw += product;
                    }
                }
            }
            catch
            {
                return null;
            }

            return raw;
        }

        /// <summary>
        /// The comfort the parts give the crew, as <c>Comforts(List&lt;Part&gt;, ...)</c> reads it:
        /// the <c>bonus</c> of each enabled <c>Comfort</c> module, and whether an enabled
        /// <c>GravityRing</c> is deployed. Null when the parts could not be read, which is not none.
        /// </summary>
        public ComfortRaw? EditorComfort(IEnumerable<Part>? parts)
        {
            if (parts == null) return null;
            var comfort = new ComfortRaw();
            try
            {
                foreach (var part in parts)
                {
                    if (part?.Modules == null) continue;
                    foreach (PartModule pm in part.Modules)
                    {
                        if (pm == null || !pm.isEnabled) continue;
                        var t = pm.GetType();
                        if (t.Name == "Comfort")
                        {
                            var bonus = Field<string>(pm, t, "bonus");
                            if (!string.IsNullOrEmpty(bonus)) comfort.Bonuses.Add(bonus!);
                        }
                        else if (t.Name == "GravityRing" && Field<bool?>(pm, t, "deployed") == true)
                        {
                            comfort.GravityRingDeployed = true;
                        }
                        else if (t.Name == "ModuleRTAntenna")
                        {
                            comfort.HasComms = true;
                        }
                        else if (pm is ModuleDataTransmitter transmitter)
                        {
                            var commNet = HighLogic.CurrentGame?.Parameters?.Difficulty?.EnableCommNet == true;
                            if (!commNet || transmitter.antennaType != AntennaType.INTERNAL) comfort.HasComms = true;
                        }
                    }
                }
            }
            catch
            {
                return null;
            }

            return comfort;
        }

        /// <summary>
        /// The enabled <c>Habitat</c> modules on the parts of the craft, each with
        /// the id a plan names its part by and whether it can hold air pressure.
        /// Null when the parts could not be read, which is not none.
        /// </summary>
        public List<KeyValuePair<string, EditorHabitatRaw>>? EditorHabitats(IEnumerable<Part>? parts, bool inFlight = false)
        {
            if (parts == null) return null;
            var habitats = new List<KeyValuePair<string, EditorHabitatRaw>>();
            foreach (var part in parts)
            {
                if (part?.Modules == null) continue;
                foreach (PartModule pm in part.Modules)
                {
                    if (pm == null || !pm.isEnabled || pm.GetType().Name != "Habitat") continue;
                    var non = MemberBool(pm, "nonPressurizable");
                    habitats.Add(new KeyValuePair<string, EditorHabitatRaw>(
                        PlanPartId(part, inFlight),
                        new EditorHabitatRaw { Pressurizable = non == null ? (bool?)null : !non.Value }));
                }
            }
            return habitats;
        }

        /// <summary>
        /// The ProcessController PartModules on the parts of the craft, each with
        /// its part's id as the parts Topic of that scene names it (see
        /// <see cref="PlanPartId"/>), so a prediction can join a process to its part.
        /// In flight a process's valve is read live; in the editor the editor's own
        /// valve choice stands over it.
        /// </summary>
        public IEnumerable<KeyValuePair<string, ProcessRaw>> EditorProcesses(IEnumerable<Part>? parts, bool inFlight = false)
        {
            if (parts == null) yield break;
            foreach (var part in parts)
            {
                var id = PlanPartId(part, inFlight);
                foreach (var raw in ProcessesOn(part, liveSetupsOnly: true, withSickbays: true))
                {
                    // ProcessController.valve_i is the config default and is never written after load. In
                    // the editor the PAW changes the process's own default ActiveValve, found through the
                    // profile process whose modifiers hold the controller's resource.
                    if (!inFlight) raw.ValveIndex = EditorValveIndex(raw.Resource) ?? raw.ValveIndex;
                    yield return new KeyValuePair<string, ProcessRaw>(id, raw);
                }
            }
        }

        /// <summary>
        /// The dump valve the editor has selected for the profile process a controller's
        /// pseudo-resource names: <c>Process.defaultDumpValve.ValveIndex</c>. Null when the
        /// process or the member cannot be read, so the caller keeps the controller's own
        /// <c>valve_i</c>.
        /// </summary>
        private int? EditorValveIndex(string resource)
        {
            if (string.IsNullOrEmpty(resource)) return null;
            try
            {
                foreach (var proc in StaticList("processes"))
                {
                    var mods = StringList(proc, proc.GetType(), "modifiers");
                    if (!mods.Contains(resource)) continue;
                    var valve = proc.GetType().GetField("defaultDumpValve")?.GetValue(proc);
                    var index = valve?.GetType().GetProperty("ValveIndex")?.GetValue(valve);
                    return index == null ? (int?)null : Convert.ToInt32(index);
                }
            }
            catch { }
            return null;
        }

        /// <summary>
        /// With <paramref name="liveSetupsOnly"/> a controller counts only while its Configure setup
        /// is selected. Configure enables the modules of a selected setup, and ProcessController
        /// adds its pseudo-resource to the part then and removes it otherwise; the module of an
        /// unselected setup stays on the part with its config default for <c>running</c>, so it is
        /// not a process the craft has.
        /// </summary>
        /// <summary>
        /// <paramref name="withSickbays"/> also yields each <c>Sickbay</c>, which gates a profile
        /// process through its pseudo-resource the way a ProcessController does (Sickbay.cs).
        /// </summary>
        private IEnumerable<ProcessRaw> ProcessesOn(Part part, bool liveSetupsOnly = false, bool withSickbays = false)
        {
            if (part?.Modules == null) yield break;
            var seen = new Dictionary<string, int>(StringComparer.Ordinal);
            foreach (PartModule pm in part.Modules)
            {
                if (pm == null) continue;
                var typeName = pm.GetType().Name;
                seen.TryGetValue(typeName, out var ordinal);
                seen[typeName] = ordinal + 1;
                var controller = typeName.IndexOf("ProcessController", StringComparison.OrdinalIgnoreCase) >= 0;
                if (!controller && !(withSickbays && typeName == "Sickbay")) continue;
                if (liveSetupsOnly)
                {
                    var resource = MemberString(pm, "resource");
                    double? capacity = null;
                    try
                    {
                        if (!string.IsNullOrEmpty(resource) && part.Resources.Contains(resource))
                            capacity = part.Resources[resource].maxAmount;
                    }
                    catch { }
                    if (!KerbalismCapture.ProcessSetupIsLive(pm.isEnabled, capacity)) continue;
                }
                yield return new ProcessRaw
                {
                    Resource = MemberString(pm, "resource") ?? "",
                    Title = MemberString(pm, "title") ?? "",
                    Capacity = MemberDouble(pm, "capacity"),
                    Running = MemberBool(pm, "running") ?? MemberBool(pm, "toggle"),
                    Broken = MemberBool(pm, "broken"),
                    FlightId = 0,
                    ValveIndex = AsIndex(MemberDouble(pm, "valve_i")),
                    ActionLabel = StartStopLabel(pm),
                    Module = typeName,
                    Ordinal = ordinal,
                };
            }
        }

        /// <summary>
        /// The Kerbalism modules on the craft in the editor that draw charge at a set rate while
        /// on, each with its part's id as the parts Topic of that scene names it. A gravity ring with no deploy animation is
        /// always on and one with an animation is on while deployed (GravityRing.cs
        /// BackgroundUpdate); a shield and a drain are on while running (Emitter.cs,
        /// ECDrainViaPM.cs). A <c>KerbalismScansat</c> is named by the scanner Kerbalism's own
        /// <c>SCANsat.FindScanner</c> pairs it with, and its state is that scanner's, which the
        /// SCANsat Uplink gives.
        /// </summary>
        public IEnumerable<KeyValuePair<string, EditorDeviceRaw>> EditorDevices(IEnumerable<Part>? parts, bool inFlight = false)
        {
            if (parts == null) yield break;
            foreach (var part in parts)
            {
                if (part?.Modules == null) continue;
                var id = PlanPartId(part, inFlight);
                var ordinals = new Dictionary<PartModule, int>();
                var seen = new Dictionary<string, int>(StringComparer.Ordinal);
                foreach (PartModule m in part.Modules)
                {
                    if (m == null) continue;
                    var n = m.GetType().Name;
                    seen.TryGetValue(n, out var at);
                    ordinals[m] = at;
                    seen[n] = at + 1;
                }
                foreach (PartModule pm in part.Modules)
                {
                    if (pm == null) continue;
                    var name = pm.GetType().Name;
                    bool? on;
                    PartModule? device = pm;
                    if (name == "Emitter" || name == "ECDrainViaPM")
                        on = MemberBool(pm, "running");
                    else if (name == "GravityRing")
                        on = string.IsNullOrEmpty(MemberString(pm, "deploy")) ? true : MemberBool(pm, "deployed");
                    else if (name == "KerbalismScansat")
                    {
                        on = null;
                        device = ScannerFor(part, pm);
                    }
                    else if (name == "Harvester" || name == "Laboratory")
                        on = MemberBool(pm, "running");
                    else if (name == "Greenhouse")
                        on = MemberBool(pm, "active");
                    else if (name == "Deploy" && MemberString(pm, "type") == "ModuleWheelDeployment")
                    {
                        device = part.Modules.Cast<PartModule>().FirstOrDefault(m => m?.GetType().Name == "ModuleWheelDeployment");
                        on = device == null ? (bool?)null : MemberString(device, "stateString") == "Deployed";
                    }
                    else
                        continue;
                    var deviceName = device?.GetType().Name;
                    var deviceOrdinal = device != null && ordinals.TryGetValue(device, out var o) ? o : (int?)null;
                    if (name == "KerbalismScansat" && device != null)
                    {
                        deviceName = KerbalismScannerSwitch.ScannerDeviceName;
                        deviceOrdinal = KerbalismScannerSwitch.ScannerOrdinal(
                            part.Modules.Cast<PartModule>(), device,
                            m => m.GetType().Name, m => (int?)MemberDouble(m, "sensorType"));
                    }
                    var raw = new EditorDeviceRaw
                    {
                        Module = name,
                        Device = deviceName,
                        Ordinal = deviceOrdinal,
                        Title = KerbalismPartTitle.Plain(part.partInfo?.title),
                        EcRate = name == "Deploy"
                            ? MemberDouble(pm, "extra_Deploy")
                            : name == "Greenhouse"
                                ? MemberDouble(pm, "ec_rate") * (MemberDouble(pm, "ec_rate_mult") ?? 1.0)
                                : MemberDouble(pm, "ec_rate"),
                        Running = on,
                        ActionLabel = name == "Deploy" ? null : StartStopLabel(pm),
                    };
                    if (name == "Harvester")
                    {
                        raw.HarvestType = (int?)MemberDouble(pm, "type");
                        raw.MinPressure = MemberDouble(pm, "min_pressure");
                        /* Harvester.OnStart: a drill with no ModuleAnimationGroup is always deployed. */
                        var deployer = part.Modules.Cast<PartModule>().FirstOrDefault(m => m?.GetType().Name == "ModuleAnimationGroup");
                        if (deployer != null)
                        {
                            raw.Deployed = MemberBool(pm, "deployed");
                            raw.DeployDevice = deployer.GetType().Name;
                            raw.DeployOrdinal = ordinals.TryGetValue(deployer, out var d) ? d : (int?)null;
                            raw.DeployActions = new List<KeyValuePair<string, string>>();
                            foreach (var (action, sets) in new[] { ("DeployModuleAction", "on"), ("RetractModuleAction", "off"), ("ToggleModuleAction", "toggle") })
                            {
                                var label = ActionGuiName(deployer, action);
                                if (label != null) raw.DeployActions.Add(new KeyValuePair<string, string>(label, sets));
                            }
                        }
                    }
                    if (name == "Laboratory")
                        raw.ResearcherAboard = ResearcherAboard(part, MemberString(pm, "researcher") ?? "");
                    if (name == "KerbalismScansat")
                    {
                        var experiment = MemberString(pm, "experimentType");
                        raw.ScanDataSize = ScanDataSize(experiment);
                        raw.ScanType = ScanType(pm, experiment);
                    }
                    yield return new KeyValuePair<string, EditorDeviceRaw>(id, raw);
                }
            }
        }

        /// <summary>The megabytes a scanner's experiment holds for a whole body (<c>ScienceDB.GetExperimentInfo(experimentType).DataSize</c>); null when it cannot be read.</summary>
        private double? ScanDataSize(string? experimentType)
        {
            if (string.IsNullOrEmpty(experimentType)) return null;
            try
            {
                var infoOf = FindType("KERBALISM.ScienceDB")?.GetMethod("GetExperimentInfo", BindingFlags.Public | BindingFlags.Static);
                var info = infoOf?.Invoke(null, new object[] { experimentType! });
                var size = info == null ? null : ToDouble(Member(info, "DataSize"));
                return size is double d && !double.IsNaN(d) && !double.IsInfinity(d) && d > 0 ? d : (double?)null;
            }
            catch
            {
                return null;
            }
        }

        /// <summary>SCANsat's bit for the scan type a <c>KerbalismScansat</c> reads coverage by: Kerbalism's own <c>SCANsat.ScienceSensorType</c> of its experiment, else the module's <c>sensorType</c>, as its <c>OnStart</c> takes them; null when neither gives one.</summary>
        private int? ScanType(PartModule kerbalismScansat, string? experimentType)
        {
            try
            {
                var of = FindType("KERBALISM.SCANsat")?.GetMethod(
                    "ScienceSensorType", BindingFlags.Public | BindingFlags.Static, null, new[] { typeof(string) }, null);
                var named = of == null ? 0 : (int)of.Invoke(null, new object[] { experimentType ?? "" });
                if (named != 0) return named;
            }
            catch
            {
                /* Asked of the module below. */
            }
            var own = (int)(MemberDouble(kerbalismScansat, "sensorType") ?? 0);
            return own != 0 ? own : (int?)null;
        }

        /// <summary>The scanner module a <c>KerbalismScansat</c> draws for, by Kerbalism's own <c>SCANsat.FindScanner</c>; null when it cannot be asked.</summary>
        private PartModule? ScannerFor(Part part, PartModule kerbalismScansat)
        {
            try
            {
                var find = FindType("KERBALISM.SCANsat")?.GetMethod(
                    "FindScanner", BindingFlags.Public | BindingFlags.Static, null,
                    new[] { typeof(Part), typeof(string), typeof(int) }, null);
                if (find == null) return null;
                var experiment = MemberString(kerbalismScansat, "experimentType") ?? "";
                var sensor = (int)(MemberDouble(kerbalismScansat, "sensorType") ?? 0);
                return find.Invoke(null, new object[] { part, experiment, sensor }) as PartModule;
            }
            catch
            {
                return null;
            }
        }

        /* ScienceSituation.cs: each situation's bit in an experiment's SituationMask. */
        private static readonly (string Name, int Bit)[] Situations =
        {
            ("SrfLanded", 0), ("SrfSplashed", 1), ("FlyingLow", 2), ("FlyingHigh", 3), ("InSpaceLow", 4),
            ("InSpaceHigh", 5), ("Surface", 11), ("Flying", 12), ("Space", 13), ("BodyGlobal", 14),
        };

        /// <summary>
        /// The Kerbalism experiments on the craft in the editor, each with its part's persistent
        /// id, read from its <c>ExperimentInfo</c> (<c>ScienceDB.GetExperimentInfo</c>): the
        /// situations its mask allows, the bodies its conditions allow (<c>IsBodyAllowed</c>
        /// over every body) and the requirements its own <c>requires</c> sets.
        /// </summary>
        public IEnumerable<KeyValuePair<string, EditorExperimentRaw>> EditorExperiments(IEnumerable<Part>? parts, bool inFlight = false)
        {
            if (parts == null) yield break;
            var infoOf = FindType("KERBALISM.ScienceDB")?.GetMethod("GetExperimentInfo", BindingFlags.Public | BindingFlags.Static);
            foreach (var part in parts)
            {
                if (part?.Modules == null) continue;
                var id = PlanPartId(part, inFlight);
                var ordinal = 0;
                foreach (PartModule pm in part.Modules)
                {
                    if (pm == null || pm.GetType().Name != "Experiment") continue;
                    /* One the part's configuration has switched off keeps its place among the part's experiments and is left out of the plan. */
                    var place = ordinal++;
                    if (KerbalismExperimentSwitch.RefusalFor(pm.isEnabled) != null) continue;
                    var raw = new EditorExperimentRaw
                    {
                        Ordinal = place,
                        EcRate = MemberDouble(pm, "ec_rate"),
                        State = MemberEnumName(pm, "State"),
                        Actions = new List<KeyValuePair<string, string>>(),
                    };
                    foreach (var (action, sets) in new[] { ("StartAction", "on"), ("StopAction", "off") })
                    {
                        var label = ActionGuiName(pm, action);
                        if (label != null) raw.Actions.Add(new KeyValuePair<string, string>(label, sets));
                    }
                    try
                    {
                        var info = infoOf?.Invoke(null, new object[] { MemberString(pm, "experiment_id") ?? "" });
                        if (info != null)
                        {
                            raw.Title = Member(info, "Title") as string;
                            if (Member(info, "SituationMask") is uint mask)
                                raw.Situations = Situations.Where(s => (mask & (1u << s.Bit)) != 0).Select(s => s.Name).ToList();
                            var conditions = Member(info, "ExpBodyConditions");
                            var allowed = conditions?.GetType().GetMethod("IsBodyAllowed", new[] { typeof(CelestialBody) });
                            if (allowed != null && FlightGlobals.Bodies != null)
                                raw.Bodies = FlightGlobals.Bodies
                                    .Where(b => b != null && allowed.Invoke(conditions, new object[] { b }) is true)
                                    .Select(b => b.bodyName).ToList();
                            /* Experiment.cs builds its Requirements from its own `requires` field in OnLoad and OnStart; built here the same way where it has not yet. */
                            var requirements = Member(pm, "Requirements")
                                ?? (FindType("KERBALISM.ExperimentRequirements") is Type requirementsType
                                    ? Activator.CreateInstance(requirementsType, MemberString(pm, "requires") ?? "")
                                    : null);
                            raw.DataSize = ToDouble(Member(info, "DataSize"));
                            var dataRate = MemberDouble(pm, "data_rate");
                            raw.FullResultSeconds = raw.DataSize != null && dataRate > 0 ? raw.DataSize / dataRate : null;
                            raw.IsSample = Member(info, "IsSample") as bool?;
                            raw.Subjects = Subjects(info, raw.Situations, raw.Bodies);
                            if (requirements != null && Member(requirements, "Requires") is IEnumerable requires)
                            {
                                raw.Requirements = new List<(string, double?, string?)>();
                                foreach (var def in requires)
                                {
                                    var name = Member(def, "require")?.ToString() ?? "";
                                    var value = Member(def, "value");
                                    raw.Requirements.Add((name, value is string ? null : ToDouble(value), value as string));
                                }
                            }
                        }
                    }
                    catch { }
                    yield return new KeyValuePair<string, EditorExperimentRaw>(id, raw);
                }
            }
        }

        /// <summary>A profile title as the game shows it: Kerbalism keeps a localisation tag, which <c>Localizer.Format</c> resolves.</summary>
        private static string? LocalisedTitle(string? title)
        {
            if (string.IsNullOrEmpty(title)) return null;
            try
            {
                return KSP.Localization.Localizer.Format(title);
            }
            catch
            {
                return title;
            }
        }

        /// <summary>
        /// An experiment's science subjects, one per allowed body and situation, from Kerbalism's own
        /// <c>ScienceDB.GetSubjectData</c>: the science left and the most it gives, or, where
        /// <c>IsBiomesRelevantForExperiment</c> says the biome picks the subject, one row per biome. The
        /// biomes are the experiment's own virtual biomes where <c>IsVirtualBiomesRelevantForExperiment</c>
        /// holds, as <c>VesselSituations.GetExperimentSituation</c> prefers them, and otherwise the
        /// attributes of the body's biome map.
        /// </summary>
        private readonly SubjectCache<(object Info, string Where), List<ExperimentSubjectRaw>> _subjectCache =
            new SubjectCache<(object, string), List<ExperimentSubjectRaw>>();

        /// <summary>
        /// The subjects of an experiment, kept until a subject's state may have changed (see
        /// <see cref="KerbalismSubjectVersion"/>), so a plan that has not changed reads nothing from
        /// Kerbalism's science database. Read each time where the change count is not attached.
        /// </summary>
        private List<ExperimentSubjectRaw>? Subjects(object info, List<string>? situations, List<string>? bodies)
        {
            if (situations == null || bodies == null) return null;
            if (!KerbalismSubjectVersion.TryAttach()) return ReadSubjects(info, situations, bodies);
            return _subjectCache.Get(
                (info, string.Join(",", bodies) + "|" + string.Join(",", situations)),
                KerbalismSubjectVersion.Value,
                HighLogic.CurrentGame,
                () => ReadSubjects(info, situations, bodies));
        }

        private List<ExperimentSubjectRaw>? ReadSubjects(object info, List<string>? situations, List<string>? bodies)
        {
            if (situations == null || bodies == null || FlightGlobals.Bodies == null) return null;
            try
            {
                var situationEnum = FindType("KERBALISM.ScienceSituation");
                var situationType = FindType("KERBALISM.Situation");
                var db = FindType("KERBALISM.ScienceDB");
                var utils = FindType("KERBALISM.ScienceSituationUtils");
                var relevant = utils?.GetMethod("IsBiomesRelevantForExperiment", BindingFlags.Public | BindingFlags.Static);
                var virtualRelevant = utils?.GetMethod("IsVirtualBiomesRelevantForExperiment", BindingFlags.Public | BindingFlags.Static);
                var subjectOf = db?.GetMethods(BindingFlags.Public | BindingFlags.Static)
                    .FirstOrDefault(m => m.Name == "GetSubjectData" && m.GetParameters().Length == 2);
                if (situationEnum == null || situationType == null || subjectOf == null || relevant == null || virtualRelevant == null) return null;
                var result = new List<ExperimentSubjectRaw>();
                var ignoresBodies = Member(info, "IgnoreBodyRestrictions") as bool? == true;
                foreach (var name in bodies)
                {
                    var body = FlightGlobals.Bodies.FirstOrDefault(b => b?.bodyName == name);
                    if (body == null) continue;
                    foreach (var situation in situations)
                    {
                        /* ScienceDB makes no subject for a situation the body cannot have, unless the experiment ignores what bodies allow. */
                        if (!ignoresBodies && !KerbalismSituations.OnBody(situation, body.hasSolidSurface, body.ocean, body.atmosphere))
                            continue;
                        var value = Enum.Parse(situationEnum, situation);
                        var split = relevant.Invoke(null, new[] { value, info }) as bool?;
                        var byVirtual = virtualRelevant.Invoke(null, new[] { value, info }) as bool?;
                        /* Where the body's own biomes would split the subject and it has none to split by, there is the one subject with no biome. */
                        if (split == true && byVirtual == false && !KerbalismSituations.SplitsByMap(body.BiomeMap?.Attributes?.Length))
                            split = false;
                        if (split != false)
                        {
                            var row = new ExperimentSubjectRaw { Body = name, Situation = situation, BiomeSplit = split };
                            if (split == true)
                                SplitBiomes(row, info, body, value, situationType, subjectOf, byVirtual);
                            result.Add(row);
                            continue;
                        }
                        var where = Activator.CreateInstance(situationType, body.flightGlobalsIndex, value, -1);
                        var subject = subjectOf.Invoke(null, new[] { info, where });
                        result.Add(new ExperimentSubjectRaw
                        {
                            Body = name,
                            Situation = situation,
                            BiomeSplit = false,
                            Remaining = subject == null ? null : ToDouble(Member(subject, "ScienceRemainingToCollect")),
                            Max = subject == null ? null : ToDouble(Member(subject, "ScienceMaxValue")),
                        });
                    }
                }
                return result;
            }
            catch
            {
                return null;
            }
        }

        /// <summary>
        /// Fills the biome rows of a subject split by biome: for each virtual biome the experiment lists, or each
        /// attribute of the body's biome map, the subject at that biome (<c>Situation(body, situation, biomeIndex)</c>,
        /// the index being the virtual biome's byte or the attribute's place in the map). Left empty, which reads as
        /// not known, where the experiment's biomes or the body's map cannot be read.
        /// </summary>
        private void SplitBiomes(ExperimentSubjectRaw row, object info, CelestialBody body, object situation, Type situationType, MethodInfo subjectOf, bool? virtualBiomes)
        {
            if (virtualBiomes == null) return;
            var rows = new List<(string, double?, double?)>();
            void Add(string biome, int index)
            {
                var where = Activator.CreateInstance(situationType, body.flightGlobalsIndex, situation, index);
                var subject = subjectOf.Invoke(null, new[] { info, where });
                rows.Add((biome,
                    subject == null ? null : ToDouble(Member(subject, "ScienceRemainingToCollect")),
                    subject == null ? null : ToDouble(Member(subject, "ScienceMaxValue"))));
            }
            if (virtualBiomes == true)
            {
                if (Member(info, "VirtualBiomes") is not System.Collections.IEnumerable listed) return;
                foreach (var biome in listed)
                    Add(biome.ToString(), Convert.ToInt32(Convert.ToByte(biome)));
                row.BiomeKind = "virtual";
            }
            else
            {
                var map = body.BiomeMap;
                if (map == null || map.Attributes == null) return;
                for (var i = 0; i < map.Attributes.Length; i++)
                    Add(map.Attributes[i].name, i);
                row.BiomeKind = "map";
            }
            row.Biomes = rows;
        }

        /// <summary>
        /// The space left on the craft's drives (HardDrive.cs, Drive.cs): file space in Mb, and
        /// sample space as free slots at <c>Lib.SlotsToSampleSize</c>, with -1 for unlimited.
        /// </summary>
        public EditorDrivesRaw EditorDrives(IEnumerable<Part>? parts)
        {
            var raw = new EditorDrivesRaw { FileCapacity = 0, SampleCapacity = 0, FileUnlimited = false, SampleUnlimited = false };
            var slotSize = FindType("KERBALISM.Lib")?.GetMethod("SlotsToSampleSize", BindingFlags.Public | BindingFlags.Static);
            foreach (var part in parts ?? Enumerable.Empty<Part>())
            {
                if (part?.Modules == null) continue;
                foreach (PartModule pm in part.Modules)
                {
                    if (pm == null || pm.GetType().Name != "HardDrive") continue;
                    /* HardDrive.GetDrive is the drive Kerbalism records into, with what it already holds; the effective capacities stand in for a drive not yet made, as in the editor. */
                    object? drive = null;
                    try { drive = pm.GetType().GetMethod("GetDrive", Type.EmptyTypes)?.Invoke(pm, null); } catch { }
                    var files = drive != null ? MemberDouble(drive, "dataCapacity") : MemberDouble(pm, "effectiveDataCapacity");
                    var slots = drive != null ? MemberDouble(drive, "sampleCapacity") : MemberDouble(pm, "effectiveSampleCapacity");
                    double usedFiles = 0;
                    double usedSlots = 0;
                    if (drive != null)
                    {
                        try
                        {
                            usedFiles = ToDouble(drive.GetType().GetMethod("FilesSize", Type.EmptyTypes)?.Invoke(drive, null)) ?? double.NaN;
                            usedSlots = ToDouble(drive.GetType().GetMethod("SamplesSize", Type.EmptyTypes)?.Invoke(drive, null)) ?? double.NaN;
                        }
                        catch
                        {
                            usedFiles = usedSlots = double.NaN;
                        }
                    }
                    if (files == null || double.IsNaN(usedFiles)) raw.FileCapacity = null;
                    else if (files < 0) raw.FileUnlimited = true;
                    else if (raw.FileCapacity != null) raw.FileCapacity += Math.Max(files.Value - usedFiles, 0);
                    if (slots == null || slotSize == null || double.IsNaN(usedSlots)) raw.SampleCapacity = null;
                    else if (slots < 0) raw.SampleUnlimited = true;
                    else if (raw.SampleCapacity != null)
                        raw.SampleCapacity += ToDouble(slotSize.Invoke(null, new object[] { (int)Math.Max(slots.Value - usedSlots, 0) })) ?? 0;
                }
            }
            if (raw.FileUnlimited == true) raw.FileCapacity = null;
            if (raw.SampleUnlimited == true) raw.SampleCapacity = null;
            return raw;
        }

        /// <summary>The label of one of a module's actions, by its method name; null when it is inactive or cannot be read.</summary>
        /// <summary>
        /// Kerbalism's measure of <paramref name="vessel"/> for its temperature in flight
        /// (VesselData.VesselSolarCrossSection and its siblings), or null while
        /// Kerbalism has not measured it: it marks an unmeasured figure -1.
        /// </summary>
        public VesselThermalRaw? VesselThermal(Vessel vessel)
        {
            if (H._dbKerbalismData == null) return null;
            var vd = SafeInvoke(H._dbKerbalismData, null, new object[] { vessel });
            if (vd == null) return null;
            var solar = MemberDouble(vd, "VesselSolarCrossSection");
            var body = MemberDouble(vd, "VesselBodyCrossSection");
            var area = MemberDouble(vd, "VesselSurfaceArea");
            var emissivity = MemberDouble(vd, "VesselEmissivity");
            var average = MemberDouble(vd, "VesselBodyCrossSectionOrbitAvg");
            if (solar is not double s || s < 0 || body is not double b || b < 0 || area is not double a || a <= 0 || emissivity is not double e)
                return null;
            return new VesselThermalRaw
            {
                SolarCrossSection = s,
                BodyCrossSection = b,
                SurfaceArea = a,
                Emissivity = e,
                BodyCrossSectionOrbitAverage = average is double avg && avg >= 0 ? avg : null,
            };
        }

        private static string? ActionGuiName(PartModule pm, string action)
        {
            try
            {
                var a = pm.Actions?[action];
                return a != null && a.active && !string.IsNullOrEmpty(a.guiName) ? a.guiName : null;
            }
            catch
            {
                return null;
            }
        }

        /// <summary>
        /// Whether the crew the editor seats in <paramref name="part"/> meet a lab's researcher
        /// spec, by Kerbalism's own <c>CrewSpecs.Check</c> (Laboratory.cs checks the lab part's
        /// crew); true for a lab that needs no researcher. Null when the manifest or the check
        /// cannot be read.
        /// </summary>
        private bool? ResearcherAboard(Part part, string spec)
        {
            try
            {
                var specsType = FindType("KERBALISM.CrewSpecs");
                var check = specsType?.GetMethod("Check", new[] { typeof(List<ProtoCrewMember>) });
                var manifest = new ShipManifestCrew();
                if (specsType == null || check == null || (!manifest.IsRead && !HighLogic.LoadedSceneIsFlight)) return null;
                /* In flight a lab reads the crew seated in its part (Laboratory.cs); in the editor that crew is the manifest's. */
                var crew = HighLogic.LoadedSceneIsFlight
                    ? part.protoModuleCrew?.Where(c => c != null).ToList() ?? new List<ProtoCrewMember>()
                    : manifest.PartCrew(part.craftID).ToList();
                var specs = Activator.CreateInstance(specsType, spec);
                /* Laboratory.cs runs with no researcher where the spec is disabled (CrewSpecs converts to its `enabled`). */
                if (MemberBool(specs, "enabled") == false) return true;
                return check.Invoke(specs, new object[] { crew }) as bool?;
            }
            catch
            {
                return null;
            }
        }

        /// <summary>A Kerbalism module's single <c>Action</c>, which toggles it; inactive on one that cannot be toggled.</summary>
        private static string? StartStopLabel(PartModule pm)
        {
            try
            {
                var action = pm.Actions?["Action"];
                return action != null && action.active && !string.IsNullOrEmpty(action.guiName) ? action.guiName : null;
            }
            catch
            {
                return null;
            }
        }

        /// <summary>
        /// Every Kerbalism <c>Harvester</c> on the vessel: the drill half of ISRU.
        ///
        /// <para>Matched on the exact type name rather than a substring, unlike
        /// <see cref="Processes"/>'s <c>ProcessController</c> match. Stock's own
        /// module is <c>ModuleResourceHarvester</c>, which contains "Harvester", so a
        /// substring match would sweep stock parts into the Kerbalism reader on any
        /// install where both survive and report Kerbalism-shaped nulls for all of
        /// them.</para>
        ///
        /// <para><c>AdjustedRate</c> is read as a property or a parameterless method,
        /// because it is the one member here whose shape is a Kerbalism implementation
        /// detail rather than a config field. The asteroid/comet source mass is
        /// best-effort: null when the harvest source cannot be reached, never a
        /// guess.</para>
        /// </summary>
        public IEnumerable<HarvesterRaw> Harvesters(Vessel v)
        {
            if (v?.parts == null) yield break;
            foreach (var part in v.parts)
            {
                if (part.Modules == null) continue;
                foreach (PartModule pm in part.Modules)
                {
                    if (pm == null) continue;
                    if (!string.Equals(pm.GetType().Name, "Harvester", StringComparison.Ordinal)) continue;

                    var raw = new HarvesterRaw
                    {
                        FlightId = part.flightID,
                        Resource = MemberString(pm, "resource") ?? "",
                        Deployed = MemberBool(pm, "deployed"),
                        Running = MemberBool(pm, "running"),
                        Issue = MemberString(pm, "issue") ?? "",
                        Type = AsIndex(MemberDouble(pm, "type")),
                        Rate = MemberDouble(pm, "rate") ?? 0,
                        AbundanceRate = MemberDouble(pm, "abundance_rate") ?? 0,
                        EcRate = MemberDouble(pm, "ec_rate"),
                        Abundance = MemberDouble(pm, "abundance"),
                        AdjustedRate = MemberDouble(pm, "AdjustedRate") ?? InvokeDoubleMethod(pm, "AdjustedRate"),
                    };

                    var source = Member(pm, "source") ?? Member(pm, "harvest_source") ?? Member(pm, "HarvestSource");
                    if (source != null)
                    {
                        raw.SourceMassRemaining = MemberDouble(source, "mass");
                        raw.SourceMassThreshold = MemberDouble(source, "mass_threshold");
                    }

                    yield return raw;
                }
            }
        }

        /// <summary>
        /// The loaded profile's own static definitions: <c>Profile.rules</c>,
        /// <c>Profile.processes</c>, <c>Profile.supplies</c>, plus a KSP resource
        /// definition for every resource they mention.
        ///
        /// <para>This is what lets gonogo carry no list of resource names. Read once
        /// (the caller caches): these are static after load and do not change
        /// within a session.</para>
        /// </summary>
        public ProfileRaw Profile()
        {
            var profile = new ProfileRaw();
            if (H._profileType == null) return profile;

            foreach (var rule in StaticList("rules"))
            {
                var t = rule.GetType();
                var name = Field<string>(rule, t, "name");
                if (string.IsNullOrEmpty(name)) continue;
                profile.Rules.Add(new RuleDefRaw
                {
                    Name = name!,
                    Title = LocalisedTitle(Field<string>(rule, t, "title")),
                    Input = Field<string>(rule, t, "input"),
                    Output = Field<string>(rule, t, "output") ?? "",
                    Rate = FieldDouble(rule, t, "rate"),
                    Interval = FieldDouble(rule, t, "interval"),
                    Degeneration = FieldDouble(rule, t, "degeneration"),
                    FatalThreshold = FieldDouble(rule, t, "fatal_threshold"),
                    Breakdown = Field<bool?>(rule, t, "breakdown"),
                    Ratio = FieldNullable(rule, t, "ratio"),
                    Variance = FieldDouble(rule, t, "variance"),
                    WarningThreshold = FieldNullable(rule, t, "warning_threshold"),
                    DangerThreshold = FieldNullable(rule, t, "danger_threshold"),
                    Individuality = FieldNullable(rule, t, "individuality"),
                    Lifetime = Field<bool?>(rule, t, "lifetime"),
                    Modifiers = StringList(rule, t, "modifiers"),
                });
            }

            foreach (var proc in StaticList("processes"))
            {
                var t = proc.GetType();
                var name = Field<string>(proc, t, "name");
                if (string.IsNullOrEmpty(name)) continue;
                var dumpValves = DumpValves(proc, t, out var dumpAlways);
                profile.Processes.Add(new ProcessDefRaw
                {
                    Name = name!,
                    Title = LocalisedTitle(Field<string>(proc, t, "title")),
                    Inputs = RateMap(proc, t, "inputs"),
                    Outputs = RateMap(proc, t, "outputs"),
                    Modifiers = StringList(proc, t, "modifiers"),
                    DumpValves = dumpValves,
                    DumpAlways = dumpAlways,
                });
            }

            foreach (var supply in StaticList("supplies"))
            {
                var t = supply.GetType();
                var resource = Field<string>(supply, t, "resource");
                if (string.IsNullOrEmpty(resource)) continue;
                profile.Supplies.Add(new SupplyDefRaw
                {
                    Resource = resource!,
                    LowThreshold = FieldDouble(supply, t, "low_threshold"),
                });
            }

            profile.Name = ProfileName();
            profile.Environment = Environment();
            foreach (var name in KerbalismCapture.ResourceNames(profile))
            {
                var def = PartResourceLibrary.Instance?.GetDefinition(name);
                if (def == null) continue;
                profile.Resources[name] = new ResourceDefRaw
                {
                    Name = name,
                    DisplayName = string.IsNullOrEmpty(def.displayName) ? name : def.displayName,
                    FlowMode = def.resourceFlowMode.ToString(),
                    // The ordinal is what the client's pooled verdict reads; the
                    // name is its display label.
                    FlowModeOrdinal = (int)def.resourceFlowMode,
                    Density = def.density,
                };
            }
            return profile;
        }

        /// <summary>
        /// The surroundings figures Kerbalism's own planner works a craft's
        /// temperature from: its survival band from <c>Settings</c>, the star's
        /// flux from <c>Sim.suns</c>, the cosmic background from
        /// <c>Sim.BackgroundFlux</c> and each body's heat from
        /// <c>Sim.BodyFlux</c>. Null when <c>Sim</c> cannot be read. A figure that
        /// cannot be read stays null rather than becoming a zero, since a zero
        /// flux is a real value.
        /// </summary>
        private EnvironmentRaw? Environment()
        {
            var sim = FindType("KERBALISM.Sim");
            var settings = FindType("KERBALISM.Settings") ?? FindType("Kerbalism.Settings");
            if (sim == null || FlightGlobals.Bodies == null) return null;
            var env = new EnvironmentRaw();
            const BindingFlags statics = BindingFlags.Public | BindingFlags.Static;
            try
            {
                env.SurvivalTemperature = ToDouble(settings?.GetField("LifeSupportSurvivalTemperature", statics)?.GetValue(null));
                env.SurvivalRange = ToDouble(settings?.GetField("LifeSupportSurvivalRange", statics)?.GetValue(null));
                env.PoisoningThreshold = ToDouble(settings?.GetField("PoisoningThreshold", statics)?.GetValue(null));
                env.PoisoningFactor = ToDouble(settings?.GetField("PoisoningFactor", statics)?.GetValue(null));
                env.PressureFactor = ToDouble(settings?.GetField("PressureFactor", statics)?.GetValue(null));
                env.TransmitterActiveEcFactor = ToDouble(settings?.GetField("TransmitterActiveEcFactor", statics)?.GetValue(null));
                env.TransmitterPassiveEcFactor = ToDouble(settings?.GetField("TransmitterPassiveEcFactor", statics)?.GetValue(null));
                var science = FindType("KERBALISM.PreferencesScience") ?? FindType("Kerbalism.PreferencesScience");
                var scienceNow = science?.GetProperty("Instance", statics)?.GetValue(null);
                if (scienceNow != null) env.TransmitScience = Field<bool?>(scienceNow, science!, "transmitScience");
                var comfort = FindType("KERBALISM.PreferencesComfort") ?? FindType("Kerbalism.PreferencesComfort");
                var comfortNow = comfort?.GetProperty("Instance", statics)?.GetValue(null);
                if (comfortNow != null)
                {
                    env.StressBreakdowns = Field<bool?>(comfortNow, comfort!, "stressBreakdowns");
                    env.StressBreakdownRate = FieldNullable(comfortNow, comfort!, "stressBreakdownRate");
                    env.StressExperienceBonus = FieldNullable(comfortNow, comfort!, "stressExperienceBonus");
                    env.ComfortLivingSpace = FieldNullable(comfortNow, comfort!, "livingSpace");
                    env.ComfortFirmGround = FieldNullable(comfortNow, comfort!, "firmGround");
                    env.ComfortNotAlone = FieldNullable(comfortNow, comfort!, "notAlone");
                    env.ComfortCallHome = FieldNullable(comfortNow, comfort!, "callHome");
                    env.ComfortExercise = FieldNullable(comfortNow, comfort!, "exercise");
                    env.ComfortPanorama = FieldNullable(comfortNow, comfort!, "panorama");
                    env.ComfortPlants = FieldNullable(comfortNow, comfort!, "plants");
                }
                env.BackgroundFlux = ToDouble(sim.GetMethod("BackgroundFlux", statics, null, Type.EmptyTypes, null)?.Invoke(null, null));
                env.StefanBoltzmann = PhysicsGlobals.StefanBoltzmanConstant;

                var home = FlightGlobals.GetHomeBody();
                env.HomeBody = home?.bodyName;

                var suns = (sim.GetField("suns", statics)?.GetValue(null) ?? sim.GetProperty("suns", statics)?.GetValue(null)) as IEnumerable;
                if (suns != null && home != null)
                {
                    foreach (var sun in suns)
                    {
                        var sunBody = sun?.GetType().GetField("body")?.GetValue(sun) as CelestialBody;
                        if (sunBody == null || !IsParentOf(sunBody, home)) continue;
                        var distance = (sunBody.position - home.position).magnitude;
                        var flux = sun!.GetType().GetMethod("SolarFlux", new[] { typeof(double), typeof(bool) })
                            ?.Invoke(sun, new object[] { distance, false });
                        env.StarFlux = ToDouble(flux);
                        env.StarFluxDistance = distance;
                        break;
                    }
                }

                var bodyFlux = sim.GetMethod("BodyFlux", statics, null, new[] { typeof(CelestialBody), typeof(double) }, null);
                foreach (var body in FlightGlobals.Bodies)
                {
                    if (body == null) continue;
                    /* A star orbits nothing and gives off no flux as a body beside its own light, so its body flux is left unread. Its air and its science heights are read like any body's. */
                    var isStar = body.referenceBody == body;
                    var thermal = new BodyThermalRaw
                    {
                        Albedo = body.albedo,
                        AtmosphereDepth = body.atmosphere ? body.atmosphereDepth : 0.0,
                        SurfaceTemperature = body.atmosphere ? body.GetTemperature(0.0) : (double?)null,
                        Ocean = body.ocean,
                        FlyingAltitudeThreshold = body.scienceValues?.flyingAltitudeThreshold,
                        SpaceAltitudeThreshold = body.scienceValues?.spaceAltitudeThreshold,
                    };
                    if (!isStar)
                    {
                        try { thermal.BodyFlux = ToDouble(bodyFlux?.Invoke(null, new object[] { body, 0.0 })); } catch { }
                    }
                    if (body.atmosphere && body.atmosphereDepth > 0.0)
                    {
                        /* The curves the game's own temperature and density read, a hundred rows from the ground to the top of the air. */
                        const int rows = 100;
                        for (var i = 0; i <= rows; i++)
                        {
                            var height = body.atmosphereDepth * i / rows;
                            thermal.AirAltitudes.Add(height);
                            var temperature = body.GetTemperature(height);
                            thermal.AirTemperatures.Add(temperature);
                            thermal.AirDensities.Add(body.GetDensity(body.GetPressure(height), temperature));
                        }
                    }
                    env.Bodies[body.bodyName] = thermal;
                }
            }
            catch { return null; }
            return env;
        }

        private static bool IsParentOf(CelestialBody star, CelestialBody body)
        {
            for (var b = body; b != null; b = b.referenceBody == b ? null : b.referenceBody)
                if (b == star) return true;
            return false;
        }

        private static double? ToDouble(object? v) => v == null ? (double?)null : Convert.ToDouble(v, CultureInfo.InvariantCulture);

        /// <summary>
        /// The loaded profile's name. Kerbalism stores it on Settings rather than
        /// Profile; an empty string is fine, it is display/fixture keying only and
        /// never a behavioural switch.
        /// </summary>
        private string ProfileName()
        {
            var settings = FindType("KERBALISM.Settings") ?? FindType("Kerbalism.Settings");
            var field = settings?.GetField("Profile", BindingFlags.Public | BindingFlags.Static);
            try { return field?.GetValue(null) as string ?? ""; } catch { return ""; }
        }

        private IEnumerable<object> StaticList(string fieldName)
        {
            var field = H._profileType?.GetField(fieldName, BindingFlags.Public | BindingFlags.Static);
            object? value = null;
            try { value = field?.GetValue(null); } catch { }
            if (value is not IEnumerable items) yield break;
            foreach (var item in items)
                if (item != null) yield return item;
        }

        /// <summary>
        /// A reflected enum-ish or index field, absence kept. Zero is a real
        /// index on both of the fields this reads (harvest type 0 is a surface
        /// drill, valve combination 0 is the first one), so it cannot also be
        /// this reader's way of saying it could not find the field.
        /// </summary>
        private static int? AsIndex(double? value) => value.HasValue ? (int)value.Value : (int?)null;

        private static T? Field<T>(object obj, Type t, string name)
        {
            try { return t.GetField(name)?.GetValue(obj) is T v ? v : default; }
            catch { return default; }
        }

        /// <summary>
        /// A static-profile double, an unread field read as 0. Every caller is a
        /// <c>Profile</c> field loaded once from config, where zero is already
        /// Kerbalism's own "not configured": interval 0 is continuous, variance 0
        /// is no randomisation, and <c>KerbalismDeathClock</c> counts no deadline
        /// from either a zero degeneration or a zero fatal threshold.
        /// </summary>
        private static double FieldDouble(object obj, Type t, string name)
        {
            try { return AsDouble(t.GetField(name)?.GetValue(obj)) ?? 0; } catch { return 0; }
        }

        /// <summary>A static-profile double that stays null when the field could not be read, for a figure where 0 would be a different answer.</summary>
        private static double? FieldNullable(object obj, Type t, string name)
        {
            try { return AsDouble(t.GetField(name)?.GetValue(obj)); } catch { return null; }
        }

        private static List<string> StringList(object obj, Type t, string name)
        {
            var result = new List<string>();
            object? value = null;
            try { value = t.GetField(name)?.GetValue(obj); } catch { }
            if (value is IEnumerable items)
                foreach (var item in items)
                    if (item is string s && s.Length > 0) result.Add(s);
            return result;
        }

        /// <summary>
        /// A Process's inputs/outputs: Kerbalism holds these as
        /// <c>Dictionary&lt;string, double&gt;</c> of resource name -> rate per unit
        /// of process capacity, per second.
        ///
        /// <para>An unread rate lands as 0 rather than absent: the wire shape is a
        /// map of plain doubles with no slot to carry the absence, and these are
        /// nominal config ratios in the first place. A term that came out wrong is
        /// already visible client-side, where the ledger's <c>residual</c> is the
        /// gap between the terms and Kerbalism's own reported net.</para>
        /// </summary>
        private static Dictionary<string, double> RateMap(object obj, Type t, string name)
        {
            var result = new Dictionary<string, double>(StringComparer.Ordinal);
            object? value = null;
            try { value = t.GetField(name)?.GetValue(obj); } catch { }
            if (value is IDictionary dict)
                foreach (DictionaryEntry entry in dict)
                    if (entry.Key is string key)
                        result[key] = AsDouble(entry.Value) ?? 0;
            return result;
        }

        /// <summary>
        /// The Process's <c>dump</c> specs (<c>DumpSpecs</c>): whether every output
        /// is always thrown overboard, and the valve combinations in Kerbalism's own
        /// order, so <c>ProcessController.valve_i</c> indexes the same list. Entry 0
        /// of a valve-driven process is the empty combination, "nothing dumped".
        /// Both members are private, so they are read by name and degrade to
        /// "never dumps", which is Kerbalism's own default.
        /// </summary>
        private static List<string> DumpValves(object obj, Type t, out bool always)
        {
            always = false;
            var result = new List<string>();
            object? specs = null;
            try { specs = t.GetField("dump")?.GetValue(obj); }
            catch { }
            if (specs == null) return result;

            const BindingFlags any = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;
            var st = specs.GetType();
            try
            {
                always = string.Equals(
                    st.GetField("dumpType", any)?.GetValue(specs)?.ToString(),
                    "AlwaysDump",
                    StringComparison.OrdinalIgnoreCase);
            }
            catch { }

            object? valves = null;
            try { valves = st.GetField("dumpValves", any)?.GetValue(specs); }
            catch { }
            if (valves is not IEnumerable combos) return result;

            foreach (var combo in combos)
            {
                var names = new List<string>();
                if (combo is IEnumerable items && combo is not string)
                    foreach (var n in items) if (n is string ns) names.Add(ns);
                result.Add(string.Join("&", names.ToArray()));
            }
            return result;
        }

        /// <summary>
        /// Reads the save-wide <c>PreferencesReliability.Instance</c> settings. The
        /// singleton accessor is resolved as a property first and then as a field,
        /// because Kerbalism's own call sites only prove <c>Instance</c> exists, not
        /// which of the two it is. Neither binding leaves an all-null bundle, which
        /// the backend maps to Coverage "indeterminate" rather than to "off".
        /// </summary>
        public ReliabilityPreferencesRaw ReliabilityPreferences()
        {
            var prefs = new ReliabilityPreferencesRaw();
            if (H._prefsReliabilityType == null) return prefs;

            object? instance = null;
            try
            {
                instance = H._prefsReliabilityType
                    .GetProperty("Instance", BindingFlags.Public | BindingFlags.Static)
                    ?.GetValue(null);
            }
            catch { }
            if (instance == null)
            {
                try
                {
                    instance = H._prefsReliabilityType
                        .GetField("Instance", BindingFlags.Public | BindingFlags.Static)
                        ?.GetValue(null);
                }
                catch { }
            }
            if (instance == null) return prefs;

            prefs.MtbfFailures = MemberBool(instance, "mtbfFailures");
            prefs.Highlights = MemberBool(instance, "highlights");
            prefs.CriticalChance = MemberDouble(instance, "criticalChance");
            prefs.SafeModeChance = MemberDouble(instance, "safeModeChance");
            prefs.RequireRepairKits = MemberBool(instance, "requireRepairKits");
            prefs.IncentiveRedundancy = MemberBool(instance, "incentiveRedundancy");
            return prefs;
        }

        /// <summary>
        /// Per-part reliability for one vessel: the
        /// <c>KERBALISM.ReliabilityInfo.BuildList(Vessel)</c> projection, joined to
        /// the underlying <c>KERBALISM.Reliability</c> PartModule for the two
        /// persisted fields the projection does not expose (<c>last_inspection</c>
        /// and <c>quality</c>), which are what the service budget needs.
        ///
        /// <para>Deliberately absent: any life/wear fraction. <c>(UT - last) /
        /// (next - last)</c> is available and is not published, because Kerbalism
        /// itself only ever displays a <c>&gt; 0.35</c> boolean from an EVA
        /// inspection, its denominator moves in both directions every tick, and
        /// crossing it is a safe-mode coin flip rather than a deadline.</para>
        /// </summary>
        public ReliabilityRaw Reliability(Vessel v)
        {
            var raw = new ReliabilityRaw { Ut = Planetarium.GetUniversalTime() };
            if (v == null || H._buildReliabilityList == null) return raw;

            var modules = ReliabilityModules(v);

            object? list = null;
            try { list = H._buildReliabilityList.Invoke(null, new object[] { v }); } catch { }
            if (list is not IEnumerable entries) return raw;

            foreach (var e in entries)
            {
                if (e == null) continue;
                var partId = MemberString(e, "partId") ?? "";
                var title = MemberString(e, "title") ?? "";
                var paired = PairModule(modules, partId, title);
                raw.Parts.Add(new ReliabilityPartRaw
                {
                    PartId = partId,
                    Title = title,
                    Group = MemberString(e, "group") ?? "",
                    Broken = MemberBool(e, "broken"),
                    Critical = MemberBool(e, "critical"),
                    MtbfSeconds = MemberDouble(e, "mtbf"),
                    NeedsService = InvokeBoolMethod(e, "NeedsMaintenance"),
                    LastInspection = paired?.LastInspection,
                    Quality = paired?.Quality,
                    RepairTrait = paired?.RepairSpec?.Trait,
                    RepairLevel = paired?.RepairSpec?.Level,
                });
            }
            return raw;
        }

        /// <summary>The two persisted Reliability-module fields ReliabilityInfo does not project, keyed for pairing.</summary>
        private sealed class ReliabilityModuleRead
        {
            public string PartId = "";
            public string Title = "";
            public double? LastInspection;
            public bool? Quality;

            /// <summary>Kerbalism's own repair crew spec, already elevated for a critical failure. Null means it named no requirement.</summary>
            public (string Trait, int? Level)? RepairSpec;
        }

        /// <summary>
        /// Pairs a module read to its ReliabilityInfo entry. Exact (partId, title)
        /// first; a unique title is accepted as a fallback because
        /// <c>ReliabilityInfo</c>'s proto constructor sets <c>partId = 0u</c>
        /// unconditionally, so on an unloaded vessel the exact key can never match
        /// and the service budget would be permanently absent there.
        /// </summary>
        private static ReliabilityModuleRead? PairModule(
            List<ReliabilityModuleRead> modules, string partId, string title)
        {
            ReliabilityModuleRead? titleOnly = null;
            var titleMatches = 0;
            foreach (var m in modules)
            {
                if (m.PartId == partId && m.Title == title) return m;
                if (m.Title == title) { titleOnly = m; titleMatches++; }
            }
            return titleMatches == 1 ? titleOnly : null;
        }

        /// <summary>
        /// Walks the vessel's <c>KERBALISM.Reliability</c> PartModules, loaded or
        /// proto, reading only the two persisted fields the projection drops.
        ///
        /// <para>On the proto path the field name is <c>needMaintenance</c>, not
        /// <c>need_maintenance</c>: Kerbalism's own proto constructor reads the
        /// latter and therefore always loses the explicit inspection flag. Nothing
        /// here reads it today, but the name is recorded so a future read takes
        /// the key that is actually written.</para>
        /// </summary>
        /// <summary>
        /// Perform one repair, resolving the whole intent in a single call.
        ///
        /// <para>Every command costs a round trip under signal delay, so asking
        /// who holds a kit, ordering a fetch and then ordering the repair is
        /// three of them. This does the lot: crew lookup, EVA-possibility,
        /// kit sourcing including taking one from a part's cargo hold, and the
        /// repair itself.</para>
        ///
        /// <para><b>Why the preference is flipped around the call.</b>
        /// Kerbalism's own <c>ConsumeRepairKits</c> reads kits only from an
        /// EVA kerbal's inventory, and only when the active vessel is that
        /// kerbal. A remote repair never satisfies that, so left alone it
        /// refuses every time kits are required. We take the kits ourselves,
        /// from a location the operator can see, then hold the guard off for
        /// the single synchronous call so Kerbalism does not charge a second
        /// time. The cost is real and the state change stays Kerbalism's.</para>
        ///
        /// <para><b>The outcome is observed, not predicted.</b> Whether the
        /// crew member satisfies the (elevated, for a critical failure) spec is
        /// Kerbalism's own <c>CrewSpecs</c> judgement, and re-implementing it
        /// here would be a second authority that can disagree. So the module's
        /// broken flag is read back afterwards and the answer taken from
        /// that.</para>
        /// </summary>
        public RepairAttemptRaw AttemptRepair(Vessel v, string partId, string crewName)
        {
            var outcome = new RepairAttemptRaw();
            if (v == null || !v.loaded || v.parts == null)
            {
                outcome.Refusal = KerbalismErrorCodes.NothingToRepair;
                return outcome;
            }

            Part? target = null;
            foreach (var part in v.parts)
            {
                if (part != null && part.flightID.ToString() == partId) { target = part; break; }
            }
            if (target == null)
            {
                outcome.Refusal = KerbalismErrorCodes.NothingToRepair;
                return outcome;
            }

            ProtoCrewMember? kerbal = null;
            var roster = v.GetVesselCrew();
            if (roster != null)
            {
                foreach (var member in roster)
                {
                    if (member != null && member.name == crewName) { kerbal = member; break; }
                }
            }
            if (kerbal == null)
            {
                outcome.Refusal = KerbalismErrorCodes.NoSuchCrew;
                return outcome;
            }

            /*
             * We concede the WALK, which mission control genuinely cannot
             * perform, and not whether the kerbal could have got out at all.
             * That second one is a fact about the vehicle the player built and
             * should still bite.
             */
            var from = kerbal.KerbalRef != null ? kerbal.KerbalRef.InPart : null;
            if (from == null) from = target;
            try
            {
                if (FlightEVA.hatchInsideFairing(from))
                {
                    outcome.Refusal = KerbalismErrorCodes.EvaImpossible;
                    return outcome;
                }
            }
            catch { }

            /*
             * Everything Kerbalism's own Repair() event would act on, which is
             * MORE than the broken ones: that event clears needMaintenance
             * unconditionally and only clears broken inside its own branch. The
             * walk used to collect broken alone, so the client's "Service" verb
             * on a service-due row matched nothing and every press came back
             * no-such-part.
             */
            var actionable = new List<PartModule>();
            var wasBroken = false;
            foreach (PartModule pm in target.Modules)
            {
                if (pm == null || pm.GetType().FullName != "KERBALISM.Reliability") continue;
                var broken = MemberBool(pm, "broken") == true;
                var needsService = MemberBool(pm, "needMaintenance") == true;
                if (!KerbalismRepairScope.IsActionable(broken, needsService)) continue;
                /*
                 * A part whose repair spec is DISABLED (CrewSpecs built from
                 * repair = false, or from no value at all) is one Kerbalism will
                 * not let anyone repair: RefreshFlightPAW gates Events["Repair"]
                 * on (bool)repair_cs and hides it entirely. Repair() itself never
                 * consults enabled, and its crew check passes for any crew when
                 * no trait is named, so invoking the event directly would repair
                 * a part the game treats as unrepairable. Ours is the only gate
                 * on that path, because ours is the only caller that skips the PAW.
                 */
                if (RepairIsDisabled(pm)) continue;
                actionable.Add(pm);
                wasBroken |= broken;
            }
            if (actionable.Count == 0)
            {
                outcome.Refusal = KerbalismErrorCodes.NothingToRepair;
                return outcome;
            }

            var critical = MemberBool(actionable[0], "critical") == true;
            // The same arithmetic KerbalismReliabilityMap states on the wire, from
            // the same function: a console showing one number while a repair
            // charges another is worse than either number alone. A service is
            // charged nothing, because Kerbalism charges it nothing.
            var needed = KerbalismRepairScope.KitsFor(wasBroken, critical);
            var kitsRequired = needed > 0 && ReliabilityPreferences().RequireRepairKits == true;

            if (kitsRequired && !TakeRepairKits(v, kerbal, needed, outcome))
            {
                outcome.Refusal = KerbalismErrorCodes.NoKits;
                return outcome;
            }

            var restore = kitsRequired ? SuspendRepairKitRequirement() : null;
            try
            {
                foreach (var pm in actionable)
                {
                    try { pm.Events["Repair"].Invoke(); } catch { }
                }
            }
            finally
            {
                restore?.Invoke();
            }

            outcome.Repaired = KerbalismRepairScope.Cleared(
                wasBroken,
                MemberBool(actionable[0], "broken") == true,
                MemberBool(actionable[0], "needMaintenance") == true);
            if (!outcome.Repaired)
            {
                outcome.Refusal = KerbalismErrorCodes.CrewNotQualified;
                outcome.KitsUsed = 0;
                outcome.KitsFrom = null;
            }
            else if (kitsRequired)
            {
                outcome.KitsUsed = needed;
            }

            return outcome;
        }

        /// <summary>
        /// Make sure the kerbal is holding enough kits, fetching the shortfall
        /// from a part's cargo hold if they are not.
        ///
        /// <para>The fetch happens here rather than as a second command,
        /// because a kerbal holding none cannot repair with a locker two metres
        /// away and making the operator move it first would cost another round
        /// trip. Where the kit came from is recorded, since that is what the
        /// operator has left.</para>
        /// </summary>
        private static bool TakeRepairKits(
            Vessel v, ProtoCrewMember kerbal, int needed, RepairAttemptRaw outcome)
        {
            var held = kerbal.KerbalInventoryModule;
            var carried = CountKits(held);
            var fromCarried = KerbalismRepairScope.FromCarried(needed, carried);
            var shortfall = KerbalismRepairScope.Shortfall(needed, carried);

            /*
             * The carried half is REMOVED, not merely counted. It used to be
             * counted: "enough aboard, carry on" returned true and took nothing,
             * and because the invoke below runs with Kerbalism's own kit guard
             * suspended, its ConsumeRepairKits returned true without removing
             * anything either. So the common case charged nobody while the
             * outcome reported the kits as spent, and the operator's console
             * disagreed with their own inventory.
             */
            if (shortfall == 0)
            {
                if (!RemoveKits(held, fromCarried)) return false;
                outcome.KitsFrom = "carried";
                return true;
            }

            foreach (var part in v.parts)
            {
                var store = part?.FindModuleImplementing<ModuleInventoryPart>();
                if (store == null || store == held) continue;
                if (CountKits(store) < shortfall) continue;
                // The store first: if the fetch fails there is nothing to undo,
                // where taking the carried half first would leave the kerbal short
                // for a repair that then did not happen.
                if (!RemoveKits(store, shortfall)) continue;
                if (!RemoveKits(held, fromCarried)) return false;
                outcome.KitsFrom = part!.flightID.ToString();
                return true;
            }

            return false;
        }

        /// <summary>
        /// Take <paramref name="count"/> kits out of one inventory. A count of
        /// zero is a success that touches nothing, so the two-source split does
        /// not need a branch at either call site.
        /// </summary>
        private static bool RemoveKits(ModuleInventoryPart? inventory, int count)
        {
            if (count <= 0) return true;
            if (inventory == null) return false;
            try
            {
                inventory.RemoveNPartsFromInventory(RepairKitPartName, count, true);
                return true;
            }
            catch { return false; }
        }

        /// <summary>
        /// Aliased to the mapper's, so the id this takes from an inventory and the
        /// id it publishes as the cost are one string.
        /// </summary>
        private const string RepairKitPartName =
            KerbalismReliabilityMap.RepairKitPartName;

        private static int CountKits(ModuleInventoryPart? inventory)
        {
            if (inventory?.storedParts == null) return 0;
            var total = 0;
            foreach (StoredPart stored in inventory.storedParts.Values)
            {
                if (stored != null && stored.partName == RepairKitPartName) total += stored.quantity;
            }
            return total;
        }

        /// <summary>
        /// Hold Kerbalism's own kit guard off for one synchronous call, and
        /// hand back the undo.
        ///
        /// <para>Deliberate circumvention, and the narrowest one available: the
        /// guard cannot be satisfied remotely at all (it reads only an EVA
        /// kerbal's inventory), the kits have already genuinely been consumed
        /// by the caller, and leaving it on would make Kerbalism refuse a
        /// repair that has already been paid for.</para>
        /// </summary>
        private Action? SuspendRepairKitRequirement()
        {
            if (H._prefsReliabilityType == null) return null;
            object? instance = null;
            try
            {
                instance = H._prefsReliabilityType
                    .GetProperty("Instance", BindingFlags.Public | BindingFlags.Static)
                    ?.GetValue(null)
                    ?? H._prefsReliabilityType
                        .GetField("Instance", BindingFlags.Public | BindingFlags.Static)
                        ?.GetValue(null);
            }
            catch { }
            if (instance == null) return null;

            var field = H._prefsReliabilityType.GetField("requireRepairKits");
            if (field == null) return null;

            try
            {
                var previous = field.GetValue(instance);
                field.SetValue(instance, false);
                return () => { try { field.SetValue(instance, previous); } catch { } };
            }
            catch { return null; }
        }

        /// <summary>
        /// Who Kerbalism will let touch this part, read from its own
        /// <c>repair_cs</c> rather than guessed at.
        ///
        /// <para>Elevated by calling Kerbalism's <c>ElevatedForCritical()</c>
        /// when the part is critical, instead of reproducing the rule here.
        /// The rule is simple (same trait, one level higher, capped at five, or
        /// Engineer where no trait is named) and that is exactly why copying it
        /// would be a mistake: a second copy of a simple rule is the kind that
        /// silently stops matching.</para>
        ///
        /// <para>Returns null when the spec is disabled, and null reads as "no
        /// requirement" all the way to the wire. That is a statement about the
        /// trait and not about permission: a disabled spec means Kerbalism lets
        /// nobody repair the part (see <see cref="RepairIsDisabled"/>, which is
        /// what actually refuses it), and this used to be doc-commented as
        /// meaning anyone may.</para>
        /// </summary>
        /// <summary>
        /// Whether this module's repair is switched off in its config.
        ///
        /// <para>An unreadable spec answers false, deliberately: the reflection
        /// failing must not make every part on the craft unrepairable, which is a
        /// far larger wrong than the one this guards. It fails the way the code
        /// behaved before the guard existed.</para>
        /// </summary>
        private static bool RepairIsDisabled(PartModule pm)
        {
            try
            {
                var spec = pm.GetType().GetField("repair_cs")?.GetValue(pm);
                return spec != null && MemberBool(spec, "enabled") == false;
            }
            catch { return false; }
        }

        private static (string Trait, int? Level)? RepairSpecOf(PartModule pm)
        {
            try
            {
                var spec = pm.GetType().GetField("repair_cs")?.GetValue(pm);
                if (spec == null) return null;

                if (MemberBool(spec, "enabled") == false) return null;

                if (MemberBool(pm, "critical") == true)
                {
                    var elevated = spec.GetType()
                        .GetMethod("ElevatedForCritical")
                        ?.Invoke(spec, null);
                    if (elevated != null) spec = elevated;
                }

                var trait = MemberString(spec, "trait") ?? "";
                var level = MemberDouble(spec, "level");
                return (trait, level == null ? null : (int)level.Value);
            }
            catch { return null; }
        }

        private static List<ReliabilityModuleRead> ReliabilityModules(Vessel v)
        {
            var found = new List<ReliabilityModuleRead>();
            if (v.loaded && v.parts != null)
            {
                foreach (var part in v.parts)
                {
                    if (part?.Modules == null) continue;
                    foreach (PartModule pm in part.Modules)
                    {
                        if (pm == null || pm.GetType().FullName != "KERBALISM.Reliability") continue;
                        found.Add(new ReliabilityModuleRead
                        {
                            PartId = part.flightID.ToString(),
                            Title = MemberString(pm, "title") ?? "",
                            LastInspection = MemberDouble(pm, "last_inspection"),
                            Quality = MemberBool(pm, "quality"),
                            RepairSpec = RepairSpecOf(pm),
                        });
                    }
                }
                return found;
            }

            var proto = v.protoVessel;
            if (proto?.protoPartSnapshots == null) return found;
            foreach (var protoPart in proto.protoPartSnapshots)
            {
                if (protoPart?.modules == null) continue;
                foreach (var protoModule in protoPart.modules)
                {
                    if (protoModule?.moduleName != "Reliability") continue;
                    var node = protoModule.moduleValues;
                    if (node == null) continue;
                    found.Add(new ReliabilityModuleRead
                    {
                        PartId = protoPart.flightID.ToString(),
                        Title = node.GetValue("title") ?? "",
                        LastInspection = ProtoDouble(node, "last_inspection"),
                        Quality = ProtoBool(node, "quality"),
                    });
                }
            }
            return found;
        }

        private static double? ProtoDouble(ConfigNode node, string key) =>
            double.TryParse(node.GetValue(key), out var value) ? value : (double?)null;

        private static bool? ProtoBool(ConfigNode node, string key) =>
            bool.TryParse(node.GetValue(key), out var value) ? value : (bool?)null;

        // ── solar vantage / storms (star-agnostic) ──────────────────────────────

        /// <summary>
        /// Per-star vantage (<c>VesselData.EnvSunsInfo</c>) plus, for each of those
        /// stars, the CME slot that actually governs this vessel. Star-agnostic:
        /// one entry per star Kerbalism tracks for this vessel, 1..N uniformly.
        /// StormTime/StormDuration/Dist are only filled when storm_state != 0 (see
        /// <c>Sitrep.Contract.KerbalismStormEntry</c>'s fair-vs-cheating doc
        /// comment); storm_generation is never read.
        ///
        /// <para>Which slot depends on where the vessel is, mirroring Kerbalism's
        /// two <c>Storm.Update</c> overloads. In a body's SOI it is the shared
        /// per-body slot, <c>DB.Storm(Storm.StormKey(v.mainBody, star))</c>, and
        /// every vessel there sees that same storm. With no body SOI (solar orbit
        /// or a barycenter) Kerbalism rolls storms per vessel instead, against
        /// <c>VesselData.GetStormDataForStar(star)</c> and that vessel's own sun
        /// distance, so an interplanetary craft is its own target and reading the
        /// body slot would report a storm that does not govern it. Each entry
        /// names which it is (TargetKind/TargetName).</para>
        /// </summary>
        public SolarRaw Solar(Vessel v)
        {
            var raw = new SolarRaw();
            if (v == null || H._dbKerbalismData == null) return raw;

            object? vd = null;
            try { vd = H._dbKerbalismData.Invoke(null, new object[] { v }); } catch { }
            if (vd == null) return raw;

            var exposure = MemberDouble(vd, "SolarPanelsAverageExposure");
            raw.PanelExposure = exposure.HasValue && exposure.Value >= 0 ? exposure : null;

            if (Member(vd, "EnvSunsInfo") is not IEnumerable sunsInfo) return raw;

            // Two passes: the vantages first (they also produce the star list the
            // interplanetary fallback test needs), then one storm slot per star,
            // once it is known WHICH kind of slot governs this vessel.
            var stars = new List<KeyValuePair<object, CelestialBody>>();
            foreach (var sunInfo in sunsInfo)
            {
                if (sunInfo == null) continue;
                var sunData = Member(sunInfo, "SunData");
                var star = sunData == null ? null : Member(sunData, "body") as CelestialBody;
                if (star == null) continue;

                double dx = 0, dy = 0, dz = 0;
                if (Member(sunInfo, "Direction") is Vector3d direction)
                {
                    dx = direction.x;
                    dy = direction.y;
                    dz = direction.z;
                }

                raw.Stars.Add(new StarInfoRaw
                {
                    Star = star.bodyName,
                    DirX = dx,
                    DirY = dy,
                    DirZ = dz,
                    Distance = MemberDouble(sunInfo, "Distance"),
                });
                stars.Add(new KeyValuePair<object, CelestialBody>(sunInfo, star));
            }

            var mainBody = v.mainBody;
            var perVessel = IsInterplanetary(mainBody, stars);

            foreach (var pair in stars)
            {
                var sunInfo = pair.Key;
                var star = pair.Value;

                var storm = perVessel ? PerVesselStorm(vd, star) : BodyStorm(mainBody, star);
                if (storm == null) continue;

                // Null, not zero, when the field is gone: zero is Kerbalism's
                // positive all-clear, and a tracker filters those slots out, so
                // an unread slot would vanish reading as "no storm here".
                int? state = null;
                var rawState = Member(storm, "storm_state");
                if (rawState != null)
                {
                    try { state = Convert.ToInt32(rawState); } catch { }
                }

                var entry = new StormEntryRaw
                {
                    Star = star.bodyName,
                    StormState = state,
                    TargetKind = perVessel
                        ? KerbalismStormTargetKind.Vessel
                        : KerbalismStormTargetKind.Body,
                    TargetName = (perVessel ? v.GetDisplayName() : mainBody?.bodyName) ?? "",
                };
                if (state != 0)
                {
                    entry.StormTime = MemberDouble(storm, "storm_time");
                    entry.StormDuration = MemberDouble(storm, "storm_duration");
                    // The same geometry Kerbalism's own CreateStorm call site uses
                    // for this slot: sunInfo.Distance interplanetary, sun-to-body
                    // otherwise.
                    entry.Dist = perVessel
                        ? MemberDouble(sunInfo, "Distance")
                        : Vector3d.Distance(mainBody!.position, star.position);
                }
                raw.Storms.Add(entry);
            }
            return raw;
        }


        /// <summary>
        /// Kerbalism's automation and log windows for one craft: the devices its
        /// <c>Computer</c> can switch, the event scripts that set them, and the
        /// message log.
        ///
        /// <para>Devices come from <c>Computer.GetModuleDevices</c> and are
        /// filtered by <c>IsVisible</c>, as Kerbalism's own window does, with
        /// <c>OnUpdate</c> called first because several devices refresh their
        /// state there. Kerbalism builds that list for a loaded craft only, so an
        /// unloaded craft reports no devices and no scripts at all rather than an
        /// empty list.</para>
        ///
        /// <para>The log is one static list for the whole game, not per craft.
        /// An entry's severity is the colour-tagged title Kerbalism wrote, matched
        /// back to the localized severity words it holds in <c>Local</c>, so a
        /// translated install still names the right level.</para>
        /// </summary>
        public DiagnosticsRaw Diagnostics(Vessel? v)
        {
            var raw = new DiagnosticsRaw { Log = ReadLog() };
            if (v == null || !v.loaded) return raw;

            var list = LoadedDevices(v);
            if (list == null) return raw;

            var words = DeviceWords();
            var deviceRows = new List<DeviceRaw>();
            foreach (var d in list)
            {
                if (d == null) continue;
                InvokeMethod(d, "OnUpdate");
                if (MemberBool(d, "IsVisible") == false) continue;
                var id = Member(d, "Id");
                var name = MemberString(d, "DisplayName") ?? MemberString(d, "Name");
                if (id == null || name == null) continue;
                var status = MemberString(d, "Status") is { } text ? StripMarkup(text) : null;
                deviceRows.Add(new DeviceRaw
                {
                    Id = Convert.ToString(id, System.Globalization.CultureInfo.InvariantCulture) ?? "",
                    Name = StripMarkup(name),
                    PartName = StripMarkup(MemberString(d, "PartName") ?? ""),
                    Status = status,
                    On = DeviceOn(d, status, words),
                });
            }
            raw.Devices = deviceRows;

            var scriptType = FindType("KERBALISM.ScriptType");
            if (scriptType == null || !scriptType.IsEnum) return raw;
            var vd = H._dbKerbalismData == null ? null : SafeInvoke(H._dbKerbalismData, null, new object[] { v });
            var computer = vd == null ? null : Member(vd, "computer");
            var get = computer?.GetType().GetMethod("Get", BindingFlags.Public | BindingFlags.Instance, null, new[] { scriptType }, null);
            if (computer == null || get == null) return raw;

            var scripts = new List<ScriptRaw>();
            foreach (var type in Enum.GetValues(scriptType))
            {
                var typeName = type.ToString();
                if (typeName == "last") continue;
                var script = SafeInvoke(get, computer, new[] { type });
                if (script == null || Member(script, "states") is not ICollection states || states.Count == 0) continue;
                var row = new ScriptRaw { Type = typeName, DeviceCount = states.Count };
                if (states is IDictionary map)
                {
                    foreach (DictionaryEntry entry in map)
                    {
                        row.States.Add(new ScriptStateRaw
                        {
                            DeviceId = Convert.ToString(entry.Key, System.Globalization.CultureInfo.InvariantCulture) ?? "",
                            On = entry.Value is true,
                        });
                    }
                }
                scripts.Add(row);
            }
            raw.Scripts = scripts;
            return raw;
        }

        /// <summary>
        /// Whether a device from Kerbalism's computer is switched on, see
        /// <see cref="KerbalismDeviceState.On"/>. The device keeps its part module in
        /// a protected field, which is the only way to that module's own flag.
        /// </summary>
        private static bool? DeviceOn(object device, string? status, IReadOnlyDictionary<string, bool> words)
        {
            var flag = KerbalismDeviceState.FlagOf(device.GetType().Name);
            var module = flag == null ? null : HiddenMember(device, "module");
            return KerbalismDeviceState.On(module == null ? null : MemberBool(module, flag!), status, words);
        }

        /// <summary>Kerbalism's localized words for a device that is on and one that is off.</summary>
        private IReadOnlyDictionary<string, bool> DeviceWords()
        {
            var local = FindType("KERBALISM.Local");
            string? Word(string field) =>
                local?.GetField(field, BindingFlags.Public | BindingFlags.Static)?.GetValue(null) is string w
                    ? StripMarkup(w)
                    : null;
            return KerbalismDeviceState.Words(
                KerbalismDeviceState.OnFields.Select(Word),
                KerbalismDeviceState.OffFields.Select(Word));
        }

        /// <summary>Kerbalism's device list for a loaded craft, or null when its <c>Computer</c> cannot be asked.</summary>
        private IEnumerable? LoadedDevices(Vessel v)
        {
            var getDevices = FindType("KERBALISM.Computer")?.GetMethod("GetModuleDevices", BindingFlags.Public | BindingFlags.Static);
            if (getDevices == null) return null;
            return SafeInvoke(getDevices, null, new object[] { v }) as IEnumerable;
        }

        /// <summary>The visible device with this id, as Kerbalism's own window would list it.</summary>
        private object? FindDevice(Vessel v, string deviceId)
        {
            var list = LoadedDevices(v);
            if (list == null) return null;
            foreach (var d in list)
            {
                if (d == null || MemberBool(d, "IsVisible") == false) continue;
                var id = Convert.ToString(Member(d, "Id"), System.Globalization.CultureInfo.InvariantCulture);
                if (string.Equals(id, deviceId, StringComparison.Ordinal)) return d;
            }
            return null;
        }

        /// <summary>Switch a device: <c>Device.Ctrl(bool)</c>. False when the device is not on the craft or Kerbalism threw.</summary>
        public bool SetDevice(Vessel v, string deviceId, bool on)
        {
            var device = FindDevice(v, deviceId);
            var ctrl = device?.GetType().GetMethod("Ctrl", BindingFlags.Public | BindingFlags.Instance);
            if (device == null || ctrl == null) return false;
            try { ctrl.Invoke(device, new object[] { on }); return true; }
            catch { return false; }
        }

        /// <summary>
        /// Set what an event script does to a device: <c>Script.Set(Device, bool?)</c>
        /// on the script <c>Computer.Get</c> returns for the type, which creates it
        /// when the craft has none. False when the script type or the device does
        /// not exist, so a name that is not an event never creates an empty script.
        /// </summary>
        public bool SetScriptState(Vessel v, string scriptType, string deviceId, bool? state)
        {
            var type = FindType("KERBALISM.ScriptType");
            if (type == null || !type.IsEnum || scriptType == "last" || !Enum.IsDefined(type, scriptType)) return false;
            var device = FindDevice(v, deviceId);
            if (device == null) return false;
            var vd = H._dbKerbalismData == null ? null : SafeInvoke(H._dbKerbalismData, null, new object[] { v });
            var computer = vd == null ? null : Member(vd, "computer");
            var get = computer?.GetType().GetMethod("Get", BindingFlags.Public | BindingFlags.Instance, null, new[] { type }, null);
            if (computer == null || get == null) return false;
            var script = SafeInvoke(get, computer, new[] { Enum.Parse(type, scriptType) });
            var set = script?.GetType().GetMethod("Set", BindingFlags.Public | BindingFlags.Instance);
            if (script == null || set == null) return false;
            try { set.Invoke(script, new object?[] { device, state }); return true; }
            catch { return false; }
        }

        private static object? SafeInvoke(MethodInfo m, object? target, object[] args)
        {
            try { return m.Invoke(target, args); } catch { return null; }
        }

        private static readonly System.Text.RegularExpressions.Regex Markup =
            new("<[^>]*>", System.Text.RegularExpressions.RegexOptions.Compiled);

        private static string StripMarkup(string text) => Markup.Replace(text, "").Trim();

        /// <summary>The message log, newest first, or null when Kerbalism's <c>Message</c> type cannot be read.</summary>
        private List<LogEntryRaw>? ReadLog()
        {
            var messageType = FindType("KERBALISM.Message");
            var allLogs = messageType?.GetField("all_logs", BindingFlags.Public | BindingFlags.Static)?.GetValue(null);
            if (allLogs == null) return null;
            if (allLogs is not IList entries) return null;

            var localType = FindType("KERBALISM.Local");
            string? Word(string field) =>
                localType?.GetField(field, BindingFlags.Public | BindingFlags.Static)?.GetValue(null) is string w
                    ? StripMarkup(w)
                    : null;
            var levels = new (string Name, string? Word)[]
            {
                ("relax", Word("Message_RELAX")),
                ("warning", Word("Message_WARNING")),
                ("danger", Word("Message_DANGER")),
                ("fatality", Word("Message_FATALITY")),
                ("breakdown", Word("Message_BREAKDOWN")),
            };

            var log = new List<LogEntryRaw>();
            for (var i = entries.Count - 1; i >= 0; i--)
            {
                var entry = entries[i];
                if (entry == null) continue;
                var title = MemberString(entry, "title");
                string? level = null;
                if (title == null) level = "alert";
                else
                {
                    var shown = StripMarkup(title);
                    foreach (var l in levels)
                        if (l.Word != null && string.Equals(l.Word, shown, StringComparison.Ordinal)) { level = l.Name; break; }
                }
                log.Add(new LogEntryRaw
                {
                    Level = level,
                    Message = string.Join(
                        ". ",
                        Markup.Replace(MemberString(entry, "msg") ?? "", "")
                            .Split('\n')
                            .Select(line => line.Trim())
                            .Where(line => line.Length > 0)),
                });
            }
            return log;
        }

        /// <summary>
        /// Does Kerbalism roll storms for this vessel per-VESSEL rather than
        /// per-body? Prefers Kerbalism's own <c>Storm.IsInterplanetaryBody</c>
        /// (the guard on its Storm.Update(Vessel) overload, true for a sun or a
        /// barycenter). When that helper is absent, falls back to asking whether
        /// the vessel's SOI parent is one of the stars Kerbalism tracks for it,
        /// which catches the solar-orbit case (the common one) but not a
        /// Kopernicus barycenter.
        /// </summary>
        private bool IsInterplanetary(CelestialBody? mainBody, List<KeyValuePair<object, CelestialBody>> stars)
        {
            if (mainBody == null) return false;
            if (H._isInterplanetaryBody != null)
            {
                try
                {
                    if (H._isInterplanetaryBody.Invoke(null, new object[] { mainBody }) is bool b) return b;
                }
                catch { }
            }
            foreach (var pair in stars)
                if (ReferenceEquals(pair.Value, mainBody)) return true;
            return false;
        }

        /// <summary>The shared per-(body, star) slot, <c>DB.Storm(Storm.StormKey(body, star))</c>.</summary>
        private object? BodyStorm(CelestialBody? mainBody, CelestialBody star)
        {
            if (mainBody == null || H._stormKeyMethod == null || H._dbStorm == null) return null;

            string? key = null;
            try { key = H._stormKeyMethod.Invoke(null, new object[] { mainBody, star }) as string; } catch { }
            if (string.IsNullOrEmpty(key)) return null;

            try { return H._dbStorm.Invoke(null, new object[] { key! }); } catch { return null; }
        }

        /// <summary>
        /// The vessel's own slot, <c>VesselData.GetStormDataForStar(star)</c>, with
        /// a direct <c>stormDataByStar</c> dictionary read as the fallback (the
        /// accessor is a convenience over that field, and the field is the older
        /// of the two surfaces). Both key by star name.
        /// </summary>
        private object? PerVesselStorm(object vd, CelestialBody star)
        {
            if (H._getStormDataForStar != null)
            {
                try
                {
                    var byMethod = H._getStormDataForStar.Invoke(vd, new object[] { star });
                    if (byMethod != null) return byMethod;
                }
                catch { }
            }

            if (Member(vd, "stormDataByStar") is IDictionary byStar)
            {
                try
                {
                    if (byStar.Contains(star.bodyName)) return byStar[star.bodyName];
                }
                catch { }
            }
            return null;
        }

        /// <summary>
        /// Global CME transit speed, <c>PreferencesRadiation.Instance.StormEjectionSpeed</c>
        /// (metres/second, a fraction of c). One value for every storm on every
        /// body/star pair.
        /// </summary>
        public double? StormEjectionSpeed()
        {
            if (H._prefsRadiationInstanceProp == null || H._stormEjectionSpeedProp == null) return null;
            try
            {
                var instance = H._prefsRadiationInstanceProp.GetValue(null);
                return instance == null ? null : AsDouble(H._stormEjectionSpeedProp.GetValue(instance));
            }
            catch { return null; }
        }

        // ── modifier product (ledger option a') ─────────────────────────────────

        /// <summary>
        /// Live modifier-evaluation context for one capture tick: the vessel's
        /// VesselData + VesselResources, resolved once and reused across every
        /// process/rule <see cref="EvaluateModifiers"/> call that tick, rather than
        /// re-reflecting them per process/rule.
        /// </summary>
        public sealed class ModifierContext
        {
            internal object? Vd;
            internal object? Resources;
        }

        /// <summary>
        /// Fills each crew entry's <see cref="KerbalRulesRaw.RuleVarianceFactors"/>
        /// for the rules that have a variance, from Kerbalism's own
        /// <c>Rule.Variance</c>. A rule with no variance is skipped: its factor
        /// is exactly 1 for every kerbal, so asking would be waste.
        ///
        /// <para>An entry is left absent when the read fails rather than being
        /// filled with 1.0, because 1.0 is a real answer and the difference
        /// decides whether the death clock reports a number or admits it cannot
        /// (see <see cref="KerbalismDeathClock"/>).</para>
        /// </summary>
        public void FillRuleVarianceFactors(Vessel v, IEnumerable<RuleDefRaw> rules, List<KerbalRulesRaw> crew)
        {
            if (v == null || rules == null || crew == null || crew.Count == 0) return;

            /* A rule needs the game's own figure where its gain or its draw varies by kerbal, or where it ends in a breakdown, whose gain the experience resistance divides. A flag or a spread that was not read is asked about too, since it is not known to be absent. */
            var wanted = new List<RuleDefRaw>();
            foreach (var rule in rules)
            {
                if (rule == null) continue;
                if (rule.Variance > 1e-10 || rule.Breakdown != false || (rule.Individuality is double i && i > 1e-10))
                    wanted.Add(rule);
            }
            if (wanted.Count == 0) return;

            var members = v.GetVesselCrew();
            if (members == null) return;

            var byName = new Dictionary<string, KerbalRulesRaw>(StringComparer.Ordinal);
            foreach (var k in crew)
            {
                if (k != null && !string.IsNullOrEmpty(k.Name)) byName[k.Name] = k;
            }

            /* Kerbalism 3.44.0: Rule.Variance(ProtoCrewMember, RuleData, double) and Rule.ExperienceResistance(ProtoCrewMember) are private INSTANCE methods, and the factor is cached on the kerbal's RuleData. */
            var instances = new Dictionary<string, object>(StringComparer.Ordinal);
            foreach (var obj in StaticList("rules"))
            {
                var n = Field<string>(obj, obj.GetType(), "name");
                if (!string.IsNullOrEmpty(n)) instances[n!] = obj;
            }

            var ruleDataType = FindType("KERBALISM.RuleData") ?? FindType("Kerbalism.RuleData");
            const BindingFlags any = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance;
            MethodInfo? variance = null;
            MethodInfo? resistance = null;
            if (H._ruleType != null)
            {
                if (ruleDataType != null)
                    variance = H._ruleType.GetMethod("Variance", any, null, new[] { typeof(ProtoCrewMember), ruleDataType, typeof(double) }, null);
                resistance = H._ruleType.GetMethod("ExperienceResistance", any, null, new[] { typeof(ProtoCrewMember) }, null);
            }

            foreach (var member in members)
            {
                if (member == null || !byName.TryGetValue(member.name, out var entry)) continue;
                object? kerbalData = null;
                try { kerbalData = H._dbKerbal?.Invoke(null, new object[] { member.name }); } catch { }
                var ruleOf = kerbalData?.GetType().GetMethod("Rule", BindingFlags.Public | BindingFlags.Instance, null, new[] { typeof(string) }, null);

                foreach (var rule in wanted)
                {
                    string? reason = null;
                    object? instance = null;
                    object? data = null;
                    if (!instances.TryGetValue(rule.Name, out instance)) reason = "the profile's rule " + rule.Name + " was not found";
                    else if (variance == null) reason = ruleDataType == null
                        ? "the type KERBALISM.RuleData was not found"
                        : "Rule.Variance(ProtoCrewMember, RuleData, double) was not found";
                    else if (kerbalData == null) reason = "KERBALISM.DB.Kerbal returned nothing for the kerbal";
                    else if (ruleOf == null) reason = "KerbalData.Rule(string) was not found";
                    else
                    {
                        try { data = ruleOf.Invoke(kerbalData, new object[] { rule.Name }); } catch { }
                        if (data == null) reason = "KerbalData.Rule returned nothing for " + rule.Name;
                    }

                    if (reason == null && rule.Breakdown != false && resistance == null)
                        reason = "Rule.ExperienceResistance(ProtoCrewMember) was not found";

                    if (reason == null)
                    {
                        try
                        {
                            var gain = AsDouble(variance!.Invoke(instance, new object[] { member, data!, rule.Variance }));
                            var resist = rule.Breakdown == false ? 1.0 : AsDouble(resistance!.Invoke(instance, new object[] { member }));
                            var draw = AsDouble(variance.Invoke(instance, new object[] { member, data!, rule.Individuality ?? 0.0 }));
                            if (gain is double g && resist is double r && r > 0.0) entry.RuleVarianceFactors[rule.Name] = g / r;
                            else reason = "the game's figure for " + rule.Name + " was not a number";
                            if (rule.Individuality is double && draw is double d) entry.RuleIndividualityFactors[rule.Name] = d;
                        }
                        catch (Exception ex)
                        {
                            reason = ex.GetType().Name + " asking the game for the factors of " + rule.Name;
                        }
                    }

                    if (reason != null) entry.RuleFactorReasons[rule.Name] = reason;
                }
            }
        }

        /// <summary>
        /// How long ago, in seconds of sim time, Kerbalism last recomputed this
        /// vessel's environment and status (<c>VesselData.secSinceLastEval</c>,
        /// which it accumulates between evaluations and resets to zero at each
        /// one). Subtract it from the read UT for the UT the values were true
        /// at.
        ///
        /// <para>Worth reading because it is not small for a background craft:
        /// Kerbalism steps one unloaded vessel per tick, so a value from a fleet
        /// of thirty probes can be thirty ticks old. Null when it cannot be
        /// read, which the caller must carry as ignorance rather than substitute
        /// the read time for.</para>
        /// </summary>
        public double? SecondsSinceLastEvaluation(Vessel v)
        {
            if (v == null || H._dbKerbalismData == null) return null;
            object? vd;
            try { vd = H._dbKerbalismData.Invoke(null, new object[] { v }); } catch { return null; }
            return vd == null ? null : AsDouble(HiddenMember(vd, "secSinceLastEval"));
        }

        /// <summary>
        /// Whether Kerbalism simulates this vessel at all
        /// (<c>VesselData.IsSimulated</c>: false for debris, a rescue-contract
        /// craft and a dead EVA kerbal). A vessel it does not simulate has
        /// resource and habitat values that nothing is maintaining, so reading
        /// them would report a frozen state as a live one. Null when the read
        /// fails.
        /// </summary>
        public bool? IsSimulated(Vessel v)
        {
            if (v == null || H._dbKerbalismData == null) return null;
            object? vd;
            try { vd = H._dbKerbalismData.Invoke(null, new object[] { v }); } catch { return null; }
            return vd == null ? null : MemberBool(vd, "IsSimulated");
        }

        /// <summary>
        /// Kerbalism's "EVA status" for the craft: <c>VesselData.Evas</c>, how many
        /// EVAs its nitrogen stock supplies, safe when it is more than one, the
        /// threshold its own telemetry page uses. Null where that page draws no
        /// such row: an EVA kerbal, the pressure feature off, no atmosphere lost
        /// per EVA (<c>Settings.LifeSupportAtmoLoss</c>), or an unreadable figure.
        /// </summary>
        public bool? EvaSafe(Vessel v)
        {
            if (v == null || v.isEVA || H._dbKerbalismData == null || !Modeled("Pressure")) return null;
            var atmoLoss = AsDouble(H._settingsType?.GetField(
                "LifeSupportAtmoLoss", BindingFlags.Public | BindingFlags.Static)?.GetValue(null));
            if (atmoLoss is not > 0) return null;
            object? vd;
            try { vd = H._dbKerbalismData.Invoke(null, new object[] { v }); } catch { return null; }
            var evas = vd == null ? null : MemberDouble(vd, "Evas");
            return evas.HasValue ? evas.Value > 1 : (bool?)null;
        }

        /// <summary>
        /// The craft's transmission figures from Kerbalism's per-vessel data
        /// (<c>VesselData.Connection</c>'s rate and target name, and
        /// <c>VesselData.scienceTransmitted</c>), the ones its own telemetry page
        /// prints. The rate is Kerbalism's, already damped by signal strength and
        /// floored at its minimum, so it is read and never recomputed. Null for an EVA
        /// kerbal, which that page also leaves out, and when the vessel's data
        /// cannot be read.
        /// </summary>
        public TransmissionRaw? Transmission(Vessel v)
        {
            if (v == null || v.isEVA || H._dbKerbalismData == null) return null;
            object? vd;
            try { vd = H._dbKerbalismData.Invoke(null, new object[] { v }); } catch { return null; }
            if (vd == null) return null;
            var connection = Member(vd, "Connection");
            var (bits, target) = connection == null
                ? ((double?)null, (string?)null)
                : KerbalismCapture.LinkFigures(
                    MemberBool(connection, "linked"),
                    MemberDouble(connection, "rate"),
                    MemberString(connection, "target_name"));
            return new TransmissionRaw
            {
                DataRateBitsPerSecond = bits,
                Target = target,
                ScienceTransmitted = MemberDouble(vd, "scienceTransmitted"),
                EcActive = connection == null ? null : MemberDouble(connection, "ec"),
                EcIdle = connection == null ? null : MemberDouble(connection, "ec_idle"),
                Linked = connection == null ? null : MemberBool(connection, "linked"),
                DeviceTransmit = MemberBool(vd, "deviceTransmit"),
                FlaggedDataMits = FlaggedDataMits(v),
            };
        }

        /// <summary>
        /// The data on the craft's drives flagged to be sent, as <c>Science.GetFilesToTransmit</c>
        /// counts it: each file's size where its drive's send flag says send, the flag falling to
        /// the save's setting where the file has none (<c>Drive.GetFileSend</c>). Null, never 0,
        /// where the craft has no drive or one drive or file could not be read, since a partial
        /// sum would say less is waiting than is.
        /// </summary>
        private double? FlaggedDataMits(Vessel v)
        {
            if (v == null || !v.loaded || v.parts == null) return null;
            double total = 0.0;
            var drives = 0;
            try
            {
                foreach (var part in v.parts)
                {
                    if (part?.Modules == null) continue;
                    foreach (PartModule pm in part.Modules)
                    {
                        if (pm == null || pm.GetType().Name != "HardDrive") continue;
                        var drive = Member(pm, "Drive") ?? InvokeMethod(pm, "GetDrive");
                        if (drive == null) return null;
                        drives++;
                        foreach (var entry in Pairs(Member(drive, "files") as IEnumerable))
                        {
                            var size = MemberDouble(entry.Value, "size");
                            var id = entry.Key != null ? MemberString(entry.Key, "Id") : null;
                            var send = id != null ? InvokeBoolMethod(drive, "GetFileSend", id) : null;
                            if (size == null || send == null) return null;
                            if (send == true) total += size.Value;
                        }
                    }
                }
            }
            catch
            {
                return null;
            }

            return drives == 0 ? (double?)null : total;
        }

        public ModifierContext? BeginModifierContext(Vessel v)
        {
            if (v == null || H._dbKerbalismData == null || H._resourceCacheGet == null) return null;
            try
            {
                var vd = H._dbKerbalismData.Invoke(null, new object[] { v });
                var resources = H._resourceCacheGet.Invoke(null, new object[] { v });
                if (vd == null || resources == null) return null;
                return new ModifierContext { Vd = vd, Resources = resources };
            }
            catch { return null; }
        }

        /// <summary>
        /// Kerbalism's own <c>Modifiers.Evaluate(vessel, vesselData, vesselResources,
        /// modifiers)</c>, the exact math a running Process/Rule scales its recipe
        /// by. An empty modifiers list evaluates to 1.0 (product over nothing),
        /// matching Kerbalism's own loop starting at <c>k = 1.0</c>.
        /// </summary>
        public double? EvaluateModifiers(ModifierContext? ctx, Vessel v, List<string> modifiers)
        {
            if (v == null || ctx?.Vd == null || ctx.Resources == null || H._modifiersEvaluate == null) return null;
            if (modifiers == null || modifiers.Count == 0) return 1.0;
            try { return AsDouble(H._modifiersEvaluate.Invoke(null, new object[] { v, ctx.Vd, ctx.Resources, modifiers })); }
            catch { return null; }
        }

        // ── science (the "science" capability's Kerbalism provider) ─────────────

        /// <summary>
        /// Everything the Kerbalism science provider needs off one vessel, in one
        /// main-thread pass: the <c>Experiment</c> modules (instruments), every file
        /// and sample on every <c>HardDrive</c> (stored results, with the drive's own
        /// capacity), the <c>Laboratory</c> modules, the <c>Sensor</c> modules, and
        /// the <c>KerbalismScansat</c> modules (SCANsat map scanners Kerbalism has
        /// taken over: see <see cref="ScienceScannerRaw"/> for why nothing else
        /// reports them).
        ///
        /// <para>Gated on <c>Features.Science</c> as well as assembly presence: with
        /// the feature off, Kerbalism is not simulating science and the provider must
        /// report nothing rather than an empty vessel (see
        /// <c>KerbalismScienceBackend.IsModeled</c>, the same
        /// <c>Features.Reliability</c> shape the reliability backend uses).</para>
        ///
        /// <para>[fixture-confirm] every member name below against a live install.
        /// Each read is independently fail-soft: a renamed member yields null for
        /// that field, a moved type yields fewer rows, and nothing throws into the
        /// capture. The alternative, one strongly-typed read, would take the whole
        /// provider out on any Kerbalism refactor.</para>
        /// </summary>
        public ScienceRaw Science(Vessel v)
        {
            var raw = new ScienceRaw { Modeled = Modeled("Science") };
            if (!raw.Modeled || v?.parts == null) return raw;

            // Read once for the whole vessel: older Kerbalism builds record which
            // scanners they cut for want of EC in a vessel-level list rather than on
            // the scanner module (see ScannerOf).
            var autoStopped = AutoStoppedScannerIds(v);

            foreach (var part in v.parts)
            {
                if (part?.Modules == null) continue;
                var partId = part.flightID.ToString(CultureInfo.InvariantCulture);
                var partName = KerbalismPartTitle.Plain(part.partInfo?.title) ?? part.partName ?? "";

                foreach (PartModule pm in part.Modules)
                {
                    if (pm == null) continue;
                    var moduleName = pm.GetType().Name;

                    if (string.Equals(moduleName, "Experiment", StringComparison.Ordinal))
                    {
                        /* One the part's configuration has switched off is not on the craft. */
                        if (KerbalismExperimentSwitch.RefusalFor(pm.isEnabled) == null)
                            raw.Experiments.Add(ExperimentOf(pm, partId, partName));
                        else
                            raw.SwitchedOff.Add(new KeyValuePair<string, string>(partId, MemberString(pm, "experiment_id") ?? ""));
                        continue;
                    }
                    if (string.Equals(moduleName, "HardDrive", StringComparison.Ordinal))
                    {
                        StoredOf(pm, partId, partName, raw.Stored);
                        continue;
                    }
                    if (string.Equals(moduleName, "Laboratory", StringComparison.Ordinal))
                    {
                        raw.Labs.Add(new ScienceLabRaw
                        {
                            PartId = partId,
                            PartName = partName,
                            AnalysisRate = MemberDouble(pm, "analysis_rate"),
                            EffectiveRate = InvokeDoubleMethod(pm, "EffectiveRate") ?? MemberDouble(pm, "analysis_rate"),
                            EcRate = MemberDouble(pm, "ec_rate"),
                            Cleaner = MemberBool(pm, "cleaner"),
                            Researcher = MemberString(pm, "researcher"),
                            Status = MemberEnumName(pm, "Status") ?? MemberString(pm, "status") ?? "",
                            Running = MemberBool(pm, "running"),
                        });
                        continue;
                    }
                    if (string.Equals(moduleName, "KerbalismScansat", StringComparison.Ordinal))
                    {
                        raw.Scanners.Add(ScannerOf(pm, part, partId, partName, autoStopped));
                        continue;
                    }
                    if (string.Equals(moduleName, "Sensor", StringComparison.Ordinal))
                    {
                        raw.Sensors.Add(new ScienceSensorRaw
                        {
                            PartId = partId,
                            PartName = partName,
                            Type = MemberString(pm, "type") ?? "",
                            // Kerbalism formats its own readout string; gonogo passes
                            // it through rather than re-deriving a number it would
                            // then have to unit-label without knowing the sensor type.
                            Readout = MemberString(pm, "Status") ?? MemberString(pm, "status") ?? "",
                            Active = MemberBool(pm, "active"),
                        });
                    }
                }
            }
            return raw;
        }

        private static ScienceExperimentRaw ExperimentOf(PartModule pm, string partId, string partName)
        {
            // An unread sample_amount lands as 0, which is inert rather than a
            // claim: it feeds only TakesSample, whose sole consumer (the science
            // map's "depleted" flag) also needs a RemainingSampleMass gated on
            // this same read, so an unread module comes out not-depleted whichever
            // way the substitution goes.
            var sampleAmount = MemberDouble(pm, "sample_amount") ?? 0;
            var dataRate = MemberDouble(pm, "data_rate");
            var prodFactor = MemberDouble(pm, "prodFactor");
            // Experiment.Subject is null while the vessel's situation has no subject
            // yet, which Kerbalism's own status reads as Waiting, the same as a subject
            // with nothing left to collect.
            var subject = Member(pm, "Subject");
            var subjectKnown = subject != null;
            var percentCollected = subject != null ? MemberDouble(subject, "PercentCollectedTotal") : null;
            var remaining = subject != null ? MemberDouble(subject, "ScienceRemainingToCollect") : null;
            var sciencePerMB = subject != null ? MemberDouble(subject, "SciencePerMB") : null;
            var scienceCap = subject != null ? MemberDouble(subject, "ScienceMaxValue") : null;
            var subjectId = subject != null ? MemberString(subject, "StockSubjectId") ?? MemberString(subject, "Id") : null;
            var dataSize = Member(pm, "ExpInfo") is { } info ? MemberDouble(info, "DataSize") : null;
            return new ScienceExperimentRaw
            {
                SubjectKnown = subjectKnown,
                ProgressFraction = percentCollected,
                ScienceRemainingToCollect = remaining,
                SciencePerMB = sciencePerMB,
                SubjectId = string.IsNullOrEmpty(subjectId) ? null : subjectId,
                ScienceCap = scienceCap,
                Science = scienceCap.HasValue && percentCollected.HasValue ? scienceCap.Value * percentCollected.Value : (double?)null,
                SecondsToComplete = KerbalismScienceMap.SecondsToComplete(subjectKnown, percentCollected, dataSize, dataRate, prodFactor),
                PartId = partId,
                PartName = partName,
                ExperimentId = MemberString(pm, "experiment_id") ?? "",
                Title = KerbalismScienceMap.ExperimentTitle(
                    Member(pm, "ExpInfo") is { } expInfo ? MemberString(expInfo, "Title") : null,
                    MemberString(pm, "ExperimentTitle"),
                    MemberString(pm, "experiment_title")),
                Issue = MemberString(pm, "issue") ?? "",
                // The simulated state is `State`, the derived display state `Status`
                // (Modules/Experiment.cs's two-layer RunningState -> ExpStatus).
                RunningState = MemberEnumName(pm, "State") ?? MemberEnumName(pm, "RunningState") ?? "",
                ExpStatus = MemberEnumName(pm, "Status") ?? MemberEnumName(pm, "ExpStatus") ?? "",
                DataRate = dataRate,
                ProdFactor = prodFactor,
                TakesSample = sampleAmount > 0,
                // Only meaningful for a finite-sample experiment: for a
                // sample-less one the field is a zero that would read as
                // "depleted" rather than "not applicable".
                RemainingSampleMass = sampleAmount > 0 ? MemberDouble(pm, "remainingSampleMass") : null,
            };
        }

        /// <summary>
        /// One <c>KerbalismScansat</c> module, across two generations of the module.
        ///
        /// <para>The newer one publishes <c>IsScanning</c>, <c>Issue</c>,
        /// <c>BodyCoveragePercent</c> and a per-module <c>power_disabled</c>. The
        /// older one, which is what ships in KerbalismModularScience, has none of
        /// them: it persists <c>body_coverage</c> privately and records the scanners
        /// it cut for want of EC in <c>VesselData.scansat_id</c>, a vessel-level list
        /// of part flightIDs (<paramref name="autoStopped"/>). So each field reads
        /// the newer member first and falls back to the older signal, and anything
        /// neither generation answers stays null rather than guessing.</para>
        ///
        /// <para>Scanning state is the one the older module genuinely cannot answer:
        /// it delegates to SCANsat's own <c>StopScanner</c>/<c>ResumeScanner</c> and
        /// keeps no flag. Reading SCANsat's module for it would make this Uplink
        /// depend on another mod's assembly, so it reports null and the map projects
        /// <c>deployed</c> accordingly.</para>
        /// </summary>
        private static ScienceScannerRaw ScannerOf(
            PartModule pm, Part part, string partId, string partName, HashSet<uint>? autoStopped)
        {
            var autoStop = autoStopped == null ? (bool?)null : autoStopped.Contains(part.flightID);
            return new ScienceScannerRaw
            {
                PartId = partId,
                PartName = partName,
                ExperimentId = MemberString(pm, "experimentType") ?? "",
                Issue = MemberString(pm, "Issue") ?? "",
                Scanning = MemberBool(pm, "IsScanning"),
                PowerDisabled = MemberBool(pm, "PowerDisabled")
                    ?? HiddenMember(pm, "power_disabled") as bool?
                    ?? autoStop,
                BodyCoveragePercent = MemberDouble(pm, "BodyCoveragePercent")
                    ?? AsDouble(HiddenMember(pm, "body_coverage")),
                EcRate = MemberDouble(pm, "ec_rate"),
            };
        }

        /// <summary>
        /// The part flightIDs Kerbalism has auto-stopped for want of EC, off
        /// <c>VesselData.scansat_id</c>. Null (not empty) when this build has no such
        /// list, which is what keeps "no scanner was cut" distinguishable from "this
        /// build does not record cuts".
        /// </summary>
        private HashSet<uint>? AutoStoppedScannerIds(Vessel v)
        {
            if (H._dbKerbalismData == null) return null;
            try
            {
                var vd = H._dbKerbalismData.Invoke(null, new object[] { v });
                if (vd == null) return null;
                if (!(Member(vd, "scansat_id") is IEnumerable ids)) return null;
                var set = new HashSet<uint>();
                foreach (var id in ids)
                {
                    if (id != null) set.Add(Convert.ToUInt32(id, CultureInfo.InvariantCulture));
                }
                return set;
            }
            catch { return null; }
        }

        /// <summary>
        /// Every file and sample on one <c>HardDrive</c>, each carrying that drive's
        /// own capacity figures. <c>dataCapacity</c>/<c>sampleCapacity</c> use
        /// <c>-1</c> for unlimited, which is normalised to null here rather than
        /// forwarded: a negative capacity would read in a widget as a real number.
        /// </summary>
        private static void StoredOf(PartModule pm, string partId, string partName, List<ScienceStoredRaw> into)
        {
            var dataCapacity = MemberDouble(pm, "dataCapacity");
            var sampleCapacity = MemberDouble(pm, "sampleCapacity");
            var drive = Member(pm, "Drive") ?? InvokeMethod(pm, "GetDrive");
            if (drive == null) return;

            var files = Pairs(Member(drive, "files") as IEnumerable);
            var samples = Pairs(Member(drive, "samples") as IEnumerable);
            // One unreadable file makes the whole total unknown rather than
            // short: "1.2 of 4 MB used" assembled from two files out of three
            // understates how full the drive is, and the operator acts on it.
            double? usedMB = 0.0;
            foreach (var entry in files)
            {
                var size = MemberDouble(entry.Value, "size");
                usedMB = size.HasValue && usedMB.HasValue ? usedMB + size : null;
            }
            // Kerbalism quantises sample capacity in SLOTS, one per stored sample,
            // not by mass or size.
            var slotsUsed = samples.Count;

            foreach (var entry in files)
            {
                var row = StoredRow(entry.Key, entry.Value, partId, partName, "file");
                row.TransmitRate = MemberDouble(entry.Value, "transmitRate");
                row.Transmitting = row.TransmitRate.HasValue ? row.TransmitRate > 0 : (bool?)null;
                // GetFileSend wants the SubjectData's internal Id, not the
                // StockSubjectId already carried on the row: Drive keys its
                // fileSendFlags dictionary by the former.
                var subjectId = entry.Key != null ? MemberString(entry.Key, "Id") : null;
                row.SendFlagged = subjectId != null ? InvokeBoolMethod(drive, "GetFileSend", subjectId) : null;
                Fill(row, dataCapacity, usedMB, sampleCapacity, slotsUsed);
                into.Add(row);
            }
            foreach (var entry in samples)
            {
                var row = StoredRow(entry.Key, entry.Value, partId, partName, "sample");
                row.SampleMass = MemberDouble(entry.Value, "mass");
                row.Analyze = MemberBool(entry.Value, "analyze");
                Fill(row, dataCapacity, usedMB, sampleCapacity, slotsUsed);
                into.Add(row);
            }
        }

        private static void Fill(ScienceStoredRaw row, double? dataCapacity, double? usedMB, double? sampleCapacity, int slotsUsed)
        {
            row.DriveCapacityMB = dataCapacity.HasValue && dataCapacity.Value >= 0 ? dataCapacity : null;
            row.DriveUsedMB = usedMB;
            row.SampleSlotsTotal = sampleCapacity.HasValue && sampleCapacity.Value >= 0 ? (int)sampleCapacity.Value : (int?)null;
            row.SampleSlotsUsed = slotsUsed;
        }

        /// <summary>
        /// One stored row from a (SubjectData, File|Sample) pair. Everything about
        /// what the result is comes off the SubjectData (Kerbalism's per-subject
        /// ledger); everything about the stored blob comes off the file/sample.
        /// </summary>
        private static ScienceStoredRaw StoredRow(object? subject, object? blob, string partId, string partName, string kind)
        {
            var row = new ScienceStoredRaw
            {
                PartId = partId,
                PartName = partName,
                Kind = kind,
                SizeMB = blob != null ? MemberDouble(blob, "size") : null,
            };
            if (subject == null) return row;

            // StockSubjectId, not Id: the stock-format string is the one a widget can
            // join against anything else, and it is what Kerbalism maintains for
            // exactly that interop reason.
            row.SubjectId = MemberString(subject, "StockSubjectId") ?? MemberString(subject, "Id") ?? "";
            // Every one of these is a science-ledger figure an operator reads as
            // a fact about the subject. Zero says "worth nothing", "none of it
            // collected", "never completed"; absence says none of those things.
            row.SciencePerMB = MemberDouble(subject, "SciencePerMB");
            row.ScienceMaxValue = MemberDouble(subject, "ScienceMaxValue");
            row.ScienceRemainingTotal = MemberDouble(subject, "ScienceRemainingTotal");
            row.PercentCollectedTotal = MemberDouble(subject, "PercentCollectedTotal");
            row.ScienceCollectedInFlight = MemberDouble(subject, "ScienceCollectedInFlight");
            var timesCompleted = MemberDouble(subject, "TimesCompleted");
            row.TimesCompleted = timesCompleted.HasValue ? (int)timesCompleted.Value : (int?)null;

            var expInfo = Member(subject, "ExpInfo");
            if (expInfo != null)
            {
                row.ExperimentId = MemberString(expInfo, "ExperimentId") ?? "";
                row.Title = MemberString(expInfo, "Title") ?? "";
            }
            var situation = Member(subject, "Situation");
            if (situation != null)
            {
                row.Biome = MemberString(situation, "Biome") ?? "";
                // ScienceSituation is a superset of stock's 6-value mask (it adds
                // Surface/Flying/Space/BodyGlobal), so this string is Kerbalism's
                // vocabulary, not stock's, and core's Situation field says so via
                // the entry's valueModel tag.
                row.Situation = MemberEnumName(situation, "ScienceSituation") ?? MemberString(situation, "Situation") ?? "";
            }
            return row;
        }

        /// <summary>
        /// Key/value pairs out of a reflected <c>Dictionary&lt;SubjectData, T&gt;</c>
        /// without naming either generic argument: enumerating a dictionary yields
        /// <c>KeyValuePair</c> structs, whose Key/Value are readable as members like
        /// anything else. Returns nothing for a null/non-enumerable input.
        /// </summary>
        private static List<KeyValuePair<object?, object?>> Pairs(IEnumerable? dictionary)
        {
            var pairs = new List<KeyValuePair<object?, object?>>();
            if (dictionary == null) return pairs;
            foreach (var kvp in dictionary)
            {
                if (kvp == null) continue;
                pairs.Add(new KeyValuePair<object?, object?>(Member(kvp, "Key"), Member(kvp, "Value")));
            }
            return pairs;
        }

        // ── drive actuation (File Manager commands) ─────────────────────────
        //
        // The File Manager commands (KerbalismFileActuator) resolve and act
        // through these methods only, never by reaching into Kerbalism types
        // directly: this keeps every Drive/ScienceDB member name confirmed
        // against source in exactly one place (see this file's header
        // comment on the reflection convention).

        /// <summary>
        /// Resolve a stock-format subject id (the same id <c>science.experiments[].subjectId</c>
        /// carries) back to Kerbalism's live <c>SubjectData</c>, via the public
        /// <c>ScienceDB.GetSubjectDataFromStockId(string, ScienceSubject, string)</c>
        /// resolver (Science/ScienceDB.cs:684). Both optional parameters are
        /// passed null, matching their own defaults. Null on a malformed id or
        /// an absent assembly.
        ///
        /// <para>The resolver mutates the save for a parseable id it does not
        /// know: it constructs an unknown-subject entry and registers it
        /// permanently in the science DB. Callers must therefore validate the
        /// requested subject against the current snapshot before resolving, so
        /// an arbitrary wire id can never seed a player's subject DB. The
        /// command provider does exactly that.</para>
        /// </summary>
        public object? ResolveSubjectData(string stockSubjectId)
        {
            if (H._getSubjectDataFromStockId == null || string.IsNullOrEmpty(stockSubjectId)) return null;
            try { return H._getSubjectDataFromStockId.Invoke(null, new object?[] { stockSubjectId, null, null }); }
            catch { return null; }
        }

        /// <summary>
        /// Every live <c>Drive</c> on the vessel's <c>HardDrive</c> parts,
        /// paired with whether that same part also carries a <c>Laboratory</c>
        /// module: the same per-part walk <see cref="Science"/> uses, so a
        /// subject id resolvable on the read side resolves here too. Used by
        /// <c>MoveToLab</c> to find a drive that is genuinely lab-adjacent,
        /// not merely any drive with room.
        /// </summary>
        public List<(object Drive, bool LabAdjacent)> DrivesWithLabAdjacency(Vessel v)
        {
            var result = new List<(object, bool)>();
            if (v?.parts == null) return result;
            foreach (var part in v.parts)
            {
                if (part?.Modules == null) continue;
                // A part can carry more than one HardDrive (a config patch can add
                // them), and the read side emits a row per drive, so collect every
                // one: keeping only the last would leave the extra drives' rows
                // resolving NotFound on every command.
                var drives = new List<object>();
                var hasLab = false;
                foreach (PartModule pm in part.Modules)
                {
                    if (pm == null) continue;
                    var moduleName = pm.GetType().Name;
                    if (string.Equals(moduleName, "HardDrive", StringComparison.Ordinal))
                    {
                        var drive = Member(pm, "Drive") ?? InvokeMethod(pm, "GetDrive");
                        if (drive != null) drives.Add(drive);
                    }
                    else if (string.Equals(moduleName, "Laboratory", StringComparison.Ordinal))
                        hasLab = true;
                }
                foreach (var drive in drives) result.Add((drive, hasLab));
            }
            return result;
        }

        /// <summary>Every live <c>Drive</c> on the vessel, lab-adjacency stripped off (see <see cref="DrivesWithLabAdjacency"/>).</summary>
        public List<object> Drives(Vessel v) => DrivesWithLabAdjacency(v).ConvertAll(t => t.Drive);

        /// <summary>The drive (among <paramref name="drives"/>) whose <c>files</c> dictionary currently holds this subject, or null if it has moved on since the caller's snapshot.</summary>
        public object? DriveHoldingFile(List<object> drives, object subjectData) =>
            drives.Find(d => Pairs(Member(d, "files") as IEnumerable).Exists(p => ReferenceEquals(p.Key, subjectData)));

        /// <summary>The drive (among <paramref name="drives"/>) whose <c>samples</c> dictionary currently holds this subject, or null.</summary>
        public object? DriveHoldingSample(List<object> drives, object subjectData) =>
            drives.Find(d => Pairs(Member(d, "samples") as IEnumerable).Exists(p => ReferenceEquals(p.Key, subjectData)));

        /// <summary>The live <c>Sample</c> blob for this subject on this drive, or null.</summary>
        public object? SampleBlob(object drive, object subjectData)
        {
            foreach (var pair in Pairs(Member(drive, "samples") as IEnumerable))
            {
                if (ReferenceEquals(pair.Key, subjectData)) return pair.Value;
            }
            return null;
        }

        /// <summary>A <c>SubjectData</c>'s internal <c>Id</c>, the key <c>Drive.Send</c>/<c>GetFileSend</c> want (never the stock-format id carried on the wire).</summary>
        public string? SubjectInternalId(object subjectData) => MemberString(subjectData, "Id");

        /// <summary>A <c>Sample</c> blob's stored size in MB, or null when the field went unread.</summary>
        public double? SampleSize(object sample) => MemberDouble(sample, "size");

        /// <summary>A <c>Sample</c> blob's physical mass, or null when the field went unread.</summary>
        public double? SampleMass(object sample) => MemberDouble(sample, "mass");

        /// <summary>Whether a <c>Sample</c> blob was created by the Hijacker and must keep the stock crediting formula on recovery (see Sample.cs), or null when the field went unread.</summary>
        public bool? SampleUsesStockCrediting(object sample) => MemberBool(sample, "useStockCrediting");

        /// <summary>Set (or clear) a file's queued-for-transmission flag: <c>Drive.Send(string subjectId, bool)</c>.</summary>
        public bool DriveSend(object drive, string internalSubjectId, bool flag)
        {
            if (H._driveSend == null) return false;
            try { H._driveSend.Invoke(drive, new object[] { internalSubjectId, flag }); return true; }
            catch { return false; }
        }

        /// <summary>Delete a stored file outright: <c>Drive.Delete_file(SubjectData, double)</c>. An amount of 0.0 deletes the whole file (Drive.cs's own "delete everything" sentinel).</summary>
        public bool DriveDeleteFile(object drive, object subjectData)
        {
            if (H._driveDeleteFile == null) return false;
            try { H._driveDeleteFile.Invoke(drive, new object[] { subjectData, 0.0 }); return true; }
            catch { return false; }
        }

        /// <summary>Set (or clear) a sample's lab-analysis flag: <c>Drive.Analyze(SubjectData, bool)</c>.</summary>
        public bool DriveAnalyze(object drive, object subjectData, bool flag)
        {
            if (H._driveAnalyze == null) return false;
            try { H._driveAnalyze.Invoke(drive, new object[] { subjectData, flag }); return true; }
            catch { return false; }
        }

        /// <summary>
        /// Dump a stored sample: <c>Drive.Delete_sample(SubjectData, double)</c>.
        /// An amount of 0.0 (the default) removes the whole sample; a caller
        /// moving part of a sample elsewhere passes the exact amount moved.
        /// </summary>
        public bool DriveDeleteSample(object drive, object subjectData, double amount = 0.0)
        {
            if (H._driveDeleteSample == null) return false;
            try { H._driveDeleteSample.Invoke(drive, new object[] { subjectData, amount }); return true; }
            catch { return false; }
        }

        /// <summary>How much sample capacity a drive has free for this subject: <c>Drive.SampleCapacityAvailable(SubjectData)</c>. Null on reflection failure, not to be confused with a genuine zero.</summary>
        public double? DriveSampleCapacityAvailable(object drive, object subjectData)
        {
            if (H._driveSampleCapacityAvailable == null) return null;
            try { return AsDouble(H._driveSampleCapacityAvailable.Invoke(drive, new object[] { subjectData })); }
            catch { return null; }
        }

        /// <summary>Record a sample onto a drive, creating or topping up the existing one: <c>Drive.Record_sample(SubjectData, double, double, bool)</c>. False when the drive has no room.</summary>
        public bool DriveRecordSample(object drive, object subjectData, double amount, double mass, bool useStockCrediting)
        {
            if (H._driveRecordSample == null) return false;
            try { return (bool)(H._driveRecordSample.Invoke(drive, new object[] { subjectData, amount, mass, useStockCrediting }) ?? false); }
            catch { return false; }
        }

        /// <summary>A KERBALISM.Features.* flag, false when absent (see <see cref="Features"/>).</summary>
        private bool Modeled(string feature) =>
            Features().TryGetValue(feature, out var on) && on;

        // ── run switching ───────────────────────────────────────────────────────

        /// <summary>
        /// Switch one Kerbalism <c>Experiment</c>, or the SCANsat scanner a
        /// <c>KerbalismScansat</c> module fronts, on or off. Main thread only.
        ///
        /// <para>An experiment is switched by its own <c>Toggle()</c>, the call
        /// behind its part-menu button and its Start and Stop actions. Toggle
        /// returns quietly without changing anything when the craft is not
        /// controllable, the experiment is broken, its deploy animation is moving,
        /// the same experiment already runs elsewhere on the craft or a fairing is
        /// still on. The first three are checked here so the answer can name them,
        /// and the rest show as a state that did not change with no animation
        /// under way. A deploy or retract animation sets the state when it ends, so
        /// a state that has not changed yet but has an animation under way counts
        /// as switched.</para>
        ///
        /// <para>A scanner is switched through Kerbalism's SCANsat bridge
        /// (<c>SCANsat.StartScan</c> and <c>StopScan</c>, which call SCANsat's own
        /// <c>startScan</c> and <c>stopScan</c>). Kerbalism's scanner module has
        /// no toggle of its own. The SCANsat module is found with the bridge's
        /// <c>FindScanner</c> where the build has one and by walking the part's
        /// modules where it does not, and a build with no start or stop refuses
        /// with its reason.</para>
        /// </summary>
        public RunSwitchRaw SwitchExperiment(Vessel v, string partId, string experimentId, bool run)
        {
            var part = FindPart(v, partId);
            if (part?.Modules == null) return new RunSwitchRaw { Outcome = RunSwitchOutcome.NotFound };

            foreach (PartModule pm in part.Modules)
            {
                if (pm == null) continue;
                var moduleName = pm.GetType().Name;
                if (string.Equals(moduleName, "Experiment", StringComparison.Ordinal)
                    && string.Equals(MemberString(pm, "experiment_id"), experimentId, StringComparison.Ordinal))
                {
                    return KerbalismExperimentSwitch.RefusalFor(pm.isEnabled) ?? SwitchExperimentModule(v, pm, run);
                }
                if (string.Equals(moduleName, "KerbalismScansat", StringComparison.Ordinal)
                    && string.Equals(MemberString(pm, "experimentType"), experimentId, StringComparison.Ordinal))
                {
                    return SwitchScanner(part, pm, run);
                }
            }
            return new RunSwitchRaw { Outcome = RunSwitchOutcome.NotFound };
        }

        private static RunSwitchRaw SwitchExperimentModule(Vessel v, PartModule pm, bool run)
        {
            var state = MemberEnumName(pm, "State") ?? MemberEnumName(pm, "RunningState") ?? "";
            if (state.Length == 0) return new RunSwitchRaw { Outcome = RunSwitchOutcome.NotFound };
            if (string.Equals(state, "Broken", StringComparison.Ordinal))
            {
                return new RunSwitchRaw { Outcome = RunSwitchOutcome.NotSwitched, Running = false };
            }

            var before = ExperimentIsOn(state);
            if (before == run) return new RunSwitchRaw { Outcome = RunSwitchOutcome.AlreadyThere, Running = before };

            if (!v.IsControllable) return new RunSwitchRaw { Outcome = RunSwitchOutcome.NotControllable, Running = before };
            if (DeployIsMoving(pm)) return new RunSwitchRaw { Outcome = RunSwitchOutcome.NotSwitched, Running = before };

            var toggle = pm.GetType().GetMethod("Toggle", BindingFlags.Public | BindingFlags.Instance, null, new[] { typeof(bool) }, null);
            if (toggle == null) return new RunSwitchRaw { Outcome = RunSwitchOutcome.NotFound };
            try { toggle.Invoke(pm, new object[] { false }); }
            catch { return new RunSwitchRaw { Outcome = RunSwitchOutcome.NotSwitched, Running = before }; }

            var after = ExperimentIsOn(MemberEnumName(pm, "State") ?? MemberEnumName(pm, "RunningState") ?? "");
            if (after != before) return new RunSwitchRaw { Outcome = RunSwitchOutcome.Switched, Running = after };

            // The state is set when an animation ends, so a move that has only
            // started leaves it where it was. The loop animation keeps playing
            // while an experiment runs, so it counts only for a stop.
            var moving = DeployIsMoving(pm) || (!run && AnimatorPlaying(pm, "loopAnimator"));
            return moving
                ? new RunSwitchRaw { Outcome = RunSwitchOutcome.Switched, Running = run }
                : new RunSwitchRaw { Outcome = RunSwitchOutcome.NotSwitched, Running = before };
        }

        private RunSwitchRaw SwitchScanner(Part part, PartModule pm, bool run)
        {
            var wantedSensor = Convert.ToInt32(Member(pm, "sensorType") ?? 0, CultureInfo.InvariantCulture);
            var experimentType = MemberString(pm, "experimentType") ?? "";

            object? Locate()
            {
                if (H._scansatFindScanner != null)
                {
                    try
                    {
                        if (H._scansatFindScanner.Invoke(null, new object[] { part, experimentType, wantedSensor }) is PartModule found) return found;
                    }
                    catch { }
                }
                var modules = new List<PartModule>();
                foreach (PartModule m in part.Modules) if (m != null) modules.Add(m);
                return KerbalismScannerSwitch.Choose(
                    modules,
                    m => m.moduleName,
                    m => Member(m, "sensorType") is { } v ? Convert.ToInt32(v, CultureInfo.InvariantCulture) : (int?)null,
                    wantedSensor);
            }

            bool? IsScanning(object scanner)
            {
                if (H._scansatIsScanning != null) return H._scansatIsScanning.Invoke(null, new[] { scanner }) as bool?;
                return MemberBool(scanner, "scanning");
            }

            Action<object>? Bridge(MethodInfo? method) => method == null ? null : scanner => method.Invoke(null, new[] { scanner });

            /* KerbalismScansat.StartScan and StopScan are what Kerbalism's own device control calls (KerbalismScansatDevice.Ctrl): they switch the scanner and clear the module's halt for storage or for charge, which the bridge alone leaves set. */
            Action<object>? Own(string name)
            {
                var method = pm.GetType().GetMethod(name, BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic, null, Type.EmptyTypes, null);
                return method == null ? null : _ => method.Invoke(pm, null);
            }
            /* Both flags are private persisted fields of the module in the builds that have them. */
            bool Flag(string name) => (Member(pm, name) ?? HiddenMember(pm, name)) as bool? == true;
            bool Halted() => Flag("storage_disabled") || Flag("power_disabled");

            return KerbalismScannerSwitch.Run(
                Locate,
                Own("StartScan") ?? Bridge(H._scansatStartScan),
                Own("StopScan") ?? Bridge(H._scansatStopScan),
                IsScanning,
                run,
                Halted);
        }

        /// <summary>
        /// Switch the <c>Laboratory</c> on the part on or off with its own
        /// <c>Toggle()</c>, which flips the persisted <c>running</c> flag. Main
        /// thread only.
        /// </summary>
        public RunSwitchRaw SwitchLab(Vessel v, string partId, bool run)
        {
            var part = FindPart(v, partId);
            if (part?.Modules == null) return new RunSwitchRaw { Outcome = RunSwitchOutcome.NotFound };

            foreach (PartModule pm in part.Modules)
            {
                if (pm == null || !string.Equals(pm.GetType().Name, "Laboratory", StringComparison.Ordinal)) continue;

                var before = MemberBool(pm, "running");
                if (before == null) return new RunSwitchRaw { Outcome = RunSwitchOutcome.NotFound };
                if (before == run) return new RunSwitchRaw { Outcome = RunSwitchOutcome.AlreadyThere, Running = run };

                InvokeMethod(pm, "Toggle");
                var after = MemberBool(pm, "running") ?? before.Value;
                return new RunSwitchRaw
                {
                    Outcome = after == run ? RunSwitchOutcome.Switched : RunSwitchOutcome.NotSwitched,
                    Running = after,
                };
            }
            return new RunSwitchRaw { Outcome = RunSwitchOutcome.NotFound };
        }

        private static Part? FindPart(Vessel v, string partId)
        {
            if (v?.parts == null) return null;
            foreach (var part in v.parts)
            {
                if (part != null && string.Equals(part.flightID.ToString(CultureInfo.InvariantCulture), partId, StringComparison.Ordinal))
                {
                    return part;
                }
            }
            return null;
        }

        private static bool ExperimentIsOn(string state) =>
            string.Equals(state, "Running", StringComparison.Ordinal) || string.Equals(state, "Forced", StringComparison.Ordinal);

        /// <summary>Whether the experiment's deploy or retract animation, or its animation group's, is mid-move.</summary>
        private static bool DeployIsMoving(PartModule pm)
        {
            if (AnimatorPlaying(pm, "deployAnimator")) return true;
            var group = Member(pm, "AnimationGroup");
            var animation = group == null ? null : Member(group, "DeployAnimation");
            return animation != null && MemberBool(animation, "isPlaying") == true;
        }

        private static bool AnimatorPlaying(PartModule pm, string field)
        {
            var animator = HiddenMember(pm, field);
            return animator != null && InvokeBoolMethod(animator, "Playing") == true;
        }

        // ── member readers (field-or-property, fail-soft) ──────────────────────

        private static object? Member(object obj, string name)
        {
            var t = obj.GetType();
            var f = t.GetField(name, BindingFlags.Public | BindingFlags.Instance);
            if (f != null) { try { return f.GetValue(obj); } catch { return null; } }
            var p = t.GetProperty(name, BindingFlags.Public | BindingFlags.Instance);
            if (p != null) { try { return p.GetValue(obj); } catch { return null; } }
            return null;
        }
        /// <summary>
        /// A private instance field or property, for the handful of Kerbalism members
        /// that are persisted state with no public reader. Same fail-soft contract as
        /// <see cref="Member"/>; kept separate so the ordinary reads cannot quietly
        /// start depending on a mod's internals.
        /// </summary>
        private static object? HiddenMember(object obj, string name)
        {
            var t = obj.GetType();
            var f = t.GetField(name, BindingFlags.NonPublic | BindingFlags.Instance);
            if (f != null) { try { return f.GetValue(obj); } catch { return null; } }
            var p = t.GetProperty(name, BindingFlags.NonPublic | BindingFlags.Instance);
            if (p != null) { try { return p.GetValue(obj); } catch { return null; } }
            return null;
        }

        private static string? MemberString(object obj, string name) => Member(obj, name) as string;
        private static double? MemberDouble(object obj, string name) => AsDouble(Member(obj, name));
        private static bool? MemberBool(object obj, string name) => Member(obj, name) as bool?;

        private static bool? InvokeBoolMethod(object obj, string name)
        {
            var m = obj.GetType().GetMethod(name, BindingFlags.Public | BindingFlags.Instance, null, Type.EmptyTypes, null);
            if (m == null) return null;
            try { return m.Invoke(obj, null) as bool?; } catch { return null; }
        }

        private static object? InvokeMethod(object obj, string name)
        {
            var m = obj.GetType().GetMethod(name, BindingFlags.Public | BindingFlags.Instance, null, Type.EmptyTypes, null);
            if (m == null) return null;
            try { return m.Invoke(obj, null); } catch { return null; }
        }

        private static bool? InvokeBoolMethod(object obj, string name, string arg)
        {
            var m = obj.GetType().GetMethod(name, BindingFlags.Public | BindingFlags.Instance, null, new[] { typeof(string) }, null);
            if (m == null) return null;
            try { return m.Invoke(obj, new object[] { arg }) as bool?; } catch { return null; }
        }

        private static double? InvokeDoubleMethod(object obj, string name) => AsDouble(InvokeMethod(obj, name));

        /// <summary>
        /// An enum-valued member as its name. Kerbalism's state machines are enums
        /// (<c>RunningState</c>, <c>ExpStatus</c>, the lab's <c>Status</c>,
        /// <c>ScienceSituation</c>), and the name is the only stable thing about
        /// them: the numeric value shifts whenever a case is inserted, so carrying
        /// the ordinal on the wire would silently relabel states across a Kerbalism
        /// update. Returns null when the member is absent or is not an enum, so a
        /// caller can fall back to a plain string member of the same name.
        /// </summary>
        private static string? MemberEnumName(object obj, string name)
        {
            var raw = Member(obj, name);
            if (raw == null) return null;
            var t = raw.GetType();
            return t.IsEnum ? raw.ToString() : null;
        }

        private Type? FindType(string fullName) => H.FindType(fullName);

        private static double? AsDouble(object? o)
        {
            if (o == null) return null;
            try { return Convert.ToDouble(o); } catch { return null; }
        }
    }
}
