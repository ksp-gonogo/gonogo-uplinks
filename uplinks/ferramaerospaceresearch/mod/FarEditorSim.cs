// Reflection-only bridge to FAR's editor simulator, the object FAR's own
// stability and static-analysis windows run on. Every member below was read
// out of FAR v0.17.0.0 (the Maxwell release) and exercised on a running game
// by a throwaway probe: InstantConditionSim.GetClCdCmSteady, the voxelisation
// entry points on VehicleAerodynamics, the sweep slots, and the shared part
// state a voxelisation writes. Like AeroReflection it names no KSP or Unity
// type, so the layers above it that decide what to ask run headless.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;

namespace GonogoFerramAerospaceResearchUplink
{
    internal sealed class FarEditorSim
    {
        private const BindingFlags All =
            BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static;

        private const string SimulatorTypeName = "FerramAerospaceResearch.FARGUI.FAREditorGUI.Simulation.InstantConditionSim";

        private readonly Assembly? _far;
        private readonly Type? _gui;
        private readonly Type? _sim;
        private readonly Type? _aero;
        private readonly Type? _util;
        private readonly Type? _slots;
        private readonly Type? _condition;
        private readonly Type? _wingInteraction;
        private readonly Type? _chute;
        private readonly ConstructorInfo? _inputCtor;
        private readonly MethodInfo? _solve;
        private readonly FieldInfo[]? _out;
        private readonly MethodInfo? _acquire;
        private readonly MethodInfo? _release;
        private readonly MethodInfo? _begin;
        private readonly MethodInfo? _end;
        private readonly MethodInfo? _flightPoint;
        private readonly PropertyInfo? _conditionProperty;
        private readonly MethodInfo? _counts;
        private readonly FieldInfo? _maxCross;
        private readonly FieldInfo? _bodyLength;
        private readonly MethodInfo? _editorCom;

        public FarEditorSim()
        {
            // Found by the simulator type it holds rather than by assembly name, so a
            // stand-in graph in a test resolves the same way the real assembly does.
            _far = AppDomain.CurrentDomain.GetAssemblies()
                .FirstOrDefault(a => a.GetType(SimulatorTypeName, false) != null);
            if (_far == null)
            {
                return;
            }

            _gui = Find("EditorGUI");
            _sim = Find("InstantConditionSim");
            _aero = Find("VehicleAerodynamics");
            _util = Find("FARAeroUtil");
            _slots = Find("SimThreadContext");
            _condition = Find("SimAeroCondition");
            _wingInteraction = Find("FARWingInteraction");
            _chute = Find("RealChuteFAR");
            var input = Find("InstantConditionSimInput");
            var output = Find("InstantConditionSimOutput");
            if (_sim == null || input == null || output == null)
            {
                return;
            }

            _inputCtor = input.GetConstructors(All).FirstOrDefault(c => c.GetParameters().Length == 10);
            _solve = Method(_sim, "GetClCdCmSteady", 4);
            _out = new[] { "Cl", "Cd", "Cm", "Cy", "Cn", "C_roll" }.Select(n => output.GetField(n, All)).ToArray()!;
            _acquire = _slots == null ? null : Method(_slots, "AcquireSlot", 0);
            _release = _slots == null ? null : Method(_slots, "ReleaseSlot", 0);
            _begin = Method(_sim, "BeginParallelSweep", 0);
            _end = Method(_sim, "EndParallelSweep", 0);
            _flightPoint = _condition == null ? null : Method(_condition, "ForFlightPoint", 4);
            _conditionProperty = _sim.GetProperty("AeroCondition", All);
            _counts = Method(_sim, "Counts", 1);
            _maxCross = _sim.GetField("_maxCrossSectionFromBody", All);
            _bodyLength = _sim.GetField("_bodyLength", All);
            _editorCom = _util == null ? null : Method(_util, "EditorMassAndCoM", 2);
        }

