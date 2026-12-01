using System;
using System.Collections.Generic;
using Sitrep.Contract;

namespace GonogoPrincipiaUplink
{
    /// <summary>
    /// The propagation provider for an install whose physics is n-body: it states
    /// that trajectories here are integrated, and forwards every closed-form
    /// question to the two-body solver it displaced.
    ///
    /// <para><b>What it adds is one fact, and that fact is the whole point.</b>
    /// Nothing in core is allowed to know which physics mod is installed, so
    /// nothing in core can say whether a craft's published elements are the path it
    /// flies or merely the conic tangent to it at this instant. Under stock physics
    /// they are the path; under n-body physics they are the tangent, and a client
    /// drawing a closed ellipse from them draws a curve the craft will not fly.
    /// This Uplink knows which install it is in, so this is where the fact can be
    /// stated, and <see cref="IIntegratedTrajectorySource"/> is how a provider
    /// states it.</para>
    ///
    /// <para><b>It answers one question of its own, and that question is the
    /// horizon.</b> <see cref="CanPropagate"/> takes a window because a provider that
    /// integrates has a limit and the interface is where it states one. Forwarding it
    /// answered "yes, always", which left core applying a fixed fraction of a cycle
    /// to every craft in the save; that fraction was measured five times too long for
    /// the worst craft in a live one. So this member is computed here, from the force
    /// model this Uplink already publishes, and everything else still forwards.
    /// <see cref="PrincipiaHorizonBound"/> holds the arithmetic and the rig
    /// measurements behind its constants.</para>
    ///
    /// <para><b>Why the rest forwards rather than integrates.</b> The conic answers a
    /// caller asks for through this interface are the osculating state the game is
    /// holding right now, propagated in the frame it was asked about: where a body
    /// is, how long a revolution takes, when two craft next pass closest. The
    /// producer's trajectory exports either write to the plugin the player is flying
    /// or abort the process on state we do not control, so there is nothing in the
    /// game process to forward them to. The integrated answer is
    /// <see cref="PropagateFromState"/>, which runs a private copy of the producer's
    /// build that is never the player's plugin. Carrying a second copy of two-body motion in here to answer
    /// the rest would be the duplication the propagation seam exists to prevent, which
    /// is why the displaced solver arrives as a constructor argument.</para>
    ///
    /// <para><b>Registered whether or not a force model could be read.</b> Whether
    /// trajectories are integrated is a property of the install, and it does not
    /// stop being true because a gravity-model config is missing. Withholding this
    /// registration when the model is absent would publish closed-form elements
    /// with no complaint attached, which is precisely the reading that made a dead
    /// feature look like a working one. Registered, the horizon says integrated,
    /// and the missing model leaves every bound unstated rather than
    /// withdrawing the provider.</para>
    /// </summary>
    // The base list stays on this one line: the seam gate in Sitrep.Core.Tests reads
    // source text and matches a type's bases on the same line as its name, so a
    // legal wrap here reports every seam this type satisfies as implemented by
    // nothing.
    public sealed class PrincipiaPropagationProvider : IPropagationProvider, IPropagationFromState, IPropagationFromStateAbout, IPropagationBodyStates, IPropagationUnderThrust, IIntegratedTrajectorySource, IBodyEphemerisHorizon, IBodyOwnGravity, ISecularPropagation, IPropagationDeparture, IBodyOrientationProvider
    {
        public const string ProviderIdValue = "principia-propagation";

        private readonly IPropagationProvider _conics;
        private readonly Func<GravityModel?> _forceModel;
        private readonly Func<int, IReadOnlyList<PrincipiaPerturber>> _perturbers;
        private readonly Func<int, int?> _parentOf;
        private readonly Func<int, string?>? _bodyName;
        private readonly PrincipiaSecularSeeds? _analyses;
        private readonly PrincipiaIntegrator? _integrator;
        private readonly Func<string?> _probeSeed;
        private readonly PrincipiaOrientation? _orientation;
        private readonly Action<double, string> _probePath;

        private readonly object _boundGate = new object();
        private string? _boundVesselId;
        private double _boundFromUt = double.NaN;
        private double _boundSma = double.NaN;
        private double? _boundSpan;
        private bool _hasBound;

