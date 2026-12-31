using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace Gonogo.KerbcastUplink
{
    /// <summary>One site a command camera can stand at, and how long its picture takes to be at home.</summary>
    public readonly struct CameraSiteFact
    {
        public CameraSiteFact(string siteKey, string centre, double? delaySeconds, double? lostUt = null, double? returnedUt = null)
        {
            SiteKey = siteKey;
            Centre = centre;
            DelaySeconds = delaySeconds;
            LostUt = lostUt;
            ReturnedUt = returnedUt;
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
    }

    /// <summary>
    /// What <see cref="KerbcastUplink"/> publishes on <c>kerbcast.cameraSites</c>:
    /// the wire entries for a tick's sites, and whether they differ from the last
    /// ones sent. Kept apart from the Uplink so it tests headless.
    /// </summary>
    public sealed class KerbcastCameraSitesFeed
    {
        private string? _lastSignature;

        /// <summary>The entries to publish for <paramref name="sites"/>, or null when they are the ones already sent.</summary>
        public List<object>? Next(IReadOnlyList<CameraSiteFact> sites)
        {
            var entries = new List<object>(sites.Count);
            var signature = new StringBuilder();
            foreach (var site in sites)
            {
                entries.Add(new Dictionary<string, object?>
                {
                    ["siteKey"] = site.SiteKey,
                    ["centre"] = site.Centre,
                    ["delaySeconds"] = site.DelaySeconds,
                    ["lostUt"] = site.LostUt,
                    ["returnedUt"] = site.ReturnedUt,
                });
                signature.Append(site.SiteKey).Append('|').Append(site.Centre).Append('|')
                    .Append(Text(site.DelaySeconds)).Append('|')
                    .Append(Text(site.LostUt)).Append('|')
                    .Append(Text(site.ReturnedUt)).Append(';');
            }
            var text = signature.ToString();
            if (text == _lastSignature)
            {
                return null;
            }
            _lastSignature = text;
            return entries;
        }

        private static string? Text(double? figure) => figure?.ToString("R", CultureInfo.InvariantCulture);

        /// <summary>Forgets what was sent, so the next tick publishes whatever it holds.</summary>
        public void Reset() => _lastSignature = null;
    }
}
