using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Threading.Tasks;
using UnityEngine;

namespace GonogoFerramAerospaceResearchUplink
{
    /// <summary>
    /// Builds the <c>aero.editorTables</c> payload for the craft on the editor
    /// floor, one step per game tick on the main thread. FAR's voxelisation and
    /// the write-back that undoes it must run there, so the build is a state
    /// machine: it waits for FAR to settle after an edit, voxelises each stage
    /// subset on a vehicle aerodynamics of its own, hands the grid to worker
    /// threads, and puts FAR's shared part state back when the last subset is
    /// done. FAR's own instance is never asked to voxelise again, because a second
    /// voxelisation of an unchanged craft is not repeatable.
    /// </summary>
    internal sealed class AeroTableService
    {
        /// <summary>How long the craft's parts must hold still, in seconds, before a build starts.</summary>
        private const double DebounceSeconds = 1.0;

        /// <summary>How long FAR must have been idle, in seconds, before a build starts.</summary>
        private const double CalmSeconds = 2.0;

        /// <summary>How long one voxelisation or one sweep may take, in seconds, before the build gives up.</summary>
        private const double StepLimitSeconds = 120.0;

        private const int HoldOutPoints = 256;
        private const uint HoldOutSeed = 20260101;

        /// <summary>The heights, as fractions of the atmosphere's depth, the density axis is sampled at.</summary>
        private static readonly double[] HeightFractions = { 0, 0.3, 0.7 };

        private readonly FarEditorSim _far;

        private string? _builtKey;
        private string? _pendingKey;
        private double _pendingSince;
        private double _calmSince = -1;
        private readonly AeroWithdrawal _withdrawal = new AeroWithdrawal();
        private Build? _build;

        public AeroTableService(FarEditorSim far)
        {
            _far = far;
        }

        /// <summary>What the last build did, for the health rows.</summary>
        public string State { get; private set; } = "idle";

        public double LastBuildSeconds { get; private set; } = double.NaN;
        public double LastHoldOutError { get; private set; } = double.NaN;
        public int LastConfigurations { get; private set; }

        /// <summary>
        /// One tick. Answers null while there is nothing to publish, an
        /// <see cref="AeroTablesCaptured"/> holding the payload when a build
        /// finished, or one holding null when the editor was left.
        /// </summary>
        public AeroTablesCaptured? Step(double ut)
        {
            if (!InEditor())
            {
                return Left(ut);
            }

            var parts = Gather();
            var key = parts.Count == 0 ? null : AeroConfigurations.CraftKey(parts.Select(p => p.Config));
            if (_build != null)
            {
                var liveGui = _far.GuiInstance();
                var liveAero = liveGui == null ? null : _far.VehicleAero(liveGui);
                var busy = liveGui != null && liveAero != null && _far.Busy(liveGui, liveAero);
                if (AeroBuildGuard.Check(_build.Key, key, busy) == AeroBuildVerdict.Continue)
                {
                    return Advance(ut);
                }

                AbandonBuild(restore: false);
                _pendingKey = null;
                _calmSince = -1;
                State = "waiting for the craft to settle";
            }

            if (key == null)
            {
                return null;
            }

            var now = Time.realtimeSinceStartup;
            if (key == _builtKey)
            {
                return null;
            }

            if (key != _pendingKey)
            {
                _pendingKey = key;
                _pendingSince = now;
                _calmSince = -1;
                State = "waiting for the craft to settle";
                return null;
            }

            if (now - _pendingSince < DebounceSeconds)
            {
                return null;
            }

            var gui = _far.GuiInstance();
            var aero = gui == null ? null : _far.VehicleAero(gui);
            var sim = gui == null ? null : _far.InstantSim(gui);
            if (gui == null || aero == null || sim == null || !_far.Ready(sim))
            {
                State = "waiting for FAR's editor";
                return null;
            }

            if (_far.Busy(gui, aero))
            {
                _calmSince = -1;
                State = "waiting for FAR to voxelise";
                return null;
            }

            if (_calmSince < 0)
            {
                _calmSince = now;
            }

            if (now - _calmSince < CalmSeconds)
            {
                return null;
            }

            _build = Start(key, parts, gui, aero, sim);
            return null;
        }