        private readonly object _envelopeGate = new object();
        private string? _envelopeVesselId;
        private double _envelopeFromUt = double.NaN;
        private double _envelopeUntilUt = double.NaN;
        private double _envelopeSma = double.NaN;
        private IReadOnlyList<PropagationDepartureKnot>? _envelope;
        private bool _hasEnvelope;

        private readonly object _bodyGate = new object();
        private readonly Dictionary<int, BodyBound> _bodyBounds = new Dictionary<int, BodyBound>();

        /// <param name="conics">
        /// The solver this provider displaced, reached through
        /// <see cref="ProviderContext.Vanilla{T}"/>. Not optional and not
        /// defaulted: a provider that quietly answered zero when it had no solver
        /// would put a craft at the centre of its primary on every sample, and the
        /// silence predictor would believe it.
        /// </param>
        /// <param name="forceModel">
        /// The masses the bound is computed against, read on demand because the
        /// election runs before the game has a config database. Null from it is a
        /// stated state and not a gap to fill: an install whose gravity model could
        /// not be read has no way to bound a craft, so this provider vouches for
        /// nothing and the horizon says so. Substituting stock's masses there would
        /// answer with a bound that agrees with nothing while looking exactly like
        /// one that does.
        /// </param>
        /// <param name="perturbers">
        /// Which bodies to sum, given the index of the primary the craft orbits.
        /// Injected rather than read here so the whole of the bound is exercised with
        /// no game running.
        /// </param>
        /// <param name="parentOf">
        /// Which body a body orbits, or null for the root and for anything the game
        /// will not say. Needed only by the body horizon, which has to know the frame
        /// a body's own conic is measured in; a craft carries that on its target and a
        /// body deliberately does not, because which body a body orbits is the
        /// provider's to know rather than the caller's to assert. Injected on the same
        /// terms as <paramref name="perturbers"/>, so the whole of the bound is
        /// exercised with no game running.
        /// </param>
        /// <param name="bodyName">
        /// The gravity model's name for a body index, needed only to find the primary's
        /// J2: the neighbourhood lists everything but the primary. Null, or a null
        /// answer, leaves oblateness out of the bound, which is what a model with no J2
        /// gets anyway.
        /// </param>
        /// <param name="integrator">
        /// A private copy of the producer's own build. Null refuses every accurate
        /// propagate-from-state.
        /// </param>
        /// <param name="analyses">
        /// The producer's orbit analyses as the Uplink has captured them, which give a
        /// craft's secular seed from the producer's own fit. Null leaves every craft on
        /// the J2 estimate.
        /// </param>
        public PrincipiaPropagationProvider(
            IPropagationProvider conics,
            Func<GravityModel?> forceModel,
            Func<int, IReadOnlyList<PrincipiaPerturber>> perturbers,
            Func<int, int?> parentOf,
            Func<int, string?>? bodyName = null,
            PrincipiaSecularSeeds? analyses = null,
            PrincipiaIntegrator? integrator = null,
            Func<string?>? probeSeed = null,
            Action<double, string>? probePath = null,
            PrincipiaOrientation? orientation = null)
        {
            _orientation = orientation;
            _integrator = integrator;
            _probeSeed = probeSeed ?? (() => null);
            _probePath = probePath ?? ((_, _) => { });
            _bodyName = bodyName;
            _analyses = analyses;
            _conics = conics ?? throw new ArgumentNullException(nameof(conics));
            _forceModel = forceModel ?? throw new ArgumentNullException(nameof(forceModel));
            _perturbers = perturbers ?? throw new ArgumentNullException(nameof(perturbers));
            _parentOf = parentOf ?? throw new ArgumentNullException(nameof(parentOf));
        }

        public string ProviderId => ProviderIdValue;

        public StateVector Solve(PropagationTarget target, PropagationFrame frame, double ut) =>
            _conics.Solve(target, frame, ut);

        public void SolveMany(
            PropagationTarget target,
            PropagationFrame frame,
            IReadOnlyList<double> uts,
            StateVector[] into) =>
            _conics.SolveMany(target, frame, uts, into);

