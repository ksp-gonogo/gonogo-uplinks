using System;
using System.Collections;
using System.Collections.Generic;
using System.Reflection;
using Sitrep.Contract;

namespace GonogoFerramAerospaceResearchUplink
{
    /// <summary>
    /// The parachutes FAR puts in place of the game's own, read by reflection.
    /// Each pushes its pull straight onto its part, so FAR's own drag figure for
    /// the craft holds none of it.
    /// </summary>
    internal sealed class FarCanopies
    {
        private const string ModuleName = "RealChuteFAR";
        private const BindingFlags Members = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance;

        /// <summary>FAR works a canopy's pull out as its area times the dynamic pressure, with no coefficient of its own.</summary>
        private const double DragCoefficient = 1.0;

        /// <summary>Every parachute on the craft, empty where it has none, and null where its parts could not be looked through.</summary>
        internal IReadOnlyList<CraftCanopy>? Read(object? vessel)
        {
            try
            {
                if (!(Value(vessel, "parts") is IEnumerable parts))
                {
                    return null;
                }
                var canopies = new List<CraftCanopy>();
                foreach (var part in parts)
                {
                    if (!(Value(part, "Modules") is IEnumerable modules))
                    {
                        return null;
                    }
                    foreach (var module in modules)
                    {
                        if (module != null && module.GetType().Name == ModuleName)
                        {
                            canopies.Add(Canopy(module));
                        }
                    }
                }
                return canopies;
            }
            catch (Exception)
            {
                // A parts list changing underneath the walk leaves the parachutes unknown, not absent.
                return null;
            }
        }

        private static CraftCanopy Canopy(object module) => new CraftCanopy
        {
            Stage = StageOf(Value(module, "DeploymentState")),
            Armed = Value(module, "staged") as bool?,
            DragCoefficient = DragCoefficient,
            PartOpenArea = Number(module, "PreDeployedArea"),
            FullyOpenArea = Number(module, "DeployedArea"),
            AreaNow = Number(module, "currentArea"),
            PartOpenSeconds = Seconds(module, "semiDeploymentSpeed"),
            FullyOpenSeconds = Seconds(module, "deploymentSpeed"),
            SecondsIntoStage = Number(module, "time"),
            FullyOpensBelow = Number(module, "deployAltitude"),
            OpensAtPressure = Number(module, "minAirPressureToOpen"),
        };

        /// <summary>The stage, by the enum's own name: the text FAR keeps beside it is translated.</summary>
        private static CraftCanopyStage? StageOf(object? state)
        {
            switch (state?.ToString())
            {
                case "STOWED":
                    return CraftCanopyStage.Stowed;
                case "PREDEPLOYED":
                    return CraftCanopyStage.PartOpen;
                case "DEPLOYED":
                    return CraftCanopyStage.Open;
                case "CUT":
                    return CraftCanopyStage.Cut;
                default:
                    return null;
            }
        }

        /// <summary>How long a stage takes: FAR keeps the share of it opened each second.</summary>
        private static double? Seconds(object module, string rate) =>
            Number(module, rate) is { } perSecond && perSecond > 0.0 ? 1.0 / perSecond : (double?)null;

        private static double? Number(object module, string name)
        {
            double value;
            switch (Value(module, name))
            {
                case float single:
                    value = single;
                    break;
                case double real:
                    value = real;
                    break;
                default:
                    return null;
            }
            return double.IsNaN(value) || double.IsInfinity(value) || value < 0.0 ? (double?)null : value;
        }

        /// <summary>A field or property by name, null where the object has neither or its getter fails.</summary>
        private static object? Value(object? from, string name)
        {
            if (from == null)
            {
                return null;
            }
            try
            {
                var type = from.GetType();
                var field = type.GetField(name, Members);
                return field != null ? field.GetValue(from) : type.GetProperty(name, Members)?.GetValue(from, null);
            }
            catch (Exception)
            {
                return null;
            }
        }
    }
}
