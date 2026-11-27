using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.Json;
using Gonogo.RealAntennasUplink;
using Sitrep.Contract;
using Xunit;

namespace Gonogo.RealAntennasUplink.Tests;

/// <summary>
/// The vector file the TypeScript comms model is held to: whole planned pairs, from
/// captured antennas and bodies to the link RealAntennas' computation gives, through
/// this plugin's own <see cref="RaLiveLinkSolve"/>. Run with GONOGO_WRITE_SOLVE_VECTORS
/// set to the file's path to write it again; otherwise this holds the plugin to what
/// the file says.
/// </summary>
public class RaSolveVectorTests
{
    private const string WritePath = "GONOGO_WRITE_SOLVE_VECTORS";
    private const int Cases = 500;

    private static readonly JsonSerializerOptions Json = new JsonSerializerOptions
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.Never,
    };

    public sealed class AntennaDto
    {
        public string Id { get; set; } = "";
        public bool Steerable { get; set; }
        public double? BeamwidthDegrees { get; set; }
        public double? BeamwidthRadians { get; set; }
        public string? Band { get; set; }
        public double? TxPowerDbm { get; set; }
        public double? GainDbi { get; set; }
        public double? FrequencyHz { get; set; }
        public double? SymbolRateHz { get; set; }
        public double? NoiseTemperatureKelvin { get; set; }
        public double? RequiredEbN0Db { get; set; }
        public double? MinSymbolRateHz { get; set; }
        public double? ModulationBits { get; set; }
        public double? TechLevel { get; set; }
        public double? EncoderTechLevel { get; set; }
        public double? CodingRate { get; set; }
        public double? EncoderRequiredEbN0Db { get; set; }
        public string? Aim { get; set; }
        public string? AimNodeId { get; set; }
        public double? AimBodyIndex { get; set; }
        public double? GroundBodyIndex { get; set; }
        public double? AimLatitude { get; set; }
        public double? AimLongitude { get; set; }
        public double? AimAltitude { get; set; }
        public double? AimAzimuth { get; set; }
        public double? AimElevation { get; set; }
        public double? AimForward { get; set; }
    }

    public sealed class NodeDto
    {
        public List<AntennaDto> Antennas { get; set; } = new List<AntennaDto>();
        public double? BodyIndex { get; set; }
    }

    public sealed class EndDto
    {
        public string Id { get; set; } = "";
        public double[] Position { get; set; } = new double[3];
        public double[]? Velocity { get; set; }
        public double? BodyIndex { get; set; }
        public bool IsGroundStation { get; set; }
    }

    public sealed class ThermalDto
    {
        public bool IsSun { get; set; }
        public bool HasAtmosphere { get; set; }
        public double AtmosphereTemperature { get; set; }
        public double Albedo { get; set; }
        public double CoreTemperatureOffset { get; set; }
        public double SolarLuminosity { get; set; }
        public double StefanBoltzmann { get; set; }
    }

    public sealed class OccluderDto
    {
        public double BodyIndex { get; set; }
        public double RadiusMeters { get; set; }
        public double TemperatureKelvin { get; set; }
        public bool IsStar { get; set; }
        public bool TemperatureInQuestion { get; set; }
        public ThermalDto? Thermal { get; set; }
    }

    public sealed class BodyDto
    {
        public double Index { get; set; }
        public double[] Position { get; set; } = new double[3];
        public double[]? Orientation { get; set; }
        public double? Radius { get; set; }
    }

    public sealed class DirectionDto
    {
        public string? Tx { get; set; }
        public string? Rx { get; set; }
        public string DataRate { get; set; } = "";
        public string RxPower { get; set; } = "";
        public int RateSteps { get; set; }
        public int MaxSteps { get; set; }
        public string Metric { get; set; } = "";
    }

    public sealed class OutDto
    {
        public bool Known { get; set; }
        public bool Connected { get; set; }
        public DirectionDto? Forward { get; set; }
        public DirectionDto? Reverse { get; set; }
    }

    public sealed class CaseDto
    {
        public double Ut { get; set; }
        public double? MinRelayTechLevel { get; set; }
        public EndDto From { get; set; } = new EndDto();
        public EndDto To { get; set; } = new EndDto();
        public Dictionary<string, NodeDto> Nodes { get; set; } = new Dictionary<string, NodeDto>();
        public List<OccluderDto> Occluders { get; set; } = new List<OccluderDto>();
        public List<BodyDto> Bodies { get; set; } = new List<BodyDto>();
        public OutDto Out { get; set; } = new OutDto();
    }

    public sealed class FileDto
    {
        public string Source { get; set; } = "";
        public List<CaseDto> Cases { get; set; } = new List<CaseDto>();
    }

    private static string Fb(float v) => BitConverter.SingleToInt32Bits(v).ToString(CultureInfo.InvariantCulture);

    private static string Db(double v) => BitConverter.DoubleToInt64Bits(v).ToString(CultureInfo.InvariantCulture);

    private static string VectorFile() => Path.Combine(AppContext.BaseDirectory, "golden-fixtures", "solve-vectors.json");

    private static Sitrep.Contract.Vector3d V(double[] a) => new Sitrep.Contract.Vector3d { X = a[0], Y = a[1], Z = a[2] };

    private sealed class Frames : IContactFrames
    {
        private readonly CaseDto _c;

        public Frames(CaseDto c) => _c = c;

        public Sitrep.Contract.Vector3d? NodeAt(string nodeId, double ut) =>
            nodeId == _c.From.Id ? V(_c.From.Position) : nodeId == _c.To.Id ? V(_c.To.Position) : (Sitrep.Contract.Vector3d?)null;

        public Sitrep.Contract.Vector3d BodyAt(int bodyIndex, double ut) => V(_c.Bodies.First(b => (int)b.Index == bodyIndex).Position);

        public Rotation? BodyOrientationAt(int bodyIndex, double ut) =>
            _c.Bodies.First(b => (int)b.Index == bodyIndex).Orientation is { } q ? new Rotation(q[0], q[1], q[2], q[3]) : (Rotation?)null;

        public Sitrep.Contract.Vector3d? NodeVelocityAt(string nodeId, double ut) =>
            (nodeId == _c.From.Id ? _c.From.Velocity : nodeId == _c.To.Id ? _c.To.Velocity : null) is { } v ? V(v) : (Sitrep.Contract.Vector3d?)null;
    }

    private static int? Whole(double? v) => v == null ? (int?)null : (int)v.Value;

    private static RaPlannedAntenna Planned(AntennaDto a) => new RaPlannedAntenna
    {
        Id = a.Id,
        Steerable = a.Steerable,
        BeamwidthDegrees = a.BeamwidthDegrees,
        BeamwidthRadians = a.BeamwidthRadians,
        Band = a.Band,
        TxPowerDbm = a.TxPowerDbm,
        GainDbi = a.GainDbi,
        FrequencyHz = a.FrequencyHz,
        SymbolRateHz = a.SymbolRateHz,
        NoiseTemperatureKelvin = a.NoiseTemperatureKelvin,
        RequiredEbN0Db = a.RequiredEbN0Db,
        MinSymbolRateHz = a.MinSymbolRateHz,
        ModulationBits = Whole(a.ModulationBits),
        TechLevel = Whole(a.TechLevel),
        EncoderTechLevel = Whole(a.EncoderTechLevel),
        CodingRate = a.CodingRate,
        EncoderRequiredEbN0Db = a.EncoderRequiredEbN0Db,
        Aim = Enum.Parse<RaAimKind>(a.Aim ?? "Untargeted"),
        AimNodeId = a.AimNodeId,
        AimBodyIndex = Whole(a.AimBodyIndex),
        GroundBodyIndex = Whole(a.GroundBodyIndex),
        AimLatitude = a.AimLatitude,
        AimLongitude = a.AimLongitude,
        AimAltitude = a.AimAltitude,
        AimAzimuth = a.AimAzimuth,
        AimElevation = a.AimElevation,
        AimForward = a.AimForward,
    };

    private static RaLinkSide Side(EndDto end, NodeDto node) => new RaLinkSide
    {
        IsHome = end.IsGroundStation,
        NodeId = end.IsGroundStation ? null : end.Id,
        BodyIndex = Whole(end.BodyIndex ?? node.BodyIndex),
    };

    private static DirectionDto Direction(RaDirection d) => new DirectionDto
    {
        Tx = d.Tx?.Id,
        Rx = d.Rx?.Id,
        DataRate = Fb(d.DataRate),
        RxPower = Fb(d.RxPower),
        RateSteps = d.RateSteps,
        MaxSteps = d.MaxSteps,
        Metric = Db(d.Metric),
    };

    private static OutDto Solve(CaseDto c)
    {
        var fromNode = c.Nodes[c.From.Id];
        var toNode = c.Nodes[c.To.Id];
        var frames = new Frames(c);
        var occluders = c.Occluders.Select(o => new RaOccluder
        {
            BodyIndex = (int)o.BodyIndex,
            RadiusMeters = o.RadiusMeters,
            TemperatureKelvin = o.TemperatureKelvin,
            IsStar = o.IsStar,
            TemperatureInQuestion = o.TemperatureInQuestion,
            Thermal = o.Thermal == null ? null : new RaBodyThermal
            {
                IsSun = o.Thermal.IsSun,
                HasAtmosphere = o.Thermal.HasAtmosphere,
                AtmosphereTemperature = o.Thermal.AtmosphereTemperature,
                Albedo = o.Thermal.Albedo,
                CoreTemperatureOffset = o.Thermal.CoreTemperatureOffset,
                SolarLuminosity = o.Thermal.SolarLuminosity,
                StefanBoltzmann = o.Thermal.StefanBoltzmann,
            },
        }).ToList();
        var outcome = RaLiveLinkSolve.Run(
            fromNode.Antennas.Select(Planned).ToList(),
            Side(c.From, fromNode),
            toNode.Antennas.Select(Planned).ToList(),
            Side(c.To, toNode),
            Whole(c.MinRelayTechLevel) ?? 0,
            occluders,
            body => c.Bodies.FirstOrDefault(b => (int)b.Index == body)?.Radius,
            c.Ut,
            V(c.From.Position),
            V(c.To.Position),
            frames,
            out var known);
        if (!known || outcome == null)
        {
            return new OutDto { Known = false };
        }

        return new OutDto
        {
            Known = true,
            Connected = outcome.Value.Connected,
            Forward = Direction(outcome.Value.Forward),
            Reverse = Direction(outcome.Value.Reverse),
        };
    }

    private static double Span(Random r, double low, double high) => low + (r.NextDouble() * (high - low));

    private static double[] Direction3(Random r, double length)
    {
        while (true)
        {
            var x = Span(r, -1, 1);
            var y = Span(r, -1, 1);
            var z = Span(r, -1, 1);
            var n = Math.Sqrt((x * x) + (y * y) + (z * z));
            if (n > 0.1 && n <= 1.0)
            {
                return new[] { x / n * length, y / n * length, z / n * length };
            }
        }
    }

    private static double? Maybe(Random r, int oneIn, double v) => r.Next(oneIn) == 0 ? (double?)null : v;

    private static AntennaDto RandomAntenna(Random r, string id, string otherId, bool station, bool singleBand)
    {
        var steerable = r.Next(3) != 0;
        var band = singleBand || r.Next(3) != 0 ? "S" : "X";
        var a = new AntennaDto
        {
            Id = id,
            Steerable = steerable,
            Band = r.Next(40) == 0 ? null : band,
            TxPowerDbm = Span(r, 20, 60),
            GainDbi = Span(r, 3, 45),
            FrequencyHz = band == "S" ? 2.2e9 : 8.4e9,
            SymbolRateHz = Span(r, 1e3, 1e7),
            NoiseTemperatureKelvin = Span(r, 20, 290),
            MinSymbolRateHz = Span(r, 1e2, 1e4),
            ModulationBits = r.Next(1, 7),
            TechLevel = Maybe(r, 5, r.Next(0, 9)),
            EncoderTechLevel = r.Next(0, 9),
            CodingRate = Span(r, 0.3, 0.9),
            RequiredEbN0Db = Span(r, 1, 10),
            EncoderRequiredEbN0Db = r.Next(2) == 0 ? (double?)null : Span(r, 1, 10),
            Aim = "Untargeted",
        };
        switch (r.Next(4))
        {
            case 0:
                a.BeamwidthDegrees = Span(r, 1, 80);
                break;
            case 1:
                a.BeamwidthRadians = Span(r, 0.02, 1.2);
                break;
        }

        if (station)
        {
            a.GroundBodyIndex = 1;
        }

        if (!steerable)
        {
            return a;
        }

        switch (r.Next(8))
        {
            case 0:
                a.Aim = "Vessel";
                a.AimNodeId = r.Next(4) == 0 ? "vessel:somebody-else" : otherId;
                break;
            case 1:
                a.Aim = "BodyCentre";
                a.AimBodyIndex = r.Next(0, 4);
                break;
            case 2:
                a.Aim = "SurfacePoint";
                a.AimBodyIndex = r.Next(1, 4);
                a.AimLatitude = Span(r, -90, 90);
                a.AimLongitude = Span(r, -180, 180);
                a.AimAltitude = Span(r, 0, 5000);
                break;
            case 3:
                a.Aim = "AzimuthElevation";
                a.AimAzimuth = Maybe(r, 12, Span(r, 0, 360));
                a.AimElevation = Span(r, -10, 90);
                break;
            case 4:
                a.Aim = "OrbitRelative";
                a.AimForward = Span(r, -180, 180);
                a.AimElevation = Span(r, -45, 45);
                break;
            case 5:
                a.Aim = r.Next(5) == 0 ? "Unplaced" : "Untargeted";
                break;
        }

        return a;
    }

    private static CaseDto RandomCase(Random r)
    {
        var c = new CaseDto { Ut = Span(r, 0, 5e7), MinRelayTechLevel = r.Next(4) == 0 ? (double?)null : r.Next(0, 7) };
        var sunPosition = new[] { Span(r, -1e9, 1e9), Span(r, -1e9, 1e9), Span(r, -1e9, 1e9) };
        c.Bodies.Add(new BodyDto { Index = 0, Position = sunPosition, Orientation = null, Radius = 2.616e8 });
        var planet = Direction3(r, Span(r, 1.3e10, 2e11));
        planet = new[] { planet[0] + sunPosition[0], planet[1] + sunPosition[1], planet[2] + sunPosition[2] };
        for (var i = 1; i <= 3; i++)
        {
            var at = i == 1 ? planet : new[]
            {
                planet[0] + Direction3(r, Span(r, 1e7, 1e8))[0],
                planet[1] + Direction3(r, Span(r, 1e7, 1e8))[1],
                planet[2] + Direction3(r, Span(r, 1e7, 1e8))[2],
            };
            double[]? turn = null;
            if (!(i == 3 && r.Next(3) == 0))
            {
                var q = new[] { Span(r, -1, 1), Span(r, -1, 1), Span(r, -1, 1), Span(r, -1, 1) };
                var n = Math.Sqrt((q[0] * q[0]) + (q[1] * q[1]) + (q[2] * q[2]) + (q[3] * q[3]));
                turn = q.Select(x => x / n).ToArray();
            }

            c.Bodies.Add(new BodyDto { Index = i, Position = at, Orientation = turn, Radius = r.Next(25) == 0 ? (double?)null : Span(r, 2e5, 6.4e6) });
        }

        void Occluder(int index, bool star, ThermalDto? thermal, double temperature)
        {
            c.Occluders.Add(new OccluderDto
            {
                BodyIndex = index,
                RadiusMeters = c.Bodies[index].Radius ?? 1e5,
                TemperatureKelvin = temperature,
                IsStar = star,
                TemperatureInQuestion = r.Next(30) == 0,
                Thermal = thermal,
            });
        }

        if (r.Next(10) != 0)
        {
            Occluder(0, true, new ThermalDto { IsSun = true, SolarLuminosity = 3.1e26, StefanBoltzmann = 5.67e-8, Albedo = 0, CoreTemperatureOffset = 0 }, 5000000);
        }

        Occluder(1, false, new ThermalDto { HasAtmosphere = true, AtmosphereTemperature = Span(r, 150, 320), SolarLuminosity = 3.1e26, StefanBoltzmann = 5.67e-8, Albedo = 0.3 }, 280);
        Occluder(2, false, new ThermalDto { Albedo = Span(r, 0.05, 0.6), CoreTemperatureOffset = Span(r, 0, 30), SolarLuminosity = 3.1e26, StefanBoltzmann = 5.67e-8 }, 200);
        Occluder(3, false, r.Next(3) == 0 ? null : new ThermalDto { Albedo = Span(r, 0.05, 0.6), CoreTemperatureOffset = 3, SolarLuminosity = 3.1e26, StefanBoltzmann = 5.67e-8 }, Span(r, 80, 300));

        var fromStation = r.Next(3) == 0;
        var toStation = r.Next(3) == 0;
        c.From = End(r, c, "from", fromStation, "vessel:aaaa");
        c.To = End(r, c, "to", toStation, "vessel:bbbb");
        var singleBand = r.Next(2) == 0;
        c.Nodes[c.From.Id] = Node(r, c.From, c.To.Id, singleBand);
        c.Nodes[c.To.Id] = Node(r, c.To, c.From.Id, singleBand);
        c.Out = Solve(c);
        return c;
    }

    private static EndDto End(Random r, CaseDto c, string name, bool station, string craftId)
    {
        var center = c.Bodies[1].Position;
        var offset = station ? Direction3(r, (c.Bodies[1].Radius ?? 6e5) * 1.0) : Direction3(r, Span(r, 1e6, 8e8));
        return new EndDto
        {
            Id = station ? "ground:" + name : craftId,
            Position = new[] { center[0] + offset[0], center[1] + offset[1], center[2] + offset[2] },
            Velocity = station || r.Next(8) == 0 ? null : Direction3(r, Span(r, 100, 3000)),
            BodyIndex = r.Next(3) == 0 ? (double?)null : 1,
            IsGroundStation = station,
        };
    }

    private static NodeDto Node(Random r, EndDto end, string otherId, bool singleBand)
    {
        var node = new NodeDto { BodyIndex = 1 };
        var count = r.Next(1, 3);
        for (var i = 0; i < count; i++)
        {
            node.Antennas.Add(RandomAntenna(r, end.Id + "/" + i, otherId, end.IsGroundStation, singleBand));
        }

        return node;
    }

    private static void Write(string path)
    {
        var file = new FileDto { Source = "RaLiveLinkSolve.Run of the plugin's own C# code, over seeded planned pairs" };
        var r = new Random(20261125);
        for (var n = 0; n < Cases; n++)
        {
            file.Cases.Add(RandomCase(r));
        }

        File.WriteAllText(path, JsonSerializer.Serialize(file, Json));
    }

    [Fact]
    public void The_plugin_gives_the_answers_the_solve_vector_file_holds()
    {
        var write = Environment.GetEnvironmentVariable(WritePath);
        if (!string.IsNullOrEmpty(write))
        {
            Write(write);
            return;
        }

        var file = JsonSerializer.Deserialize<FileDto>(File.ReadAllText(VectorFile()), Json)!;
        Assert.True(file.Cases.Count == Cases, "the file lost its cases");
        var wrong = 0;
        foreach (var c in file.Cases)
        {
            if (JsonSerializer.Serialize(Solve(c), Json) != JsonSerializer.Serialize(c.Out, Json))
            {
                wrong++;
            }
        }

        Assert.True(wrong == 0, wrong + " answers differ");
        Assert.True(file.Cases.Count(c => c.Out.Known) > Cases / 3, "too few known cases to hold the port to");
        Assert.True(file.Cases.Count(c => c.Out.Connected) > Cases / 20, "too few connected cases to hold the port to");
    }
}