        public double? CharacteristicCycleSeconds(PropagationTarget target) =>
            _conics.CharacteristicCycleSeconds(target);

        /// <summary>
        /// An analytic ask gets the displaced solver's conic. An accurate ask goes to
        /// the producer's build and is refused when that cannot answer: a conic in its
        /// place plots the same way and is wrong in the regime the question is about.
        /// </summary>
        public PropagatedPath PropagateFromState(
            PropagationSeed seed,
            double toUt,
            int maxPoints,
            PropagationCertification certification)
        {
            if (certification == PropagationCertification.Unbounded)
            {
                return _conics is IPropagationFromState conics
                    ? conics.PropagateFromState(seed, toUt, maxPoints, certification)
                    : PropagatedPath.Refused(PrincipiaWords.Work("Two-body prediction from a given state is not available."));
            }
            if (_integrator == null)
            {
                return PropagatedPath.Refused(PrincipiaWords.NotInstalled);
            }
            var integrator = _integrator;
            return PrincipiaProbeSeed.Around(
                _probeSeed(), seed, toUt, (from, until) => integrator.Propagate(from, until, maxPoints), _probePath);
        }

        /// <summary>
        /// An accurate ask, about the seed's own body or another, goes to the producer's
        /// build with whatever else is asked at the same moment, in one pass. An analytic
        /// ask gets the displaced solver's conic, read about whichever body it names.
        /// </summary>
        PropagatedPath IPropagationFromStateAbout.PropagateFromState(
            PropagationSeed seed,
            int centreBodyIndex,
            double toUt,
            int maxPoints,
            PropagationCertification certification)
        {
            if (certification == PropagationCertification.Unbounded)
            {
                if (centreBodyIndex == seed.ParentBodyIndex)
                {
                    return PropagateFromState(seed, toUt, maxPoints, certification);
                }
                return _conics is IPropagationFromStateAbout about
                    ? about.PropagateFromState(seed, centreBodyIndex, toUt, maxPoints, certification)
                    : PropagatedPath.Refused(PrincipiaWords.Work("Two-body prediction about another body is not available."));
            }
            return _integrator == null
                ? PropagatedPath.Refused(PrincipiaWords.NotInstalled)
                : _integrator.PropagateAbout(seed, centreBodyIndex, toUt, maxPoints);
        }

        /// <summary>
        /// Where a body is about another by the producer's own integration, from the private
        /// copy. Refused whole when that cannot answer: a conic in its place puts the body
        /// thousands of kilometres from where the craft will meet it.
        /// </summary>
        PropagatedPath IPropagationBodyStates.BodyStatesAt(int bodyIndex, int centreBodyIndex, IReadOnlyList<double> uts)
        {
            if (_integrator == null)
            {
                return PropagatedPath.Refused(PrincipiaWords.NotInstalled);
            }
            if (uts == null || uts.Count == 0)
            {
                return PropagatedPath.Refused(PrincipiaWords.Work("No instants were asked for."));
            }
            try
            {
                return PrincipiaBodyTable.Build(
                    bodyIndex,
                    centreBodyIndex,
                    uts,
                    /* Only places the stand-in craft, whose path the answer is read from. */
                    ut => _conics.Solve(PropagationTarget.Body(bodyIndex), PropagationFrame.CentredOn(centreBodyIndex), ut),
                    (seed, centre, toUt, count) => _integrator.PropagateAbout(seed, centre, toUt, count),
                    PrincipiaIntegrator.MaxPoints,
                    PrincipiaIntegrator.MaxSpanSeconds,
                    _integrator.FirstFrameUt);
            }
            catch (NotSupportedException ex)
            {
                return PropagatedPath.Refused(PrincipiaWords.Work(ex.Message));
            }
        }