        private static bool InEditor() =>
            HighLogic.LoadedSceneIsEditor && EditorLogic.fetch != null && EditorLogic.RootPart != null;

        /// <summary>
        /// The tick for the source that runs whether or not anything subscribes: it
        /// does nothing in the editor, and outside it drops a running build and
        /// answers the withdrawal when tables were left standing.
        /// </summary>
        public AeroTablesCaptured? CheckScene(double ut) => InEditor() ? null : Left(ut);

        private AeroTablesCaptured? Left(double ut)
        {
            AbandonBuild();
            _pendingKey = null;
            _builtKey = null;
            _calmSince = -1;
            State = "idle";
            return _withdrawal.Take(inEditor: false)
                ? new AeroTablesCaptured { Ut = ut, Payload = null }
                : null;
        }

        private sealed class GatheredPart
        {
            public GatheredPart(Part part, ConfigPart config)
            {
                Part = part;
                Config = config;
            }

            public Part Part { get; }
            public ConfigPart Config { get; }
        }

        private static List<GatheredPart> Gather()
        {
            var ship = EditorLogic.fetch.ship;
            var parts = new List<GatheredPart>();
            if (ship == null)
            {
                return parts;
            }

            var root = EditorLogic.RootPart.transform;
            foreach (var part in ship.parts)
            {
                if (part == null)
                {
                    continue;
                }

                var at = root.InverseTransformPoint(part.transform.position);
                var separator = part.Modules.GetModules<ModuleDecouplerBase>().Count > 0 || part.isLaunchClamp();
                parts.Add(new GatheredPart(
                    part,
                    new ConfigPart(
                        part.persistentId.ToString(System.Globalization.CultureInfo.InvariantCulture),
                        part.parent != null ? part.parent.persistentId.ToString(System.Globalization.CultureInfo.InvariantCulture) : null,
                        part.inverseStage,
                        separator,
                        at.x,
                        at.y,
                        at.z)));
            }

            return parts;
        }

        /// <summary>Everything one build holds from start to finish.</summary>
        private sealed class Build
        {
            public string Key = "";
            public List<GatheredPart> Parts = new List<GatheredPart>();
            public List<List<string>> Configurations = new List<List<string>>();
            public int Index;
            public object Gui = null!;
            public object FarAero = null!;
            public object FarSim = null!;
            public AeroStateRestore Restore = new AeroStateRestore();
            public readonly List<BuiltTable> Built = new List<BuiltTable>();
            public double StartedAt;
            public double StepStartedAt;
            public object Body = null!;
            public double[] Heights = new double[3];
            public double[] Densities = new double[3];
            public double[][] WorldAxes = null!;
            public double[][] CraftAxesInWorld = null!;
            public double[] ReferencePoint = new double[3];

            /* The configuration in hand. */
            public object? OwnAero;
            public object? Sim;
            public object? Wings;
            public IList? WingList;
            public AeroTableGrid? Grid;
            public AeroFrame.Reference Reference;
            public List<SamplePoint>? Points;
            public int GridPoints;
            public Task<double[][]>? Sweep;
            public bool Sweeping;

            /* The sweep's answers being turned into a table, off the main thread. */
            public Task<BuiltTable>? Converting;

            /* The payload being packed, off the main thread. */
            public Task<Dictionary<string, object?>>? Packing;
            public AeroStateRestore.Result RestoreResult;
            public bool VoxelQueued;
        }

