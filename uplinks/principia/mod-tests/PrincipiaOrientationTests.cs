using System;
using System.Collections.Generic;
using GonogoPrincipiaUplink;
using Sitrep.Contract;
using Xunit;

namespace GonogoPrincipiaUplink.Tests
{
    public class PrincipiaOrientationTests
    {
        private const int Kerbin = 1;
        private const double Period = 21_549.425183089825;

        /* Turns v by q as q v q*. */
        private static Vector3d Turn(Rotation q, Vector3d v)
        {
            var u = new Vector3d(q.X, q.Y, q.Z);
            var t = Cross(u, v) * 2.0;
            return v + (t * q.W) + Cross(u, t);
        }

        private static Vector3d Cross(Vector3d a, Vector3d b) =>
            new Vector3d((a.Y * b.Z) - (a.Z * b.Y), (a.Z * b.X) - (a.X * b.Z), (a.X * b.Y) - (a.Y * b.X));

        /* A Unity-convention turn about its up axis, y, by `degrees`, as Unity's left-handed AngleAxis gives it. */
        private static PrincipiaQuaternion UnityAboutUp(double degrees)
        {
            var half = degrees * Math.PI / 360.0;
            return new PrincipiaQuaternion(Math.Cos(half), 0.0, Math.Sin(half), 0.0);
        }

        [Fact]
        public void AUnityTurnAboutUpIsACoreTurnAboutThePoleTheOtherWay()
        {
            // Unity's left-handed turn by +30° about up, mirrored into right-handed Z-up axes, turns by -30° about +Z.
            var core = PrincipiaOrientation.Mirrored(UnityAboutUp(30.0));
            var x = Turn(core, new Vector3d(1.0, 0.0, 0.0));
            Assert.Equal(Math.Cos(-30.0 * Math.PI / 180.0), x.X, 12);
            Assert.Equal(Math.Sin(-30.0 * Math.PI / 180.0), x.Y, 12);
            Assert.Equal(0.0, x.Z, 12);
        }

        [Fact]
        public void TheWorldFramesOwnTurnIsAddedAboutThePole()
        {
            var core = PrincipiaOrientation.InCoreAxes(new PrincipiaQuaternion(1.0, 0.0, 0.0, 0.0), 40.0);
            var x = Turn(core, new Vector3d(1.0, 0.0, 0.0));
            Assert.Equal(Math.Cos(40.0 * Math.PI / 180.0), x.X, 12);
            Assert.Equal(Math.Sin(40.0 * Math.PI / 180.0), x.Y, 12);
        }

        [Fact]
        public void ABodyTurnsAboutItsOwnPoleAtItsPeriodFromTheReading()
        {
            var store = new PrincipiaOrientation();
            store.Capture(
                new List<int> { Kerbin },
                _ => (new PrincipiaQuaternion(1.0, 0.0, 0.0, 0.0), Period),
                1_000.0,
                0.0);

            var quarter = store.At(Kerbin, 1_000.0 + (Period / 4.0))!.Value;
            var x = Turn(quarter, new Vector3d(1.0, 0.0, 0.0));
            Assert.Equal(0.0, x.X, 9);
            Assert.Equal(1.0, x.Y, 9);
            var earlier = Turn(store.At(Kerbin, 1_000.0 - (Period / 4.0))!.Value, new Vector3d(1.0, 0.0, 0.0));
            Assert.Equal(-1.0, earlier.Y, 9);
        }

        [Fact]
        public void ATiltedPoleStaysWhereTheReadingPutItAsTheBodyTurns()
        {
            // A pole tilted 20° toward +X in core axes, read now.
            var tilt = new Rotation(0.0, Math.Sin(10.0 * Math.PI / 180.0), 0.0, Math.Cos(10.0 * Math.PI / 180.0));
            var store = new PrincipiaOrientation();
            store.Capture(new List<int> { Kerbin }, _ => (Unmirrored(tilt), Period), 0.0, 0.0);

            var pole0 = Turn(store.At(Kerbin, 0.0)!.Value, new Vector3d(0.0, 0.0, 1.0));
            var pole1 = Turn(store.At(Kerbin, 3_333.0)!.Value, new Vector3d(0.0, 0.0, 1.0));
            Assert.Equal(pole0.X, pole1.X, 12);
            Assert.Equal(pole0.Y, pole1.Y, 12);
            Assert.Equal(pole0.Z, pole1.Z, 12);
        }

        [Fact]
        public void ABodyWithNoReadingIsNotKnown_AndClearingForgetsEveryBody()
        {
            var store = new PrincipiaOrientation();
            store.Capture(new List<int> { Kerbin, 2 }, index => index == Kerbin ? (new PrincipiaQuaternion(1.0, 0.0, 0.0, 0.0), Period) : null, 0.0, 0.0);

            Assert.NotNull(store.At(Kerbin, 0.0));
            Assert.Null(store.At(2, 0.0));
            store.Clear();
            Assert.Null(store.At(Kerbin, 0.0));
        }

        /* The Unity-convention quaternion whose mirror is `q`: the mirror is its own inverse. */
        private static PrincipiaQuaternion Unmirrored(Rotation q) => new PrincipiaQuaternion(q.W, -q.X, -q.Z, -q.Y);
    }
}
