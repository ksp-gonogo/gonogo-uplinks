using System;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.Json;
using Gonogo.RealAntennasUplink;
using Xunit;
using Xunit.Abstractions;

namespace Gonogo.RealAntennasUplink.Tests;

/// <summary>
/// The two angle aims against Unity's own answers, recorded in KSP by the
/// probe in mod-devtools/unity-aims-probe. Unity's maths is native, so some
/// answers differ in their last bits; the operator accepted the port at the
/// measured difference, and this holds it there.
/// </summary>
public class RaUnityGoldenTests
{
    /* The measured difference the port was accepted at: no more cases may differ, and none by more. */
    private const int AzElDiffering = 266;
    private const int OrbitRelativeDiffering = 445;
    private const double LargestDegrees = 4.0e-5;

    private readonly ITestOutputHelper _out;

    public RaUnityGoldenTests(ITestOutputHelper output)
    {
        _out = output;
    }

    private static float F(JsonElement e) => BitConverter.Int32BitsToSingle(e.GetInt32());

    private static double D(JsonElement e) => BitConverter.Int64BitsToDouble(e.GetInt64());

    private static RaD3 Vd(JsonElement e)
    {
        var a = e.EnumerateArray().ToArray();
        return new RaD3(D(a[0]), D(a[1]), D(a[2]));
    }

    private static (int Count, int Differing, double Largest) Measure(string fn, Func<JsonElement[], RaD3> port)
    {
        var path = Path.Combine(AppContext.BaseDirectory, "golden-fixtures", "unity-aims.json");
        using var doc = JsonDocument.Parse(File.ReadAllText(path));
        int count = 0, differing = 0;
        var largest = 0.0;
        foreach (var c in doc.RootElement.GetProperty("cases").EnumerateArray().Where(c => c.GetProperty("fn").GetString() == fn))
        {
            var inputs = c.GetProperty("in").EnumerateArray().ToArray();
            var want = c.GetProperty("out").EnumerateArray().Select(F).ToArray();
            var got = port(inputs);
            count++;
            if (BitConverter.SingleToInt32Bits((float)got.X) == BitConverter.SingleToInt32Bits(want[0])
                && BitConverter.SingleToInt32Bits((float)got.Y) == BitConverter.SingleToInt32Bits(want[1])
                && BitConverter.SingleToInt32Bits((float)got.Z) == BitConverter.SingleToInt32Bits(want[2]))
            {
                continue;
            }

            differing++;
            var dot = (got.X * want[0]) + (got.Y * want[1]) + (got.Z * want[2]);
            var lengths = Math.Sqrt((got.X * got.X) + (got.Y * got.Y) + (got.Z * got.Z)) * Math.Sqrt(((double)want[0] * want[0]) + ((double)want[1] * want[1]) + ((double)want[2] * want[2]));
            largest = Math.Max(largest, Math.Acos(Math.Max(-1.0, Math.Min(1.0, dot / lengths))) * 180.0 / Math.PI);
        }

        return (count, differing, largest);
    }

    [Fact]
    public void The_azimuth_elevation_aim_stays_within_the_accepted_difference_from_Unity()
    {
        var m = Measure("azEl", i => RaUnity.AzimuthElevation(Vd(i[0]), Vd(i[1]), F(i[2]), F(i[3])));
        _out.WriteLine("azEl " + m.Count + " cases, " + m.Differing + " differ, largest " + m.Largest.ToString("E3", CultureInfo.InvariantCulture) + " deg");

        Assert.Equal(600, m.Count);
        Assert.InRange(m.Differing, 0, AzElDiffering);
        Assert.InRange(m.Largest, 0.0, LargestDegrees);
    }

    [Fact]
    public void The_orbit_relative_aim_stays_within_the_accepted_difference_from_Unity()
    {
        var m = Measure("orbitRelative", i => RaUnity.OrbitRelative(Vd(i[0]), Vd(i[1]), F(i[2]), F(i[3])));
        _out.WriteLine("orbitRelative " + m.Count + " cases, " + m.Differing + " differ, largest " + m.Largest.ToString("E3", CultureInfo.InvariantCulture) + " deg");

        Assert.Equal(600, m.Count);
        Assert.InRange(m.Differing, 0, OrbitRelativeDiffering);
        Assert.InRange(m.Largest, 0.0, LargestDegrees);
    }
}
