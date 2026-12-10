// RP-1's part-config check, walked over a loaded craft. No compile-time reference
// to RP0.dll or to KSP, the same arm's-length reflection as Rp1ScReflection, whose
// header carries the provenance rules this file follows.
//
// WHAT THIS IS A COPY OF. VesselBuildValidator.GetConfigErrorsDict, the step
// RP-1's integrate button runs as ProcessPartConfigs, which asks two things of
// every module. The first is copied; the second is RP-1's own code, invoked.
//
// THE MODULE'S OWN CHECK, COPIED. KSP has no notion of a part
// configuration being invalid; the convention is the part MODULE's, a public
//
//     bool Validate(out string error, out bool canBeResolved,
//                   out float costToResolve, out string techToResolve)
//
// which RealFuels' engine configs and a handful of other mods implement, and
// which RP-1 finds by exact signature on every module of every part. A module
// with no such method has nothing to say and is skipped.
//
// KERBALISM'S EXPERIMENT ENTRY COSTS, INVOKED. From RP-1 4.9 a Kerbalism
// Configure module also answers for every selected setup whose experiments carry
// an unpaid entry cost, through the private static
// VesselBuildValidator.GetConfigureEntryCostErrors(Configure). Its errors carry
// their own purchase as a Func<bool>, so the same free-resolve rule below runs
// RP-1's own purchase. An RP-1 without that method asks nothing of the kind,
// and nor does this.
//
// THE ONE THING RP-1 DOES WITHOUT ASKING. An error that can be resolved for at
// most 1.1 funds is resolved on the spot, by the module's own
// ResolveValidationError with RP0.Harmony.RFECMPatcher.techNode set to the
// error's tech, and only an error that survives that reaches RP-1's popup. It is
// reproduced here because refusing it would refuse a craft RP-1's own button
// integrates, and techNode is set because it is what routes the purchase through
// RP-1's patched path (unlock credit and currency modifiers) instead of
// RealFuels' raw one. When techNode cannot be written the resolve is not
// attempted, so the error stands and the craft is refused rather than bought on
// the wrong terms.
//
// WHAT IS NOT REPRODUCED. RP-1's popup offers to pay for anything dearer, and a
// command that answered it would spend an operator's funds on a question nobody
// asked it. Those errors are reported with their base cost instead.
//
// THE EDITOR'S START-UP, PUT BACK FIRST. RP-1's button is pressed in the editor,
// on parts whose modules have run their editor start-up. A craft loaded off
// screen at the Space Center has run Awake and Load and nothing else, and four
// modules' checks read state only that start-up sets. Three would refuse a craft
// the button integrates, and the fourth would let through one it holds for
// payment:
//
//   RealFuels ModuleFuelTanks        OnAwake copies typesAvailable from the part
//                                    prefab's module in the editor and in flight
//                                    only. Without it every tank reports its own
//                                    type "not available"
//   ProceduralParts ProceduralPart   OnStart, in the editor only, raises a
//                                    density the craft did not carry (-1) to the
//                                    part's minimum
//   ProceduralFairings
//   ProceduralFairingSide            the same, for a density of exactly -1
//   Kerbalism Configure              OnStart parses its setups out of `data`
//                                    and its selection out of `cfg`. Without
//                                    them it has no selected setup, so neither
//                                    its own check nor RP-1's entry costs see
//                                    anything
//
// Each is restored the way that module's own code would, before its check is
// asked. A restore that cannot be made changes nothing, so the module's own
// refusal is reported as it stands.
//
// WHAT IS READ:
//
//   ShipConstruct.Parts / Part.Modules / Part.partInfo / AvailablePart.title
//                                    KSP's own, the same walk the tooling and
//                                    career-cost readings make over the editor's
//                                    ship
//   AvailablePart.partPrefab         KSP's own, the module twin RealFuels'
//                                    FetchModuleFromPrefab copies from
//   ModuleFuelTanks.typesAvailable   on the loaded module and its prefab twin
//   ProceduralPart / ProceduralFairingSide .density / .minDensity
//   Configure.data / .cfg / .setups / .selected
//
// WHAT IS INVOKED OR WRITTEN, each a thing RP-1 or the module's own editor
// start-up does:
//
//   <module>.Validate(out, out, out, out)
//   <module>.ResolveValidationError()
//   VesselBuildValidator.GetConfigureEntryCostErrors(Configure), and the
//                                    Resolve each of its errors carries
//   Kerbalism's ReadArchive and ConfigureSetup(ReadArchive), as OnStart
//                                    uses them
//   RFECMPatcher.techNode            internal static, set before the resolve and
//                                    cleared after it, as RP-1's PurchaseConfig
//                                    does
//   ModuleFuelTanks.typesAvailable   the prefab twin's types the loaded module
//                                    lacks, added
//   ProceduralPart / ProceduralFairingSide .density
//                                    the editor's default, only where the craft
//                                    left it unset
//   Configure.setups / .selected     what OnStart parses, only where it has not
//                                    run
//
// PROVENANCE. Read out of an ilspycmd disassembly of the INSTALLED RP-1 RP0.dll,
// and of the installed RealFuels, ProceduralParts and ProceduralFairings for the
// start-up each restore reproduces.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Reflection;