        private Build? Start(string key, List<GatheredPart> parts, object gui, object aero, object sim)
        {
            try
            {
                var build = new Build
                {
                    Key = key,
                    Parts = parts,
                    Gui = gui,
                    FarAero = aero,
                    FarSim = sim,
                    StartedAt = Time.realtimeSinceStartup,
                    StepStartedAt = Time.realtimeSinceStartup,
                };
                build.Configurations = AeroConfigurations.Walk(parts.Select(p => p.Config).ToList());
                build.Restore = TakeState(parts.Select(p => p.Part));

                var body = FlightGlobals.GetHomeBody();
                build.Body = body;
                for (var i = 0; i < HeightFractions.Length; i++)
                {
                    build.Heights[i] = body.atmosphereDepth * HeightFractions[i];
                    var pressure = body.GetPressure(build.Heights[i]);
                    build.Densities[i] = body.GetDensity(pressure, body.GetTemperature(build.Heights[i]));
                }

                var root = EditorLogic.RootPart.transform;
                (double[] forward, double[] right, double[] up) = EditorDriver.editorFacility == EditorFacility.VAB
                    ? (V(Vector3.up), V(Vector3.right), V(-Vector3.forward))
                    : (V(Vector3.forward), V(Vector3.right), V(Vector3.up));
                build.WorldAxes = new[] { forward, right, up };
                build.CraftAxesInWorld = new[]
                {
                    V(root.TransformDirection(Vector3.right).normalized),
                    V(root.TransformDirection(Vector3.up).normalized),
                    V(root.TransformDirection(Vector3.forward).normalized),
                };
                var com = CentreOfMass(parts.Select(p => p.Part));
                var local = root.InverseTransformPoint(new Vector3((float)com[0], (float)com[1], (float)com[2]));
                build.ReferencePoint = new double[] { local.x, local.y, local.z };

                _far.UpdateActiveBody(body);
                _far.ResetEditorParts();
                State = "building";
                return build;
            }
            catch (Exception ex)
            {
                Fail("could not start: " + ex.Message);
                return null;
            }
        }

        private static double[] V(Vector3 v) => new double[] { v.x, v.y, v.z };

        private double[] CentreOfMass(IEnumerable<Part> parts)
        {
            // The point FAR takes its moments about, when this FAR says which: from
            // 0.17.0.3 it weighs parts without physics into the part they hang from.
            var list = parts.ToList();
            if (_far.TryEditorCentreOfMass(list, out var farCentre))
            {
                return farCentre;
            }

            double x = 0, y = 0, z = 0, mass = 0;
            parts = list;
            foreach (var p in parts)
            {
                if (_far.IsNonphysical(p))
                {
                    continue;
                }

                double m = p.mass;
                if (p.Resources.Count > 0)
                {
                    m += p.GetResourceMass();
                }

                var at = p.transform.TransformPoint(p.CoMOffset);
                x += m * at.x;
                y += m * at.y;
                z += m * at.z;
                mass += m;
            }

            return mass > 0 ? new[] { x / mass, y / mass, z / mass } : new double[3];
        }

        /// <summary>
        /// Every value-typed instance field of each part's FAR aero and wing
        /// modules down their base classes, the part's shield flag, and each cross
        /// section adjuster's flow sign. The geometry version is left out: it is a
        /// counter that invalidates snapshots made of the craft, so it must only
        /// ever rise.
        /// </summary>
        private AeroStateRestore TakeState(IEnumerable<Part> parts)
        {
            const BindingFlags own = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.DeclaredOnly;
            var restore = new AeroStateRestore();
            var aeroModule = _far.AeroPartModuleType;
            var geoModule = _far.GeometryModuleType;
            var wingModel = _far.WingModelType;
            var adjusters = geoModule?.GetField("crossSectionAdjusters", own | BindingFlags.Static);
            var setShielded = aeroModule?.GetMethods(own | BindingFlags.Static).FirstOrDefault(m => m.Name == "SetShielded" && m.GetParameters().Length == 1)
                ?? aeroModule?.GetMethods(BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic).FirstOrDefault(m => m.Name == "SetShielded" && m.GetParameters().Length == 1);
            var kinds = new[] { aeroModule, wingModel }.Where(t => t != null).ToArray();
            foreach (var p in parts)
            {
                var part = p;
                var shielded = part.ShieldedFromAirstream;
                restore.Remember(() => part.ShieldedFromAirstream, v => part.ShieldedFromAirstream = (bool)v!);
                foreach (PartModule m in part.Modules)
                {
                    var module = m;
                    if (aeroModule != null && aeroModule.IsInstanceOfType(module) && setShielded != null)
                    {
                        restore.RememberShield(() =>
                        {
                            if (module.part.ShieldedFromAirstream == shielded)
                            {
                                return false;
                            }

                            setShielded.Invoke(module, new object[] { shielded });
                            return true;
                        });
                    }

                    if (geoModule != null && geoModule.IsInstanceOfType(module) && adjusters?.GetValue(module) is IEnumerable list)
                    {
                        foreach (var adjuster in list)
                        {
                            var target = adjuster;
                            var sign = target.GetType().GetField("sign", own | BindingFlags.Static | BindingFlags.Instance);
                            if (sign != null && !sign.IsStatic)
                            {
                                restore.Remember(() => sign.GetValue(target), v => sign.SetValue(target, v));
                            }
                        }
                    }

                    if (!kinds.Any(k => k!.IsInstanceOfType(module)))
                    {
                        continue;
                    }

                    for (var t = module.GetType(); t != null && t != typeof(PartModule); t = t.BaseType)
                    {
                        foreach (var f in t.GetFields(own))
                        {
                            if (!f.FieldType.IsValueType || f.Name == "geometryVersion")
                            {
                                continue;
                            }

                            var field = f;
                            restore.Remember(() => field.GetValue(module), v => field.SetValue(module, v));
                        }
                    }
                }
            }

            return restore;
        }

