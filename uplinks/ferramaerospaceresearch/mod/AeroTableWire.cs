using System.Collections.Generic;
using System.Linq;

namespace GonogoFerramAerospaceResearchUplink
{
    /// <summary>What a tick of the table build hands the courier thread.</summary>
    internal sealed class AeroTablesCaptured
    {
        public double Ut;

        /// <summary>The payload, or null for the withdrawal when the editor or flight was left.</summary>
        public Dictionary<string, object?>? Payload;

        public double BuildSeconds;
    }

    /// <summary>A finished configuration, ready for the wire.</summary>
    internal sealed class BuiltTable
    {
        public BuiltTable(IReadOnlyList<string> partIds, double[] referencePoint, double[] nose, double[] right, double[] up,
            AeroTableData data, double holdOutError)
        {
            PartIds = partIds;
            ReferencePoint = referencePoint;
            Nose = nose;
            Right = right;
            Up = up;
            Data = data;
            HoldOutError = holdOutError;
        }

        public IReadOnlyList<string> PartIds { get; }
        public double[] ReferencePoint { get; }
        public double[] Nose { get; }
        public double[] Right { get; }
        public double[] Up { get; }
        public AeroTableData Data { get; }
        public double HoldOutError { get; }
    }

    /// <summary>One RealChuteFAR parachute as read from the craft, in atmospheres, metres and square metres.</summary>
    internal sealed class BuiltParachute
    {
        public BuiltParachute(string partId, double minPressureAtm, double deployAltitude, double preDeployedArea, double deployedArea)
        {
            PartId = partId;
            MinPressureAtm = minPressureAtm;
            DeployAltitude = deployAltitude;
            PreDeployedArea = preDeployedArea;
            DeployedArea = deployedArea;
        }

        public string PartId { get; }
        public double MinPressureAtm { get; }
        public double DeployAltitude { get; }
        public double PreDeployedArea { get; }
        public double DeployedArea { get; }
    }

    /// <summary>Builds the <c>aero.editorTables</c> and <c>aero.flightTables</c> payloads as the plain dictionary tree the wire writer walks.</summary>
    internal static class AeroTableWire
    {
        /// <summary>Kilopascals in one standard atmosphere, as FAR converts its pressures with.</summary>
        internal const double KilopascalsPerAtmosphere = 101.325;

        public static Dictionary<string, object?> Build(string craftKey, string farVersion, double adiabaticIndex,
            IReadOnlyList<BuiltTable> tables, IReadOnlyList<BuiltParachute> parachutes)
        {
            return new Dictionary<string, object?>
            {
                ["craftKey"] = craftKey,
                ["farVersion"] = farVersion,
                ["adiabaticIndex"] = adiabaticIndex,
                ["tables"] = tables.Select(Table).ToList(),
                ["parachutes"] = parachutes.Select(Chute).ToList(),
            };
        }

        private static Dictionary<string, object?> Chute(BuiltParachute c) => new Dictionary<string, object?>
        {
            ["partId"] = c.PartId,
            ["minPressure"] = c.MinPressureAtm * KilopascalsPerAtmosphere,
            ["deployAltitude"] = c.DeployAltitude,
            ["preDeployedArea"] = c.PreDeployedArea,
            ["deployedArea"] = c.DeployedArea,
        };

        private static Dictionary<string, object?> Vec(double[] v) => new Dictionary<string, object?>
        {
            ["x"] = v[0],
            ["y"] = v[1],
            ["z"] = v[2],
        };

        private static Dictionary<string, object?> Table(BuiltTable t) => new Dictionary<string, object?>
        {
            ["partIds"] = t.PartIds.ToList(),
            ["referencePoint"] = Vec(t.ReferencePoint),
            ["noseAxis"] = Vec(t.Nose),
            ["rightAxis"] = Vec(t.Right),
            ["upAxis"] = Vec(t.Up),
            ["machAxis"] = t.Data.Grid.Mach.ToList(),
            ["angleOfAttackAxis"] = t.Data.Grid.Alpha.ToList(),
            ["sideslipAxis"] = t.Data.Grid.Beta.ToList(),
            ["commandAxis"] = t.Data.Grid.Command.ToList(),
            ["densityAxis"] = t.Data.Grid.Density.ToList(),
            ["base"] = AeroTablePacking.Pack(t.Data.Base),
            ["pitch"] = AeroTablePacking.Pack(t.Data.Pitch),
            ["densityIncrement"] = AeroTablePacking.Pack(t.Data.DensityIncrement),
            ["holdOutError"] = t.HoldOutError,
        };
    }
}
