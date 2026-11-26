using System;
using System.Collections.Generic;
using System.Reflection;

namespace GonogoPrincipiaUplink
{
    /// <summary>
    /// Reads and writes the producer's own burn struct by field, and refuses to
    /// touch anything else.
    ///
    /// <para><b>Why a field write on a third-party object is safe, and why this is
    /// a separate type from <see cref="ReflectedMembers"/>.</b> That type's whole
    /// argument is about reads: a field read runs no producer code, a property read
    /// runs a getter, and a getter here can reach a fatal log. The write side has
    /// the same shape and the same asymmetry. Assigning a field runs nothing;
    /// assigning a property runs a setter, and one of the setters on this very
    /// struct family (<c>PrimaryIndices</c>) throws on a set of the wrong size. So
    /// <see cref="Set"/> resolves fields only and refuses a property outright,
    /// rather than being tolerant about it the way the read side can afford to
    /// be.</para>
    ///
    /// <para><b>Why nothing here ever constructs a burn.</b> The struct the plugin
    /// takes is generated at the producer's build time from a schema that changed
    /// in the release this Uplink is keyed to: one field was added and another
    /// removed. A composed burn with a stale field set does not fail to resolve and
    /// does not throw; it writes a plausible wrong burn into the player's save.
    /// Every burn that reaches the plugin from here came out of the plugin first,
    /// with named fields changed on it. That is layout-agnostic in a way a literal
    /// is not, and it is why <see cref="Mutate"/> takes an existing burn rather
    /// than a description of one.</para>
    ///
    /// <para>Nothing in this file names a Principia type. Every member is reached
    /// by name, so the whole thing is exercisable against a stand-in that declares
    /// the same field names, which is what makes the mutation rules testable
    /// without the game.</para>
    /// </summary>
    public sealed class PrincipiaBurnStruct
    {
        /// <summary>Fields on the burn itself.</summary>
        internal const string ThrustField = "thrust_in_kilonewtons";
        internal const string SpecificImpulseField = "specific_impulse_in_seconds_g0";
        internal const string InitialTimeField = "initial_time";
        internal const string InertiallyFixedField = "is_inertially_fixed";
        internal const string IntensityField = "intensity";
        internal const string FrameField = "frame";

        /// <summary>Fields on the intensity, which carries the Δv.</summary>
        internal const string CoordinateSystemField = "coordinate_system_";
        internal const string XyzField = "xyz";

        internal const string XField = "x";
        internal const string YField = "y";
        internal const string ZField = "z";

        /// <summary>The four fields that are the whole of a burn's frame: its kind
        /// and the three body slots, of which each kind reads some and ignores the
        /// rest.</summary>
        internal const string ExtensionField = "extension";
        internal const string CentreStem = "centre";
        internal const string PrimaryStem = "primary";
        internal const string SecondaryStem = "secondary";

        /// <summary>
        /// What moves the craft during the burn, on the builds whose burn carries it.
        /// The producer's enum is 1, 2 and 3 with no zero member, so a burn built from
        /// nothing holds a value outside it until this is written.
        /// </summary>
        internal const string ActuatorField = "actuator";

        /// <summary>The producer's actuator for its instant-impulse preset.</summary>
        internal const byte ActuatorInstantImpulse = 3;

        /// <summary>The producer's actuator for the craft's lit engines.</summary>
        internal const byte ActuatorActiveEngines = 1;

        /// <summary>The producer's "no body" in a slot that holds a city.</summary>
        internal const ulong NoCity = ulong.MaxValue;

        /// <summary>
        /// Fields on the manoeuvre, which is the burn plus everything the plugin
        /// computed from it.
        ///
        /// <para>This is where the planned profile comes from, and it is why the
        /// plan is worth reading from the plugin at all rather than from the
        /// producer's window: the window's burn editor carries a Dv magnitude and
        /// three sliders, while the plugin answers with the mass the vessel will
        /// have at cutoff, the rate it sheds it at, and how long until half the Dv
        /// is spent. An integrated burn's arc depends on all three.</para>
        /// </summary>
        internal const string ManoeuvreBurnField = "burn";
        internal const string ManoeuvreInitialMassField = "initial_mass_in_tonnes";
        internal const string ManoeuvreFinalMassField = "final_mass_in_tonnes";
        internal const string ManoeuvreMassFlowField = "mass_flow";
        internal const string ManoeuvreDurationField = "duration";
        internal const string ManoeuvreFinalTimeField = "final_time";
        internal const string ManoeuvreTimeToHalfDeltaVField = "time_to_half_delta_v";

