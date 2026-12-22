using System;
using System.Collections.Generic;
using System.Linq;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// Pure plain-data mappers: a captured snapshot -> the value-tree dictionaries
    /// that mirror the Sitrep.Contract Kerbalism POCOs field-for-field (camelCase
    /// wire keys). No KSP/Unity/Kerbalism types: headless-testable against the
    /// captured fixtures. The uplink's
    /// capture-on-main reflection (KerbalismReflection) fills KerbalismSnapshot +
    /// the *Raw lists; these mappers run off the main thread (Courier).
    /// </summary>
    public static class KerbalismCapture
    {
        /// <summary>
        /// The scalar snapshot, assembled from Kerbalism's API reads and nothing
        /// else. Every delegate is one of <c>KerbalismReflection</c>'s entry
        /// points with the vessel already bound, so the whole of the
        /// absence-versus-zero decision lives here rather than in the
        /// KSP-bound caller, where nothing headless could reach it.
        ///
        /// <para>Nothing is substituted. An unanswered read stays null and rides
        /// to the wire as null, which every field it maps to already declares;
        /// an unanswered rate has its key omitted, which
        /// <c>KerbalismLifeSupport.Rates</c> already declares as its spelling for
        /// "no rate reported". Both were fabricated zeros, and both had a
        /// consumer-side guard standing unreachable behind them: see
        /// <see cref="KerbalismDeathClock.SoonestFatalSeconds"/>, which answers
        /// "not derivable" on a missing rate and read a zero as a rule in
        /// balance.</para>
        /// </summary>
        public static KerbalismSnapshot BuildSnapshot(
            Func<string, double?> api,
            Func<string, bool?> apiBool,
            Func<string, double?> amount,
            Func<string, double?> capacity,
            IEnumerable<string> rateResources,
            Func<string, double?> rate,
            Func<bool?>? evaSafe = null,
            Func<string, List<BrokerRateRaw>?>? brokers = null)
        {
            var rates = new Dictionary<string, double>(StringComparer.Ordinal);
            foreach (var name in rateResources)
            {
                var reading = rate(name);
                if (reading.HasValue) rates[name] = reading.Value;
            }

            var brokerRates = new Dictionary<string, List<BrokerRateRaw>>(StringComparer.Ordinal);
            if (brokers != null)
                foreach (var name in BrokerResources)
                {
                    var list = brokers(name);
                    if (list != null) brokerRates[name] = list;
                }

            return new KerbalismSnapshot
            {
                Radiation = api("Radiation"),
                HabitatRadiation = api("HabitatRadiation"),
                Magnetosphere = apiBool("Magnetosphere"),
                InnerBelt = apiBool("InnerBelt"),
                OuterBelt = apiBool("OuterBelt"),
                StormIncoming = apiBool("StormIncoming"),
                StormInProgress = apiBool("StormInProgress"),
                Blackout = apiBool("Blackout"),
                InSunlight = apiBool("InSunlight"),
                ShieldingAmount = amount("Shielding"),
                ShieldingCapacity = capacity("Shielding"),
                Rates = rates,
                BrokerRates = brokerRates,
                Pressure = api("Pressure"),
                Poisoning = api("Poisoning"),
                Shielding = api("Shielding"),
                LivingSpace = api("LivingSpace"),
                Comfort = api("Comfort"),
                Volume = api("Volume"),
                Surface = api("Surface"),
                EvaSafe = evaSafe?.Invoke(),
            };
        }

        /// <summary>
        /// The resources whose per-broker breakdown is read. Electric charge
        /// alone: it is the resource whose rows Power Systems lists, and each
        /// further name is one more list built per sample.
        /// </summary>
        public static readonly IReadOnlyList<string> BrokerResources = new[] { "ElectricCharge" };

        /// <summary>
        /// The amount held of each resource a rule consumes, which is what the
        /// death clock's first stage needs (how long until degeneration starts)
        /// and the only reason amounts are read at all: the life-support channel
        /// deliberately carries rates only, because <c>vessel.resources</c>
        /// already carries amounts for the active craft. Rule inputs rather than
        /// every profile resource, so the read stays a handful of lookups.
        ///
        /// <para>A resource whose amount could not be read is omitted rather than
        /// carried at zero, because
        /// <see cref="KerbalismDeathClock.SoonestFatalSeconds"/> reads a missing
        /// key as "not derivable" and a zero as an empty tank, which brings every
        /// deadline that rule feeds forward to now.</para>
        /// </summary>
        public static Dictionary<string, double> RuleInputAmounts(
            ProfileRaw profile,
            Func<string, double?> amount)
        {
            var map = new Dictionary<string, double>(StringComparer.Ordinal);
            foreach (var rule in profile.Rules)
            {
                if (rule == null || string.IsNullOrEmpty(rule.Input) || map.ContainsKey(rule.Input!)) continue;
                var held = amount(rule.Input!);
                if (held.HasValue) map[rule.Input!] = held.Value;
            }
            return map;
        }

        /// <summary>Kerbalism's <c>Sim.PressureAtSeaLevel()</c>: a habitat pressure ratio of 1 reads as this many kPa.</summary>
        internal const double SeaLevelPressureKpa = 101.0;

        public static Dictionary<string, object?> BuildSpaceWeather(
            KerbalismSnapshot s,
            IEnumerable<StarInfoRaw>? stars = null,
            IEnumerable<StormEntryRaw>? storms = null,
            double? stormEjectionSpeed = null,
            double? solarPanelExposure = null) => new()
        {
            ["radiationRadPerSecond"] = s.Radiation,
            ["habitatRadiationRadPerSecond"] = s.HabitatRadiation,
            ["magnetosphere"] = s.Magnetosphere,
            ["innerBelt"] = s.InnerBelt,
            ["outerBelt"] = s.OuterBelt,
            ["stormIncoming"] = s.StormIncoming,
            ["stormInProgress"] = s.StormInProgress,
            ["blackout"] = s.Blackout,
            ["inSunlight"] = s.InSunlight,
            ["solarPanelExposure"] = solarPanelExposure,
            ["shieldingAmount"] = s.ShieldingAmount,
            ["shieldingCapacity"] = s.ShieldingCapacity,
            ["stars"] = BuildStars(stars),
            ["storms"] = BuildStorms(storms),
            ["stormEjectionSpeed"] = stormEjectionSpeed,
        };

        private static List<object> BuildStars(IEnumerable<StarInfoRaw>? stars)
        {
            var list = new List<object>();
            if (stars == null) return list;
            foreach (var s in stars)
                list.Add(new Dictionary<string, object?>
                {
                    ["star"] = s.Star,
                    ["direction"] = new Dictionary<string, object?>
                    {
                        ["x"] = s.DirX,
                        ["y"] = s.DirY,
                        ["z"] = s.DirZ,
                    },
                    ["distance"] = s.Distance,
                });
            return list;
        }

        /// <summary>
        /// StormTime/StormDuration/Dist ride through as-captured: KerbalismReflection.Solar
        /// already only fills them when StormState != 0 (the fair-vs-cheating boundary),
        /// so this mapper does no additional gating, just field-for-field carry.
        /// targetKind goes on the wire as its integer ordinal, the same treatment
        /// every other contract enum gets.
        /// </summary>
        private static List<object> BuildStorms(IEnumerable<StormEntryRaw>? storms)
        {
            var list = new List<object>();
            if (storms == null) return list;
            foreach (var st in storms)
                list.Add(new Dictionary<string, object?>
                {
                    ["star"] = st.Star,
                    ["stormState"] = st.StormState,
                    ["stormTime"] = st.StormTime,
                    ["stormDuration"] = st.StormDuration,
                    ["dist"] = st.Dist,
                    ["targetKind"] = (int)st.TargetKind,
                    ["targetName"] = st.TargetName,
                });
            return list;
        }

        /// <summary>
        /// The resources the life-support ledger reports a rate for: the union of
        /// every rule input/output, every process input/output and every Supply in
        /// the loaded profile. Pseudo-resources (the leading-underscore tokens
        /// Kerbalism uses to gate a process, e.g. "_Scrubber") are excluded, they
        /// are plumbing, not consumables.
        ///
        /// <para>The authoritative list, and deliberately the only one. It drives
        /// both which names <c>CaptureOnMain</c> asks Kerbalism for a rate about and
        /// what <c>kerbalism.profile</c> declares, so the two cannot drift; a second
        /// list anywhere would be a hardcoding in a new disguise. Asserted by
        /// <c>LifeSupportResourceCoverageTests</c>.</para>
        /// </summary>
        public static List<string> ResourceNames(ProfileRaw profile)
        {
            var seen = new SortedSet<string>(StringComparer.Ordinal);
            void Add(string? name)
            {
                if (!string.IsNullOrEmpty(name) && !name!.StartsWith("_", StringComparison.Ordinal))
                    seen.Add(name);
            }

            foreach (var r in profile.Rules) { Add(r.Input); Add(r.Output); }
            foreach (var p in profile.Processes)
            {
                foreach (var k in p.Inputs.Keys) Add(k);
                foreach (var k in p.Outputs.Keys) Add(k);
            }
            foreach (var s in profile.Supplies) Add(s.Resource);
            return new List<string>(seen);
        }

        /// <summary>
        /// The loaded profile's own definitions (Topic "kerbalism.profile"). Pure:
        /// no KSP, no Kerbalism, fixture-testable.
        /// </summary>
        public static Dictionary<string, object?> BuildProfile(ProfileRaw profile)
        {
            var lowThresholds = new Dictionary<string, double>(StringComparer.Ordinal);
            foreach (var s in profile.Supplies)
                if (!string.IsNullOrEmpty(s.Resource)) lowThresholds[s.Resource] = s.LowThreshold;

            var resources = new Dictionary<string, object?>(StringComparer.Ordinal);
            foreach (var name in ResourceNames(profile))
            {
                profile.Resources.TryGetValue(name, out var def);
                var isSupply = lowThresholds.TryGetValue(name, out var low);
                resources[name] = new Dictionary<string, object?>
                {
                    ["flowMode"] = def?.FlowMode ?? "",
                    ["flowModeOrdinal"] = def?.FlowModeOrdinal,
                    ["displayName"] = def?.DisplayName ?? name,
                    // Null, not 0, for a resource the profile mentions but has
                    // no definition for: a density of zero says the resource is
                    // massless, which is a real property some resources have.
                    // `flowModeOrdinal` beside it already rides through the same
                    // way, and the contract field is nullable.
                    ["density"] = def?.Density,
                    ["isSupply"] = isSupply,
                    ["lowThreshold"] = isSupply ? low : (double?)null,
                };
            }

            var rules = new List<object>();
            foreach (var r in profile.Rules)
                rules.Add(new Dictionary<string, object?>
                {
                    ["name"] = r.Name,
                    ["title"] = r.Title,
                    ["input"] = r.Input,
                    ["output"] = r.Output,
                    // The whole reason this field exists: a Rule with an interval
                    // consumes `rate` ONCE PER INTERVAL. Dividing here, once, is
                    // what stops every consumer rediscovering that the hard way.
                    ["ratePerSecond"] = r.Interval > 0 ? r.Rate / r.Interval : r.Rate,
                    ["rate"] = r.Rate,
                    ["ratio"] = r.Ratio,
                    ["interval"] = r.Interval,
                    ["degeneration"] = r.Degeneration,
                    ["fatalThreshold"] = r.FatalThreshold,
                    ["breakdown"] = r.Breakdown,
                    ["warningThreshold"] = r.WarningThreshold,
                    ["dangerThreshold"] = r.DangerThreshold,
                    ["variance"] = r.Variance,
                    ["individuality"] = r.Individuality,
                    ["lifetime"] = r.Lifetime,
                    ["modifiers"] = new List<object>(r.Modifiers),
                });

            var processes = new List<object>();
            foreach (var p in profile.Processes)
                processes.Add(new Dictionary<string, object?>
                {
                    ["name"] = p.Name,
                    ["title"] = p.Title,
                    ["inputs"] = new Dictionary<string, object?>(
                        Cast(p.Inputs), StringComparer.Ordinal),
                    ["outputs"] = new Dictionary<string, object?>(
                        Cast(p.Outputs), StringComparer.Ordinal),
                    ["modifiers"] = new List<object>(p.Modifiers),
                    ["dumpValves"] = new List<object>(p.DumpValves),
                    ["dumpAlways"] = p.DumpAlways,
                });

            return new Dictionary<string, object?>
            {
                ["name"] = profile.Name,
                ["resources"] = resources,
                ["rules"] = rules,
                ["processes"] = processes,
                ["environment"] = BuildEnvironment(profile.Environment),
            };
        }

        /// <summary>The surroundings figures the climate rule needs, as the wire writes them. Null when the game could not be asked.</summary>
        public static Dictionary<string, object?>? BuildEnvironment(EnvironmentRaw? env)
        {
            if (env == null) return null;
            var bodies = new Dictionary<string, object?>(StringComparer.Ordinal);
            foreach (var kv in env.Bodies)
                bodies[kv.Key] = new Dictionary<string, object?>
                {
                    ["albedo"] = kv.Value.Albedo,
                    ["atmosphereDepth"] = kv.Value.AtmosphereDepth,
                    ["bodyFlux"] = kv.Value.BodyFlux,
                    ["surfaceTemperature"] = kv.Value.SurfaceTemperature,
                    ["ocean"] = kv.Value.Ocean,
                    ["flyingAltitudeThreshold"] = kv.Value.FlyingAltitudeThreshold,
                    ["spaceAltitudeThreshold"] = kv.Value.SpaceAltitudeThreshold,
                    ["airAltitudes"] = new List<object>(kv.Value.AirAltitudes.ConvertAll(v => (object)v)),
                    ["airTemperatures"] = new List<object>(kv.Value.AirTemperatures.ConvertAll(v => (object)v)),
                    ["airDensities"] = new List<object>(kv.Value.AirDensities.ConvertAll(v => (object)v)),
                };
            return new Dictionary<string, object?>
            {
                ["survivalTemperature"] = env.SurvivalTemperature,
                ["survivalRange"] = env.SurvivalRange,
                ["poisoningThreshold"] = env.PoisoningThreshold,
                ["poisoningFactor"] = env.PoisoningFactor,
                ["stressBreakdowns"] = env.StressBreakdowns,
                ["stressBreakdownRate"] = env.StressBreakdownRate,
                ["stressExperienceBonus"] = env.StressExperienceBonus,
                ["comfortLivingSpace"] = env.ComfortLivingSpace,
                ["comfortFirmGround"] = env.ComfortFirmGround,
                ["comfortNotAlone"] = env.ComfortNotAlone,
                ["comfortCallHome"] = env.ComfortCallHome,
                ["comfortExercise"] = env.ComfortExercise,
                ["comfortPanorama"] = env.ComfortPanorama,
                ["comfortPlants"] = env.ComfortPlants,
                ["pressureFactor"] = env.PressureFactor,
                ["transmitterActiveEcFactor"] = env.TransmitterActiveEcFactor,
                ["transmitterPassiveEcFactor"] = env.TransmitterPassiveEcFactor,
                ["transmitScience"] = env.TransmitScience,
                ["homeBody"] = env.HomeBody,
                ["starFlux"] = env.StarFlux,
                ["starFluxDistance"] = env.StarFluxDistance,
                ["backgroundFlux"] = env.BackgroundFlux,
                ["stefanBoltzmann"] = env.StefanBoltzmann,
                ["bodies"] = bodies,
            };
        }

        /// <summary>
        /// The craft's transmission figures as the wire writes them (Topic
        /// "kerbalism.transmission"). An unread figure stays null and rides as null.
        /// </summary>
        public static Dictionary<string, object?> BuildTransmission(TransmissionRaw t) =>
            new Dictionary<string, object?>
            {
                ["dataRate"] = t.DataRateBitsPerSecond,
                ["target"] = t.Target,
                ["scienceTransmitted"] = t.ScienceTransmitted,
                ["ecActive"] = t.EcActive,
                ["ecIdle"] = t.EcIdle,
                ["linked"] = t.Linked,
                ["deviceTransmit"] = t.DeviceTransmit,
                ["flaggedData"] = t.FlaggedDataMits,
            };

        /// <summary>
        /// Kerbalism stores a link's rate in megabytes per second, decimal (its
        /// own <c>BPerMB</c> is 10^6), and compares it against its bits-per-second
        /// minimum with this same factor.
        /// </summary>
        public const double BitsPerMegabyte = 8_000_000;

        /// <summary>
        /// A link's figures as Kerbalism's own <c>ConnectionInfo</c> holds them. A
        /// craft that is not linked has neither a rate nor a target, and a rate
        /// of zero on a linked craft is Kerbalism declining to say (a relay whose
        /// own rate it cannot see), so none of those ride as a zero.
        /// </summary>
        public static (double? BitsPerSecond, string? Target) LinkFigures(
            bool? linked, double? megabytesPerSecond, string? targetName)
        {
            if (linked != true) return (null, null);
            double? bits = megabytesPerSecond is > 0 ? megabytesPerSecond * BitsPerMegabyte : null;
            string? target = string.IsNullOrEmpty(targetName) ? null : targetName;
            return (bits, target);
        }

        /// <summary>
        /// The vessel-level reliability picture as the wire writes it (Topic
        /// "kerbalism.reliability"). An unread figure stays null and rides as null.
        /// </summary>
        public static Dictionary<string, object?> BuildReliabilitySummary(GonogoKerbalismUplink.KerbalismReliabilitySummary s) =>
            new Dictionary<string, object?>
            {
                ["coverage"] = s.Coverage,
                ["worstMtbfSeconds"] = s.WorstMtbfSeconds,
                ["brokenPartCount"] = s.BrokenPartCount,
                ["serviceDuePartCount"] = s.ServiceDuePartCount,
                ["criticalChance"] = s.CriticalChance,
                ["safeModeChance"] = s.SafeModeChance,
                ["requireRepairKits"] = s.RequireRepairKits,
                ["incentiveRedundancy"] = s.IncentiveRedundancy,
            };

        /// <summary>
        /// One entry per reliability module as the wire writes the list (Topic
        /// "kerbalism.reliabilityParts"). A null repair cost or budget list stays
        /// null: it means "none consumed" and "no clock", never an empty list.
        /// </summary>
        public static List<object> BuildReliabilityParts(IEnumerable<GonogoKerbalismUplink.KerbalismReliabilityPart> parts)
        {
            var list = new List<object>();
            foreach (var p in parts)
            {
                List<object>? cost = null;
                if (p.RepairCost != null)
                {
                    cost = new List<object>();
                    foreach (var c in p.RepairCost)
                        cost.Add(new Dictionary<string, object?>
                        {
                            ["name"] = c.Name,
                            ["quantity"] = c.Quantity,
                        });
                }

                List<object>? budgets = null;
                if (p.Budgets != null)
                {
                    budgets = new List<object>();
                    foreach (var b in p.Budgets)
                        budgets.Add(new Dictionary<string, object?>
                        {
                            ["id"] = b.Id,
                            ["label"] = b.Label,
                            ["kind"] = b.Kind,
                            ["consumed"] = b.Consumed,
                            ["usedSeconds"] = b.UsedSeconds,
                            ["limitSeconds"] = b.LimitSeconds,
                        });
                }

                list.Add(new Dictionary<string, object?>
                {
                    ["partId"] = p.PartId,
                    ["title"] = p.Title,
                    ["condition"] = p.Condition,
                    ["conditionDetail"] = p.ConditionDetail,
                    ["repairTrait"] = p.RepairTrait,
                    ["repairLevel"] = p.RepairLevel,
                    ["repairCost"] = cost,
                    ["budgets"] = budgets,
                    ["redundancyGroup"] = p.RedundancyGroup,
                    ["mtbfSeconds"] = p.MtbfSeconds,
                    ["quality"] = p.Quality,
                });
            }
            return list;
        }

        /// <summary>
        /// The <c>kerbalism.diagnostics</c> payload. A list that could not be read
        /// stays null, so an unloaded craft is not reported as having no devices.
        /// </summary>
        public static Dictionary<string, object?> BuildDiagnostics(DiagnosticsRaw raw) => new()
        {
            ["devices"] = raw.Devices?.Select(d => (object)new Dictionary<string, object?>
            {
                ["id"] = d.Id,
                ["name"] = d.Name,
                ["partName"] = d.PartName,
                ["status"] = d.Status,
                ["on"] = d.On,
            }).ToList(),
            ["scripts"] = raw.Scripts?.Select(sc => (object)new Dictionary<string, object?>
            {
                ["type"] = sc.Type,
                ["deviceCount"] = sc.DeviceCount,
                ["states"] = sc.States.Select(st => (object)new Dictionary<string, object?>
                {
                    ["deviceId"] = st.DeviceId,
                    ["on"] = st.On,
                }).ToList(),
            }).ToList(),
            ["log"] = raw.Log?.Select(l => (object)new Dictionary<string, object?>
            {
                ["level"] = l.Level,
                ["message"] = l.Message,
            }).ToList(),
        };

        private static Dictionary<string, object?> Cast(Dictionary<string, double> src)
        {
            var outMap = new Dictionary<string, object?>(StringComparer.Ordinal);
            foreach (var kv in src) outMap[kv.Key] = kv.Value;
            return outMap;
        }

        /// <summary>
        /// <paramref name="processes"/> is nullable and the difference matters:
        /// an empty list says the craft was read and runs no processes, null
        /// says the list could not be read at all (a background craft, whose
        /// parts KSP has discarded), and it rides through to the wire as null
        /// rather than being flattened into an empty array. See
        /// <c>KerbalismLifeSupport.Processes</c>.
        /// </summary>
        public static Dictionary<string, object?> BuildLifeSupport(
            KerbalismSnapshot s,
            List<ProcessRaw>? processes,
            IReadOnlyDictionary<string, double>? rates = null,
            IReadOnlyDictionary<string, double>? ruleEnvModifiers = null,
            double? asOfUt = null)
        {
            List<object>? procs = null;
            if (processes != null)
            {
                procs = new List<object>();
                foreach (var p in processes)
                    procs.Add(new Dictionary<string, object?>
                    {
                        ["resource"] = p.Resource,
                        ["title"] = p.Title,
                        ["capacity"] = p.Capacity,
                        ["running"] = p.Running,
                        ["broken"] = p.Broken,
                        ["flightId"] = p.FlightId,
                        ["valveIndex"] = p.ValveIndex,
                        ["envModifier"] = p.EnvModifier,
                    });
            }

            // Full map every emission, never a delta: a key disappearing is then
            // itself a real statement (vessel.resources' own convention).
            var rateMap = new Dictionary<string, object?>(StringComparer.Ordinal);
            if (rates != null)
                foreach (var kv in rates) rateMap[kv.Key] = kv.Value;

            var ruleModifierMap = new Dictionary<string, object?>(StringComparer.Ordinal);
            if (ruleEnvModifiers != null)
                foreach (var kv in ruleEnvModifiers) ruleModifierMap[kv.Key] = kv.Value;

            var brokerMap = new Dictionary<string, object?>(StringComparer.Ordinal);
            if (s.BrokerRates != null)
                foreach (var kv in s.BrokerRates)
                {
                    var entries = new List<object>(kv.Value.Count);
                    foreach (var b in kv.Value)
                        entries.Add(new Dictionary<string, object?>
                        {
                            ["id"] = b.Id,
                            ["category"] = b.Category,
                            ["title"] = b.Title,
                            ["ratePerSecond"] = b.Rate,
                        });
                    brokerMap[kv.Key] = entries;
                }

            return new Dictionary<string, object?>
            {
                ["rates"] = rateMap,
                ["habitat"] = new Dictionary<string, object?>
                {
                    ["pressure"] = s.Pressure,
                    ["pressureKpa"] = s.Pressure * SeaLevelPressureKpa,
                    ["poisoning"] = s.Poisoning,
                    ["shielding"] = s.Shielding,
                    ["livingSpace"] = s.LivingSpace,
                    ["comfort"] = s.Comfort,
                    ["volume"] = s.Volume,
                    ["surface"] = s.Surface,
                    ["evaSafe"] = s.EvaSafe,
                },
                ["processes"] = procs,
                ["ruleEnvModifiers"] = ruleModifierMap,
                ["brokerRates"] = brokerMap,
                ["asOfKerbalismUt"] = asOfUt,
            };
        }

        /// <summary>
        /// Whether a process controller is running its process on the part: its module is
        /// enabled and its pseudo-resource is on the part with a capacity. A controller the
        /// part carries on its own, with no Configure setup naming it, is live on the same
        /// terms.
        /// </summary>
        public static bool ProcessSetupIsLive(bool moduleEnabled, double? pseudoResourceCapacity) =>
            moduleEnabled && pseudoResourceCapacity > 0;

        /// <summary>
        /// Whether the editor has a craft to read: its crew manifest exists and it has
        /// at least one part. Entering the editor leaves a moment when neither does.
        /// </summary>
        public static bool EditorCraftIsRead(bool hasManifest, int partCount) => hasManifest && partCount > 0;

        /// <summary>
        /// Whether the editor reading is published now: while there is one, and once
        /// more after the last, so leaving the editor withdraws the Topic.
        /// </summary>
        public static bool ShouldPublishEditorPlan(bool wasLive, bool hasReading) => hasReading || wasLive;

        /// <summary>
        /// The crew of the craft in the editor, kerbals assigned and seats the craft
        /// has, both read from the crew manifest, with the craft's process
        /// controllers.
        /// </summary>
        public static Dictionary<string, object?> BuildEditorPlan(
            string? scene,
            int? crewCount,
            int? crewCapacity,
            IEnumerable<KeyValuePair<string, ProcessRaw>>? processes = null,
            IEnumerable<KeyValuePair<string, EditorDeviceRaw>>? devices = null,
            IEnumerable<KeyValuePair<string, EditorExperimentRaw>>? experiments = null,
            EditorDrivesRaw? drives = null,
            VesselThermalRaw? thermal = null,
            ComfortRaw? comfort = null,
            AntennaRaw? antennas = null,
            IEnumerable<KeyValuePair<string, EditorHabitatRaw>>? habitats = null) =>
            new(StringComparer.Ordinal)
            {
                ["scene"] = scene,
                ["crewCount"] = crewCount,
                ["crewCapacity"] = crewCapacity,
                ["comfortBonuses"] = comfort == null ? null : new List<object>(comfort.Bonuses),
                ["gravityRingDeployed"] = comfort?.GravityRingDeployed,
                ["hasComms"] = comfort?.HasComms,
                ["antennaSendingDraw"] = antennas?.SendingDraw,
                ["antennaInternalDraw"] = antennas?.InternalDraw,
                ["realAntennasIdleDraw"] = antennas?.RealAntennasIdleDraw,
                ["realAntennasSendingDrawLeast"] = antennas?.RealAntennasSendingLeast,
                ["realAntennasSendingDrawMost"] = antennas?.RealAntennasSendingMost,
                ["antennasNotRead"] = antennas == null ? "the craft's parts could not be read" : antennas.NotRead,
                ["processes"] = (processes ?? Enumerable.Empty<KeyValuePair<string, ProcessRaw>>())
                    .Select(p => (object)new Dictionary<string, object?>(StringComparer.Ordinal)
                    {
                        ["partId"] = p.Key,
                        ["resource"] = p.Value.Resource,
                        ["running"] = p.Value.Running,
                        ["valveIndex"] = p.Value.ValveIndex,
                        ["actionLabel"] = p.Value.ActionLabel,
                        ["module"] = p.Value.Module,
                        ["ordinal"] = p.Value.Ordinal,
                    })
                    .ToList(),
                ["devices"] = (devices ?? Enumerable.Empty<KeyValuePair<string, EditorDeviceRaw>>())
                    .Select(d => (object)new Dictionary<string, object?>(StringComparer.Ordinal)
                    {
                        ["partId"] = d.Key,
                        ["module"] = d.Value.Module,
                        ["device"] = d.Value.Device,
                        ["ordinal"] = d.Value.Ordinal,
                        ["title"] = d.Value.Title,
                        ["ecRate"] = d.Value.EcRate,
                        ["running"] = d.Value.Running,
                        ["actionLabel"] = d.Value.ActionLabel,
                        ["harvestType"] = d.Value.HarvestType,
                        ["minPressure"] = d.Value.MinPressure,
                        ["deployed"] = d.Value.Deployed,
                        ["deployDevice"] = d.Value.DeployDevice,
                        ["deployOrdinal"] = d.Value.DeployOrdinal,
                        ["deployActions"] = d.Value.DeployActions?
                            .Select(a => (object)new Dictionary<string, object?>(StringComparer.Ordinal) { ["label"] = a.Key, ["sets"] = a.Value })
                            .ToList(),
                        ["researcherAboard"] = d.Value.ResearcherAboard,
                        ["scanDataSize"] = d.Value.ScanDataSize,
                        ["scanType"] = d.Value.ScanType,
                    })
                    .ToList(),
                ["experiments"] = (experiments ?? Enumerable.Empty<KeyValuePair<string, EditorExperimentRaw>>())
                    .Select(e => (object)new Dictionary<string, object?>(StringComparer.Ordinal)
                    {
                        ["partId"] = e.Key,
                        ["ordinal"] = e.Value.Ordinal,
                        ["title"] = e.Value.Title,
                        ["ecRate"] = e.Value.EcRate,
                        ["state"] = e.Value.State,
                        ["actions"] = e.Value.Actions?
                            .Select(a => (object)new Dictionary<string, object?>(StringComparer.Ordinal) { ["label"] = a.Key, ["sets"] = a.Value })
                            .ToList(),
                        ["situations"] = e.Value.Situations?.Cast<object>().ToList(),
                        ["bodies"] = e.Value.Bodies?.Cast<object>().ToList(),
                        ["requirements"] = e.Value.Requirements?
                            .Select(r => (object)new Dictionary<string, object?>(StringComparer.Ordinal) { ["name"] = r.Name, ["value"] = r.Value, ["text"] = r.Text })
                            .ToList(),
                        ["dataSize"] = e.Value.DataSize,
                        ["fullResultSeconds"] = e.Value.FullResultSeconds,
                        ["isSample"] = e.Value.IsSample,
                        ["subjects"] = e.Value.Subjects?
                            .Select(s => (object)new Dictionary<string, object?>(StringComparer.Ordinal)
                            {
                                ["body"] = s.Body,
                                ["situation"] = s.Situation,
                                ["biomeSplit"] = s.BiomeSplit,
                                ["scienceRemaining"] = s.Remaining,
                                ["scienceMax"] = s.Max,
                                ["biomeKind"] = s.BiomeKind,
                                ["biomes"] = s.Biomes?
                                    .Select(b => (object)new Dictionary<string, object?>(StringComparer.Ordinal)
                                    {
                                        ["biome"] = b.Biome,
                                        ["scienceRemaining"] = b.Remaining,
                                        ["scienceMax"] = b.Max,
                                    })
                                    .ToList(),
                            })
                            .ToList(),
                    })
                    .ToList(),
                ["habitats"] = habitats?
                    .Select(h => (object)new Dictionary<string, object?>(StringComparer.Ordinal)
                    {
                        ["partId"] = h.Key,
                        ["pressurizable"] = h.Value.Pressurizable,
                    })
                    .ToList(),
                ["driveFileCapacity"] = drives?.FileCapacity,
                ["driveSampleCapacity"] = drives?.SampleCapacity,
                ["driveFileUnlimited"] = drives?.FileUnlimited,
                ["driveSampleUnlimited"] = drives?.SampleUnlimited,
                ["thermal"] = thermal == null ? null : new Dictionary<string, object?>(StringComparer.Ordinal)
                {
                    ["solarCrossSection"] = thermal.SolarCrossSection,
                    ["bodyCrossSection"] = thermal.BodyCrossSection,
                    ["bodyCrossSectionOrbitAverage"] = thermal.BodyCrossSectionOrbitAverage,
                    ["crossSectionLeast"] = thermal.CrossSectionLeast,
                    ["crossSectionMost"] = thermal.CrossSectionMost,
                    ["crossSectionMean"] = thermal.CrossSectionMean,
                    ["surfaceArea"] = thermal.SurfaceArea,
                    ["emissivity"] = thermal.Emissivity,
                },
            };

        /// <summary>
        /// The <c>kerbalism.eva</c> payload for one kerbal outside: each profile
        /// resource the suit has a tank for, the radiation at the kerbal and their
        /// survival rules.
        ///
        /// <para>A resource with no readable amount and no capacity is omitted
        /// rather than carried as zero, and a reading Kerbalism did not answer
        /// stays null inside the entry that has the others.</para>
        /// </summary>
        public static Dictionary<string, object?> BuildEva(
            KerbalRulesRaw? kerbal,
            IReadOnlyDictionary<string, RuleConstants> constants,
            IEnumerable<string> resourceNames,
            Func<string, double?> amount,
            Func<string, double?> capacity,
            Func<string, double?> rate,
            double? radiation)
        {
            var resources = new Dictionary<string, object?>(StringComparer.Ordinal);
            foreach (var name in resourceNames)
            {
                var a = amount(name);
                var c = capacity(name);
                if (!a.HasValue && !c.HasValue) continue;
                if (c.HasValue && c.Value <= 0) continue;
                resources[name] = new Dictionary<string, object?>
                {
                    ["amount"] = a,
                    ["capacity"] = c,
                    ["rate"] = rate(name),
                };
            }

            List<object>? rules = null;
            if (kerbal != null)
            {
                rules = new List<object>();
                foreach (var kv in kerbal.Rules)
                {
                    double? fatal = constants.TryGetValue(kv.Key, out var c) ? c.FatalThreshold : (double?)null;
                    rules.Add(new Dictionary<string, object?>
                    {
                        ["name"] = kv.Key,
                        ["problem"] = kv.Value,
                        ["fatalThreshold"] = fatal,
                    });
                }
            }

            return new Dictionary<string, object?>
            {
                ["name"] = kerbal?.Name,
                ["resources"] = resources,
                ["radiationRadPerSecond"] = radiation,
                ["rules"] = rules,
            };
        }

        /// <summary>
        /// <paramref name="asOfUt"/> stamps every entry with the UT Kerbalism
        /// last advanced these accumulators at (see
        /// <c>KerbalismCrewEntry.RulesAsOfKerbalismUt</c>): null stays null rather than
        /// standing in the read time, which would claim a freshness nobody
        /// measured.
        /// </summary>
        /// <summary>
        /// A kerbal's multiplier for a rule: exactly 1 where the profile gives the
        /// rule no spread, the kerbal's own figure where it does, and null where
        /// the spread or the figure could not be read, which is not 1.
        /// </summary>
        private static double? FactorOf(double? spread, Dictionary<string, double> factors, string rule)
        {
            if (spread is not double s) return null;
            if (s <= 1e-10) return 1.0;
            return factors != null && factors.TryGetValue(rule, out var f) ? f : (double?)null;
        }

        /// <summary>
        /// A kerbal's gain for a rule: the game's own figure (the variance over the
        /// experience resistance) where the rule varies by kerbal or ends in a
        /// breakdown, exactly 1 where it does neither, and null where the spread or
        /// the breakdown flag was not read or the game's figure was not found.
        /// </summary>
        private static double? GainOf(RuleConstants c, KerbalRulesRaw k, string rule)
        {
            if (c.Variance is not double spread || c.Breakdown is null) return null;
            if (spread <= 1e-10 && c.Breakdown == false) return 1.0;
            return k.RuleVarianceFactors != null && k.RuleVarianceFactors.TryGetValue(rule, out var f) ? f : (double?)null;
        }

        /// <summary>Why a kerbal's gain or draw for a rule is null: what the game read did not find, or which figure of the profile was not read. Null when both factors were read.</summary>
        private static string? FactorsNotRead(RuleConstants c, KerbalRulesRaw k, string rule)
        {
            if (k.RuleFactorReasons != null && k.RuleFactorReasons.TryGetValue(rule, out var why)) return why;
            if (c.Variance is null) return "the rule's variance was not read from the profile";
            if (c.Breakdown is null) return "the rule's breakdown flag was not read from the profile";
            if (c.Individuality is null) return "the rule's individuality was not read from the profile";
            return null;
        }

        /*
         * The game time a kerbal last took a rule that runs at an interval.
         * Kerbalism counts the seconds since on each update of the rules, so
         * the time that count was true at is the one the rules last advanced
         * at, and the time of the reading stands in where that was not read.
         */
        private static double? LastTakenUt(RuleConstants c, KerbalRulesRaw k, string rule, double? at, LastTakenHold? hold)
        {
            if (!(c.Interval > 0) || at is null) return null;
            if (!k.RuleSecondsSinceTaken.TryGetValue(rule, out var since)) return null;
            if (double.IsNaN(since) || double.IsInfinity(since)) return null;
            var last = at.Value - since;
            return hold == null ? last : hold.Held(k.Name, rule, last, c.Interval!.Value);
        }

        public static List<object> BuildCrew(
            IEnumerable<KerbalRulesRaw> crew,
            IReadOnlyDictionary<string, RuleConstants> constants,
            double? asOfUt = null,
            IReadOnlyDictionary<string, double?>? deathClockSecByKerbal = null,
            double? ut = null,
            LastTakenHold? lastTaken = null)
        {
            var list = new List<object>();
            foreach (var k in crew)
            {
                var rules = new List<object>();
                foreach (var kv in k.Rules)
                {
                    constants.TryGetValue(kv.Key, out var c);   // default (0,0) when unknown
                    rules.Add(new Dictionary<string, object?>
                    {
                        ["name"] = kv.Key,
                        ["problem"] = kv.Value,
                        ["degenPerSec"] = c.DegenPerSec,
                        ["fatalThreshold"] = c.FatalThreshold,
                        ["gainFactor"] = GainOf(c, k, kv.Key),
                        ["drawFactor"] = FactorOf(c.Individuality, k.RuleIndividualityFactors, kv.Key),
                        ["factorsNotRead"] = FactorsNotRead(c, k, kv.Key),
                        ["lastTakenUt"] = LastTakenUt(c, k, kv.Key, asOfUt ?? ut, lastTaken),
                    });
                }
                double? deathClockSec = null;
                if (deathClockSecByKerbal != null
                    && deathClockSecByKerbal.TryGetValue(k.Name, out var derived))
                {
                    deathClockSec = derived;
                }
                list.Add(new Dictionary<string, object?>
                {
                    ["name"] = k.Name,
                    ["trait"] = k.Trait,
                    ["experienceLevel"] = k.ExperienceLevel,
                    ["rules"] = rules,
                    // The soonest FATAL rule, computed mod-side by
                    // KerbalismDeathClock because stage one needs resource
                    // amounts and no per-craft channel carries those. Null means
                    // not derivable, and stays null: see that type's doc comment
                    // for why a sentinel would be worse than nothing.
                    //
                    // Published as the INSTANT it lands on rather than the
                    // seconds remaining: the remaining figure is only true
                    // measured from asOfUt, which for a background craft is N
                    // ticks behind the read time, and a "s" duration says
                    // nothing about what it was measured from. Anchoring it here
                    // makes it a Value<"ut">, which <Countdown> refuses, so a
                    // consumer cannot skip subtracting the view time. Null when
                    // either half is unknown, since an instant needs both.
                    ["deathClockUt"] = deathClockSec.HasValue && asOfUt.HasValue
                        ? asOfUt.Value + deathClockSec.Value
                        : (double?)null,
                    ["rulesAsOfKerbalismUt"] = asOfUt,
                });
            }
            return list;
        }

        public static Dictionary<string, object?> BuildFeatures(IReadOnlyDictionary<string, bool> f)
        {
            bool G(string k) => f.TryGetValue(k, out var v) && v;
            return new Dictionary<string, object?>
            {
                ["reliability"] = G("Reliability"),
                ["radiation"] = G("Radiation"),
                ["spaceWeather"] = G("SpaceWeather"),
                ["shielding"] = G("Shielding"),
                ["livingSpace"] = G("LivingSpace"),
                ["comfort"] = G("Comfort"),
                ["poisoning"] = G("Poisoning"),
                ["pressure"] = G("Pressure"),
                ["habitat"] = G("Habitat"),
                ["supplies"] = G("Supplies"),
                ["science"] = G("Science"),
                ["automation"] = G("Automation"),
                ["deploy"] = G("Deploy"),
            };
        }
    }

    /// <summary>
    /// Plain scalar snapshot of one vessel's Kerbalism state (KSP-free).
    ///
    /// <para>Every scalar is nullable, and null means Kerbalism's API did not
    /// answer for that reading rather than that the reading is zero. The
    /// distinction is the whole point on this struct: these are claims about
    /// whether a crew can breathe, and each of the payload fields they map to is
    /// already declared nullable. Kerbalism's API is reached per method name, so
    /// one reading going unreadable while its neighbours answer is the ordinary
    /// case (a version that moved or dropped that one method), not an
    /// install-wide failure. A substituted zero then said "no radiation", "no
    /// CO2 build-up" or "cabin at vacuum" with everything beside it live.</para>
    /// </summary>
    public struct KerbalismSnapshot
    {
        public double? Radiation, HabitatRadiation, ShieldingAmount, ShieldingCapacity;
        public bool? Magnetosphere, InnerBelt, OuterBelt, StormIncoming, StormInProgress, Blackout, InSunlight;
        public double? Pressure, Poisoning, Shielding, LivingSpace, Comfort, Volume, Surface;
        /// <summary>Null when Kerbalism does not model EVA atmosphere for this craft, never false standing in for it.</summary>
        public bool? EvaSafe;
        /// <summary>
        /// Signed net rate per resource (units/s), keyed by KSP resource name.
        /// Replaced the Food/Water/Oxygen/ElectricCharge triples: those were four
        /// of the twelve the default profile runs on, and were spelled out in
        /// three separate files. The names here come from
        /// <see cref="KerbalismCapture.ResourceNames"/> reading the loaded
        /// profile, never from a list in gonogo.
        ///
        /// <para>A resource Kerbalism reports no rate for is omitted, never
        /// carried at zero: <c>KerbalismLifeSupport.Rates</c> declares a present
        /// zero to be a measured balance, and <see cref="KerbalismDeathClock"/>
        /// reads one as "this rule is not closing in on anyone" and skips the
        /// rule.</para>
        /// </summary>
        public Dictionary<string, double> Rates;

        /// <summary>
        /// Kerbalism's per-broker rates, keyed by resource name, for the names in
        /// <see cref="KerbalismCapture.BrokerResources"/>. A resource whose list
        /// could not be read is omitted, so the client falls back to its own
        /// arithmetic for it. Null on a snapshot built without a broker reader.
        /// </summary>
        public Dictionary<string, List<BrokerRateRaw>>? BrokerRates;
    }
}
