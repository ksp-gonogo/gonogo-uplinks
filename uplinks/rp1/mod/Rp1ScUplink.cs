using System;
using System.Collections.Generic;
using Sitrep.Contract;

namespace GonogoRp1Uplink
{
    /// <summary>
    /// GonogoRp1Uplink: RP-1's space centre on the wire. The build queue, the
    /// launch complexes and their pads, the rollout and reconditioning
    /// operations, the construction queue, the research queue, the payroll,
    /// Confidence, the Programs the career's funding is committed against, the
    /// crew schedule (retirement dates, training courses and the training an
    /// operator is about to lose), and RP-1's own budget.
    ///
    /// <para><b>It absorbed the standalone GonogoAvionicsUplink</b> (deleted
    /// 2026-09-10), which read the same assembly by the same reflection and was
    /// locked against RP-1 v4.5.0.0 while this one is locked against v4.6.0.0:
    /// one mod, two Uplinks, two versions. Its channel is
    /// <see cref="AvionicsTopic"/>. The argument for keeping the two apart was
    /// fault isolation, and it is weaker than it reads: a capture that throws is
    /// now retried rather than permanently disabled (see
    /// <c>ChannelEngine.RetrySampledSourceAfterCaptureThrow</c>), so the way a
    /// build-queue fault could still take the avionics verdict dark is a throw in
    /// a handle, which on this Uplink is pure dictionary building on
    /// already-captured data.</para>
    ///
    /// <para>Every channel but two is <see cref="ChannelDeclaration.HeldAtHome"/>.
    /// That is state at a space centre, held at the home command, so each vantage
    /// learns a change after its own delay to home: the same disposition the stock
    /// <c>spaceCenter.*</c> and <c>career.*</c> channels take.
    /// <see cref="AvailableTopic"/> is <see cref="DelayRole.TrueNow"/>, a fact about
    /// the install rather than a record anywhere. <see cref="AvionicsTopic"/> is an
    /// ordinary <see cref="DelayRole.Delayed"/> channel on the craft's own node,
    /// because its subject is a craft rather than a building.</para>
    ///
    /// <para>The capture/handle split is load-bearing rather than ceremony. The
    /// reflection walk reads a live object graph, which is only legal on the main
    /// thread; <see cref="HandleOnCourier"/> receives plain data and publishes,
    /// touching no game API at all.</para>
    /// </summary>
    [SitrepUplink("rp1")]
    public sealed class Rp1ScUplink : ISitrepUplink, IUplinkSettingsDeclarer, IModSettingsSource
    {
        public const string AvailableTopic = "rp1.available";
        public const string CentresTopic = "rp1.centres";
        public const string ComplexesTopic = "rp1.complexes";
        public const string BuildQueueTopic = "rp1.buildQueue";
        public const string WarehouseTopic = "rp1.warehouse";
        public const string BuildableTopic = "rp1.buildable";
        public const string PadsTopic = "rp1.pads";
        public const string OperationsTopic = "rp1.operations";
        public const string ConstructionsTopic = "rp1.constructions";
        public const string ResearchTopic = "rp1.research";

        /// <summary>
        /// The buildings themselves: tier, ceiling and next-tier price, read
        /// through RP-1 so they answer outside the space centre, where core's
        /// <c>career.status.facilities</c> cannot.
        /// </summary>
        public const string FacilitiesTopic = "rp1.facilities";
        public const string PersonnelTopic = "rp1.personnel";
        public const string RushTermsTopic = "rp1.rushTerms";

        /// <summary>What building a complex costs, for a form pricing one that does not exist yet.</summary>
        public const string LcPricingTopic = "rp1.lcPricing";
        public const string ConfidenceTopic = "rp1.confidence";
        public const string FundTargetTopic = "rp1.fundTarget";

        /// <summary>The next project RP-1 will finish, as an instant an alarm can follow.</summary>
        public const string NextCompletionTopic = "rp1.nextCompletion";
        public const string ProgramsTopic = "rp1.programs";
        public const string ProgramSlotsTopic = "rp1.programSlots";
        public const string ProgramFundingCurvesTopic = "rp1.programFundingCurves";
        public const string CrewTopic = "rp1.crew";
        public const string CrewProgramTopic = "rp1.crewProgram";
        public const string TrainingTopic = "rp1.training";
        public const string TrainingCatalogueTopic = "rp1.trainingCatalogue";
        public const string ToolingTopic = "rp1.tooling";
        public const string BuildCostTopic = "rp1.buildCost";
        public const string CareerEventsTopic = "rp1.careerEvents";

        /// <summary>
        /// RP-1's own budget: its net at a day, a month and a year, every row of
        /// its Budget tab at each, the subsidy and decay reputation implies, the
        /// Unlock Credit balance and a five-year net forecast.
        /// </summary>
        public const string BudgetTopic = "rp1.budget";

        /// <summary>
        /// The dynamic namespace of RP-1's forecast for a figure: under it,
        /// <c>rp1.fundsReachedAt.&lt;whole funds&gt;</c> carries the UT RP-1
        /// forecasts the balance reaching that figure, <c>null</c> when its
        /// forecast does not reach it. A client subscribes to the figure it wants.
        /// </summary>
        public const string FundsReachedAtPrefix = "rp1.fundsReachedAt.";

        /// <summary>
        /// The lines under the budget's rows: each building and complex's upkeep,
        /// each crew member's and training course's cost, and each Program's
        /// funding, at the same three horizons.
        /// </summary>
        public const string BudgetBreakdownTopic = "rp1.budgetBreakdown";

        /// <summary>
        /// Each construction's draw per day and finish date at every work rate,
        /// and each facility's next tier at the full rate.
        /// </summary>
        public const string ConstructionRatesTopic = "rp1.constructionRates";

        /// <summary>
        /// What the research queue pays its researchers, earns in Unlock Credit
        /// and finishes at every work rate.
        /// </summary>
        public const string ResearchRatesTopic = "rp1.researchRates";

        /// <summary>
        /// Every leader on the career's roster: whether RP-1 would appoint it now,
        /// and what dismissing a serving one would take in reputation and income.
        /// </summary>
        public const string LeadersTopic = "rp1.leaders";

        /// <summary>
        /// RP-1's monthly ledger: what each month took in and paid out by RP-1's own
        /// categories, and the funds, science and standing it closed on.
        /// </summary>
        public const string CareerLedgerTopic = "rp1.careerLedger";

        /// <summary>
        /// Whether RP-1 will let the reported vessel be steered. The one channel
        /// here whose subject is a craft in flight rather than the space centre,
        /// and the one that is <see cref="DelayRole.Delayed"/>.
        /// </summary>
        public const string AvionicsTopic = "rp1.avionics";

        /// <summary>
        /// The avionics of the craft in the vehicle editor: each unit's controlled
        /// mass, draw and range. <see cref="DelayRole.TrueNow"/>: the editor is the
        /// operator's own screen at the space centre, and nothing reaches it by
        /// signal.
        /// </summary>
        public const string EditorAvionicsTopic = "rp1.editorAvionics";

        /// <summary>
        /// Whether the flight on screen is an RP-1 simulation, and where it
        /// started. <see cref="DelayRole.TrueNow"/>: a rehearsal is a fact about
        /// the game session rather than a reading a signal carries.
        /// </summary>
        public const string SimulationTopic = "rp1.simulation";

        /// <summary>
        /// The setting that keeps signal delay on through a simulation, for an
        /// operator rehearsing the delayed procedure itself.
        /// </summary>
        public const string DelayInSimulationSetting = "delayInSimulation";

        /// <summary>
        /// Core's career channel, held at home, which carries the strategy roster
        /// and the contract offers. The Subject of the command whose effect lands
        /// there rather than on a channel of this Uplink's: the payload change
        /// that withdraws pending contract offers. A literal because this Uplink cannot reference the core
        /// provider that declares it.
        /// </summary>
        private const string CareerStatusSubject = "career.status";

        /// <summary>
        /// Rows published per second across every rp1.* channel. One capture per
        /// tick emits one row per centre, complex, queued vehicle, pad, operation,
        /// construction, research node and Program, so this counts the thing that actually
        /// grows: a mature RP-1 career with several centres, a full tech queue and
        /// the whole thirty-seven Program catalogue is a few hundred rows a tick, and
        /// a runaway means the subscription gate stopped gating rather than that
        /// the career got big.
        /// </summary>
        private static readonly PerfBudget Rp1RowBudget = new PerfBudget(
            "Rp1ScUplink rows published", threshold: 5000, windowSec: 1.0, unit: "rows");

        private readonly Rp1ScReflection _rp1 = new Rp1ScReflection();
        private readonly Rp1FacilitiesReflection _facilityTiers = new Rp1FacilitiesReflection();

        /// <summary>
        /// RP-1's Programs, on their own reader and their own sampled source.
        /// Separate from the space-centre walk because the two answer unrelated
        /// questions at unrelated rates and share no object: the space centre is
        /// read per launch complex every tick, the Program catalogue is a
        /// thirty-seven row list that changes when an operator visits the
        /// Administration building. Kept apart, a dashboard watching only the
        /// build queue never pays for the Program walk, which is what the
        /// subscription gate is for.
        /// </summary>
        private readonly Rp1ProgramsReflection _programs = new Rp1ProgramsReflection();
        private readonly Rp1LeadersReflection _leaders = new Rp1LeadersReflection();

        /// <summary>
        /// RP-1's crew bookkeeping, on its own reader for the same reason Programs
        /// are: it answers an unrelated question off an unrelated object, at the
        /// cadence an operator visits the Astronaut Complex rather than the cadence
        /// a launch complex is watched.
        ///
        /// <para>It is also the reader behind the crew-standing backend below, and
        /// that half is not sampled at all: it is asked one name at a time by
        /// core's own space-centre capture. That is deliberate, and the whole
        /// reason the reader is shared rather than duplicated: the retiree set both
        /// halves consult must be the same set.</para>
        /// </summary>
        private readonly Rp1CrewReflection _crew = new Rp1CrewReflection();

        /// <summary>
        /// The trainings RP-1 could be asked to run, on its own reader again. It
        /// comes off the same handler as the courses and is still separate,
        /// because the two lists have nothing in common but their owner: the
        /// courses are the handful somebody started and move every tick, the
        /// templates are one row per crewed part in the install and move when tech
        /// completes. On the crew walk's cadence the second list would cost the
        /// first list's tick rate for an answer that is the same all afternoon.
        /// </summary>
        private readonly Rp1TrainingCatalogueReflection _catalogue = new Rp1TrainingCatalogueReflection();

        /// <summary>
        /// What tooling the vehicle on the editor's table needs, on its own reader
        /// because it reads a different scene from everything else here. Every other
        /// channel on this Uplink is space-centre state; this one is the ship being
        /// designed, and it answers nothing at all from anywhere else.
        /// </summary>
        private readonly Rp1ToolingReflection _tooling = new Rp1ToolingReflection();

        /// <summary>
        /// The career's own record of what has happened. Its own reader because it
        /// is the one channel here that is neither the space centre nor the editor
        /// ship: it is history, and it is read at the cadence somebody opens a log
        /// rather than at the cadence anything changes.
        /// </summary>
        private readonly Rp1CareerCostReflection _careerLog = new Rp1CareerCostReflection();

        /// <summary>
        /// RP-1's control locker, on its own reader because it is the only thing
        /// here that reads a vessel. Everything else on this Uplink is space-centre
        /// or editor state; this asks whether the craft an operator is flying can
        /// be steered, and it shares no object with any of them.
        /// </summary>
        private readonly Rp1AvionicsReflection _avionics = new Rp1AvionicsReflection();
        private readonly Rp1EditorAvionicsReflection _editorAvionics = new Rp1EditorAvionicsReflection();

        /// <summary>
        /// RP-1's budget, on its own reader because it is the one read here that
        /// runs hundreds of currency queries, and it throttles itself to RP-1's
        /// upkeep cadence rather than the tick.
        /// </summary>
        private readonly Rp1BudgetReflection _budget = new Rp1BudgetReflection();

        /// <summary>The lines under the budget, on its own reader for the same reason, and on the same cadence.</summary>
        private readonly Rp1BudgetBreakdownReflection _budgetBreakdown = new Rp1BudgetBreakdownReflection();

        /// <summary>
        /// The construction rate tables, on their own reader because each step is
        /// a currency query, and on the budget's cadence for the same reason.
        /// </summary>
        private readonly Rp1ConstructionRatesReflection _constructionRates = new Rp1ConstructionRatesReflection();

        /// <summary>The research rate table, on its own reader and the budget's cadence for the same reason.</summary>
        private readonly Rp1ResearchRatesReflection _researchRates = new Rp1ResearchRatesReflection();

        /// <summary>RP-1's forecast for each figure a client asks about, on the budget's cadence for the budget's reason.</summary>
        private readonly Rp1FundsReachedAtReflection _fundsReachedAt = new Rp1FundsReachedAtReflection();

        private IDynamicChannelSource? _fundsReachedAtSource;

        /// <summary>
        /// Every concrete topic a client has subscribed to under
        /// <see cref="FundsReachedAtPrefix"/>, written on the Courier thread and
        /// pruned on the main thread once nobody holds it.
        /// </summary>
        private readonly System.Collections.Concurrent.ConcurrentDictionary<string, byte> _fundsReachedAtAsked =
            new System.Collections.Concurrent.ConcurrentDictionary<string, byte>();

        /// <summary>
        /// The career log's monthly ledger, on its own reader because it keeps the
        /// closed months it has already read.
        /// </summary>
        private readonly Rp1CareerLedgerReflection _careerLedger = new Rp1CareerLedgerReflection();

        /// <summary>
        /// RP-1's answer to whether a kerbal off the flight roster is dead, offered
        /// to the exclusive <c>"crewStanding"</c> capability. Its own provider
        /// because its consumer is core's own crew roster rather than any channel
        /// of ours.
        /// </summary>
        private readonly Rp1CrewStandingBackend _crewStanding;

        /// <summary>
        /// What a head costs. Rides the space-centre capture below rather than
        /// taking a sampled source of its own: its only consumer is the personnel
        /// payload the same capture builds, so it can be stashed on the walk's own
        /// return value and cross the seam with everything else.
        /// </summary>
        private readonly Rp1HirePriceQuery _hirePrices = new Rp1HirePriceQuery();

        /// <summary>
        /// Holds signal delay off while RP-1 reports a simulated flight. Null until
        /// <see cref="Register"/> hands it the host.
        /// </summary>
        private Rp1SimulationDelay? _simulationDelay;

        /// <summary>Why the guard against saving inside a simulation could not register, or null when it did.</summary>
        private string? _saveGuardRegistrationError;

