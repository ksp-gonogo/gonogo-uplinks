using System;
using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>
    /// The contact plan's positions as <see cref="IRaPlanFrames"/>: where nodes and bodies
    /// are, how the elected provider turns each body, and how a craft moves. Each answer
    /// is null where the plan does not know it.
    /// </summary>
    public sealed class RaPlanFrames : IRaPlanFrames
    {
        private readonly IContactPositions _positions;
        private readonly Func<int, double?> _bodyRadius;

        /// <param name="positions">The plan's positions; a plan that also answers <see cref="IContactFrames"/> gives orientation and velocity.</param>
        /// <param name="bodyRadius">A body's radius in metres, by its index, or null where it is not listed.</param>
        public RaPlanFrames(IContactPositions positions, Func<int, double?> bodyRadius)
        {
            _positions = positions ?? throw new ArgumentNullException(nameof(positions));
            _bodyRadius = bodyRadius ?? throw new ArgumentNullException(nameof(bodyRadius));
        }

        public RaD3? NodeAt(string nodeId, double ut) => _positions.NodeAt(nodeId, ut) is { } p ? Of(p) : (RaD3?)null;

        public RaD3 BodyAt(int bodyIndex, double ut) => Of(_positions.BodyAt(bodyIndex, ut));

        public RaD3? NodeVelocityAt(string nodeId, double ut) =>
            (_positions as IContactFrames)?.NodeVelocityAt(nodeId, ut) is { } v ? Of(v) : (RaD3?)null;

        public RaD3? SurfacePointAt(int bodyIndex, double latitude, double longitude, double altitude, double ut)
        {
            if (!((_positions as IContactFrames)?.BodyOrientationAt(bodyIndex, ut) is { } turn) || !(_bodyRadius(bodyIndex) is double radius))
            {
                return null;
            }

            var lat = latitude * (Math.PI / 180.0);
            var lon = longitude * (Math.PI / 180.0);
            var fixedOnBody = new RaD3(Math.Cos(lat) * Math.Cos(lon), Math.Cos(lat) * Math.Sin(lon), Math.Sin(lat)) * (radius + altitude);
            return BodyAt(bodyIndex, ut) + Turn(turn, fixedOnBody);
        }

        public RaD3? NorthPoleAt(int bodyIndex, double ut) =>
            (_positions as IContactFrames)?.BodyOrientationAt(bodyIndex, ut) is { } turn ? Turn(turn, new RaD3(0, 0, 1)) : (RaD3?)null;

        private static RaD3 Of(Sitrep.Contract.Vector3d v) => new RaD3(v.X, v.Y, v.Z);

        /// <summary><paramref name="v"/> turned to <c>q v q*</c>.</summary>
        private static RaD3 Turn(Rotation q, RaD3 v)
        {
            var tx = 2.0 * ((q.Y * v.Z) - (q.Z * v.Y));
            var ty = 2.0 * ((q.Z * v.X) - (q.X * v.Z));
            var tz = 2.0 * ((q.X * v.Y) - (q.Y * v.X));
            return new RaD3(
                v.X + (q.W * tx) + ((q.Y * tz) - (q.Z * ty)),
                v.Y + (q.W * ty) + ((q.Z * tx) - (q.X * tz)),
                v.Z + (q.W * tz) + ((q.X * ty) - (q.Y * tx)));
        }
    }

    /// <summary>
    /// A pair's link under RealAntennas, from every figure RealAntennas' own link
    /// computation reads (<see cref="RaPrecompute.Link"/>), at the instants the plan asks.
    /// Its margin is the headroom, in decibels, of the best pairing at the slowest rate
    /// both ends run, the lesser of the two directions, with its sign forced to agree with
    /// whether RealAntennas links the pair, because the plan reads only the sign and the
    /// continuity. It says it does not know where an aim cannot be placed, a figure is
    /// missing, or a restored earlier layout leaves a body's noise in question.
    /// </summary>
    public sealed class RaLiveLinkModel : IAttributedContactLinkModel, IContactLinkKnowledge, IPersistableContactLinkModel
    {
        /// <summary>The margin's size when RealAntennas links the pair by less than this, so its sign still says so.</summary>
        public const double SmallestMargin = 1e-6;

        /// <summary>The margin of a pair with no pairing that can close at all.</summary>
        public const double NoPairing = -1.0;

        /// <summary>Names the layout <see cref="Describe"/> writes.</summary>
        public const string Model = "realantennas.contactLink.v2";

        private readonly IReadOnlyList<RaPlannedAntenna> _from;
        private readonly IReadOnlyList<RaPlannedAntenna> _to;
        private readonly RaLinkSide _fromSide;
        private readonly RaLinkSide _toSide;
        private readonly int _minRelayTechLevel;
        private readonly IReadOnlyList<RaOccluder> _occluders;
        private readonly Func<int, double?> _bodyRadius;

        public RaLiveLinkModel(
            IReadOnlyList<RaPlannedAntenna> from,
            IReadOnlyList<RaPlannedAntenna> to,
            RaLinkSide fromSide,
            RaLinkSide toSide,
            int minRelayTechLevel,
            IReadOnlyList<RaOccluder> occluders,
            Func<int, double?> bodyRadius)
        {
            _from = from ?? throw new ArgumentNullException(nameof(from));
            _to = to ?? throw new ArgumentNullException(nameof(to));
            _fromSide = fromSide;
            _toSide = toSide;
            _minRelayTechLevel = minRelayTechLevel;
            _occluders = occluders ?? new RaOccluder[0];
            _bodyRadius = bodyRadius ?? (_ => null);
        }

        public string ModelId => Model;

        /// <summary>This pair's strength, from the same data.</summary>
        internal RaLiveLinkStrength AsStrength() => new RaLiveLinkStrength(_from, _to, _fromSide, _toSide, _minRelayTechLevel, _occluders, _bodyRadius);

        public double MarginAt(double ut, Sitrep.Contract.Vector3d from, Sitrep.Contract.Vector3d to, IContactPositions positions)
        {
            var outcome = Solve(ut, from, to, positions, out var known);
            if (!known || outcome == null)
            {
                return NoPairing;
            }

            return Margin(outcome.Value);
        }

        public bool KnownAt(double ut, Sitrep.Contract.Vector3d from, Sitrep.Contract.Vector3d to, IContactPositions positions)
        {
            Solve(ut, from, to, positions, out var known);
            return known;
        }

        public DishPair DishesAt(double ut, Sitrep.Contract.Vector3d from, Sitrep.Contract.Vector3d to, IContactPositions positions)
        {
            var outcome = Solve(ut, from, to, positions, out var known);
            if (!known || outcome == null || outcome.Value.Forward.Tx == null || outcome.Value.Forward.Rx == null)
            {
                return default;
            }

            var a = Planned(_from, outcome.Value.Forward.Tx);
            var b = Planned(_to, outcome.Value.Forward.Rx);
            return new DishPair(a?.Steerable == true ? a.DishId : null, b?.Steerable == true ? b.DishId : null);
        }

        /// <summary>The sign-forced headroom of an outcome, in decibels.</summary>
        public static double Margin(RaLinkOutcome outcome)
        {
            var forward = outcome.Forward.HeadroomDb;
            var reverse = outcome.Reverse.HeadroomDb;
            if (forward == null || reverse == null)
            {
                return outcome.Connected ? 1.0 : NoPairing;
            }

            var least = Math.Min(forward.Value, reverse.Value);
            return outcome.Connected ? Math.Max(least, SmallestMargin) : Math.Min(least, -SmallestMargin);
        }

        private static RaPlannedAntenna? Planned(IReadOnlyList<RaPlannedAntenna> antennas, RaLinkAntenna chosen)
        {
            foreach (var a in antennas)
            {
                if (a.Id == chosen.Id)
                {
                    return a;
                }
            }

            return null;
        }

        private RaLinkOutcome? Solve(double ut, Sitrep.Contract.Vector3d from, Sitrep.Contract.Vector3d to, IContactPositions positions, out bool known) =>
            RaLiveLinkSolve.Run(_from, _fromSide, _to, _toSide, _minRelayTechLevel, _occluders, _bodyRadius, ut, from, to, positions, out known);

        public Dictionary<string, object?> Describe()
        {
            var occluders = new List<object?>(_occluders.Count);
            foreach (var body in _occluders)
            {
                occluders.Add(new Dictionary<string, object?>
                {
                    ["bodyIndex"] = (double)body.BodyIndex,
                    ["radiusMeters"] = body.RadiusMeters,
                    ["temperatureKelvin"] = body.TemperatureKelvin,
                    ["isStar"] = body.IsStar,
                    ["temperatureInQuestion"] = body.TemperatureInQuestion,
                    ["thermal"] = body.Thermal == null ? null : RaThermalData.Of(body.Thermal),
                });
            }

            return new Dictionary<string, object?>
            {
                ["from"] = RaPlannedAntennaData.Of(_from),
                ["to"] = RaPlannedAntennaData.Of(_to),
                ["fromSide"] = _fromSide.Describe(),
                ["toSide"] = _toSide.Describe(),
                ["minRelayTechLevel"] = (double)_minRelayTechLevel,
                ["occluders"] = occluders,
            };
        }

        /// <summary>
        /// The model <see cref="Describe"/> described, read from this layout or from the
        /// earlier one (<see cref="RaEarlierLayouts.ContactLink"/>), or null for data this build
        /// did not write. An earlier layout has no side facts beyond whether an end is a
        /// station, so a restored one is not known wherever it would need where a craft
        /// is or how it moves, and its bodies' temperatures are in question until the
        /// craft is heard again.
        /// </summary>
        public static RaLiveLinkModel? From(string modelId, IReadOnlyDictionary<string, object?> data, Func<int, double?> bodyRadius)
        {
            if (modelId == RaEarlierLayouts.ContactLink)
            {
                return FromEarlier(data, bodyRadius);
            }

            if (modelId != Model)
            {
                return null;
            }

            data.TryGetValue("from", out var from);
            data.TryGetValue("to", out var to);
            var fromAntennas = RaPlannedAntennaData.From(from);
            var toAntennas = RaPlannedAntennaData.From(to);
            if (fromAntennas == null || toAntennas == null
                || !(data.TryGetValue("fromSide", out var fs) && RaLinkSide.From(fs) is { } fromSide)
                || !(data.TryGetValue("toSide", out var ts) && RaLinkSide.From(ts) is { } toSide)
                || !(data.TryGetValue("minRelayTechLevel", out var minRelay) && minRelay is double min)
                || !(data.TryGetValue("occluders", out var listed) && listed is List<object?> items))
            {
                return null;
            }

            var occluders = new List<RaOccluder>(items.Count);
            foreach (var item in items)
            {
                if (!(item is Dictionary<string, object?> body)
                    || !(body.TryGetValue("bodyIndex", out var index) && index is double bodyIndex)
                    || !(body.TryGetValue("radiusMeters", out var radius) && radius is double radiusMeters)
                    || !(body.TryGetValue("temperatureKelvin", out var temperature) && temperature is double temperatureKelvin)
                    || !(body.TryGetValue("isStar", out var star) && star is bool isStar)
                    || !(body.TryGetValue("temperatureInQuestion", out var question) && question is bool inQuestion))
                {
                    return null;
                }

                body.TryGetValue("thermal", out var thermal);
                occluders.Add(new RaOccluder
                {
                    BodyIndex = (int)bodyIndex,
                    RadiusMeters = radiusMeters,
                    TemperatureKelvin = temperatureKelvin,
                    IsStar = isStar,
                    TemperatureInQuestion = inQuestion,
                    Thermal = RaThermalData.From(thermal),
                });
            }

            return new RaLiveLinkModel(fromAntennas, toAntennas, fromSide, toSide, (int)min, occluders, bodyRadius);
        }

        private static RaLiveLinkModel? FromEarlier(IReadOnlyDictionary<string, object?> data, Func<int, double?> bodyRadius)
        {
            var earlier = RaEarlierLayouts.ReadContactLink(data);
            if (earlier == null)
            {
                return null;
            }

            foreach (var occluder in earlier.Occluders)
            {
                occluder.TemperatureInQuestion = !occluder.IsStar;
            }

            foreach (var a in earlier.From)
            {
                RaLinkInputs.RestoreBeamwidth(a);
            }

            foreach (var a in earlier.To)
            {
                RaLinkInputs.RestoreBeamwidth(a);
            }

            return new RaLiveLinkModel(
                earlier.From,
                earlier.To,
                new RaLinkSide { IsHome = earlier.FromIsHome, Restored = true },
                new RaLinkSide { IsHome = earlier.ToIsHome, Restored = true },
                earlier.MinRelayTechLevel,
                earlier.Occluders,
                bodyRadius);
        }
    }

    /// <summary>What a link model needs of one end beyond its antennas: who it is, where it is, and whether it is a station.</summary>
    public sealed class RaLinkSide
    {
        /// <summary>A ground station, which is a destination and is never relay-gated.</summary>
        public bool IsHome;

        /// <summary>The craft's id in the plan, as <c>"vessel:&lt;guid&gt;"</c>, which its velocity is read by. Null for a station.</summary>
        public string? NodeId;

        /// <summary>The body a craft orbits or a station stands on, by index.</summary>
        public int? BodyIndex;

        /// <summary>Read back from a layout that did not keep the figures above, so the aims that need them are not known.</summary>
        public bool Restored;

        internal Dictionary<string, object?> Describe() => new Dictionary<string, object?>
        {
            ["isHome"] = IsHome,
            ["nodeId"] = NodeId,
            ["bodyIndex"] = BodyIndex == null ? null : (object)(double)BodyIndex.Value,
            ["restored"] = Restored,
        };

        internal static RaLinkSide? From(object? data) =>
            data is Dictionary<string, object?> map && map.TryGetValue("isHome", out var home) && home is bool isHome
                ? new RaLinkSide
                {
                    IsHome = isHome,
                    NodeId = map.TryGetValue("nodeId", out var id) ? id as string : null,
                    BodyIndex = map.TryGetValue("bodyIndex", out var body) && body is double b ? (int)b : (int?)null,
                    Restored = map.TryGetValue("restored", out var r) && r is bool restored && restored,
                }
                : null;
    }

    /// <summary>Turns captured antennas and bodies into the ends and occluders <see cref="RaPrecompute.Link"/> reads.</summary>
    internal static class RaLinkInputs
    {
        /// <summary>The captured beamwidth in radians, back as the degrees RealAntennas holds, for a layout that kept only radians.</summary>
        internal static void RestoreBeamwidth(RaPlannedAntenna a)
        {
            if (a.BeamwidthDegrees == null && a.BeamwidthRadians != null)
            {
                a.BeamwidthDegrees = a.BeamwidthRadians.Value * (180.0 / Math.PI);
            }
        }

        /// <summary>One end of the link, or null where something it needs is not known.</summary>
        internal static RaLinkEnd? End(
            IReadOnlyList<RaPlannedAntenna> antennas, RaLinkSide side, double ut, RaD3 position, IRaPlanFrames frames)
        {
            var end = new RaLinkEnd { Position = position, IsGroundStation = side.IsHome, CanComm = true };
            var groundBody = default(int?);
            foreach (var a in antennas)
            {
                if (a.GroundBodyIndex != null)
                {
                    groundBody = a.GroundBodyIndex;
                }
            }

            if (side.IsHome)
            {
                var body = groundBody ?? side.BodyIndex;
                if (body == null)
                {
                    return null;
                }

                var up = position - frames.BodyAt(body.Value, ut);
                var length = Math.Sqrt((up.X * up.X) + (up.Y * up.Y) + (up.Z * up.Z));
                if (!(length > 0.0))
                {
                    return null;
                }

                end.SurfaceNormal = up * (1.0 / length);
            }

            foreach (var a in antennas)
            {
                if (!(Antenna(a) is { } figures))
                {
                    return null;
                }

                if (a.Aim == RaAimKind.Unplaced)
                {
                    return null;
                }

                if (side.Restored && (a.Aim == RaAimKind.AzimuthElevation || a.Aim == RaAimKind.OrbitRelative || a.Aim == RaAimKind.SurfacePoint))
                {
                    return null;
                }

                var aimed = RaAim.ToTarget(a, side.NodeId, side.BodyIndex ?? groundBody, position, ut, frames);
                if (aimed == null)
                {
                    return null;
                }

                end.Antennas.Add((figures, aimed.Value));
            }

            return end;
        }

        /// <summary>The antenna as RealAntennas' link computation reads it, or null where a figure it needs was not read.</summary>
        private static RaLinkAntenna? Antenna(RaPlannedAntenna a)
        {
            var ebN0 = a.EncoderRequiredEbN0Db ?? a.RequiredEbN0Db;
            if (a.Band == null || a.TxPowerDbm == null || a.GainDbi == null || a.FrequencyHz == null || a.SymbolRateHz == null
                || a.MinSymbolRateHz == null || a.ModulationBits == null || a.CodingRate == null || ebN0 == null || a.NoiseTemperatureKelvin == null
                || a.EncoderTechLevel == null)
            {
                return null;
            }

            var gain = (float)a.GainDbi.Value;
            var beamwidth = a.BeamwidthDegrees ?? (a.BeamwidthRadians == null ? (double?)null : a.BeamwidthRadians.Value * (180.0 / Math.PI));
            return new RaLinkAntenna
            {
                Id = a.Id,
                Band = a.Band,
                TxPower = (float)a.TxPowerDbm.Value,
                Frequency = (float)a.FrequencyHz.Value,
                Gain = gain,
                Beamwidth = beamwidth == null ? RaPrecompute.Beamwidth(gain) : (float)beamwidth.Value,
                IsTracking = a.Steerable && a.Aim == RaAimKind.Untargeted,
                MicrowaveTemp = (float)a.NoiseTemperatureKelvin.Value,
                TechLevel = a.TechLevel,
                EncoderTechLevel = a.EncoderTechLevel.Value,
                CodingRate = (float)a.CodingRate.Value,
                RequiredEbN0 = (float)ebN0.Value,
                MaxSymbolRate = (float)a.SymbolRateHz.Value,
                MinSymbolRate = (float)a.MinSymbolRateHz.Value,
                ModulationBits = a.ModulationBits.Value,
            };
        }

        /// <summary>Every body as RealAntennas holds it for noise, or null where a body's temperature is in question.</summary>
        internal static List<RaOccluderFacts>? Occluders(IReadOnlyList<RaOccluder> occluders, IRaPlanFrames frames, double ut)
        {
            var facts = new List<RaOccluderFacts>(occluders.Count);
            RaD3? sun = null;
            foreach (var o in occluders)
            {
                if (o.IsStar)
                {
                    sun = frames.BodyAt(o.BodyIndex, ut);
                    break;
                }
            }

            foreach (var o in occluders)
            {
                if (o.TemperatureInQuestion)
                {
                    return null;
                }

                var position = frames.BodyAt(o.BodyIndex, ut);
                var temperature = (float)o.TemperatureKelvin;
                if (o.Thermal != null)
                {
                    /* An airless body's temperature follows its distance to the Sun; one with air, and the Sun, do not. */
                    if (!o.Thermal.HasAtmosphere && sun == null)
                    {
                        return null;
                    }

                    var apart = sun == null ? new RaD3(0, 0, 0) : position - sun.Value;
                    temperature = RaBodyTemperature.BaseTemperature(o.Thermal, (apart.X * apart.X) + (apart.Y * apart.Y) + (apart.Z * apart.Z));
                }

                facts.Add(new RaOccluderFacts(position, (float)o.RadiusMeters, temperature, o.IsStar));
            }

            return facts;
        }
    }
}

