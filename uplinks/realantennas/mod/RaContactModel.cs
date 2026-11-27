using System;
using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>What one antenna is pointed at, as the contact plan can resolve it.</summary>
    public enum RaAimKind
    {
        /// <summary>No target: an omni, or a dish RealAntennas turns to whichever end it talks to.</summary>
        Untargeted,

        /// <summary>Another craft, by its plan id.</summary>
        Vessel,

        /// <summary>A body's centre, which is where RA's default home target points.</summary>
        BodyCentre,

        /// <summary>A target whose parameters could not be read, so its aim is not known.</summary>
        Unplaced,

        /// <summary>A point fixed on a body, by latitude, longitude and height (<c>AntennaTargetLatLonAlt</c>).</summary>
        SurfacePoint,

        /// <summary>An azimuth and elevation from the craft's local horizon (<c>AntennaTargetAzEl</c>).</summary>
        AzimuthElevation,

        /// <summary>A direction turned from the craft's orbital velocity (<c>AntennaTargetOrbitRelative</c>).</summary>
        OrbitRelative,
    }

    /// <summary>
    /// One antenna as the contact plan sees it: its link-budget figures, its band,
    /// how wide it sees, and what it is aimed at. Captured on the main thread as
    /// plain data, so the model built from it runs anywhere.
    /// </summary>
    public sealed class RaPlannedAntenna
    {
        public string Id = "";

        /// <summary>
        /// The dish's id in a contact plan (see <see cref="RaDishIds"/>), or null
        /// for an antenna the plan does not name: an omni, a ground station's, or
        /// one whose part cannot be read.
        /// </summary>
        public string? DishId;

        /// <summary>False for an omni, whose beam covers every direction.</summary>
        public bool Steerable;

        /// <summary>The beamwidth in radians, for a steerable dish.</summary>
        public double? BeamwidthRadians;

        /// <summary>RA's band name; two antennas in different named bands never pair.</summary>
        public string? Band;

        public double? TxPowerDbm;
        public double? GainDbi;
        public double? FrequencyHz;
        public double? SymbolRateHz;
        public double? NoiseTemperatureKelvin;
        public double? RequiredEbN0Db;

        /// <summary>The slowest symbol rate the antenna's modulator steps down to, for the rate ladder a link's strength is read off.</summary>
        public double? MinSymbolRateHz;

        /// <summary>The most modulation bits the antenna's modulator supports.</summary>
        public int? ModulationBits;

        /// <summary>The antenna's own tech level, a fact about the hop and no part of the budget.</summary>
        public int? TechLevel;

        /// <summary>The encoder's name, tech level, coding rate and the energy per bit it needs. Two antennas talk through the lower-level encoder of the two.</summary>
        public string? EncoderName;
        public int? EncoderTechLevel;
        public double? CodingRate;
        public double? EncoderRequiredEbN0Db;

        /// <summary>The antenna's electric charge draw while transmitting, a fact about the hop.</summary>
        public double? PowerDrawEc;

        public RaAimKind Aim;

        /// <summary>What the antenna is aimed at, in RealAntennas' own words, for a card that says so.</summary>
        public string? AimLabel;

        /// <summary>The craft aimed at, as <c>"vessel:&lt;guid&gt;"</c>, when <see cref="Aim"/> is <see cref="RaAimKind.Vessel"/>.</summary>
        public string? AimNodeId;

        /// <summary>The body aimed at, when <see cref="Aim"/> is <see cref="RaAimKind.BodyCentre"/>.</summary>
        public int? AimBodyIndex;

        /// <summary>A surface point's latitude and longitude in degrees and height above the body's radius in metres.</summary>
        public double? AimLatitude;

        public double? AimLongitude;
        public double? AimAltitude;

        /// <summary>An azimuth-elevation target's azimuth, in degrees.</summary>
        public double? AimAzimuth;

        /// <summary>The elevation of an azimuth-elevation or orbit-relative target, in degrees.</summary>
        public double? AimElevation;

        /// <summary>An orbit-relative target's turn from the orbital velocity, in degrees.</summary>
        public double? AimForward;

        /// <summary>The beamwidth exactly as RealAntennas holds it, in degrees.</summary>
        public double? BeamwidthDegrees;

        /// <summary>The body whose surface the antenna's station stands on, for a ground station, whose receiver sees through that body's atmosphere.</summary>
        public int? GroundBodyIndex;

        /// <summary>This antenna as it would be with its dish turned to look at whatever it is paired with.</summary>
        internal RaPlannedAntenna AimedAtAnyPeer()
        {
            var turned = (RaPlannedAntenna)MemberwiseClone();
            turned.Aim = RaAimKind.Untargeted;
            return turned;
        }
    }
}
