using System;

namespace Gonogo.ScansatUplink
{
    /// <summary>
    /// One body's height and biome grids being read a few cells at a time: heights first, then biomes, each in the cell
    /// order <see cref="ScanGrids"/> describes. It keeps its place between calls, so the reads can be spread over frames.
    /// Free of KSP and SCANsat types: the reads are the caller's.
    /// </summary>
    internal sealed class BodyGridSweep
    {
        private readonly ScanGrids.HeightSweep _heights;
        private readonly Func<double, double, int> _sampleIndex;
        private readonly Func<bool> _stillValid;
        private readonly int _width;
        private readonly int _height;
        private ScanGrids.BiomeSweep? _biomes;

        /// <param name="sampleMetres">The elevation at a longitude and latitude, or null where it cannot be read, which abandons the sweep.</param>
        /// <param name="sampleIndex">The biome index at a longitude and latitude, or -1 for none.</param>
        /// <param name="stillValid">Asked at the start of each <see cref="Advance"/>: whether what the reads depend on is still what it was when the sweep began.</param>
        public BodyGridSweep(
            int width,
            int height,
            Func<double, double, double?> sampleMetres,
            Func<double, double, int> sampleIndex,
            Func<bool> stillValid)
        {
            _width = width;
            _height = height;
            _heights = new ScanGrids.HeightSweep(width, height, sampleMetres);
            _sampleIndex = sampleIndex;
            _stillValid = stillValid;
        }

        /// <summary>Whether the sweep can never finish: a cell could not be read, or what it was reading from changed.</summary>
        public bool Abandoned { get; private set; }

        /// <summary>The finished height grid, or null until every height is read.</summary>
        public ScanGrids.HeightGrid? Heights => _heights.Grid;

        /// <summary>The finished biome grid, or null until every biome is read, which is after every height.</summary>
        public byte[]? BiomeIndices => _biomes?.Indices;

        /// <summary>The cells in each of the two grids.</summary>
        public int Cells => _width * _height;

        /// <summary>Whether both grids are whole.</summary>
        public bool Finished => BiomeIndices != null;

        /// <summary>
        /// Reads cells of one grid until <paramref name="outOfTime"/> answers true, that grid is whole or the sweep is
        /// abandoned. Always reads at least one.
        /// </summary>
        public void Advance(Func<bool> outOfTime)
        {
            if (Finished || Abandoned)
            {
                return;
            }
            if (!_stillValid())
            {
                Abandoned = true;
                return;
            }

            if (Heights == null)
            {
                _heights.Advance(outOfTime);
                Abandoned = _heights.Abandoned;
                return;
            }
            _biomes ??= new ScanGrids.BiomeSweep(_width, _height, _sampleIndex);
            _biomes.Advance(outOfTime);
        }
    }
}