        /// <summary>Why the launch handler could not register, or null when it did.</summary>
        private string? _launchHandlerRegistrationError;

        /// <summary>This Uplink's settings block, or null on a host that never declared it.</summary>
        private IUplinkSettings? _settings;

        private IChannelPublisher? _simulationStatus;

        /// <summary>
        /// RP-1's launch rules, contributed to core's own <c>ksp.launch</c>. Its
        /// own reader, not part of the space-centre capture: the capture is
        /// subscription-gated and one tick stale, and a gate has to answer from
        /// the model as it stands at the moment of the dispatch.
        /// </summary>
        private readonly Rp1LaunchGate _launch = new Rp1LaunchGate();

        /// <summary>Set when the launch-gate registration threw, so Health can say so rather than nothing.</summary>
        private string? _launchGateRegistrationError;

        /// <summary>
        /// The two stock career purchases RP-1 re-models as queued projects,
        /// contributed to core's own <c>career.facility.upgrade</c> and
        /// <c>career.tech.unlock</c>. Its own reader, like the launch gate above
        /// and for the same reason.
        /// </summary>
        private readonly Rp1CareerProjectGate _careerProjects = new Rp1CareerProjectGate();

        /// <summary>Set when that contribution threw, so Health can say so rather than nothing.</summary>
        private string? _careerProjectGateRegistrationError;

        /// <summary>
        /// Core's strategy deactivate, refused for a Program in favour of
        /// <c>rp1.program.complete</c>. Its own reader, like the two gates above.
        /// </summary>
        private readonly Rp1ProgramDeactivateGate _programDeactivate = new Rp1ProgramDeactivateGate();
        private readonly Rp1LeaderActivateGate _leaderActivate = new Rp1LeaderActivateGate();

        /// <summary>Set when that contribution threw, so Health can say so rather than nothing.</summary>
        private string? _programDeactivateGateRegistrationError;

        /// <summary>
        /// The write half of RP-1's build queue: the repeat-build command and the
        /// gate that darkens it. Its own reader, like the launch gate beside it
        /// and for the same reason: a command answers from the model as it stands
        /// at the moment of the dispatch, and the space-centre capture is
        /// subscription-gated and one tick stale.
        /// </summary>
        private readonly Rp1BuildCommands _build = new Rp1BuildCommands();

        /// <summary>
        /// The rest of that write half: roll out, roll back, scrap, and a
        /// complex's rush mode. A second reader for the same reason
        /// <see cref="_build"/> is one, and it borrows that one's gate rather
        /// than declaring a second kind, because all five commands turn on the
        /// same single question.
        /// </summary>
        private readonly Rp1VehicleCommands _vehicles = new Rp1VehicleCommands();

        /// <summary>
        /// The staffing write. Its own class rather than a sixth vehicle command,
        /// because it is the one write here that touches no vehicle at all: it
        /// moves engineers between a centre's pool and a launch complex, and a
        /// complex is infrastructure.
        /// </summary>
        private readonly Rp1PersonnelCommands _staffing = new Rp1PersonnelCommands();

        /// <summary>
        /// The launch-complex acts that take effect at once and cost nothing:
        /// rename a complex, demolish one, rename or demolish one of its pads.
        ///
        /// <para>Its own class, and kept apart from the three that build, because
        /// those queue a construction project and need a price RP-1 computes
        /// nowhere reusable. These four write RP-1's own state directly and there
        /// is no figure to get wrong, so the half of the surface with no
        /// arithmetic in it can be trusted on its own terms.</para>
        /// </summary>
        private readonly Rp1ComplexLifecycleCommands _complexLifecycle = new Rp1ComplexLifecycleCommands();

        /// <summary>
        /// The launch-complex acts that go on RP-1's construction queue and carry a
        /// price: build a complex, renovate one, add a pad.
        ///
        /// <para>Apart from <see cref="_complexLifecycle"/> because the price is the
        /// whole difference. Those four write RP-1's own state and take effect at
        /// once; these three hand RP-1 a figure it then draws out of the career's
        /// funds, and the figure is arithmetic this Uplink owns rather than a call it
        /// makes (see <see cref="Rp1LcCostModel"/>).</para>
        /// </summary>
        private readonly Rp1ComplexConstructionCommands _complexConstruction = new Rp1ComplexConstructionCommands();

        /// <summary>
        /// The payload mass RP-1's repeating satellite contracts require. Its own
        /// class because it is the only write here that changes a setting rather
        /// than career state, and the only one whose act invalidates contract
        /// offers as a side effect.
        /// </summary>
        private readonly Rp1ContractCommands _contracts = new Rp1ContractCommands();

        /// <summary>
        /// Committing to a leader or a program without the Administration
        /// Building. Its own class because it reaches nothing the writes above
        /// reach: it touches no vehicle, no complex and no building, only the
        /// strategy roster and the procedure RP-1 splits across two halves.
        /// </summary>
        private readonly Rp1StrategyCommands _strategies = new Rp1StrategyCommands();

        private readonly Rp1TargetCommands _targets = new Rp1TargetCommands();

        /// <summary>
        /// A construction's work rate and its cancel. Its own class because it
        /// acts on a project already under way rather than queueing one, which is
        /// what the facility, complex and pad writes above do.
        /// </summary>
        private readonly Rp1ConstructionCommands _constructionWrites = new Rp1ConstructionCommands();

        /// <summary>
        /// The research queue's work rate. Its own class because it throttles the
        /// whole queue rather than queueing a node, which is what
        /// <see cref="_researchCommands"/> does.
        /// </summary>
        private readonly Rp1ResearchRateCommands _researchRateWrites = new Rp1ResearchRateCommands();

        /// <summary>
        /// Putting a crew through a training and taking them back off it. Its own
        /// class for the reason every write here has one, and because it is the
        /// only one that constructs an RP-1 project and then hands it to RP-1's own
        /// roster: the whole enrolment is a sequence RP-1 performs in a screen, and
        /// getting its order wrong grounds kerbals against a course nothing holds.
        /// </summary>
        private readonly Rp1TrainingCommands _trainingWrites = new Rp1TrainingCommands();

        /// <summary>
        /// Tooling: a purchase and an edit, which is why they share a class and not
        /// a shape. Its own reader again, and the only writes on this Uplink whose
        /// subject is the ship on the editor's table rather than the space centre.
        /// </summary>
        private readonly Rp1ToolingCommands _toolingWrites = new Rp1ToolingCommands();

        /// <summary>
        /// The facility upgrade RP-1 turns into a construction project, which is
        /// the command <see cref="Rp1CareerProjectGate"/> refuses core's
        /// <c>career.facility.upgrade</c> in favour of. Its own reader for the
        /// reason the writes above have one, and its own class because it shares
        /// nothing with them: it touches no vehicle and no launch complex, only
        /// the space centre's own buildings.
        /// </summary>
        private readonly Rp1FacilityUpgradeCommands _facilities = new Rp1FacilityUpgradeCommands();

        /// <summary>
        /// The command <see cref="Rp1CareerProjectGate"/>'s tech refusal defers
        /// to: the RP-1-native way to start researching a node, in this Uplink's
        /// own namespace, the way rp1.build.repeat is its own command rather than
        /// a redefinition of ksp.launch.
        /// </summary>
        private readonly Rp1ResearchCommands _researchCommands = new Rp1ResearchCommands();
        private readonly Rp1ResearchGate _researchGate;
        /// The command that starts a design the space centre has never held, from
        /// one of the save's own craft files. Its own reader for the reason the two
        /// above are, and it holds a lazy route to core's craft catalogue rather
        /// than the catalogue itself: providers register during registration and
        /// the Kernel elects afterwards, so anything resolved in a constructor
        /// would be null for the life of the game.
        /// </summary>
        private readonly Rp1BuildStartCommands _start;

        /// <summary>
        /// The Kernel, kept so the craft catalogue can be resolved at the moment
        /// it is needed. Set in <see cref="Register"/>; null before then, which
        /// makes the catalogue absent and the start command's gate say so.
        /// </summary>
        private Kernel? _kernel;

        /// <summary>
        /// The host, held from <see cref="Register"/> for its clock. See
        /// <see cref="UtOf"/>.
        /// </summary>
        private IUplinkHost? _host;

        /// <summary>Set when the command registration threw, so Health can say so rather than nothing.</summary>
        private string? _buildCommandRegistrationError;

        /// <summary>
        /// The command RP-1's launch rules are contributed to. Spelled out rather
        /// than referenced: <c>FlightOpsCommandProvider</c> lives in
        /// <c>Sitrep.Host</c>, which an Uplink may not reference, and a
        /// third-party author naming somebody else's command is in exactly this
        /// position.
        /// </summary>
        private const string FlightOpsLaunchCommand = "ksp.launch";

        /// <summary>The facility upgrade RP-1 turns into a construction project. Spelled out for the reason above.</summary>
        private const string CareerFacilityUpgradeCommand = "career.facility.upgrade";

        /// <summary>The tech unlock RP-1 turns into a research project. Spelled out for the reason above.</summary>
        private const string CareerTechUnlockCommand = "career.tech.unlock";

        /// <summary>The strategy deactivate that strands an RP-1 Program. Spelled out for the reason above.</summary>
        private const string CareerStrategyDeactivateCommand = "career.strategy.deactivate";
        private const string CareerStrategyActivateCommand = "career.strategy.activate";
        /// <summary>Set when the crew-standing provider registration threw, so Health can say so rather than nothing.</summary>
        private string? _crewStandingRegistrationError;

        /// <summary>
        /// RP-1's arm of the derived-currency capability: keeps confidence (and the
        /// science-points total its price is read off) withheld for as long as the
        /// science credit they were derived from is. Held as a field rather than
        /// built in the factory closure because its failure counters are read back
        /// out on <see cref="Health"/>.
        /// </summary>
        private readonly Rp1DerivedCurrencyWithholder _confidenceWithhold = new Rp1DerivedCurrencyWithholder();

        /// <summary>Why the SCET threshold source could not be registered, or null. Surfaced on this Uplink's health the same way the derived-currency arm's failure is.</summary>
        private string? _scetThresholdRegistrationError;

        /// <summary>Why the home-command claimant could not be registered, or null.</summary>
        private string? _homeCommandRegistrationError;

        private string? _derivedCurrencyRegistrationError;

        private IChannelPublisher? _centres;
        private IChannelPublisher? _complexes;
        private IChannelPublisher? _buildQueue;
        private IChannelPublisher? _warehouse;
        private IChannelPublisher? _buildable;
        private IChannelPublisher? _pads;
        private IChannelPublisher? _operations;
        private IChannelPublisher? _constructions;
        private IChannelPublisher? _research;
        private IChannelPublisher? _facilityTiersPublisher;
        private IChannelPublisher? _personnel;
        private IChannelPublisher? _rushTerms;
        private IChannelPublisher? _lcPricing;
        private IChannelPublisher? _confidence;
        private IChannelPublisher? _nextCompletion;

        private IChannelPublisher? _fundTarget;
        private IChannelPublisher? _programList;
        private IChannelPublisher? _programSlots;
        private IChannelPublisher? _programCurves;
        private IChannelPublisher? _crewList;
        private IChannelPublisher? _crewProgram;

        private IChannelPublisher? _training;
        private IChannelPublisher? _trainingCatalogue;
        private IChannelPublisher? _toolingPublisher;
        private IChannelPublisher? _buildCost;
        private IChannelPublisher? _careerEvents;
        private IChannelPublisher? _avionicsStatus;
        private IChannelPublisher? _editorAvionicsStatus;
        private bool _editorAvionicsLive;
        private IChannelPublisher? _budgetPublisher;
        private IChannelPublisher? _budgetBreakdownPublisher;
        private IChannelPublisher? _constructionRatesPublisher;
        private IChannelPublisher? _researchRatesPublisher;
        private IChannelPublisher? _leadersPublisher;
        private IChannelPublisher? _careerLedgerPublisher;

        /// <summary>
        /// Whether RP-1 is managing this save, asked fresh rather than remembered
        /// from the last capture.
        ///
        /// <para>It used to be a field the capture wrote, and that made the answer
        /// depend on somebody watching an <c>rp1.*</c> topic: the capture is
        /// subscription-gated, so on an unwatched career the field stayed false and
        /// the roster reported the Uplink Degraded, with "RP-1 is loaded but not
        /// enabled for this save", about a save RP-1 was managing throughout. The
        /// roster is polled whether or not anything of ours is subscribed, so it
        /// cannot be answered from gated state.</para>
        ///
        /// <para>Safe from the Courier thread, where <see cref="Health"/> runs: it
        /// is a reflected read of a managed static's bool field and touches no Unity
        /// object. The <c>rp1.available</c> channel source makes the identical read
        /// from that thread already.</para>
        /// </summary>
        private bool EnabledForSave => _rp1.IsEnabledForSave();

        /// <summary>
        /// Assigned from a constructor rather than a field initialiser because
        /// the command list is conditional on RP-1's build model resolving, and a
        /// field initialiser may not read another instance field.
        ///
        /// <para>Conditional because a declared requirement whose evaluator never
        /// registers is a startup failure by design, and the evaluator registers
        /// only when RP-1 is present. A stock install would otherwise declare a
        /// command it cannot gate and take the whole mod down at load.</para>
        /// </summary>
        public UplinkManifest Manifest { get; }

        public Rp1ScUplink()
        {
            _start = new Rp1BuildStartCommands(Catalogue);
            _researchGate = new Rp1ResearchGate(_researchCommands);
            Manifest = BuildManifest(
                _build.IsAvailable, _vehicles.IsAvailable, _vehicles.IsMoveAvailable,
                _staffing.IsAvailable, _start.IsAvailable, _facilities.IsAvailable,
                _researchCommands.IsAvailable, _strategies.IsAvailable, _targets.IsAvailable,
                _trainingWrites.IsAvailable, _complexLifecycle.IsAvailable,
                _complexConstruction.IsAvailable, _complexConstruction.IsPadAvailable,
                _toolingWrites.IsAvailable, _contracts.IsAvailable,
                _constructionWrites.IsAvailable, _researchRateWrites.IsAvailable,
                _start.IsUnlockAvailable);
            _crewStanding = new Rp1CrewStandingBackend(_crew);
        }

