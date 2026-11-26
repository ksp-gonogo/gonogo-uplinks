/*
 * A stand-in for principia.so with just the calls the private copy binds. Every call
 * does nothing, except that reading a vessel's state ends in a fatal check when the
 * environment asks for one.
 */
#include <stdlib.h>
#include <string.h>

#define NOTHING(name) void principia__##name(void) {}

void *principia__NewPlugin(void)
{
    static int plugin;
    return &plugin;
}

double principia__CurrentTime(void)
{
    return 0.0;
}

typedef struct { double values[6]; } State;

State principia__VesselFromParent(void)
{
    if (getenv("STUB_FATAL") != NULL) {
        abort();
    }
    State state = {{1, 2, 3, 4, 5, 6}};
    return state;
}

NOTHING(DeletePlugin)
NOTHING(InitializeEphemerisParameters)
NOTHING(InitializeHistoryParameters)
NOTHING(InitializePsychohistoryParameters)
NOTHING(InitializeDownsamplingParameters)
NOTHING(InsertCelestialJacobiKeplerian)
NOTHING(InsertCelestialAbsoluteCartesian)
NOTHING(EndInitialization)
NOTHING(AdvanceTime)
NOTHING(SetMainBody)
NOTHING(InsertOrKeepVessel)
NOTHING(InsertUnloadedPart)
NOTHING(PrepareToReportCollisions)
NOTHING(FreeVesselsAndPartsAndCollectPileUps)
NOTHING(CatchUpLaggingVessels)
NOTHING(CelestialFromParent)
NOTHING(IteratorDelete)
NOTHING(SetSuppressedLogging)
NOTHING(SetStderrLogging)
NOTHING(PartApplyIntrinsicForce)
NOTHING(InsertOrKeepLoadedPart)
