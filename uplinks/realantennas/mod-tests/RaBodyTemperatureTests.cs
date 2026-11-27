using System;
using Gonogo.RealAntennasUplink;
using Xunit;

namespace Gonogo.RealAntennasUplink.Tests;

public class RaBodyTemperatureTests
{
    private const double KerbinOrbit = 13599840256.0;

    /* Stock KSP: 1360 W/m² at the home world's orbit, so the Sun's output is that over a sphere of that radius. */
    private static RaBodyThermal Airless(double albedo = 0.1, double core = 0.0) => new RaBodyThermal
    {
        Albedo = albedo,
        CoreTemperatureOffset = core,
        SolarLuminosity = Math.Pow(KerbinOrbit, 2.0) * 4.0 * Math.PI * 1360.0,
        StefanBoltzmann = 5.670373e-8,
    };

    [Fact]
    public void An_airless_body_at_the_home_worlds_distance_sits_near_the_textbook_equilibrium()
    {
        /* (1360 × 0.9 / (4σ))^¼ ≈ 271 K. */
        Assert.InRange(RaBodyTemperature.BaseTemperature(Airless(), KerbinOrbit * KerbinOrbit), 270.5f, 271.5f);
    }

    [Fact]
    public void An_airless_body_cools_with_the_square_root_of_its_distance_and_adds_its_core_offset()
    {
        var near = RaBodyTemperature.BaseTemperature(Airless(), KerbinOrbit * KerbinOrbit);
        var far = RaBodyTemperature.BaseTemperature(Airless(), 4 * KerbinOrbit * KerbinOrbit);
        var warm = RaBodyTemperature.BaseTemperature(Airless(core: 25.0), KerbinOrbit * KerbinOrbit);

        Assert.Equal(near / Math.Sqrt(2.0), far, 3);
        Assert.Equal(near + 25f, warm, 3);
    }

    [Fact]
    public void The_star_in_a_stock_game_has_air_so_it_takes_the_temperature_one_metre_up_and_never_five_million()
    {
        var sun = new RaBodyThermal { IsSun = true, HasAtmosphere = true, AtmosphereTemperature = 5839.72 };

        Assert.Equal(5839.72f, RaBodyTemperature.BaseTemperature(sun, 0.0));
    }

    [Fact]
    public void A_body_with_air_keeps_the_airs_temperature_and_the_Sun_keeps_its_own()
    {
        Assert.Equal(287.5f, RaBodyTemperature.BaseTemperature(new RaBodyThermal { HasAtmosphere = true, AtmosphereTemperature = 287.5 }, 1e30));
        Assert.Equal(5000000f, RaBodyTemperature.BaseTemperature(new RaBodyThermal { IsSun = true }, 0.0));
    }
}