        private static UplinkManifest BuildManifest(
            bool buildModelResolved,
            bool queueModelResolved,
            bool moveModelResolved,
            bool staffingModelResolved,
            bool startModelResolved,
            bool facilityModelResolved,
            bool researchModelResolved,
            bool strategyModelResolved,
            bool targetModelResolved,
            bool trainingModelResolved,
            bool complexLifecycleModelResolved,
            bool complexConstructionModelResolved,
            bool padConstructionModelResolved,
            bool toolingModelResolved,
            bool contractModelResolved,
            bool constructionModelResolved,
            bool researchRateModelResolved,
            bool unlockModelResolved) => new UplinkManifest
        {
            Id = "rp1",
            Version = UplinkBuildVersion.Value,
            // Null when the generated const is empty so the loader degrades to the
            // two-way check; a real sha256-... once the release build bakes it.
            Name = Provenance.Name,
            Author = Provenance.Author,
            Repo = Provenance.Repo,
            ExpectedClientHash = string.IsNullOrEmpty(ExpectedClientHash.Value) ? null : ExpectedClientHash.Value,
            // DevPath is null unless a dev build supplied one: the loader prefers it,
            // so a released DLL carrying one points every user at another machine.
            ClientSource = new UplinkClientSource
            {
                Url = ClientSource.Url,
                DevPath = string.IsNullOrEmpty(ClientSource.DevPath) ? null : ClientSource.DevPath,
            },
            Channels = new List<ChannelDeclaration>
            {
                // Whether RP-1 is installed and managing this save: a fact about
                // the install, which no place holds and no signal carries.
                new ChannelDeclaration
                {
                    Topic = AvailableTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.TrueNow,
                },
                // Every other channel but avionics is RP-1's space centre: its
                // queues, complexes, payroll, Programs and currencies are held at
                // the home command, so each vantage learns a change after its own
                // delay to home.
                AtHome(CentresTopic, SampleKind.Discrete),
                AtHome(ComplexesTopic, SampleKind.Discrete),
                AtHome(BuildQueueTopic, SampleKind.Continuous),
                AtHome(WarehouseTopic, SampleKind.Discrete),
                // An EMPTY list is a real answer here, unlike the singletons
                // below: a career with no craft saved has nothing to start,
                // and so does an install whose core cannot open craft files.
                // Both are things an operator needs told rather than left to
                // read as silence.
                AtHome(BuildableTopic, SampleKind.Discrete),
                AtHome(PadsTopic, SampleKind.Discrete),
                AtHome(OperationsTopic, SampleKind.Continuous),
                AtHome(ConstructionsTopic, SampleKind.Continuous),
                AtHome(ResearchTopic, SampleKind.Continuous),
                // An empty list is a real answer: a stock install has no RP-1
                // cost table, and an operator whose facility section is silent
                // needs to know which of the two silences they are looking at.
                AtHome(FacilitiesTopic, SampleKind.Discrete),
                // Both singletons are legitimately absent from the first tick:
                // a stock install has no payroll and no Confidence module, and
                // without this the client would wait for a value that is never
                // coming instead of being told there is none.
                AtHome(PersonnelTopic, SampleKind.Discrete, absenceIsData: true),
                // The rush terms come out of RP-1's own settings, so an install
                // whose settings could not be read publishes nothing rather than
                // the shipped defaults. Quoting a price the career does not
                // charge is worse than declining to quote one.
                AtHome(RushTermsTopic, SampleKind.Discrete, absenceIsData: true),
                AtHome(LcPricingTopic, SampleKind.Discrete, absenceIsData: true),
                AtHome(ConfidenceTopic, SampleKind.Discrete, absenceIsData: true),
                AtHome(FundTargetTopic, SampleKind.Discrete, absenceIsData: true),
                // Present whenever RP-1 manages the save, with no instant while
                // nothing is in progress: that is an answer an alarm needs.
                AtHome(NextCompletionTopic, SampleKind.Continuous, absenceIsData: true),
                // All three Program channels publish NOTHING rather than an
                // empty list when RP-1's ProgramHandler is not live. The
                // distinction matters more here than anywhere else on this
                // Uplink: RP-1's catalogue is never empty, so an empty list can
                // only mean "this career has been offered nothing", which is a
                // claim about the career rather than about the install. The
                // curve table is the same shape one layer down: RP-1 ships
                // twelve curves and pays every Program on one of them, so an
                // empty table could only say it pays on none.
                AtHome(ProgramsTopic, SampleKind.Discrete, absenceIsData: true),
                AtHome(ProgramSlotsTopic, SampleKind.Discrete, absenceIsData: true),
                AtHome(ProgramFundingCurvesTopic, SampleKind.Discrete, absenceIsData: true),
                // Both crew channels publish NOTHING rather than an empty list or
                // a bag of falses when RP-1's CrewHandler is not live. An empty
                // crew list would say "RP-1 is scheduling nobody" and a false
                // crewRnREnabled would say crew rest is switched OFF, and both
                // are claims about a career on a save RP-1 is not managing at all.
                AtHome(CrewTopic, SampleKind.Discrete, absenceIsData: true),
                AtHome(CrewProgramTopic, SampleKind.Discrete, absenceIsData: true),
                AtHome(TrainingTopic, SampleKind.Discrete, absenceIsData: true),
                // Same disposition, one step further out. An empty catalogue would
                // say the install has no crewed part that can be trained on, which
                // RP-1 never means: it generates a template from every one of them,
                // so nothing to enrol on is a claim about the reader rather than
                // about the career.
                AtHome(TrainingCatalogueTopic, SampleKind.Discrete, absenceIsData: true),
                // Absence here is a THIRD kind again, and the one most easily
                // misread: no editor ship, or RP-1's tooling switched off. That
                // second case matters because RP-1's own level lookup short-circuits
                // to "tooled" for everything when tooling is disabled, so a payload
                // built then would report a finished vehicle. Saying nothing is the
                // only honest answer, and absenceIsData is what tells a client that
                // the silence is the answer rather than a wait.
                AtHome(ToolingTopic, SampleKind.Discrete, absenceIsData: true),
                // Same scene and the same absence as the tooling channel beside it:
                // no vehicle being designed means no breakdown, and a payload of
                // zeros would read as a vehicle that costs nothing to fly.
                AtHome(BuildCostTopic, SampleKind.Discrete, absenceIsData: true),
                // Absence here is a THIRD state and the field says which of the
                // other two applies. Nothing at all means RP-1's log handler could
                // not be read; `enabled: false` means the career is not keeping a
                // log and never will; enabled with no rows means it is keeping one
                // and nothing has happened yet. A client shown only the rows could
                // not tell a quiet career from an unrecorded one.
                AtHome(CareerEventsTopic, SampleKind.Discrete, absenceIsData: true),
                // Absent wherever RP-1 is not running a career in the loaded
                // scene. A budget of zeros would read as a programme that costs
                // nothing and earns nothing.
                AtHome(BudgetTopic, SampleKind.Discrete, absenceIsData: true),
                AtHome(BudgetBreakdownTopic, SampleKind.Discrete, absenceIsData: true),
                AtHome(ConstructionRatesTopic, SampleKind.Discrete, absenceIsData: true),
                AtHome(ResearchRatesTopic, SampleKind.Discrete, absenceIsData: true),
                AtHome(LeadersTopic, SampleKind.Discrete, absenceIsData: true),
                // The same three states as the career events beside it: nothing
                // when the log handler could not be read, `enabled: false` when the
                // career keeps no log, and enabled with no periods before any
                // money has moved.
                AtHome(CareerLedgerTopic, SampleKind.Discrete, absenceIsData: true),
                // The one channel here that is NOT space-centre state, and so the
                // one not held at home. Its subject is a craft in flight and its
                // verdict changes as that craft burns propellant and sheds
                // stages, so it travels reveal-gated with every other per-vessel
                // fact: an operator watching a delayed link must not read a
                // control state the signal has not brought them yet.
                //
                // absenceIsData, because RP-1 does not evaluate the rule outside
                // flight and the editor and there is no vessel to report on at
                // the space centre. Silence there is the answer, and a client
                // holding the last verdict from the last flight would be showing
                // a go/no-go about a craft that is no longer there.
                // TrueNow, like rp1.available: whether this is a rehearsal is a
                // fact about the session, and a simulation switches delay off by
                // default anyway. absenceIsData, because a save RP-1 does not
                // manage has no answer, and silence there is not a real flight.
                new ChannelDeclaration
                {
                    Topic = SimulationTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.TrueNow,
                    AbsenceIsData = true,
                },
                new ChannelDeclaration
                {
                    Topic = AvionicsTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.Delayed,
                    AbsenceIsData = true,
                },
                new ChannelDeclaration
                {
                    Topic = EditorAvionicsTopic,
                    Kind = SampleKind.Discrete,
                    Delivery = Delivery.LossyLatest,
                    Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
                    Delay = DelayRole.TrueNow,
                    AbsenceIsData = true,
                },
            },
            // No disposition is stated here. Every command's own
            // [SitrepCommand(Delay = ...)] in this Uplink's contract slice
            // carries it, which is the same declaration the SDK codegen hands
            // the client, and all of these take the DelayRole.Delayed default:
            // construction and research are ORDERS rather than ground-side
            // facts, and a second command centre can issue any of them. The two
            // that do not are the warp commands, declared above for their scene
            // requirement, which change a clock rather than order anything.
            Commands = DeclareCommands(
                buildModelResolved, queueModelResolved, moveModelResolved,
                staffingModelResolved, startModelResolved, facilityModelResolved,
                researchModelResolved, strategyModelResolved, targetModelResolved,
                trainingModelResolved, complexLifecycleModelResolved,
                complexConstructionModelResolved, padConstructionModelResolved,
                toolingModelResolved, contractModelResolved,
                constructionModelResolved, researchRateModelResolved,
                unlockModelResolved),
            ErrorCodes = ErrorCodeCatalog.Of(typeof(Rp1ErrorCodes)),
        };