        /// <summary>
        /// A burn is flown by the producer's build, as a loaded craft the engines push,
        /// in the same pass as the coasts asked with it. Without that build it is refused,
        /// as the conic cannot fly one.
        /// </summary>
        PropagatedPath IPropagationUnderThrust.PropagateUnderThrust(
            PropagationSeed seed,
            int centreBodyIndex,
            IReadOnlyList<ThrustWindow> burn,
            double toUt,
            int maxPoints)
        {
            if (_integrator == null)
            {
                return PropagatedPath.Refused(PrincipiaWords.NotInstalled);
            }
            var seat = PrincipiaBurnSeat.Of(
                seed.ParentBodyIndex,
                _integrator.MainBodyAt(seed.Ut),
                seed.Ut,
                (body, main, uts) => ((IPropagationBodyStates)this).BodyStatesAt(body, main, uts));
            return seat.Stopped ?? _integrator.PropagateAbout(seed, centreBodyIndex, toUt, maxPoints, burn, seat.ParentAboutMain, seat.ParentAcceleration);
        }

        public RadiusExtremes? RadiusExtremesOf(PropagationTarget target) =>
            _conics.RadiusExtremesOf(target);

        /// <summary>
        /// Whether these elements are worth extrapolating across this window, which
        /// under n-body physics is two questions and not one.
        ///
        /// <para>The first is the displaced solver's and is asked first: a target it
        /// cannot describe, or a frame it cannot reach, is refused for the reasons it
        /// has always been refused for, and those do not change because the physics
        /// did. The second is this Uplink's, and it is the horizon: how long the
        /// osculating conic stays within
        /// <see cref="PrincipiaHorizonBound.ToleranceMetres"/> of the path it is
        /// tangent to, computed from the force model published beside it.</para>
        ///
        /// <para><b>A body is passed straight through, and that is not an
        /// oversight.</b> The horizon is a statement about a craft's osculating
        /// elements. A body's are the producer's own ephemeris, fitted to a
        /// millimetre and re-read every sample, and the acceleration walk that
        /// computes a bound asks this very question about each perturber it wants to
        /// place: bounding a body here would refuse the walk that the bound is made
        /// of.</para>
        ///
        /// <para>The instant itself is always answerable when the solver can reach
        /// it, however perturbed the craft is. A zero-length window asks where
        /// something is, which the osculating elements answer exactly by
        /// construction, and it is what every visibility and encounter caller asks
        /// for.</para>
        /// </summary>
        public bool CanPropagate(
            PropagationTarget target, PropagationFrame frame, double fromUt, double toUt)
        {
            if (!_conics.CanPropagate(target, frame, fromUt, toUt))
            {
                return false;
            }
            if (target.Kind != PropagationTargetKind.Vessel || !(toUt > fromUt))
            {
                return true;
            }

            var span = BoundSeconds(target, fromUt);
            return span != null && toUt - fromUt <= span.Value;
        }

        /// <summary>
        /// How far past <paramref name="fromUt"/> this craft's elements are worth
        /// extrapolating, or null when nothing can be stated.
        ///
        /// <para>Held for the last craft and instant asked about, because recovering
        /// the horizon from this predicate is a bisection and every step of it asks
        /// the same question of the same craft. Without the memo one horizon costs
        /// eighteen walks of the neighbourhood instead of one, and the walk is what
        /// the whole answer costs.</para>
        /// </summary>
        private double? BoundSeconds(PropagationTarget target, double fromUt)
        {
            var elements = target.Osculating;
            if (elements == null)
            {
                return null;
            }

            lock (_boundGate)
            {
                if (_hasBound
                    && string.Equals(_boundVesselId, target.Id, StringComparison.Ordinal)
                    && _boundFromUt.Equals(fromUt)
                    && _boundSma.Equals(elements.Value.Sma))
                {
                    return _boundSpan;
                }
            }

            var span = ComputeBoundSeconds(target, fromUt, elements.Value);

            lock (_boundGate)
            {
                _hasBound = true;
                _boundVesselId = target.Id;
                _boundFromUt = fromUt;
                _boundSma = elements.Value.Sma;
                _boundSpan = span;
            }
            return span;
        }

