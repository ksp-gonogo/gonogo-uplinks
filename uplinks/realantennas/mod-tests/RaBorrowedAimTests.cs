using System.Linq;
using Gonogo.RealAntennasUplink;
using Xunit;

namespace GonogoRealAntennasUplink.Tests
{
    /// <summary>
    /// A borrowed dish is put back when the craft it was turned to is destroyed or
    /// docks, whatever RealAntennas did to its aim in that moment, and is left alone
    /// when the aim was really changed. Each row is the aim one RealAntennas release
    /// leaves on the dish after the event.
    ///
    /// <para>2.12 leaves a dish aimed at a destroyed or docked craft as it was, so its
    /// aim still names the borrowed craft. 2.13 listens for the same events: on
    /// destroy, recovery or termination it moves the dish to its default (the home
    /// body's centre), and on docking it moves the dish to the craft the target docked
    /// into.</para>
    /// </summary>
    public class RaBorrowedAimTests
    {
        private const string Relay = "vessel:11111111-1111-1111-1111-111111111111";
        private const string Peer = "22222222-2222-2222-2222-222222222222";
        private const string Station = "33333333-3333-3333-3333-333333333333";
        private const string Tug = "44444444-4444-4444-4444-444444444444";
        private const string Other = "55555555-5555-5555-5555-555555555555";
        private const string Home = "Earth";
        private const double HomeRadius = 6_371_000.0;

        private static RealAntennasTargetStepArgs Before() =>
            new RealAntennasTargetStepArgs { Mode = RaTargetPlan.ModeBodyLatLonAlt, BodyName = "Moon", Latitude = 0, Longitude = 0, Altitude = -1_737_100 };

        private static RaRetargetRegister.Borrow Loan(RaRetargetRegister register) =>
            register.Begin(RaDishIds.Of(Relay, 7, 0), "vessel:" + Peer, Before(), "Moon", 100.0)!;

        private static RealAntennasTargetStepArgs Borrowed() => RaBorrowedAim.Craft(Peer);

        /* What RealAntennas stores for its default is a float Vector3, so the radius comes back rounded. */
        private static RealAntennasTargetStepArgs DefaultAsRead() => new RealAntennasTargetStepArgs
        {
            Mode = RaTargetPlan.ModeBodyLatLonAlt,
            BodyName = Home,
            Latitude = 0.0,
            Longitude = 0.0,
            Altitude = (float)-HomeRadius,
        };

        private static bool StillBorrowed(RaRetargetRegister.Borrow loan, RealAntennasTargetStepArgs now) =>
            RaBorrowedAim.StillBorrowed(now, Borrowed(), loan.GameAims);

        private static void Destroyed(RaRetargetRegister register, string guid, double ut) =>
            register.PeerLeft(guid, RaBorrowedAim.GameDefault(Home, HomeRadius), ut);

        private static void Docked(RaRetargetRegister register, string from, string into, double ut) =>
            register.PeerLeft(from, RaBorrowedAim.Craft(into), ut);

        [Theory]
        [InlineData("2.12")]
        [InlineData("2.13")]
        public void ADishTurnedToACraftThatIsDestroyedIsPutBack(string release)
        {
            var register = new RaRetargetRegister();
            var loan = Loan(register);

            Destroyed(register, Peer, 150.0);
            var now = release == "2.12" ? Borrowed() : DefaultAsRead();

            Assert.True(loan.PeerLeft);
            Assert.Equal(150.0, loan.PeerLeftUt);
            Assert.True(StillBorrowed(loan, now));
        }

        [Theory]
        [InlineData("2.12")]
        [InlineData("2.13")]
        public void ADishTurnedToACraftThatDocksIsPutBack(string release)
        {
            var register = new RaRetargetRegister();
            var loan = Loan(register);

            Docked(register, Peer, Station, 150.0);
            var now = release == "2.12" ? Borrowed() : RaBorrowedAim.Craft(Station);

            Assert.True(loan.PeerLeft);
            Assert.True(StillBorrowed(loan, now));
        }

        [Fact]
        public void ADishFollowedThroughTwoDockingsIsStillPutBack()
        {
            var register = new RaRetargetRegister();
            var loan = Loan(register);

            Docked(register, Peer, Station, 150.0);
            Docked(register, Station, Tug, 151.0);

            Assert.Equal(150.0, loan.PeerLeftUt);
            Assert.True(StillBorrowed(loan, RaBorrowedAim.Craft(Tug)));
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public void ADishAimedAtAnotherCraftIsKeptWhetherOrNotItsTargetLeft(bool peerLeft)
        {
            var register = new RaRetargetRegister();
            var loan = Loan(register);
            if (peerLeft)
            {
                Destroyed(register, Peer, 150.0);
            }

            Assert.False(StillBorrowed(loan, RaBorrowedAim.Craft(Other)));
            Assert.False(StillBorrowed(loan, new RealAntennasTargetStepArgs { Mode = RaTargetPlan.ModeBodyLatLonAlt, BodyName = Home, Latitude = 28.5, Longitude = -80.6, Altitude = 0 }));
            Assert.False(StillBorrowed(loan, new RealAntennasTargetStepArgs { Mode = RaTargetPlan.ModeAzEl, Azimuth = 90, Elevation = 10 }));
        }

        [Fact]
        public void ADishAimedAtTheHomeBodysCentreWhileItsTargetIsStillThereIsKept()
        {
            var register = new RaRetargetRegister();
            var loan = Loan(register);

            Assert.False(loan.PeerLeft);
            Assert.False(StillBorrowed(loan, DefaultAsRead()));
        }

        [Fact]
        public void ADishAimedAtTheCraftItsTargetDockedIntoIsKeptWhenNoDockingHappened()
        {
            var register = new RaRetargetRegister();
            var loan = Loan(register);
            Destroyed(register, Peer, 150.0);

            Assert.False(StillBorrowed(loan, RaBorrowedAim.Craft(Station)));
        }

        [Fact]
        public void AnotherCraftLeavingTouchesNoLoan()
        {
            var register = new RaRetargetRegister();
            var loan = Loan(register);

            Assert.Equal(0, register.PeerLeft(Other, RaBorrowedAim.GameDefault(Home, HomeRadius), 150.0));

            Assert.False(loan.PeerLeft);
            Assert.Empty(loan.GameAims);
            Assert.Equal(1, register.PeerLeft(Peer.ToUpperInvariant(), RaBorrowedAim.Craft(Station), 160.0));
        }

        [Fact]
        public void AGroundStationLoanIsNeverMarkedByACraftLeaving()
        {
            var register = new RaRetargetRegister();
            var loan = register.Begin(RaDishIds.Of(Relay, 7, 0), "ground:ksc", Before(), "Moon", 100.0)!;

            Destroyed(register, Peer, 150.0);

            Assert.False(loan.PeerLeft);
            Assert.Empty(loan.GameAims);
        }

        [Fact]
        public void ASettledLoanIsNotMarked()
        {
            var register = new RaRetargetRegister();
            var loan = Loan(register);
            register.Settle(loan.Id, RaBorrowOutcome.Restored, 120.0);

            Destroyed(register, Peer, 150.0);

            Assert.False(loan.PeerLeft);
        }

        [Fact]
        public void TheSameEventTwiceRecordsOneAim()
        {
            var register = new RaRetargetRegister();
            var loan = Loan(register);

            Destroyed(register, Peer, 150.0);
            Destroyed(register, Peer, 151.0);

            Assert.Equal(150.0, loan.PeerLeftUt);
            Assert.Single(loan.GameAims);
            Assert.Equal(-HomeRadius, loan.GameAims.Single().Altitude);
        }
    }
}
