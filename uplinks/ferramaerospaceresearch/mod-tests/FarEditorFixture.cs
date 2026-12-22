using System;
using System.Collections.Generic;
using System.Threading;

// A stand-in for the part of FAR's editor object graph the table build reaches,
// declared in FAR's own namespaces with FAR's own type and member names, as
// FarFixture.cs does for the flight graph. The names and shapes were taken from
// the FAR v0.17.0.0 source, and the answers are a plain function of the flow so
// a test can tell a point that was swept from one that was not. It proves the
// reflection layer resolves and drives these members, and nothing about the
// values a running FAR would give.
namespace FerramAerospaceResearch
{
    public static class FARAeroUtil
    {
        public static double CurrentAdiabaticIndex { get; set; } = 1.4;
        public static List<object> UpdatedBodies { get; } = new List<object>();
        public static int Resets;

        public static void UpdateCurrentActiveBody(object body) => UpdatedBodies.Add(body);

        public static void ResetEditorParts() => Resets++;

        public static bool IsNonphysical(object part) => part is string s && s == "strut";

        /// <summary>The shape of the vector FAR's own centre of mass comes back as.</summary>
        public struct Vec
        {
            public double x;
            public double y;
            public double z;
        }

        /// <summary>FAR 0.17.0.3's own centre of mass of the craft in the editor, here a fixed point and the number of parts handed in as the mass.</summary>
        public static double EditorMassAndCoM(IEnumerable<object> parts, out Vec com)
        {
            var count = 0;
            foreach (var _ in parts)
            {
                count++;
            }

            com = new Vec { x = 1.5, y = -2.5, z = count };
            return count;
        }
    }

    public class FARWingInteraction
    {
        public static int Invalidations;

        public static void InvalidateWingGroups() => Invalidations++;
    }

    public class FARWingAerodynamicModel
    {
        public double S = 4;
        public double Mac = 2;
        public double B2 = 3;
        public bool Counted = true;

        public double GetMAC() => Mac;

        public double Getb_2() => B2;
    }

    public class RealChuteFAR
    {
        public float minAirPressureToOpen = 0.04f;
        public float deployAltitude = 700;
        public float PreDeployedArea => 0.785f;
        public float DeployedArea => 490.625f;

        public enum DeploymentStates
        {
            NONE,
            STOWED,
            PREDEPLOYED,
            DEPLOYED,
            CUT
        }

        public float semiDeploymentSpeed = 0.5f, deploymentSpeed = 0.16667f;
        public float time;
        public float currentArea;
        public bool armed, staged;
        public string depState = "STOWED";
        public DeploymentStates DeploymentState { get; set; } = DeploymentStates.STOWED;
    }
}

namespace FerramAerospaceResearch.FARAeroComponents
{
    public class VehicleAerodynamics
    {
        public bool Voxelizing { get; set; }
        public bool CalculationCompleted { get; set; }
        public double CriticalMach { get; set; } = 0.72;
    }
}

namespace FerramAerospaceResearch.FARGUI.FAREditorGUI
{
    public class EditorGUI
    {
        public static EditorGUI Instance { get; } = new EditorGUI();

        private Simulation.InstantConditionSim _instantSim = new Simulation.InstantConditionSim();
        private FARAeroComponents.VehicleAerodynamics _vehicleAero = new FARAeroComponents.VehicleAerodynamics();

        public bool VoxelizationUpdateQueued { get; set; }
    }
}

namespace FerramAerospaceResearch.FARGUI.FAREditorGUI.Simulation
{
    public class InstantConditionSimInput
    {
        public double Alpha;
        public double Beta;
        public double Phi;
        public double AlphaDot;
        public double BetaDot;
        public double PhiDot;
        public double Mach;
        public double Pitch;
        public int Flaps;
        public bool Spoilers;

        public InstantConditionSimInput(double alpha, double beta, double phi, double alphaDot, double betaDot, double phiDot,
            double mach, double pitch, int flaps = 0, bool spoilers = false)
        {
            Alpha = alpha;
            Beta = beta;
            Phi = phi;
            AlphaDot = alphaDot;
            BetaDot = betaDot;
            PhiDot = phiDot;
            Mach = mach;
            Pitch = pitch;
            Flaps = flaps;
            Spoilers = spoilers;
        }
    }

    public struct InstantConditionSimOutput
    {
        public double Cl;
        public double Cd;
        public double Cm;
        public double Cy;
        public double Cn;
        public double C_roll;
    }

    public struct SimAeroCondition
    {
        public double Mach;
        public double Altitude;

        public static SimAeroCondition ForFlightPoint(object body, double alt, double mach, double lengthScale) =>
            new SimAeroCondition { Mach = mach, Altitude = alt };
    }

    public static class SimThreadContext
    {
        public static int Open;
        public static int MostOpen;

        public static void AcquireSlot()
        {
            var now = Interlocked.Increment(ref Open);
            int seen;
            while (now > (seen = Volatile.Read(ref MostOpen)))
            {
                Interlocked.CompareExchange(ref MostOpen, now, seen);
            }
        }

        public static void ReleaseSlot() => Interlocked.Decrement(ref Open);
    }

    public class InstantConditionSim
    {
        [ThreadStatic]
        private static object? _condition;

        private double _maxCrossSectionFromBody = 12.5;
        private double _bodyLength = 30;

        public bool Ready => true;

        public object? AeroCondition
        {
            get => _condition;
            set => _condition = value;
        }

        public bool Active;

        /// <summary>Whether an answer carries the last call the thread made, as FAR's simulator does.</summary>
        public static bool RemembersPreviousCall;

        [ThreadStatic]
        private static double _previousAlpha;

        /// <summary>Stand-in answers: each coefficient a distinct function of the flow, and of the air set for the point.</summary>
        public void GetClCdCmSteady(InstantConditionSimInput input, out InstantConditionSimOutput output, bool clear,
            bool reset_stall = false)
        {
            var air = _condition is SimAeroCondition c ? c.Altitude : -1;
            var memory = RemembersPreviousCall ? 1e-3 * _previousAlpha : 0;
            _previousAlpha = input.Alpha;
            output = new InstantConditionSimOutput
            {
                Cl = input.Alpha * 0.01 + air * 1e-6 + memory,
                Cd = 0.02 + input.Beta * 0.001 + input.Mach * 0.1,
                Cm = -input.Alpha * 0.002 + input.Pitch * 0.5,
                Cy = input.Beta * 0.003,
                Cn = input.Beta * 0.0005,
                C_roll = input.Alpha * 0.0001,
            };
        }

        internal static bool Counts(FARWingAerodynamicModel w) => w.Counted;

        public bool BeginParallelSweep()
        {
            Active = true;
            return true;
        }

        public void EndParallelSweep() => Active = false;

        public void UpdateAeroData(object modules, object sections, FARAeroComponents.VehicleAerodynamics vehicleAero, object wings)
        {
        }
    }
}