        /// <summary>
        /// A craft's secular seed: the producer's own analysis where one is held and
        /// still describes the craft's orbit, and otherwise the J2 estimate applied to
        /// its osculating elements.
        ///
        /// <para>The J2 estimate's span is the departure bound with the J2 term left
        /// out, because the seed carries the very drift that term bounds; what is left
        /// is every other body's pull. Null when there is no force model to bound it
        /// with, which is the same refusal the horizon makes.</para>
        ///
        /// <para>The rates are Brouwer's, which are defined on mean elements, and are
        /// applied to the osculating ones the plan is handed. The short-period swing
        /// between the two shifts the mean motion slightly, and how far a contact
        /// edge drifts from it over a plan is the residual the rig measures before
        /// the span is tightened to it.</para>
        /// </summary>
        public SecularOrbit? SecularOrbitFor(PropagationTarget target, double ut)
        {
            var elements = target.Osculating;
            if (target.Kind != PropagationTargetKind.Vessel || elements == null
                || !(elements.Value.Sma > 0.0) || !(elements.Value.Ecc >= 0.0) || !(elements.Value.Ecc < 1.0)
                || !(elements.Value.Mu > 0.0))
            {
                return null;
            }

            var analysed = _analyses?.SeedFor(target, elements.Value, ut);
            if (analysed != null)
            {
                return analysed;
            }

            var model = _forceModel();
            if (model == null)
            {
                return null;
            }
            var span = ComputeBoundSeconds(target, ut, elements.Value, includeJ2: false);
            if (span == null || !(span.Value > 0.0))
            {
                return null;
            }

            // A primary the model does not name cannot be rated, so the seed is
            // refused. One the model names without J2 has no oblateness to apply,
            // which is a stated zero rather than a default.
            var e = elements.Value;
            var primary = model.Find(_bodyName?.Invoke(target.ParentBodyIndex));
            if (primary == null)
            {
                return null;
            }
            J2Rates? rates = null;
            if (primary.J2 != null && primary.ReferenceRadius != null)
            {
                rates = PrincipiaHorizonBound.J2SecularRates(primary.J2.Value, primary.ReferenceRadius.Value, e.Mu, e.Sma, e.Ecc, e.Inc);
                if (rates == null)
                {
                    return null;
                }
            }
            var meanMotion = Math.Sqrt(e.Mu / (e.Sma * e.Sma * e.Sma));
            var anchor = new OrbitElements(
                e.Sma, e.Ecc, e.Inc, e.Lan, e.ArgPe, PrincipiaSecularSeeds.MeanAnomalyAt(e, ut), ut, e.Mu);
            return new SecularOrbit(
                anchor,
                rates?.Node ?? 0.0,
                rates?.Periapsis ?? 0.0,
                meanMotion + (rates?.MeanAnomaly ?? 0.0),
                ut + span.Value,
                SecularBasis.J2Estimate);
        }

        private double? ComputeBoundSeconds(
            PropagationTarget target, double fromUt, OrbitElements elements, bool includeJ2 = true)
        {
            var departure = BuildDeparture(target, fromUt, elements, includeJ2);
            if (departure == null)
            {
                return null;
            }

            return PrincipiaHorizonBound.SpanSeconds(
                departure, _conics.CharacteristicCycleSeconds(target));
        }

