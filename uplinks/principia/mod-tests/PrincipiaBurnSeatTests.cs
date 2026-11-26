using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using GonogoPrincipiaUplink;
using Sitrep.Contract;
using Xunit;

namespace GonogoPrincipiaUplink.Tests
{
    public class PrincipiaBurnSeatTests
    {
        private const int Kerbin = 1, Mun = 2;

        [StructLayout(LayoutKind.Sequential)]
        private struct Qp
        {
            public double Qx, Qy, Qz, Px, Py, Pz;
        }

        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate Qp WorldSeed(Qp back, Qp parentAboutMain, Xyz parentAcceleration, double seconds);

        [StructLayout(LayoutKind.Sequential)]
        private struct Xyz
        {
            public double X, Y, Z;
        }

        private static readonly Lazy<WorldSeed> Native = new(() =>
        {
            var path = Path.Combine(AppContext.BaseDirectory, "burn-seat-" + Guid.NewGuid().ToString("N") + ".so");
            using (var from = Assembly.GetExecutingAssembly().GetManifestResourceStream("libgonogo_principia.so")!)
            using (var to = File.Create(path))
            {
                from.CopyTo(to);
            }
            var library = NativeLibrary.Load(path);
            File.Delete(path);
            return Marshal.GetDelegateForFunctionPointer<WorldSeed>(NativeLibrary.GetExport(library, "gonogo_world_seed"));
        });

        private static PropagatedPath OneState(double x, double vy)
        {
            var path = new PropagatedPath { Solved = true, Kind = TrajectoryKind.Integrated, CentreBodyIndex = Kerbin };
            path.States.Add(new BodyState { Ut = 99.0, X = x, Vy = vy + 0.0245 });
            path.States.Add(new BodyState { Ut = 100.0, X = x, Vy = vy });
            return path;
        }

        [Fact]
        public void ABurnAboutTheMainBodyNeedsNoPlace()
        {
            var asked = 0;
            var seat = PrincipiaBurnSeat.Of(Kerbin, Kerbin, 100.0, (_, _, _) =>
            {
                asked++;
                return OneState(1.0, 1.0);
            });
            Assert.Equal(0, asked);
            Assert.Null(seat.ParentAboutMain);
            Assert.Null(seat.Stopped);
        }

        [Fact]
        public void ABurnAboutAnotherBodyAsksWhereThatBodyIsAboutTheMainOne()
        {
            (int Body, int Main, double Ut)? asked = null;
            var seat = PrincipiaBurnSeat.Of(Mun, Kerbin, 100.0, (body, main, uts) =>
            {
                asked = (body, main, uts[1]);
                Assert.Equal(99.0, uts[0]);
                return OneState(12_000_000.0, 542.0);
            });
            Assert.Equal((Mun, Kerbin, 100.0), asked);
            Assert.Equal(12_000_000.0, seat.ParentAboutMain!.Value.Position.X);
            Assert.Equal(542.0, seat.ParentAboutMain!.Value.Velocity.Y);
            Assert.Equal(-0.0245, seat.ParentAcceleration.Y, 9);
            Assert.Null(seat.Stopped);
        }

        [Fact]
        public void APlaceStillBeingWorkedOutLeavesTheBurnStillWorking()
        {
            var seat = PrincipiaBurnSeat.Of(Mun, Kerbin, 100.0, (_, _, _) => PropagatedPath.Working("Catching up."));
            Assert.Null(seat.ParentAboutMain);
            Assert.True(seat.Stopped!.StillWorking);
        }

        [Fact]
        public void APlaceThatCannotBeEstablishedRefusesTheBurnInTheProvidersWords()
        {
            var seat = PrincipiaBurnSeat.Of(Mun, Kerbin, 100.0, (_, _, _) => PropagatedPath.Refused("No table."));
            Assert.Null(seat.ParentAboutMain);
            Assert.False(seat.Stopped!.Solved);
            Assert.False(seat.Stopped!.StillWorking);
            Assert.Equal("No table.", seat.Stopped!.Refusal);
        }

