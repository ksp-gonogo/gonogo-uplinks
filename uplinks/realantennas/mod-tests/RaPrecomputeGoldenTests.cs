using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text.Json;
using Gonogo.RealAntennasUplink;
using Xunit;

namespace Gonogo.RealAntennasUplink.Tests;

/// <summary>
/// The port's physics against RealAntennas 2.12.0.0's own functions, called
/// directly over a seeded grid when the fixture was written: every answer must
/// be the same bits.
///
/// <c>angle2</c> is a double straight out of the platform C library's
/// <c>atan2</c>, which is not correctly rounded and differs between libraries in
/// the last bit. Its cases also record the lengths handed to <c>atan2</c> and
/// glibc's answer, so the port is held to the bit around that answer on every
/// platform, and glibc itself is held to it where the fixture was recorded.
/// </summary>
public class RaPrecomputeGoldenTests
{
    private static readonly JsonElement[] Cases = Load();

    private static JsonElement[] Load()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "golden-fixtures", "ra-physics.json");
        using var doc = JsonDocument.Parse(File.ReadAllText(path));
        return doc.RootElement.GetProperty("cases").EnumerateArray().Select(c => c.Clone()).ToArray();
    }

    private static float F(JsonElement e) => BitConverter.Int32BitsToSingle(int.Parse(e.GetRawText().Trim('"'), CultureInfo.InvariantCulture));

    private static double D(JsonElement e) => BitConverter.Int64BitsToDouble(long.Parse(e.GetRawText().Trim('"'), CultureInfo.InvariantCulture));

    private static RaD3 V(JsonElement e)
    {
        var a = e.EnumerateArray().ToArray();
        return new RaD3(D(a[0]), D(a[1]), D(a[2]));
    }

    private static readonly Dictionary<string, Func<JsonElement[], (long Got, long Want, JsonElement Out)>> Functions = new()
    {
        ["pathLoss"] = i => Bits(RaPrecompute.PathLoss(F(i[0]), F(i[1]))),
        ["pointingLoss"] = i => Bits(RaPrecompute.PointingLoss(D(i[0]), D(i[1]))),
        ["starRadioTemp"] = i => Bits(RaPrecompute.StarRadioTemp(F(i[0]), F(i[1]))),
        ["atmosphereNoiseTemperature"] = i => Bits(RaPrecompute.AtmosphereNoiseTemperature(F(i[0]), F(i[1]))),
        ["beamwidth"] = i => Bits(RaPrecompute.Beamwidth(F(i[0]))),
        ["linearScale"] = i => Bits(RaPrecompute.LinearScale(F(i[0]))),
        ["logScale"] = i => Bits(RaPrecompute.LogScale(F(i[0]))),
        ["angle2"] = i => Bits(RaPrecompute.Angle2(V(i[0]), V(i[1]), RecordedAtan2(i[2]))),
        ["angularRadiusD"] = i => Bits(RaPrecompute.AngularRadius(D(i[0]), D(i[1]))),
        ["angularRadiusF"] = i => Bits(RaPrecompute.AngularRadius(F(i[0]), F(i[1]))),
        ["elevationAngle"] = i => Bits(RaPrecompute.ElevationAngle(V(i[0]), V(i[1]), V(i[2]))),
        ["bodyNoiseTemp"] = i => Bits(RaPrecompute.BodyNoiseTemp(V(i[0]), F(i[1]), V(i[2]), V(i[3]), F(i[4]), F(i[5]), F(i[6]))),
    };

    private static (long, long, JsonElement) Bits(float v) => (BitConverter.SingleToInt32Bits(v), 0, default);

    private static (long, long, JsonElement) Bits(double v) => (BitConverter.DoubleToInt64Bits(v), 0, default);

    [Fact]
    public void Every_ported_function_gives_RealAntennas_own_bits_for_every_case()
    {
        var wrong = new List<string>();
        foreach (var c in Cases)
        {
            var fn = c.GetProperty("fn").GetString()!;
            var inputs = c.GetProperty("in").EnumerateArray().ToArray();
            if (fn == "angle2")
            {
                inputs = inputs.Append(c.GetProperty("atan2")).ToArray();
            }

            var got = Functions[fn](inputs).Got;
            var want = long.Parse(c.GetProperty("out").GetRawText(), CultureInfo.InvariantCulture);
            if (got != want)
            {
                wrong.Add(fn + " " + c.GetProperty("in").GetRawText() + " got " + got + " want " + want);
            }
        }

        Assert.True(Cases.Length > 3000, "the fixture lost its cases");
        Assert.True(wrong.Count == 0, wrong.Count + " of " + Cases.Length + " differ, first: " + string.Join(" | ", wrong.Take(5)));
    }

    [Fact]
    public void Angle2_hands_atan2_the_recorded_lengths()
    {
        var wrong = Angle2Cases()
            .Where(c =>
            {
                var (y, x) = RaPrecompute.Angle2Operands(c.A, c.B);
                return BitConverter.DoubleToInt64Bits(y) != c.Y || BitConverter.DoubleToInt64Bits(x) != c.X;
            })
            .ToList();

        Assert.Equal(300, Angle2Cases().Count());
        Assert.True(wrong.Count == 0, wrong.Count + " angle2 cases hand atan2 other lengths");
    }

    [GlibcFact]
    public void This_platform_atan2_gives_the_recorded_answers()
    {
        var wrong = Angle2Cases()
            .Where(c => BitConverter.DoubleToInt64Bits(Math.Atan2(BitConverter.Int64BitsToDouble(c.Y), BitConverter.Int64BitsToDouble(c.X))) != c.Atan2)
            .ToList();

        Assert.True(wrong.Count == 0, wrong.Count + " of 300 atan2 answers differ from the glibc the fixture was recorded with, now " + GlibcFactAttribute.Version());
    }

    private static Func<double, double, double> RecordedAtan2(JsonElement recorded)
    {
        var bits = recorded.EnumerateArray().Select(e => long.Parse(e.GetRawText(), CultureInfo.InvariantCulture)).ToArray();
        return (y, x) =>
        {
            if (BitConverter.DoubleToInt64Bits(y) != bits[0] || BitConverter.DoubleToInt64Bits(x) != bits[1])
            {
                return double.NaN;
            }

            return BitConverter.Int64BitsToDouble(bits[2]);
        };
    }

    private static IEnumerable<(RaD3 A, RaD3 B, long Y, long X, long Atan2)> Angle2Cases() =>
        Cases
            .Where(c => c.GetProperty("fn").GetString() == "angle2")
            .Select(c =>
            {
                var i = c.GetProperty("in").EnumerateArray().ToArray();
                var r = c.GetProperty("atan2").EnumerateArray().Select(e => long.Parse(e.GetRawText(), CultureInfo.InvariantCulture)).ToArray();
                return (V(i[0]), V(i[1]), r[0], r[1], r[2]);
            });

    [Fact]
    public void Every_function_in_the_fixture_is_checked()
    {
        var named = Cases.Select(c => c.GetProperty("fn").GetString()!).Distinct();
        Assert.All(named, n => Assert.True(Functions.ContainsKey(n), n + " is in the fixture but not checked"));
    }
}

