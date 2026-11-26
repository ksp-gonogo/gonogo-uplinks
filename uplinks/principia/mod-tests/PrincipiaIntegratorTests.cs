using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Threading;
using Sitrep.Contract;
using Xunit;

namespace GonogoPrincipiaUplink.Tests
{
    /// <summary>
    /// The accurate answer to propagate-from-state, up to and through the worker. The
    /// real-build test runs the shipped native half against a real <c>principia.so</c> when
    /// <c>PRINCIPIA_SO</c> names one, and passes silently where none exists, on the
    /// same terms as the other real-binary tests here.
    /// </summary>
    public class PrincipiaIntegratorTests
    {
        private const double Mu = 3.5316e12;

        private static readonly PropagationSeed Seed = new PropagationSeed(
            new StateVector(new Vector3d(700_000.0, 0.0, 0.0), new Vector3d(0.0, 2246.0, 0.0)), 1, 100.0, Mu);

        private static PrincipiaWorkerDecision MayRun =>
            PrincipiaWorkerDecision.Run(PrincipiaNumericsProvenance.Reproduced, "same machine");

        private sealed class FakeChannel : IPrincipiaWorkerChannel
        {
            public readonly List<string> Requests = new List<string>();
            public readonly Queue<string?> Replies = new Queue<string?>();
            public ManualResetEventSlim? Gate;
            public bool Disposed;

            public string? Exchange(string request)
            {
                Requests.Add(request);
                Gate?.Wait();
                return Replies.Count > 0 ? Replies.Dequeue() : null;
            }

            public void Dispose() => Disposed = true;
        }

        private const string GoodReply =
            "{\"ok\": true, \"fromUt\": 100.0, \"reachedUt\": 200.0, "
            + "\"points\": \"100.0,700000.0,0.0,0.0,0.0,2246.0,0.0;200.0,690000.0,1000.0,0.0,1.0,2.0,3.0\"}";

        private static PrincipiaIntegrator Integrator(params IPrincipiaWorkerChannel?[] channels)
        {
            var queue = new Queue<IPrincipiaWorkerChannel?>(channels);
            var integrator = new PrincipiaIntegrator(
                () => queue.Count > 0 ? queue.Dequeue() : null, () => "S\nB\t0\t\nB\t1\t0\n");
            integrator.Authorise("/lib/principia.so", "Levi-Civita", MayRun);
            return integrator;
        }

        [Fact]
        public void ABuildThatMayNotRunRefusesWithTheGatesOwnReason()
        {
            var integrator = new PrincipiaIntegrator(() => new FakeChannel(), () => "{}");
            integrator.Authorise(
                null, null, PrincipiaWorkerDecision.Refuse(PrincipiaWorkerRefusal.BuildNotConformant, "not vetted"));

            var path = integrator.Propagate(Seed, 200.0, 8);

            Assert.False(path.Solved);
            Assert.Equal(PrincipiaWords.NotInstalled, path.Refusal);
        }

        [Fact]
        public void ARefusalFromAnInternalCheckSendsThePlayerToTheLogAndWritesTheExactSentenceThere()
        {
            var logged = new System.Collections.Concurrent.ConcurrentQueue<string>();
            var before = PrincipiaWords.Log;
            PrincipiaWords.Log = logged.Enqueue;
            try
            {
                var channel = new FakeChannel();
                channel.Replies.Enqueue("{\"ok\": true, \"paths\": \"!Principia returned a path with no numbers in it\"}");
                var integrator = Integrator(channel);
                var paths = Collect(() => new List<PropagatedPath> { integrator.PropagateAbout(Seed, 1, 200.0, 2) });

                Assert.Equal("Principia couldn't work this out: check KSP's logs for detail", paths[0].Refusal);
                Assert.Contains("Principia returned a path with no numbers in it", logged);
            }
            finally
            {
                PrincipiaWords.Log = before;
            }
        }

        [Fact]
        public void AReplyTheCopyCannotReadIsToldAsAnAnswerThatCouldNotBeRead()
        {
            var path = PrincipiaIntegrator.Parse("{\"ok\": true, \"reachedUt\": 5, \"points\": \"garbage\"}", Seed);

            Assert.False(path.Solved);
            Assert.Equal("Principia's answer couldn't be read", path.Refusal);
        }

        [Fact]
        public void AnAnswerSaysItIsIntegratedAndWhichBuildMadeIt()
        {
            var channel = new FakeChannel();
            channel.Replies.Enqueue(GoodReply);

            var path = Integrator(channel).Propagate(Seed, 200.0, 8);

            Assert.True(path.Solved);
            Assert.Equal(TrajectoryKind.Integrated, path.Kind);
            Assert.Equal(200.0, path.ReachedUt);
            Assert.Equal(1, path.CentreBodyIndex);
            Assert.Equal(2, path.States.Count);
            Assert.Equal(690000.0, path.States[1].X);
                    }

        /* Asks again until every ask is answered, or five seconds pass, keeping each answer as it comes, since a refusal is told once. */
        private static List<PropagatedPath> Collect(Func<List<PropagatedPath>> ask)
        {
            var deadline = Stopwatch.StartNew();
            List<PropagatedPath>? kept = null;
            do
            {
                var paths = ask();
                kept ??= paths;
                for (var i = 0; i < paths.Count; i++)
                {
                    if (kept[i].StillWorking) kept[i] = paths[i];
                }
            }
            while (kept.Exists(p => p.StillWorking) && deadline.ElapsedMilliseconds < 5000);
            return kept;
        }

        [Fact]
        public void AsksThatArriveTogetherAreAnsweredInOnePassEachAboutItsOwnBody()
        {
            var channel = new FakeChannel();
            channel.Replies.Enqueue(
                "{\"ok\": true, \"paths\": \"200#100,700000,0,0,0,2246,0;200,690000,1000,0,1,2,3|"
                + "300#100,-12000000,0,0,0,-500,0;300,-11000000,0,0,0,-400,0\"}");
            var integrator = Integrator(channel);
            var later = new PropagationSeed(Seed.State, 1, 100.0, Mu);

            var paths = Collect(() => new List<PropagatedPath>
            {
                integrator.PropagateAbout(Seed, 1, 200.0, 2),
                integrator.PropagateAbout(later, 0, 300.0, 2),
            });

            Assert.Single(channel.Requests);
            Assert.StartsWith("B\t/lib/principia.so\t", channel.Requests[0]);
            Assert.Contains("\t2\n", channel.Requests[0].Substring(0, channel.Requests[0].IndexOf('\n') + 1));
            Assert.True(paths[0].Solved, paths[0].Refusal);
            Assert.Equal(1, paths[0].CentreBodyIndex);
            Assert.Equal(690000.0, paths[0].States[1].X);
            Assert.True(paths[1].Solved, paths[1].Refusal);
            Assert.Equal(0, paths[1].CentreBodyIndex);
            Assert.Equal(300.0, paths[1].ReachedUt);
        }

