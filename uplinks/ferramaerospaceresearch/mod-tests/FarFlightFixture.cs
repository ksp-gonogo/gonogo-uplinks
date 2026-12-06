using System;

// A stand-in for FAR's flight prediction API, declared in FAR's own namespace
// with FAR's own type and member names, taken from the FAR v0.17.0.0 source.
// The forces are a plain function of the flow, so a test can tell which way a
// point was flown. It proves the reflection layer and the build above it, and
// nothing about the values a running FAR would give.
namespace FerramAerospaceResearch
{
    public struct FlightVector3
    {
        public float x;
        public float y;
        public float z;
    }

    public struct FlightVector3d
    {
        public double x;
        public double y;
        public double z;
    }

    public sealed class FlightShape
    {
        public double CriticalMach { get; set; } = 0.85;
    }

    public sealed class FlightAero
    {
        internal FlightShape _vehicleAero = new FlightShape();
    }

    public sealed class FARVesselSnapshot
    {
        internal FlightAero Aero = new FlightAero();

        public bool IsCurrent { get; set; } = true;

        public bool OffMainThread { get; set; } = true;
    }

    public struct GasProperties
    {
        public double Pressure { get; set; }
        public double Density { get; set; }
        public double SpeedOfSound { get; set; }
        public double AdiabaticIndex { get; set; }
    }

    public static class FARAtmosphere
    {
        public static GasProperties GetGasProperties(object body, FlightVector3d latLonAltitude, double ut)
        {
            var thinning = Math.Exp(-latLonAltitude.z / 7000);
            return new GasProperties { Pressure = 101325 * thinning, Density = 1.2 * thinning, SpeedOfSound = 340, AdiabaticIndex = 1.4 };
        }
    }

    public static class FARAPI
    {
        /// <summary>The area the stand-in craft puts to the flow from every side, in square metres.</summary>
        public const double Area = 3;

        /// <summary>The moment over dynamic pressure about world y that a full pitch command adds, in cubic metres.</summary>
        public const double PitchMoment = 5;

        public static FARVesselSnapshot? Next;
        public static int Captures;

        public static FARVesselSnapshot? CaptureVesselSnapshot(object vessel)
        {
            Captures++;
            return Next;
        }

        public static bool CalculateSnapshotAeroForcesWithControlsAt(FARVesselSnapshot snapshot, out FlightVector3 aeroForce,
            out FlightVector3 aeroTorque, FlightVector3 velocityWorldVector, FlightVector3d latLonAltitude, double ut,
            float pitch, float yaw, float roll)
        {
            aeroForce = default;
            aeroTorque = default;
            if (!snapshot.IsCurrent)
            {
                return false;
            }

            var v = velocityWorldVector;
            var speed = Math.Sqrt((v.x * (double)v.x) + (v.y * (double)v.y) + (v.z * (double)v.z));
            var rho = FARAtmosphere.GetGasProperties(new object(), latLonAltitude, ut).Density;
            var q = 0.5 * rho * speed * speed / 1000;
            var drag = -q * Area / speed;
            aeroForce = new FlightVector3 { x = (float)(drag * v.x), y = (float)(drag * v.y), z = (float)(drag * v.z) };
            aeroTorque = new FlightVector3 { y = (float)(q * PitchMoment * pitch) };
            return true;
        }
    }
}
