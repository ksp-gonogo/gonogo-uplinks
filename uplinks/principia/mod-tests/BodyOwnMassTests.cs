using System;
using System.Collections.Generic;
using GonogoPrincipiaUplink;
using Sitrep.Contract;
using Sitrep.Contract.TestSupport;
using Xunit;
using Xunit.Abstractions;

namespace GonogoPrincipiaUplink.Tests
{
    /// <summary>
    /// A moon goes round its planet about both their masses. This Uplink states the
    /// moon's own, bounds the moon's published conic about the two together, and the
    /// conic restated that way stays within the bound's tolerance of the integrated
    /// moon for the whole span it is published for.
    /// </summary>
    public class BodyOwnMassTests
    {
        private const double DunaMu = 301363211975.098;
        private const double IkeMu = 18568368573.144;
        private const int Duna = 5;
        private const int Ike = 6;

        private static readonly Conic DunaAboutSun = new Conic(
            20726155264.0, 0.051, 0.06, 135.5, 0.0, 3.14, RigGeometry.SampleUt, RigGeometry.SunMu);

        private static readonly Conic IkeAboutDuna = new Conic(
            3200000.0, 0.03, 0.2, 0.0, 0.0, 1.7, RigGeometry.SampleUt, DunaMu);

        private readonly ITestOutputHelper _out;

        public BodyOwnMassTests(ITestOutputHelper output) => _out = output;

        [Fact]
        public void StatesABodysOwnMassOutOfTheForceModel()
        {
            var provider = Provider(RigGeometry.Mun, RigGeometry.MunAboutKerbin);

            Assert.Equal(RigGeometry.MunMu, provider.BodyOwnGravParameter(RigGeometry.Mun));
            BodyOwnGravityConformance.AssertBodyOwnGravityContract(
                provider, new[] { RigGeometry.Sun, RigGeometry.Kerbin, RigGeometry.Mun, Ike });
        }

        [Fact]
        public void StatesNoneForABodyTheModelDoesNotNameOrWithNoModel()
        {
            Assert.Null(Provider(RigGeometry.Mun, RigGeometry.MunAboutKerbin).BodyOwnGravParameter(RigGeometry.Jool));

            var unread = new PrincipiaPropagationProvider(
                new Conics(RigGeometry.Mun, RigGeometry.MunAboutKerbin), () => null, Perturbers, ParentOf, NameOf);
            Assert.Null(unread.BodyOwnGravParameter(RigGeometry.Mun));
        }

        /// <summary>
        /// A mass ten times the planet's, so the span about both masses and the span
        /// about the planet's alone are far enough apart to tell.
        /// </summary>
        [Fact]
        public void BoundsABodysConicAboutBothMasses()
        {
            var heavy = RigGeometry.KerbinMu * 10.0;
            var conic = RigGeometry.MunAboutKerbin;
            var provider = new PrincipiaPropagationProvider(
                new Conics(RigGeometry.Mun, conic), () => Model(heavy), Perturbers, ParentOf, NameOf);

            var span = provider.BodySpanSeconds(RigGeometry.Mun, RigGeometry.SampleUt);

            Assert.Equal(SpanAbout(conic, RigGeometry.KerbinMu + heavy), span!.Value, 6);
            Assert.NotEqual(SpanAbout(conic, RigGeometry.KerbinMu), span.Value, 0);
        }

        [Theory]
        [InlineData("Mun")]
        [InlineData("Ike")]
        public void AMoonsRestatedConicStaysWithinTheToleranceForItsPublishedSpan(string name)
        {
            var moon = name == "Mun"
                ? new Moon(RigGeometry.Mun, RigGeometry.MunAboutKerbin, RigGeometry.MunMu, new[]
                {
                    Pull(RigGeometry.SunMu, RigGeometry.KerbinAboutSun.Inverted),
                    Pull(RigGeometry.MinmusMu, RigGeometry.MinmusAboutKerbin.At),
                })
                : new Moon(Ike, IkeAboutDuna, IkeMu, new[] { Pull(RigGeometry.SunMu, DunaAboutSun.Inverted) });

            var restated = moon.Orbit.About(moon.OwnMu, RigGeometry.SampleUt);
            var span = Provider(moon.Index, restated).BodySpanSeconds(moon.Index, RigGeometry.SampleUt)!.Value;

            foreach (var seconds in new[] { 600.0, span, 2921.0, 3967.0 })
            {
                var truth = Integrated(moon, seconds);
                _out.WriteLine(
                    $"{name} at {seconds:F0}s: planet's mass alone {Gap(truth, moon.Orbit.At(RigGeometry.SampleUt + seconds)):F1} m, "
                    + $"both masses {Gap(truth, restated.At(RigGeometry.SampleUt + seconds)):F1} m");
            }

            var atSpan = Integrated(moon, span);
            Assert.True(
                Gap(atSpan, restated.At(RigGeometry.SampleUt + span)) < PrincipiaHorizonBound.ToleranceMetres,
                $"{name} is {Gap(atSpan, restated.At(RigGeometry.SampleUt + span)):F1} m off its restated conic at {span:F0}s");
            Assert.True(
                Gap(atSpan, moon.Orbit.At(RigGeometry.SampleUt + span)) > PrincipiaHorizonBound.ToleranceMetres,
                $"{name} stays on the planet-only conic too, so this measures nothing");
        }

