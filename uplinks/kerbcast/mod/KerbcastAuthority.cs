using System;
using Kerbcast.Api;

namespace Gonogo.KerbcastUplink
{
    /// <summary>What <see cref="KerbcastAuthority"/> holds after a tick.</summary>
    public enum AuthorityState
    {
        /// <summary>No Kerbcast in this scene.</summary>
        Absent,

        /// <summary>This Kerbcast cannot take a lock with a world model, so its feeds follow the game as it is.</summary>
        Unsupported,

        /// <summary>Signal delay is off, so there is nothing to govern and no lock is held.</summary>
        DelayOff,

        /// <summary>Gonogo holds the lock and has a world model publisher.</summary>
        Governing,

        /// <summary>Another mod holds the lock.</summary>
        HeldByOther,

        /// <summary>The player released the lock in game, so Gonogo holds none and does not take it back while signal delay stays on.</summary>
        ReleasedByPlayer,
    }

    /// <summary>
    /// Holds Kerbcast's command lock for Gonogo while signal delay is on, so every
    /// command feed shows only what its site could know. Main thread only, driven
    /// once per capture tick.
    ///
    /// <para>The lock is taken with <see cref="LockOptions.WorldModelRequired"/>
    /// and only where Kerbcast supports both the lock and the world model: a lock
    /// with no world model behind it would leave feeds aimed by the game's truth.
    /// With delay off no lock is held and Kerbcast behaves as it does without
    /// Gonogo. Each owner call is a heartbeat; Kerbcast blanks governed feeds
    /// after five real seconds without one.</para>
    /// </summary>
    public sealed class KerbcastAuthority : IDisposable
    {
        /// <summary>The owner name the lock, the reservation and every aim carry.</summary>
        public const string Owner = "gonogo";

        /// <summary>Real seconds between heartbeats: well inside Kerbcast's five-second silence rule.</summary>
        public const double HeartbeatSeconds = 1.0;

        private readonly Func<IKerbcast?> _kerbcast;
        private readonly Func<ApiFeature, bool> _supports;
        private readonly string _ownerAssembly = typeof(KerbcastAuthority).Assembly.GetName().Name;
        private bool _holds;
        private bool _reserved;
        private bool _reserveRefused;
        private bool _delayOffSettled;
        private double? _lastBeat;
        private double? _speedSent;
        private bool _speedKnown;
        private bool _releasedByPlayer;

        /// <param name="kerbcast">Kerbcast in this scene, normally <see cref="KerbcastApi.Instance"/>.</param>
        /// <param name="supports">Which API features this Kerbcast implements, normally <see cref="KerbcastApi.Supports"/>.</param>
        private readonly Func<bool> _withhold;

        /// <param name="withhold">Whether part cameras are told their shown time, so one not told yet should send black, from <see cref="LockOptions.WithholdUnordered"/>.</param>
        public KerbcastAuthority(Func<IKerbcast?> kerbcast, Func<ApiFeature, bool> supports, Func<bool>? withhold = null)
        {
            _kerbcast = kerbcast;
            _supports = supports;
            _withhold = withhold ?? (() => false);
            KerbcastApi.LockLost += OnLockLost;
        }

        public void Dispose() => KerbcastApi.LockLost -= OnLockLost;

        /*
         * A player's release is a choice, so it holds until signal delay is switched off and on again.
         * The release also cleared the reservation, and the lock the publisher was attached to is gone.
         */
        private void OnLockLost(LockLostEvent lost)
        {
            if (lost.Owner == Owner && lost.Reason == LockLossReason.ReleasedByPlayer)
            {
                _releasedByPlayer = true;
                _reserved = false;
            }
        }

        public AuthorityState State { get; private set; } = AuthorityState.Absent;

        /// <summary>The publisher for this lock tenure, null unless <see cref="State"/> is <see cref="AuthorityState.Governing"/>.</summary>
        public IWorldModelPublisher? Publisher { get; private set; }

        /// <summary>Counts lock tenures, rising each time the lock is newly taken, so a caller can tell a fresh tenure from a continuing one.</summary>
        public int Tenure { get; private set; }