        /*
         * Workers on every core but one took the editor's mean frame from 16.7 ms
         * to 24 to 28 ms for the length of a sweep, so the sweep leaves half the
         * cores to the game.
         */
        private static readonly int SweepWorkers = Math.Max(1, Environment.ProcessorCount / 2);

        private AeroTablesCaptured? Advance(double ut)
        {
            var b = _build!;
            try
            {
                if (Time.realtimeSinceStartup - b.StepStartedAt > StepLimitSeconds)
                {
                    Fail("a step took longer than " + StepLimitSeconds.ToString("0") + " s");
                    return null;
                }

                if (b.Packing != null)
                {
                    return FinishPacked(b, ut);
                }

                if (b.Converting != null)
                {
                    return PollConversion(b);
                }

                if (b.Index >= b.Configurations.Count)
                {
                    return Finish(ut);
                }

                if (b.Sweeping)
                {
                    return PollSweep(b);
                }

                return b.Index == 0 ? BeginSweep(b, b.FarSim, WholeParts(b), null) : PollVoxel(b);
            }
            catch (Exception ex)
            {
                Fail(ex.GetType().Name + ": " + (ex.InnerException ?? ex).Message);
                return null;
            }
        }

        private static List<Part> WholeParts(Build b) => b.Parts.Select(p => p.Part).ToList();

        private List<Part> PartsOf(Build b, List<string> ids)
        {
            var set = new HashSet<string>(ids, StringComparer.Ordinal);
            return b.Parts.Where(p => set.Contains(p.Config.Id)).Select(p => p.Part).ToList();
        }

        private IList WingsOf(IEnumerable<Part> parts)
        {
            var wingType = _far.WingModelType!;
            var list = (IList)Activator.CreateInstance(typeof(List<>).MakeGenericType(wingType))!;
            foreach (var p in parts)
            {
                foreach (PartModule m in p.Modules)
                {
                    if (wingType.IsInstanceOfType(m))
                    {
                        list.Add(m);
                    }
                }
            }

            return list;
        }

        private AeroTablesCaptured? PollVoxel(Build b)
        {
            var kept = PartsOf(b, b.Configurations[b.Index]);
            if (!b.VoxelQueued)
            {
                var geometryType = _far.GeometryModuleType!;
                var geometry = (IList)Activator.CreateInstance(typeof(List<>).MakeGenericType(geometryType))!;
                foreach (var p in kept)
                {
                    foreach (PartModule m in p.Modules)
                    {
                        if (geometryType.IsInstanceOfType(m))
                        {
                            geometry.Add(m);
                        }
                    }
                }

                b.OwnAero = _far.NewAero();
                var root = EditorLogic.RootPart.partTransform;
                if (!_far.TryVoxel(b.OwnAero, root.worldToLocalMatrix, root.localToWorldMatrix, _far.VoxelCount(), kept, geometry))
                {
                    Fail("FAR refused to voxelise stage subset " + b.Index);
                    return null;
                }

                b.VoxelQueued = true;
                b.StepStartedAt = Time.realtimeSinceStartup;
                return null;
            }

            if (!_far.CalculationCompleted(b.OwnAero!))
            {
                return null;
            }

            var (modules, sections) = _far.NewAeroData(b.OwnAero!);
            var wings = WingsOf(kept);
            var sim = _far.NewSim();
            _far.UpdateAeroData(sim, modules, sections, b.OwnAero!, wings);
            return BeginSweep(b, sim, kept, b.OwnAero);
        }