        /// <summary>
        /// The nine write commands, each declared only when the types its own
        /// handler needs resolved.
        ///
        /// <para>Seven conditions rather than one, because the dependencies
        /// genuinely differ: the repeat build needs RP-1's currency query,
        /// correcting a queue needs none of it, moving a vehicle needs the
        /// rollout type neither of the others touches, and staffing a complex
        /// needs none of the three. Declaring them all off one flag would
        /// withdraw every command for a rename that broke one.</para>
        ///
        /// <para>Nearly all of them declare the same requirement, which is why
        /// there is one gate evaluator between them: the only condition
        /// evaluable before the press is that RP-1 is managing the save, and each
        /// command's own conditions are about a complex or a vehicle nobody has
        /// named yet. The facility upgrade is the exception and adds a second,
        /// because the facilities it prices exist in one scene only and that is
        /// answerable before anyone names a building.</para>
        /// </summary>
        private static IReadOnlyList<CommandDeclaration> DeclareCommands(
            bool buildModelResolved,
            bool queueModelResolved,
            bool moveModelResolved,
            bool staffingModelResolved,
            bool startModelResolved,
            bool facilityModelResolved,
            bool researchModelResolved,
            bool strategyModelResolved,
            bool targetModelResolved,
            bool trainingModelResolved,
            bool complexLifecycleModelResolved,
            bool complexConstructionModelResolved,
            bool padConstructionModelResolved,
            bool toolingModelResolved,
            bool contractModelResolved,
            bool constructionModelResolved,
            bool researchRateModelResolved,
            bool unlockModelResolved)
        {
            var commands = new List<CommandDeclaration>();
            if (buildModelResolved)
            {
                commands.Add(Declare(Rp1BuildCommands.RepeatCommand, BuildQueueTopic));
            }
            if (startModelResolved)
            {
                // TWO requirements rather than one, and the second is the only
                // place in this Uplink where a command's addressability turns on
                // something that is not RP-1's: whether this install can open a
                // craft file at all. Both are static, so the engine decides both
                // with an empty argument bag and the control is dark with its
                // reason before anyone presses it.
                commands.Add(new CommandDeclaration
                {
                    Command = Rp1BuildStartCommands.StartCommand,
                    Subject = BuildQueueTopic,
                    Requires = new[]
                    {
                        Rp1BuildCommands.Requirements()[0],
                        Rp1BuildStartCommands.Requirement(),
                    },
                });
                commands.Add(new CommandDeclaration
                {
                    Command = Rp1BuildStartCommands.QuoteCommand,
                    Subject = BuildQueueTopic,
                    AllowMetaVantage = true,
                    Requires = new[]
                    {
                        Rp1BuildCommands.Requirements()[0],
                        Rp1BuildStartCommands.Requirement(),
                    },
                });
            }
            // Its own flag: the unlock reaches RP-1's entry-cost helper and unlock
            // credit, which the build does not. It addresses a craft file the way
            // the build does, so it carries the same two requirements.
            if (unlockModelResolved)
            {
                commands.Add(new CommandDeclaration
                {
                    Command = Rp1BuildStartCommands.UnlockCommand,
                    Subject = BuildQueueTopic,
                    Requires = new[]
                    {
                        Rp1BuildCommands.Requirements()[0],
                        Rp1BuildStartCommands.Requirement(),
                    },
                });
                commands.Add(new CommandDeclaration
                {
                    Command = Rp1BuildStartCommands.UnlockQuoteCommand,
                    Subject = BuildQueueTopic,
                    AllowMetaVantage = true,
                    Requires = new[]
                    {
                        Rp1BuildCommands.Requirements()[0],
                        Rp1BuildStartCommands.Requirement(),
                    },
                });
            }
            if (moveModelResolved)
            {
                commands.Add(Declare(Rp1VehicleCommands.RolloutCommand, OperationsTopic));
                commands.Add(Declare(Rp1VehicleCommands.RollbackCommand, OperationsTopic));
            }
            if (queueModelResolved)
            {
                commands.Add(Declare(Rp1VehicleCommands.ScrapCommand, BuildQueueTopic));
                commands.Add(Declare(Rp1VehicleCommands.RushCommand, ComplexesTopic));
            }
            // Its own flag rather than sharing the queue's, even though today the
            // two resolve the same two types: a rename that cost one of them
            // should cost one of them.
            if (staffingModelResolved)
            {
                commands.Add(Declare(Rp1PersonnelCommands.AssignCommand, ComplexesTopic));
                commands.Add(Declare(Rp1PersonnelCommands.HireCommand, PersonnelTopic));
                commands.Add(Declare(Rp1PersonnelCommands.FireCommand, PersonnelTopic));
            }
            if (facilityModelResolved)
            {
                // TWO requirements, and the second used to be the only condition
                // in this Uplink that was about the SCENE. It is not one any more:
                // a tier is priced from the live UpgradeableFacility where the
                // space centre has built one and from RP-1's own config table
                // where it has not, so the requirement asks whether EITHER source
                // answers. See Rp1FacilityUpgradeCommands' header for the
                // member-by-member equivalence that retired the scene claim.
                commands.Add(new CommandDeclaration
                {
                    Command = Rp1FacilityUpgradeCommands.UpgradeCommand,
                    Subject = FacilitiesTopic,
                    Requires = new[]
                    {
                        Rp1BuildCommands.Requirements()[0],
                        Rp1FacilityUpgradeCommands.FacilitiesRequirement(),
                    },
                });
            }
            // Its own flag again, and a genuinely different dependency: research
            // is the only command here that AUTHORS a ConfigNode and charges a
            // currency, so it needs KSP's own types as well as RP-1's and a
            // rename on either side should cost this command and nothing else.
            if (researchModelResolved)
            {
                commands.Add(new CommandDeclaration
                {
                    Command = Rp1ResearchCommands.ResearchCommand,
                    Subject = ResearchTopic,
                    Requires = new[]
                    {
                        Rp1BuildCommands.Requirements()[0],
                        Rp1ResearchGate.Requirement(),
                    },
                });
            }
            if (strategyModelResolved)
            {
                commands.Add(Declare(Rp1StrategyCommands.AcceptCommand, ProgramsTopic));
                commands.Add(Declare(Rp1StrategyCommands.AppointCommand, LeadersTopic));
                commands.Add(Declare(Rp1StrategyCommands.CompleteCommand, ProgramsTopic));
            }
            if (targetModelResolved)
            {
                commands.Add(Declare(Rp1TargetCommands.CancelHireCommand, PersonnelTopic));
                commands.Add(Declare(Rp1TargetCommands.CancelFundCommand, FundTargetTopic));
                commands.Add(Declare(Rp1TargetCommands.SetHireCommand, PersonnelTopic));
            }
            // Its own flag, on RP-1's crew handler and its course type, which no
            // other command here reaches: every one of the three is about a course
            // and none of them is about a vehicle, a building or a balance.
            if (trainingModelResolved)
            {
                commands.Add(Declare(Rp1TrainingCommands.EnrolCommand, TrainingTopic));
                commands.Add(Declare(Rp1TrainingCommands.CancelCommand, TrainingTopic));
                commands.Add(Declare(Rp1TrainingCommands.RemoveCommand, TrainingTopic));
            }
            // Its own flag, on RP-1's complex and pad types. It shares those two
            // with the queue's flag today and still gets its own, for the reason
            // the staffing flag has one: a rename that cost one of them should
            // cost one of them. These four also reach members no other command
            // here does (Rename and Delete on both types), so the two flags can
            // genuinely disagree.
            if (complexLifecycleModelResolved)
            {
                commands.Add(Declare(Rp1ComplexLifecycleCommands.RenameComplexCommand, ComplexesTopic));
                commands.Add(Declare(Rp1ComplexLifecycleCommands.DismantleComplexCommand, ComplexesTopic));
                commands.Add(Declare(Rp1ComplexLifecycleCommands.RenamePadCommand, PadsTopic));
                commands.Add(Declare(Rp1ComplexLifecycleCommands.DismantlePadCommand, PadsTopic));
            }
            // TWO flags for three commands, because adding a pad genuinely needs a
            // different set of RP-1 types from building or renovating a complex: a
            // pad inherits its complex's envelope rather than carrying one, so it
            // reaches neither LCData nor Unity's vector. A rename on either side
            // should cost only the commands that touch it.
            if (complexConstructionModelResolved)
            {
                commands.Add(Declare(Rp1ComplexConstructionCommands.NewComplexCommand, ComplexesTopic));
                commands.Add(Declare(Rp1ComplexConstructionCommands.ModifyComplexCommand, ComplexesTopic));
            }
            if (padConstructionModelResolved)
            {
                commands.Add(Declare(Rp1ComplexConstructionCommands.NewPadCommand, PadsTopic));
            }
            // Its own flag again, on RP-1's tooling model, which nothing else here
            // touches. Both commands act on the editor ship rather than the space
            // centre, and neither shares a dependency with the writes above.
            if (toolingModelResolved)
            {
                commands.Add(Declare(Rp1ToolingCommands.ToolAllCommand, ToolingTopic));
                commands.Add(Declare(Rp1ToolingCommands.RefitCommand, ToolingTopic));
            }
            // Its own flag, on RP-1's contract tab and its settings node, which no
            // other command here reaches. It is also the only command in this Uplink
            // that changes a persisted SETTING rather than career state.
            if (contractModelResolved)
            {
                commands.Add(Declare(Rp1ContractCommands.SetPayloadCommand, CareerStatusSubject));
            }
            // Its own flag, on RP-1's space centre alone: both act on a project
            // already under way, reached through the centre's own lists.
            if (constructionModelResolved)
            {
                commands.Add(Declare(Rp1ConstructionCommands.SetRateCommand, ConstructionsTopic));
                commands.Add(Declare(Rp1ConstructionCommands.CancelCommand, ConstructionsTopic));
            }
            // Its own flag, on RP-1's space centre alone. The rate it sets is
            // each queued node's workRate, which rp1.research carries.
            if (researchRateModelResolved)
            {
                commands.Add(Declare(Rp1ResearchRateCommands.SetRateCommand, ResearchTopic));
            }
            return commands;
        }

        /// <summary>
        /// One RP-1 command with this Uplink's standard requirement set.
        ///
        /// <para>It no longer states a delay disposition, and that is the fix for
        /// a defect this factory created: it baked <c>Delayed = false</c> into
        /// every RP-1 command at once, on the reading that construction and
        /// research are ground-side facts. They are orders. None of them changes
        /// the scene, and a second command centre can issue any of them, so they
        /// cross the gap like any other order. The value is declared on each
        /// command's args type in this Uplink's contract slice now, which is the
        /// same declaration the SDK codegen hands the client.</para>
        ///
        /// <para>Every command this factory mints delays.</para>
        ///
        /// <para><paramref name="subject"/> is the channel carrying the state the
        /// command changes. Core routes the order's delay through that channel's
        /// node, and marks this whole Uplink unavailable at startup if a delayed
        /// command names none that resolves, so it is required here rather than
        /// defaulted. Every Subject this Uplink names is held at home, which is
        /// where these orders travel to.</para>
        /// </summary>
        private static CommandDeclaration Declare(string command, string subject) => new CommandDeclaration
        {
            Command = command,
            Subject = subject,
            Requires = Rp1BuildCommands.Requirements(),
        };

        private static ChannelDeclaration AtHome(string topic, SampleKind kind, bool absenceIsData = false) => new ChannelDeclaration
        {
            Topic = topic,
            Kind = kind,
            Delivery = Delivery.LossyLatest,
            Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
            Delay = DelayRole.Delayed,
            HeldAtHome = true,
            AbsenceIsData = absenceIsData,
        };

        /// <summary>The template for a dynamic namespace, whose concrete topics each get their own id.</summary>
        private static ChannelDeclaration AtHomeNamespace(SampleKind kind) => new ChannelDeclaration
        {
            Kind = kind,
            Delivery = Delivery.LossyLatest,
            Emission = new EmissionPolicy(keyframeIntervalUt: 30, quantum: EmissionQuantum.Absolute(0)),
            Delay = DelayRole.Delayed,
            HeldAtHome = true,
        };

        public IReadOnlyList<ModSetting> ListModSettings() => ModSettings.ListModSettings();

        public ModSettingValue ReadModSetting(string id) => ModSettings.ReadModSetting(id);

        private Rp1ModSettings? _modSettings;

        private Rp1ModSettings ModSettings =>
            _modSettings ??= new Rp1ModSettings(
                () => _crew.IsAvailable,
                () => _crew.RetirementEnabled,
                () => _crew.MissionTrainingEnabled);

        /// <inheritdoc />
        public void DeclareSettings(IUplinkSettings settings)
        {
            settings.Declare(UplinkSettingRow.Bool(
                DelayInSimulationSetting,
                false,
                "Apply the delay during a simulation as well as a real flight"));
            _settings = settings;
        }

        /// <summary>The operator's <see cref="DelayInSimulationSetting"/>, false on a host that never declared it.</summary>
        private bool DelayInSimulation() => _settings?.Bool(DelayInSimulationSetting) ?? false;

