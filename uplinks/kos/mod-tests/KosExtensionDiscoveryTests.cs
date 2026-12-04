using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using Gonogo.KosUplink;
using Sitrep.Contract;
using Sitrep.Contract.TestSupport;
using Xunit;

namespace GonogoKosUplink.Tests
{
    /// <summary>
    /// Guards the regression the Uplink-foundation review caught: without
    /// <c>[SitrepUplink("kos")]</c> and a parameterless constructor,
    /// <c>Sitrep.Host.UplinkDiscovery</c>'s assembly scan silently skips
    /// <see cref="KosExtension"/> and the whole uplink is inert dead code
    /// in a live game. That scan itself is host-side and proved generically
    /// there (<c>UplinkDiscoveryTests.DiscoversAttributedUplinkWithParameterlessConstructor</c>);
    /// these assertions pin the two facts about this uplink that scan
    /// depends on: the attribute and the constructor. Never touches
    /// <see cref="KosExtension.Register"/> or the Unity GameObject path, so
    /// they run headlessly.
    /// </summary>
    public class KosExtensionDiscoveryTests
    {
        [Fact]
        public void KosExtension_CarriesSitrepUplinkAttribute_WithKosId()
        {
            var attr = typeof(KosExtension).GetCustomAttribute<SitrepUplinkAttribute>();

            Assert.NotNull(attr);
            Assert.Equal("kos", attr!.Id);
        }

        [Fact]
        public void KosExtension_HasPublicParameterlessConstructor()
        {
            var ctor = typeof(KosExtension).GetConstructor(System.Type.EmptyTypes);

            Assert.NotNull(ctor);
            Assert.True(ctor!.IsPublic);
        }

        [Fact]
        public void Manifest_ExpectedClientHash_MirrorsTheGeneratedConst()
        {
            /*
             * The manifest must surface whatever ExpectedClientHash.g.cs holds, and the
             * mapping either way is the invariant: an empty const reports null, so the
             * loader degrades to the two-way index==bytes check with the mod-hash arm
             * pending; a filled one reports the hash, so the loader can enforce the
             * three-way agreement.
             *
             * This asserted the null half alone until 2026-09-02, on the premise that the
             * const is only filled at release build. That premise no longer holds: kOS is
             * armed and its hash is COMMITTED, deliberately, so the parity test can fail on
             * the first byte of drift. A test pinned to the unarmed state failed the moment
             * arming landed, having described a transient condition as a rule.
             */
            var manifest = new KosExtension().Manifest;

            var expected = string.IsNullOrEmpty(ExpectedClientHash.Value)
                ? null
                : ExpectedClientHash.Value;

            Assert.Equal(expected, manifest.ExpectedClientHash);
        }

        /// <summary>
        /// Every kOS command rides the signal delay, resize included, except the
        /// one that steps a simulation open at mission control, and the
        /// manifest is not where that is said.
        ///
        /// <para>A terminal is a cursor-addressed screen diff computed at
        /// the mod's width, so a delayed resize leaves the mod diffing at the old
        /// width for a signal delay round trip and the client draws those diffs at
        /// the wrong column until the new width lands. That is a real cost and it
        /// is the lesser one. Instant, a resize would let one console reflow a terminal
        /// another console is reading in real time, and a resize is an order like
        /// any other: it changes no scene and it is not a presentation choice,
        /// which is the whole of the rule for an instant command.</para>
        ///
        /// <para>Read off the <c>[SitrepCommand]</c> rather than the manifest
        /// because that is the declaration the SDK codegen hands the client, so
        /// this is the same fact a console's countdown is drawn from.</para>
        /// </summary>
        [Fact]
        public void EveryCommandIsTaggedDelayedInTheContract()
        {
            var tagged = new Dictionary<string, DelayRole>(StringComparer.Ordinal);
            foreach (var type in typeof(KosTerminalResizeArgs).Assembly.GetTypes())
            {
                foreach (SitrepCommandAttribute attr in
                         type.GetCustomAttributes(typeof(SitrepCommandAttribute), false))
                {
                    tagged[attr.CommandId] = attr.Delay;
                }
            }

            var manifest = new KosExtension().Manifest;

            var declared = manifest.Commands.Select(c => c.Command).ToArray();
            Assert.NotEmpty(declared);
            Assert.Empty(declared.Where(id => !tagged.ContainsKey(id)));
            Assert.Empty(declared.Where(id => id != KosChannels.SimSessionCommand && tagged[id] != DelayRole.Delayed));

            Assert.Equal(DelayRole.Delayed, tagged[KosChannels.TerminalResizeCommand]);
            Assert.Equal(DelayRole.Delayed, tagged[KosChannels.KeystrokeCommand]);
            Assert.Equal(DelayRole.Delayed, tagged[KosChannels.RunCommand]);
            Assert.Equal(DelayRole.Delayed, tagged[KosChannels.FilesListCommand]);
        }

