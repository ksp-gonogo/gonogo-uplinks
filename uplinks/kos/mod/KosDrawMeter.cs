// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;

namespace Gonogo.KosUplink
{
    /// <summary>
    /// The charge a second one processor is published as drawing, from the
    /// average kOS itself reports of what it charged over its last few physics
    /// steps. KSP-free, so it is exercised headlessly.
    /// </summary>
    public sealed class KosDrawMeter
    {
        /// <summary>Seconds of game time the first mean after a start is taken over.</summary>
        public const double FirstWindowSeconds = 10;

        /// <summary>Seconds of game time every later mean is taken over.</summary>
        public const double WindowSeconds = 60;

        /// <summary>The share of the published draw a window's mean may lie from it and leave it as it is.</summary>
        public const double HeldWithin = 0.2;

        /*
         * kOS charges by the instruction, so its own average moves with every
         * loop of a program, and a prediction is flown again each time a figure
         * it was built from changes. The published draw therefore moves only
         * when the mean of a whole window has left it, or a program starts or
         * ends. The first window is short so that a first reading taken in the
         * middle of a burst is corrected soon.
         */
        private double? _held;
        private bool _running;
        private bool _settled;
        private double _from;
        private double _sum;
        private int _count;

        /// <summary>
        /// Takes kOS's average at game time <paramref name="ut"/> and returns
        /// the draw to publish. A reading that is not a number of zero or more
        /// is left out.
        /// </summary>
        /// <param name="running">Whether a program is running on the processor.</param>
        public double Read(double ut, double reading, bool running)
        {
            if (!(reading >= 0) || double.IsInfinity(reading))
            {
                return _held ?? 0;
            }
            if (_held == null || running != _running || ut < _from)
            {
                _held = reading;
                _running = running;
                _settled = false;
                Open(ut);
                return reading;
            }

            _sum += reading;
            _count++;
            if (ut - _from >= (_settled ? WindowSeconds : FirstWindowSeconds))
            {
                var mean = _sum / _count;
                if (Math.Abs(mean - _held.Value) > HeldWithin * _held.Value)
                {
                    _held = mean;
                }
                _settled = true;
                Open(ut);
            }
            return _held.Value;
        }

        /// <summary>Forgets the draw, so the next reading is published as it is.</summary>
        public void Reset()
        {
            _held = null;
        }

        private void Open(double ut)
        {
            _from = ut;
            _sum = 0;
            _count = 0;
        }
    }
}
