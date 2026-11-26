// Reflection-only read of the avionics on the craft in the vehicle editor, the
// same arm's-length pattern as Rp1AvionicsReflection (no compile-time reference
// to RP0.dll or to KSP).
//
// SHAPE. RP0.ModuleAvionics, read off each part's module list:
//
//   public float CurrentMassLimit                     (0 while dead, off or locked by technology)
//   public bool  interplanetary, allowAxial, dead, toggleable, systemEnabled
//   protected virtual float GetEnabledkW(), GetDisabledkW()
//
// A part may carry more than one, and RP-1 adds their masses, so each is read.
//
// THE CREW. A part in the editor holds no kerbals: the crew dialog keeps them in
// ShipConstruction.ShipManifest, keyed by each part's craftID, and puts them in
// the parts only at launch. RP-1 keeps a crewed unit on its enabled draw, and
// KSP's command module controls the craft in flight only with its minimumCrew
// aboard, tourists not counted, so both are read from the manifest.
//
// The draws go through the protected virtuals rather than the `enabledkW` and
// `disabledkW` fields because the procedural avionics part overrides them, and
// a field read would give a part's unset default.
//
// THE RANGE. RP-1 holds a unit not rated interplanetary to the home world below
// twice its space altitude threshold. A part in the editor has no vessel, so the
// range is read from the body list instead, where the home world is the body
// that says so.
using System;
using System.Collections;
using System.Globalization;
using System.Reflection;

namespace GonogoRp1Uplink
{
    /// <summary>Reads the avionics of the craft in the vehicle editor by name.</summary>
    public sealed class Rp1EditorAvionicsReflection
    {
        private const string AvionicsTypeName = "RP0.ModuleAvionics";
        private const string CommandTypeName = "ModuleCommand";
        private const string HighLogicTypeName = "HighLogic";
        private const string EditorLogicTypeName = "EditorLogic";
        private const string FlightGlobalsTypeName = "FlightGlobals";
        private const string ShipConstructionTypeName = "ShipConstruction";

        private readonly Type? _avionics;
        private readonly Type? _command;
        private readonly Type? _highLogic;
        private readonly Type? _editorLogic;
        private readonly Type? _flightGlobals;
        private readonly Type? _shipConstruction;

        public Rp1EditorAvionicsReflection()
        {
            _avionics = Rp1Types.Find(AvionicsTypeName);
            _command = Rp1Types.Find(CommandTypeName);
            _highLogic = Rp1Types.Find(HighLogicTypeName);
            _editorLogic = Rp1Types.Find(EditorLogicTypeName);
            _flightGlobals = Rp1Types.Find(FlightGlobalsTypeName);
            _shipConstruction = Rp1Types.Find(ShipConstructionTypeName);
        }

        /// <summary>Whether RP-1's avionics module is reachable at all. False on a stock install.</summary>
        public bool IsAvailable => _avionics != null;

        /// <summary>
        /// The avionics of the craft in the editor, or <c>null</c> outside the
        /// editor, without RP-1 and before the editor has a craft with parts.
        /// </summary>
        public Rp1EditorAvionicsRaw? Read()
        {
            if (!IsAvailable || _highLogic == null || _editorLogic == null
                || Rp1Types.StaticValue(_highLogic, "LoadedSceneIsEditor") is not true)
            {
                return null;
            }
            var fetch = Rp1Types.StaticValue(_editorLogic, "fetch");
            var parts = Rp1Types.Member(Rp1Types.Member(fetch, "ship"), "parts");
            if (parts == null)
            {
                return null;
            }
            var manifest = _shipConstruction == null ? null : Rp1Types.StaticValue(_shipConstruction, "ShipManifest");
            return ReadParts(parts, manifest);
        }

        /// <summary>
        /// The reading for a list of parts, with the range read off the body
        /// list and the crew off <paramref name="manifest"/>, the editor's crew
        /// assignment, which is null when it could not be read. Separate from
        /// <see cref="Read"/> so a test can hand it a stand-in object graph and
        /// no scene.
        /// </summary>
        internal Rp1EditorAvionicsRaw? ReadParts(object parts, object? manifest)
        {
            var raw = new Rp1EditorAvionicsRaw();
            ReadRange(raw);
            var any = false;
            foreach (var part in Rp1Types.Enumerate(parts))
            {
                any = true;
                var id = IdOf(part);
                if (id == null)
                {
                    continue;
                }
                var crew = CrewOf(manifest, part);
                var hasAvionics = false;
                bool? commands = false;
                foreach (var module in Rp1Types.Enumerate(Rp1Types.Member(part, "Modules")))
                {
                    if (IsOf(module, _avionics))
                    {
                        hasAvionics = true;
                        raw.Units.Add(ReadUnit(id, module, crew.Any));
                    }
                    else if (IsOf(module, _command) && commands != true)
                    {
                        var works = CommandWorks(module, crew.Working);
                        commands = works == true ? true : works == null ? null : commands;
                    }
                }
                if (hasAvionics)
                {
                    continue;
                }
                if (commands == true)
                {
                    raw.CommandPartIds.Add(id);
                }
                else if (commands == null)
                {
                    raw.UnknownCommandPartIds.Add(id);
                }
            }
            return any ? raw : null;
        }