        /// <summary>
        /// The frame kinds a burn may be sent back with.
        ///
        /// <para>Body-centred non-rotating, body-centred parent-direction and body
        /// surface. Two more are constructible in principle and neither is
        /// permitted: barycentric-rotating is never produced by any of the
        /// producer's own selectors and carries five constructor invariants, one of
        /// which fires when a frame names the same body twice; rotating-pulsating
        /// has no case at all in the producer's frame factory and reaching it is a
        /// fatal log, which is to say the KSP process ends. The only thing standing
        /// between "make this burn use my plotting frame" and that is a managed cast
        /// operator that quietly answers null for the pulsating kind, and a cast
        /// operator is invisible from where we stand.</para>
        /// </summary>
        public static readonly int[] EditableFrameExtensions = { 6000, 6002, 6003 };

        /// <summary>The producer's own "no body", which the burns it hands back carry
        /// in every slot the frame's kind does not read.</summary>
        public const int NoBody = -1;

        /// <summary>
        /// True when the frame's kind is defined by one body it centres on, false
        /// when it is defined by a pair.
        ///
        /// <para>This is the producer's own split, from the switch that turns a
        /// descriptor into a frame: the non-rotating and surface kinds read the
        /// centre slot and nothing else, the direction kind reads the primary and
        /// secondary and never looks at the centre. A slot the kind does not read
        /// is not merely ignored, it is unvalidated, so filling the wrong one is a
        /// frame silently centred somewhere nobody asked for.</para>
        /// </summary>
        public static bool FrameCentresOnOneBody(int extension) =>
            extension == 6000 || extension == 6003;

        /// <summary>The Cartesian coordinate system, the one whose three Δv
        /// components are what the player enters. Under the other three members of
        /// the producer's enum the player enters a magnitude and two angles; the
        /// plugin still hands back the Cartesian components in <c>xyz</c>, but a
        /// component edit against one of those would write a triple the plugin
        /// does not read.</summary>
        public const int CartesianTnb = 1;

        private readonly Dictionary<string, FieldInfo?> _fields = new Dictionary<string, FieldInfo?>();

        /// <summary>True when <paramref name="extension"/> is a frame kind a burn
        /// may carry back to the plugin.</summary>
        public static bool IsEditableFrame(int extension) =>
            Array.IndexOf(EditableFrameExtensions, extension) >= 0;

        /// <summary>
        /// The named field's value, or null when the object does not carry that
        /// field.
        ///
        /// <para>Null is not "the value was null": it is "this is not the shape
        /// that was analysed", and every caller here turns it into a refusal rather
        /// than into a default.</para>
        /// </summary>
        public object? Get(object target, string name)
        {
            var field = Field(target.GetType(), name);
            if (field == null)
            {
                return null;
            }
            try
            {
                return field.GetValue(target);
            }
            catch (Exception)
            {
                return null;
            }
        }

        public double? GetDouble(object target, string name) =>
            ReflectedMembers.AsDouble(Get(target, name));

        public bool? GetBool(object target, string name) => Get(target, name) as bool?;

        /// <summary>The named field as an int, accepting the byte and long forms
        /// the producer's structs use for enums and step counts.</summary>
        public int? GetInt(object target, string name) =>
            Get(target, name) switch
            {
                int i => i,
                byte b => b,
                long l => (int)l,
                short s => s,
                _ => null,
            };

        /// <summary>
        /// Assigns a field, and answers false when there is no such field.
        ///
        /// <para>A property of the same name is refused rather than assigned: a
        /// setter is producer code, and this whole layer exists because producer
        /// code on this surface can end the process. False here always becomes a
        /// refused write, never a partly-applied one.</para>
        /// </summary>
        public bool Set(object target, string name, object? value)
        {
            var field = Field(target.GetType(), name);
            if (field == null)
            {
                return false;
            }
            try
            {
                field.SetValue(target, value);
                return true;
            }
            catch (Exception)
            {
                return false;
            }
        }

        /// <summary>
        /// Every field this Uplink must find on a burn before it will send one
        /// back, so a shape change is a named refusal rather than a silent
        /// half-write.
        /// </summary>
        public string? MissingBurnField(object burn)
        {
            foreach (var name in new[]
                     {
                         ThrustField, SpecificImpulseField, InitialTimeField,
                         InertiallyFixedField, IntensityField, FrameField,
                     })
            {
                if (Field(burn.GetType(), name) == null)
                {
                    return name;
                }
            }

            var shapeGap = MissingFrameShapeField(burn.GetType());
            if (shapeGap != null)
            {
                return shapeGap;
            }

            var intensity = Get(burn, IntensityField);
            if (intensity == null)
            {
                return IntensityField;
            }
            foreach (var name in new[] { CoordinateSystemField, XyzField })
            {
                if (Field(intensity.GetType(), name) == null)
                {
                    return name;
                }
            }

            var xyz = Get(intensity, XyzField);
            if (xyz == null)
            {
                return XyzField;
            }
            foreach (var name in new[] { XField, YField, ZField })
            {
                if (Field(xyz.GetType(), name) == null)
                {
                    return name;
                }
            }

            return null;
        }