        private static bool IsArchive(string id) =>
            id.StartsWith("kos.archive.", StringComparison.Ordinal)
            || id == KosChannels.DocTopic
            || id.StartsWith(KosChannels.DocTopic + ".", StringComparison.Ordinal);

        private static bool NeedsProcessor(CommandRequirement[]? requires) =>
            requires != null && requires.Any(r => r.Kind == "part-module-researched" && r.Quantity == "kOSProcessor");

        /// <summary>
        /// Everything kOS offers on a craft works only with a CPU, so a career
        /// that has not researched one sees those widgets locked with the node to
        /// research, rather than an empty CPU list and commands that fail on
        /// dispatch.
        /// </summary>
        [Fact]
        public void EveryCpuChannelAndCommand_NeedsAResearchedProcessor()
        {
            var manifest = new KosExtension().Manifest;

            var cpuChannels = manifest.Channels.Where(c => !IsArchive(c.Topic) && c.Topic != KosChannels.AvailableTopic).ToList();
            Assert.NotEmpty(cpuChannels);
            Assert.All(cpuChannels, c => Assert.True(NeedsProcessor(c.Requires), c.Topic));
            Assert.All(manifest.Commands.Where(c => !IsArchive(c.Command) && c.Command != KosChannels.SimSessionCommand), c => Assert.True(NeedsProcessor(c.Requires), c.Command));
        }

        /// <summary>
        /// Planning answers every craft Topic it does not model as not known, so
        /// each delayed kOS Topic not held at home is declared kept at home: the
        /// CPU list and the terminal stay on the live stream while Planning is open.
        /// </summary>
        [Fact]
        public void EveryDelayedChannelNotHeldAtHome_IsKeptAtHome()
        {
            var manifest = new KosExtension().Manifest;

            var craftChannels = manifest.Channels.Where(c => c.Delay == DelayRole.Delayed && !c.HeldAtHome).ToList();
            Assert.Contains(craftChannels, c => c.Topic == KosChannels.ProcessorsTopic);
            Assert.All(craftChannels, c => Assert.True(c.KeptAtHome, c.Topic));
        }

        /// <summary>
        /// A simulation is opened by <c>kos.sim</c>, which needs the CPU
        /// researched, so the command that steps one already open states no
        /// requirement and is taken without the wait a requirement brings.
        /// </summary>
        [Fact]
        public void SteppingAnOpenSimulation_StatesNoRequirement_AndOpeningOneNeedsAProcessor()
        {
            var commands = new KosExtension().Manifest.Commands;

            Assert.True(NeedsProcessor(commands.Single(c => c.Command == KosChannels.SimCommand).Requires));
            var step = commands.Single(c => c.Command == KosChannels.SimSessionCommand);
            Assert.True(step.Requires == null || step.Requires.Length == 0);
            Assert.Equal("", step.Subject);
        }