        private sealed class Moon
        {
            public Moon(int index, Conic orbit, double ownMu, Tuple<double, Func<double, Vector3d>>[] perturbers)
            {
                Index = index;
                Orbit = orbit;
                OwnMu = ownMu;
                Perturbers = perturbers;
            }

            public int Index { get; }

            public Conic Orbit { get; }

            public double OwnMu { get; }

            public Tuple<double, Func<double, Vector3d>>[] Perturbers { get; }
        }

        private static Tuple<double, Func<double, Vector3d>> Pull(double mu, Func<double, Vector3d> at) =>
            Tuple.Create(mu, at);

        /// <summary>
        /// The moon about its planet at one second steps from its state at the sample:
        /// the two masses together, and each other body as the difference of its pull
        /// on the moon and on the planet. No conic is involved past the first state.
        /// </summary>
        private static Vector3d Integrated(Moon moon, double seconds)
        {
            var t0 = RigGeometry.SampleUt;
            var r = moon.Orbit.At(t0);
            var v = moon.Orbit.VelocityAt(t0);
            var mu = moon.Orbit.Mu + moon.OwnMu;

            Vector3d Acceleration(Vector3d at, double ut)
            {
                var a = Scale(at, -mu / Cube(at));
                foreach (var p in moon.Perturbers)
                {
                    var body = p.Item2(ut);
                    var toBody = Add(body, Scale(at, -1.0));
                    a = Add(a, Add(Scale(toBody, p.Item1 / Cube(toBody)), Scale(body, -p.Item1 / Cube(body))));
                }
                return a;
            }

            var done = 0.0;
            while (done < seconds)
            {
                var h = Math.Min(1.0, seconds - done);
                var t = t0 + done;
                var a1 = Acceleration(r, t);
                var v2 = Add(v, Scale(a1, h / 2.0));
                var a2 = Acceleration(Add(r, Scale(v, h / 2.0)), t + (h / 2.0));
                var v3 = Add(v, Scale(a2, h / 2.0));
                var a3 = Acceleration(Add(r, Scale(v2, h / 2.0)), t + (h / 2.0));
                var v4 = Add(v, Scale(a3, h));
                var a4 = Acceleration(Add(r, Scale(v3, h)), t + h);
                r = Add(r, Scale(Add(Add(v, v4), Scale(Add(v2, v3), 2.0)), h / 6.0));
                v = Add(v, Scale(Add(Add(a1, a4), Scale(Add(a2, a3), 2.0)), h / 6.0));
                done += h;
            }
            return r;
        }

        private static Vector3d Add(Vector3d a, Vector3d b) => new Vector3d(a.X + b.X, a.Y + b.Y, a.Z + b.Z);

        private static Vector3d Scale(Vector3d a, double s) => new Vector3d(a.X * s, a.Y * s, a.Z * s);

        private static double Length(Vector3d a) => Math.Sqrt((a.X * a.X) + (a.Y * a.Y) + (a.Z * a.Z));

        private static double Cube(Vector3d a) => Math.Pow(Length(a), 3.0);

        private static double Gap(Vector3d a, Vector3d b) => Length(Add(a, Scale(b, -1.0)));

        private static double SpanAbout(Conic conic, double mu)
        {
            var departure = new ConicDeparture(mu, RigGeometry.SampleUt, conic.At);
            departure.Add(RigGeometry.SunMu, RigGeometry.KerbinAboutSun.Inverted);
            departure.Add(RigGeometry.MinmusMu, RigGeometry.MinmusAboutKerbin.At);
            return PrincipiaHorizonBound.SpanSeconds(departure, conic.CycleSeconds)!.Value;
        }

