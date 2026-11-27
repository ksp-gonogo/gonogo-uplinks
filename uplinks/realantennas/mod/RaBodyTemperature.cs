using System;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>What RealAntennas reads of a body to give it a temperature, captured once.</summary>
    public sealed class RaBodyThermal
    {
        /// <summary>The game's Sun, which RealAntennas holds at a fixed temperature.</summary>
        public bool IsSun;

        /// <summary>A body with an atmosphere takes the air's temperature one metre up, which does not change.</summary>
        public bool HasAtmosphere;

        /// <summary><c>CelestialBody.GetTemperature(1.0)</c>, for a body with an atmosphere.</summary>
        public double AtmosphereTemperature;

        public double Albedo;
        public double CoreTemperatureOffset;

        /// <summary><c>Physics.SolarLuminosity</c>: the game's own, or the home world's flux spread over its orbit.</summary>
        public double SolarLuminosity;

        /// <summary><c>PhysicsGlobals.StefanBoltzmanConstant</c>.</summary>
        public double StefanBoltzmann;
    }

    /// <summary>
    /// RealAntennas 2.12.0.0's <c>Physics.BodyBaseTemperature</c> and
    /// <c>GetEquilibriumTemperature</c>, from captured figures and the body's
    /// distance from the Sun at the time asked. Pure and KSP-free.
    /// </summary>
    public static class RaBodyTemperature
    {
        /// <param name="squaredDistanceToSun">The square of the distance between the body's centre and the Sun's, in square metres.</param>
        public static float BaseTemperature(RaBodyThermal body, double squaredDistanceToSun)
        {
            if (body.HasAtmosphere)
            {
                return (float)body.AtmosphereTemperature;
            }

            return Equilibrium(body, squaredDistanceToSun) + (float)body.CoreTemperatureOffset;
        }

        private static float Equilibrium(RaBodyThermal body, double squaredDistanceToSun)
        {
            if (body.IsSun)
            {
                return 5000000f;
            }

            var flux = (float)(body.SolarLuminosity / (12.566370964050293 * squaredDistanceToSun) * (1.0 - body.Albedo) / (4.0 * body.StefanBoltzmann));
            return (float)Math.Pow(flux, 0.25f);
        }
    }
}