        private AeroTablesCaptured? BeginSweep(Build b, object sim, List<Part> kept, object? ownAero)
        {
            var aeroForCritical = ownAero ?? b.FarAero;
            var wings = WingsOf(kept);
            b.Sim = sim;
            b.WingList = wings;
            b.Reference = _far.ReferenceOf(sim, wings);
            b.Grid = new AeroTableGrid(_far.CriticalMach(aeroForCritical), b.Densities);
            var grid = b.Grid;
            var points = grid.Points();
            b.GridPoints = points.Count;
            points.AddRange(grid.HoldOutPoints(HoldOutPoints, HoldOutSeed));
            b.Points = points;

            var length = _far.BodyLength(sim);
            var cache = new Dictionary<(double, int), object>();
            var airs = new List<object>(points.Count);
            foreach (var p in points)
            {
                if (!cache.TryGetValue((p.Mach, p.Density), out var air))
                {
                    air = _far.FlightPoint(b.Body, b.Heights[p.Density], p.Mach, length);
                    cache[(p.Mach, p.Density)] = air;
                }

                airs.Add(air);
            }

            if (!_far.BeginSweep(sim))
            {
                Fail("FAR refused a parallel sweep: a part carries a force modifier from another mod");
                return null;
            }

            try
            {
                var low = grid.Mach.First();
                var high = grid.Mach.Last();
                _far.WarmUp(sim, new[] { (new SamplePoint(2, 0, low, 0, 0), cache[(low, 0)]), (new SamplePoint(2, 0, high, 0, 0), cache[(high, 0)]) });
                b.Sweep = _far.Sweep(sim, points, airs, SweepWorkers);
            }
            catch
            {
                _far.EndSweep(sim);
                throw;
            }

            b.Sweeping = true;
            b.StepStartedAt = Time.realtimeSinceStartup;
            return null;
        }

        private AeroTablesCaptured? PollSweep(Build b)
        {
            if (!b.Sweep!.IsCompleted)
            {
                return null;
            }

            _far.EndSweep(b.Sim!);
            if (b.Sweep.IsFaulted)
            {
                Fail("the sweep threw: " + b.Sweep.Exception?.GetBaseException().Message);
                return null;
            }

            var raw = b.Sweep.Result;
            if (raw.Any(r => r.Any(v => double.IsNaN(v) || double.IsInfinity(v))))
            {
                Fail("FAR answered a non-finite coefficient");
                return null;
            }

            /*
             * Turning twelve thousand answers into a table is plain arithmetic on
             * values already read, so it runs on a worker while the editor draws.
             */
            var grid = b.Grid!;
            var points = b.Points!;
            var gridPoints = b.GridPoints;
            var reference = b.Reference;
            var worldAxes = b.WorldAxes;
            var craftAxes = b.CraftAxesInWorld;
            var referencePoint = b.ReferencePoint;
            var config = b.Configurations[b.Index];
            b.Converting = Task.Run(() =>
            {
                double[] Craft(int i)
                {
                    var p = points[i];
                    var (velocity, liftDown, sideways) = AeroFrame.WindAxes(p.Alpha, p.Beta, worldAxes[0], worldAxes[1], worldAxes[2]);
                    var world = AeroFrame.ToWorld(raw[i][0], raw[i][1], raw[i][2], raw[i][3], raw[i][4], raw[i][5], reference, velocity, liftDown, sideways);
                    return AeroFrame.EntryToCraft(world, craftAxes);
                }

                var values = new List<double[]>(gridPoints);
                for (var i = 0; i < gridPoints; i++)
                {
                    values.Add(Craft(i));
                }

                var data = AeroTableData.Assemble(grid, values);
                var held = new List<(SamplePoint, double[])>();
                for (var i = gridPoints; i < points.Count; i++)
                {
                    held.Add((points[i], Craft(i)));
                }

                var error = data.HoldOutError(held);
                var nose = AeroFrame.ToCraft(worldAxes[0], craftAxes);
                var right = AeroFrame.ToCraft(worldAxes[1], craftAxes);
                var up = AeroFrame.ToCraft(worldAxes[2], craftAxes);
                return new BuiltTable(config, referencePoint, nose, right, up, data, error);
            });
            b.Sweeping = false;
            return null;
        }

