using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.Json;
using Gonogo.RealAntennasUplink;
using Xunit;

namespace Gonogo.RealAntennasUplink.Tests;

/// <summary>
/// The vector file the TypeScript port is held to. Its inputs are the Unity aim
/// fixture's and a seeded set of links; its answers are this port's, as bits.
/// Run with GONOGO_WRITE_VECTORS set to the file's path to write it again;
/// otherwise this holds the port to what the file says.
/// </summary>
public class RaPortVectorTests
{
    private const string WritePath = "GONOGO_WRITE_VECTORS";
    private const int Links = 300;

    private static string Fb(float v) => BitConverter.SingleToInt32Bits(v).ToString(CultureInfo.InvariantCulture);

    private static string Db(double v) => BitConverter.DoubleToInt64Bits(v).ToString(CultureInfo.InvariantCulture);

    private static float Fv(JsonElement e) => BitConverter.Int32BitsToSingle(int.Parse(e.GetString()!, CultureInfo.InvariantCulture));

    private static double Dv(JsonElement e) => BitConverter.Int64BitsToDouble(long.Parse(e.GetString()!, CultureInfo.InvariantCulture));

    private static RaD3 Vd(JsonElement e)
    {
        var a = e.EnumerateArray().ToArray();
        return new RaD3(Dv(a[0]), Dv(a[1]), Dv(a[2]));
    }

    private static RaD3 VdNumber(JsonElement e)
    {
        var a = e.EnumerateArray().ToArray();
        return new RaD3(BitConverter.Int64BitsToDouble(a[0].GetInt64()), BitConverter.Int64BitsToDouble(a[1].GetInt64()), BitConverter.Int64BitsToDouble(a[2].GetInt64()));
    }

    private static void WriteVec(Utf8JsonWriter w, RaD3 v)
    {
        w.WriteStartArray();
        w.WriteStringValue(Db(v.X));
        w.WriteStringValue(Db(v.Y));
        w.WriteStringValue(Db(v.Z));
        w.WriteEndArray();
    }

    private static string UnityFixture() => Path.Combine(AppContext.BaseDirectory, "golden-fixtures", "unity-aims.json");

    private static string VectorFile() => Path.Combine(AppContext.BaseDirectory, "golden-fixtures", "port-vectors.json");

    private static RaD3 Aim(string fn, JsonElement[] i) =>
        fn == "azEl"
            ? RaUnity.AzimuthElevation(VdNumber(i[0]), VdNumber(i[1]), BitConverter.Int32BitsToSingle(i[2].GetInt32()), BitConverter.Int32BitsToSingle(i[3].GetInt32()))
            : RaUnity.OrbitRelative(VdNumber(i[0]), VdNumber(i[1]), BitConverter.Int32BitsToSingle(i[2].GetInt32()), BitConverter.Int32BitsToSingle(i[3].GetInt32()));

    private static void WriteDirection(Utf8JsonWriter w, RaDirection d)
    {
        w.WriteStartObject();
        w.WriteString("tx", d.Tx?.Id);
        w.WriteString("rx", d.Rx?.Id);
        w.WriteString("dataRate", Fb(d.DataRate));
        w.WriteString("maxDataRate", Fb(d.MaxDataRate));
        w.WriteNumber("rateSteps", d.RateSteps);
        w.WriteNumber("maxSteps", d.MaxSteps);
        w.WriteNumber("modulationBits", d.ModulationBits);
        w.WriteString("symbolRate", Fb(d.SymbolRate));
        w.WriteString("rxPower", Fb(d.RxPower));
        w.WriteString("metric", Db(d.Metric));
        w.WriteEndObject();
    }

    private static void WriteEnd(Utf8JsonWriter w, RaLinkEnd e)
    {
        w.WriteStartObject();
        w.WritePropertyName("position");
        WriteVec(w, e.Position);
        w.WritePropertyName("surfaceNormal");
        WriteVec(w, e.SurfaceNormal);
        w.WriteBoolean("isGroundStation", e.IsGroundStation);
        w.WriteBoolean("canComm", e.CanComm);
        w.WriteStartArray("antennas");
        foreach (var (a, target) in e.Antennas)
        {
            w.WriteStartObject();
            w.WriteString("id", a.Id);
            w.WriteString("band", a.Band);
            w.WriteString("txPower", Fb(a.TxPower));
            w.WriteString("frequency", Fb(a.Frequency));
            w.WriteString("gain", Fb(a.Gain));
            w.WriteString("beamwidth", Fb(a.Beamwidth));
            w.WriteBoolean("isTracking", a.IsTracking);
            w.WriteString("microwaveTemp", Fb(a.MicrowaveTemp));
            w.WriteNumber("encoderTechLevel", a.EncoderTechLevel);
            w.WriteString("codingRate", Fb(a.CodingRate));
            w.WriteString("requiredEbN0", Fb(a.RequiredEbN0));
            w.WriteString("maxSymbolRate", Fb(a.MaxSymbolRate));
            w.WriteString("minSymbolRate", Fb(a.MinSymbolRate));
            w.WriteNumber("modulationBits", a.ModulationBits);
            w.WritePropertyName("toTarget");
            WriteVec(w, target);
            w.WriteEndObject();
        }

        w.WriteEndArray();
        w.WriteEndObject();
    }