/// <summary>
/// A fact that runs only where the C library is glibc, which recorded the
/// fixture's <c>atan2</c> answers, and is skipped elsewhere with the library it
/// found named.
/// </summary>
public sealed class GlibcFactAttribute : FactAttribute
{
    public GlibcFactAttribute()
    {
        if (Version() == null)
        {
            Skip = "the fixture's atan2 answers are glibc's, and this platform's C library is " + Other();
        }
    }

    [DllImport("libc", EntryPoint = "gnu_get_libc_version")]
    private static extern IntPtr GnuGetLibcVersion();

    /// <summary>The glibc version, or null where the C library is not glibc.</summary>
    internal static string? Version()
    {
        if (!RuntimeInformation.IsOSPlatform(OSPlatform.Linux))
        {
            return null;
        }

        try
        {
            return "glibc " + Marshal.PtrToStringAnsi(GnuGetLibcVersion());
        }
        catch (Exception e) when (e is DllNotFoundException || e is EntryPointNotFoundException)
        {
            return null;
        }
    }

    private static string Other() =>
        RuntimeInformation.IsOSPlatform(OSPlatform.OSX) ? "Apple's libm in libSystem"
        : RuntimeInformation.IsOSPlatform(OSPlatform.Windows) ? "the Microsoft C runtime"
        : "a C library other than glibc";
}
