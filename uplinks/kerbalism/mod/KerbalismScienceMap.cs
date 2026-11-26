using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.KerbalismUplink
{
    /// <summary>
    /// Pure mappers from the reflected <see cref="ScienceRaw"/> to the elected
    /// <c>science.*</c> payload shapes, plus this Uplink's own namespace of each
    /// one's provider extension bag. KSP-free (Sitrep.Contract only) so it is
    /// headless-testable, the same split as
    /// <see cref="KerbalismReliabilityMap"/>/<see cref="KerbalismReflection"/>.
    ///
    /// <para><b>The placement rule this file implements, once, so it is not
    /// re-argued per field.</b> A field goes in the shared core payload only if
    /// every science model can fill it and it means the same thing in each. It goes
    /// in <c>extensions["kerbalism"]</c> if it is Kerbalism's own concept, or
    /// Kerbalism's richer version of something core carries lossily. And a core
    /// field whose unit or model does not match Kerbalism's is left null rather than
    /// filled with a number that would be read wrong: a field's unit is
    /// compile-time-baked in core and cannot vary by elected provider, so the only
    /// honest options were absence or a lie.</para>
    ///
    /// <para>Concretely, three core fields Kerbalism deliberately leaves null:
    /// <c>ExperimentEntry.DataAmount</c> (mits, Kerbalism has megabytes),
    /// <c>ExperimentEntry.BaseTransmitValue</c>/<c>TransmitBonus</c> (Kerbalism's
    /// stock-interop bridge hardcodes 1.0/0.0, which is a placeholder rather than
    /// data; the real per-megabyte value rides the bag), and
    /// <c>LabEntry.ScienceRate</c> (Kerbalism's lab makes files, not science). Each
    /// is paired with the real figure in the bag, and the entry's
    /// <c>valueModel</c> tag is what tells a reader the nulls are structural
    /// rather than "nothing yet".</para>
    ///
    /// <para>Each mapper returns the contract's typed entries, and the provider's
    /// own fields go in the entry's <c>Extensions</c> bag under
    /// <see cref="ProviderId"/>. Keys inside the bag are camelCase, matching the
    /// client's registered extension shapes.</para>
    /// </summary>
    public static class KerbalismScienceMap
    {
        /// <summary>
        /// The provider id this backend registers with the Kernel, and therefore the
        /// key its extension namespaces live under. Matches
        /// <c>KerbalismScienceBackend.ProviderId</c>; the client's
        /// <c>registerProviderExtensionShape</c> calls name the same string.
        /// </summary>
        public const string ProviderId = "kerbalism";

        /// <summary>
        /// The <c>valueModel</c> tag every value-bearing entry this map produces
        /// carries: Kerbalism's science value is a flat rate per megabyte with no
        /// diminishing-returns curve, so a consumer must not compare these numbers
        /// with a stock backend's. See <see cref="ScienceValueModels"/>.
        /// </summary>
        public const string ValueModel = "kerbalism-linear";

        /// <summary>
        /// <c>science.experiments</c>: one entry per stored file/sample, the same
        /// "one row per stored result" contract stock's channel has. Returns null
        /// (never an empty list) when Kerbalism is not modelling science, so the
        /// channel stays unborn and silent rather than publishing an empty array
        /// (see <c>Sitrep.Contract.IScienceBackend</c> on why that matters).
        /// </summary>
        public static List<ExperimentEntry>? Experiments(ScienceRaw raw)
        {
            if (!raw.Modeled) return null;
            var list = new List<ExperimentEntry>();
            foreach (var s in raw.Stored)
            {
                list.Add(new ExperimentEntry
                {
                    PartName = s.PartName,
                    // Kerbalism stores results on drives, never in the experiment
                    // module, so every row is stock's "container" case. Saying
                    // "experiment" would claim the result is still in the instrument
                    // and collectable from it, which it never is here.
                    Location = "container",
                    ExperimentId = Text(s.ExperimentId),
                    SubjectId = Text(s.SubjectId),
                    Title = Text(s.Title),
                    // NULL on purpose: mits, and Kerbalism has megabytes. Real
                    // figure in the bag as dataSizeMB.
                    DataAmount = null,
                    // The fraction of this subject's science still to come, which is
                    // the closest thing to stock's "value of the next report" ratio
                    // that means anything under a linear model.
                    ScienceValueRatio = s.ScienceMaxValue > 0
                        ? (double?)(s.ScienceRemainingTotal / s.ScienceMaxValue)
                        : null,
                    // NULL on purpose: Kerbalism's stock bridge hardcodes these
                    // (1.0/1.0 for a file, 0.0/0.0 for a sample). Real per-megabyte
                    // value in the bag as sciencePerMB.
                    BaseTransmitValue = null,
                    TransmitBonus = null,
                    // A Kerbalism lab converts samples to files; it never turns a
                    // result into science, so there is no per-result lab value.
                    LabValue = null,
                    Deployed = null,
                    Inoperable = null,
                    Situation = Text(s.Situation),
                    ValueModel = ValueModel,
                    Extensions = new Dictionary<string, object?>
                    {
                        [ProviderId] = new Dictionary<string, object?>
                        {
                            ["dataSizeMB"] = s.SizeMB,
                            ["sciencePerMB"] = s.SciencePerMB,
                            ["kind"] = s.Kind,
                            ["sampleMass"] = s.SampleMass,
                            ["analyze"] = s.Analyze,
                            ["storageCapacityMB"] = s.DriveCapacityMB,
                            ["storageUsedMB"] = s.DriveUsedMB,
                            ["sampleSlotsTotal"] = s.SampleSlotsTotal,
                            ["sampleSlotsUsed"] = s.SampleSlotsUsed,
                            ["transmitRateMBps"] = s.TransmitRate,
                            ["transmitting"] = s.Transmitting,
                            ["sendFlagged"] = s.SendFlagged,
                        },
                    },
                });
            }
            return list;
        }

        /// <summary>
        /// <c>science.instruments</c>: one entry per <c>Experiment</c> module and one
        /// per SCANsat map scanner, regardless of whether either currently holds
        /// data, which is stock's contract for this channel too.
        ///
        /// <para>Every row is <c>continuous</c> and leaves <c>deployed</c> null: a
        /// Kerbalism instrument is switched on and off rather than deployed once.
        /// <c>running</c> is switched on (Running, Forced, Waiting or Issue),
        /// <c>producing</c> is generating now (Running or Forced), and
        /// <c>runIssue</c> is Kerbalism's own issue text. A Running experiment
        /// whose subject is complete reads Waiting: on, and producing nothing.
        /// <c>inoperable</c> is Broken or a depleted sample, and the state and its
        /// reason ride the bag.</para>
        ///
        /// <para>The scanners are here because Kerbalism's SCANsat patch deletes the
        /// part's <c>SCANexperiment</c> module and fits <c>KerbalismScansat</c> in its
        /// place. Whoever owns the module owns reporting it, so this provider does:
        /// left out, a map scanner would be the one instrument on the vessel that
        /// appears in no list at all while quietly filling the drives.</para>
        /// </summary>
        public static List<InstrumentEntry>? Instruments(ScienceRaw raw)
        {
            if (!raw.Modeled) return null;
            var list = new List<InstrumentEntry>();
            var stored = new HashSet<string>(System.StringComparer.Ordinal);
            foreach (var row in raw.Stored) stored.Add(row.ExperimentId);

            foreach (var e in raw.Experiments)
            {
                var depleted = e.TakesSample && e.RemainingSampleMass.HasValue && e.RemainingSampleMass.Value <= 0;
                var broken = Same(e.RunningState, "Broken") || Same(e.ExpStatus, "Broken");
                var running = ExperimentRunning(e);

                list.Add(new InstrumentEntry
                {
                    PartId = Text(e.PartId),
                    PartName = e.PartName,
                    ExperimentId = Text(e.ExperimentId),
                    Title = Text(e.Title),
                    SubjectId = Text(e.SubjectId),
                    Science = e.Science,
                    ScienceCap = e.ScienceCap,
                    Deployed = null,
                    Continuous = true,
                    Running = running,
                    Producing = running == false
                        ? false
                        : e.ExpStatus.Length == 0 ? (bool?)null : Same(e.ExpStatus, "Running") || Same(e.ExpStatus, "Forced"),
                    RunIssue = running == true ? Text(e.Issue) ?? WaitingReason(e) : null,
                    Inoperable = broken || depleted,
                    // NULL, not false: repeat-running falls out of Kerbalism's state
                    // machine rather than being a cfg flag, so there is no fact here
                    // to report. False would say "this cannot be re-run", which is
                    // usually the opposite of the truth.
                    Rerunnable = null,
                    Resettable = null,
                    // Results live on drives, never in the module, so there is never
                    // anything to collect FROM the instrument.
                    DataIsCollectable = false,
                    HoldsData = stored.Contains(e.ExperimentId),
                    Extensions = new Dictionary<string, object?>
                    {
                        [ProviderId] = new Dictionary<string, object?>
                        {
                            ["kind"] = "experiment",
                            ["issue"] = e.Issue,
                            ["runningState"] = e.RunningState,
                            ["expStatus"] = e.ExpStatus,
                            ["dataRateMBps"] = e.DataRate,
                            ["sciencePerMB"] = e.SciencePerMB,
                            ["prodFactor"] = e.ProdFactor,
                            ["remainingSampleMass"] = e.RemainingSampleMass,
                            ["waitingReason"] = WaitingReason(e),
                            ["progressFraction"] = e.ProgressFraction,
                            ["secondsToComplete"] = e.SecondsToComplete,
                        },
                    },
                });
            }

            foreach (var s in raw.Scanners)
            {
                // Scanning with nothing in the way is the scanner's whole "producing"
                // condition: it has no run to start, coverage growth writes the file.
                // Older Kerbalism builds keep no scanning flag, and a false there
                // would report every healthy scanner as stopped, so an unknown stays
                // unknown unless the vessel-level cut-out settles it.
                bool? scanning;
                if (s.Scanning.HasValue) scanning = s.Scanning.Value;
                else if (s.PowerDisabled == true) scanning = false;
                else scanning = null;
                var producing = scanning == true ? string.IsNullOrEmpty(s.Issue) : scanning;

                list.Add(new InstrumentEntry
                {
                    PartId = Text(s.PartId),
                    PartName = s.PartName,
                    ExperimentId = Text(s.ExperimentId),
                    // No title: Kerbalism copies the raw experiment id off the deleted
                    // SCANexperiment and never carries SCANsat's friendly name, and
                    // inventing one here would put a second vocabulary on the wire.
                    Title = null,
                    Deployed = null,
                    Continuous = true,
                    Running = scanning,
                    Producing = producing,
                    RunIssue = scanning == true ? Text(s.Issue) : null,
                    // A map scanner is never spent and Kerbalism gives it no broken
                    // state, so there is a fact here and it is false.
                    Inoperable = false,
                    // Scanning resumes by itself whenever coverage can grow again, so
                    // "can this be re-run" is not a question the module answers.
                    Rerunnable = null,
                    Resettable = null,
                    DataIsCollectable = false,
                    HoldsData = stored.Contains(s.ExperimentId),
                    Extensions = new Dictionary<string, object?>
                    {
                        [ProviderId] = new Dictionary<string, object?>
                        {
                            ["kind"] = "scanner",
                            ["issue"] = s.Issue,
                            ["scanning"] = s.Scanning,
                            ["powerDisabled"] = s.PowerDisabled,
                            ["bodyCoveragePercent"] = s.BodyCoveragePercent,
                            ["ecRate"] = s.EcRate,
                        },
                    },
                });
            }
            return list;
        }

        /// <summary>
        /// <c>science.sensors</c>: the one science payload that needs no extension
        /// bag at all. Kerbalism's <c>Sensor</c> and stock's
        /// <c>ModuleEnviroSensor</c> are the same shape (a type key, a formatted
        /// readout, an active flag); only the vocabulary of type values differs, and
        /// a free string already tolerates that.
        /// </summary>
        public static List<SensorEntry>? Sensors(ScienceRaw raw)
        {
            if (!raw.Modeled) return null;
            var list = new List<SensorEntry>();
            foreach (var s in raw.Sensors)
            {
                list.Add(new SensorEntry
                {
                    PartId = Text(s.PartId),
                    PartName = s.PartName,
                    Type = Text(s.Type),
                    Readout = Text(s.Readout),
                    Active = s.Active,
                });
            }
            return list;
        }

        /// <summary>
        /// <c>science.lab</c>. Kerbalism's lab is an intermediate stage, not a
        /// science producer, so the two science-valued core fields
        /// (<c>storedScience</c>, <c>scienceRate</c>) are null and the entry is
        /// tagged so a widget can tell that apart from an idle stock lab. Its
        /// data figures are megabytes, so the mits-typed <c>dataStored</c>/
        /// <c>dataStorage</c> pair is null too, with the rates in the bag.
        /// </summary>
        public static List<LabEntry>? Lab(ScienceRaw raw)
        {
            if (!raw.Modeled) return null;
            var list = new List<LabEntry>();
            foreach (var l in raw.Labs)
            {
                list.Add(new LabEntry
                {
                    PartId = Text(l.PartId),
                    PartName = l.PartName,
                    DataStored = null,
                    DataStorage = null,
                    StoredScience = null,
                    ProcessingData = ProcessingDataOf(l),
                    // Kerbalism's status IS the status text a stock lab would show,
                    // just typed: forwarded to both, so a widget that only reads the
                    // shared field still says something true.
                    StatusText = Text(l.Status),
                    // Kerbalism bakes the researcher's level into the rate rather
                    // than exposing a headcount, so there is no count to report.
                    ScientistCount = null,
                    ScienceRate = null,
                    // Derived from the status word alone, so an unread status
                    // cannot answer it: "operational" is the reassuring half.
                    IsOperational = l.Status.Length == 0
                        ? (bool?)null
                        : !Same(l.Status, "DISABLED"),
                    Running = LabRunning(l),
                    Producing = LabRunning(l) == false ? false : l.Status.Length == 0 ? (bool?)null : Same(l.Status, "RUNNING"),
                    RunIssue = LabRunning(l) == true && l.Status.Length > 0 && !Same(l.Status, "RUNNING")
                        ? LabIssue(l.Status)
                        : null,
                    ValueModel = ValueModel,
                    Extensions = new Dictionary<string, object?>
                    {
                        [ProviderId] = new Dictionary<string, object?>
                        {
                            ["analysisRateMBps"] = l.AnalysisRate,
                            ["effectiveRateMBps"] = l.EffectiveRate,
                            ["ecRate"] = l.EcRate,
                            ["cleaner"] = l.Cleaner,
                            ["researcher"] = l.Researcher,
                            ["status"] = l.Status,
                        },
                    },
                });
            }
            return list;
        }

        /// <summary>
        /// Whether an experiment is switched on, off the derived status when it
        /// was read and the simulated state when it was not. A Broken one is off.
        /// Null when neither could be read.
        /// </summary>
        private static bool? ExperimentRunning(ScienceExperimentRaw e)
        {
            var state = e.ExpStatus.Length > 0 ? e.ExpStatus : e.RunningState;
            if (state.Length == 0) return null;
            return Same(state, "Running") || Same(state, "Forced") || Same(state, "Waiting") || Same(state, "Issue");
        }

        /// <summary>
        /// Whether the lab is switched on: its own flag when that was read,
        /// otherwise the status word, where anything but DISABLED means on.
        /// </summary>
        private static bool? LabRunning(ScienceLabRaw l)
        {
            if (l.Running.HasValue) return l.Running;
            if (l.Status.Length == 0) return null;
            return !Same(l.Status, "DISABLED");
        }

        /// <summary>Kerbalism's lab status word as the sentence it would say, for the states that mean it is on and idle.</summary>
        private static string LabIssue(string status)
        {
            if (Same(status, "NO_EC")) return "no electric charge";
            if (Same(status, "NO_STORAGE")) return "no storage space";
            if (Same(status, "NO_SAMPLE")) return "no sample to analyse";
            if (Same(status, "NO_RESEARCHER")) return "no researcher aboard";
            return status;
        }

        /// <summary>
        /// Whether the lab is working, off its two independent witnesses: the
        /// status word and the module's own running flag.
        ///
        /// <para>Either one saying yes is enough. Null when neither could be
        /// read, because false here is "the lab is idle", and the backlog moving
        /// or not is what an operator opens this channel to find out.</para>
        /// </summary>
        private static bool? ProcessingDataOf(ScienceLabRaw l)
        {
            if (Same(l.Status, "RUNNING") || l.Running == true) return true;
            if (l.Status.Length == 0 && l.Running == null) return null;
            return false;
        }

        /// <summary>
        /// <c>science.experimentBreakdown</c>: one entry per distinct subject, with
        /// data summed across the stored blobs for it, exactly stock's contract.
        /// Kerbalism's per-subject ledger is far richer than the two fields core
        /// carries, so those two are the lossy view and the ledger rides the bag.
        /// </summary>
        public static List<ExperimentBreakdownEntry>? ExperimentBreakdown(ScienceRaw raw)
        {
            if (!raw.Modeled) return null;

            // Insertion-ordered so the output is stable frame to frame: the
            // change-gate compares a list in order, so a reordering one would
            // read as a change on every tick and never be suppressed.
            var order = new List<string>();
            var bySubject = new Dictionary<string, ScienceStoredRaw>();
            foreach (var s in raw.Stored)
            {
                var key = s.SubjectId ?? "";
                if (bySubject.ContainsKey(key)) continue;
                order.Add(key);
                bySubject[key] = s;
            }

            var list = new List<ExperimentBreakdownEntry>();
            foreach (var key in order)
            {
                var s = bySubject[key];
                list.Add(new ExperimentBreakdownEntry
                {
                    SubjectId = Text(key),
                    Biome = Text(s.Biome),
                    Situation = Text(s.Situation),
                    ExpTitle = Text(s.Title),
                    // NULL on purpose: mits. The summed megabyte figure is in the
                    // per-entry bag on science.experiments, where the sizes it sums
                    // also live.
                    DataMits = null,
                    RemainingPotential = s.ScienceRemainingTotal,
                    ValueModel = ValueModel,
                    Extensions = new Dictionary<string, object?>
                    {
                        [ProviderId] = new Dictionary<string, object?>
                        {
                            ["scienceRemainingTotal"] = s.ScienceRemainingTotal,
                            ["percentCollectedTotal"] = s.PercentCollectedTotal,
                            ["scienceCollectedInFlight"] = s.ScienceCollectedInFlight,
                            ["timesCompleted"] = s.TimesCompleted,
                        },
                    },
                });
            }
            return list;
        }

        /// <summary>
        /// Empty string to null, matching <c>SnapshotDict</c>'s rule on the stock
        /// path: an absent string is null on this wire, never "". A widget checking
        /// truthiness would otherwise see a present-but-blank field.
        /// </summary>
        /// <summary>
        /// The experiment's own display title: the first candidate that is not blank,
        /// in the order given, or empty when none is. Never the part's title, which
        /// is the same string for every experiment a part carries.
        /// </summary>
        public static string ExperimentTitle(params string?[] candidates)
        {
            foreach (var candidate in candidates)
            {
                if (!string.IsNullOrWhiteSpace(candidate)) return candidate!;
            }
            return "";
        }

        /// <summary>
        /// Seconds a run needs to finish the current subject: Kerbalism's own
        /// <c>RunningCountdown</c>, (1 - collected) x DataSize / data rate, stretched
        /// by the production factor when that is positive. A subject whose collected
        /// share could not be read has no countdown rather than a full-length one.
        /// </summary>
        public static double? SecondsToComplete(bool subjectKnown, double? percentCollected, double? dataSize, double? dataRate, double? prodFactor)
        {
            if (!dataSize.HasValue || !dataRate.HasValue || dataRate.Value <= 0) return null;
            if (subjectKnown && !percentCollected.HasValue) return null;
            var left = subjectKnown ? System.Math.Max(1.0 - percentCollected!.Value, 0.0) : 1.0;
            var factor = prodFactor.HasValue && prodFactor.Value > 0 ? prodFactor.Value : 1.0;
            var seconds = left * (dataSize.Value / dataRate.Value) / factor;
            return double.IsNaN(seconds) || double.IsInfinity(seconds) ? (double?)null : seconds;
        }

        /// <summary>
        /// Why a switched-on experiment is Waiting, which Kerbalism derives from the
        /// subject alone (no subject, or nothing left to collect) and never writes
        /// into <c>issue</c>. Null for any other state, or when the subject could not
        /// be read.
        /// </summary>
        public static string? WaitingReason(ScienceExperimentRaw e)
        {
            if (!Same(e.ExpStatus, "Waiting")) return null;
            if (e.SubjectKnown == false) return "No science defined for this situation";
            if (e.SubjectKnown == true && e.ScienceRemainingToCollect.HasValue && e.ScienceRemainingToCollect.Value <= 0)
                return "All science here is collected";
            return null;
        }

        private static string? Text(string? value) => string.IsNullOrEmpty(value) ? null : value;

        private static bool Same(string? a, string b) =>
            !string.IsNullOrEmpty(a) && string.Equals(a, b, System.StringComparison.OrdinalIgnoreCase);
    }
}
