// GonogoKosUplink: GPLv3. See GonogoKosUplink.csproj's header comment for the
// licence/linkage rationale.

using System;
using System.Runtime.CompilerServices;
using kOS.Safe;

namespace Gonogo.KosUplink
{
    /// <summary>
    /// Hears the errors kOS logs on a CPU, by putting a forwarding logger in
    /// front of the CPU's own. Every call still reaches kOS's logger, in order,
    /// whatever the listener does. Uses kOS.Safe only, so it runs in the headless
    /// tests.
    /// </summary>
    public sealed class KosLoggerWatch
    {
        private Func<object, Action<object?[]>, object>? _factory;

        /*
         * Once for each set of shared objects, which kOS replaces along with
         * their logger. Judging by what the logger is now would not do: another
         * listener may have wrapped this one's, and each would then wrap the
         * other's again on every pass.
         */
        private readonly ConditionalWeakTable<object, object> _watched = new ConditionalWeakTable<object, object>();

        /// <summary>Whether <paramref name="sharedObjects"/> is already heard. Cheap enough to ask every frame, before building a listener.</summary>
        public bool Watches(object sharedObjects) => _watched.TryGetValue(sharedObjects, out _);

        /// <summary>
        /// Starts hearing the errors logged on <paramref name="sharedObjects"/>, a
        /// kOS <c>SafeSharedObjects</c>; does nothing for one already heard or
        /// with no logger yet. <paramref name="heard"/> runs before kOS's own
        /// logger does, while the CPU still points at the line that failed.
        /// </summary>
        public void Watch(object sharedObjects, Action<Exception> heard)
        {
            var shared = (SafeSharedObjects)sharedObjects;
            if (shared.Logger == null || Watches(sharedObjects))
            {
                return;
            }
            _factory ??= KosForwardingProxy.Factory(
                typeof(ILogger),
                typeof(ILogger).GetMethod(nameof(ILogger.Log), new[] { typeof(Exception) })!,
                out _);
            shared.Logger = (ILogger)_factory(shared.Logger, args =>
            {
                try
                {
                    if (args.Length == 1 && args[0] is Exception error)
                    {
                        heard(error);
                    }
                }
                catch (Exception)
                {
                    // A listener must never take kOS's own error reporting down with it.
                }
            });
            _watched.Add(sharedObjects, sharedObjects);
        }
    }
}
