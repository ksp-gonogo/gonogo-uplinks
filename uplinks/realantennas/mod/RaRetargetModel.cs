using System;
using System.Collections.Generic;
using System.Linq;
using Sitrep.Contract;

namespace Gonogo.RealAntennasUplink
{
    /// <summary>
    /// What turning one craft's dishes could do, as the contact plan asks it: which
    /// dishes the craft has and what each is aimed at, whether a dish aimed at a
    /// peer would close the link, and whether this craft could receive from a peer
    /// with nothing turned.
    ///
    /// <para>Captured as plain data on the main thread and evaluated anywhere. The
    /// peer's antennas are read through a lookup the backend fills in the same
    /// capture pass and does not touch again, so a question about a peer is
    /// answered from the figures the capture saw.</para>
    /// </summary>
    public sealed class RaRetargetModel : IRetargetModel, IRetargetKnowledge
    {
        /// <summary>The coverage, in degrees, of an antenna that looks every way: the widest a beam can be.</summary>
        public const double OmniCoverageDegrees = 180.0;

        private readonly string _nodeId;
        private readonly IReadOnlyList<RaPlannedAntenna> _antennas;
        private readonly Func<string, IReadOnlyList<RaPlannedAntenna>?> _antennasOf;
        private readonly Func<string, bool> _allowed;
        private readonly Func<RaPlannedAntenna, string> _aimLabel;
        private readonly IReadOnlyList<RaOccluder> _occluders;
        private readonly RaLinkSide _side;
        private readonly Func<string, RaLinkSide?> _sideOf;
        private readonly Func<int, double?> _bodyRadius;
        private readonly int _minRelayTechLevel;

        /// <param name="nodeId">The craft this model answers for, as <c>"vessel:&lt;guid&gt;"</c>.</param>
        /// <param name="antennas">The craft's antennas as captured.</param>
        /// <param name="antennasOf">Any node's captured antennas by id, or null for a node the capture did not see.</param>
        /// <param name="allowed">Whether a node may turn a dish on its own, read when asked so an opt-out takes effect at once.</param>
        /// <param name="aimLabel">What an antenna's aim is called, in words.</param>
        /// <param name="occluders">The bodies whose warm discs add noise to a dish that sees them; none adds no body noise.</param>
        /// <param name="side">What this craft is: its body and whether it is a station, which an aim by direction needs.</param>
        /// <param name="sideOf">Any node's side by id, or null for a node the capture did not see.</param>
        /// <param name="bodyRadius">A body's radius in metres by its index, or null where it is not listed.</param>
        /// <param name="minRelayTechLevel">The antenna tech level RealAntennas needs on one end of a pairing between two craft; 0 gates nothing.</param>
        public RaRetargetModel(
            string nodeId,
            IReadOnlyList<RaPlannedAntenna> antennas,
            Func<string, IReadOnlyList<RaPlannedAntenna>?> antennasOf,
            Func<string, bool> allowed,
            Func<RaPlannedAntenna, string>? aimLabel = null,
            IReadOnlyList<RaOccluder>? occluders = null,
            RaLinkSide? side = null,
            Func<string, RaLinkSide?>? sideOf = null,
            Func<int, double?>? bodyRadius = null,
            int minRelayTechLevel = 0)
        {
            _occluders = occluders ?? new RaOccluder[0];
            _nodeId = nodeId ?? throw new ArgumentNullException(nameof(nodeId));
            _antennas = antennas ?? throw new ArgumentNullException(nameof(antennas));
            _antennasOf = antennasOf ?? throw new ArgumentNullException(nameof(antennasOf));
            _allowed = allowed ?? throw new ArgumentNullException(nameof(allowed));
            _aimLabel = aimLabel ?? DefaultLabel;
            _side = side ?? new RaLinkSide { NodeId = nodeId };
            _sideOf = sideOf ?? (id => new RaLinkSide { NodeId = id });
            _bodyRadius = bodyRadius ?? (_ => null);
            _minRelayTechLevel = minRelayTechLevel;
        }

        public bool AutoRetargetAllowed(string nodeId) =>
            string.Equals(nodeId, _nodeId, StringComparison.Ordinal) && _allowed(nodeId);

        public IReadOnlyList<DishAim> DishesOf(string nodeId)
        {
            if (!string.Equals(nodeId, _nodeId, StringComparison.Ordinal))
            {
                return new DishAim[0];
            }
            return _antennas
                .Where(a => a.Steerable && a.DishId != null)
                .Select(a => new DishAim(a.DishId!, _aimLabel(a)))
                .ToList();
        }