        /// <summary>
        /// Whether a command module controls the craft in flight with
        /// <paramref name="working"/> kerbals aboard: it needs none, or that many
        /// meet its <c>minimumCrew</c>. Null when either could not be read.
        /// </summary>
        private static bool? CommandWorks(object module, int? working)
        {
            var minimum = Rp1Types.ToDouble(Rp1Types.Member(module, "minimumCrew"));
            if (minimum == null)
            {
                return null;
            }
            if (minimum.Value <= 0)
            {
                return true;
            }
            return working.HasValue ? working.Value >= minimum.Value : (bool?)null;
        }

        /// <summary>
        /// The kerbals the editor's crew assignment puts in <paramref name="part"/>:
        /// whether there is any, and how many are not tourists. Both null when
        /// the assignment could not be read.
        /// </summary>
        private static (bool? Any, int? Working) CrewOf(object? manifest, object part)
        {
            if (manifest == null || Rp1Types.Member(part, "craftID") is not uint craftId)
            {
                return (null, null);
            }
            object? seats;
            try
            {
                var partManifest = manifest.GetType().GetMethod("GetPartCrewManifest", new[] { typeof(uint) })?.Invoke(manifest, new object[] { craftId });
                if (partManifest == null)
                {
                    // KSP lists only the parts that have seats.
                    return (false, 0);
                }
                seats = partManifest.GetType().GetMethod("GetPartCrew", Type.EmptyTypes)?.Invoke(partManifest, null);
            }
            catch (Exception)
            {
                return (null, null);
            }
            if (seats is not IEnumerable list)
            {
                return (null, null);
            }
            var count = 0;
            int? working = 0;
            foreach (var kerbal in list)
            {
                if (kerbal == null)
                {
                    continue;
                }
                count++;
                var type = Rp1Types.ReadEnumName(kerbal, "type");
                if (type == null)
                {
                    working = null;
                }
                else if (type != "Tourist" && working.HasValue)
                {
                    working++;
                }
            }
            return (count > 0, working);
        }

        private Rp1EditorAvionicsUnitRaw ReadUnit(string id, object unit, bool? crewed)
        {
            var dead = Rp1Types.ReadBool(unit, "dead");
            var allowAxial = Rp1Types.ReadBool(unit, "allowAxial");
            return new Rp1EditorAvionicsUnitRaw
            {
                PartId = id,
                MassLimitTons = Rp1Types.ReadDouble(unit, "CurrentMassLimit"),
                EnabledKilowatts = CallFloat(unit, "GetEnabledkW"),
                DisabledKilowatts = CallFloat(unit, "GetDisabledkW"),
                Toggleable = CallBool(unit, "GetToggleable") ?? Rp1Types.ReadBool(unit, "toggleable"),
                Interplanetary = Rp1Types.ReadBool(unit, "interplanetary"),
                AllowsAxial = dead.HasValue && allowAxial.HasValue ? !dead.Value && allowAxial.Value : (bool?)null,
                Crewed = crewed,
                SystemEnabled = Rp1Types.ReadBool(unit, "systemEnabled"),
                Dead = dead,
            };
        }

        /// <summary>The home world and twice its space altitude threshold, off the body list.</summary>
        private void ReadRange(Rp1EditorAvionicsRaw raw)
        {
            if (_flightGlobals == null)
            {
                return;
            }
            foreach (var body in Rp1Types.Enumerate(Rp1Types.StaticValue(_flightGlobals, "Bodies")))
            {
                if (Rp1Types.ReadBool(body, "isHomeWorld") != true)
                {
                    continue;
                }
                raw.NearBody = Rp1Types.ReadString(body, "bodyName");
                var threshold = Rp1Types.ReadDouble(Rp1Types.Member(body, "scienceValues"), "spaceAltitudeThreshold");
                raw.NearAltitudeMetres = threshold.HasValue ? threshold.Value * 2.0 : (double?)null;
                return;
            }
        }

        private static string? IdOf(object part)
        {
            var id = Rp1Types.Member(part, "persistentId");
            return id is IFormattable f ? f.ToString(null, CultureInfo.InvariantCulture) : null;
        }

        /// <summary>True when the module is the named type or derives from it, matched by the type's identity.</summary>
        private static bool IsOf(object module, Type? type) => type != null && type.IsInstanceOfType(module);

        /// <summary>A parameterless method by name, public or not, resolved from the most derived type.</summary>
        private static object? Call(object target, string name)
        {
            const BindingFlags flags = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance;
            try
            {
                for (var t = target.GetType(); t != null; t = t.BaseType)
                {
                    var method = t.GetMethod(name, flags | BindingFlags.DeclaredOnly, null, Type.EmptyTypes, null);
                    if (method != null)
                    {
                        return method.Invoke(target, null);
                    }
                }
            }
            catch (Exception)
            {
                return null;
            }
            return null;
        }

        private static double? CallFloat(object target, string name) => Rp1Types.ToDouble(Call(target, name));

        private static bool? CallBool(object target, string name) => Call(target, name) as bool?;
    }
}
