// Reflection-only bridge to FAR's flight prediction API: FARAPI's vessel
// snapshot, the forces on it at any flow, and the air FAR reads at a height.
// Every member was read out of FAR v0.17.0.0. Like FarEditorSim it names no KSP
// or Unity type, vectors included: they are built from the parameter types the
// methods declare, so a stand-in graph in a test drives the same walk.
using System;
using System.Globalization;
using System.Linq;
using System.Reflection;

namespace GonogoFerramAerospaceResearchUplink
{
    /// <summary>The air at one place, as FAR reads it.</summary>
    internal readonly struct FarGas
    {
        public FarGas(double pressure, double density, double speedOfSound, double adiabaticIndex)
        {
            Pressure = pressure;
            Density = density;
            SpeedOfSound = speedOfSound;
            AdiabaticIndex = adiabaticIndex;
        }

        /// <summary>Pascals.</summary>
        public double Pressure { get; }

        /// <summary>Kilograms per cubic metre.</summary>
        public double Density { get; }

        /// <summary>Metres per second.</summary>
        public double SpeedOfSound { get; }

        public double AdiabaticIndex { get; }
    }

    internal sealed class FarFlightSim
    {
        private const BindingFlags All =
            BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static;

        private const string ApiTypeName = "FerramAerospaceResearch.FARAPI";

        private readonly Assembly? _far;
        private readonly MethodInfo? _capture;
        private readonly MethodInfo? _forces;
        private readonly MethodInfo? _gas;
        private readonly PropertyInfo? _current;
        private readonly PropertyInfo? _offMain;

        public FarFlightSim()
        {
            _far = AppDomain.CurrentDomain.GetAssemblies().FirstOrDefault(a => a.GetType(ApiTypeName, false) != null);
            var api = _far?.GetType(ApiTypeName, false);
            if (api == null)
            {
                return;
            }

            _capture = Method(api, "CaptureVesselSnapshot", 1);
            _forces = Method(api, "CalculateSnapshotAeroForcesWithControlsAt", 9);
            _gas = _far!.GetType("FerramAerospaceResearch.FARAtmosphere", false) is { } air
                ? Method(air, "GetGasProperties", 3)
                : null;
            var snapshot = _capture?.ReturnType;
            _current = snapshot?.GetProperty("IsCurrent", All);
            _offMain = snapshot?.GetProperty("OffMainThread", All);
        }

        /// <summary>Whether this FAR predicts forces on a snapshot of a flying vessel, which 0.17.0.0 was the first to do.</summary>
        public bool IsAvailable =>
            _capture != null && _forces != null && _gas != null && _current != null && _offMain != null;

        public string Version => _far?.GetName().Version?.ToString() ?? "not loaded";

        /// <summary>FAR's snapshot of a vessel, or null while FAR has no shape for it. Main thread only.</summary>
        public object? Capture(object vessel) => _capture!.Invoke(null, new[] { vessel });

        /// <summary>False once FAR has reshaped the vessel the snapshot was taken of.</summary>
        public bool IsCurrent(object snapshot) => _current!.GetValue(snapshot) is true;

        /// <summary>Whether this snapshot may be asked for forces away from the main thread.</summary>
        public bool OffMainThread(object snapshot) => _offMain!.GetValue(snapshot) is true;

        /// <summary>
        /// The force in kilonewtons and the moment about the snapshot's centre of
        /// mass in kilonewton-metres, both along world axes, of the snapshot
        /// moving at <paramref name="velocity"/> through the air at
        /// <paramref name="latLonAltitude"/> under a pitch command. Null when FAR
        /// declines, as it does for a snapshot of a vessel FAR has since reshaped.
        /// </summary>
        public double[]? Forces(object snapshot, double[] velocity, double[] latLonAltitude, double ut, double pitch)
        {
            var p = _forces!.GetParameters();
            var args = new object?[]
            {
                snapshot, null, null,
                Vector(p[3].ParameterType, velocity),
                Vector(p[4].ParameterType, latLonAltitude),
                ut, (float)pitch, 0f, 0f,
            };
            if (_forces.Invoke(null, args) is not true)
            {
                return null;
            }

            var force = Components(args[1]!);
            var torque = Components(args[2]!);
            return new[] { force[0], force[1], force[2], torque[0], torque[1], torque[2] };
        }

        /// <summary>The air at a place over <paramref name="body"/>. Main thread only.</summary>
        public FarGas Gas(object body, double[] latLonAltitude, double ut)
        {
            var type = _gas!.GetParameters()[1].ParameterType;
            var gas = _gas.Invoke(null, new[] { body, Vector(type, latLonAltitude), ut })!;
            double Read(string name) => Convert.ToDouble(Member(gas, name), CultureInfo.InvariantCulture);
            return new FarGas(Read("Pressure"), Read("Density"), Read("SpeedOfSound"), Read("AdiabaticIndex"));
        }

        /// <summary>The critical Mach number FAR worked out for the shape in the snapshot, or NaN.</summary>
        public double CriticalMach(object snapshot)
        {
            var aero = Member(snapshot, "Aero");
            var shape = aero == null ? null : Member(aero, "_vehicleAero");
            var mach = shape == null ? null : Member(shape, "CriticalMach");
            return mach == null ? double.NaN : Convert.ToDouble(mach, CultureInfo.InvariantCulture);
        }

        private static MethodInfo? Method(Type type, string name, int args) =>
            type.GetMethods(All).FirstOrDefault(m => m.Name == name && m.GetParameters().Length == args);

        private static object? Member(object instance, string name)
        {
            var type = instance.GetType();
            return type.GetProperty(name, All)?.GetValue(instance) ?? type.GetField(name, All)?.GetValue(instance);
        }

        private static object Vector(Type type, double[] xyz)
        {
            // A by-ref parameter names the vector through its element type.
            var vector = Activator.CreateInstance(type.IsByRef ? type.GetElementType()! : type)!;
            var names = new[] { "x", "y", "z" };
            for (var i = 0; i < 3; i++)
            {
                var field = vector.GetType().GetField(names[i], All)!;
                field.SetValue(vector, Convert.ChangeType(xyz[i], field.FieldType, CultureInfo.InvariantCulture));
            }

            return vector;
        }

        private static double[] Components(object vector) =>
            new[] { "x", "y", "z" }
                .Select(n => Convert.ToDouble(vector.GetType().GetField(n, All)!.GetValue(vector), CultureInfo.InvariantCulture))
                .ToArray();
    }
}
