using kOS.Safe;
using kOS.Safe.Encapsulation;
using kOS.Safe.Encapsulation.Suffixes;
using kOS.Safe.Function;

namespace Gonogo.KosUplink.Sim
{
    /*
     * kOS keeps its vectors in kOS.dll, on the game's axes with the craft at the
     * origin. These are the prediction's axes instead, the craft at the origin
     * likewise: the angles, lengths and products a script works with come out
     * the same, and no script can tell the axes apart without the game.
     */

    /// <summary>A vector a script reads or works with: positions from the craft, velocities, and their arithmetic.</summary>
    sealed class Vector : Answered
    {
        static readonly SuffixTable<Vector> Suffixes = new SuffixTable<Vector>()
            .Add<ScalarValue>("X", v => v.Value.X)
            .Add<ScalarValue>("Y", v => v.Value.Y)
            .Add<ScalarValue>("Z", v => v.Value.Z)
            .Add<ScalarValue>("MAG", v => v.Value.Length)
            .Add<ScalarValue>("SQRMAGNITUDE", v => Vec.Dot(v.Value, v.Value))
            .Add<Vector>("NORMALIZED", v => new Vector(v.Value.Normalized))
            .Add<Vector>("VEC", v => new Vector(v.Value.Normalized));
        public readonly Vec Value;
        protected override string Path => "VECTOR";
        protected override ISuffixTable Shared => Suffixes;

        public Vector(Vec value) { Value = value; }

        public static Vector operator +(Vector a, Vector b) => new(a.Value + b.Value);
        public static Vector operator -(Vector a, Vector b) => new(a.Value - b.Value);
        public static Vector operator -(Vector a) => new(-a.Value);
        public static Vector operator *(Vector a, ScalarValue k) => new(a.Value * k.GetDoubleValue());
        public static Vector operator *(ScalarValue k, Vector a) => new(a.Value * k.GetDoubleValue());
        public static ScalarValue operator *(Vector a, Vector b) => Vec.Dot(a.Value, b.Value);
        public static Vector operator /(Vector a, ScalarValue k) => new(a.Value * (1 / k.GetDoubleValue()));

        public override string ToString() => $"V({Value.X:0.###}, {Value.Y:0.###}, {Value.Z:0.###})";
    }

    /// <summary>V(x, y, z): a vector from its parts.</summary>
    sealed class VFunction : SafeFunctionBase
    {
        public override void Execute(SafeSharedObjects shared)
        {
            var z = GetDouble(PopValueAssert(shared));
            var y = GetDouble(PopValueAssert(shared));
            var x = GetDouble(PopValueAssert(shared));
            AssertArgBottomAndConsume(shared);
            ReturnValue = new Vector(new Vec(x, y, z));
        }
    }

    /// <summary>A function of two vectors: VDOT, VCRS, VANG and VXCL.</summary>
    sealed class TwoVectorFunction : SafeFunctionBase
    {
        readonly System.Func<Vec, Vec, Structure> apply;
        public TwoVectorFunction(System.Func<Vec, Vec, Structure> apply) { this.apply = apply; }

        public override void Execute(SafeSharedObjects shared)
        {
            var b = PopValueAssert(shared) as Vector ?? throw FlightBindings.Unanswered("a vector function given something other than vectors");
            var a = PopValueAssert(shared) as Vector ?? throw FlightBindings.Unanswered("a vector function given something other than vectors");
            AssertArgBottomAndConsume(shared);
            ReturnValue = apply(a.Value, b.Value);
        }

        public static TwoVectorFunction Dot() => new((a, b) => ScalarValue.Create(Vec.Dot(a, b)));
        public static TwoVectorFunction Cross() => new((a, b) => new Vector(Vec.Cross(a, b)));
        public static TwoVectorFunction Angle() => new((a, b) => ScalarValue.Create(Vec.Angle(a, b)));

        /// <summary>VXCL(a, b): b with its part along a taken out.</summary>
        public static TwoVectorFunction Exclude() => new((a, b) =>
        {
            var along = Vec.Dot(a, a);
            return new Vector(along == 0 ? b : b - a * (Vec.Dot(a, b) / along));
        });
    }
}
