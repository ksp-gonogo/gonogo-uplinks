using System;
using System.Collections.Generic;
using Sitrep.Contract;

namespace GonogoPrincipiaUplink
{
    /// <summary>
    /// The node commands written into the craft's Principia flight plan, through
    /// the same arm and burn writes <c>principia.plan.arm</c>,
    /// <c>principia.plan.burn.insert</c>, <c>.replace</c> and <c>.remove</c> run.
    ///
    /// <para>A node's Δv is given along prograde, the orbit normal and radial-out,
    /// and its time is the instant an impulsive burn would happen. A Principia burn
    /// is given in its Frenet trihedron and lit at its ignition. In a frame centred
    /// on the body the craft orbits and not rotating, the tangent is prograde, the
    /// binormal is the orbit normal and the normal points in, so it is radial-out
    /// reversed. A burn in any other frame is refused and taken out again, because
    /// the three figures would mean something else there.</para>
    ///
    /// <para>The ignition is found from Principia's own integration: the burn is
    /// written lit at the node's time, Principia reports how long it takes to give
    /// half its Δv, and the burn is written again lit that much earlier, until the
    /// half-Δv instant is the node's time. A burn that would have to light before
    /// now is refused and taken out again.</para>
    ///
    /// <para>Every burn is flown on the craft's lit engines, as Principia's own
    /// editor sets a burn it adds, and a node is refused while no engine is
    /// lit.</para>
    /// </summary>
    internal sealed class PrincipiaManeuverAuthor : IManeuverPlanAuthor
    {
        /// <summary>Seconds within which a burn's half-Δv instant counts as the node's time.</summary>
        internal const double SameInstant = 1e-3;

        /// <summary>The most rewrites the ignition is given to settle on the node's time.</summary>
        private const int Rewrites = 4;

        private const int BodyCentredNonRotating = 6000;

        private readonly PlanCommands _commands;
        private readonly Func<string?> _vesselId;
        private readonly Func<string?> _orbitedBody;
        private int _request;

        internal PrincipiaManeuverAuthor(PlanCommands commands, Func<string?> vesselId, Func<string?> orbitedBody)
        {
            _commands = commands ?? throw new ArgumentNullException(nameof(commands));
            _vesselId = vesselId ?? throw new ArgumentNullException(nameof(vesselId));
            _orbitedBody = orbitedBody ?? throw new ArgumentNullException(nameof(orbitedBody));
        }

        public CommandResult<string> AddBurn(double ut, double prograde, double normal, double radialOut)
        {
            var vessel = _vesselId();
            if (vessel == null) return CommandResult<string>.Fail(CommandErrorCode.NoVessel, NoVessel);
            var armed = Arm(vessel);
            if (!armed.Success) return Failed<string>(armed);

            var index = 0;
            foreach (var burn in Burns(armed))
            {
                if (Instant(burn) is double at && at < ut) index += 1;
            }
            var inserted = _commands.InsertBurnOnActiveEngines(Edit(vessel, index, ut, prograde, normal, radialOut));
            if (!inserted.Success) return Failed<string>(inserted);

            var settled = Settle(vessel, index, ut, prograde, normal, radialOut, inserted);
            if (!settled.Success)
            {
                _commands.RemoveBurn(new PrincipiaBurnRemoveArgs { VesselId = vessel, RequestId = Next(), BurnIndex = index });
                return CommandResult<string>.Fail(settled.ErrorCode ?? CommandErrorCode.WrongState, settled.Detail);
            }
            return CommandResult<string>.Ok(PrincipiaManeuverPlanSource.IdPrefix + index);
        }

        public CommandResult UpdateBurn(string burnId, double ut, double prograde, double normal, double radialOut)
        {
            var vessel = _vesselId();
            if (vessel == null) return CommandResult.Fail(CommandErrorCode.NoVessel, NoVessel);
            if (IndexOf(burnId) is not int index) return CommandResult.Fail(CommandErrorCode.NotFound, NotOurs(burnId));
            var armed = Arm(vessel);
            if (!armed.Success) return Failed(armed);
            var burns = Burns(armed);
            double? half = null;
            if (index < burns.Count)
            {
                var body = _orbitedBody();
                if (!InNodeFrame(burns[index], body)) return CommandResult.Fail(CommandErrorCode.WrongState, WrongFrame(body));
                half = Number(burns[index], "timeToHalfDeltaVSeconds");
            }

            // With no half-Δv read, the first write lights at the node's time and Settle moves it from Principia's answer.
            object? before = null;
            var replaced = _commands.ReplaceBurnOnActiveEngines(
                Edit(vessel, index, ut - (half ?? 0), prograde, normal, radialOut), kept => before = kept);
            if (!replaced.Success) return Failed(replaced);
            var settled = Settle(vessel, index, ut, prograde, normal, radialOut, replaced);
            if (settled.Success || before == null) return settled;
            var restored = _commands.RestoreBurn(vessel, Next(), index, before);
            return restored.Success
                ? settled
                : CommandResult.Fail(settled.ErrorCode ?? CommandErrorCode.WrongState, settled.Detail + " " + NotRestored);
        }

