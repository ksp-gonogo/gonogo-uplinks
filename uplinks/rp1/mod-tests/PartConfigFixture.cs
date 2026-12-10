using System;
using System.Collections.Generic;

namespace GonogoRp1Uplink.Tests
{
    /// <summary>
    /// A part module declaring the configuration convention RP-1's validator
    /// looks for, answering whatever the test sets. The signature is the real
    /// one exactly, because the walk finds it by exact signature and a stand-in
    /// that merely resembled it would prove a lookup nobody makes.
    /// </summary>
    public sealed class ConfiguredModule
    {
        public bool Valid = true;
        public string? Error;
        public bool CanBeResolved;
        public float CostToResolve;
        public string? TechToResolve;

        /// <summary>Made to throw, as a module with a bug in its own check does.</summary>
        public bool ThrowOnValidate;

        /// <summary>What ResolveValidationError answers, and whether it clears the error.</summary>
        public bool ResolveSucceeds = true;

        /// <summary>The patcher's tech at each resolve, so a test can prove it was pointed first.</summary>
        public readonly List<string?> ResolvedWithTech = new List<string?>();

        public bool Validate(out string? error, out bool canBeResolved, out float costToResolve, out string? techToResolve)
        {
            if (ThrowOnValidate)
            {
                throw new InvalidOperationException("config table missing");
            }
            error = Error;
            canBeResolved = CanBeResolved;
            costToResolve = CostToResolve;
            techToResolve = TechToResolve;
            return Valid;
        }

        public bool ResolveValidationError()
        {
            ResolvedWithTech.Add(RP0.Harmony.RFECMPatcher.techNode);
            if (ResolveSucceeds)
            {
                Valid = true;
            }
            return ResolveSucceeds;
        }
    }

    /// <summary>A module with nothing to say about its configuration, which most are.</summary>
    public sealed class PlainModule
    {
    }
}

namespace RealFuels.Tanks
{
    /// <summary>RealFuels' tank definition, reduced to the two names Validate quotes.</summary>
    public sealed class TankDefinition
    {
        public TankDefinition(string name, string title)
        {
            this.name = name;
            Title = title;
        }

#pragma warning disable IDE1006
        public string name;
#pragma warning restore IDE1006

        public string Title;
    }

    /// <summary>
    /// RealFuels' tank module, reduced to what its Validate reads. The instance
    /// list starts empty and is only ever filled from the part prefab's, which is
    /// what RealFuels' own OnAwake does in the editor and in flight and nowhere
    /// else, so a module loaded at the Space Center holds an empty list.
    /// </summary>
    public sealed class ModuleFuelTanks
    {
#pragma warning disable IDE1006
        public string type = "";

        public List<TankDefinition> typesAvailable = new List<TankDefinition>();
#pragma warning restore IDE1006

        /// <summary>RealFuels' global definitions, by name, which Validate resolves the module's type through.</summary>
        public static readonly Dictionary<string, TankDefinition> Definitions = new Dictionary<string, TankDefinition>();

        public bool Validate(out string? error, out bool canBeResolved, out float costToResolve, out string? techToResolve)
        {
            error = null;
            canBeResolved = false;
            costToResolve = 0f;
            techToResolve = null;
            if (!Definitions.TryGetValue(type, out var definition))
            {
                error = "definition " + type + " has no global definition";
            }
            else if (!typesAvailable.Contains(definition))
            {
                error = "definition " + definition.Title + " is not available";
            }
            return error == null;
        }
    }
}

namespace ProceduralParts
{
    /// <summary>
    /// ProceduralParts' part module, reduced to its density check. A craft saved
    /// without a density leaves the field at -1, which only the editor's own
    /// start-up turns into the part's minimum.
    /// </summary>
    public sealed class ProceduralPart
    {
#pragma warning disable IDE1006
        public float density = -1f;

        public float minDensity;
#pragma warning restore IDE1006

        public bool Validate(out string? error, out bool canBeResolved, out float costToResolve, out string? techToResolve)
        {
            error = null;
            canBeResolved = false;
            costToResolve = 0f;
            techToResolve = null;
            if (density + 0.0001 < minDensity)
            {
                error = "density needs to be " + minDensity.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture) + " or higher";
                return false;
            }
            return true;
        }
    }
}

namespace Keramzit
{
    /// <summary>ProceduralFairings' side module, the same density check behind a different default.</summary>
    public sealed class ProceduralFairingSide
    {
#pragma warning disable IDE1006
        public float density = -1f;

        public float minDensity = 0.01f;
#pragma warning restore IDE1006

        public bool Validate(out string? error, out bool canBeResolved, out float costToResolve, out string? techToResolve)
        {
            error = null;
            canBeResolved = false;
            costToResolve = 0f;
            techToResolve = null;
            if (density + 0.0001 < minDensity)
            {
                error = "density needs to be " + minDensity.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture) + " or higher";
                return false;
            }
            return true;
        }
    }
}

