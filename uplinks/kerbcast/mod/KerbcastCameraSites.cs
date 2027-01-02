using System;
using System.Collections.Generic;
using Sitrep.Contract;

namespace Gonogo.KerbcastUplink
{
    /// <summary>One delay a craft's way home has had, from the game time it began.</summary>
    public readonly struct SiteDelay
    {
        public SiteDelay(double fromUt, double seconds)
        {
            FromUt = fromUt;
            Seconds = seconds;
        }

        /// <summary>The game time it began, at the craft.</summary>
        public double FromUt { get; }

        /// <summary>One way home, in game seconds, for what the craft sends from then on.</summary>
        public double Seconds { get; }
    }

    /// <summary>One site a command camera can stand at, and how long its picture takes to be at home.</summary>
    public readonly struct CameraSiteFact
    {
        public CameraSiteFact(string siteKey, string centre, double? delaySeconds, double? lostUt = null, double? returnedUt = null, IReadOnlyList<SiteDelay>? delays = null)
        {
            SiteKey = siteKey;
            Centre = centre;
            DelaySeconds = delaySeconds;
            LostUt = lostUt;
            ReturnedUt = returnedUt;
            _delays = delays;
        }

        /// <summary>The site's own key, as Kerbcast stamps it on every frame.</summary>
        public string SiteKey { get; }

        /// <summary>The command centre standing there: <c>ground:&lt;name&gt;</c> or <c>vessel:&lt;guid&gt;</c>.</summary>
        public string Centre { get; }

        /// <summary>One way from a craft to home, never less than the path takes; zero for every site while signal delay is off, otherwise null for a ground station and for a craft with no route home that none has been known for.</summary>
        public double? DelaySeconds { get; }

        /// <summary>When a craft's path home was last lost, at the craft; null when it has not been.</summary>
        public double? LostUt { get; }

        /// <summary>When that path came back, at the craft; null while it is lost.</summary>
        public double? ReturnedUt { get; }

        private readonly IReadOnlyList<SiteDelay>? _delays;

        /// <summary>The latest delays of a craft's way home, oldest first; empty for a ground station and where none is known.</summary>
        public IReadOnlyList<SiteDelay> Delays => _delays ?? Array.Empty<SiteDelay>();
    }

    /// <summary>
    /// What <see cref="KerbcastUplink"/> publishes on <c>kerbcast.cameraSites</c>.
    /// Kept apart from the Uplink so it tests headless.
    /// </summary>
    public sealed class KerbcastCameraSitesFeed
    {
        private readonly IChannelPublisher _publisher;

        public KerbcastCameraSitesFeed(IChannelPublisher publisher) => _publisher = publisher;

        /// <summary>
        /// Offers a tick's <paramref name="sites"/>, read at <paramref name="ut"/>. Called every
        /// tick, changed or not: Gonogo sends a value on only when it differs, and drops one
        /// offered while no screen reads the channel, so a screen opened later is told by the next.
        /// </summary>
        public void Offer(IReadOnlyList<CameraSiteFact> sites, double ut)
        {
            var entries = new List<object>(sites.Count);
            foreach (var site in sites)
            {
                var delays = new List<object>(site.Delays.Count);
                foreach (var delay in site.Delays)
                {
                    delays.Add(new Dictionary<string, object?> { ["fromUt"] = delay.FromUt, ["seconds"] = delay.Seconds });
                }
                entries.Add(new Dictionary<string, object?>
                {
                    ["siteKey"] = site.SiteKey,
                    ["centre"] = site.Centre,
                    ["delaySeconds"] = site.DelaySeconds,
                    ["lostUt"] = site.LostUt,
                    ["returnedUt"] = site.ReturnedUt,
                    ["delays"] = delays,
                });
            }
            _publisher.Publish(entries, ut);
        }
    }
}