        [Theory]
        [InlineData(double.NaN)]
        [InlineData(double.PositiveInfinity)]
        public void APlaceWithNoNumberIsRefusedRatherThanFlown(double x)
        {
            var seat = PrincipiaBurnSeat.Of(Mun, Kerbin, 100.0, (_, _, _) => OneState(x, 1.0));
            Assert.Null(seat.ParentAboutMain);
            Assert.False(seat.Stopped!.Solved);
        }

        [Fact]
        public void TheCraftGoesInAboutTheMainBodyOnTheWorldAxes()
        {
            var back = new Qp { Qx = 200_000.0, Qy = 10.0, Qz = -30.0, Px = 1.0, Py = 500.0, Pz = -7.0 };
            var parent = new Qp { Qx = 12_000_000.0, Qy = 20.0, Qz = 40.0, Px = 2.0, Py = 542.0, Pz = 4.0 };

            var pulled = new Xyz { X = -0.02, Y = 0.04, Z = 0.08 };

            var world = Native.Value(back, parent, pulled, 0.5);

            /* The game's y and z are the World's z and y, and the body is carried back half a second under its pull. */
            Assert.Equal(200_000.0 + 12_000_000.0 - 1.0 + (0.125 * -0.02), world.Qx, 9);
            Assert.Equal(-30.0 + 40.0 - 2.0 + (0.125 * 0.08), world.Qy, 9);
            Assert.Equal(10.0 + 20.0 - 271.0 + (0.125 * 0.04), world.Qz, 9);
            Assert.Equal(3.0 + 0.01, world.Px, 9);
            Assert.Equal(-3.0 - 0.04, world.Py, 9);
            Assert.Equal(1_042.0 - 0.02, world.Pz, 9);
        }

        [Fact]
        public void ACraftAboutTheMainBodyGoesInAsBefore()
        {
            var back = new Qp { Qx = 700_000.0, Qy = 1.0, Qz = 2.0, Px = 3.0, Py = 2_200.0, Pz = 5.0 };
            var world = Native.Value(back, default, default, 0.5);
            Assert.Equal(700_000.0, world.Qx);
            Assert.Equal(2.0, world.Qy);
            Assert.Equal(1.0, world.Qz);
            Assert.Equal(3.0, world.Px);
            Assert.Equal(5.0, world.Py);
            Assert.Equal(2_200.0, world.Pz);
        }

        [Fact]
        public void TheBatchCarriesThePlaceOnTheSameAxesAsTheStateAndTheForce()
        {
            var seed = new PropagationSeed(
                new StateVector(new Sitrep.Contract.Vector3d(100.0, 0.0, 0.0), new Sitrep.Contract.Vector3d(0.0, 10.0, 0.0)),
                Mun,
                50.0,
                65_000_000_000.0);
            var burn = new List<ThrustWindow> { new ThrustWindow { Ut = 50.0, ForceX = 1.0, Mass = 2.0 } };
            var place = new StateVector(new Sitrep.Contract.Vector3d(1_000.0, 0.0, 0.0), new Sitrep.Contract.Vector3d(0.0, 20.0, 0.0));
            var ask = new PrincipiaIntegrator.BatchAsk(seed, Mun, 60.0, 2, burn, place, new Sitrep.Contract.Vector3d(0.5, 0.0, 0.0));

            var text = PrincipiaIntegrator.BatchRequest(
                "lib", "dir", "system", new List<PrincipiaIntegrator.BatchAsk> { ask }, new PrincipiaFrameAt(90.0, Kerbin));

            var fields = text.Split('\n')[1].Split('\t');
            Assert.Equal(14, fields.Length);
            var turned = Array.ConvertAll(fields[13].Split(','), v => double.Parse(v, System.Globalization.CultureInfo.InvariantCulture));
            /* Turned by the same -90 degrees as the state: +X becomes -Y and +Y becomes +X. */
            Assert.Equal(-100.0, double.Parse(fields[3], System.Globalization.CultureInfo.InvariantCulture), 9);
            Assert.Equal(0.0, turned[0], 9);
            Assert.Equal(-1_000.0, turned[1], 9);
            Assert.Equal(20.0, turned[3], 9);
            Assert.Equal(0.0, turned[4], 9);
            Assert.Equal(9, turned.Length);
            Assert.Equal(0.0, turned[6], 9);
            Assert.Equal(-0.5, turned[7], 9);
        }
    }
}