        public CommandResult RemoveBurn(string burnId)
        {
            var vessel = _vesselId();
            if (vessel == null) return CommandResult.Fail(CommandErrorCode.NoVessel, NoVessel);
            if (IndexOf(burnId) is not int index) return CommandResult.Fail(CommandErrorCode.NotFound, NotOurs(burnId));
            var armed = Arm(vessel);
            if (!armed.Success) return Failed(armed);
            var removed = _commands.RemoveBurn(
                new PrincipiaBurnRemoveArgs { VesselId = vessel, RequestId = Next(), BurnIndex = index });
            return removed.Success ? CommandResult.Ok() : Failed(removed);
        }

        /// <summary>
        /// Moves the burn at <paramref name="index"/> until its half-Δv instant is
        /// <paramref name="ut"/>, after checking its frame is one the Δv was given
        /// in. Each rewrite starts from the receipt of the write before it.
        /// </summary>
        private CommandResult Settle(
            string vessel, int index, double ut, double prograde, double normal, double radialOut,
            CommandResult<Dictionary<string, object?>> written)
        {
            for (var rewrite = 0; ; rewrite++)
            {
                var burns = Burns(written);
                if (index >= burns.Count) return CommandResult.Fail(CommandErrorCode.WrongState, Lost);
                var burn = burns[index];
                var body = _orbitedBody();
                if (!InNodeFrame(burn, body)) return CommandResult.Fail(CommandErrorCode.WrongState, WrongFrame(body));
                var half = Number(burn, "timeToHalfDeltaVSeconds");
                var ignition = Number(burn, "ignitionUt");
                if (half == null || ignition == null) return CommandResult.Fail(CommandErrorCode.WrongState, Unread);
                if (Math.Abs(ignition.Value + half.Value - ut) <= SameInstant) return CommandResult.Ok();
                if (rewrite == Rewrites) return CommandResult.Fail(CommandErrorCode.WrongState, Unsettled);
                written = _commands.ReplaceBurnOnActiveEngines(Edit(vessel, index, ut - half.Value, prograde, normal, radialOut));
                if (!written.Success) return Failed(written);
            }
        }

        /// <summary>Whether a burn's Δv is given in the frame a node's prograde, normal and radial are: centred on the orbited body and not rotating.</summary>
        private static bool InNodeFrame(Dictionary<string, object?> burn, string? body) =>
            Number(burn, "frameType") == BodyCentredNonRotating
            && body != null
            && !(burn.TryGetValue("centreBody", out var centre) && centre as string != body);

        private CommandResult<Dictionary<string, object?>> Arm(string vessel) =>
            _commands.Arm(new PrincipiaPlanArmArgs { VesselId = vessel, RequestId = Next() });

        private PrincipiaBurnEditArgs Edit(
            string vessel, int index, double ignition, double prograde, double normal, double radialOut) =>
            new PrincipiaBurnEditArgs
            {
                VesselId = vessel,
                RequestId = Next(),
                BurnIndex = index,
                IgnitionUt = ignition,
                DeltaVTangent = prograde,
                DeltaVNormal = -radialOut,
                DeltaVBinormal = normal,
                InertiallyFixed = true,
            };

        private string Next() => "node-command-" + (++_request);

        private static int? IndexOf(string burnId) =>
            burnId.StartsWith(PrincipiaManeuverPlanSource.IdPrefix, StringComparison.Ordinal)
            && int.TryParse(burnId.Substring(PrincipiaManeuverPlanSource.IdPrefix.Length), out var index)
            && index >= 0
                ? index
                : null;

        private static List<Dictionary<string, object?>> Burns(CommandResult<Dictionary<string, object?>> result)
        {
            var burns = new List<Dictionary<string, object?>>();
            if (result.Payload?.TryGetValue("plan", out var plan) == true
                && plan is Dictionary<string, object?> body
                && body.TryGetValue("burns", out var list)
                && list is IEnumerable<object?> items)
            {
                foreach (var item in items)
                {
                    if (item is Dictionary<string, object?> burn) burns.Add(burn);
                }
            }
            return burns;
        }

        private static double? Instant(Dictionary<string, object?> burn) =>
            Number(burn, "ignitionUt") is double ignition
                ? ignition + (Number(burn, "timeToHalfDeltaVSeconds") ?? 0)
                : null;

        private static double? Number(Dictionary<string, object?> burn, string key) =>
            burn.TryGetValue(key, out var value) && value != null ? Convert.ToDouble(value) : null;

        private static CommandResult Failed(CommandResult<Dictionary<string, object?>> result) =>
            CommandResult.Fail(result.ErrorCode ?? CommandErrorCode.WrongState, result.Detail);

        private static CommandResult<T> Failed<T>(CommandResult<Dictionary<string, object?>> result) =>
            CommandResult<T>.Fail(result.ErrorCode ?? CommandErrorCode.WrongState, result.Detail);

        private const string NoVessel = "No craft is active, so there is no Principia flight plan to write.";

        private const string Lost = "Principia's flight plan no longer holds the burn that was written.";

        private const string Unread = "Principia did not report when the burn lights or how long it takes to give half its Δv.";

        private const string NotRestored = "The burn could not be put back as it was, so Principia's flight plan now holds it part moved.";

        private const string Unsettled = "The burn's half-Δv instant did not settle on the node's time.";

        private static string NotOurs(string burnId) =>
            "\"" + burnId + "\" is not a burn of Principia's flight plan.";

        private static string WrongFrame(string? body) =>
            "The burn is not in a frame centred on " + (body ?? "the body the craft orbits")
            + " that does not rotate, so its Δv cannot be given along prograde, normal and radial.";
    }
}