        /// <summary>
        /// The burn's Δv triple, or null when the intensity, the xyz, or any one of
        /// the three components could not be read.
        ///
        /// <para><b>The component case is the reachable one and it is not a shape
        /// change.</b> <see cref="MissingBurnField"/> already refuses a burn whose
        /// xyz has lost a member, so a moved field is caught above this. What is
        /// left is a component the producer genuinely holds and this Uplink cannot
        /// express: <see cref="ReflectedMembers.AsDouble"/> answers null for NaN and
        /// for either infinity, which is the state Principia calls a singular
        /// manoeuvre and reports rather than aborting on.</para>
        ///
        /// <para><b>All three go, not the one.</b> A Δv of (120, 0, -30) standing in
        /// for one whose middle component is not a number is a burn nobody planned,
        /// and handing back two thirds of a vector while still calling it the vector
        /// makes the same claim in a quieter voice. The published magnitude already
        /// required all three, so this is the rule the rest of the read path was
        /// written to.</para>
        /// </summary>
        public PrincipiaVector? DeltaV(object burn)
        {
            var intensity = Get(burn, IntensityField);
            if (intensity == null)
            {
                return null;
            }
            var xyz = Get(intensity, XyzField);
            if (xyz == null)
            {
                return null;
            }
            var x = GetDouble(xyz, XField);
            var y = GetDouble(xyz, YField);
            var z = GetDouble(xyz, ZField);
            if (x == null || y == null || z == null)
            {
                return null;
            }
            return new PrincipiaVector(x.Value, y.Value, z.Value);
        }

        /// <summary>The intensity's coordinate system, as the producer's own enum
        /// ordinal.</summary>
        public int? CoordinateSystem(object burn)
        {
            var intensity = Get(burn, IntensityField);
            return intensity == null ? null : GetInt(intensity, CoordinateSystemField);
        }

        /// <summary>
        /// The named member, building one from the field's own declared type when
        /// the object carries a null there.
        ///
        /// <para><b>Why a burn can carry a null at all.</b> Most of what a burn
        /// holds is a value type, which a fresh one has zeroed. Its frame is not: it
        /// is a class, and a burn built rather than read out of the plugin has
        /// nothing in that slot. Reading that null as "this build has no such field"
        /// is the mistake this exists to stop, and it is one only a burn built from
        /// nothing can make, which is why it went unseen until one was.</para>
        ///
        /// <para>The type comes from the field's own metadata, so what gets built is
        /// this build's shape by the same argument that lets a burn be built at all.
        /// Null still means "no such field", and a type that cannot be constructed
        /// is null too rather than an exception through a reflection call.</para>
        /// </summary>
        public object? GetOrCreate(object target, string name)
        {
            var field = Field(target.GetType(), name);
            if (field == null)
            {
                return null;
            }
            var existing = field.GetValue(target);
            if (existing != null)
            {
                return existing;
            }
            try
            {
                return Activator.CreateInstance(field.FieldType);
            }
            catch (Exception)
            {
                return null;
            }
        }

        /// <summary>The burn's frame kind, as the producer's own extension
        /// number.</summary>
        public int? FrameExtension(object burn) => FrameSlot(burn, ExtensionField);

        private int? FrameSlot(object burn, string name)
        {
            var frame = Get(burn, FrameField);
            return frame == null ? null : GetInt(frame, name);
        }

        /// <summary>
        /// The raw key in one of the frame's body slots as text, whichever form this
        /// build holds, or null when the slot cannot be read. For comparing two burns
        /// of one build.
        /// </summary>
        public string? FrameBodyKey(object burn, string stem)
        {
            var frame = Get(burn, FrameField);
            if (frame == null)
            {
                return null;
            }
            return PrincipiaBodyKeys.Read(name => Get(frame, name), stem) switch
            {
                int index => index.ToString(System.Globalization.CultureInfo.InvariantCulture),
                ulong city => city.ToString(System.Globalization.CultureInfo.InvariantCulture),
                _ => null,
            };
        }