        /// <summary>
        /// A simulation is flown at mission control and its answers go to no
        /// craft, so the answer channel is sent at once, and the command that
        /// steps one runs off the main thread. Each declaration has to pass the
        /// rules the host checks when it registers the Uplink, or it marks the
        /// whole Uplink unavailable.
        /// </summary>
        [Fact]
        public void SimulationDeclarations_PassTheRulesOfAnImmediateAnswer()
        {
            var manifest = new KosExtension().Manifest;

            var result = manifest.Channels.Single(c => c.Topic == KosChannels.SimResultTopic);
            Assert.True(result.SentAtOnce);
            Assert.Equal(DelayRole.TrueNow, result.Delay);
            Assert.False(result.PerVesselNode || result.PerLensNode || result.FollowsActiveCraft || result.HeldAtHome || result.KeptAtHome || result.Addressed);
            Assert.True(NeedsProcessor(result.Requires));

            var step = manifest.Commands.Single(c => c.Command == KosChannels.SimSessionCommand);
            Assert.True(step.OffMainThread);
            Assert.Equal("", step.Subject);
            Assert.False(step.FollowsActiveVessel);
            var tag = typeof(KosSimSessionArgs).GetCustomAttribute<SitrepCommandAttribute>();
            Assert.Equal(DelayRole.TrueNow, tag!.Delay);

            var open = manifest.Commands.Single(c => c.Command == KosChannels.SimCommand);
            Assert.False(open.OffMainThread);
            Assert.Equal(KosChannels.ArchiveResultTopic, open.Subject);
            Assert.True(manifest.Channels.Single(c => c.Topic == open.Subject).HeldAtHome);
        }

        /// <summary>
        /// The Archive and the shared texts open on it are held at mission
        /// control, so scripts can be written before any kOS part is researched,
        /// and each command is addressed to a channel held at home: a ground
        /// centre reaches it at once, a centre aboard a craft after its delay
        /// home.
        /// </summary>
        [Fact]
        public void TheArchive_IsHeldAtHome_AndNeedsNoProcessor()
        {
            var manifest = new KosExtension().Manifest;
            var channels = manifest.Channels.Where(c => IsArchive(c.Topic)).ToList();
            var commands = manifest.Commands.Where(c => IsArchive(c.Command)).ToList();

            Assert.Equal(new[] { KosChannels.ArchiveFilesTopic, KosChannels.ArchiveResultTopic, KosChannels.ArchiveChangedTopic, KosChannels.DocTopic }, channels.Select(c => c.Topic));
            Assert.All(channels, c =>
            {
                Assert.False(NeedsProcessor(c.Requires), c.Topic);
                Assert.True(c.HeldAtHome, c.Topic);
                Assert.Equal(DelayRole.Delayed, c.Delay);
            });
            Assert.Equal(11, commands.Count);
            Assert.All(commands, c =>
            {
                Assert.False(NeedsProcessor(c.Requires), c.Command);
                Assert.Contains(c.Subject, channels.Select(ch => ch.Topic));
            });
        }

        /// <summary>
        /// A client part that declares <c>requires: "kos"</c>, such as the
        /// processors' draw in Planning's prediction, is built only once
        /// <c>kos.available</c> has said true, so the manifest declares it as
        /// a ground-side fact that needs no researched processor.
        /// </summary>
        [Fact]
        public void TheManifest_DeclaresThePresenceGate_AsAGroundSideFact()
        {
            var manifest = new KosExtension().Manifest;
            var gate = Assert.Single(manifest.Channels, c => c.Topic == "kos.available");

            Assert.Equal(KosChannels.AvailableTopic, gate.Topic);
            Assert.Equal(SampleKind.Discrete, gate.Kind);
            Assert.Equal(Delivery.LossyLatest, gate.Delivery);
            Assert.Equal(DelayRole.TrueNow, gate.Delay);
            Assert.False(NeedsProcessor(gate.Requires));
        }

        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public void ThePresenceGate_PublishesWhetherKosBound(bool bound)
        {
            var host = new StarvationProbeHost(new Kernel());

            KosExtension.PublishAvailability(host, bound);

            Assert.Equal(bound, host.ChannelSources[KosChannels.AvailableTopic](null));
        }
    }
}
