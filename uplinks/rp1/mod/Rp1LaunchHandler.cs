// RP-1's own launch, performed for ksp.launch by reflection. No compile-time
// reference to RP0.dll, same arm's-length pattern as Rp1ScReflection.
//
// PROVENANCE. Every RP-1 member below was read out of an ilspycmd disassembly of
// RP-1 v4.9.0.0's RP0.dll; KSP's own members out of the installed
// Assembly-CSharp. Shape only, never value.
//
// WHAT RP-1'S BUILD LIST DOES, and so what this does. KCT_GUI's launch buttons
// (ProcessRocketLaunch, ProcessPlaneLaunch, the clear-launch and crew windows)
// all end in the same three moves:
//
//   SpaceCenterManagement.Instance.LaunchedVessel = vp
//   SpaceCenterManagement.Instance.LaunchedCrew   the seats, one
//       PartCrewAssignment(pseudoPart.Uid, [CrewMemberAssignment(pcm)]) per
//       crewed part, cleared when the launch is unmanned
//   vp.Launch(fillFuel: false)
//
// VesselProject.Launch is where RP-1 4.9 writes its launch backup
// (BackupSaves.Create(Kind.Launch, shipName)), switches to the vehicle's own
// launch complex and pad, restamps RealFuels' tank timestamps, writes the
// vehicle to Ships/temp.craft, clears debris off the site and, one frame later,
// calls FlightDriver.StartWithNewLaunch with an EMPTY crew manifest.
//
// The crew are seated after the flight loads, by SpaceCenterManagement
// .ProcessNewFlight -> AssignCrewToCurrentVessel, which matches each
// LaunchedCrew entry to the part whose craftID is its PartID. The same handler
// takes the vehicle out of the warehouse and its rollout off the pad, and it does
// that only for LaunchedVessel: a vehicle launched any other way stays in the
// warehouse to be launched again, its pad stays occupied, and RP-1 seats nobody.
//
// WHAT IS LEFT TO RP-1'S WINDOW. Its crew window also clears each kerbal's
// inventory and adds a jetpack or chute by the toggles it shows; the assignments
// here carry neither, so a launch from here flies with each kerbal's inventory
// as the save holds it. Its fill-tanks toggle is passed as false, its default.
using System;
using System.Collections;
using System.Collections.Generic;
using Sitrep.Contract;

namespace GonogoRp1Uplink
{
    /// <summary>
    /// Performs <c>ksp.launch</c> through RP-1's own <c>VesselProject.Launch</c>
    /// for the finished vehicle the launch names, so RP-1 writes its backup,
    /// picks the complex and pad, updates the tanks, clears debris and retires
    /// the vehicle from its warehouse exactly as its own Launch button does.
    ///
    /// <para>Declines a save RP-1 does not manage, which then launches as stock
    /// does. Every other launch it performs or refuses: with RP-1 managing the
    /// save, the craft file is a design and never the vehicle that flies.</para>
    ///
    /// <para><see cref="Rp1LaunchGate"/> has already decided the vehicle is built,
    /// within its complex's limits and rolled out before this is asked.</para>
    /// </summary>
    internal sealed class Rp1LaunchHandler : ILaunchHandler, ILaunchCostQuote
    {
        private const string ScmTypeName = "RP0.SpaceCenterManagement";
        private const string CrewMemberAssignmentTypeName = "RP0.CrewMemberAssignment";
        private const string PartCrewAssignmentTypeName = "RP0.PartCrewAssignment";
        private const string ProtoCrewMemberTypeName = "ProtoCrewMember";
        private const string HighLogicTypeName = "HighLogic";
        private const string PartLoaderTypeName = "PartLoader";

        public string ProviderId => "rp1";

        public CommandResult? TryLaunch(LaunchRequest request)
        {
            var scmType = Rp1Types.Find(ScmTypeName);
            if (scmType == null)
            {
                return null;
            }
            var scm = Rp1Types.StaticValue(scmType, "Instance");
            if (scm == null)
            {
                return CommandResult.Fail(CommandErrorCode.Unreadable, "RP-1's space centre is not loaded");
            }
            var managed = Rp1Types.ReadBool(scm, "enabledForSave");
            if (managed == false)
            {
                return null;
            }
            if (managed == null)
            {
                return CommandResult.Fail(CommandErrorCode.Unreadable, "could not read whether RP-1 manages this save");
            }

            var project = Rp1LaunchGate.FinishedProject(scm, request.ShipName, request.Facility);
            if (project == null)
            {
                return CommandResult.Fail(
                    Rp1ErrorCodes.NotReady, $"no finished vehicle called \"{request.ShipName}\" is in a launch complex's storage");
            }

            var launch = Rp1Types.InstanceMethod(project, "Launch", 1);
            var launchedCrew = Rp1Types.Member(scm, "LaunchedCrew") as IList;
            if (launch == null || launchedCrew == null)
            {
                return CommandResult.Fail(CommandErrorCode.ModeUnavailable, "this RP-1 cannot be asked to launch a vehicle");
            }

            var seats = new List<object>();
            if (request.Crew.Count > 0)
            {
                var refusal = SeatCrew(project, request.Crew, seats);
                if (refusal != null)
                {
                    return refusal;
                }
            }

            if (!Rp1Types.WriteMember(scm, "LaunchedVessel", project))
            {
                return CommandResult.Fail(CommandErrorCode.ModeUnavailable, "RP-1 would not take the vehicle to launch");
            }
            launchedCrew.Clear();
            foreach (var seat in seats)
            {
                launchedCrew.Add(seat);
            }

            try
            {
                launch.Invoke(project, new object[] { false });
            }
            catch (Exception ex)
            {
                return CommandResult.Fail(CommandErrorCode.ModeUnavailable, "RP-1 could not launch: " + Rp1Types.ExceptionReason(ex));
            }
            return CommandResult.Ok();
        }