        /// <summary>
        /// The native side reads a batch exactly as the integrator writes it. With a
        /// library that does not exist, a batch it could read is refused for the library,
        /// and one it could not is refused as unreadable, so the two cannot drift apart
        /// unnoticed. Runs where the worker program is built (Linux), and passes silently
        /// elsewhere.
        /// </summary>
        [Fact]
        public void TheNativeSideReadsEveryFieldOfABatchAsTheIntegratorWritesIt()
        {
            var directory = Path.Combine(Path.GetTempPath(), "gonogo-batch-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(directory);
            var channel = PrincipiaPrivateCopy.OpenSeparateProcess(directory);
            if (channel == null)
            {
                Console.WriteLine("Skipped: the native worker is not built on this machine.");
                return;
            }

            using (channel)
            {
                var request = PrincipiaIntegrator.BatchRequest(
                    Path.Combine(directory, "no-such-principia.so"),
                    directory,
                    "S\nB\t0\t\nB\t1\t0\n",
                    new List<PrincipiaIntegrator.BatchAsk>
                    {
                        new PrincipiaIntegrator.BatchAsk(Seed, 1, 200.0, 8),
                        new PrincipiaIntegrator.BatchAsk(new PropagationSeed(Seed.State, 1, 150.0, Mu), 0, 400.0, 16),
                        new PrincipiaIntegrator.BatchAsk(new PropagationSeed(Seed.State, 1, 160.0, Mu), 1, 164.0, 5, Burn(160.0)),
                    },
                    null);

                var reply = channel.Exchange(request);

                Assert.NotNull(reply);
                Assert.DoesNotContain("could not be read", reply);
                Assert.Equal(false, PrincipiaWorkerProcess.BoolField(reply, "ok"));
            }
        }

        private static List<ThrustWindow> Burn(double from) => new List<ThrustWindow>
        {
            new ThrustWindow { Ut = from, ForceX = 60.0, Mass = 4.0, MassFlow = 17.0 },
            new ThrustWindow { Ut = from + 2.0, ForceX = 60.0, Mass = 3.966, MassFlow = 17.0 },
        };

        [Fact]
        public void ABurnGoesInTheSamePassAsACoastWithItsWindowsAsATwelfthField()
        {
            var channel = new FakeChannel();
            channel.Replies.Enqueue(
                "{\"ok\": true, \"paths\": \"200#100,700000,0,0,0,2246,0;200,690000,1000,0,1,2,3|"
                + "104#100,700000,0,0,0,2246,0;104,700100,8000,0,60,2246,0\"}");
            var integrator = Integrator(channel);

            var paths = Collect(() => new List<PropagatedPath>
            {
                integrator.PropagateAbout(Seed, 1, 200.0, 2),
                integrator.PropagateAbout(Seed, 1, 104.0, 2, Burn(100.0)),
            });

            Assert.Single(channel.Requests);
            var lines = channel.Requests[0].Split('\n');
            Assert.Equal(11, lines[1].Split('\t').Length);
            var burnLine = lines[2].Split('\t');
            Assert.Equal(13, burnLine.Length);
            Assert.Equal("100,60,0,0,4,17;102,60,0,0,3.966,17", burnLine[11]);
            Assert.Equal(Mu, double.Parse(burnLine[12], CultureInfo.InvariantCulture));
            Assert.True(paths[1].Solved, paths[1].Refusal);
            Assert.Equal(700100.0, paths[1].States[1].X);
        }

        /*
         * The native side puts a burn's craft in with its state carried one step back, and
         * stamps the first point with the plugin's time, which for a burn from the plugin's
         * start onward is the burn's own instant. Asked from before the plugin's start, the
         * craft goes in at the plugin's instant and the first point carries that later time.
         */
        [Fact]
        public void ABurnThatStartsAtItsStateIsAnswered()
        {
            var channel = new FakeChannel();
            channel.Replies.Enqueue(
                "{\"ok\": true, \"paths\": \"104#100,700000,0,0,0,2246,0;104,700100,8000,0,60,2246,0\"}");
            var integrator = Integrator(channel);

            var path = Collect(() => new List<PropagatedPath> { integrator.PropagateAbout(Seed, 1, 104.0, 2, Burn(100.0)) })[0];

            Assert.True(path.Solved, path.Refusal);
            Assert.Equal(100.0, path.States[0].Ut);
            Assert.Null(path.KnownFromUt);
        }

        [Fact]
        public void ABurnTheCopyStartedLaterThanItsStateIsRefusedWithWhereTheCopyHoldsFrom()
        {
            var channel = new FakeChannel();
            channel.Replies.Enqueue(
                "{\"ok\": true, \"paths\": \"124#120,700000,0,0,0,2246,0;124,700100,8000,0,60,2246,0\"}");
            var integrator = Integrator(channel);

            var path = Collect(() => new List<PropagatedPath> { integrator.PropagateAbout(Seed, 1, 104.0, 2, Burn(100.0)) })[0];

            Assert.False(path.Solved);
            Assert.False(path.StillWorking);
            Assert.Empty(path.States);
            Assert.Equal(120.0, path.KnownFromUt);
        }

        [Fact]
        public void ABurnWhoseWindowsStartAfterItsStateIsRefusedBeforeItReachesTheCopy()
        {
            var channel = new FakeChannel();
            var integrator = Integrator(channel);

            var path = integrator.PropagateAbout(Seed, 1, 110.0, 2, Burn(105.0));

            Assert.False(path.Solved);
            Assert.False(path.StillWorking);
            Assert.Empty(channel.Requests);
        }

        [Fact]
        public void ABatchedAskRefusedBeforeTheSolarSystemIsReadIsAskedAgainOnceItIs()
        {
            var channel = new FakeChannel();
            channel.Replies.Enqueue("{\"ok\": true, \"paths\": \"200#100,700000,0,0,0,2246,0;200,690000,1000,0,1,2,3\"}");
            var systems = new Queue<string?>(new[] { null, "S\nB\t0\t\nB\t1\t0\n" });
            var integrator = new PrincipiaIntegrator(
                () => channel, () => systems.Count > 1 ? systems.Dequeue() : systems.Peek());
            integrator.Authorise("/lib/principia.so", "Levi-Civita", MayRun);

            var early = Collect(() => new List<PropagatedPath> { integrator.PropagateAbout(Seed, 1, 200.0, 2) })[0];
            var again = Collect(() => new List<PropagatedPath> { integrator.PropagateAbout(Seed, 1, 200.0, 2) })[0];

            Assert.False(early.Solved);
            Assert.True(again.Solved, again.Refusal);
            Assert.Equal(690000.0, again.States[1].X);
        }

        [Fact]
        public void APathTheCopyCouldNotReadIsRefusedAloneAndABodyTheSystemLacksNeverReachesIt()
        {
            var channel = new FakeChannel();
            channel.Replies.Enqueue("{\"ok\": true, \"paths\": \"!Principia returned a path with no numbers in it\"}");
            var integrator = Integrator(channel);

            var paths = Collect(() => new List<PropagatedPath>
            {
                integrator.PropagateAbout(Seed, 1, 200.0, 2),
                integrator.PropagateAbout(Seed, 7, 200.0, 2),
            });

            Assert.Equal(PrincipiaWords.Unworked, paths[0].Refusal);
            Assert.False(paths[1].Solved);
            Assert.Equal(PrincipiaWords.Unworked, paths[1].Refusal);
            Assert.DoesNotContain("\t7\n", channel.Requests[0]);
        }

        [Fact]
        public void ASlowAnswerNeverHoldsTheCallerAndIsThereForTheNextAsk()
        {
            var channel = new FakeChannel { Gate = new ManualResetEventSlim(false) };
            channel.Replies.Enqueue(GoodReply);
            var integrator = Integrator(channel);

            var first = integrator.Propagate(Seed, 200.0, 8);
            Assert.False(first.Solved);
            Assert.True(first.StillWorking);

            channel.Gate.Set();
            var deadline = Stopwatch.StartNew();
            PropagatedPath next;
            do
            {
                next = integrator.Propagate(Seed, 200.0, 8);
            }
            while (!next.Solved && deadline.ElapsedMilliseconds < 5000);

            Assert.True(next.Solved);
            Assert.Single(channel.Requests);
        }

        [Fact]
        public void TheFirstFailureStopsForecastsForTheSessionAndSaysSo()
        {
            var dead = new FakeChannel();
            var unused = new FakeChannel();
            unused.Replies.Enqueue(GoodReply);
            var logged = new List<string>();
            var queue = new Queue<IPrincipiaWorkerChannel?>(new IPrincipiaWorkerChannel?[] { dead, unused });
            var integrator = new PrincipiaIntegrator(
                () => queue.Dequeue(), () => "S\nB\t0\t\nB\t1\t0\n", "", null, (_, m) => logged.Add(m));
            integrator.Authorise("/lib/principia.so", "Levi-Civita", MayRun);

            var first = integrator.Propagate(Seed, 200.0, 8);
            var again = integrator.Propagate(Seed, 300.0, 8);

            Assert.False(first.Solved);
            Assert.False(again.Solved);
            Assert.False(again.StillWorking);
            Assert.Empty(unused.Requests);
            Assert.Equal(PrincipiaIntegrator.StoppedSentence, integrator.StoppedReason);
            Assert.Contains(logged, line => line.Contains("UT 100"));
        }

        /// <summary>A field of a request's first line.</summary>
        private static string Field(string request, int index) => request.Split('\n')[0].Split('\t')[index];

        private static double RotationField(string request) =>
            double.Parse(Field(request, 13), System.Globalization.CultureInfo.InvariantCulture);

        [Fact]
        public void EachAskGivesTheCopyTheFrameTheGameHadAtItsSeed()
        {
            // The copy was built when the frame stood at 320.0003 degrees; the game's frame
            // turns with Kerbin below the threshold, so each seed has an angle of its own.
            var frame = new PrincipiaGameFrame();
            for (var ut = 0.0; ut <= 4000.0; ut += 1.0)
            {
                frame.Adopt(ut, (320.0003 + (ut * 360.0 / 21600.0)) % 360.0, 1);
            }
            var channel = new FakeChannel();
            channel.Replies.Enqueue(GoodReply);
            channel.Replies.Enqueue(GoodReply);
            var integrator = new PrincipiaIntegrator(
                () => channel, () => "S\tJD1\tJD2\t320.0003\nB\t1\t0\n", "", null, null, null, frame.At);
            integrator.Authorise("/lib/principia.so", "Levi-Civita", MayRun);

            integrator.Propagate(Seed, 200.0, 8);
            integrator.Propagate(new PropagationSeed(Seed.State, 1, 3700.0, Mu), 3800.0, 8);

            Assert.Equal(2, channel.Requests.Count);
            Assert.Equal(frame.At(Seed.Ut)!.Value.RotationDegrees, RotationField(channel.Requests[0]), 9);
            Assert.Equal(frame.At(3700.0)!.Value.RotationDegrees, RotationField(channel.Requests[1]), 9);
            // The second seed is an hour on, past a whole turn of 360 degrees.
            Assert.Equal((320.0003 + (3700.0 * 360.0 / 21600.0)) % 360.0, RotationField(channel.Requests[1]), 6);
            Assert.Equal("1", Field(channel.Requests[0], 14));
        }

        [Fact]
        public void TheSeedGoesIntoTheCopysFrameAndThePathComesBackInTheGamesFixedFrame()
        {
            // Below the threshold the copy works in the game's frame turned 90 degrees about
            // the pole; the seed and the path stay in the fixed frame the game's elements use.
            var channel = new FakeChannel();
            channel.Replies.Enqueue(
                "{\"ok\": true, \"reachedUt\": 200, \"points\": \"100,0,-700000,0,2246,0,0;200,0,-700000,0,2246,0,0\"}");
            var integrator = new PrincipiaIntegrator(
                () => channel, () => "S\tJD1\tJD2\t0\nB\t1\t0\n", "", null, null, null, _ => new PrincipiaFrameAt(90.0, 1));
            integrator.Authorise("/lib/principia.so", "Levi-Civita", MayRun);

            var path = integrator.Propagate(Seed, 200.0, 2);

            var request = channel.Requests[0];
            Assert.Equal(0.0, double.Parse(Field(request, 4), System.Globalization.CultureInfo.InvariantCulture), 6);
            Assert.Equal(-700_000.0, double.Parse(Field(request, 5), System.Globalization.CultureInfo.InvariantCulture), 6);
            Assert.Equal(2246.0, double.Parse(Field(request, 7), System.Globalization.CultureInfo.InvariantCulture), 6);
            Assert.Equal(0.0, double.Parse(Field(request, 8), System.Globalization.CultureInfo.InvariantCulture), 6);
            Assert.True(path.Solved, path.Refusal);
            Assert.Equal(700_000.0, path.States[1].X, 6);
            Assert.Equal(0.0, path.States[1].Y, 6);
            Assert.Equal(0.0, path.States[1].Vx, 6);
            Assert.Equal(2246.0, path.States[1].Vy, 6);
        }

        [Fact]
        public void ASeedFromBeforeAnyRecordedRotationIsRefusedRatherThanPlacedInTheWrongFrame()
        {
            var frame = new PrincipiaGameFrame();
            frame.Adopt(5000.0, 10.0, 1);
            var channel = new FakeChannel();
            channel.Replies.Enqueue(GoodReply);
            var integrator = new PrincipiaIntegrator(
                () => channel, () => "S\tJD1\tJD2\t0\nB\t1\t0\n", "", null, null, null, frame.At);
            integrator.Authorise("/lib/principia.so", "Levi-Civita", MayRun);

            var path = integrator.Propagate(Seed, 200.0, 8);

            Assert.False(path.Solved);
            Assert.Empty(channel.Requests);
            Assert.Null(integrator.StoppedReason);
        }

        private static PrincipiaGameFrame FrameFromZero()
        {
            var frame = new PrincipiaGameFrame();
            frame.Adopt(0.0, 10.0, 1);
            frame.Adopt(10.0, 11.0, 1);
            return frame;
        }

        private static PrincipiaIntegrator FramedIntegrator(PrincipiaGameFrame frame, FakeChannel channel)
        {
            var integrator = new PrincipiaIntegrator(
                () => channel, () => "S\tJD1\tJD2\t0\nB\t0\t\nB\t1\t0\n", "", null, null, null, frame.At, () => frame.FirstUt);
            integrator.Authorise("/lib/principia.so", "Levi-Civita", MayRun);
            return integrator;
        }

        [Fact]
        public void ABurnAfterTheMainBodyChangesGoesInAPassFramedOnItsOwnMainBody()
        {
            var channel = new FakeChannel();
            channel.Replies.Enqueue("{\"ok\": true, \"paths\": \"200#100,700000,0,0,0,2246,0;200,690000,1000,0,1,2,3\"}");
            channel.Replies.Enqueue("{\"ok\": true, \"paths\": \"164#160,700000,0,0,0,2246,0;164,700100,8000,0,60,2246,0\"}");
            var integrator = new PrincipiaIntegrator(
                () => channel, () => "S\tJD1\tJD2\t0\nB\t0\t\nB\t1\t0\n", "", null, null, null,
                ut => new PrincipiaFrameAt(0.0, ut < 150.0 ? 1 : 0));
            integrator.Authorise("/lib/principia.so", "Levi-Civita", MayRun);
            var burnSeed = new PropagationSeed(Seed.State, 1, 160.0, Mu);
            var parentAboutZero = new StateVector(new Vector3d(1e10, 0.0, 0.0), new Vector3d(0.0, 9000.0, 0.0));

            var paths = Collect(() => new List<PropagatedPath>
            {
                integrator.PropagateAbout(Seed, 1, 200.0, 2),
                integrator.PropagateAbout(burnSeed, 1, 164.0, 2, Burn(160.0), parentAboutZero),
            });

            Assert.Equal(2, channel.Requests.Count);
            Assert.Equal("1", channel.Requests[0].Split('\n')[0].Split('\t')[4]);
            Assert.Equal("0", channel.Requests[1].Split('\n')[0].Split('\t')[4]);
            Assert.True(paths[0].Solved, paths[0].Refusal);
            Assert.True(paths[1].Solved, paths[1].Refusal);
            Assert.Equal(700100.0, paths[1].States[1].X);
        }

        [Fact]
        public void ABurnLongerThanTheLongestFlownIsRefusedAndNeverHoldsAPass()
        {
            var channel = new FakeChannel();
            channel.Replies.Enqueue("{\"ok\": true, \"paths\": \"200#100,700000,0,0,0,2246,0;200,690000,1000,0,1,2,3\"}");
            var integrator = Integrator(channel);

            var tooLong = integrator.PropagateAbout(Seed, 1, Seed.Ut + PrincipiaIntegrator.MaxBurnSeconds + 1.0, 2, Burn(100.0));
            var coast = Collect(() => new List<PropagatedPath> { integrator.PropagateAbout(Seed, 1, 200.0, 2) })[0];

            Assert.False(tooLong.Solved);
            Assert.False(tooLong.StillWorking);
            Assert.True(coast.Solved, coast.Refusal);
            Assert.Single(channel.Requests);
            Assert.DoesNotContain("100,60,0,0,4,17", channel.Requests[0]);
        }

        [Fact]
        public void ASingleAskBeforeTheFirstGameReadingIsRefusedWithWhereItCanBeAnswered()
        {
            var channel = new FakeChannel();
            var integrator = FramedIntegrator(FrameFromZero(), channel);

            var path = integrator.Propagate(new PropagationSeed(Seed.State, 1, -1000.0, Mu), -900.0, 8);

            Assert.False(path.Solved);
            Assert.Equal(0.0, path.KnownFromUt);
            Assert.Empty(channel.Requests);
        }

        [Fact]
        public void ABatchedAskBeforeTheFirstGameReadingIsRefusedWithWhereItCanBeAnswered()
        {
            var channel = new FakeChannel();
            var integrator = FramedIntegrator(FrameFromZero(), channel);

            var paths = Collect(() => new List<PropagatedPath>
            {
                integrator.PropagateAbout(new PropagationSeed(Seed.State, 1, -1000.0, Mu), 1, -900.0, 2),
            });

            Assert.False(paths[0].Solved);
            Assert.Equal(0.0, paths[0].KnownFromUt);
            Assert.Empty(channel.Requests);
        }

        /// <summary>
        /// Moho's grid from where Principia holds it, asked in the same pass as another
        /// body's grid that still starts before then: the instants are the Tracking
        /// Station's, as the app sent them.
        /// </summary>
        [Fact]
        public void AnAskFromTheFirstReadingIsAnsweredWhenAnEarlierAskSharesItsPass()
        {
            var channel = new FakeChannel();
            channel.Replies.Enqueue(
                "{\"ok\": true, \"paths\": \"40925.79526106751#0,6286981357.7,-568675813.5,-198406810.6,1048.5,12055.6,-1435.0;"
                + "40925.79526106751,6305342160.5,-73716283.6,-256286173.6,-152.3,12116.8,-1391.6\"}");
            var integrator = FramedIntegrator(FrameFromZero(), channel);
            var earlier = new PropagationSeed(Seed.State, 0, -17310.58357334227, Mu);
            var fromFirst = new PropagationSeed(Seed.State, 0, 0.0, Mu);

            var paths = Collect(() => new List<PropagatedPath>
            {
                integrator.PropagateAbout(earlier, 0, 30898.026821304644, 7),
                integrator.PropagateAbout(fromFirst, 0, 40925.79526106751, 6),
            });

            Assert.False(paths[0].Solved);
            Assert.Equal(0.0, paths[0].KnownFromUt);
            Assert.True(paths[1].Solved, paths[1].Refusal);
            Assert.Null(paths[1].KnownFromUt);
            var request = Assert.Single(channel.Requests);
            Assert.DoesNotContain("-17310.58357334227", request);
        }

        /// <summary>
        /// Kerbin's grid as two catalogue refits in a row give it: every instant moves in its
        /// seventh digit except the horizon it is cut at.
        /// </summary>
        [Fact]
        public void TwoGridsFromConsecutiveRefitsAreOneQuestionAnsweredInOnePass()
        {
            var channel = new FakeChannel();
            channel.Replies.Enqueue(
                "{\"ok\": true, \"paths\": \"15000#3000,2e10,0,0,0,9000,0;15000,2e10,1e8,0,0,9000,0|"
                + "15000#3000,7e9,0,0,0,800,0;15000,7e9,1e7,0,0,800,0\"}");
            var integrator = Integrator(channel);
            var kerbin = new StateVector(new Vector3d(1.36e10, 0.0, 0.0), new Vector3d(0.0, 9285.0, 0.0));
            var before = new List<double> { 3_378.4466871, 3_941.8616871, 14_543.788736827533 };
            var after = new List<double> { 3_378.4469912, 3_941.8619912, 14_543.788736827533 };

            var first = PrincipiaBodyTable.Build(1, 0, before, _ => kerbin, integrator.PropagateAbout, 1024, 1e9, 0.0);
            var deadline = Stopwatch.StartNew();
            PropagatedPath second;
            do
            {
                second = PrincipiaBodyTable.Build(1, 0, after, _ => kerbin, integrator.PropagateAbout, 1024, 1e9, 0.0);
            }
            while (second.StillWorking && deadline.ElapsedMilliseconds < 5000);

            Assert.True(first.StillWorking);
            Assert.True(second.Solved, second.Refusal);
            Assert.Single(channel.Requests);
        }

        /// <summary>
        /// Duna's grid as two polls a second apart sent it on a cold load: whole multiples of a
        /// step the catalogue refit moves, so every instant after the first differs, the last
        /// included.
        /// </summary>
        [Fact]
        public void AGridWhoseLastInstantMovesBetweenPollsIsAnsweredByTheNextPoll()
        {
            var channel = new FakeChannel();
            channel.Replies.Enqueue(
                "{\"ok\": true, \"paths\": \"19200#0,3e10,0,0,0,9000,0;19200,3e10,1e8,0,0,9000,0|"
                + "19200#0,1e10,0,0,0,800,0;19200,1e10,1e7,0,0,800,0\"}");
            var integrator = Integrator(channel);
            var duna = new StateVector(new Vector3d(2.07e10, 0.0, 0.0), new Vector3d(0.0, 7915.0, 0.0));
            List<double> Multiples(double step)
            {
                var uts = new List<double>();
                for (var k = 0; k <= 66; k++)
                {
                    uts.Add(k * step);
                }
                return uts;
            }
            var polled = Multiples(289.7548864194889);
            var polledAgain = Multiples(289.75472996991857);

            var first = PrincipiaBodyTable.Build(1, 0, polled, _ => duna, integrator.PropagateAbout, 1024, 1e9, 0.0);
            var deadline = Stopwatch.StartNew();
            PropagatedPath second;
            do
            {
                second = PrincipiaBodyTable.Build(1, 0, polledAgain, _ => duna, integrator.PropagateAbout, 1024, 1e9, 0.0);
            }
            while (second.StillWorking && deadline.ElapsedMilliseconds < 5000);

            Assert.True(first.StillWorking);
            Assert.True(second.Solved, second.Refusal);
            Assert.Equal(polledAgain.Count, second.States.Count);
            Assert.Equal(polledAgain[66], second.States[66].Ut);
            Assert.Single(channel.Requests);
        }

        [Fact]
        public void AnAskFromWhereTheRefusalSaidItCanBeAnsweredIsAnswered()
        {
            var channel = new FakeChannel();
            channel.Replies.Enqueue(
                "{\"ok\": true, \"fromUt\": 0.0, \"reachedUt\": 100.0, "
                + "\"points\": \"0.0,700000.0,0.0,0.0,0.0,2246.0,0.0;100.0,690000.0,1000.0,0.0,1.0,2.0,3.0\"}");
            var integrator = FramedIntegrator(FrameFromZero(), channel);
            var refused = integrator.Propagate(new PropagationSeed(Seed.State, 1, -1000.0, Mu), -900.0, 8);

            var path = integrator.Propagate(new PropagationSeed(Seed.State, 1, refused.KnownFromUt!.Value, Mu), 100.0, 8);

            Assert.True(path.Solved, path.Refusal);
        }

        [Fact]
        public void AFatalCheckIsLoggedWithItsTextAndTheStateThatCausedIt()
        {
            var channel = new FakeChannel();
            channel.Replies.Enqueue(
                "{\"ok\": false, \"caught\": true, \"reason\": \"a fatal check was caught\", \"check\": \"map_util.hpp:63] Check failed: Map key not found: 999\"}");
            var logged = new List<KeyValuePair<UplinkLogLevel, string>>();
            var integrator = new PrincipiaIntegrator(
                () => channel,
                () => "S\nB\t1\t0\n",
                "",
                null,
                (level, message) => logged.Add(new KeyValuePair<UplinkLogLevel, string>(level, message)));
            integrator.Authorise("/lib/principia.so", "Levi-Civita", MayRun);

            integrator.Propagate(Seed, 200.0, 8);

            var line = Assert.Single(logged);
            Assert.Equal(UplinkLogLevel.Error, line.Key);
            Assert.Contains("Map key not found: 999", line.Value);
            Assert.Contains("UT 100", line.Value);
            Assert.Contains("700000", line.Value);
        }

        [Fact]
        public void AStateNoCraftCanBeInNeverReachesTheCopy()
        {
            var channel = new FakeChannel();
            var integrator = Integrator(channel);
            var zero = new PropagationSeed(new StateVector(default, default), 1, 100.0, Mu);
            var nan = new PropagationSeed(
                new StateVector(new Vector3d(double.NaN, 0, 0), new Vector3d(0, 1, 0)), 1, 100.0, Mu);
            var unknownBody = new PropagationSeed(Seed.State, 99, 100.0, Mu);

            Assert.False(integrator.Propagate(zero, 200.0, 8).Solved);
            Assert.False(integrator.Propagate(nan, 200.0, 8).Solved);
            Assert.False(integrator.Propagate(unknownBody, 200.0, 8).Solved);

            Assert.Empty(channel.Requests);
        }

        [Fact]
        public void NoWorkerOnThisMachineIsARefusalNotAConic()
        {
            var path = Integrator(new IPrincipiaWorkerChannel?[] { null }).Propagate(Seed, 200.0, 8);

            Assert.False(path.Solved);
            Assert.Equal(TrajectoryKind.Unspecified, path.Kind);
        }

        [Fact]
        public void TheProviderAnswersAnAnalyticAskWithItsConicAndAnAccurateOneWithTheBuild()
        {
            var channel = new FakeChannel();
            channel.Replies.Enqueue(GoodReply);
            var provider = new PrincipiaPropagationProvider(
                new ConicAnswer(),
                () => null,
                _ => new PrincipiaPerturber[0],
                _ => null,
                integrator: Integrator(channel));

            var analytic = provider.PropagateFromState(Seed, 200.0, 8, PropagationCertification.Unbounded);
            var accurate = provider.PropagateFromState(Seed, 200.0, 8, PropagationCertification.CertifiedOnly);

            Assert.Equal(TrajectoryKind.Analytic, analytic.Kind);
            Assert.Empty(channel.Requests.FindAll(r => r.Contains("analytic")));
            Assert.Equal(TrajectoryKind.Integrated, accurate.Kind);
        }

        [Fact]
        public void AProviderWithNoBuildRefusesAnAccurateAskRatherThanAnsweringWithAConic()
        {
            var provider = new PrincipiaPropagationProvider(
                new ConicAnswer(), () => null, _ => new PrincipiaPerturber[0], _ => null);

            var path = provider.PropagateFromState(Seed, 200.0, 8, PropagationCertification.CertifiedOnly);

            Assert.False(path.Solved);
            Assert.Equal(TrajectoryKind.Unspecified, path.Kind);
        }

        [Fact]
        public void ADisplacedSolverThatCannotAnswerFromAStateRefusesAnAnalyticAsk()
        {
            var provider = new PrincipiaPropagationProvider(
                new ConicWithoutFromState(), () => null, _ => new PrincipiaPerturber[0], _ => null);

            var path = provider.PropagateFromState(Seed, 200.0, 8, PropagationCertification.Unbounded);

            Assert.False(path.Solved);
            Assert.False(string.IsNullOrEmpty(path.Refusal));
        }

        [Fact]
        public void AnUnspecifiedAskIsAnAccurateOne()
        {
            var provider = new PrincipiaPropagationProvider(
                new ConicAnswer(), () => null, _ => new PrincipiaPerturber[0], _ => null);

            var path = provider.PropagateFromState(Seed, 200.0, 8, PropagationCertification.Unspecified);

            Assert.False(path.Solved);
        }

        private sealed class ConicAnswer : ConicWithoutFromState, IPropagationFromState
        {
            public PropagatedPath PropagateFromState(PropagationSeed seed, double toUt, int maxPoints, PropagationCertification certification) =>
                new PropagatedPath { Solved = true, Kind = TrajectoryKind.Analytic, ReachedUt = toUt };
        }

        private class ConicWithoutFromState : IPropagationProvider
        {
            public string ProviderId => "conic-answer";

            public StateVector Solve(PropagationTarget target, PropagationFrame frame, double ut) => default;

            public void SolveMany(PropagationTarget target, PropagationFrame frame, IReadOnlyList<double> uts, StateVector[] into)
            {
            }

            public double? CharacteristicCycleSeconds(PropagationTarget target) => null;

            public RadiusExtremes? RadiusExtremesOf(PropagationTarget target) => null;

            public bool CanPropagate(PropagationTarget target, PropagationFrame frame, double fromUt, double toUt) => true;

            public ClosestApproach? SolveClosestApproach(PropagationTarget subject, PropagationTarget other, PropagationFrame frame, double fromUt, double toUt) => null;
        }

        private static PropagatedPath PathStartingAt(double ut) => new PropagatedPath
        {
            Solved = true,
            Kind = TrajectoryKind.Integrated,
            States = { new BodyState { Ut = ut, X = 1.0 }, new BodyState { Ut = ut + 10.0, X = 2.0 } },
            ReachedUt = ut + 10.0,
        };

        [Fact]
        public void APathTheCopyStartedLaterThanItsSeedIsRefusedWithWhereTheCopyHoldsFrom()
        {
            var path = PrincipiaIntegrator.FromItsSeed(PathStartingAt(0.0), -500.0);

            Assert.False(path.Solved);
            Assert.False(path.StillWorking);
            Assert.Empty(path.States);
            Assert.Equal(0.0, path.KnownFromUt);
            Assert.Contains("before its own start", path.Refusal);
        }

        [Fact]
        public void APathThatStartsAtItsSeedIsLeftAsItIs()
        {
            var asked = PathStartingAt(120.0);

            Assert.Same(asked, PrincipiaIntegrator.FromItsSeed(asked, 120.0));
        }

        [Fact]
        public void ASystemIsWrittenWithTheConfigsOwnStringsAndEmptyFieldsForWhatItLacks()
        {
            var system = new PrincipiaWorkerSystem { GameEpoch = "JD1", SolarSystemEpoch = "JD2" };
            system.Bodies.Add(new PrincipiaWorkerBody
            {
                Index = 0,
                Name = "Sun \"A\"",
                GravitationalParameter = "1.5 m^3/s^2",
            });
            system.Bodies.Add(new PrincipiaWorkerBody
            {
                Index = 1,
                ParentIndex = 0,
                Name = "B",
                GravitationalParameter = "2 km^3/s^2",
                Elements = new PrincipiaWorkerElements { Eccentricity = 0.25 },
            });

            var text = system.ToText();

            Assert.StartsWith("S\tJD1\tJD2\t0\n", text);
            Assert.Contains("\nB\t1\t0\tB\t2 km^3/s^2\t", text);
            Assert.Contains("B\t0\t\tSun \"A\"\t", text);
            Assert.Contains("\nE\t0.25\t", text);
        }

        [Fact]
        public void TheRealBuildIntegratesInsideThisProcess() => TheRealBuildIntegrates(PrincipiaPrivateCopy.Open);

        [Fact]
        public void TheRealBuildIntegratesInASeparateProcess() => TheRealBuildIntegrates(PrincipiaPrivateCopy.OpenSeparateProcess);

        /// <summary>The Sun, Kerbin and the Mun at their stock values, for a test where the Mun's pull matters.</summary>
        private static PrincipiaWorkerSystem KerbinAndMun()
        {
            var system = new PrincipiaWorkerSystem { GameEpoch = "JD2451545", SolarSystemEpoch = "JD2451545" };
            system.Bodies.Add(new PrincipiaWorkerBody
            {
                Index = 0,
                Name = "Sun",
                GravitationalParameter = "1.1723328e18 m^3/s^2",
                ReferenceInstant = "JD2451545.0",
                MinRadius = "261600000 m",
                MeanRadius = "261600000 m",
                MaxRadius = "261600000 m",
                AtmosphereDepth = "0 m",
                AxisRightAscension = "-90 deg",
                AxisDeclination = "90 deg",
                ReferenceAngle = "0 deg",
                AngularFrequency = "1.2e-6 rad/s",
            });
            system.Bodies.Add(new PrincipiaWorkerBody
            {
                Index = 1,
                ParentIndex = 0,
                Name = "Kerbin",
                GravitationalParameter = "3.5316e12 m^3/s^2",
                ReferenceInstant = "JD2451545.0",
                MinRadius = "600000 m",
                MeanRadius = "600000 m",
                MaxRadius = "600000 m",
                AtmosphereDepth = "70000 m",
                AxisRightAscension = "-90 deg",
                AxisDeclination = "90 deg",
                ReferenceAngle = "90 deg",
                AngularFrequency = "2.9e-4 rad/s",
                Elements = new PrincipiaWorkerElements
                {
                    MeanMotion = Math.Sqrt(1.1723328e18 / Math.Pow(13599840256.0, 3.0)),
                    MeanAnomaly = 3.14,
                },
            });
            system.Bodies.Add(new PrincipiaWorkerBody
            {
                Index = 2,
                ParentIndex = 1,
                Name = "Mun",
                GravitationalParameter = "6.5138398e10 m^3/s^2",
                ReferenceInstant = "JD2451545.0",
                MinRadius = "200000 m",
                MeanRadius = "200000 m",
                MaxRadius = "200000 m",
                AtmosphereDepth = "0 m",
                AxisRightAscension = "-90 deg",
                AxisDeclination = "90 deg",
                ReferenceAngle = "0 deg",
                AngularFrequency = "4.5e-5 rad/s",
                Elements = new PrincipiaWorkerElements
                {
                    MeanMotion = Math.Sqrt(3.5316e12 / Math.Pow(12000000.0, 3.0)),
                    MeanAnomaly = 1.7,
                },
            });
            return system;
        }

        [Fact]
        public void TheRealBuildGivesTheSamePathWhateverRotationTheGamesFrameHasTurnedTo()
        {
            var library = Environment.GetEnvironmentVariable("PRINCIPIA_SO");
            if (string.IsNullOrEmpty(library) || !File.Exists(library))
            {
                Console.WriteLine("Skipped: set PRINCIPIA_SO to a principia.so, with its libc++ beside it on LD_LIBRARY_PATH.");
                return;
            }
            var directory = Path.Combine(Path.GetTempPath(), "gonogo-principia-test");
            Directory.CreateDirectory(directory);
            var system = KerbinAndMun();
            var seed = new PropagationSeed(
                new StateVector(new Vector3d(700_000.0, 0.0, 0.0), new Vector3d(0.0, Math.Sqrt(Mu / 700_000.0), 0.0)),
                1,
                0.0,
                Mu);

            // The same craft, in the same fixed frame, asked while the game's frame stood at
            // two different rotations. Relative to Kerbin alone the two would agree anyway;
            // the Mun's pull is what tells a craft placed in the wrong frame.
            PropagatedPath PathAt(double rotation)
            {
                var integrator = new PrincipiaIntegrator(
                    () => PrincipiaPrivateCopy.Open(directory), system.ToText, directory, null, null, null,
                    _ => new PrincipiaFrameAt(rotation, 1));
                integrator.Authorise(library, "Levi-Civita", MayRun);
                var deadline = Stopwatch.StartNew();
                PropagatedPath path;
                do
                {
                    path = integrator.Propagate(seed, 3600.0, 16);
                }
                while (!path.Solved && path.StillWorking && deadline.ElapsedMilliseconds < 60000);
                Assert.True(path.Solved, path.Refusal);
                return path;
            }

            var still = PathAt(0.0);
            var turned = PathAt(230.0);

            var a = still.States[still.States.Count - 1];
            var b = turned.States[turned.States.Count - 1];
            var apart = Math.Sqrt(((a.X - b.X) * (a.X - b.X)) + ((a.Y - b.Y) * (a.Y - b.Y)) + ((a.Z - b.Z) * (a.Z - b.Z)));
            Assert.True(apart < 0.01, "an hour on, the two paths are " + apart + " m apart");
        }

        /// <summary>
        /// On the real build, a burn starts from its state at its own instant. The copy takes a
        /// loaded part's state as one step old and carries it up to the present when the part
        /// goes in, so a part given the burn's state as it stands lands a step ahead. One second
        /// in, a 60 kN push on 4 t has moved the craft half of 15 m/s² times a second squared,
        /// 7.5 m, from its coasting twin.
        /// </summary>
        [Fact]
        public void TheRealBuildStartsABurnFromItsStateAtItsOwnInstant()
        {
            var library = Environment.GetEnvironmentVariable("PRINCIPIA_SO");
            if (string.IsNullOrEmpty(library) || !File.Exists(library))
            {
                Console.WriteLine("Skipped: set PRINCIPIA_SO to a principia.so, with its libc++ beside it on LD_LIBRARY_PATH.");
                return;
            }
            var directory = Path.Combine(Path.GetTempPath(), "gonogo-principia-test");
            Directory.CreateDirectory(directory);
            var system = KerbinAndMun();
            var speed = Math.Sqrt(Mu / 700_000.0);
            var seed = new PropagationSeed(
                new StateVector(new Vector3d(700_000.0, 0.0, 0.0), new Vector3d(0.0, speed, 0.0)), 1, 1000.0, Mu);
            var burn = new List<ThrustWindow>
            {
                new ThrustWindow { Ut = 1000.0, ForceY = 60.0, Mass = 4.0, MassFlow = 17.0 },
                new ThrustWindow { Ut = 1002.0, ForceY = 60.0, Mass = 3.966, MassFlow = 17.0 },
            };
            var integrator = new PrincipiaIntegrator(
                () => PrincipiaPrivateCopy.Open(directory), system.ToText, directory, null, null, null,
                _ => new PrincipiaFrameAt(0.0, 1));
            integrator.Authorise(library, "test build", MayRun);

            var deadline = Stopwatch.StartNew();
            PropagatedPath coast, burning;
            do
            {
                coast = integrator.PropagateAbout(seed, 1, 1004.0, 5);
                burning = integrator.PropagateAbout(seed, 1, 1004.0, 5, burn);
            }
            while ((!coast.Solved || !burning.Solved) && (coast.StillWorking || burning.StillWorking)
                   && deadline.ElapsedMilliseconds < 60000);

            Assert.True(coast.Solved, coast.Refusal);
            Assert.True(burning.Solved, burning.Refusal);
            var c = coast.States[1];
            var b = burning.States[1];
            var apart = Math.Sqrt(((b.X - c.X) * (b.X - c.X)) + ((b.Y - c.Y) * (b.Y - c.Y)) + ((b.Z - c.Z) * (b.Z - c.Z)));
            Assert.True(Math.Abs(apart - 7.5) < 0.5, "one second in, the burn is " + apart + " m from its coasting twin");
        }

        private static void TheRealBuildIntegrates(Func<string, IPrincipiaWorkerChannel?> route)
        {
            var library = Environment.GetEnvironmentVariable("PRINCIPIA_SO");
            if (string.IsNullOrEmpty(library) || !File.Exists(library))
            {
                Console.WriteLine("Skipped: set PRINCIPIA_SO to a principia.so, with its libc++ beside it on LD_LIBRARY_PATH.");
                return;
            }

            var directory = Path.Combine(Path.GetTempPath(), "gonogo-principia-test");
            Directory.CreateDirectory(directory);
            var system = new PrincipiaWorkerSystem { GameEpoch = "JD2451545", SolarSystemEpoch = "JD2451545" };
            system.Bodies.Add(new PrincipiaWorkerBody
            {
                Index = 0,
                Name = "Sun",
                GravitationalParameter = "1.1723328e18 m^3/s^2",
                ReferenceInstant = "JD2451545.0",
                MinRadius = "261600000 m",
                MeanRadius = "261600000 m",
                MaxRadius = "261600000 m",
                AtmosphereDepth = "0 m",
                AxisRightAscension = "-90 deg",
                AxisDeclination = "90 deg",
                ReferenceAngle = "0 deg",
                AngularFrequency = "1.2e-6 rad/s",
            });
            system.Bodies.Add(new PrincipiaWorkerBody
            {
                Index = 1,
                ParentIndex = 0,
                Name = "Kerbin",
                GravitationalParameter = "3.5316e12 m^3/s^2",
                ReferenceInstant = "JD2451545.0",
                MinRadius = "600000 m",
                MeanRadius = "600000 m",
                MaxRadius = "600000 m",
                AtmosphereDepth = "70000 m",
                AxisRightAscension = "-90 deg",
                AxisDeclination = "90 deg",
                ReferenceAngle = "90 deg",
                AngularFrequency = "2.9e-4 rad/s",
                Elements = new PrincipiaWorkerElements
                {
                    MeanMotion = Math.Sqrt(1.1723328e18 / Math.Pow(13599840256.0, 3.0)),
                    MeanAnomaly = 3.14,
                },
            });

            var force = 0;
            var logged = new List<string>();
            var integrator = new PrincipiaIntegrator(
                () => route(directory), system.ToText, directory, () => force-- > 0, (_, message) => logged.Add(message),
                null, _ => new PrincipiaFrameAt(37.5, 1));
            integrator.Authorise(library, "test build", MayRun);
            var seed = new PropagationSeed(
                new StateVector(new Vector3d(700_000.0, 0.0, 0.0), new Vector3d(0.0, Math.Sqrt(Mu / 700_000.0), 0.0)),
                1,
                0.0,
                Mu);

            var deadline = Stopwatch.StartNew();
            PropagatedPath path;
            do
            {
                path = integrator.Propagate(seed, 1000.0, 16);
            }
            while (!path.Solved && path.StillWorking && deadline.ElapsedMilliseconds < 60000);

            Assert.True(path.Solved, path.Refusal);
            Assert.Equal(TrajectoryKind.Integrated, path.Kind);
            Assert.Equal(1000.0, path.ReachedUt!.Value, 3);
            Assert.Equal(700_000.0, path.States[0].X, 3);
            Assert.Equal(0.0, path.States[0].Y, 3);

            // A quarter of an orbit carries the craft from +x towards +y in the seed's own axes.
            var period = 2 * Math.PI * Math.Sqrt(Math.Pow(700_000.0, 3.0) / Mu);
            var expectedAngle = 2 * Math.PI * 1000.0 / period;
            var last = path.States[path.States.Count - 1];
            var offX = last.X - (700_000.0 * Math.Cos(expectedAngle));
            var offY = last.Y - (700_000.0 * Math.Sin(expectedAngle));
            Assert.True(Math.Sqrt((offX * offX) + (offY * offY) + (last.Z * last.Z)) < 500.0);

            // The diagnostic asks the copy where each body is, through the real native half.
            var seen = new PrincipiaDiagnostic();
            var game = new PrincipiaGameReading { Ut = 1500.0 };
            game.Bodies.Add(new PrincipiaBodyReading(1, "Kerbin", new double[6]));
            seen.Adopt(game);
            using (var channel = route(directory))
            {
                seen.Compare(channel!, library!, directory, system.ToText(), 1000.0, 37.5, logged.Add);
            }
            Assert.Contains(logged, line => line.Contains("Kerbin at UT"));

            // A fatal check in the copy leaves this process running, is logged with its
            // text, and ends forecasts for the session.
            force = 1;
            var later = new PropagationSeed(seed.State, 1, 2000.0, Mu);
            path = integrator.Propagate(later, 3000.0, 16);
            deadline.Restart();
            while (path.StillWorking && deadline.ElapsedMilliseconds < 60000)
            {
                path = integrator.Propagate(later, 3000.0, 16);
            }
            Assert.False(path.Solved);
            Assert.Equal(PrincipiaIntegrator.StoppedSentence, integrator.StoppedReason);
            Assert.Contains(logged, line => line.Contains("UT 2000"));
            Assert.Contains(logged, line => line.Contains("Check failed") && line.Contains("UT 2000"));
        }

        [Fact]
        public void TheDiagnosticSetsTheTwoPluginsSideBySide()
        {
            var reading = new PrincipiaGameReading { Ut = 100.0 };
            reading.Bodies.Add(new PrincipiaBodyReading(2, "Mun", new[] { 1000.0, 0, 0, 0, 10.0, 0 }));

            var lines = new List<string>(PrincipiaDiagnostic.Lines("2,0,1000,0,10,0,0", reading, 0.0));

            var line = Assert.Single(lines);
            Assert.Contains("Mun", line);
            Assert.Contains("copy minus game about the parent 90 deg", line);
        }

        [Fact]
        public void TheDiagnosticComparesBodiesInTheFixedFrame()
        {
            // The game's frame stands at 90 degrees, the copy's at 0: the same Mun reads
            // differently on each side and is in the same place.
            var reading = new PrincipiaGameReading { Ut = 100.0, InverseRotAngle = 90.0 };
            reading.Bodies.Add(new PrincipiaBodyReading(2, "Mun", new[] { 1000.0, 0, 0, 0, 10.0, 0 }));

            var line = Assert.Single(PrincipiaDiagnostic.Lines("2,0,1000,0,-10,0,0", reading, 0.0));

            double After(string label)
            {
                var start = line.IndexOf(label, StringComparison.Ordinal) + label.Length;
                var end = line.IndexOf(' ', start);
                return double.Parse(line.Substring(start, end - start), System.Globalization.CultureInfo.InvariantCulture);
            }
            Assert.True(After("position apart ") < 1e-9);
            Assert.True(Math.Abs(After("about the parent ")) < 1e-9);
        }

        [Fact]
        public void TheRotationAtASeedIsTheOneTheGameHadThen()
        {
            var diagnostic = new PrincipiaDiagnostic();
            diagnostic.Adopt(new PrincipiaGameReading { Ut = 100.0, InverseRotAngle = 1.0 });
            diagnostic.Adopt(new PrincipiaGameReading { Ut = 200.0, InverseRotAngle = 2.0 });

            Assert.Equal(1.0, diagnostic.RotationAt(150.0));
            Assert.Null(diagnostic.RotationAt(50.0));
        }
    }
}