namespace Gonogo.RealAntennasUplink
{
    /// <summary>The one place a planned pair becomes RealAntennas' own link at an instant, for the contact model and the hop strength alike.</summary>
    internal static class RaLiveLinkSolve
    {
        internal static RaLinkOutcome? Run(
            IReadOnlyList<RaPlannedAntenna> fromAntennas,
            RaLinkSide fromSide,
            IReadOnlyList<RaPlannedAntenna> toAntennas,
            RaLinkSide toSide,
            int minRelayTechLevel,
            IReadOnlyList<RaOccluder> occluders,
            Func<int, double?> bodyRadius,
            double ut,
            Sitrep.Contract.Vector3d from,
            Sitrep.Contract.Vector3d to,
            IContactPositions positions,
            out bool known)
        {
            known = false;
            var frames = new RaPlanFrames(positions, bodyRadius);
            var a = RaLinkInputs.End(fromAntennas, fromSide, ut, new RaD3(from.X, from.Y, from.Z), frames);
            var b = RaLinkInputs.End(toAntennas, toSide, ut, new RaD3(to.X, to.Y, to.Z), frames);
            if (a == null || b == null)
            {
                return null;
            }

            var facts = RaLinkInputs.Occluders(occluders, frames, ut);
            if (facts == null)
            {
                return null;
            }

            known = true;
            /*
             * RealAntennas admits a craft to a route only through an antenna at or above the
             * relay minimum, unless the craft is the destination: a pairing between two
             * craft carries traffic when either antenna clears it. An antenna whose tech
             * level was not read is not gated.
             */
            var gated = minRelayTechLevel > 0 && !fromSide.IsHome && !toSide.IsHome;
            return RaPrecompute.Link(
                a,
                b,
                facts,
                gated
                    ? (tx, rx) => tx.TechLevel == null || rx.TechLevel == null || Math.Max(tx.TechLevel.Value, rx.TechLevel.Value) >= minRelayTechLevel
                    : (Func<RaLinkAntenna, RaLinkAntenna, bool>?)null);
        }
    }
}