namespace RP0.Harmony
{
    /// <summary>
    /// RP-1's RealFuels purchase patch, reduced to the static its PurchaseConfig
    /// points at a tech before resolving. Internal, as RP-1 declares it.
    /// </summary>
    internal static class RFECMPatcher
    {
        internal static string? techNode;
    }
}

namespace KERBALISM
{
    /// <summary>
    /// Kerbalism's archive reader, reduced to the two loads Configure.OnStart
    /// makes. The wire format is this fixture's own: the code under test only
    /// ever hands a string to the constructor and reads it back through Load.
    /// </summary>
    public sealed class ReadArchive
    {
        private readonly Queue<string> _items;

        public ReadArchive(string data)
        {
            _items = new Queue<string>(data.Length == 0 ? new string[0] : data.Split('|'));
        }

        /// <summary>The archive a fixture writes, read back by <see cref="ReadArchive"/>.</summary>
        public static string Write(params string[] items) => string.Join("|", items);

        public void Load(out int integer) => integer = int.Parse(_items.Dequeue(), System.Globalization.CultureInfo.InvariantCulture);

        public void Load(out string text) => text = _items.Dequeue();
    }

    /// <summary>One Kerbalism setup, reduced to what the entry-cost check reads.</summary>
    public sealed class ConfigureSetup
    {
#pragma warning disable IDE1006
        public string name;

        public string title;
#pragma warning restore IDE1006

        public ConfigureSetup(ReadArchive archive)
        {
            archive.Load(out name);
            archive.Load(out title);
        }
    }

    /// <summary>
    /// Kerbalism's Configure module, reduced to its persisted fields and the two
    /// lists OnStart parses out of them. A module loaded off screen has run
    /// Awake and Load only, so <c>setups</c> is null until something parses it.
    /// </summary>
    public sealed class Configure
    {
#pragma warning disable IDE1006
        public string data = string.Empty;

        public string? cfg;

        public List<string>? selected;
#pragma warning restore IDE1006

#pragma warning disable IDE0044, CS0649
        private List<ConfigureSetup>? setups;
#pragma warning restore IDE0044, CS0649

        public List<ConfigureSetup>? Setups() => setups;

        /// <summary>A module as a craft file loads it: the prefab's setups in <c>data</c>, the selection in <c>cfg</c>.</summary>
        public static Configure Loaded(string[] setups, params string[] selected)
        {
            var data = new List<string> { (setups.Length / 2).ToString(System.Globalization.CultureInfo.InvariantCulture) };
            data.AddRange(setups);
            var cfg = new List<string> { selected.Length.ToString(System.Globalization.CultureInfo.InvariantCulture) };
            cfg.AddRange(selected);
            return new Configure { data = ReadArchive.Write(data.ToArray()), cfg = ReadArchive.Write(cfg.ToArray()) };
        }
    }
}

namespace RP0
{
    /// <summary>
    /// RP-1 4.9's validator, reduced to the one private static the walk invokes.
    /// It answers from <see cref="EntryCosts"/>, keyed by setup name, for each
    /// selected setup, and like RP-1's own it sees nothing on a module whose
    /// setups or selection are unset.
    /// </summary>
    public class VesselBuildValidator
    {
        /// <summary>The unpaid entry cost of each setup's experiments, by setup name.</summary>
        public static readonly Dictionary<string, double> EntryCosts = new Dictionary<string, double>();

        /// <summary>The setups whose entry cost RP-1's purchase was asked to pay, in order.</summary>
        public static readonly List<string> Purchased = new List<string>();

        /// <summary>Whether RP-1's purchase reports success.</summary>
        public static bool PurchaseSucceeds = true;

        public static void Reset()
        {
            EntryCosts.Clear();
            Purchased.Clear();
            PurchaseSucceeds = true;
        }

        private class PartConfigValidationError
        {
            public string? Error { get; set; }

            public bool CanBeResolved { get; set; }

            public float CostToResolve { get; set; }

            public Func<bool>? Resolve { get; set; }
        }

        private static IEnumerable<PartConfigValidationError> GetConfigureEntryCostErrors(KERBALISM.Configure configure)
        {
            var setups = configure.Setups();
            if (setups == null || configure.selected == null)
            {
                yield break;
            }
            foreach (var setup in setups)
            {
                if (!configure.selected.Contains(setup.name)
                    || !EntryCosts.TryGetValue(setup.name, out var cost)
                    || cost <= 0.0)
                {
                    continue;
                }
                var name = setup.name;
                yield return new PartConfigValidationError
                {
                    Error = "pay entry cost for " + setup.title,
                    CanBeResolved = true,
                    CostToResolve = (float)cost,
                    Resolve = () =>
                    {
                        Purchased.Add(name);
                        return PurchaseSucceeds;
                    },
                };
            }
        }
    }
}