    private static RaLinkEnd ReadEnd(JsonElement e)
    {
        var end = new RaLinkEnd
        {
            Position = Vd(e.GetProperty("position")),
            SurfaceNormal = Vd(e.GetProperty("surfaceNormal")),
            IsGroundStation = e.GetProperty("isGroundStation").GetBoolean(),
            CanComm = e.GetProperty("canComm").GetBoolean(),
        };
        foreach (var a in e.GetProperty("antennas").EnumerateArray())
        {
            var antenna = new RaLinkAntenna
            {
                Id = a.GetProperty("id").GetString()!,
                Band = a.GetProperty("band").GetString()!,
                TxPower = Fv(a.GetProperty("txPower")),
                Frequency = Fv(a.GetProperty("frequency")),
                Gain = Fv(a.GetProperty("gain")),
                Beamwidth = Fv(a.GetProperty("beamwidth")),
                IsTracking = a.GetProperty("isTracking").GetBoolean(),
                MicrowaveTemp = Fv(a.GetProperty("microwaveTemp")),
                EncoderTechLevel = a.GetProperty("encoderTechLevel").GetInt32(),
                CodingRate = Fv(a.GetProperty("codingRate")),
                RequiredEbN0 = Fv(a.GetProperty("requiredEbN0")),
                MaxSymbolRate = Fv(a.GetProperty("maxSymbolRate")),
                MinSymbolRate = Fv(a.GetProperty("minSymbolRate")),
                ModulationBits = a.GetProperty("modulationBits").GetInt32(),
            };
            end.Antennas.Add((antenna, Vd(a.GetProperty("toTarget"))));
        }

        return end;
    }

    private static RaLinkEnd RandomEnd(Random r, string name, bool station)
    {
        var end = new RaLinkEnd
        {
            Position = new RaD3(Span(r, 1e6, 3e9), Span(r, -2e9, 2e9), Span(r, -2e9, 2e9)),
            IsGroundStation = station,
            CanComm = r.Next(20) != 0,
        };
        var up = new RaD3(Span(r, -1, 1), Span(r, -1, 1), Span(r, -1, 1));
        var len = Math.Sqrt((up.X * up.X) + (up.Y * up.Y) + (up.Z * up.Z));
        end.SurfaceNormal = up * (1.0 / len);
        var count = 1 + r.Next(2);
        for (var i = 0; i < count; i++)
        {
            var gain = (float)Span(r, 3, 45);
            var band = r.Next(3) == 0 ? "X" : "S";
            var antenna = new RaLinkAntenna
            {
                Id = name + i,
                Band = band,
                TxPower = (float)Span(r, 20, 60),
                Frequency = band == "S" ? 2.2e9f : 8.4e9f,
                Gain = gain,
                Beamwidth = r.Next(4) == 0 ? -1f : RaPrecompute.Beamwidth(gain),
                IsTracking = r.Next(2) == 0,
                MicrowaveTemp = (float)Span(r, 20, 290),
                EncoderTechLevel = r.Next(9),
                CodingRate = (float)Span(r, 0.3, 0.9),
                RequiredEbN0 = (float)Span(r, 1, 10),
                MaxSymbolRate = (float)Span(r, 1e3, 1e7),
                MinSymbolRate = (float)Span(r, 1e2, 1e4),
                ModulationBits = 1 + r.Next(6),
            };
            var target = r.Next(4) == 0
                ? new RaD3(0, 0, 0)
                : new RaD3(Span(r, -1e9, 1e9), Span(r, -1e9, 1e9), Span(r, -1e9, 1e9));
            end.Antennas.Add((antenna, target));
        }

        return end;
    }

    private static double Span(Random r, double low, double high) => low + (r.NextDouble() * (high - low));

    private static List<RaOccluderFacts> RandomOccluders(Random r)
    {
        var list = new List<RaOccluderFacts>();
        var n = 1 + r.Next(3);
        for (var i = 0; i < n; i++)
        {
            list.Add(new RaOccluderFacts(
                new RaD3(Span(r, -1e9, 1e9), Span(r, -1e9, 1e9), Span(r, -1e9, 1e9)),
                (float)Span(r, 2e5, 6e5),
                (float)Span(r, 100, 300),
                r.Next(6) == 0));
        }

        return list;
    }