        /// <summary>Whether every member the table build needs was found.</summary>
        public bool IsAvailable =>
            _gui != null && _sim != null && _aero != null && _util != null && _slots != null && _condition != null
            && _wingInteraction != null && _inputCtor != null && _solve != null && _out != null && _out.All(f => f != null)
            && _acquire != null && _release != null && _begin != null && _end != null && _flightPoint != null
            && _conditionProperty != null && _counts != null && _maxCross != null && _bodyLength != null;

        public string Version
        {
            get
            {
                var name = _far?.GetName();
                return name == null ? "not loaded" : name.Version.ToString();
            }
        }

        public Type? GeometryModuleType => Find("GeometryPartModule");
        public Type? WingModelType => Find("FARWingAerodynamicModel");
        public Type? AeroPartModuleType => Find("FARAeroPartModule");
        public Type? ChuteType => _chute;
        public Type? VehicleAeroType => _aero;

        private Type? Find(string name)
        {
            if (_far == null)
            {
                return null;
            }

            Type[] types;
            try
            {
                types = _far.GetTypes();
            }
            catch (ReflectionTypeLoadException e)
            {
                types = e.Types.Where(t => t != null).ToArray()!;
            }

            return types.FirstOrDefault(t => t.Name == name);
        }

        private static MethodInfo? Method(Type type, string name, int args) =>
            type.GetMethods(All).FirstOrDefault(m => m.Name == name && m.GetParameters().Length == args);

        private static object? Get(Type type, string property, object? instance) =>
            type.GetProperty(property, All)?.GetValue(instance);

        /// <summary>FAR's editor window instance, or null while the editor has not made it.</summary>
        public object? GuiInstance() => _gui == null ? null : Get(_gui, "Instance", null);

        public object? InstantSim(object gui) => _gui?.GetField("_instantSim", All)?.GetValue(gui);

        public object? VehicleAero(object gui) => _gui?.GetField("_vehicleAero", All)?.GetValue(gui);

        public bool Ready(object sim) => _sim != null && Get(_sim, "Ready", sim) is true;

        /// <summary>True while FAR is voxelising, has a result waiting, or has an update queued.</summary>
        public bool Busy(object gui, object aero) =>
            (_aero != null && (Get(_aero, "Voxelizing", aero) is true || Get(_aero, "CalculationCompleted", aero) is true))
            || (_gui != null && Get(_gui, "VoxelizationUpdateQueued", gui) is true);

        public bool CalculationCompleted(object aero) => _aero != null && Get(_aero, "CalculationCompleted", aero) is true;

        public double CriticalMach(object aero) =>
            _aero != null && Get(_aero, "CriticalMach", aero) is double d ? d : double.NaN;

        public double BodyLength(object sim) => Convert.ToDouble(_bodyLength?.GetValue(sim) ?? 0.0, CultureInfo.InvariantCulture);

        public double AdiabaticIndex() =>
            _util != null && Get(_util, "CurrentAdiabaticIndex", null) is double d ? d : double.NaN;

        public void UpdateActiveBody(object body) => Method(_util!, "UpdateCurrentActiveBody", 1)?.Invoke(null, new[] { body });

        public void ResetEditorParts() => Method(_util!, "ResetEditorParts", 0)?.Invoke(null, null);

        public void InvalidateWingGroups() => Method(_wingInteraction!, "InvalidateWingGroups", 0)?.Invoke(null, null);