        /// <summary>
        /// Nothing, for a finished vehicle RP-1 holds in a launch complex's
        /// warehouse: RP-1 charged for it while it was integrated and charges
        /// nothing to launch it. Null for every other craft, so its file's cost
        /// stands, and for a save RP-1 does not manage.
        /// </summary>
        public double? LaunchCost(string shipName, string facility)
        {
            var scmType = Rp1Types.Find(ScmTypeName);
            var scm = scmType == null ? null : Rp1Types.StaticValue(scmType, "Instance");
            if (scm == null || Rp1Types.ReadBool(scm, "enabledForSave") != true)
            {
                return null;
            }
            try
            {
                return Rp1LaunchGate.FinishedProject(scm, shipName, facility) == null ? (double?)null : 0.0;
            }
            catch (Exception)
            {
                return null;
            }
        }

        /// <summary>
        /// Seats <paramref name="names"/> in order into the vehicle's crewed
        /// parts, in the order its ship node lists them, as RP-1's
        /// <c>PartCrewAssignment</c>s. Refuses the whole launch for any kerbal it
        /// cannot seat, rather than flying without them.
        /// </summary>
        private static CommandResult? SeatCrew(object project, IReadOnlyList<string> names, List<object> seats)
        {
            var assignmentType = Rp1Types.Find(CrewMemberAssignmentTypeName);
            var partType = Rp1Types.Find(PartCrewAssignmentTypeName);
            var pseudoParts = Rp1Types.InstanceMethod(project, "GetPseudoParts", 0);
            var partLoader = Rp1Types.Find(PartLoaderTypeName);
            var partInfo = partLoader == null ? null : Rp1Types.StaticMethod(partLoader, "getPartInfoByName", 1);
            var roster = Roster();
            var kerbalOf = roster == null ? null : Rp1Types.InstanceMethodOn(roster, "get_Item", "System.String", 1);
            var assignmentCtor = assignmentType == null ? null : Rp1Types.ConstructorOn(assignmentType, ProtoCrewMemberTypeName, 1);
            var partCtor = partType == null ? null : Rp1Types.ConstructorOn(partType, "System.UInt32", 2);
            if (assignmentType == null || pseudoParts == null || partInfo == null || kerbalOf == null
                || assignmentCtor == null || partCtor == null)
            {
                return CommandResult.Fail(CommandErrorCode.ModeUnavailable, "this RP-1 cannot be handed a crew");
            }

            var queue = new Queue<string>(names);
            var unseatable = new List<string>();
            var seatCount = 0;
            foreach (var pseudoPart in Rp1Types.Enumerate(pseudoParts.Invoke(project, Array.Empty<object>())))
            {
                var info = partInfo.Invoke(null, new object?[] { Rp1Types.ReadString(pseudoPart, "Name") });
                var capacity = (int)(Rp1Types.ReadDouble(Rp1Types.Member(info, "partPrefab"), "CrewCapacity") ?? 0);
                if (capacity <= 0)
                {
                    continue;
                }
                seatCount += capacity;

                var crew = (IList)Activator.CreateInstance(typeof(List<>).MakeGenericType(assignmentType))!;
                while (crew.Count < capacity && queue.Count > 0)
                {
                    var name = queue.Dequeue();
                    var kerbal = kerbalOf.Invoke(roster, new object[] { name });
                    var why = WhyUnseatable(kerbal);
                    if (why != null)
                    {
                        unseatable.Add(name + " (" + why + ")");
                        continue;
                    }
                    crew.Add(assignmentCtor.Invoke(new[] { kerbal }));
                }
                if (crew.Count > 0)
                {
                    seats.Add(partCtor.Invoke(new[] { Rp1Types.Member(pseudoPart, "Uid"), crew }));
                }
            }

            if (unseatable.Count > 0)
            {
                return CommandResult.Fail(
                    CommandErrorCode.NotClearToProceed, string.Join(", ", unseatable) + " could not be seated");
            }
            if (queue.Count > 0)
            {
                return CommandResult.Fail(
                    CommandErrorCode.Range, $"the vehicle seats {seatCount} and the crew list names {names.Count}");
            }
            return null;
        }

        /// <summary>
        /// Why a kerbal cannot fly, in the words a refusal quotes, or null when
        /// they can: RP-1's crew window refuses a kerbal in training, and KSP's
        /// own seats only an available one.
        /// </summary>
        private static string? WhyUnseatable(object? kerbal)
        {
            if (kerbal == null)
            {
                return "not on the roster";
            }
            if (Rp1Types.ReadBool(kerbal, "inactive") == true)
            {
                return "in training";
            }
            var status = Rp1Types.ReadEnumName(kerbal, "rosterStatus");
            return status == "Available" ? null : status ?? "status unreadable";
        }

        private static object? Roster()
        {
            var highLogic = Rp1Types.Find(HighLogicTypeName);
            var game = highLogic == null ? null : Rp1Types.StaticValue(highLogic, "CurrentGame");
            return Rp1Types.Member(game, "CrewRoster");
        }
    }
}