    private static void WriteVectors(string path)
    {
        using var unity = JsonDocument.Parse(File.ReadAllText(UnityFixture()));
        using var stream = File.Create(path);
        using var w = new Utf8JsonWriter(stream, new JsonWriterOptions { Indented = false });
        w.WriteStartObject();
        w.WriteString("source", "RaUnity and RaPrecompute.Link of the plugin's own C# port, over the Unity aim fixture's inputs and a seeded set of links");
        w.WriteStartArray("aims");
        foreach (var c in unity.RootElement.GetProperty("cases").EnumerateArray())
        {
            var fn = c.GetProperty("fn").GetString()!;
            if (fn != "azEl" && fn != "orbitRelative")
            {
                continue;
            }

            var i = c.GetProperty("in").EnumerateArray().ToArray();
            w.WriteStartObject();
            w.WriteString("fn", fn);
            w.WritePropertyName("north");
            WriteVec(w, VdNumber(i[0]));
            w.WritePropertyName("up");
            WriteVec(w, VdNumber(i[1]));
            w.WriteString("first", Fb(BitConverter.Int32BitsToSingle(i[2].GetInt32())));
            w.WriteString("second", Fb(BitConverter.Int32BitsToSingle(i[3].GetInt32())));
            w.WritePropertyName("out");
            WriteVec(w, Aim(fn, i));
            w.WriteEndObject();
        }

        w.WriteEndArray();
        w.WriteStartArray("links");
        var r = new Random(20261124);
        for (var n = 0; n < Links; n++)
        {
            var a = RandomEnd(r, "a", r.Next(3) == 0);
            var b = RandomEnd(r, "b", r.Next(3) == 0);
            var occluders = RandomOccluders(r);
            var outcome = RaPrecompute.Link(a, b, occluders);
            w.WriteStartObject();
            w.WritePropertyName("a");
            WriteEnd(w, a);
            w.WritePropertyName("b");
            WriteEnd(w, b);
            w.WriteStartArray("occluders");
            foreach (var o in occluders)
            {
                w.WriteStartObject();
                w.WritePropertyName("position");
                WriteVec(w, o.Position);
                w.WriteString("radius", Fb(o.Radius));
                w.WriteString("temp", Fb(o.Temp));
                w.WriteBoolean("isStar", o.IsStar);
                w.WriteEndObject();
            }

            w.WriteEndArray();
            w.WriteBoolean("connected", outcome.Connected);
            w.WritePropertyName("forward");
            WriteDirection(w, outcome.Forward);
            w.WritePropertyName("reverse");
            WriteDirection(w, outcome.Reverse);
            w.WriteEndObject();
        }

        w.WriteEndArray();
        w.WriteEndObject();
    }

    private static string DirectionText(RaDirection d)
    {
        using var s = new MemoryStream();
        using (var w = new Utf8JsonWriter(s))
        {
            WriteDirection(w, d);
        }

        return System.Text.Encoding.UTF8.GetString(s.ToArray());
    }

    [Fact]
    public void The_port_gives_the_answers_the_vector_file_holds()
    {
        var write = Environment.GetEnvironmentVariable(WritePath);
        if (!string.IsNullOrEmpty(write))
        {
            WriteVectors(write);
            return;
        }

        using var doc = JsonDocument.Parse(File.ReadAllText(VectorFile()));
        var wrong = new List<string>();
        foreach (var c in doc.RootElement.GetProperty("aims").EnumerateArray())
        {
            var fn = c.GetProperty("fn").GetString()!;
            var north = Vd(c.GetProperty("north"));
            var up = Vd(c.GetProperty("up"));
            var first = Fv(c.GetProperty("first"));
            var second = Fv(c.GetProperty("second"));
            var got = fn == "azEl" ? RaUnity.AzimuthElevation(north, up, first, second) : RaUnity.OrbitRelative(north, up, first, second);
            var want = Vd(c.GetProperty("out"));
            if (Db(got.X) != Db(want.X) || Db(got.Y) != Db(want.Y) || Db(got.Z) != Db(want.Z))
            {
                wrong.Add(fn);
            }
        }

        foreach (var c in doc.RootElement.GetProperty("links").EnumerateArray())
        {
            var occluders = c.GetProperty("occluders").EnumerateArray()
                .Select(o => new RaOccluderFacts(Vd(o.GetProperty("position")), Fv(o.GetProperty("radius")), Fv(o.GetProperty("temp")), o.GetProperty("isStar").GetBoolean()))
                .ToList();
            var outcome = RaPrecompute.Link(ReadEnd(c.GetProperty("a")), ReadEnd(c.GetProperty("b")), occluders);
            if (outcome.Connected != c.GetProperty("connected").GetBoolean()
                || DirectionText(outcome.Forward) != c.GetProperty("forward").GetRawText()
                || DirectionText(outcome.Reverse) != c.GetProperty("reverse").GetRawText())
            {
                wrong.Add("link");
            }
        }

        Assert.True(doc.RootElement.GetProperty("aims").GetArrayLength() == 1200, "the file lost its aims");
        Assert.True(doc.RootElement.GetProperty("links").GetArrayLength() == Links, "the file lost its links");
        Assert.True(wrong.Count == 0, wrong.Count + " answers differ: " + string.Join(", ", wrong.Take(5)));
    }
}