        public void Register(IUplinkHost host)
        {
            _kernel = host.Kernel;
            _host = host;

            // Presence is always sourced with the real answer, even when RP-1 is
            // absent, so a client can gate on it definitively rather than
            // inferring absence from silence.
            host.AddChannelSource(AvailableTopic, _ => _rp1.IsAvailable && _rp1.IsEnabledForSave());

            if (!_rp1.IsAvailable)
            {
                host.SetAvailability(Availability.Unavailable("RP-1 (RP0) assembly not loaded"));
                return;
            }

            // RP-1's launch rules, contributed to the command core owns. Registered
            // only when the gate resolves, and separately fail-softed: a launch gate that
            // fails to register must not cost this Uplink its read surface, and a
            // read surface that fails must not silently unguard the launch.
            //
            // Contributed rather than elected. Preconditions compose: these are
            // ADDED to the scene rule and the two pre-flight tests core declares
            // on ksp.launch, and a second installed mod with its own launch
            // condition adds more rather than displacing these.
            try
            {
                if (_launch.IsAvailable)
                {
                    host.AddGateEvaluator(_launch);
                    foreach (var requirement in Rp1LaunchGate.Requirements())
                    {
                        host.AddCommandRequirement(FlightOpsLaunchCommand, requirement);
                    }
                }
            }
            catch (Exception ex)
            {
                _launchGateRegistrationError = ex.Message;
            }

            // The two career purchases RP-1 owns as queued projects, contributed
            // to the commands core declares for the stock versions. Same
            // contributed-not-elected discipline as the launch rules above: these
            // are ADDED to core's career-mode and facility-cap requirements, and
            // a second installed mod with its own condition adds more rather than
            // displacing these.
            //
            // Fail-softed separately for the same reason the registrations around
            // it are: a contribution that fails must not cost this Uplink its
            // read surface, and a read surface that fails must not leave the
            // stock write silently unguarded.
            try
            {
                if (_careerProjects.IsAvailable)
                {
                    host.AddGateEvaluator(_careerProjects);
                    host.AddCommandRequirement(
                        CareerFacilityUpgradeCommand, Rp1CareerProjectGate.FacilityRequirement());
                    host.AddCommandRequirement(
                        CareerTechUnlockCommand, Rp1CareerProjectGate.TechRequirement());
                }
            }
            catch (Exception ex)
            {
                _careerProjectGateRegistrationError = ex.Message;
            }

            // Core's strategy deactivate, which unregisters a Program without
            // completing it. Contributed and fail-softed on the same terms as the
            // career purchases above: a contribution that fails must not cost this
            // Uplink its read surface, and must say so in Health.
            try
            {
                if (_programDeactivate.IsAvailable)
                {
                    host.AddGateEvaluator(_programDeactivate);
                    host.AddCommandRequirement(
                        CareerStrategyDeactivateCommand, Rp1ProgramDeactivateGate.Requirement());
                }
                if (_leaderActivate.IsAvailable)
                {
                    host.AddGateEvaluator(_leaderActivate);
                    host.AddCommandRequirement(
                        CareerStrategyActivateCommand, Rp1LeaderActivateGate.Requirement());
                }
            }
            catch (Exception ex)
            {
                _programDeactivateGateRegistrationError = ex.Message;
            }

            // The build queue's write half. Registered on the SAME condition the
            // manifest declared the command on, and that pairing is the whole
            // reason both are conditional: the engine validates once, after every
            // Uplink has registered, that a declared requirement has an evaluator,
            // so declaring the command without registering this would be a
            // startup failure rather than a missing button.
            //
            // Fail-softed PER REGISTRATION, not once around the block, and that
            // distinction is the whole of a live outage on 2026-08-31. One command
            // was registered without a matching declaration; AddCommandHandler
            // throws for that, a single surrounding catch turned the throw into a
            // health string, and every registration AFTER it was skipped. One of
            // the skipped ones was the gate evaluator that a DIFFERENT command's
            // declared requirement needed, so the engine refused to start at all
            // and named that innocent command as the cause. A shared catch across
            // independent registrations does not fail one of them soft, it fails
            // the remainder silently.
            Register(() =>
            {
                // The evaluator goes up when ANY command that declares its
                // requirement is declared, not when the repeat build is: they all
                // declare the same one, and a declaration without its evaluator is
                // a startup failure.
                //
                // So the list is every reader whose commands go through Declare,
                // and it has to STAY every one of them. Three were missing until
                // 2026-08-31, and the omission was invisible because all of these
                // resolve or fail together on one condition (RP-1's assembly being
                // loaded); a rename that cost only the build reader would have
                // taken the mod down at load naming a command that was fine.
                if (_build.IsAvailable || _vehicles.IsAvailable || _staffing.IsAvailable
                    || _facilities.IsAvailable
                    || _researchCommands.IsAvailable
                    || _strategies.IsAvailable || _targets.IsAvailable
                    || _trainingWrites.IsAvailable || _toolingWrites.IsAvailable
                    || _constructionWrites.IsAvailable || _researchRateWrites.IsAvailable
                    || _start.IsUnlockAvailable)
                {
                    host.AddGateEvaluator(_build);
                }
            });
            Register(() =>
            {
                if (_build.IsAvailable)
                {
                    host.AddCommandHandler<Rp1BuildRepeatArgs, CommandResult>(
                        Rp1BuildCommands.RepeatCommand, _build.Repeat);
                }
            });
            Register(() =>
            {
                if (_start.IsAvailable)
                {
                    host.AddGateEvaluator(_start);
                    host.AddCommandHandler<Rp1BuildStartArgs, CommandResult>(
                        Rp1BuildStartCommands.StartCommand, _start.Start);
                    host.AddCommandHandler<Rp1BuildQuoteArgs, CommandResult<Rp1BuildQuote>>(
                        Rp1BuildStartCommands.QuoteCommand, _start.Quote);
                }
            });
            Register(() =>
            {
                if (_start.IsUnlockAvailable)
                {
                    // The craft-catalogue requirement the declaration carries is
                    // answered by this evaluator, which the build registers when
                    // it is itself available.
                    if (!_start.IsAvailable)
                    {
                        host.AddGateEvaluator(_start);
                    }
                    host.AddCommandHandler<Rp1PartUnlockArgs, CommandResult>(
                        Rp1BuildStartCommands.UnlockCommand, _start.Unlock);
                    host.AddCommandHandler<Rp1PartUnlockQuoteArgs, CommandResult<Rp1PartUnlockQuote>>(
                        Rp1BuildStartCommands.UnlockQuoteCommand, _start.UnlockQuote);
                }
            });
            Register(() =>
            {
                if (_vehicles.IsMoveAvailable)
                {
                    host.AddCommandHandler<Rp1RolloutArgs, CommandResult>(
                        Rp1VehicleCommands.RolloutCommand, _vehicles.Rollout);
                    host.AddCommandHandler<Rp1VehicleArgs, CommandResult>(
                        Rp1VehicleCommands.RollbackCommand, _vehicles.Rollback);
                }
            });
            Register(() =>
            {
                if (_vehicles.IsAvailable)
                {
                    host.AddCommandHandler<Rp1VehicleArgs, CommandResult>(
                        Rp1VehicleCommands.ScrapCommand, _vehicles.Scrap);
                    host.AddCommandHandler<Rp1ComplexRushArgs, CommandResult>(
                        Rp1VehicleCommands.RushCommand, _vehicles.Rush);
                }
            });
            Register(() =>
            {
                if (_staffing.IsAvailable)
                {
                    host.AddCommandHandler<Rp1PersonnelAssignArgs, CommandResult>(
                        Rp1PersonnelCommands.AssignCommand, _staffing.Assign);
                    host.AddCommandHandler<Rp1PersonnelHeadcountArgs, CommandResult>(
                        Rp1PersonnelCommands.HireCommand, _staffing.Hire);
                    host.AddCommandHandler<Rp1PersonnelHeadcountArgs, CommandResult>(
                        Rp1PersonnelCommands.FireCommand, _staffing.Fire);
                }
            });
            Register(() =>
            {
                if (_strategies.IsAvailable)
                {
                    host.AddCommandHandler<Rp1ProgramAcceptArgs, CommandResult>(
                        Rp1StrategyCommands.AcceptCommand, _strategies.Accept);
                    host.AddCommandHandler<Rp1LeaderAppointArgs, CommandResult>(
                        Rp1StrategyCommands.AppointCommand, _strategies.Appoint);
                    host.AddCommandHandler<Rp1ProgramCompleteArgs, CommandResult>(
                        Rp1StrategyCommands.CompleteCommand, _strategies.Complete);
                }
            });
            Register(() =>
            {
                if (_targets.IsAvailable)
                {
                    host.AddCommandHandler<Rp1TargetCancelArgs, CommandResult>(
                        Rp1TargetCommands.CancelHireCommand, _targets.CancelHire);
                    host.AddCommandHandler<Rp1TargetCancelArgs, CommandResult>(
                        Rp1TargetCommands.CancelFundCommand, _targets.CancelFund);
                    host.AddCommandHandler<Rp1HireTargetSetArgs, CommandResult>(
                        Rp1TargetCommands.SetHireCommand, _targets.SetHire);
                }
            });
            Register(() =>
            {
                if (_facilities.IsAvailable)
                {
                    // Its own evaluator beside the shared one, because it is the
                    // only command here whose availability turns on something the
                    // build gate has no opinion about: whether the space centre's
                    // facilities are loaded at all.
                    host.AddGateEvaluator(_facilities);
                    host.AddCommandHandler<Rp1FacilityUpgradeArgs, CommandResult<Dictionary<string, object?>>>(
                        Rp1FacilityUpgradeCommands.UpgradeCommand, _facilities.Upgrade);
                }
            });
            Register(() =>
            {
                if (_researchCommands.IsAvailable)
                {
                    host.AddGateEvaluator(_researchGate);
                    host.AddCommandHandler<Rp1TechResearchArgs, CommandResult>(
                        Rp1ResearchCommands.ResearchCommand, _researchCommands.Research);
                }
            });
            Register(() =>
            {
                if (_complexLifecycle.IsAvailable)
                {
                    host.AddCommandHandler<Rp1ComplexRenameArgs, CommandResult>(
                        Rp1ComplexLifecycleCommands.RenameComplexCommand, _complexLifecycle.RenameComplex);
                    host.AddCommandHandler<Rp1ComplexDismantleArgs, CommandResult<Dictionary<string, object?>>>(
                        Rp1ComplexLifecycleCommands.DismantleComplexCommand, _complexLifecycle.DismantleComplex);
                    host.AddCommandHandler<Rp1PadRenameArgs, CommandResult>(
                        Rp1ComplexLifecycleCommands.RenamePadCommand, _complexLifecycle.RenamePad);
                    host.AddCommandHandler<Rp1PadDismantleArgs, CommandResult>(
                        Rp1ComplexLifecycleCommands.DismantlePadCommand, _complexLifecycle.DismantlePad);
                }
            });
            Register(() =>
            {
                if (_contracts.IsAvailable)
                {
                    host.AddCommandHandler<Rp1ContractPayloadArgs, CommandResult<Dictionary<string, object?>>>(
                        Rp1ContractCommands.SetPayloadCommand, _contracts.SetPayload);
                }
            });
            Register(() =>
            {
                if (_complexConstruction.IsAvailable)
                {
                    host.AddCommandHandler<Rp1ComplexNewArgs, CommandResult<Dictionary<string, object?>>>(
                        Rp1ComplexConstructionCommands.NewComplexCommand, _complexConstruction.NewComplex);
                    host.AddCommandHandler<Rp1ComplexModifyArgs, CommandResult<Dictionary<string, object?>>>(
                        Rp1ComplexConstructionCommands.ModifyComplexCommand, _complexConstruction.ModifyComplex);
                }
                if (_complexConstruction.IsPadAvailable)
                {
                    host.AddCommandHandler<Rp1PadNewArgs, CommandResult<Dictionary<string, object?>>>(
                        Rp1ComplexConstructionCommands.NewPadCommand, _complexConstruction.NewPad);
                }
            });
            Register(() =>
            {
                if (_constructionWrites.IsAvailable)
                {
                    host.AddCommandHandler<Rp1ConstructionRateArgs, CommandResult>(
                        Rp1ConstructionCommands.SetRateCommand, _constructionWrites.SetRate);
                    host.AddCommandHandler<Rp1ConstructionCancelArgs, CommandResult>(
                        Rp1ConstructionCommands.CancelCommand, _constructionWrites.Cancel);
                }
            });
            Register(() =>
            {
                if (_researchRateWrites.IsAvailable)
                {
                    host.AddCommandHandler<Rp1ResearchRateArgs, CommandResult>(
                        Rp1ResearchRateCommands.SetRateCommand, _researchRateWrites.SetRate);
                }
            });
            Register(() =>
            {
                if (_trainingWrites.IsAvailable)
                {
                    host.AddCommandHandler<Rp1TrainingEnrolArgs, CommandResult>(
                        Rp1TrainingCommands.EnrolCommand, _trainingWrites.Enrol);
                    host.AddCommandHandler<Rp1TrainingLeaveArgs, CommandResult>(
                        Rp1TrainingCommands.CancelCommand, _trainingWrites.Cancel);
                    host.AddCommandHandler<Rp1TrainingLeaveArgs, CommandResult>(
                        Rp1TrainingCommands.RemoveCommand, _trainingWrites.Remove);
                }
            });
            Register(() =>
            {
                if (_toolingWrites.IsAvailable)
                {
                    host.AddCommandHandler<Rp1ToolAllArgs, CommandResult>(
                        Rp1ToolingCommands.ToolAllCommand, _toolingWrites.ToolAll);
                    host.AddCommandHandler<Rp1ToolingRefitArgs, CommandResult>(
                        Rp1ToolingCommands.RefitCommand, _toolingWrites.Refit);
                }
            });

            void Register(Action register)
            {
                try
                {
                    register();
                }
                catch (Exception ex)
                {
                    // Kept as the FIRST failure rather than the last: the one that
                    // started the trouble is the one worth reading, and a later
                    // registration failing because an earlier one did would
                    // otherwise overwrite it.
                    _buildCommandRegistrationError ??= ex.Message;
                }
            }

            // The crew standing: whether a kerbal off the flight roster is dead or
            // retired. Registered separately from the channels, with a sharp edge:
            // this correction is the difference between telling an operator their
            // astronaut retired and telling them their astronaut was killed, and it
            // must not be lost because a build-queue reader failed.
            try
            {
                host.Kernel.RegisterProvider(new ProviderRegistration
                {
                    Capability = CrewStandingCapability.Id,
                    Id = "rp1",
                    Priority = 10.0,
                    Factory = _ => _crewStanding,
                });
            }
            catch (Exception ex)
            {
                _crewStandingRegistrationError = ex.Message;
            }

            // Confidence is DERIVED from a science credit, and the currency-delay
            // subsystem withholds the credit by writing the balance back, which
            // fires no currency event, so RP-1 is never told to revisit the award it
            // has already banked. Without this arm the confidence moves at earn
            // while the science waits out its light-time, and an operator watching a
            // currency that gates real career decisions knows the science arrived
            // before the model says they can (rig run conf-leak-1, 2026-08-27).
            //
            // Registering IS the gate, same discipline as the crew-standing provider above,
            // and fail-softed separately for the same reason: an arm that fails to
            // register must not cost this Uplink its read surface, and a read surface
            // that fails must not silently reopen the leak.
            try
            {
                if (_confidenceWithhold.Available)
                {
                    host.Kernel.RegisterProvider(new ProviderRegistration
                    {
                        Capability = DerivedCurrencyCapability.CapabilityId,
                        Id = "rp1",
                        Factory = _ => _confidenceWithhold,
                    });
                }
            }
            catch (Exception ex)
            {
                _derivedCurrencyRegistrationError = ex.Message;
            }

            // Confidence as something a SCET alarm can be armed against, so an
            // operator warping toward the next Program is stopped on the tick they
            // can commit to it rather than a poll interval and a light-time later.
            // Fail-softed on its own, same discipline as the arms above: a
            // threshold Topic this Uplink could not offer must not cost it the rest
            // of its surface, and core simply refuses an arm against a Topic
            // nothing contributed.
            try
            {
                host.Kernel.RegisterProvider(new ProviderRegistration
                {
                    Capability = ScetThresholdCapability.Id,
                    Id = "rp1",
                    Factory = _ => new Rp1ConfidenceThresholdSource(_rp1.ReadConfidence),
                });
            }
            catch (Exception ex)
            {
                _scetThresholdRegistrationError = ex.Message;
            }

            // The next project to finish as a Topic an alarm can follow, so a warp
            // is stopped on the tick the project completes and re-aimed by the
            // simulation itself when a shorter one overtakes it. Its own
            // registration and fail-soft, beside the confidence one.
            try
            {
                host.Kernel.RegisterProvider(new ProviderRegistration
                {
                    Capability = ScetThresholdCapability.Id,
                    Id = "rp1-next-completion",
                    Factory = _ => new Rp1NextCompletionThresholdSource(
                        snapshot => _rp1.ReadNextCompletion(UtOf(snapshot))),
                });
            }
            catch (Exception ex)
            {
                _scetThresholdRegistrationError = ex.Message;
            }

            // Which command centre holds the career ledger: the oldest space centre
            // RP-1 still holds. Fail-softed on its own like the arms above; a claimant
            // that fails to register leaves the runner-up claimant answering.
            // Registering IS the gate: a save written inside a simulation would hold
            // the simulation's own state. Fail-softed like the arms around it, so a
            // guard that cannot register does not cost this Uplink its read surface.
            try
            {
                host.Kernel.RegisterProvider(new ProviderRegistration
                {
                    Capability = SaveGuardCapability.Id,
                    Id = "rp1",
                    Factory = _ => new Rp1SaveGuard(_rp1.IsSimulatedFlight),
                });
            }
            catch (Exception ex)
            {
                _saveGuardRegistrationError = ex.Message;
            }

            // A launch of a vehicle RP-1 built goes through RP-1's own Launch, or the
            // vehicle stays in the warehouse and on the pad after it has flown.
            try
            {
                host.Kernel.RegisterProvider(new ProviderRegistration
                {
                    Capability = LaunchHandlerCapability.Id,
                    Id = "rp1",
                    Factory = _ => new Rp1LaunchHandler(),
                });
            }
            catch (Exception ex)
            {
                _launchHandlerRegistrationError = ex.Message;
            }

            try
            {
                host.Kernel.RegisterProvider(Rp1HomeCommandProvider.Registration(
                    _rp1.OldestCentreGroundStation,
                    _rp1.IsKscSwitcherLoaded));
            }
            catch (Exception ex)
            {
                _homeCommandRegistrationError = ex.Message;
            }

            _centres = host.Publisher(CentresTopic);
            _complexes = host.Publisher(ComplexesTopic);
            _buildQueue = host.Publisher(BuildQueueTopic);
            _warehouse = host.Publisher(WarehouseTopic);
            _buildable = host.Publisher(BuildableTopic);
            _pads = host.Publisher(PadsTopic);
            _operations = host.Publisher(OperationsTopic);
            _constructions = host.Publisher(ConstructionsTopic);
            _research = host.Publisher(ResearchTopic);
            _facilityTiersPublisher = host.Publisher(FacilitiesTopic);
            _personnel = host.Publisher(PersonnelTopic);
            _rushTerms = host.Publisher(RushTermsTopic);
            _lcPricing = host.Publisher(LcPricingTopic);
            _confidence = host.Publisher(ConfidenceTopic);
            _fundTarget = host.Publisher(FundTargetTopic);
            _nextCompletion = host.Publisher(NextCompletionTopic);
            _programList = host.Publisher(ProgramsTopic);
            _programSlots = host.Publisher(ProgramSlotsTopic);
            _programCurves = host.Publisher(ProgramFundingCurvesTopic);
            _crewList = host.Publisher(CrewTopic);
            _crewProgram = host.Publisher(CrewProgramTopic);
            _training = host.Publisher(TrainingTopic);
            _trainingCatalogue = host.Publisher(TrainingCatalogueTopic);
            _toolingPublisher = host.Publisher(ToolingTopic);
            _buildCost = host.Publisher(BuildCostTopic);
            _careerEvents = host.Publisher(CareerEventsTopic);
            _avionicsStatus = host.Publisher(AvionicsTopic);
            _editorAvionicsStatus = host.Publisher(EditorAvionicsTopic);
            _simulationStatus = host.Publisher(SimulationTopic);
            _budgetPublisher = host.Publisher(BudgetTopic);
            _budgetBreakdownPublisher = host.Publisher(BudgetBreakdownTopic);
            _constructionRatesPublisher = host.Publisher(ConstructionRatesTopic);
            _researchRatesPublisher = host.Publisher(ResearchRatesTopic);
            _leadersPublisher = host.Publisher(LeadersTopic);
            _careerLedgerPublisher = host.Publisher(CareerLedgerTopic);

            host.AddSampledSource(
                CaptureOnMain,
                HandleOnCourier,
                CentresTopic,
                ComplexesTopic,
                BuildQueueTopic,
                WarehouseTopic,
                BuildableTopic,
                PadsTopic,
                OperationsTopic,
                ConstructionsTopic,
                ResearchTopic,
                FacilitiesTopic,
                PersonnelTopic,
                RushTermsTopic,
                LcPricingTopic,
                ConfidenceTopic,
                FundTargetTopic,
                NextCompletionTopic);

            // Gated, and safe to gate: this capture's ENTIRE effect is its
            // return value. It stashes nothing, elects nothing, and no command
            // pre-filter reads it, so a tick nobody is watching skips a walk over
            // thirty-seven Programs and starves nothing downstream.
            host.AddSampledSource(
                CaptureProgramsOnMain,
                HandleProgramsOnCourier,
                ProgramsTopic,
                ProgramSlotsTopic,
                ProgramFundingCurvesTopic);

            // Gated, and safe to gate, on the same test the Programs capture
            // passes: this capture's ENTIRE effect is its return value. It stashes
            // nothing and elects nothing.
            //
            // The crew-standing correction is NOT fed by it, which is the point
            // worth being explicit about. The backend registered above reads RP-1's
            // retiree set itself, one name at a time, from core's space-centre
            // capture. If it read state this capture stashed, a dashboard watching
            // the roster but no rp1.* topic would skip the capture and go on
            // reporting retirees as fatalities: the gated-capture starvation shape
            // three channels have already shipped with.
            host.AddSampledSource(
                CaptureCrewOnMain,
                HandleCrewOnCourier,
                CrewTopic,
                CrewProgramTopic,
                TrainingTopic);

            // Gated on ONE topic, which is the whole reason it is not part of the
            // crew capture above: it is the most expensive walk on this Uplink per
            // row of answer, one row per crewed part in the install with a research
            // queue scanned for each, and it is the least likely to be watched.
            // Riding the crew capture would put that cost on anyone reading a
            // retirement date.
            //
            // Its whole effect is still its return value, which is what makes
            // gating it legal at all: nothing stashes it and no command reads it.
            // The enrolment command resolves its own template from RP-1 directly,
            // rather than from anything this left behind.
            host.AddSampledSource(
                CaptureCatalogueOnMain,
                HandleCatalogueOnCourier,
                TrainingCatalogueTopic);

            // Gated, and safe to gate on the same test the two captures above pass:
            // its whole effect is its return value. It walks the editor ship's parts
            // and asks each tooling module three pure questions, so a tick nobody is
            // watching skips that walk and starves nothing.
            host.AddSampledSource(
                CaptureToolingOnMain,
                HandleToolingOnCourier,
                ToolingTopic,
                // The funds breakdown rides the SAME capture, because its
                // "of which" line is the sum of the tooling rows and two walks
                // could disagree about one vehicle inside a tick.
                BuildCostTopic);

            // Gated on its own topic, and its own capture because it is the one
            // reading here that is neither the space centre nor the editor ship.
            // Whole effect is its return value, so gating starves nothing.
            host.AddSampledSource(
                CaptureCareerEventsOnMain,
                HandleCareerEventsOnCourier,
                CareerEventsTopic);

            // Gated on its own topic: its whole effect is its return value, and the
            // closed months it keeps are its own, so a tick nobody is watching
            // starves nothing.
            host.AddSampledSource(
                CaptureCareerLedgerOnMain,
                HandleCareerLedgerOnCourier,
                CareerLedgerTopic);

            // Gated on its own topic, and its own capture because it is the only
            // read on this Uplink whose subject is a VESSEL. Whole effect is its
            // return value: it asks RP-1 one question about the reported craft and
            // keeps nothing, so a tick nobody is watching starves nothing.
            host.AddSampledSource(
                CaptureAvionicsOnMain,
                HandleAvionicsOnCourier,
                AvionicsTopic);

            // The craft in the vehicle editor, on its own gate: a tick nobody is
            // watching never reaches the editor's part list.
            host.AddSampledSource(
                CaptureEditorAvionicsOnMain,
                HandleEditorAvionicsOnCourier,
                EditorAvionicsTopic);

            // Gated on its own topic: its whole effect is its return value, and
            // the reader's cache is its own, so a tick nobody is watching skips
            // the queries and starves nothing.
            host.AddSampledSource(
                CaptureBudgetOnMain,
                HandleBudgetOnCourier,
                BudgetTopic);
            host.AddSampledSource(
                CaptureBudgetBreakdownOnMain,
                HandleBudgetBreakdownOnCourier,
                BudgetBreakdownTopic);
            host.AddSampledSource(
                CaptureConstructionRatesOnMain,
                HandleConstructionRatesOnCourier,
                ConstructionRatesTopic);
            host.AddSampledSource(
                CaptureResearchRatesOnMain,
                HandleResearchRatesOnCourier,
                ResearchRatesTopic);
            host.AddSampledSource(
                CaptureLeadersOnMain,
                HandleLeadersOnCourier,
                LeadersTopic);

            // Gated on its namespace: its whole effect is its return value, and
            // each figure it answers is one a client subscribed to.
            _fundsReachedAtSource = host.RegisterDynamicNamespace(FundsReachedAtPrefix, AtHomeNamespace(SampleKind.Discrete));
            _fundsReachedAtSource.OnSubscribed(topic => _fundsReachedAtAsked.TryAdd(topic, 0));
            host.AddSampledSource(
                CaptureFundsReachedAtOnMain,
                HandleFundsReachedAtOnCourier,
                FundsReachedAtPrefix);

            // UNGATED, because its main effect is the delay modifier rather than
            // its return value: gating it on rp1.simulation would leave delay on
            // through a simulation nobody had a screen of ours open for.
            _simulationDelay = new Rp1SimulationDelay(host.RegisterDelayModifier);
            host.AddSampledSource(CaptureSimulationOnMain, HandleSimulationOnCourier);
        }