        /// <summary>Whether FAR leaves a part out of its mass and force sums, as a launch clamp or a strut is.</summary>
        /// <summary>
        /// FAR's own centre of mass of the craft in the editor, in world space, where its
        /// moments are taken about, when this FAR gives one (0.17.0.3 does, and counts the
        /// mass of the parts without physics in the part they hang from). False in a FAR
        /// that does not, whose craft the caller weighs itself.
        /// </summary>
        public bool TryEditorCentreOfMass(object parts, out double[] centre)
        {
            centre = new double[3];
            if (_editorCom == null)
            {
                return false;
            }

            var args = new object?[] { parts, null };
            _editorCom.Invoke(null, args);
            var found = args[1];
            if (found == null)
            {
                return false;
            }

            var type = found.GetType();
            var xyz = new[] { "x", "y", "z" }.Select(n => type.GetField(n, All)?.GetValue(found)).ToArray();
            if (xyz.Any(v => v == null))
            {
                return false;
            }

            centre = xyz.Select(v => Convert.ToDouble(v, System.Globalization.CultureInfo.InvariantCulture)).ToArray();
            return true;
        }

        public bool IsNonphysical(object part) => Method(_util!, "IsNonphysical", 1)?.Invoke(null, new[] { part }) is true;

        public object NewSim() => Activator.CreateInstance(_sim!, true)!;

        public object NewAero() => Activator.CreateInstance(_aero!, true)!;

        /// <summary>Asks a vehicle aerodynamics instance to voxelise a part list. False when FAR refuses.</summary>
        public bool TryVoxel(object aero, object worldToLocal, object localToWorld, int voxels, object parts, object geometry) =>
            Method(_aero!, "TryVoxelUpdate", 7)?.Invoke(aero, new[] { worldToLocal, localToWorld, voxels, parts, geometry, false, null }) is true;

        public (object Modules, object Sections) NewAeroData(object aero)
        {
            var args = new object?[2];
            Method(_aero!, "GetNewAeroData", 2)!.Invoke(aero, args);
            return (args[0]!, args[1]!);
        }

        public void UpdateAeroData(object sim, object modules, object sections, object aero, object wings) =>
            Method(_sim!, "UpdateAeroData", 4)!.Invoke(sim, new[] { modules, sections, aero, wings });

        public void ForceCleanup(object aero) => Method(_aero!, "ForceCleanup", 0)?.Invoke(aero, null);

        /// <summary>The number of voxels FAR's settings ask a controllable vessel's voxelisation for.</summary>
        public int VoxelCount()
        {
            var settings = Find("FARSettingsScenarioModule");
            var voxel = settings == null ? null : Get(settings, "VoxelSettings", null);
            var field = voxel?.GetType().GetField("numVoxelsControllableVessel", All);
            return field == null ? 0 : (int)field.GetValue(voxel)!;
        }

        /// <summary>One simulator answer for one point, as FAR's six coefficients along its wind axes.</summary>
        public double[] Raw(object sim, SamplePoint p)
        {
            var input = _inputCtor!.Invoke(new object[] { p.Alpha, p.Beta, 0d, 0d, 0d, 0d, p.Mach, p.Pitch, 0, false });
            var args = new[] { input, null, true, true };
            _solve!.Invoke(sim, args);
            return _out!.Select(f => Convert.ToDouble(f.GetValue(args[1]), CultureInfo.InvariantCulture)).ToArray();
        }

        /// <summary>The wing area, chord and half-span FAR divides its answers by, from the wings it was given.</summary>
        public AeroFrame.Reference ReferenceOf(object sim, IEnumerable wings)
        {
            var counted = new List<AeroFrame.Wing>();
            foreach (var w in wings)
            {
                if (w == null || !(_counts!.Invoke(null, new[] { w }) is true))
                {
                    continue;
                }

                var type = w.GetType();
                var area = Convert.ToDouble(type.GetField("S", All)!.GetValue(w), CultureInfo.InvariantCulture);
                var chord = Convert.ToDouble(Method(type, "GetMAC", 0)!.Invoke(w, null), CultureInfo.InvariantCulture);
                var half = Convert.ToDouble(Method(type, "Getb_2", 0)!.Invoke(w, null), CultureInfo.InvariantCulture);
                counted.Add(new AeroFrame.Wing(area, chord, half));
            }

            var maxCross = Convert.ToDouble(_maxCross!.GetValue(sim), CultureInfo.InvariantCulture);
            return AeroFrame.ReferenceOf(counted, maxCross, BodyLength(sim));
        }