        /// <summary>
        /// The craft's published conic set against everything this Uplink can place
        /// around it, or null when there is no force model or the displaced solver
        /// cannot describe the craft.
        /// </summary>
        private ConicDeparture? BuildDeparture(
            PropagationTarget target, double fromUt, OrbitElements elements, bool includeJ2)
        {
            var model = _forceModel();
            if (model == null)
            {
                // No masses, no bound.
                return null;
            }

            var parentFrame = PropagationFrame.CentredOn(target.ParentBodyIndex);
            if (!_conics.CanPropagate(target, parentFrame, fromUt, fromUt))
            {
                return null;
            }

            // Analytic, and it has to be: the bound is made of this walk, so bounding it
            // here would refuse the walk.
            //
            // Where everything is at any instant, not where it is at this one. The
            // bound integrates the difference between the published conic and the
            // path, and both halves of that difference move: the craft round its own
            // conic, and every perturber round the primary. Handing the bound a
            // SAMPLER rather than a position is what lets it carry both without this
            // Uplink holding a second copy of two-body motion, which is the
            // duplication the propagation seam exists to prevent.
            var departure = new ConicDeparture(
                elements.Mu,
                fromUt,
                ut => _conics.Solve(target, parentFrame, ut).Position);

            var primary = model.Find(_bodyName?.Invoke(target.ParentBodyIndex));
            if (includeJ2 && primary?.J2 != null && primary.ReferenceRadius != null)
            {
                departure.AddJ2Drift(PrincipiaHorizonBound.J2DriftRate(
                    primary.J2.Value, primary.ReferenceRadius.Value, elements.Mu,
                    elements.Sma, elements.Ecc, elements.Inc));
            }

            var neighbourhood = _perturbers(target.ParentBodyIndex);
            if (neighbourhood != null)
            {
                for (var i = 0; i < neighbourhood.Count; i++)
                {
                    var body = neighbourhood[i];
                    var entry = model.Find(body.Name);
                    if (entry == null) continue;

                    var bodyTarget = PropagationTarget.Body(body.BodyIndex);
                    if (!_conics.CanPropagate(bodyTarget, parentFrame, fromUt, fromUt)) continue;

                    departure.Add(
                        entry.GravitationalParameter,
                        ut => _conics.Solve(bodyTarget, parentFrame, ut).Position);
                }
            }

            return departure;
        }

        /// <summary>The most knots an envelope carries: enough to follow a tide, few enough to ship.</summary>
        public const int EnvelopeKnots = 16;

        /// <summary>The most integration steps one envelope is allowed to cost.</summary>
        public const int EnvelopeMaxSteps = 2048;

        /// <summary>
        /// How far the craft's published conic may be from the path it flies, stepped
        /// up to <paramref name="untilUt"/>, from the same integration the horizon is
        /// measured with and at the same step: a sixty-fourth of the craft's own
        /// revolution.
        ///
        /// <para>Null wherever nothing is measurable: a body, a craft without osculating
        /// elements or a repeat to step against, no force model, nothing summed into the
        /// departure, or a window that would cost more than
        /// <see cref="EnvelopeMaxSteps"/> steps. Null states no error, which a client
        /// reads as no band; zeros would state an error of nothing.</para>
        ///
        /// <para>Held for the last craft and window asked about, because core asks once
        /// per sample and the integration is the whole cost.</para>
        /// </summary>
        public IReadOnlyList<PropagationDepartureKnot>? DepartureFor(
            PropagationTarget target, double fromUt, double untilUt)
        {
            var elements = target.Osculating;
            if (target.Kind != PropagationTargetKind.Vessel || elements == null
                || double.IsNaN(fromUt) || double.IsInfinity(fromUt)
                || double.IsNaN(untilUt) || double.IsInfinity(untilUt) || !(untilUt > fromUt))
            {
                return null;
            }

            lock (_envelopeGate)
            {
                if (_hasEnvelope
                    && string.Equals(_envelopeVesselId, target.Id, StringComparison.Ordinal)
                    && _envelopeFromUt.Equals(fromUt)
                    && _envelopeUntilUt.Equals(untilUt)
                    && _envelopeSma.Equals(elements.Value.Sma))
                {
                    return _envelope;
                }
            }

            var knots = ComputeEnvelope(target, fromUt, untilUt, elements.Value);

            lock (_envelopeGate)
            {
                _hasEnvelope = true;
                _envelopeVesselId = target.Id;
                _envelopeFromUt = fromUt;
                _envelopeUntilUt = untilUt;
                _envelopeSma = elements.Value.Sma;
                _envelope = knots;
            }
            return knots;
        }

        private IReadOnlyList<PropagationDepartureKnot>? ComputeEnvelope(
            PropagationTarget target, double fromUt, double untilUt, OrbitElements elements)
        {
            var cycle = _conics.CharacteristicCycleSeconds(target);
            if (cycle == null || !(cycle.Value > 0.0) || double.IsInfinity(cycle.Value)
                || !(elements.Sma > 0.0) || !(elements.Mu > 0.0))
            {
                return null;
            }

            var window = untilUt - fromUt;
            var steps = (int)Math.Ceiling(window / (cycle.Value / PrincipiaHorizonBound.StepsPerRevolution));
            if (steps < 1 || steps > EnvelopeMaxSteps)
            {
                return null;
            }

            var departure = BuildDeparture(target, fromUt, elements, includeJ2: true);
            if (departure == null)
            {
                return null;
            }

            var meanMotion = Math.Sqrt(elements.Mu / (elements.Sma * elements.Sma * elements.Sma));
            return departure.Envelope(window, steps, EnvelopeKnots, meanMotion);
        }