        /// <summary>
        /// The instant to stamp a capture with: the snapshot's own, or the live
        /// clock on a tick that carries no snapshot.
        ///
        /// <para>It used to coalesce to <c>0.0</c>, which is year 1 day 1 and
        /// therefore a real instant: a reading stamped with it says it came from
        /// the start of the game rather than from a time nobody measured. A null
        /// <c>_host</c> is a wiring fault rather than a tick without a snapshot,
        /// because a capture cannot run before <see cref="Register"/> sets it, so
        /// this throws rather than substituting an instant of its own.</para>
        /// </summary>
        private double UtOf(KspSnapshot? snapshot) => snapshot?.Ut ?? _host!.NowUt();

        /// <summary>
        /// MAIN-THREAD: reads whether the flight on screen is an RP-1 simulation,
        /// holds or releases the zero delay modifier to match it and the
        /// operator's setting, and returns the reading for
        /// <c>rp1.simulation</c>.
        /// </summary>
        internal object? CaptureSimulationOnMain(KspSnapshot? snapshot)
        {
            var simulated = _rp1.IsSimulatedFlight();
            _simulationDelay?.Observe(simulated, DelayInSimulation());
            return new Rp1SimulationCaptureData
            {
                Ut = UtOf(snapshot),
                Payload = Rp1SimulationCapture.Build(simulated, simulated == true ? _rp1.SimulatesInOrbit() : null),
            };
        }

        /// <summary>COURIER-THREAD handle: publish the reading. No game API.</summary>
        internal void HandleSimulationOnCourier(object? captured)
        {
            if (captured is not Rp1SimulationCaptureData cap)
            {
                return;
            }
            _simulationStatus?.Publish(cap.Payload, cap.Ut);
        }

        /// <summary>The simulation reading and the UT it was taken at, carried together to the Courier.</summary>
        private sealed class Rp1SimulationCaptureData
        {
            public double Ut;
            public Dictionary<string, object?>? Payload;
        }

        /// <summary>
        /// MAIN-THREAD capture: the whole reflection walk, returning plain data
        /// with no live RP-1 object in it.
        /// </summary>
        internal object? CaptureOnMain(KspSnapshot? snapshot)
        {
            if (!_rp1.IsAvailable)
            {
                return null;
            }
            var raw = _rp1.Read(UtOf(snapshot));
            // The craft listing joins the walk HERE rather than in the reflection
            // reader, because it is core's rather than RP-1's and the reader holds
            // no Kernel. Main thread, which is where the catalogue's own contract
            // says it must be asked: it walks the save's craft folders and reads
            // part prefabs.
            raw.Buildable = Rp1Buildable.Rows(CraftListing(), raw.Complexes);
            // Its own reader, on the same tick: the buildings are read through
            // RP-1's cost table and KSP's persisted level rather than through the
            // space centre's roster, which is what lets them answer off-scene.
            raw.Facilities = _facilityTiers.Read();
            // Joins the walk HERE for the thread rather than for the data: pricing
            // a head runs RP-1's currency query, which fires a Unity game event at
            // every modifier in the save, and this is the main thread. It gates
            // itself on RP-1's own inputs, so a tick where no leader, settings
            // value or in-game hour moved costs one settings read and a fold over
            // the active strategies.
            raw.HirePrices = _hirePrices.CaptureOnMain(raw.Ut);
            // The rate tables are priced on RP-1's upkeep cadence and served from
            // their cache otherwise, so asking for them here costs a recompute
            // only on the ticks the rates channel would have paid for anyway.
            Rp1ConstructionAffordability.Apply(
                raw.Constructions, _constructionRates.CaptureOnMain(raw.Ut), Rp1Pricing.FundsBalance());
            return raw;
        }

        /// <summary>
        /// The save's craft files, or null when this install cannot open them.
        /// Fail-soft: a catalogue that throws costs the buildable preview and
        /// nothing else, because every other channel on this Uplink is RP-1's.
        /// </summary>
        private IReadOnlyList<CraftFileRecord>? CraftListing()
        {
            try
            {
                return Catalogue()?.Craft();
            }
            catch (Exception)
            {
                return null;
            }
        }

        /// <summary>
        /// Core's craft catalogue, elected through the Kernel, or null before
        /// registration and on an install whose core does not declare it. Also
        /// the craft loader <c>rp1.build.start</c> opens a craft file through:
        /// this assembly holds no Unity reference to manage the parts' lifetime
        /// itself, so loading and releasing them is core's own half of the
        /// capability, and the command's gate stays dark and names the reason on
        /// an install with nothing elected.
        /// </summary>
        private ICraftCatalogue? Catalogue()
        {
            if (_kernel == null)
            {
                return null;
            }
            try
            {
                return _kernel.Query<ICraftCatalogue>(CraftCatalogueCapability.Id);
            }
            catch (Exception)
            {
                return null;
            }
        }

        /// <summary>COURIER-THREAD handle: map to wire dicts and publish. No game API.</summary>
        internal void HandleOnCourier(object? captured)
        {
            if (!(captured is Rp1ScRaw raw))
            {
                return;
            }

            var centres = Rp1ScCapture.BuildCentres(raw);
            var complexes = Rp1ScCapture.BuildComplexes(raw);
            var buildQueue = Rp1ScCapture.BuildQueue(raw);
            var warehouse = Rp1ScCapture.BuildWarehouse(raw);
            var pads = Rp1ScCapture.BuildPads(raw);
            var operations = Rp1ScCapture.BuildOperations(raw);
            var constructions = Rp1ScCapture.BuildConstructions(raw);
            var research = Rp1ScCapture.BuildResearch(raw);
            var facilities = Rp1ScCapture.BuildFacilities(raw);
            var buildable = Rp1ScCapture.Buildable(raw);

            Rp1RowBudget.Record(
                centres.Count + complexes.Count + buildQueue.Count + warehouse.Count
                + pads.Count + operations.Count + constructions.Count + research.Count
                + facilities.Count
                + buildable.Count,
                raw.Ut);

            _centres?.Publish(centres, raw.Ut);
            _complexes?.Publish(complexes, raw.Ut);
            _buildQueue?.Publish(buildQueue, raw.Ut);
            _warehouse?.Publish(warehouse, raw.Ut);
            _pads?.Publish(pads, raw.Ut);
            _operations?.Publish(operations, raw.Ut);
            _constructions?.Publish(constructions, raw.Ut);
            _research?.Publish(research, raw.Ut);
            _facilityTiersPublisher?.Publish(facilities, raw.Ut);
            _buildable?.Publish(buildable, raw.Ut);
            _personnel?.Publish(Rp1ScCapture.BuildPersonnel(raw), raw.Ut);
            _rushTerms?.Publish(Rp1ScCapture.BuildRushTerms(raw), raw.Ut);
            _lcPricing?.Publish(Rp1ScCapture.BuildLcPricing(raw), raw.Ut);
            _confidence?.Publish(Rp1ScCapture.BuildConfidence(raw), raw.Ut);
            _fundTarget?.Publish(Rp1ScCapture.BuildFundTarget(raw), raw.Ut);
            _nextCompletion?.Publish(Rp1ScCapture.BuildNextCompletion(raw), raw.Ut);
        }

        /// <summary>
        /// MAIN-THREAD capture of RP-1's Programs. On the main thread because
        /// the requirement and objective predicates it evaluates reach KSP's own
        /// tech, contract and facility state; see
        /// <see cref="Rp1ProgramsReflection"/>'s header for the audit of every
        /// one of them.
        /// </summary>
        /// <remarks>
        /// A tick that reads nothing still returns a raw, carrying the tick's UT
        /// with <c>Available</c> false. The courier thread cannot ask the clock,
        /// so an unread tick that returned null left the handle with no instant to
        /// quote and it stamped the absence at 0: a reading older than the start
        /// of the game, which on a Delayed HeldAtHome channel is also older than
        /// every edge and so goes straight past the signal delay. Withholding the
        /// publish instead is not the alternative it looks like: these are sampled
        /// sources, and <c>ChannelEngine.ProcessPublish</c> has no
        /// <c>AbsenceIsData</c> birth gate, so the explicit publish below is the
        /// only thing that ever puts their absence on the wire.
        /// </remarks>
        internal object? CaptureProgramsOnMain(KspSnapshot? snapshot)
        {
            var ut = UtOf(snapshot);
            return (_programs.IsAvailable ? _programs.Read(ut) : null)
                ?? new Rp1ProgramsRaw { Ut = ut };
        }

        /// <summary>COURIER-THREAD handle: map to wire dicts and publish. No game API.</summary>
        internal void HandleProgramsOnCourier(object? captured)
        {
            if (!(captured is Rp1ProgramsRaw raw))
            {
                return;
            }

            var rows = Rp1ProgramsCapture.BuildPrograms(raw);
            var curves = Rp1ProgramsCapture.BuildFundingCurves(raw);
            Rp1RowBudget.Record((rows?.Count ?? 0) + (curves?.Count ?? 0), raw.Ut);
            _programList?.Publish(rows, raw.Ut);
            _programSlots?.Publish(Rp1ProgramsCapture.BuildSlots(raw), raw.Ut);
            _programCurves?.Publish(curves, raw.Ut);
        }