namespace GonogoRp1Uplink
{
    /// <summary>
    /// What a loaded craft's own part modules say is wrong with their
    /// configuration, after RP-1's free resolutions have been made.
    /// </summary>
    public static class Rp1PartConfigs
    {
        private const string PatcherTypeName = "RP0.Harmony.RFECMPatcher";

        private const string FuelTanksTypeName = "RealFuels.Tanks.ModuleFuelTanks";

        private const string ProceduralPartTypeName = "ProceduralParts.ProceduralPart";

        private const string FairingSideTypeName = "Keramzit.ProceduralFairingSide";

        private const string ConfigureTypeName = "KERBALISM.Configure";

        private const string ReadArchiveTypeName = "KERBALISM.ReadArchive";

        private const string ConfigureSetupTypeName = "KERBALISM.ConfigureSetup";

        private const string ValidatorTypeName = "RP0.VesselBuildValidator";

        private const string EntryCostErrorsMethod = "GetConfigureEntryCostErrors";

        /// <summary>
        /// The cost at or below which RP-1 resolves an error without asking,
        /// compared the way RP-1 compares it: the float widened to a double.
        /// </summary>
        private const double FreeResolveCeiling = 1.1;

        private static readonly Type[] ValidateSignature =
        {
            typeof(string).MakeByRefType(),
            typeof(bool).MakeByRefType(),
            typeof(float).MakeByRefType(),
            typeof(string).MakeByRefType(),
        };

        /// <summary>
        /// One line per error, each naming its part, or null when no module
        /// complained. A ship whose parts cannot be read is null too, as it is to
        /// RP-1: there is nothing to have walked.
        ///
        /// <para>Must run on the game's main thread with the craft's parts still
        /// alive, because it calls into the modules and may unlock a config.</para>
        /// </summary>
        public static string[]? Errors(object? ship)
        {
            var errors = new List<string>();
            foreach (var part in Rp1Types.Enumerate(Rp1Types.Member(ship, "Parts")))
            {
                var modules = new List<object>(Rp1Types.Enumerate(Rp1Types.Member(part, "Modules")));
                List<object>? prefabModules = null;
                for (var index = 0; index < modules.Count; index++)
                {
                    var module = modules[index];
                    RestoreEditorStartUp(module, () => PrefabTwin(part, module, index, ref prefabModules));
                    var complaint = Complaint(module);
                    if (complaint != null
                        && !(complaint.CanBeResolved
                            && complaint.CostToResolve <= FreeResolveCeiling
                            && Resolve(module, complaint.TechToResolve)))
                    {
                        errors.Add(PartTitle(part) + ": " + complaint.Describe());
                    }
                    foreach (var entryCost in EntryCostComplaints(module))
                    {
                        if (entryCost.CanBeResolved
                            && entryCost.CostToResolve <= FreeResolveCeiling
                            && entryCost.Purchase())
                        {
                            continue;
                        }
                        errors.Add(PartTitle(part) + ": " + entryCost.Describe());
                    }
                }
            }
            return errors.Count == 0 ? null : errors.ToArray();
        }

