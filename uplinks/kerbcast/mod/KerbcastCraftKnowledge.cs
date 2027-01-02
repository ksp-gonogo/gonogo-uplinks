using System;
using System.Collections.Generic;
using GonogoKerbcastUplink;
using Sitrep.Contract;

namespace Gonogo.KerbcastUplink
{
    /// <summary>How one command centre knows one craft, as the world model holds it this tick.</summary>
    public readonly struct CraftKnowledgeFact
    {
        public CraftKnowledgeFact(string centre, uint persistentId, CraftKnowledgeState state, double? lastKnownUt)
        {
            Centre = centre;
            PersistentId = persistentId;
            State = state;
            LastKnownUt = lastKnownUt;
        }

        /// <summary>The centre's id in the roster vocabulary: <c>ground:&lt;name&gt;</c> or <c>vessel:&lt;guid&gt;</c>.</summary>
        public string Centre { get; }

        public uint PersistentId { get; }

        public CraftKnowledgeState State { get; }

        public double? LastKnownUt { get; }
    }

    /// <summary>
    /// What <see cref="KerbcastUplink"/> publishes on <c>kerbcast.craftKnowledge</c>.
    /// Kept apart from the Uplink so it tests headless.
    /// </summary>
    public sealed class KerbcastCraftKnowledgeFeed
    {
        private readonly IChannelPublisher _publisher;

        public KerbcastCraftKnowledgeFeed(IChannelPublisher publisher) => _publisher = publisher;

        /// <summary>
        /// Offers a tick's <paramref name="facts"/>, changed or not, as
        /// <see cref="KerbcastCameraSitesFeed.Offer"/> does. A craft the centre knows
        /// nothing of is not listed, so it has no entry.
        /// </summary>
        public void Offer(IReadOnlyList<CraftKnowledgeFact> facts, double ut)
        {
            var entries = new List<object>(facts.Count);
            foreach (var fact in facts)
            {
                var state = Word(fact.State);
                if (state == null)
                {
                    continue;
                }
                entries.Add(new Dictionary<string, object?>
                {
                    ["centre"] = fact.Centre,
                    ["craftId"] = (long)fact.PersistentId,
                    ["knowledge"] = state,
                    ["lastKnownUt"] = fact.LastKnownUt,
                });
            }
            _publisher.Publish(entries, ut);
        }

        internal static string? Word(CraftKnowledgeState state) => state switch
        {
            CraftKnowledgeState.Heard => "heard",
            CraftKnowledgeState.Seen => "seen",
            CraftKnowledgeState.Modelled => "modelled",
            CraftKnowledgeState.Held => "held",
            _ => null,
        };
    }
}
