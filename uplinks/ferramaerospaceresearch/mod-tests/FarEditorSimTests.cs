using System;
using System.Collections.Generic;
using System.Linq;
using FerramAerospaceResearch;
using Xunit;

namespace GonogoFerramAerospaceResearchUplink.Tests
{
    public class FarEditorSimTests
    {
        private readonly FarEditorSim _sim = new FarEditorSim();

        [Fact]
        public void Every_member_the_table_build_needs_resolves_against_the_stand_in_graph()
        {
            Assert.True(_sim.IsAvailable);
        }

        [Fact]
        public void The_centre_of_mass_is_FARs_own_when_this_FAR_gives_one()
        {
            var parts = new List<object> { "a", "b", "c" };
            Assert.True(_sim.TryEditorCentreOfMass(parts, out var centre));
            Assert.Equal(new[] { 1.5, -2.5, 3 }, centre);
        }

        [Fact]
        public void The_editor_instances_and_readiness_resolve()
        {
            var gui = _sim.GuiInstance();
            Assert.NotNull(gui);
            var sim = _sim.InstantSim(gui!);
            var aero = _sim.VehicleAero(gui!);
            Assert.NotNull(sim);
            Assert.NotNull(aero);
            Assert.True(_sim.Ready(sim!));
            Assert.False(_sim.Busy(gui!, aero!));
            Assert.Equal(0.72, _sim.CriticalMach(aero!));
            Assert.Equal(30, _sim.BodyLength(sim!));
        }

        [Fact]
        public void Busy_reports_voxelising_a_completed_result_waiting_and_a_queued_update()
        {
            var gui = FerramAerospaceResearch.FARGUI.FAREditorGUI.EditorGUI.Instance;
            var aero = new FerramAerospaceResearch.FARAeroComponents.VehicleAerodynamics();
            Assert.False(_sim.Busy(gui, aero));
            aero.Voxelizing = true;
            Assert.True(_sim.Busy(gui, aero));
            aero.Voxelizing = false;
            gui.VoxelizationUpdateQueued = true;
            Assert.True(_sim.Busy(gui, aero));
            gui.VoxelizationUpdateQueued = false;
        }

        [Fact]
        public void A_point_is_solved_through_FARs_input_and_its_six_outputs_come_back_in_order()
        {
            var sim = _sim.InstantSim(_sim.GuiInstance()!)!;
            var raw = _sim.Raw(sim, new SamplePoint(10, 3, 0.5, 0.2, 0));
            Assert.Equal(6, raw.Length);
            Assert.Equal(0.1 + -1 * 1e-6, raw[0], 6);
            Assert.Equal(0.02 + 0.003 + 0.05, raw[1], 9);
            Assert.Equal(-0.02 + 0.1, raw[2], 9);
            Assert.Equal(0.009, raw[3], 9);
        }

        [Fact]
        public void The_reference_sums_the_counted_wings_and_falls_back_to_the_body()
        {
            var sim = _sim.InstantSim(_sim.GuiInstance()!)!;
            var wings = new List<object>
            {
                new FARWingAerodynamicModel { S = 2, Mac = 1, B2 = 4 },
                new FARWingAerodynamicModel { S = 6, Mac = 3, B2 = 2 },
                new FARWingAerodynamicModel { S = 100, Mac = 9, B2 = 9, Counted = false },
            };
            var r = _sim.ReferenceOf(sim, wings);
            Assert.Equal(8, r.Area, 9);
            Assert.Equal(2.5, r.MeanChord, 9);
            var none = _sim.ReferenceOf(sim, new List<object>());
            Assert.Equal(12.5, none.Area);
            Assert.Equal(30, none.MeanChord);
        }

        [Fact]
        public void A_sweep_answers_every_point_as_the_serial_solve_would_and_releases_every_slot()
        {
            var sim = _sim.InstantSim(_sim.GuiInstance()!)!;
            var grid = new AeroTableGrid(0.72, new[] { 1.2, 0.4, 0.05 });
            var points = grid.Points();
            var airs = points.Select(p => _sim.FlightPoint(new object(), p.Density * 1000.0, p.Mach, 30)).ToList();
            Assert.True(_sim.BeginSweep(sim));
            double[][] results;
            try
            {
                results = _sim.Sweep(sim, points, airs, 4).GetAwaiter().GetResult();
            }
            finally
            {
                _sim.EndSweep(sim);
            }

            Assert.Equal(11970, results.Length);
            Assert.All(results, r => Assert.Equal(6, r.Length));
            Assert.Equal(0, FerramAerospaceResearch.FARGUI.FAREditorGUI.Simulation.SimThreadContext.Open);
            Assert.True(FerramAerospaceResearch.FARGUI.FAREditorGUI.Simulation.SimThreadContext.MostOpen >= 1);
            /* The air the point asked for reached the solve: the stand-in's lift carries the altitude. */
            Assert.NotEqual(results[0][0], results[grid.BaseCount + grid.PitchCount][0]);
            Assert.Equal(1e-6 * 1000, results[grid.BaseCount + grid.PitchCount][0] - (grid.Alpha[0] * 0.01), 9);
        }

        [Fact]
        public void A_sweep_is_bit_identical_whatever_the_worker_count_when_the_simulator_remembers_its_last_call()
        {
            var sim = _sim.InstantSim(_sim.GuiInstance()!)!;
            var grid = new AeroTableGrid(0.72, new[] { 1.2, 0.4, 0.05 });
            var points = grid.Points();
            var airs = points.Select(p => _sim.FlightPoint(new object(), p.Density * 1000.0, p.Mach, 30)).ToList();
            double[][] Run(int workers)
            {
                Assert.True(_sim.BeginSweep(sim));
                try
                {
                    return _sim.Sweep(sim, points, airs, workers).GetAwaiter().GetResult();
                }
                finally
                {
                    _sim.EndSweep(sim);
                }
            }

            FerramAerospaceResearch.FARGUI.FAREditorGUI.Simulation.InstantConditionSim.RemembersPreviousCall = true;
            try
            {
                var serial = Run(1);
                var threaded = Run(4);
                var again = Run(4);
                for (var i = 0; i < serial.Length; i++)
                {
                    Assert.Equal(serial[i], threaded[i]);
                    Assert.Equal(threaded[i], again[i]);
                }
            }
            finally
            {
                FerramAerospaceResearch.FARGUI.FAREditorGUI.Simulation.InstantConditionSim.RemembersPreviousCall = false;
            }
        }

        [Fact]
        public void Static_calls_reach_FAR()
        {
            var before = FARAeroUtil.Resets;
            _sim.ResetEditorParts();
            Assert.Equal(before + 1, FARAeroUtil.Resets);
            var invalidations = FARWingInteraction.Invalidations;
            _sim.InvalidateWingGroups();
            Assert.Equal(invalidations + 1, FARWingInteraction.Invalidations);
            Assert.True(_sim.IsNonphysical("strut"));
            Assert.False(_sim.IsNonphysical("tank"));
            Assert.Equal(1.4, _sim.AdiabaticIndex());
        }

        [Fact]
        public void A_parachute_is_read_in_atmospheres_metres_and_square_metres()
        {
            var read = _sim.ReadChute(new RealChuteFAR());
            Assert.NotNull(read);
            Assert.Equal(0.04, read!.Value.MinPressureAtm, 6);
            Assert.Equal(700, read.Value.DeployAltitude);
            Assert.Equal(0.785, read.Value.PreDeployedArea, 3);
            Assert.Equal(490.625, read.Value.DeployedArea, 3);
            Assert.Null(_sim.ReadChute(new object()));
        }
    }
}