        /// <summary>
        /// Puts back what the module's own editor start-up sets and its check
        /// reads, for the three modules that need it; every other module is left
        /// alone. Only ever adds what the editor would hold, so a restore that
        /// fails part way leaves the check no more lenient than it was.
        /// </summary>
        private static void RestoreEditorStartUp(object module, Func<object?> prefabTwin)
        {
            try
            {
                if (IsA(module, FuelTanksTypeName))
                {
                    AddPrefabTankTypes(module, prefabTwin());
                }
                else if (IsA(module, ProceduralPartTypeName))
                {
                    // ProceduralPart.SetPFFields: density < 0 becomes Max(minDensity, 0).
                    var density = Rp1Types.ReadDouble(module, "density");
                    var minimum = Rp1Types.ReadDouble(module, "minDensity");
                    if (density < 0 && minimum != null)
                    {
                        Rp1Types.WriteDouble(module, "density", Math.Max(minimum.Value, 0));
                    }
                }
                else if (IsA(module, ConfigureTypeName))
                {
                    RestoreConfigureSelection(module);
                }
                else if (IsA(module, FairingSideTypeName))
                {
                    // ProceduralFairingSide.OnStart: density == -1 becomes minDensity.
                    var density = Rp1Types.ReadDouble(module, "density");
                    var minimum = Rp1Types.ReadDouble(module, "minDensity");
                    if (density == -1.0 && minimum != null)
                    {
                        Rp1Types.WriteDouble(module, "density", minimum.Value);
                    }
                }
            }
            catch (Exception)
            {
                // Nothing restored means the module's own verdict stands.
            }
        }

        /// <summary>
        /// Kerbalism Configure's OnStart parse, for a module it has not run on:
        /// the setups out of <c>data</c> and the selected names out of
        /// <c>cfg</c>, each through Kerbalism's own archive reader. A module that
        /// already holds its setups is left alone, and nothing is written unless
        /// both lists were read whole.
        /// </summary>
        private static void RestoreConfigureSelection(object module)
        {
            if (Rp1Types.Member(module, "setups") != null)
            {
                return;
            }
            var archiveType = Rp1Types.Find(ReadArchiveTypeName);
            var setupType = Rp1Types.Find(ConfigureSetupTypeName);
            if (archiveType == null || setupType == null)
            {
                return;
            }

            var setups = (IList)Activator.CreateInstance(typeof(List<>).MakeGenericType(setupType))!;
            var archive = Activator.CreateInstance(archiveType, Rp1Types.ReadString(module, "data") ?? string.Empty);
            var count = ArchiveInt(archive);
            for (var i = 0; i < count; i++)
            {
                setups.Add(Activator.CreateInstance(setupType, archive));
            }

            var selected = new List<string>();
            var cfg = Rp1Types.ReadString(module, "cfg");
            if (!string.IsNullOrEmpty(cfg))
            {
                archive = Activator.CreateInstance(archiveType, cfg);
                count = ArchiveInt(archive);
                for (var i = 0; i < count; i++)
                {
                    selected.Add(ArchiveString(archive));
                }
            }

            if (Rp1Types.WriteMember(module, "setups", setups))
            {
                Rp1Types.WriteMember(module, "selected", selected);
            }
        }

        /// <summary>ReadArchive.Load(out int), which OnStart reads every count with.</summary>
        private static int ArchiveInt(object? archive)
        {
            var arguments = new object?[] { 0 };
            ArchiveLoad(archive, typeof(int)).Invoke(archive, arguments);
            return (int)arguments[0]!;
        }

        /// <summary>ReadArchive.Load(out string), which OnStart reads every selected name with.</summary>
        private static string ArchiveString(object? archive)
        {
            var arguments = new object?[] { null };
            ArchiveLoad(archive, typeof(string)).Invoke(archive, arguments);
            return (string)arguments[0]!;
        }