        /// <summary>
        /// Whether the link would close with this dish turned to look at the peer: RealAntennas'
        /// own link computation with only this dish on this end, tracking the peer, against the
        /// peer's antennas as they are, the margin being the headroom in decibels at the slowest
        /// rate both run, positive where it closes. A dish this craft does not have is no turn,
        /// and answers no pairing. Where the peer's antennas, its side, an aim or a body's
        /// temperature are not known the answer is not known: <see cref="MarginIfAimedAtKnown"/>
        /// says so, and the plan reads that before this.
        /// </summary>
        public double MarginIfAimedAt(string dishId, string peerId, double ut, Sitrep.Contract.Vector3d dish, Sitrep.Contract.Vector3d peer, IContactPositions positions)
        {
            var mine = _antennas.FirstOrDefault(a => string.Equals(a.DishId, dishId, StringComparison.Ordinal));
            if (mine == null || !mine.Steerable)
            {
                return RaLiveLinkModel.NoPairing;
            }
            var outcome = Aimed(mine, peerId, ut, dish, peer, positions, out var known);
            return known && outcome != null ? RaLiveLinkModel.Margin(outcome.Value) : RaLiveLinkModel.NoPairing;
        }

        public bool MarginIfAimedAtKnown(string dishId, string peerId, double ut, Sitrep.Contract.Vector3d dish, Sitrep.Contract.Vector3d peer, IContactPositions positions)
        {
            var mine = _antennas.FirstOrDefault(a => string.Equals(a.DishId, dishId, StringComparison.Ordinal));
            if (mine == null || !mine.Steerable)
            {
                return true;
            }
            Aimed(mine, peerId, ut, dish, peer, positions, out var known);
            return known;
        }

        private RaLinkOutcome? Aimed(RaPlannedAntenna mine, string peerId, double ut, Sitrep.Contract.Vector3d dish, Sitrep.Contract.Vector3d peer, IContactPositions positions, out bool known)
        {
            known = false;
            var theirs = _antennasOf(peerId);
            var peerSide = _sideOf(peerId);
            if (theirs == null || theirs.Count == 0 || peerSide == null)
            {
                return null;
            }
            return RaLiveLinkSolve.Run(
                new[] { mine.AimedAtAnyPeer() }, _side, theirs, peerSide, _minRelayTechLevel, _occluders, _bodyRadius, ut, dish, peer, positions, out known);
        }

        /// <summary>
        /// How much of its beam this craft has left, in degrees, for the best of its antennas
        /// to cover the node as it is aimed now: an omni, or a dish with no target, covers every
        /// way, and a dish covers it by its beamwidth less the angle between its aim and the
        /// node. Positive where the node is covered. Asked of the peer's own model. Where an aim
        /// cannot be placed, or a beamwidth was not read, that antenna says nothing, and the
        /// answer is not known unless another antenna already covers the node.
        /// </summary>
        public double PeerReceiveMargin(string peerId, string nodeId, double ut, Sitrep.Contract.Vector3d peer, Sitrep.Contract.Vector3d node, IContactPositions positions) =>
            Coverage(peerId, nodeId, ut, peer, node, positions, out var known) is double margin && known ? margin : RaLiveLinkModel.NoPairing;

        public bool PeerReceiveKnown(string peerId, string nodeId, double ut, Sitrep.Contract.Vector3d peer, Sitrep.Contract.Vector3d node, IContactPositions positions)
        {
            Coverage(peerId, nodeId, ut, peer, node, positions, out var known);
            return known;
        }

        private double? Coverage(string peerId, string nodeId, double ut, Sitrep.Contract.Vector3d peer, Sitrep.Contract.Vector3d node, IContactPositions positions, out bool known)
        {
            known = true;
            if (!string.Equals(peerId, _nodeId, StringComparison.Ordinal))
            {
                return RaLiveLinkModel.NoPairing;
            }
            var frames = new RaPlanFrames(positions, _bodyRadius);
            var self = new RaD3(peer.X, peer.Y, peer.Z);
            var toNode = new RaD3(node.X, node.Y, node.Z) - self;
            double? best = null;
            var unsaid = false;
            foreach (var b in _antennas)
            {
                if (!b.Steerable || b.Aim == RaAimKind.Untargeted)
                {
                    best = OmniCoverageDegrees;
                    break;
                }
                var width = b.BeamwidthDegrees ?? (b.BeamwidthRadians == null ? (double?)null : b.BeamwidthRadians.Value * (180.0 / Math.PI));
                var aim = b.Aim == RaAimKind.Unplaced ? null : RaAim.ToTarget(b, _side.NodeId, _side.BodyIndex, self, ut, frames);
                if (width == null || aim == null)
                {
                    unsaid = true;
                    continue;
                }
                var margin = width.Value - RaPrecompute.Angle2(aim.Value, toNode);
                if (best == null || margin > best.Value)
                {
                    best = margin;
                }
            }
            known = !unsaid || (best != null && best.Value > 0.0);
            return best ?? RaLiveLinkModel.NoPairing;
        }

        private static string DefaultLabel(RaPlannedAntenna antenna) => antenna.AimLabel ?? antenna.Aim switch
        {
            RaAimKind.Vessel => antenna.AimNodeId ?? "a craft",
            RaAimKind.BodyCentre => antenna.AimBodyIndex == null ? "a body" : "body " + antenna.AimBodyIndex.Value,
            _ => "no target",
        };
    }
}