        /// <summary>The viscous conditions of one flight point, which the simulator takes as its air.</summary>
        public object FlightPoint(object body, double altitude, double mach, double length) =>
            _flightPoint!.Invoke(null, new[] { body, altitude, mach, length })!;

        /// <summary>
        /// Takes the sweep's snapshot of geometry the workers read. False when a
        /// part carries a force modifier from another mod, which a worker thread
        /// must not call, and nothing was set up.
        /// </summary>
        public bool BeginSweep(object sim) => _begin!.Invoke(sim, null) is true;

        public void EndSweep(object sim) => _end!.Invoke(sim, null);

        /// <summary>
        /// Runs <paramref name="points"/> through the simulator on worker threads,
        /// each with the air at the same index of <paramref name="airs"/>, and answers each
        /// point's six coefficients. The sweep must have begun, and ends when the
        /// returned task does.
        /// </summary>
        public Task<double[][]> Sweep(object sim, IReadOnlyList<SamplePoint> points, IReadOnlyList<object> airs, int workers)
        {
            var results = new double[points.Count][];
            const int chunk = 64;
            var chunks = (points.Count + chunk - 1) / chunk;
            return Task.Run(() =>
            {
                Parallel.For(0, chunks, new ParallelOptions { MaxDegreeOfParallelism = Math.Max(1, workers) }, c =>
                {
                    _acquire!.Invoke(null, null);
                    try
                    {
                        /*
                         * FAR's simulator remembers the previous call, so the first answer of a
                         * chunk would depend on what the thread solved last. One throwaway call at
                         * alpha 0 in the chunk's own air gives every chunk the same start, which
                         * makes a sweep bit-identical whatever the thread count or order.
                         */
                        var first = c * chunk;
                        _conditionProperty!.SetValue(sim, airs[first]);
                        Raw(sim, new SamplePoint(0, 0, points[first].Mach, 0, points[first].Density));
                        for (var i = c * chunk; i < Math.Min(points.Count, (c + 1) * chunk); i++)
                        {
                            _conditionProperty!.SetValue(sim, airs[i]);
                            results[i] = Raw(sim, points[i]);
                        }
                    }
                    finally
                    {
                        _conditionProperty!.SetValue(sim, null);
                        _release!.Invoke(null, null);
                    }
                });
                return results;
            });
        }

        /// <summary>
        /// Evaluates the first points on the calling thread with each point's air
        /// set, which the sweep's workers rely on having been done once: FAR
        /// builds the curves they read the first time they are asked for.
        /// </summary>
        public void WarmUp(object sim, IEnumerable<(SamplePoint Point, object Air)> cells)
        {
            foreach (var (point, air) in cells)
            {
                _conditionProperty!.SetValue(sim, air);
                Raw(sim, point);
            }

            _conditionProperty!.SetValue(sim, null);
        }

        /// <summary>One RealChuteFAR as FAR states it: opening pressure in atmospheres, opening height in metres and the two canopy areas in square metres.</summary>
        public (double MinPressureAtm, double DeployAltitude, double PreDeployedArea, double DeployedArea)? ReadChute(object module)
        {
            if (_chute == null || !_chute.IsInstanceOfType(module))
            {
                return null;
            }

            double D(string name) => Convert.ToDouble(
                (_chute.GetField(name, All)?.GetValue(module) ?? _chute.GetProperty(name, All)?.GetValue(module)) ?? double.NaN,
                CultureInfo.InvariantCulture);
            var pressure = D("minAirPressureToOpen");
            var altitude = D("deployAltitude");
            var pre = D("PreDeployedArea");
            var full = D("DeployedArea");
            if (double.IsNaN(pressure) || double.IsNaN(altitude) || double.IsNaN(pre) || double.IsNaN(full))
            {
                return null;
            }

            return (pressure, altitude, pre, full);
        }
    }
}