        private static MethodInfo ArchiveLoad(object? archive, Type value) =>
            archive!.GetType().GetMethod("Load", BindingFlags.Instance | BindingFlags.Public, null, new[] { value.MakeByRefType() }, null)
            ?? throw new MissingMethodException(ReadArchiveTypeName, "Load");

        /// <summary>
        /// RP-1's own entry-cost errors for a Kerbalism Configure module, or none
        /// for any other module or an RP-1 that does not ask. A call that throws
        /// is one complaint, as a throwing <c>Validate</c> is, because an
        /// unanswered cost is not a paid one.
        /// </summary>
        private static List<EntryCostComplaint> EntryCostComplaints(object module)
        {
            var found = new List<EntryCostComplaint>();
            if (!IsA(module, ConfigureTypeName))
            {
                return found;
            }
            var validator = Rp1Types.Find(ValidatorTypeName);
            var method = validator == null ? null : Rp1Types.NonPublicStaticMethod(validator, EntryCostErrorsMethod, 1);
            if (method == null)
            {
                return found;
            }
            try
            {
                foreach (var error in Rp1Types.Enumerate(method.Invoke(null, new[] { module })))
                {
                    found.Add(new EntryCostComplaint(
                        Rp1Types.ReadString(error, "Error"),
                        Rp1Types.ReadBool(error, "CanBeResolved") == true,
                        Rp1Types.ReadDouble(error, "CostToResolve") ?? 0.0,
                        Rp1Types.Member(error, "Resolve") as Func<bool>));
                }
            }
            catch (Exception ex)
            {
                found.Add(new EntryCostComplaint(
                    "its experiment entry costs could not be read (" + Rp1Types.ExceptionReason(ex) + ")", false, 0.0, null));
            }
            return found;
        }

        /// <summary>
        /// The prefab's tank types the loaded module lacks, added to it. The
        /// editor's list is the prefab's copied in OnAwake plus whatever part
        /// upgrades add after, so the union is what the editor holds.
        /// </summary>
        private static void AddPrefabTankTypes(object module, object? prefabTwin)
        {
            if (!(Rp1Types.Member(module, "typesAvailable") is IList available))
            {
                return;
            }
            foreach (var type in Rp1Types.Enumerate(Rp1Types.Member(prefabTwin, "typesAvailable")))
            {
                if (!available.Contains(type))
                {
                    available.Add(type);
                }
            }
        }

        /// <summary>
        /// The module's counterpart on the part prefab, found as RealFuels'
        /// FetchModuleFromPrefab finds it: the module at the same index when it is
        /// of the same type, otherwise the first of that type. Null when the
        /// prefab cannot be reached. The prefab's modules are read once per part.
        /// </summary>
        private static object? PrefabTwin(object part, object module, int index, ref List<object>? prefabModules)
        {
            if (prefabModules == null)
            {
                var prefab = Rp1Types.Member(Rp1Types.Member(part, "partInfo"), "partPrefab");
                prefabModules = new List<object>(Rp1Types.Enumerate(Rp1Types.Member(prefab, "Modules")));
            }
            var type = module.GetType();
            if (index < prefabModules.Count && type.IsInstanceOfType(prefabModules[index]))
            {
                return prefabModules[index];
            }
            return prefabModules.Find(type.IsInstanceOfType);
        }

        /// <summary>Whether the module's type, or one it derives from, has this full name.</summary>
        private static bool IsA(object module, string fullName)
        {
            for (var type = module.GetType(); type != null; type = type.BaseType)
            {
                if (type.FullName == fullName)
                {
                    return true;
                }
            }
            return false;
        }