        /// <summary>
        /// MAIN-THREAD capture of RP-1's crew schedule. On the main thread because
        /// it walks live scenario-module state; see
        /// <see cref="Rp1CrewReflection"/>'s header for the audit of every member
        /// it reads and the four it refuses to call.
        /// </summary>
        /// <remarks>
        /// Returns an unread raw carrying the tick's UT rather than null, for the
        /// reason <see cref="CaptureProgramsOnMain"/> spells out.
        /// </remarks>
        internal object? CaptureCrewOnMain(KspSnapshot? snapshot)
        {
            var ut = UtOf(snapshot);
            return (_crew.IsAvailable ? _crew.Read(ut) : null)
                ?? new Rp1CrewRaw { Ut = ut };
        }

        /// <summary>COURIER-THREAD handle: map to wire dicts and publish. No game API.</summary>
        internal void HandleCrewOnCourier(object? captured)
        {
            if (!(captured is Rp1CrewRaw raw))
            {
                return;
            }

            var rows = Rp1CrewCapture.BuildCrew(raw);
            Rp1RowBudget.Record(rows?.Count ?? 0, raw.Ut);
            _crewList?.Publish(rows, raw.Ut);
            _crewProgram?.Publish(Rp1CrewCapture.BuildProgram(raw), raw.Ut);
            _training?.Publish(Rp1CrewCapture.BuildTraining(raw), raw.Ut);
        }

        /// <summary>
        /// MAIN-THREAD capture: the enrolable trainings, or null when the last
        /// reading still stands.
        /// </summary>
        /// <remarks>
        /// A null here is "no news" rather than "no catalogue", and the handle
        /// below is what makes the difference visible: it publishes nothing at all
        /// on a null capture, leaving the channel saying what it already said,
        /// whereas an install whose crew handler is not live captures a reading
        /// whose list is null and publishes the absence.
        /// </remarks>
        internal object? CaptureCatalogueOnMain(KspSnapshot? snapshot) =>
            _catalogue.IsAvailable ? _catalogue.Read(UtOf(snapshot)) : null;

        /// <summary>COURIER-THREAD handle: map to wire dicts and publish. No game API.</summary>
        internal void HandleCatalogueOnCourier(object? captured)
        {
            if (!(captured is Rp1TrainingCatalogueRaw raw))
            {
                return;
            }
            var rows = Rp1CrewCapture.BuildCatalogue(raw);
            Rp1RowBudget.Record(rows?.Count ?? 0, raw.Ut);
            _trainingCatalogue?.Publish(rows, raw.Ut);
        }

        /// <summary>
        /// MAIN-THREAD capture: the editor ship's tooling, or an unread raw
        /// carrying the tick's UT when there is none, for the reason
        /// <see cref="CaptureProgramsOnMain"/> spells out.
        /// </summary>
        internal object? CaptureToolingOnMain(KspSnapshot? snapshot)
        {
            var ut = UtOf(snapshot);
            return (_tooling.IsAvailable ? _tooling.Read(ut) : null)
                ?? new Rp1ToolingRaw { Ut = ut };
        }

        /// <summary>COURIER-THREAD handle: map to a wire dict and publish. No game API.</summary>
        internal void HandleToolingOnCourier(object? captured)
        {
            if (!(captured is Rp1ToolingRaw raw))
            {
                return;
            }

            var payload = Rp1ToolingCapture.Build(raw);
            Rp1RowBudget.Record(raw.Parts.Count, raw.Ut);
            _toolingPublisher?.Publish(payload, raw.Ut);
            _buildCost?.Publish(Rp1CareerCostCapture.BuildCost(raw.BuildCost), raw.Ut);
        }

        /// <summary>
        /// MAIN-THREAD capture: RP-1's career event log, or an unread raw carrying
        /// the tick's UT when its handler is not live, for the reason
        /// <see cref="CaptureProgramsOnMain"/> spells out.
        /// </summary>
        internal object? CaptureCareerEventsOnMain(KspSnapshot? snapshot)
        {
            var ut = UtOf(snapshot);
            return (_careerLog.IsLogAvailable ? _careerLog.ReadEvents(ut) : null)
                ?? new Rp1CareerEventsRaw { Ut = ut };
        }

        /// <summary>COURIER-THREAD handle: map to a wire dict and publish. No game API.</summary>
        internal void HandleCareerEventsOnCourier(object? captured)
        {
            if (!(captured is Rp1CareerEventsRaw raw))
            {
                return;
            }

            Rp1RowBudget.Record(raw.Events.Count, raw.Ut);
            _careerEvents?.Publish(Rp1CareerCostCapture.BuildEvents(raw), raw.Ut);
        }

        /// <summary>
        /// MAIN-THREAD capture: RP-1's monthly ledger, or an unread raw carrying the
        /// tick's UT when its log handler is not live.
        /// </summary>
        internal object? CaptureCareerLedgerOnMain(KspSnapshot? snapshot) =>
            _careerLedger.Read(UtOf(snapshot));

        /// <summary>COURIER-THREAD handle: map to a wire dict and publish. No game API.</summary>
        internal void HandleCareerLedgerOnCourier(object? captured)
        {
            if (captured is not Rp1CareerLedgerRaw raw)
            {
                return;
            }
            Rp1RowBudget.Record(raw.Periods.Count, raw.Ut);
            _careerLedgerPublisher?.Publish(Rp1CareerLedgerCapture.Build(raw), raw.Ut);
        }

        /// <summary>
        /// MAIN-THREAD capture: asks RP-1's control locker about the reported
        /// vessel. The reading inside may be null, and the capture is not: a
        /// vessel with nothing to report has to reach the handle so the channel
        /// can be told it is empty, and returning null here would leave the last
        /// flight's verdict standing on the wire.
        /// </summary>
        /// <remarks>
        /// A tick with no snapshot is the one case that returns null, and for the
        /// reason every capture here does: the publish UT is what the reveal
        /// buffer gates on, and a sample stamped 0 is older than every edge, so it
        /// would go straight past the signal delay. This is the one Delayed
        /// channel on this Uplink, so it is the one where that matters.
        /// </remarks>
        internal object? CaptureAvionicsOnMain(KspSnapshot? snapshot)
        {
            if (snapshot == null)
            {
                return null;
            }
            return new Rp1AvionicsCaptureData
            {
                Ut = snapshot.Ut,
                Raw = _avionics.Read(_kernel.ReportedVessel()),
            };
        }

        /// <summary>COURIER-THREAD handle: map to a wire dict and publish. No game API.</summary>
        internal void HandleAvionicsOnCourier(object? captured)
        {
            if (captured is not Rp1AvionicsCaptureData cap)
            {
                return;
            }
            Rp1RowBudget.Record(1, cap.Ut);
            _avionicsStatus?.Publish(Rp1AvionicsCapture.Build(cap.Raw), cap.Ut);
        }

        /// <summary>
        /// MAIN-THREAD capture: the avionics of the craft in the vehicle editor,
        /// or no payload outside it, which withdraws the Topic.
        /// </summary>
        internal object? CaptureEditorAvionicsOnMain(KspSnapshot? snapshot)
        {
            if (snapshot == null)
            {
                return null;
            }
            return new Rp1EditorAvionicsCaptureData
            {
                Ut = snapshot.Ut,
                Raw = _editorAvionics.Read(),
            };
        }

        /// <summary>
        /// COURIER-THREAD handle: publish the reading, and withdraw it once on
        /// leaving the editor so the last reading is not replayed as current. No
        /// game API.
        /// </summary>
        internal void HandleEditorAvionicsOnCourier(object? captured)
        {
            if (captured is not Rp1EditorAvionicsCaptureData cap)
            {
                return;
            }
            var payload = Rp1EditorAvionicsCapture.Build(cap.Raw);
            if (!Rp1EditorAvionicsCapture.ShouldPublish(_editorAvionicsLive, payload != null))
            {
                return;
            }
            _editorAvionicsLive = payload != null;
            Rp1RowBudget.Record(1, cap.Ut);
            _editorAvionicsStatus?.Publish(payload, cap.Ut);
        }

        private sealed class Rp1EditorAvionicsCaptureData
        {
            public double Ut;
            public Rp1EditorAvionicsRaw? Raw;
        }

        /// <summary>The avionics reading and the UT it was taken at, carried together to the Courier.</summary>
        private sealed class Rp1AvionicsCaptureData
        {
            public double Ut;
            public Rp1AvionicsRaw? Raw;
        }

        /// <summary>
        /// MAIN-THREAD capture: RP-1's budget, which the reader recomputes only
        /// when RP-1 has refreshed its upkeep. The reading may be null and the
        /// capture is not, so leaving a career reaches the handle and clears the
        /// channel.
        /// </summary>
        internal object? CaptureBudgetOnMain(KspSnapshot? snapshot)
        {
            var ut = UtOf(snapshot);
            return new Rp1BudgetCaptureData { Ut = ut, Raw = _budget.CaptureOnMain(ut) };
        }

        /// <summary>COURIER-THREAD handle: map to a wire dict and publish. No game API.</summary>
        internal void HandleBudgetOnCourier(object? captured)
        {
            if (captured is not Rp1BudgetCaptureData cap)
            {
                return;
            }
            Rp1RowBudget.Record(1, cap.Ut);
            _budgetPublisher?.Publish(Rp1BudgetCapture.Build(cap.Raw), cap.Ut);
        }

        /// <summary>The budget reading and the UT it was taken at, carried together to the Courier.</summary>
        private sealed class Rp1BudgetCaptureData
        {
            public double Ut;
            public Rp1BudgetRaw? Raw;
        }

        /// <summary>
        /// MAIN-THREAD capture: RP-1's forecast for each figure still subscribed,
        /// taken again only when RP-1 has refreshed its upkeep.
        ///
        /// <para>A figure is dropped once no subscribed topic starts with its own.
        /// That test is a prefix test, so <c>100</c> stays while <c>1000</c> is
        /// held: it costs one extra estimate a refresh and publishes to a topic
        /// nobody reads.</para>
        /// </summary>
        internal object? CaptureFundsReachedAtOnMain(KspSnapshot? snapshot)
        {
            var ut = UtOf(snapshot);
            var figures = new List<long>();
            foreach (var topic in _fundsReachedAtAsked.Keys)
            {
                if (!_host!.IsAnyTopicSubscribed(topic))
                {
                    _fundsReachedAtAsked.TryRemove(topic, out _);
                    continue;
                }
                var figure = Rp1FundsReachedAtReflection.FigureOf(topic.Substring(FundsReachedAtPrefix.Length));
                if (figure != null)
                {
                    figures.Add(figure.Value);
                }
            }
            return new Rp1FundsReachedAtCaptureData
            {
                Ut = ut,
                Readings = _fundsReachedAt.CaptureOnMain(ut, Rp1Pricing.FundsBalance(), figures),
            };
        }

        /// <summary>
        /// COURIER-THREAD handle: publish each figure RP-1 answered. One it could
        /// not answer publishes nothing, so a client holds no forecast rather than
        /// one saying the figure is out of reach.
        /// </summary>
        internal void HandleFundsReachedAtOnCourier(object? captured)
        {
            if (captured is not Rp1FundsReachedAtCaptureData cap || _fundsReachedAtSource == null)
            {
                return;
            }
            foreach (var reading in cap.Readings)
            {
                if (!reading.Readable)
                {
                    continue;
                }
                Rp1RowBudget.Record(1, cap.Ut);
                _fundsReachedAtSource
                    .Publisher(Rp1FundsReachedAtReflection.SubTopicFor(reading.Figure))
                    .Publish(reading.ReachedAt, cap.Ut);
            }
        }

        /// <summary>The forecast readings and the UT they were taken at, carried together to the Courier.</summary>
        private sealed class Rp1FundsReachedAtCaptureData
        {
            public double Ut;
            public List<Rp1FundsReachedAtReading> Readings = new List<Rp1FundsReachedAtReading>();
        }

        /// <summary>
        /// MAIN-THREAD capture: the lines under RP-1's budget, recomputed only
        /// when RP-1 has refreshed its upkeep. Never null itself, for the reason
        /// <see cref="CaptureBudgetOnMain"/> is not.
        /// </summary>
        internal object? CaptureBudgetBreakdownOnMain(KspSnapshot? snapshot)
        {
            var ut = UtOf(snapshot);
            return new Rp1BudgetBreakdownCaptureData { Ut = ut, Raw = _budgetBreakdown.CaptureOnMain(ut) };
        }

        /// <summary>COURIER-THREAD handle: map to a wire dict and publish. No game API.</summary>
        internal void HandleBudgetBreakdownOnCourier(object? captured)
        {
            if (captured is not Rp1BudgetBreakdownCaptureData cap)
            {
                return;
            }
            var raw = cap.Raw;
            Rp1RowBudget.Record(
                (raw?.Buildings?.Count ?? 0) + (raw?.Complexes?.Count ?? 0) + (raw?.Crew?.Count ?? 0)
                    + (raw?.Courses?.Count ?? 0) + (raw?.Programs?.Count ?? 0),
                cap.Ut);
            _budgetBreakdownPublisher?.Publish(Rp1BudgetBreakdownCapture.Build(raw), cap.Ut);
        }

        private sealed class Rp1BudgetBreakdownCaptureData
        {
            public double Ut;
            public Rp1BudgetBreakdownRaw? Raw;
        }

        /// <summary>
        /// MAIN-THREAD capture: the construction rate tables, recomputed only when
        /// RP-1 has refreshed its upkeep or the constructions have changed.
        /// </summary>
        internal object? CaptureConstructionRatesOnMain(KspSnapshot? snapshot)
        {
            var ut = UtOf(snapshot);
            return new Rp1ConstructionRatesCaptureData { Ut = ut, Raw = _constructionRates.CaptureOnMain(ut) };
        }

        /// <summary>COURIER-THREAD handle: map to a wire dict and publish. No game API.</summary>
        internal void HandleConstructionRatesOnCourier(object? captured)
        {
            if (captured is not Rp1ConstructionRatesCaptureData cap)
            {
                return;
            }
            Rp1RowBudget.Record((cap.Raw?.Constructions?.Count ?? 0) + (cap.Raw?.FacilityUpgrades?.Count ?? 0), cap.Ut);
            _constructionRatesPublisher?.Publish(Rp1ConstructionRatesCapture.Build(cap.Raw), cap.Ut);
        }

