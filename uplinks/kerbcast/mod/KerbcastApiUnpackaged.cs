using System;
using Kerbcast.Api;

namespace Gonogo.KerbcastUplink
{
    /// <summary>
    /// The members of Kerbcast.API this Uplink uses that the package it builds
    /// against does not have, found by name once. Each is null on a Kerbcast without
    /// it. Delete this class when the package moves to API 1.8, and use the members
    /// themselves.
    /// </summary>
    public sealed class KerbcastApiUnpackaged
    {
        /// <summary>The members of the Kerbcast.API that is loaded.</summary>
        public static readonly KerbcastApiUnpackaged Loaded = new KerbcastApiUnpackaged(ApiType("ShownTime"), ApiType("CommandFeed"));

        public KerbcastApiUnpackaged(Type? shownTime, Type? commandFeed)
        {
            var siteKey = shownTime?.GetProperty("SiteKey");
            var siteUntilUt = shownTime?.GetProperty("SiteUntilUt");
            if (siteKey != null && siteUntilUt != null)
            {
                SetSite = (shown, site, untilUt) =>
                {
                    siteKey.SetValue(shown, site);
                    siteUntilUt.SetValue(shown, untilUt);
                };
            }
            var chosen = commandFeed?.GetProperty("ChosenPersistentId");
            if (chosen != null)
            {
                ChosenCraft = feed => (uint)chosen.GetValue(feed)!;
            }
        }

        /// <summary>Sets <c>ShownTime.SiteKey</c> and <c>ShownTime.SiteUntilUt</c>: the member a network shows from, until the instant shown reaches the game time given.</summary>
        public Action<object, string, double>? SetSite { get; }

        /// <summary>Reads <c>CommandFeed.ChosenPersistentId</c>: the craft the last aim names, whichever instant the feed shows, and 0 for none.</summary>
        public Func<object, uint>? ChosenCraft { get; }

        /* By name, so an API older than the type itself reads as one without the members. */
        private static Type? ApiType(string name) => typeof(IKerbcast).Assembly.GetType(typeof(IKerbcast).Namespace + "." + name);
    }
}