        /// <summary>
        /// One module's complaint, or null when it has none or declares no
        /// <c>Validate</c>. A check that throws is a complaint, because RP-1
        /// counts it as one: a module that cannot vouch for its configuration is
        /// not integrated.
        /// </summary>
        private static ConfigComplaint? Complaint(object module)
        {
            MethodInfo? validate;
            try
            {
                validate = module.GetType().GetMethod("Validate", BindingFlags.Instance | BindingFlags.Public, null, ValidateSignature, null);
            }
            catch (Exception)
            {
                return null;
            }
            if (validate == null)
            {
                return null;
            }

            var arguments = new object?[4];
            try
            {
                if (validate.Invoke(module, arguments) is bool ok && ok)
                {
                    return null;
                }
            }
            catch (Exception ex)
            {
                return new ConfigComplaint("its configuration check failed (" + Rp1Types.ExceptionReason(ex) + ")", false, 0f, null);
            }

            return new ConfigComplaint(
                arguments[0] as string,
                arguments[1] is bool resolvable && resolvable,
                arguments[2] is float cost ? cost : 0f,
                arguments[3] as string);
        }

        /// <summary>
        /// RP-1's PurchaseConfig: the module's own resolve, with the patcher
        /// pointed at the error's tech for exactly the length of the call. False
        /// on anything that did not report success, which leaves the error
        /// standing.
        /// </summary>
        private static bool Resolve(object module, string? tech)
        {
            var patcher = Rp1Types.Find(PatcherTypeName);
            if (patcher == null || !Rp1Types.WriteStatic(patcher, "techNode", tech))
            {
                return false;
            }
            try
            {
                var resolve = module.GetType().GetMethod("ResolveValidationError", BindingFlags.Instance | BindingFlags.Public);
                return resolve != null && resolve.Invoke(module, new object[0]) is bool ok && ok;
            }
            catch (Exception)
            {
                return false;
            }
            finally
            {
                Rp1Types.WriteStatic(patcher, "techNode", null);
            }
        }

        /// <summary>The part's display title, as RP-1's popup names it.</summary>
        private static string PartTitle(object part)
        {
            var title = Rp1Types.ReadString(Rp1Types.Member(part, "partInfo"), "title");
            return string.IsNullOrEmpty(title) ? "a part" : title!;
        }

        private sealed class EntryCostComplaint
        {
            private readonly Func<bool>? _resolve;

            public EntryCostComplaint(string? error, bool canBeResolved, double costToResolve, Func<bool>? resolve)
            {
                Error = error;
                CanBeResolved = canBeResolved;
                CostToResolve = costToResolve;
                _resolve = resolve;
            }

            public string? Error { get; }

            public bool CanBeResolved { get; }

            public double CostToResolve { get; }

            /// <summary>RP-1's own purchase for this error. False when it has none, refused or threw.</summary>
            public bool Purchase()
            {
                try
                {
                    return _resolve != null && _resolve();
                }
                catch (Exception)
                {
                    return false;
                }
            }

            /// <summary>RP-1's own words, with the base cost when it can be bought.</summary>
            public string Describe()
            {
                var said = string.IsNullOrEmpty(Error) ? "has an unpaid experiment entry cost" : Error!;
                return CanBeResolved
                    ? said + " (unlockable, base cost " + CostToResolve.ToString("N0", CultureInfo.InvariantCulture) + " funds)"
                    : said;
            }
        }

        private sealed class ConfigComplaint
        {
            public ConfigComplaint(string? error, bool canBeResolved, float costToResolve, string? techToResolve)
            {
                Error = error;
                CanBeResolved = canBeResolved;
                CostToResolve = costToResolve;
                TechToResolve = techToResolve;
            }

            public string? Error { get; }

            public bool CanBeResolved { get; }

            public float CostToResolve { get; }

            public string? TechToResolve { get; }

            /// <summary>
            /// The module's own words, and for one that can be bought, what it
            /// costs before unlock credit, because that is the whole of what an
            /// operator needs to decide whether to go and buy it.
            /// </summary>
            public string Describe()
            {
                var said = string.IsNullOrEmpty(Error) ? "reports an invalid configuration" : Error!;
                return CanBeResolved
                    ? said + " (unlockable, base cost " + CostToResolve.ToString("N0", CultureInfo.InvariantCulture) + " funds)"
                    : said;
            }
        }
    }
}
