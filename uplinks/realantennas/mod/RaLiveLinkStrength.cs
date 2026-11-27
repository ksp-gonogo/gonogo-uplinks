using System;
using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>
    /// One pair's strength under RealAntennas at an instant, from RealAntennas' own link
    /// computation with both ends placed: the lesser of the two directions' rate-ladder
    /// metrics, 0 where the pair does not link, and the hop's facts in the bag
    /// <c>comms.path</c> carries. It works both ends out from where they are, which a
    /// separation alone cannot.
    ///
    /// <para>Asked with a separation and no positions it has no strength to give, which
    /// is a NaN strength, the "hop has none" the path reads as not known, never a
    /// strength made up from a separation.</para>
    /// </summary>
    public sealed class RaLiveLinkStrength : IPersistableLinkStrength, IPointedLinkStrength
    {
        /// <summary>The key the hop's facts go under, the comms provider's own id.</summary>
        public const string ProviderId = "realantennas";

        /// <summary>Names the layout <see cref="Describe"/> writes.</summary>
        public const string Model = "realantennas.linkStrength.v2";

        private readonly IReadOnlyList<RaPlannedAntenna> _from;
        private readonly IReadOnlyList<RaPlannedAntenna> _to;
        private readonly RaLinkSide _fromSide;
        private readonly RaLinkSide _toSide;
        private readonly int _minRelayTechLevel;
        private readonly IReadOnlyList<RaOccluder> _occluders;
        private readonly Func<int, double?> _bodyRadius;
        private readonly bool _bodiesNotCaptured;

        /// <param name="bodiesNotCaptured">True for a strength read from a layout that kept no bodies, whose noise from them is not known until the pair is heard again.</param>
        public RaLiveLinkStrength(
            IReadOnlyList<RaPlannedAntenna> from,
            IReadOnlyList<RaPlannedAntenna> to,
            RaLinkSide fromSide,
            RaLinkSide toSide,
            int minRelayTechLevel,
            IReadOnlyList<RaOccluder> occluders,
            Func<int, double?> bodyRadius,
            bool bodiesNotCaptured = false)
        {
            _bodiesNotCaptured = bodiesNotCaptured;
            _from = from ?? throw new ArgumentNullException(nameof(from));
            _to = to ?? throw new ArgumentNullException(nameof(to));
            _fromSide = fromSide;
            _toSide = toSide;
            _minRelayTechLevel = minRelayTechLevel;
            _occluders = occluders ?? new RaOccluder[0];
            _bodyRadius = bodyRadius ?? (_ => null);
        }

        public string ModelId => Model;

        /// <summary>The least of the hops, and 0 for none: a path carries the rate of its slowest link.</summary>
        public static double Weakest(IReadOnlyList<double> hopStrengths)
        {
            var least = double.PositiveInfinity;
            foreach (var strength in hopStrengths)
            {
                least = Math.Min(least, strength);
            }

            return double.IsPositiveInfinity(least) ? 0.0 : least;
        }

        /// <summary>No strength: a separation does not say where either dish points or what is in the way.</summary>
        public ContactHopFacts FactsAt(double ut, double separationMeters) =>
            new ContactHopFacts(double.NaN, SignalQuantity.DataRateHeadroom, null);

        public ContactHopFacts FactsAt(double ut, double separationMeters, ContactHopGeometry geometry)
        {
            if (_bodiesNotCaptured)
            {
                return new ContactHopFacts(double.NaN, SignalQuantity.DataRateHeadroom, null);
            }

            var outcome = RaLiveLinkSolve.Run(
                _from, _fromSide, _to, _toSide, _minRelayTechLevel, _occluders, _bodyRadius, ut, geometry.From, geometry.To, geometry.Positions, out var known);
            if (!known || outcome == null)
            {
                return new ContactHopFacts(double.NaN, SignalQuantity.DataRateHeadroom, null);
            }

            var worth = outcome.Value;
            var strength = worth.Connected ? Math.Min(worth.Forward.Metric, worth.Reverse.Metric) : 0.0;
            return new ContactHopFacts(strength, SignalQuantity.DataRateHeadroom, worth.Connected ? Extensions(worth) : null);
        }

        private Dictionary<string, object?>? Extensions(RaLinkOutcome worth)
        {
            var tx = Planned(_from, worth.Forward.Tx);
            if (tx == null)
            {
                return null;
            }

            var rx = Planned(_to, worth.Forward.Rx);
            return new Dictionary<string, object?>
            {
                [ProviderId] = new Dictionary<string, object?>
                {
                    ["band"] = tx.Band,
                    ["techLevel"] = tx.TechLevel,
                    ["modulationBits"] = tx.ModulationBits,
                    ["encoder"] = tx.EncoderName,
                    ["codingRate"] = tx.CodingRate,
                    ["requiredEbN0"] = rx?.RequiredEbN0Db,
                    ["beamwidth"] = tx.BeamwidthDegrees ?? (tx.BeamwidthRadians == null ? (double?)null : tx.BeamwidthRadians.Value * (180.0 / Math.PI)),
                    ["powerDrawEc"] = tx.PowerDrawEc,
                    ["reverseBitsPerSec"] = (double)worth.Reverse.DataRate,
                },
            };
        }

        private static RaPlannedAntenna? Planned(IReadOnlyList<RaPlannedAntenna> antennas, RaLinkAntenna? chosen)
        {
            if (chosen == null)
            {
                return null;
            }

            foreach (var a in antennas)
            {
                if (a.Id == chosen.Id)
                {
                    return a;
                }
            }

            return null;
        }

        public Dictionary<string, object?> Describe()
        {
            var link = new RaLiveLinkModel(_from, _to, _fromSide, _toSide, _minRelayTechLevel, _occluders, _bodyRadius).Describe();
            link["bodiesNotCaptured"] = _bodiesNotCaptured;
            return link;
        }

        /// <summary>
        /// The strength <see cref="Describe"/> described, read from this layout or from
        /// the earlier one (<see cref="RaEarlierLayouts.LinkStrength"/>), or null for data this
        /// build did not write. The earlier layout kept the antennas alone, so a strength
        /// read from it has no strength to give until the pair is heard again.
        /// </summary>
        public static RaLiveLinkStrength? From(string modelId, IReadOnlyDictionary<string, object?> data, Func<int, double?> bodyRadius)
        {
            if (modelId == RaEarlierLayouts.LinkStrength)
            {
                var earlier = RaEarlierLayouts.ReadLinkStrength(data);
                if (earlier == null)
                {
                    return null;
                }

                var fromAntennas = earlier.Value.From;
                var toAntennas = earlier.Value.To;

                foreach (var antenna in fromAntennas)
                {
                    RaLinkInputs.RestoreBeamwidth(antenna);
                }

                foreach (var antenna in toAntennas)
                {
                    RaLinkInputs.RestoreBeamwidth(antenna);
                }

                return new RaLiveLinkStrength(
                    fromAntennas, toAntennas, new RaLinkSide { Restored = true }, new RaLinkSide { Restored = true }, 0, new RaOccluder[0], bodyRadius, bodiesNotCaptured: true);
            }

            if (modelId != Model)
            {
                return null;
            }

            var link = RaLiveLinkModel.From(RaLiveLinkModel.Model, data, bodyRadius);
            if (link == null)
            {
                return null;
            }

            var strength = link.AsStrength();
            return data.TryGetValue("bodiesNotCaptured", out var flag) && flag is bool not && not ? strength.WithBodiesNotCaptured() : strength;
        }

        internal RaLiveLinkStrength WithBodiesNotCaptured() =>
            new RaLiveLinkStrength(_from, _to, _fromSide, _toSide, _minRelayTechLevel, _occluders, _bodyRadius, bodiesNotCaptured: true);
    }
}