        private AeroTablesCaptured? PollConversion(Build b)
        {
            if (!b.Converting!.IsCompleted)
            {
                return null;
            }

            if (b.Converting.IsFaulted)
            {
                Fail("building a table threw: " + b.Converting.Exception?.GetBaseException().Message);
                return null;
            }

            b.Built.Add(b.Converting.Result);
            b.Converting = null;
            if (b.OwnAero != null)
            {
                _far.ForceCleanup(b.OwnAero);
            }

            b.OwnAero = null;
            b.Sim = null;
            b.VoxelQueued = false;
            b.Index++;
            b.StepStartedAt = Time.realtimeSinceStartup;
            return null;
        }

        private AeroTablesCaptured? Finish(double ut)
        {
            var b = _build!;
            var result = b.Restore.Run(_far.InvalidateWingGroups);
            var chutes = new List<BuiltParachute>();
            foreach (var p in b.Parts)
            {
                foreach (PartModule m in p.Part.Modules)
                {
                    var read = _far.ReadChute(m);
                    if (read is { } c)
                    {
                        chutes.Add(new BuiltParachute(p.Config.Id, c.MinPressureAtm, c.DeployAltitude, c.PreDeployedArea, c.DeployedArea));
                    }
                }
            }

            var version = _far.Version;
            var gamma = _far.AdiabaticIndex();
            var built = b.Built.ToList();
            b.RestoreResult = result;
            b.Packing = Task.Run(() => AeroTableWire.Build(b.Key, version, gamma, built, chutes));
            b.StepStartedAt = Time.realtimeSinceStartup;
            return null;
        }

        private AeroTablesCaptured? FinishPacked(Build b, double ut)
        {
            if (!b.Packing!.IsCompleted)
            {
                return null;
            }

            if (b.Packing.IsFaulted)
            {
                Fail("packing the tables threw: " + b.Packing.Exception?.GetBaseException().Message);
                return null;
            }

            var result = b.RestoreResult;
            var payload = b.Packing.Result;
            _builtKey = b.Key;
            _withdrawal.Published();
            LastBuildSeconds = Time.realtimeSinceStartup - b.StartedAt;
            LastHoldOutError = b.Built.Max(t => t.HoldOutError);
            LastConfigurations = b.Built.Count;
            State = result.FailedWrites == 0
                ? "built"
                : "built, " + result.FailedWrites + " part state writes could not be put back";
            _build = null;
            return new AeroTablesCaptured { Ut = ut, Payload = payload, BuildSeconds = LastBuildSeconds };
        }

        private void AbandonBuild(bool restore = true)
        {
            var b = _build;
            if (b == null)
            {
                return;
            }

            _build = null;
            try
            {
                if (b.Sweeping && b.Sim != null)
                {
                    b.Sweep?.Wait(TimeSpan.FromSeconds(30));
                    _far.EndSweep(b.Sim);
                }

                if (b.OwnAero != null)
                {
                    _far.ForceCleanup(b.OwnAero);
                }

                if (restore)
                {
                    b.Restore.Run(_far.InvalidateWingGroups);
                }
            }
            catch (Exception)
            {
                // Leaving the editor: nothing more can be done for FAR's state from here.
            }
        }

        private void Fail(string why)
        {
            var b = _build;
            _build = null;
            State = "failed: " + why;
            _builtKey = _pendingKey;
            try
            {
                if (b != null)
                {
                    if (b.Sweeping && b.Sim != null)
                    {
                        b.Sweep?.Wait(TimeSpan.FromSeconds(30));
                        _far.EndSweep(b.Sim);
                    }

                    if (b.OwnAero != null)
                    {
                        _far.ForceCleanup(b.OwnAero);
                    }

                    b.Restore.Run(_far.InvalidateWingGroups);
                }
            }
            catch (Exception)
            {
                // The failure above is the one worth reporting.
            }
        }
    }

    /// <summary>What a tick of the table build hands the courier thread.</summary>
    internal sealed class AeroTablesCaptured
    {
        public double Ut;

        /// <summary>The payload, or null for the withdrawal when the editor was left.</summary>
        public Dictionary<string, object?>? Payload;

        public double BuildSeconds;
    }
}