namespace Gonogo.RealAntennasUplink
{
    /// <summary>A body's thermal figures as the plain data a save keeps, every number a double.</summary>
    internal static class RaThermalData
    {
        internal static Dictionary<string, object?> Of(RaBodyThermal t) => new Dictionary<string, object?>
        {
            ["isSun"] = t.IsSun,
            ["hasAtmosphere"] = t.HasAtmosphere,
            ["atmosphereTemperature"] = t.AtmosphereTemperature,
            ["albedo"] = t.Albedo,
            ["coreTemperatureOffset"] = t.CoreTemperatureOffset,
            ["solarLuminosity"] = t.SolarLuminosity,
            ["stefanBoltzmann"] = t.StefanBoltzmann,
        };

        internal static RaBodyThermal? From(object? data)
        {
            if (!(data is Dictionary<string, object?> map)
                || !(map.TryGetValue("isSun", out var sun) && sun is bool isSun)
                || !(map.TryGetValue("hasAtmosphere", out var air) && air is bool hasAtmosphere)
                || !(map.TryGetValue("atmosphereTemperature", out var t) && t is double atmosphereTemperature)
                || !(map.TryGetValue("albedo", out var a) && a is double albedo)
                || !(map.TryGetValue("coreTemperatureOffset", out var c) && c is double offset)
                || !(map.TryGetValue("solarLuminosity", out var l) && l is double luminosity)
                || !(map.TryGetValue("stefanBoltzmann", out var s) && s is double stefan))
            {
                return null;
            }

            return new RaBodyThermal
            {
                IsSun = isSun,
                HasAtmosphere = hasAtmosphere,
                AtmosphereTemperature = atmosphereTemperature,
                Albedo = albedo,
                CoreTemperatureOffset = offset,
                SolarLuminosity = luminosity,
                StefanBoltzmann = stefan,
            };
        }
    }
}