        /// <summary>
        /// Writes one body slot of a frame from the game's body index, in the form
        /// this build holds. False when the build holds cities and the index has none,
        /// because the producer's lookup of an unknown city ends the process.
        /// </summary>
        public bool SetFrameBody(object frame, string stem, int index, Func<int, ulong?>? cityOf)
        {
            var cityField = PrincipiaBodyKeys.CityField(stem);
            if (Field(frame.GetType(), cityField) == null)
            {
                return Set(frame, PrincipiaBodyKeys.IndexField(stem), index);
            }
            if (index == NoBody)
            {
                return Set(frame, cityField, NoCity);
            }
            var city = cityOf?.Invoke(index);
            return city != null && Set(frame, cityField, city.Value);
        }

        /// <summary>The burn's actuator as the producer's ordinal, or null on a build
        /// whose burn has none.</summary>
        public int? Actuator(object burn)
        {
            var value = Get(burn, ActuatorField);
            return value == null ? null : Convert.ToInt32(value);
        }

        /// <summary>
        /// Writes the actuator on a build whose burn carries one, and does nothing on
        /// a build whose burn does not. False only when the field is there and refused
        /// the value.
        /// </summary>
        public bool SetActuator(object burn, byte actuator)
        {
            var field = Field(burn.GetType(), ActuatorField);
            if (field == null)
            {
                return true;
            }
            object value = field.FieldType.IsEnum
                ? Enum.ToObject(field.FieldType, actuator)
                : actuator;
            return Set(burn, ActuatorField, value);
        }

        /// <summary>
        /// The field that stops this burn type being one of the two analysed shapes,
        /// or null when it is one: body slots by index with no actuator, or body slots
        /// by city with one.
        /// </summary>
        private string? MissingFrameShapeField(Type burnType)
        {
            var frameType = Field(burnType, FrameField)!.FieldType;
            var stems = new[] { CentreStem, PrimaryStem, SecondaryStem };
            var holdsCities = Field(frameType, PrincipiaBodyKeys.CityField(CentreStem)) != null;
            foreach (var stem in stems)
            {
                var name = holdsCities
                    ? PrincipiaBodyKeys.CityField(stem)
                    : PrincipiaBodyKeys.IndexField(stem);
                if (Field(frameType, name) == null)
                {
                    return name;
                }
            }
            var hasActuator = Field(burnType, ActuatorField) != null;
            if (holdsCities && !hasActuator)
            {
                return ActuatorField;
            }
            return !holdsCities && hasActuator ? PrincipiaBodyKeys.CityField(CentreStem) : null;
        }

        /// <summary>
        /// Writes a new Δv triple onto a burn read back from the plugin.
        ///
        /// <para>The intensity is a value type on the burn, so it is read out,
        /// changed on the boxed copy, and written back whole. Changing the box and
        /// forgetting the write-back is the bug this method exists to not have: it
        /// leaves the burn holding its original Δv while every local variable says
        /// otherwise, and the write then lands successfully with the wrong
        /// numbers.</para>
        /// </summary>
        /// <summary>
        /// Names what a burn's three components mean, through the same
        /// box-and-write-back the Δv takes.
        ///
        /// <para>Separate from <see cref="SetDeltaV"/> because a copied burn must
        /// keep the producer's own: an operator editing a burn expressed in one of
        /// the three spherical systems is editing a magnitude and two angles, and
        /// silently restamping it as Cartesian would reinterpret numbers nobody
        /// touched. Only a burn built from nothing has no answer to inherit.</para>
        /// </summary>
        public bool SetCoordinateSystem(object burn, int system)
        {
            var intensity = Get(burn, IntensityField);
            if (intensity == null)
            {
                return false;
            }
            return Set(intensity, CoordinateSystemField, (byte)system)
                && Set(burn, IntensityField, intensity);
        }

        public bool SetDeltaV(object burn, double tangent, double normal, double binormal)
        {
            var intensity = Get(burn, IntensityField);
            if (intensity == null)
            {
                return false;
            }
            var xyz = Get(intensity, XyzField);
            if (xyz == null)
            {
                return false;
            }
            if (!Set(xyz, XField, tangent) || !Set(xyz, YField, normal) || !Set(xyz, ZField, binormal))
            {
                return false;
            }
            return Set(intensity, XyzField, xyz) && Set(burn, IntensityField, intensity);
        }

        private FieldInfo? Field(Type type, string name)
        {
            var key = type.FullName + "." + name;
            // One of these is shared by every reader of a kind, and they are not all on one thread.
            lock (_fields)
            {
                if (_fields.TryGetValue(key, out var cached))
                {
                    return cached;
                }
                FieldInfo? found = null;
                for (var t = type; t != null && found == null; t = t.BaseType)
                {
                    found = t.GetField(
                        name,
                        BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic);
                }
                _fields[key] = found;
                return found;
            }
        }
    }
}