        /// <param name="realSeconds">A monotonic real-time clock in seconds.</param>
        /// <param name="signalSpeed">The speed signals travel at, in metres per second; null when signal delay is off.</param>
        public AuthorityState Tick(double realSeconds, double? signalSpeed)
        {
            var kerbcast = _kerbcast();
            if (kerbcast == null)
            {
                Forget();
                return State = AuthorityState.Absent;
            }
            if (!_supports(ApiFeature.CommandLock) || !_supports(ApiFeature.WorldModel))
            {
                Forget();
                return State = AuthorityState.Unsupported;
            }

            var command = kerbcast.Command;
            if (signalSpeed == null)
            {
                if (!_delayOffSettled)
                {
                    ReleaseHold(command);
                    _delayOffSettled = true;
                }
                _releasedByPlayer = false;
                Forget();
                return State = AuthorityState.DelayOff;
            }
            _delayOffSettled = false;

            if (_releasedByPlayer)
            {
                Forget();
                return State = AuthorityState.ReleasedByPlayer;
            }

            var tenureLost = _holds && (Publisher == null || !Publisher.Attached);
            var speedDue = _supports(ApiFeature.LightSpeed) && (!_speedKnown || !Nullable.Equals(_speedSent, signalSpeed));
            if (_holds && !tenureLost && !speedDue && _lastBeat.HasValue && realSeconds - _lastBeat.Value < HeartbeatSeconds)
            {
                return State;
            }

            /* A second take by the holder replaces the options, so both are sent every time. */
            var options = LockOptions.WorldModelRequired;
            if (_supports(ApiFeature.ShownTime) && _withhold()) options |= LockOptions.WithholdUnordered;
            var result = command.TakeLock(Owner, options);
            _lastBeat = realSeconds;
            if (result == LockResult.HeldByOther)
            {
                Forget();
                return State = AuthorityState.HeldByOther;
            }

            if (result == LockResult.Taken || tenureLost || !_holds)
            {
                Publisher?.Dispose();
                Publisher = command.AttachWorldModel(Owner);
                _speedKnown = false;
                _reserved = false;
                _reserveRefused = false;
                Tenure++;
            }
            _holds = true;

            if (!_reserved && !_reserveRefused)
            {
                Reserve(command);
                /* Kerbcast notes the options for a reserved scene's start only from a take made while the
                   reservation is held, so the take is made again at once rather than at the next heartbeat. */
                if (_reserved) command.TakeLock(Owner, options);
            }

            if (Publisher == null)
            {
                command.ReleaseLock(Owner);
                Forget();
                return State = AuthorityState.Unsupported;
            }

            if (_supports(ApiFeature.LightSpeed) && (!_speedKnown || !Nullable.Equals(_speedSent, signalSpeed))
                && command.SetLightSpeed(Owner, signalSpeed))
            {
                _speedSent = signalSpeed;
                _speedKnown = true;
            }

            return State = AuthorityState.Governing;
        }

        /*
         * Kerbcast names the reservation after the assembly that calls it, and refuses
         * one while another mod holds it. A refusal is not retried until the next
         * tenure: the lock itself still governs this scene.
         */
        private void Reserve(ICommand command)
        {
            try
            {
                command.Reserve(Owner, _ownerAssembly);
                _reserved = true;
            }
            catch (Exception e) when (e is ArgumentException || e is InvalidOperationException)
            {
                _reserveRefused = true;
            }
        }

        /*
         * Kerbcast keeps a reservation across game runs and starts the scene locked for
         * its owner, before this Uplink has run, so what this process remembers says
         * nothing about whether a hold exists. Both are cleared once per delay-off
         * stretch whatever this process thinks it holds. Clearing a reservation Kerbcast
         * refuses to give up (another owner's) is left alone.
         */
        private void ReleaseHold(ICommand command)
        {
            command.ReleaseLock(Owner);
            try
            {
                command.ClearReservation(Owner);
            }
            catch (Exception e) when (e is ArgumentException || e is InvalidOperationException)
            {
                // Not this Uplink's reservation to clear.
            }
            _reserved = false;
        }

        private void Forget()
        {
            Publisher?.Dispose();
            Publisher = null;
            _holds = false;
            _lastBeat = null;
            _speedKnown = false;
            _speedSent = null;
        }
    }
}