        /// <summary>
        /// MAIN-THREAD capture of RP-1's leaders. On the main thread because each
        /// leader's requirements predicate reaches KSP's own tech, contract and
        /// facility state; see <see cref="Rp1LeadersReflection"/>'s header.
        /// </summary>
        /// <remarks>
        /// Returns an unread raw carrying the tick's UT rather than null, for the
        /// reason <see cref="CaptureProgramsOnMain"/> spells out.
        /// </remarks>
        internal object? CaptureLeadersOnMain(KspSnapshot? snapshot)
        {
            var ut = UtOf(snapshot);
            return _leaders.Read(ut) ?? new Rp1LeadersRaw { Ut = ut };
        }

        /// <summary>COURIER-THREAD handle: map to wire dicts and publish. No game API.</summary>
        internal void HandleLeadersOnCourier(object? captured)
        {
            if (!(captured is Rp1LeadersRaw raw))
            {
                return;
            }
            var rows = Rp1LeadersCapture.BuildLeaders(raw);
            Rp1RowBudget.Record(rows?.Count ?? 0, raw.Ut);
            _leadersPublisher?.Publish(rows, raw.Ut);
        }

        private sealed class Rp1ConstructionRatesCaptureData
        {
            public double Ut;
            public Rp1ConstructionRatesRaw? Raw;
        }

        /// <summary>
        /// MAIN-THREAD capture: the research rate table, recomputed only when RP-1
        /// has refreshed its upkeep or the queue has changed.
        /// </summary>
        internal object? CaptureResearchRatesOnMain(KspSnapshot? snapshot)
        {
            var ut = UtOf(snapshot);
            return new Rp1ResearchRatesCaptureData { Ut = ut, Raw = _researchRates.CaptureOnMain(ut) };
        }

        /// <summary>COURIER-THREAD handle: map to a wire dict and publish. No game API.</summary>
        internal void HandleResearchRatesOnCourier(object? captured)
        {
            if (captured is not Rp1ResearchRatesCaptureData cap)
            {
                return;
            }
            Rp1RowBudget.Record(cap.Raw?.Steps.Count ?? 0, cap.Ut);
            _researchRatesPublisher?.Publish(Rp1ResearchRatesCapture.Build(cap.Raw), cap.Ut);
        }

        private sealed class Rp1ResearchRatesCaptureData
        {
            public double Ut;
            public Rp1ResearchRatesRaw? Raw;
        }

        /// <summary>
        /// Health, and which RP-1. The version caveat at the top of
        /// <see cref="Rp1ScReflection"/> is why these facts are load-bearing
        /// rather than decorative: RP-1 ships roughly monthly, this Uplink is
        /// locked against one build's disassembly, and an operator reporting "the
        /// build queue is empty" can be asked to quote a row instead of guessing.
        /// </summary>
        public UplinkHealth Health()
        {
            var facts = new List<UplinkHealthFact>
            {
                new UplinkHealthFact("RP0 assembly", _rp1.AssemblyIdentity),
                new UplinkHealthFact("SpaceCenterManagement", _rp1.IsAvailable ? "resolved" : "type not found"),
                new UplinkHealthFact("Confidence", _rp1.ConfidenceTypeResolved ? "present" : "absent"),
                new UplinkHealthFact("ProgramHandler", _programs.IsAvailable ? "resolved" : "type not found"),
                new UplinkHealthFact("leaders", _leaders.IsAvailable ? "resolved" : "RP-1 strategy types not found"),
                new UplinkHealthFact("CrewHandler", _crew.IsAvailable ? "resolved" : "type not found"),
                new UplinkHealthFact("budget", _budget.IsAvailable ? "resolved" : "maintenance or currency types not found"),
                new UplinkHealthFact("budget breakdown", _budgetBreakdown.IsAvailable ? "resolved" : "maintenance or currency types not found"),
                new UplinkHealthFact("construction rates", _constructionRates.IsAvailable ? "resolved" : "space centre or currency types not found"),
                new UplinkHealthFact("research rates", _researchRates.IsAvailable ? "resolved" : "space centre, settings or currency types not found"),
                new UplinkHealthFact(
                    "control locker",
                    _avionics.IsAvailable
                        ? "ShouldLock resolved"
                        : "ControlLockerUtils.ShouldLock not found"),
                new UplinkHealthFact(
                    "editor avionics",
                    _editorAvionics.IsAvailable ? "ModuleAvionics resolved" : "ModuleAvionics not found"),
                new UplinkHealthFact("save mode", EnabledForSave ? "enabled" : "not enabled for this save"),
                new UplinkHealthFact("RP-1 version", _rp1.InstalledVersion ?? "not found"),
                new UplinkHealthFact(
                    "confidence withholding",
                    _derivedCurrencyRegistrationError != null
                        ? "not registered: " + _derivedCurrencyRegistrationError
                        : !_confidenceWithhold.Available
                            ? "Confidence type not found"
                            : _confidenceWithhold.WithholdFailures == 0
                                ? "registered"
                                : _confidenceWithhold.WithholdFailures
                                  + " delayed credit(s) left their derived confidence credited: "
                                  + _confidenceWithhold.LastWithholdFailure),
                new UplinkHealthFact(
                    "confidence threshold",
                    _scetThresholdRegistrationError != null
                        ? "not contributed: " + _scetThresholdRegistrationError
                        : "rp1.confidence armable"),
                new UplinkHealthFact(
                    "launch rules",
                    _launchGateRegistrationError != null
                        ? "not contributed: " + _launchGateRegistrationError
                        : _launch.IsAvailable
                            ? "contributed to ksp.launch"
                            : "space centre types not found"),
                new UplinkHealthFact(
                    "career project rules",
                    _careerProjectGateRegistrationError != null
                        ? "not contributed: " + _careerProjectGateRegistrationError
                        : _careerProjects.IsAvailable
                            ? "contributed to career.facility.upgrade and career.tech.unlock"
                            : "space centre types not found"),
                new UplinkHealthFact(
                    "program deactivate rule",
                    _programDeactivateGateRegistrationError != null
                        ? "not contributed: " + _programDeactivateGateRegistrationError
                        : _programDeactivate.IsAvailable
                            ? "contributed to career.strategy.deactivate"
                            : "program strategy type not found"),
                new UplinkHealthFact(
                    "build commands",
                    _buildCommandRegistrationError != null
                        ? "not registered: " + _buildCommandRegistrationError
                        : _build.IsAvailable
                            ? "rp1.build.repeat registered"
                            : "build or currency types not found"),
                // The fact the first rig run could not get at. Four commands were
                // absent from the manifest with health 0 and no reason anywhere,
                // which is indistinguishable from their never having been
                // written. Says which commands are declared AND which invoked
                // members resolved, because those are different questions and the
                // second is the one that explains a refusal at the press.
                new UplinkHealthFact(
                    "vehicle commands",
                    !_vehicles.IsAvailable
                        ? "not registered: RP-1 space-centre types not found"
                        : (_vehicles.IsMoveAvailable
                            ? "rollout, rollback, scrap and complex rush registered"
                            : "scrap and complex rush registered; rollout and rollback withheld, "
                              + "ReconRolloutProject not resolved")
                          + " (" + _vehicles.MethodDiagnosis() + ")"),
                // Separate from the vehicle commands, because it is the one write
                // that can leave a career's build rates wrong without touching a
                // vehicle: a complex whose crew this command could not move
                // builds at whatever rate its old crew set.
                new UplinkHealthFact(
                    "staffing command",
                    !_staffing.IsAvailable
                        ? "not registered: RP-1 space-centre types not found"
                        : "rp1.personnel.assign, hire and fire registered (" + _staffing.MethodDiagnosis() + ")"),
                // Its own fact rather than a line on the build commands, and the
                // diagnosis matters more here than anywhere else on this list:
                // the one non-public member this Uplink reaches is the tech gate
                // behind it, on a Harmony patch class, and a rename there takes
                // the command out at the press with nothing else noticing.
                new UplinkHealthFact(
                    "facility upgrade command",
                    !_facilities.IsAvailable
                        ? "not registered: RP-1 facility-construction types not found"
                        : "rp1.facility.upgrade registered ("
                          + _facilities.MethodDiagnosis() + ")"),
                // Its own fact, and the one on this list an operator is most
                // likely to come looking for: career.tech.unlock is REFUSED under
                // a managed save, so if this command is missing there is no way to
                // research anything from the board at all, and a refusal with no
                // reason reads as a feature nobody wrote.
                new UplinkHealthFact(
                    "research command",
                    !_researchCommands.IsAvailable
                        ? "not registered: " + _researchCommands.MethodDiagnosis()
                        : "rp1.tech.research registered (" + _researchCommands.MethodDiagnosis() + ")"),
                // Its own fact, because the two acts behind it are the ones RP-1
                // itself performs SILENTLY when it will not perform them: a pad
                // dismantle with one pad left and a pad rename to a name in use
                // both close their dialog and change nothing. If this command is
                // missing an operator is back to the surface that lies.
                new UplinkHealthFact(
                    "launch-complex lifecycle commands",
                    !_complexLifecycle.IsAvailable
                        ? "not registered: RP-1 launch-complex types not found"
                        : "rp1.complex.rename, rp1.complex.dismantle, rp1.pad.rename and rp1.pad.dismantle registered ("
                          + _complexLifecycle.MethodDiagnosis() + ")"),
                // Its own fact, and the one on this list with the most behind it:
                // these three are the only commands in the Uplink that hand RP-1 a
                // PRICE this Uplink computed rather than one RP-1 quoted, and a
                // wrong figure is charged rather than refused.
                new UplinkHealthFact(
                    "launch-complex construction commands",
                    !_complexConstruction.IsAvailable && !_complexConstruction.IsPadAvailable
                        ? "not registered: RP-1 launch-complex construction types not found"
                        : "rp1.complex.new, rp1.complex.modify and rp1.pad.new registered ("
                          + _complexConstruction.MethodDiagnosis() + ")"),
                // Its own fact, and the diagnosis matters more than most: the
                // member that guards a warp-to-complete is a DIFFERENT one from the
                // member that performs it, and losing the guard turns a refusal into
                // a NullReferenceException inside RP-1.
                // Its own fact, and the diagnosis is the only place an operator can
                // learn that ContractConfigurator's withdrawal hook is absent: with
                // it gone a payload change still lands and every pending offer
                // silently keeps the old requirement, which RP-1 reports exactly as
                // it reports success.
                new UplinkHealthFact(
                    "contract payload command",
                    !_contracts.IsAvailable
                        ? "not registered: RP-1 contract types not found"
                        : "rp1.contracts.setPayload registered (" + _contracts.MethodDiagnosis() + ")"),
                new UplinkHealthFact(
                    "home command claimant",
                    _homeCommandRegistrationError != null
                        ? "registration failed: " + _homeCommandRegistrationError
                        : !_rp1.IsAvailable
                            ? "not registered: RP-1 not loaded"
                            : _rp1.IsKscSwitcherLoaded()
                                ? "registered"
                                : "withdrawn: KSCSwitcher not loaded"),
                new UplinkHealthFact(
                    "save guard",
                    _saveGuardRegistrationError != null
                        ? "registration failed: " + _saveGuardRegistrationError
                        : "registered"),
                new UplinkHealthFact(
                    "launch handler",
                    _launchHandlerRegistrationError != null
                        ? "registration failed: " + _launchHandlerRegistrationError
                        : "registered"),
                new UplinkHealthFact(
                    "signal delay",
                    _simulationDelay?.Holding == true
                        ? "off for an RP-1 simulation"
                        : DelayInSimulation()
                            ? "not modified (delayInSimulation is on)"
                            : "not modified"),
                // The live answer, because "is this a rehearsal" is the one
                // fact on this list an operator may need to check mid-flight
                // against a board that looks like a mission.
                new UplinkHealthFact(
                    "simulated flight",
                    _rp1.IsSimulatedFlight() switch
                    {
                        true => "yes",
                        false => "no",
                        _ => "cannot say",
                    }),
                // Named on the roster because a failure here is invisible in the
                // data: the roster keeps publishing, with stock's answer, and
                // stock's answer about an RP-1 retiree is "killed".
                new UplinkHealthFact(
                    "crew-standing provider",
                    _crewStandingRegistrationError != null
                        ? "registration failed: " + _crewStandingRegistrationError
                        : _crewStanding.IsAvailable ? "registered" : "CrewHandler type not found"),
                // Its own fact, and it says which SIDE is missing, because the two
                // halves of G1 fail independently: the catalogue is a read off the
                // crew handler and the three commands also need the course type,
                // so a board that can list every training and enrol on none has a
                // different cause from one that can list none.
                new UplinkHealthFact(
                    "training",
                    (_catalogue.IsAvailable ? "rp1.trainingCatalogue published" : "CrewHandler type not found")
                    + "; "
                    + (_trainingWrites.IsAvailable
                        ? "enrol, cancel and remove registered"
                        : "commands not registered: CrewHandler or TrainingCourse type not found")),
                // Its own fact, and it names the SCENE, because that is the reason an
                // operator will find this channel empty: everything tooling reads is
                // the ship on the editor's table.
                new UplinkHealthFact(
                    "tooling",
                    !_tooling.IsAvailable
                        ? "not published: RP-1 tooling types not found"
                        : "rp1.tooling published, editor only; "
                          + (_toolingWrites.IsAvailable
                              ? "toolAll and refit registered"
                              : "commands not registered: ModuleTooling or ToolingPartResizer not found")),
                // Named separately from the tooling row above because the two fail
                // for different reasons and in different scenes: the breakdown is
                // the editor vehicle, the log is the career's history.
                new UplinkHealthFact(
                    "build cost",
                    _careerLog.IsCostAvailable
                        ? "rp1.buildCost published, editor only"
                        : "not published: RP-1 space-centre types not found"),
                new UplinkHealthFact(
                    "career log",
                    _careerLog.IsLogAvailable
                        ? "rp1.careerEvents and rp1.careerLedger published"
                        : "not published: RP-1 CareerLog type not found"),
            };

            if (!_rp1.IsAvailable)
            {
                return new UplinkHealth(UplinkHealthState.Unavailable, "RP-1 (RP0) assembly not loaded", facts);
            }
            if (!EnabledForSave)
            {
                // Degraded rather than Unavailable: RP-1 is installed and the
                // Uplink is working, the save simply is not one RP-1 manages, and
                // that distinction is what an operator needs to see.
                return new UplinkHealth(
                    UplinkHealthState.Degraded,
                    "RP-1 is loaded but not enabled for this save",
                    facts);
            }
            return new UplinkHealth(UplinkHealthState.Healthy, null, facts);
        }
    }
}