        public ClosestApproach? SolveClosestApproach(
            PropagationTarget subject,
            PropagationTarget other,
            PropagationFrame frame,
            double fromUt,
            double toUt) =>
            _conics.SolveClosestApproach(subject, other, frame, fromUt, toUt);

        /// <summary>
        /// How far this body's published elements stay within
        /// <see cref="PrincipiaHorizonBound.ToleranceMetres"/> of the ephemeris they
        /// osculate.
        ///
        /// <para><b>The same law, pointed at a different object.</b> A moon about its
        /// planet is a conic about a primary perturbed by a neighbourhood, which is
        /// the problem <see cref="ConicDeparture"/> already integrates; nothing in it
        /// is about craft. Measured against the rig's own stock geometry, the answers
        /// span three orders of magnitude, from about three minutes for a moon of Jool
        /// to about twenty hours for Kerbin about the star, which is why this is asked
        /// per body and why one number for the catalogue would have been wrong for
        /// almost all of it. See <c>BodyEphemerisHorizonTests</c>.</para>
        ///
        /// <para><b>Held per body and only ever re-measured once it has expired.</b>
        /// Thirty-four bodies each paying a four-revolution integration per sample is
        /// not affordable on the Courier thread, and no fraction of a sample interval
        /// is a defensible thing to recompute on. What is defensible is this: the
        /// cached answer is an absolute instant, the span handed back is what is left
        /// of it, and a new measurement is taken when nothing is. So the published
        /// horizon never reaches past an instant that was measured from a real sample,
        /// it shrinks between measurements rather than drifting either way, and being
        /// short is the safe direction for a bound to be wrong in.</para>
        ///
        /// <para><b>A cached answer is thrown away when the clock goes backwards</b>,
        /// which in this game is a revert or a load and neither is rare. The instant a
        /// measurement was taken at is held beside the one it reaches to, because
        /// without it an answer measured at a later sample would be handed to an
        /// earlier one as a span of everything between them, which is the one way this
        /// cache could over-vouch rather than under-vouch.</para>
        ///
        /// <para>Null wherever nothing can be said, never a number: no force model, a
        /// root body with no primary to depart from, a body the gravity model does not
        /// name, or a body the displaced solver cannot place.</para>
        /// </summary>
        public double? BodySpanSeconds(int bodyIndex, double fromUt)
        {
            if (double.IsNaN(fromUt) || double.IsInfinity(fromUt))
            {
                return null;
            }

            lock (_bodyGate)
            {
                if (_bodyBounds.TryGetValue(bodyIndex, out var held)
                    && fromUt >= held.MeasuredAt && fromUt < held.UntilUt)
                {
                    return held.UntilUt - fromUt;
                }
            }

            var span = ComputeBodySpanSeconds(bodyIndex, fromUt);
            lock (_bodyGate)
            {
                if (span == null) _bodyBounds.Remove(bodyIndex);
                else _bodyBounds[bodyIndex] = new BodyBound(fromUt, fromUt + span.Value);
            }
            return span;
        }

        /// <summary>One body's measurement: when it was taken, and what it reaches to.</summary>
        private readonly struct BodyBound
        {
            public BodyBound(double measuredAt, double untilUt)
            {
                MeasuredAt = measuredAt;
                UntilUt = untilUt;
            }

            public double MeasuredAt { get; }

            public double UntilUt { get; }
        }

        /// <summary>
        /// A body's own gravitational parameter out of the producer's gravity model,
        /// found by the name the model is keyed on. Null with no model, no name for the
        /// body, or a body the model does not name.
        /// </summary>
        public double? BodyOwnGravParameter(int bodyIndex)
        {
            var mu = _forceModel()?.Find(_bodyName?.Invoke(bodyIndex))?.GravitationalParameter;
            return mu > 0.0 && !double.IsInfinity(mu.Value) ? mu : null;
        }