        private static PrincipiaPropagationProvider Provider(int index, Conic moon) =>
            new PrincipiaPropagationProvider(
                new Conics(index, moon), () => Model(RigGeometry.MunMu), Perturbers, ParentOf, NameOf);

        private static GravityModel Model(double munMu) =>
            new GravityModel("rig", new[]
            {
                new GravityModelBody("Sun", RigGeometry.SunMu),
                new GravityModelBody("Kerbin", RigGeometry.KerbinMu),
                new GravityModelBody("Mun", munMu),
                new GravityModelBody("Minmus", RigGeometry.MinmusMu),
                new GravityModelBody("Duna", DunaMu),
                new GravityModelBody("Ike", IkeMu),
            });

        private static string? NameOf(int index) => index switch
        {
            RigGeometry.Sun => "Sun",
            RigGeometry.Kerbin => "Kerbin",
            RigGeometry.Mun => "Mun",
            RigGeometry.Minmus => "Minmus",
            RigGeometry.Jool => "Jool",
            Duna => "Duna",
            Ike => "Ike",
            _ => null,
        };

        private static int? ParentOf(int index) => index switch
        {
            RigGeometry.Kerbin => RigGeometry.Sun,
            Duna => RigGeometry.Sun,
            RigGeometry.Mun => RigGeometry.Kerbin,
            RigGeometry.Minmus => RigGeometry.Kerbin,
            Ike => Duna,
            _ => null,
        };

        private static IReadOnlyList<PrincipiaPerturber> Perturbers(int primary) => primary switch
        {
            /* A moon's own neighbourhood is asked only for its planet's mass. */
            RigGeometry.Kerbin or RigGeometry.Mun => new[]
            {
                new PrincipiaPerturber("Sun", RigGeometry.Sun),
                new PrincipiaPerturber("Kerbin", RigGeometry.Kerbin),
                new PrincipiaPerturber("Mun", RigGeometry.Mun),
                new PrincipiaPerturber("Minmus", RigGeometry.Minmus),
            },
            Duna or Ike => new[]
            {
                new PrincipiaPerturber("Sun", RigGeometry.Sun),
                new PrincipiaPerturber("Duna", Duna),
                new PrincipiaPerturber("Ike", Ike),
            },
            _ => Array.Empty<PrincipiaPerturber>(),
        };

        /// <summary>The displaced solver over these bodies, with one moon's conic given.</summary>
        private sealed class Conics : IPropagationProvider
        {
            private readonly int _index;
            private readonly Conic _moon;

            public Conics(int index, Conic moon)
            {
                _index = index;
                _moon = moon;
            }

            public string ProviderId => "conics";

            public StateVector Solve(PropagationTarget target, PropagationFrame frame, double ut) =>
                new StateVector(Place(target.BodyIndex, frame.CentreBodyIndex, ut), new Vector3d(0, 0, 0));

            private Vector3d Place(int body, int centre, double ut)
            {
                if (body == _index && ParentOf(body) == centre) return _moon.At(ut);
                if (centre == RigGeometry.Kerbin && body == RigGeometry.Minmus) return RigGeometry.MinmusAboutKerbin.At(ut);
                if (centre == RigGeometry.Kerbin && body == RigGeometry.Sun) return RigGeometry.KerbinAboutSun.Inverted(ut);
                if (centre == Duna && body == RigGeometry.Sun) return DunaAboutSun.Inverted(ut);
                throw new InvalidOperationException($"no place for body {body} about {centre}");
            }

            public void SolveMany(
                PropagationTarget target, PropagationFrame frame, IReadOnlyList<double> uts, StateVector[] into)
            {
                for (var i = 0; i < uts.Count; i++) into[i] = Solve(target, frame, uts[i]);
            }

            public double? CharacteristicCycleSeconds(PropagationTarget target) => _moon.CycleSeconds;

            public RadiusExtremes? RadiusExtremesOf(PropagationTarget target) => null;

            public ClosestApproach? SolveClosestApproach(
                PropagationTarget subject, PropagationTarget other, PropagationFrame frame, double fromUt, double toUt) => null;

            public bool CanPropagate(PropagationTarget target, PropagationFrame frame, double fromUt, double toUt) => true;
        }
    }
}