        private double? ComputeBodySpanSeconds(int bodyIndex, double fromUt)
        {
            var model = _forceModel();
            if (model == null)
            {
                // No masses, no bound.
                return null;
            }

            var parentIndex = _parentOf(bodyIndex);
            if (parentIndex == null || parentIndex.Value == bodyIndex)
            {
                // The root. It is the frame everything else is measured in and has no
                // primary to depart from, so there is no departure to integrate.
                return null;
            }

            var target = PropagationTarget.Body(bodyIndex);
            var parentFrame = PropagationFrame.CentredOn(parentIndex.Value);
            if (!_conics.CanPropagate(target, parentFrame, fromUt, fromUt))
            {
                return null;
            }

            // The primary's mass out of the PRODUCER's gravity model rather than the
            // game's, for the reason the craft bound reads it there: how far this
            // Uplink will vouch for something is a statement about its own model, and
            // a bound taken against another mod's masses agrees with nothing while
            // looking exactly like one that does.
            var primaryMu = MuOfBody(model, parentIndex.Value, bodyIndex);
            if (primaryMu == null)
            {
                return null;
            }

            // The published conic goes round both masses where this body's own is
            // known, so it is measured about both; unknown leaves the primary's.
            var departure = new ConicDeparture(
                primaryMu.Value + (BodyOwnGravParameter(bodyIndex) ?? 0.0),
                fromUt,
                ut => _conics.Solve(target, parentFrame, ut).Position);

            // The PRIMARY's neighbourhood, which is where this body's siblings and its
            // primary's own parent live. The body itself is dropped: a body does not
            // perturb its own conic, and summing it in would put its whole central
            // term into the differential.
            var neighbourhood = _perturbers(parentIndex.Value);
            if (neighbourhood != null)
            {
                for (var i = 0; i < neighbourhood.Count; i++)
                {
                    var body = neighbourhood[i];
                    if (body.BodyIndex == bodyIndex || body.BodyIndex == parentIndex.Value) continue;

                    var entry = model.Find(body.Name);
                    if (entry == null) continue;

                    var perturberTarget = PropagationTarget.Body(body.BodyIndex);
                    if (!_conics.CanPropagate(perturberTarget, parentFrame, fromUt, fromUt)) continue;

                    departure.Add(
                        entry.GravitationalParameter,
                        ut => _conics.Solve(perturberTarget, parentFrame, ut).Position);
                }
            }

            return PrincipiaHorizonBound.SpanSeconds(
                departure, _conics.CharacteristicCycleSeconds(target));
        }

        /// <summary>
        /// One body's gravitational parameter out of the force model, found by the
        /// name the model is keyed on.
        ///
        /// <para>The name comes off the neighbourhood walk, which is the only table
        /// that joins a propagation index to the string the producer's config uses.
        /// A body's own neighbourhood always lists its parent, so the primary is
        /// reachable from the child's walk; <paramref name="childIndex"/> is which
        /// walk to ask.</para>
        /// </summary>
        private double? MuOfBody(GravityModel model, int bodyIndex, int childIndex)
        {
            var neighbourhood = _perturbers(childIndex);
            if (neighbourhood == null) return null;
            for (var i = 0; i < neighbourhood.Count; i++)
            {
                if (neighbourhood[i].BodyIndex != bodyIndex) continue;
                var entry = model.Find(neighbourhood[i].Name);
                if (entry == null) return null;
                var mu = entry.GravitationalParameter;
                return mu > 0.0 && !double.IsInfinity(mu) ? mu : (double?)null;
            }
            return null;
        }

        /// <summary>
        /// How Principia turns the body at <paramref name="ut"/>, from its own rotating
        /// body: the rotation read this tick, turned about the pole at the body's period.
        /// Null for a body Principia does not hold, before the first reading, and while
        /// Principia is recording a journal.
        /// </summary>
        Rotation? IBodyOrientationProvider.BodyOrientation(int bodyIndex, double ut) =>
            _orientation?.At(bodyIndex, ut);
    }
}
